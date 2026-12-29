import {shopName} from '../../lib/workshopCatalog';
import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, query, where, type DocumentData } from 'firebase/firestore';
import {
  ArrowDownUp,
  ArrowUpRight,
  ChevronRight,
  Heart,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { db } from '../../lib/firebase';
import {
  catalogueImage,
  displayPrice,
  featuredProducts,
  getFeaturedProduct,
} from '../../lib/featuredProducts';
import { FALLBACK_IMG_400x300, safeImageSrc } from '../../lib/placeholders';
import { matchesProductQuery, matchesProductTag } from '../../lib/productQuery';
import { useWishlist } from '../../store/wishlistStore';
import {
  catalogSections,
  publishedSection,
  workshopText,
  treatsSlug,
} from '../../lib/workshopCatalog';
import './catalog.css';

interface Category {
  id: string;
  name: string;
  slug: string;
}

interface Filters {
  q: string;
  tag: string;
  categories: string[];
  colors: string[];
  sizes: string[];
  maxPrice: number | null;
  rating: number;
  stock: boolean;
}

const initial: Filters = {
  q: '',
  tag: '',
  categories: [],
  colors: [],
  sizes: [],
  maxPrice: null,
  rating: 0,
  stock: false,
};

const sorts = [
  ['featured', 'Destacados'],
  ['newest', 'Más recientes'],
  ['price-asc', 'Menor precio'],
  ['price-desc', 'Mayor precio'],
  ['name', 'Nombre A–Z'],
  ['rating', 'Mejor valorados'],
] as const;

const colors: Record<string, string> = {
  white: 'Blanco',
  black: 'Negro',
  blue: 'Azul',
  red: 'Rojo',
  yellow: 'Amarillo',
  pink: 'Rosa',
  green: 'Verde',
  gray: 'Gris',
};

function strings(items: unknown): string[] {
  return Array.isArray(items)
    ? items.filter((v): v is string => typeof v === 'string' && !!v.trim())
    : [];
}

function mapProduct(id: string, data: DocumentData, categories: Category[]) {
  const slug = String(data.slug || id);
  const feature = getFeaturedProduct(slug);
  const name =
    slug === 'gorra-personalizada-con-tu-logo-o-diseno'
      ? 'Gorra con relieve 3D'
      : (shopName(slug) ?? feature?.name ?? String(data.name || 'Producto').split(/\s+[–—-]\s+/)[0]!);
  const category =
    publishedSection(data) ??
    categories.find((c) => c.id === String(data.categoryId) || c.slug === data.category);
  const categorySlug = category?.slug || String(data.category || 'otros');
  const categoryName = category?.name || categorySlug.replaceAll('-', ' ');
  const tags = strings(data.tags);
  const variants: DocumentData[] = Array.isArray(data.variants) ? data.variants : [];
  const basePrice =
    slug === treatsSlug ? 16.8 : (feature?.price ?? (Number(data.basePrice ?? data.price) || 0));
  const sale = Number(data.salePrice);
  const price =
    slug !== treatsSlug && !feature && data.onSale && sale > 0 && sale < basePrice
      ? sale
      : basePrice;
  const rank = featuredProducts.findIndex((f) => f.slug === slug);

  return {
    id,
    slug,
    name,
    categorySlug,
    categoryName,
    tags,
    basePrice,
    price,
    image: catalogueImage(
      slug,
      safeImageSrc(strings(data.images)[0] ?? (typeof data.image === 'string' ? data.image : ''))
    ),
    variablePrice:!data.readyMade || variants.length>0,
    underOrder:!!data.trackInventory && !!data.allowBackorder && !(data.stock>0),
    inStock: !!data.allowBackorder || (data.inStock !== false && (!data.trackInventory || data.stock > 0)),
    searchable: [
      name,
      workshopText(data.description ?? '', slug),
      categoryName,
      slug === treatsSlug ? '' : workshopText(tags.join(' ')),
    ].join(' '),
    rating: Number(data.averageRating ?? data.rating) || 0,
    created: Number(data.createdAt?.seconds ?? 0),
    colors: [...strings(data.colors), ...strings(variants.map((v) => v?.colorName))],
    sizes: [
      ...strings(data.sizes),
      ...strings(variants.map((v) => v?.name)).filter((v) => /^(?:[2-9]?X+)?[SML]$/i.test(v)),
    ],
    priority:
      rank >= 0
        ? rank
        : categorySlug === 'gorras'
          ? 2
          : categorySlug === 'corte-grabado'
            ? 3
            : data.featured
              ? 4
              : 5,
    lead: slug === treatsSlug ? 'Tirma · 14 unidades por 16,80 €' : feature?.lead,
  };
}

type Product = ReturnType<typeof mapProduct>;

async function loadCatalog() {
  const products = await getDocs(query(collection(db, 'products'), where('active', '==', true)));
  const available = catalogSections(products.docs.map(d=>d.data())).map((c) => ({ ...c, id: c.slug }));
  const items = products.docs
    .filter((doc) => !!publishedSection(doc.data()))
    .map((doc) => mapProduct(doc.id, doc.data(), available));
  return { items, available };
}

function matchesFilters(p: Product, f: Filters) {
  return (
    (!f.categories.length || f.categories.includes(p.categorySlug)) &&
    (!f.tag || p.tags.some((tag) => matchesProductTag(tag, f.tag))) &&
    (!f.q || matchesProductQuery(p.searchable, f.q, p.slug)) &&
    (f.maxPrice === null || p.price <= f.maxPrice) &&
    (!f.colors.length || p.colors.some((c) => f.colors.includes(c))) &&
    (!f.sizes.length || p.sizes.some((s) => f.sizes.includes(s))) &&
    p.rating >= f.rating &&
    (!f.stock || p.inStock)
  );
}

function sortProducts(sort: string, a: Product, b: Product) {
  switch (sort) {
    case 'price-asc':
      return a.price - b.price;
    case 'price-desc':
      return b.price - a.price;
    case 'rating':
      return b.rating - a.rating;
    case 'name':
      return a.name.localeCompare(b.name, 'es');
    case 'newest':
      return b.created - a.created;
    default:
      return a.priority - b.priority || b.created - a.created;
  }
}

function toggleItem(items: string[], value: string) {
  return items.includes(value) ? items.filter((item) => item !== value) : [...items, value];
}

export default function ProductsWithFilters() {
  const [products, setProducts] = useState<Product[]>([]);
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading');
  const [filters, setFilters] = useState(initial);
  const [sort, setSort] = useState('featured');
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(location.search);
    loadCatalog()
      .then(({ items, available }) => {
        if (cancelled) return;
        const categories = params
          .getAll('category')
          .filter(Boolean)
          .map((slug) => available.find((cat) => cat.id === slug)?.slug || slug)
          .filter((slug) => available.some((c) => c.slug === slug));
        setProducts(items);
        setFilters({
          ...initial,
          q: params.get('q') || '',
          tag: params.get('tag') || '',
          categories,
        });
        setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const available = useMemo(
    () => ({
      categories: [...new Map(products.map(p=>[p.categorySlug,p.categoryName] as const)).entries()],
      colors: [...new Set(products.flatMap((p) => p.colors))],
      sizes: [...new Set(products.flatMap((p) => p.sizes))],
      maxPrice: Math.max(1, ...products.map((p) => Math.ceil(p.price))),
    }),
    [products]
  );

  const results = useMemo(
    () =>
      products.filter((p) => matchesFilters(p, filters)).sort((a, b) => sortProducts(sort, a, b)),
    [products, filters, sort]
  );

  function change(patch: Partial<Filters>) {
    const next = { ...filters, ...patch };
    setFilters(next);
    if ('q' in patch || 'tag' in patch || 'categories' in patch) {
      const url = new URL(location.href);
      for (const key of ['q', 'tag', 'category']) url.searchParams.delete(key);
      if (next.q.trim()) url.searchParams.set('q', next.q.trim());
      if (next.tag) url.searchParams.set('tag', next.tag);
      next.categories.forEach((slug) => url.searchParams.append('category', slug));
      history.replaceState(history.state, '', url);
    }
  }

  const count =
    filters.categories.length +
    filters.colors.length +
    filters.sizes.length +
    Number(!!filters.rating) +
    Number(filters.stock) +
    Number(filters.maxPrice !== null) +
    Number(!!filters.tag);

  return (
    <section className="ia-catalog" aria-labelledby="catalog-title">
      <nav className="cat-breadcrumb" aria-label="Ruta de navegación">
        <a href="/">Inicio</a> <ChevronRight size={14} aria-hidden /> <span>Catálogo</span>
      </nav>
      <div className="cat-head">
        <h1 id="catalog-title">
          Catálogo<span>.</span>
        </h1>
        <div className="cat-search" role="search">
          <Search size={20} aria-hidden />
          <input
            type="search"
            aria-label="Buscar en el catálogo"
            placeholder="Busca un producto"
            value={filters.q}
            onChange={(e) => change({ q: e.target.value })}
            disabled={status !== 'ready'}
          />
          {filters.q && (
            <button aria-label="Borrar búsqueda" onClick={() => change({ q: '' })}>
              <X size={18} />
            </button>
          )}
        </div>
      </div>
      {status === 'loading' && (
        <div role="status" className="cat-grid">
          <span className="sr-only">Cargando catálogo</span>
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="cat-photo" />
          ))}
        </div>
      )}
      {status === 'error' && (
        <div className="cat-empty" role="alert">
          <h2>No pudimos cargar los productos.</h2>
          <button onClick={() => location.reload()}>Volver a intentar</button>
        </div>
      )}
      {status === 'ready' && (
        <>
          <div className="cat-tools">
            <button
              type="button"
              className="cat-show"
              aria-expanded={showFilters}
              aria-controls="catalog-filters"
              onClick={() => setShowFilters(!showFilters)}
            >
              <SlidersHorizontal size={17} aria-hidden />
              Filtros{count ? ' (' + count + ')' : ''}
            </button>
            <span className="cat-total" role="status">
              {results.length === 1 ? '1 producto' : results.length + ' productos'}
            </span>
            <label className="cat-sort">
              <ArrowDownUp size={16} aria-hidden />
              <select
                id="filter-sort-by"
                aria-label="Ordenar por"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                {sorts.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="cat-pills" role="group" aria-label="Categorías">
            <button
              aria-pressed={!filters.categories.length}
              onClick={() => change({ categories: [] })}
            >
              Todas
            </button>
            {available.categories.map(([slug, name]) => (
              <button
                key={slug}
                aria-pressed={filters.categories.includes(slug)}
                onClick={() => change({ categories: toggleItem(filters.categories, slug) })}
              >
                {name.replace(/^Productos /, '')}
              </button>
            ))}
          </div>

          <div className="cat-extra" id="catalog-filters" hidden={!showFilters}>
            <div className="cat-params">
              <label>
                Precio máximo · {displayPrice(filters.maxPrice ?? available.maxPrice)}
                <input
                  type="range"
                  min={0}
                  max={available.maxPrice}
                  value={filters.maxPrice ?? available.maxPrice}
                  onChange={(e) =>
                    change({
                      maxPrice:
                        Number(e.target.value) === available.maxPrice
                          ? null
                          : Number(e.target.value),
                    })
                  }
                />
              </label>
              <label>
                Valoración mínima
                <select
                  value={filters.rating}
                  onChange={(e) => change({ rating: Number(e.target.value) })}
                >
                  <option value="0">Todas las valoraciones</option>
                  {[4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? '1 estrella' : n + ' estrellas'} o más
                    </option>
                  ))}
                </select>
              </label>
              <label className="cat-stock">
                <input
                  type="checkbox"
                  checked={filters.stock}
                  onChange={(e) => change({ stock: e.target.checked })}
                />
                Solo disponibles
              </label>
            </div>
            {(['colors', 'sizes'] as const).map(
              (key) =>
                available[key].length > 0 && (
                  <fieldset key={key} className="cat-pills">
                    <legend>{key === 'colors' ? 'Color' : 'Talla'}</legend>
                    {available[key].map((value) => (
                      <button
                        key={value}
                        aria-pressed={filters[key].includes(value)}
                        onClick={() => change({ [key]: toggleItem(filters[key], value) })}
                      >
                        {key === 'colors' ? colors[value] || value : value}
                      </button>
                    ))}
                  </fieldset>
                )
            )}
            <button className="cat-show" onClick={() => setShowFilters(false)}>
              Ver resultados ({results.length})
            </button>
          </div>

          {(count > 0 || !!filters.q) && (
            <div className="cat-active">
              {filters.tag && (
                <button onClick={() => change({ tag: '' })}>
                  {filters.tag} <X size={16} />
                </button>
              )}
              <button onClick={() => change(initial)}>Limpiar filtros y búsqueda</button>
            </div>
          )}

          {results.length === 0 ? (
            <div className="cat-empty">
              <h2>No encontramos productos con esos filtros.</h2>
              <button onClick={() => change(initial)}>Ver todo el catálogo</button>
            </div>
          ) : (
            <ProductGrid results={results} />
          )}
        </>
      )}
      <aside className="cat-quote">
        <h2>¿Camisetas para todo el equipo?</h2>
        <a href="/presupuesto-uniformes">
          Pedir presupuesto <ArrowUpRight size={18} aria-hidden />
        </a>
      </aside>
    </section>
  );
}

function ProductGrid({ results }: { results: Product[] }) {
  const wishlist = useWishlist();
  return (
    <div className="cat-grid">
      {results.map((p, index) => {
        const favorite = wishlist.items.some((w) => w.id === p.id);
        return (
          <article className="cat-product" key={p.id}>
            <a href={'/producto/' + encodeURIComponent(p.slug)}>
              <div className="cat-photo">
                <img
                  src={p.image}
                  alt=""
                  width={500}
                  height={500}
                  loading={index < 4 ? 'eager' : 'lazy'}
                  decoding="async"
                  onError={(e) => {
                    if (e.currentTarget.src !== FALLBACK_IMG_400x300)
                      e.currentTarget.src = FALLBACK_IMG_400x300;
                  }}
                />
                {!p.inStock && <span>Agotado</span>}
                {p.price < p.basePrice && p.inStock && <span>En oferta</span>}
              </div>
              <h2>{p.name}</h2>
              <div className="cat-price">
                {p.slug === treatsSlug ? (
                  <strong>Ver formatos</strong>
                ) : getFeaturedProduct(p.slug)?.variablePrice ? (
                  <strong>Según talla y estampado</strong>
                ) : p.price > 0 ? (
                  <>
                    {p.variablePrice && <span>Desde</span>} <strong>{displayPrice(p.price)}</strong>{p.underOrder && <span>Bajo encargo</span>}
                    {p.price < p.basePrice && <del>{displayPrice(p.basePrice)}</del>}
                  </>
                ) : (
                  'Ver opciones'
                )}
                <ArrowUpRight size={19} aria-hidden />
              </div>
              {p.lead && <p>{p.lead}</p>}
            </a>
            <button
              className="cat-save"
              type="button"
              aria-label={'Guardar en favoritos, ' + p.name}
              aria-pressed={favorite}
              onClick={() =>
                wishlist.toggle({
                  id: p.id,
                  name: p.name,
                  image: p.image,
                  slug: p.slug,
                  price: p.price,
                  basePrice: p.basePrice,
                  category: p.categorySlug,
                })
              }
            >
              <Heart size={19} fill={favorite ? 'currentColor' : 'none'} aria-hidden />
            </button>
          </article>
        );
      })}
    </div>
  );
}

export function CategoryProducts({ slug }: { slug: string }) {
  const [items, setItems] = useState<Product[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    loadCatalog()
      .then(({ items }) => {
        if (!cancelled)
          setItems(
            items
              .filter((p) => p.categorySlug === slug)
              .sort((a, b) => sortProducts('featured', a, b))
          );
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);
  if (failed)
    return (
      <div role="alert" className="cat-empty">
        No se pudo cargar la selección.{' '}
        <button onClick={() => location.reload()}>Volver a intentar</button>
      </div>
    );
  if (!items) return <p role="status">Cargando productos…</p>;
  if (!items.length)
    return (
      <p>
        Ahora mismo no hay productos disponibles. <a href="/productos">Ver catálogo</a>
      </p>
    );
  return <ProductGrid results={items} />;
}
