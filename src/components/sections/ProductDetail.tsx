import { PackPicker } from '../configurator/PackPicker';
import { miniTotal } from '../../lib/miniPack';
import { shopName } from '../../lib/workshopCatalog';
import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Clock,
  Heart,
  MessageCircle,
  Minus,
  Plus,
  Share2,
  ShoppingBag,
  Star,
  Truck,
} from 'lucide-react';
import { collection, query, where, limit, getDocs, orderBy } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { getProductApprovedReviews } from '../../lib/reviews';
import type { FirebaseProduct, InspirationImage, ProductVariant } from '../../types/firebase';
import { FALLBACK_IMG_400x300, safeImageSrc } from '../../lib/placeholders';
import { addToCart } from '../../store/cartStore';
import { useWishlist, toggleWishlist } from '../../store/wishlistStore';
import { trackProductView, trackCustomizeProduct } from '../../lib/analytics';
import { klaviyoViewedProduct } from '../../lib/klaviyo';
import { useProduct, useRelatedProducts, type Product } from '../../hooks/react-query/useProducts';
import AccessibleModal from '../common/AccessibleModal';
import { ProductGallery } from '../products/ProductGallery';
import { ProductTabs } from '../products/ProductTabs';
import { RelatedProducts } from '../products/RelatedProducts';
import ProductReviews from '../reviews/ProductReviews';
import NotifyWhenAvailable from '../products/NotifyWhenAvailable';
import { deliverySummary } from '../../lib/deliveryRates';
import '../configurator/mini-compare.css';
import { MiniViews } from '../configurator/Miniyo';
import { editionFor, miniPhotos, views } from '../../lib/miniyo';
import { commissions, figurePhoto, figureSlug, commissionLink } from '../../lib/figureGallery';
import { publishedSection, workshopText, treatsSlug } from '../../lib/workshopCatalog';
import { getFeaturedProduct, galleryImages } from '../../lib/featuredProducts';
import './product-detail.css';

interface Props {
  id?: string;
  slug?: string;
}

type CatalogProduct = Product &
  Partial<
    Pick<
      FirebaseProduct,
      | 'customizable'
      | 'customizationOptions'
      | 'customizationExamples'
      | 'trackInventory'
      | 'allowBackorder'
      | 'stock'
    >
  > & {
    brand?: string;
    configuratorId?: string;
    configurator?: unknown;
    productionTime?: string;
    longDescription?: string;
  };

const euros = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
const maxCartQuantity = 999; // Límite del carrito guardado.
const categoryNames: Record<string, string> = {
  'impresion-3d': 'Impresión 3D',
  textiles: 'Textiles',
  'corte-grabado': 'Corte y grabado',
  'graficos-impresos': 'Impresión gráfica',
  papeleria: 'Papelería',
  sublimados: 'Sublimación',
  eventos: 'Eventos',
  'servicios-digitales': 'Servicios digitales',
  packaging: 'Packaging',
};

function toUIProduct(data: CatalogProduct) {
  const salePrice = data.onSale && Number(data.salePrice) > 0 ? Number(data.salePrice) : undefined;
  const customizable =
    !data.readyMade &&
    data.customizable !== false &&
    Boolean(data.configuratorId || data.configurator);
  const gallery = galleryImages(data.slug, [
    ...(data.images?.length ? data.images : [data.image ?? '']),
  ]);
  const images = (
    data.slug === figureSlug ? [...miniPhotos, ...commissions.map((item) => item.src)] : gallery
  ).map((url, i) => ({
    id: i + 1,
    url: safeImageSrc(url),
    alt:
      data.slug === figureSlug && views[i]
        ? 'Comparativa MINIYO · ' + views[i]
        : (figurePhoto(url)?.alt ?? `${data.name} · ${i + 1}`),
  }));

  const limitStock = (variantStock?: number) => {
    if (data.active === false) return 0;
    if (data.allowBackorder || (data.trackInventory===false && 'publication' in data && data.publication==='published')) return maxCartQuantity;
    const productStock = data.trackInventory ? Number(data.stock ?? 0) : maxCartQuantity;
    const available = Math.min(productStock, variantStock ?? maxCartQuantity, maxCartQuantity);
    return Number.isFinite(available) ? Math.max(0, Math.floor(available)) : 0;
  };
  const variants: ProductVariant[] = [];
  if (Array.isArray(data.variants)) {
    for (const [index, raw] of data.variants.entries()) {
      if (!raw) continue;
      const price = Number(raw.price);
      if (!Number.isFinite(price)) continue;
      const stock = raw.stock == null ? undefined : Number(raw.stock);
      variants.push({
        id: Number(raw.id) || index + 1,
        name: String(raw.name || 'Variante'),
        price,
        originalPrice: Number(raw.originalPrice) > price ? Number(raw.originalPrice) : undefined,
        color: typeof raw.color === 'string' ? raw.color : '#4B5563',
        colorName: typeof raw.colorName === 'string' ? raw.colorName : '',
        stock: limitStock(stock),
        sku: String(raw.sku || data.slug || data.id),
      });
    }
  }
  const basePrice =
    getFeaturedProduct(data.slug)?.price ||
    Number(data.basePrice) ||
    (variants.length ? Math.min(...variants.map((variant) => variant.price)) : 0);
  if (!variants.length) {
    variants.push({
      id: 1,
      name: 'Estándar',
      price: salePrice ?? basePrice,
      originalPrice: salePrice && salePrice < basePrice ? basePrice : undefined,
      color: '#4B5563',
      colorName: '',
      stock: limitStock(),
      sku: data.slug || data.id,
    });
  }
  const specifications: Record<string, string> = {};
  for (const option of data.customizationOptions || []) {
    if (option.name && option.type) specifications[option.name] = option.type;
  }
  return {
    ...data,
    name: shopName(data.slug) ?? getFeaturedProduct(data.slug)?.name ?? data.name,
    images,
    variants,
    basePrice,
    salePrice,
    category: data.category || 'general',
    brand: data.brand || 'ImprimeArte',
    description: workshopText(data.description || '', data.slug),
    longDescription: workshopText(data.longDescription || data.description || '', data.slug),
    specifications,
    customizable,
  };
}

export default function ProductDetail({ id, slug }: Props) {
  // Use React Query hook for product fetching with automatic caching
  const identifier = slug || id || '';
  const {
    data: productData,
    isLoading: productLoading,
    error: productError,
  } = useProduct(identifier, !!slug);

  // Convert React Query data to UI format
  const uiProduct = useMemo(() => {
    if (!productData || !publishedSection(productData)) return null;
    return toUIProduct(productData);
  }, [productData]);

  // Use category field for related products (most products use string category like 'general', 'tech')
  const categoryForRelated = uiProduct?.category;

  // Fetch related products using React Query
  const { data: relatedProductsData = [] } = useRelatedProducts(
    categoryForRelated,
    uiProduct?.id,
    4
  );

  // Convert related products to UI format
  const relatedProducts = useMemo(() => {
    const mapped = relatedProductsData.filter(doc=>publishedSection(doc)).map((doc) => toUIProduct(doc));
    if (!uiProduct) return mapped;
    return mapped.filter((product) =>
      uiProduct.readyMade ? product.readyMade : product.readyMade !== true
    );
  }, [relatedProductsData, uiProduct]);

  const [selectedVariant, setSelectedVariant] = useState(0);
  const [styleId, setStyleId] = useState('attitude');
  const [edition, setEdition] = useState('original');
  const [selectedImage, setSelectedImage] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [activeTab, setActiveTab] = useState<'description' | 'specifications' | 'reviews'>(
    'description'
  );
  const [isAddingToCart, setIsAddingToCart] = useState(false);
  const wishlist = useWishlist();
  const [isInWishlist, setIsInWishlist] = useState(false);
  const [reviewStats, setReviewStats] = useState({ averageRating: 0, totalReviews: 0 });
  const [mounted, setMounted] = useState(false);
  const [inspirationImages, setInspirationImages] = useState<InspirationImage[]>([]);
  const viewTrackedRef = useRef<string | null>(null);

  // Modal state
  const [modal, setModal] = useState<{
    isOpen: boolean;
    type: 'info' | 'warning' | 'error' | 'success';
    title: string;
    message: string;
  }>({
    isOpen: false,
    type: 'info',
    title: '',
    message: '',
  });

  const showModal = (
    type: 'info' | 'warning' | 'error' | 'success',
    title: string,
    message: string
  ) => {
    setModal({ isOpen: true, type, title, message });
  };

  const closeModal = () => {
    setModal({ ...modal, isOpen: false });
  };

  // Mark component as mounted (for hydration safety)
  useEffect(() => {
    setMounted(true);
  }, []);

  // Track product view and load related data when product loads
  useEffect(() => {
    if (!uiProduct) return;

    const catalogId = uiProduct.slug || uiProduct.id;

    // Track product view in analytics once per loaded catalog product
    if (viewTrackedRef.current !== catalogId) {
      viewTrackedRef.current = catalogId;
      trackProductView({
        id: uiProduct.id,
        slug: catalogId,
        productSlug: catalogId,
        name: uiProduct.name,
        price: uiProduct.basePrice,
        basePrice: uiProduct.basePrice,
        category: uiProduct.category,
        brand: uiProduct.brand,
      });
    }

    // Track product view in Klaviyo
    klaviyoViewedProduct({
      productId: uiProduct.id,
      productName: uiProduct.name,
      price: uiProduct.basePrice,
      imageUrl: uiProduct.images[0]?.url || '',
      productUrl: `https://imprimearte.es/producto/${uiProduct.slug || uiProduct.id}`,
      category: uiProduct.category,
    });

    // Reset selections when product changes
    setSelectedVariant(
      Math.max(
        0,
        uiProduct.variants.findIndex((v) => v.stock > 0)
      )
    );
    setSelectedImage(0);
    setQuantity(1);

    // Load review stats (reseñas aprobadas del producto)
    (async () => {
      try {
        const productReviews = await getProductApprovedReviews(uiProduct.id);
        const totalReviews = productReviews.length;
        const averageRating =
          totalReviews > 0
            ? Math.round(
                (productReviews.reduce((sum, r) => sum + r.rating, 0) / totalReviews) * 10
              ) / 10
            : 0;
        setReviewStats({ averageRating, totalReviews });
      } catch (reviewError) {
        console.error('Error cargando estadísticas de reseñas:', reviewError);
      }
    })();
  }, [uiProduct]);

  // Fetch inspiration images based on product category
  useEffect(() => {
    if (!uiProduct?.customizable || !uiProduct?.category) return;

    const fetchInspirationImages = async () => {
      try {
        // Map UI category to inspiration category slug
        const categoryMap: Record<string, string> = {
          textil: 'textiles',
          textiles: 'textiles',
          'productos textiles': 'textiles',
          'impresion-3d': 'impresion-3d',
          'corte-grabado': 'laser',
          laser: 'laser',
          eventos: 'eventos',
          regalos: 'packaging',
          packaging: 'packaging',
          papeleria: 'papeleria',
          'graficos-impresos': 'papeleria',
          'servicios-digitales': 'papeleria',
          bordado: 'textiles',
          digital: 'papeleria',
          sublimacion: 'sublimacion',
          sublimados: 'sublimacion',
        };
        const rawCategory = uiProduct.category.toLowerCase();
        const categorySlug = categoryMap[rawCategory] || rawCategory;

        const q = query(
          collection(db, 'inspiration_images'),
          where('categorySlug', '==', categorySlug),
          where('active', '==', true),
          orderBy('featured', 'desc'),
          orderBy('createdAt', 'desc'),
          limit(8)
        );

        const snapshot = await getDocs(q);
        const images = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data(),
        })) as InspirationImage[];

        setInspirationImages(images);
      } catch (error) {
        console.error('Error fetching inspiration images:', error);
        // Silently fail - inspiration images are optional
      }
    };

    fetchInspirationImages();
  }, [uiProduct?.category, uiProduct?.customizable]);

  // PERFORMANCE: useCallback para prevenir re-creación de funciones en cada render
  const handleAddToCart = useCallback(async () => {
    if (!uiProduct) return;
    const product = uiProduct;
    const variant = product.variants[selectedVariant] ?? product.variants[0]!;
    const image = safeImageSrc(product.images[selectedImage]?.url);
    setIsAddingToCart(true);
    try {
      addToCart({
        id: product.id,
        slug: product.slug || product.id,
        productSlug: product.slug || product.id,
        name: product.name,
        price: variant.price,
        quantity: Math.max(1, quantity),
        image,
        category: product.category,
        variantId: variant.id,
        variantName: variant.colorName ? `${variant.name} - ${variant.colorName}` : variant.name,
      });
    } finally {
      setTimeout(() => setIsAddingToCart(false), 600);
    }
  }, [uiProduct, selectedVariant, selectedImage, quantity]);

  const handleBuyNow = useCallback(async () => {
    await handleAddToCart();
    window.location.href = '/checkout';
  }, [handleAddToCart]);

  const handleCustomize = useCallback(() => {
    if (!uiProduct?.customizable) return;
    const catalogId = uiProduct.slug || uiProduct.id;
    if (uiProduct.slug !== figureSlug) trackCustomizeProduct({
      id: uiProduct.id,
      slug: catalogId,
      productSlug: catalogId,
      name: uiProduct.name,
      price: uiProduct.basePrice,
      basePrice: uiProduct.basePrice,
      category: uiProduct.category,
    });
    window.location.href =
      `/configurar/${encodeURIComponent(uiProduct.id)}?cantidad=${quantity}` +
      (uiProduct.slug === figureSlug ? '&version=' + edition + '&estilo=' + styleId : '');
  }, [uiProduct, quantity, edition, styleId]);

  const handleShare = useCallback(async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: uiProduct?.name || 'Producto',
          text: uiProduct?.description || '',
          url: window.location.href,
        });
      } catch (err) {
        console.log('Error sharing:', err);
      }
    } else {
      try {
        await navigator.clipboard.writeText(window.location.href);
        showModal('success', 'Link copiado', 'El enlace del producto se copió al portapapeles');
      } catch (err) {
        showModal('error', 'Error al copiar', 'No se pudo copiar el link al portapapeles');
      }
    }
  }, [uiProduct]);

  const handleToggleWishlist = useCallback(() => {
    if (uiProduct) {
      const variant = uiProduct.variants[selectedVariant] ?? uiProduct.variants[0];
      const catalogId = uiProduct.slug || uiProduct.id;
      toggleWishlist({
        id: uiProduct.id,
        slug: catalogId,
        productSlug: catalogId,
        name: uiProduct.name,
        price: variant?.price ?? uiProduct.basePrice,
        basePrice: uiProduct.basePrice,
        image: uiProduct.images[0]?.url || '',
        category: uiProduct.category,
      });
    }
  }, [uiProduct, selectedVariant]);

  useEffect(() => {
    const id = uiProduct?.id;
    if (!id) {
      setIsInWishlist(false);
      return;
    }
    setIsInWishlist(wishlist.items.some((w) => String(w.id) === String(id)));
  }, [uiProduct?.id, wishlist.items]);

  // Ejemplos de personalización - combina ejemplos del producto + imágenes de inspiración
  const allExamples = useMemo(() => {
    if (!uiProduct) return [];
    const productExamples = [...(uiProduct.customizationExamples || [])]
      .sort((a, b) => (a.order || 0) - (b.order || 0))
      .map((ex) => ({ id: ex.id, image: ex.image, title: ex.description }));

    const inspirationExamples = inspirationImages.map((img) => ({
      id: img.id || img.imageUrl,
      image: img.imageUrl,
      title: img.title,
    }));

    // Product examples first, then inspiration images (max 8 total)
    return [...productExamples, ...inspirationExamples].slice(0, 8);
  }, [uiProduct, inspirationImages]);

  if (!mounted || productLoading) {
    return (
      <section className="ia-product min-h-screen py-16 text-center" role="status">
        <div className="loading-spinner" />
        <p className="mt-4">Cargando producto…</p>
      </section>
    );
  }
  if (productError || !uiProduct || !identifier) {
    return (
      <section className="ia-product px-4 py-20 text-center">
        <h1 className="text-2xl font-bold mb-6">No hemos podido abrir este producto</h1>
        <a className="ia-action" href="/productos">
          Volver a la tienda
        </a>
      </section>
    );
  }

  const product = uiProduct;
  const variant = product.variants[selectedVariant] ?? product.variants[0]!;
  const featured = getFeaturedProduct(product.slug);
  const mini = product.slug === figureSlug;
  const title = mini ? 'Tu MINIYO' : (featured?.name ?? product.name);
  const soldOut = variant.stock === 0;
  const price = mini ? editionFor(edition).price : (featured?.price ?? variant.price);
  const section = publishedSection(productData);
  const category = section?.name ?? categoryNames[product.category];
  const isShirt = product.configuratorId === 'cfg_camiseta_personalizada';
  const isFigure = product.configuratorId === 'cfg_figura_resina';
  const priceDependsOnOptions = product.customizable && (isShirt || isFigure);
  const showPrice = !featured?.variablePrice && (!priceDependsOnOptions || Boolean(featured));
  const leadTime =
    featured?.lead ?? (product.productionTime ? `Fabricación en ${product.productionTime}` : '');
  const priceNote = isFigure ? 'Precio según el tamaño' : 'Precio según la talla y el estampado';
  const whatsappMessage = `Hola, ImprimeArte. Tengo una consulta sobre ${title} (${quantity} ${quantity === 1 ? 'unidad' : 'unidades'}).`;
  const whatsappLink =
    commissionLink(product.images[selectedImage]?.url) ||
    `https://wa.me/34645341452?text=${encodeURIComponent(whatsappMessage)}`;
  const actionText = soldOut
    ? 'Agotado'
    : isAddingToCart
      ? 'Añadiendo…'
      : product.customizable
        ? isShirt
          ? 'Personalizar camiseta'
          : isFigure
            ? 'Personalizar ' + editionFor(edition).name
            : 'Personalizar'
        : 'Añadir al carrito';
  const description =
    featured && isFigure
      ? 'De tu foto a una figura pintada a mano. Elige el estilo y personaliza cada caja.'
      : featured && isShirt
        ? 'Elige el color, la técnica y la zona de estampado. Puedes combinar varias tallas en un mismo pedido.'
        : '';
  const mainAction = (sticky = false) => (
    <button
      type="button"
      className="ia-action"
      data-testid={
        sticky ? undefined : product.customizable ? 'product-customize' : 'product-add-to-cart'
      }
      onClick={product.customizable ? handleCustomize : handleAddToCart}
      disabled={isAddingToCart || soldOut}
    >
      {mini && !soldOut
        ? quantity > 1
          ? 'Personalizar ' + quantity + ' figuras'
          : 'Personalizar mi figura'
        : actionText}
      {!soldOut && (product.customizable ? <ArrowRight size={19} /> : <ShoppingBag size={18} />)}
    </button>
  );

  return (
    <>
      <AccessibleModal
        isOpen={modal.isOpen}
        onClose={closeModal}
        title={modal.title}
        type={modal.type}
      >
        {modal.message}
      </AccessibleModal>
      <div className="ia-product">
        <div className="ia-product-wrap">
          <nav aria-label="Ruta de navegación" className="ia-crumbs">
            <a href="/">Inicio</a>
            <ChevronRight size={14} />
            <a href={section ? '/categoria/' + section.slug : '/productos'}>
              {category ?? 'Productos'}
            </a>
            <ChevronRight size={14} />
            <span aria-current="page">{title}</span>
          </nav>
          <div className="ia-product-layout">
            <div className={`ia-gallery ${product.images.length === 1 ? 'ia-gallery-single' : ''}`}>
              {mini && <MiniViews slide={selectedImage} show={setSelectedImage} />}
              <ProductGallery
                images={product.images}
                productName={title}
                selectedImage={selectedImage}
                onImageChange={setSelectedImage}
              />
              {product.images[selectedImage]?.url.startsWith('/tienda/coleccion/') && (
                <p className="ia-work-note mt-3 text-sm text-gray-600">
                  Ejemplo generado con IA. Personalizamos el diseño a tu gusto.
                </p>
              )}
              {figurePhoto(product.images[selectedImage]?.url) && (
                <p className="ia-work-note" aria-live="polite">
                  Encargo especial · Foto retocada con IA. Consulta el precio de figuras
                  adicionales, mascotas y vehículos por WhatsApp.
                </p>
              )}
            </div>
            <div className="ia-product-info">
              <div className="ia-product-meta">
                <span>
                  {product.customizable
                    ? 'Personalizado en La Palma'
                    : product.readyMade
                      ? 'Diseño listo'
                      : product.brand}
                </span>
                {reviewStats.totalReviews > 0 && (
                  <a href="#resenas" className="inline-flex items-center gap-1">
                    <Star size={15} fill="currentColor" />
                    {reviewStats.averageRating.toLocaleString('es-ES', {
                      minimumFractionDigits: 1,
                    })}
                    <span>({reviewStats.totalReviews})</span>
                  </a>
                )}
              </div>
              <h1>{title}</h1>
              {description && <p className="ia-product-intro">{description}</p>}
              {mini ? (
                <>
                  <PackPicker
                    {...{ styleId, setStyleId, edition, setEdition, quantity, setQuantity }}
                  />
                </>
              ) : (
                <div className="ia-price-row">
                  {showPrice && (
                    <>
                      {product.customizable && <span>Desde</span>}
                      <strong>{euros.format(price)}</strong>
                      {!featured && variant.originalPrice && (
                        <del>{euros.format(variant.originalPrice)}</del>
                      )}
                    </>
                  )}
                  {priceDependsOnOptions && <span>{priceNote}</span>}
                </div>
              )}
              {leadTime && (
                <p className="ia-product-fact">
                  <Clock size={17} /> {leadTime}
                </p>
              )}
              {!product.isDigital && product.category !== 'servicios-digitales' && (
                <p className="ia-product-fact">
                  <Truck size={17} className="shrink-0" /> {deliverySummary}
                </p>
              )}
              {!product.customizable && product.variants.length > 1 && (
                <label className="ia-variant">
                  Elige una opción
                  <select
                    value={selectedVariant}
                    onChange={(event) => {
                      const index = Number(event.currentTarget.value);
                      setSelectedVariant(index);
                      setQuantity((previous) =>
                        Math.max(1, Math.min(previous, product.variants[index]!.stock))
                      );
                    }}
                  >
                    {product.variants.map((item, index) => (
                      <option key={item.id} value={index}>
                        {[
                          item.name,
                          item.colorName,
                          euros.format(item.price),
                          !item.stock && 'Agotado',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!soldOut && !mini && (
                <div className="ia-quantity">
                  <div>
                    <strong>Cantidad</strong>
                    {product.customizable && isShirt && <p>Reparte las tallas al personalizar.</p>}
                  </div>
                  <div className="ia-quantity-controls">
                    <button
                      type="button"
                      aria-label="Quitar una unidad"
                      data-testid="product-decrease-quantity"
                      disabled={quantity <= 1}
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    >
                      <Minus size={17} />
                    </button>
                    <output aria-label="Unidades" aria-live="polite">
                      {quantity}
                    </output>
                    <button
                      type="button"
                      aria-label="Añadir una unidad"
                      data-testid="product-increase-quantity"
                      disabled={quantity >= variant.stock}
                      onClick={() => setQuantity((q) => Math.min(variant.stock, q + 1))}
                    >
                      <Plus size={17} />
                    </button>
                  </div>
                </div>
              )}
              <div className="ia-buttons">
                {mainAction()}
                {!product.customizable && !soldOut && (
                  <button
                    type="button"
                    data-testid="product-buy-now"
                    onClick={handleBuyNow}
                    disabled={isAddingToCart}
                    className="ia-action ia-action-outline"
                  >
                    Comprar ahora <ArrowRight size={18} />
                  </button>
                )}
                {soldOut && (
                  <NotifyWhenAvailable
                    productId={product.id}
                    productName={title}
                    productSlug={product.slug || product.id}
                    productImage={product.images[0]?.url}
                  />
                )}
                {product.category === 'textiles' && (
                  <a href="/presupuesto-uniformes" className="ia-action ia-action-outline">
                    Presupuesto para grupos <ArrowUpRight size={18} />
                  </a>
                )}
              </div>
              <div className="ia-secondary">
                <a href={whatsappLink} target="_blank" rel="noopener noreferrer">
                  <MessageCircle size={18} /> Consultar por WhatsApp
                </a>
                <button
                  type="button"
                  data-testid="product-add-to-wishlist"
                  onClick={handleToggleWishlist}
                  aria-label="Guardar en favoritos"
                  aria-pressed={isInWishlist}
                  title={isInWishlist ? 'Quitar de favoritos' : 'Guardar en favoritos'}
                >
                  <Heart size={20} fill={isInWishlist ? 'currentColor' : 'none'} />
                </button>
                <button
                  type="button"
                  data-testid="product-share"
                  onClick={handleShare}
                  aria-label="Compartir"
                  title="Compartir"
                >
                  <Share2 size={19} />
                </button>
              </div>
            </div>
          </div>

          {product.customizable && allExamples.length > 0 && (
            <section className="ia-examples">
              <h2>Ideas para tu diseño</h2>
              <div>
                {allExamples.map((example) => (
                  <figure key={example.id}>
                    <img
                      src={example.image}
                      alt={example.title || 'Ejemplo de personalización'}
                      loading="lazy"
                      decoding="async"
                      onError={(event) => {
                        event.currentTarget.src = FALLBACK_IMG_400x300;
                      }}
                    />
                    {example.title && <figcaption>{example.title}</figcaption>}
                  </figure>
                ))}
              </div>
            </section>
          )}
          <div className="ia-product-details">
            <ProductTabs
              productId={product.id}
              description={product.description}
              longDescription={
                mini
                  ? 'Tu MINIYO se modela en resina a partir de tu foto y se pinta a mano en La Palma. Elige la versión según el acabado que quieras, personaliza la caja y añade los extras que necesites. La altura indicada es la de la figura.'
                  : product.longDescription
              }
              specifications={product.specifications}
              activeTab={activeTab}
              onTabChange={setActiveTab}
            />
            <section className="ia-product-faq">
              <h2>Antes de comprar</h2>
              {product.customizable && (
                <details>
                  <summary>¿Cómo personalizo mi pedido?</summary>
                  <p>
                    Elige las opciones de tu producto en el personalizador. Antes de añadirlo al
                    carrito podrás revisar el diseño, la cantidad y el precio.
                  </p>
                </details>
              )}
              {!product.isDigital && product.category !== 'servicios-digitales' && (
                <details>
                  <summary>¿Cuándo lo recibiré?</summary>
                  <p>
                    {leadTime && `${leadTime}. `}El plazo de transporte depende de tu dirección. Si
                    lo necesitas para una fecha concreta,{' '}
                    <a href={whatsappLink} target="_blank" rel="noopener noreferrer">
                      consúltanos antes de pedirlo
                    </a>
                    .
                  </p>
                </details>
              )}
              <details>
                <summary>¿Puedo pedir varias unidades?</summary>
                <p>
                  Elige la cantidad que necesitas. Para pedidos de empresa o para un evento,{' '}
                  <a
                    href={product.category === 'textiles' ? '/presupuesto-uniformes' : whatsappLink}
                  >
                    pide un presupuesto
                  </a>{' '}
                  con las cantidades y la fecha.
                </p>
              </details>
              <a className="inline-flex items-center gap-2 min-h-11 mt-2" href="/faq">
                Más preguntas frecuentes <ArrowRight size={16} />
              </a>
            </section>
          </div>
          <ProductReviews productId={product.id} productName={product.name} />
          <RelatedProducts
            products={relatedProducts
              .filter((p) => p.slug !== treatsSlug)
              .filter((p) => !getFeaturedProduct(p.slug)?.variablePrice)
              .filter(
                (p) =>
                  !p.customizable ||
                  getFeaturedProduct(p.slug) ||
                  !['cfg_figura_resina', 'cfg_camiseta_personalizada'].includes(
                    p.configuratorId ?? ''
                  )
              )
              .map((p) => {
                const item = getFeaturedProduct(p.slug);
                return {
                  id: p.id,
                  name: item?.name ?? p.name,
                  slug: p.slug,
                  basePrice: item?.price ?? p.basePrice,
                  onSale: !item && p.onSale,
                  salePrice: p.salePrice,
                  images: p.images,
                };
              })}
          />
        </div>
        <div className="ia-product-bottom">
          <div>
            {showPrice ? (
              <>
                <span>
                  {mini
                    ? quantity + ' × ' + editionFor(edition).name
                    : product.customizable
                      ? 'Desde'
                      : quantity === 1
                        ? 'Precio'
                        : `× ${quantity}`}
                </span>
                <strong>
                  {euros.format(
                    mini
                      ? miniTotal(edition, quantity)
                      : product.customizable
                        ? price
                        : quantity * price
                  )}
                </strong>
              </>
            ) : (
              <span>{priceNote}</span>
            )}
          </div>
          {mainAction(true)}
        </div>
      </div>
    </>
  );
}
