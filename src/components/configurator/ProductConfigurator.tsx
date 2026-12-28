import { getSizePricing, initialQuantity } from './sizePricing';
import { workshopCategory, shopName, workshopText, treatsSlug, offeredPrint } from '../../lib/workshopCatalog';
import FigureGallery from '../sections/FigureGallery';
import { figureSlug } from '../../lib/figureGallery';
import { getFeaturedProduct, galleryImages } from '../../lib/featuredProducts';
import { lazy, Suspense, useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { ArrowLeft, ArrowRight, Loader, AlertTriangle, ShoppingCart } from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import { getAuth } from 'firebase/auth';
import { db, storage } from '../../lib/firebase';
import { addToCart } from '../../store/cartStore';
import { notify } from '../../lib/notifications';
import { logger } from '../../lib/logger';
import { safeImageSrc } from '../../lib/placeholders';
import { GA4, trackCustomizeProduct, trackCustomEvent } from '../../lib/analytics';
import { klaviyoIdentify, klaviyoStartedConfigurator } from '../../lib/klaviyo';
import {workshopConfig} from '../../lib/configurator/workshop';
import { editionFor, miniSlug } from '../../lib/miniyo';
import { getUnitPrice } from '../../lib/configurator';
import {
  saveConfiguratorDraft,
  loadConfiguratorDraft,
  clearConfiguratorDraft,
} from '../../lib/configurator/draft';
import type {
  ConfigurableProduct,
  ConfiguratorStepId,
  ConfiguratorSelections,
  ConfiguratorPricing,
  OptionGroup,
  DesignMode,
  ProductConfiguratorAttribute,
} from '../../types/configurator';

import StepProgress from './ui/StepProgress';
import PriceDisplay from './ui/PriceDisplay';
import TrustStrip from './ui/TrustStrip';
import StepOption from './steps/StepOption';
import StepFreetext from './steps/StepFreetext';
import StepDesign from './steps/StepDesign';
import StepPlacement from './steps/StepPlacement';
import StepQuantity from './steps/StepQuantity';
import StepSizeGrid from './steps/StepSizeGrid';
import StepSummary from './steps/StepSummary';

const MiniOrder=lazy(()=>import('./MiniOrder'));
const Studio = lazy(() => import('./Studio'));

interface ProductConfiguratorProps {
  productId: string;
}

const TEXT_BANNER_OPTION_ID = 'texto_banderin';
const TEXT_BANNER_PRICE_PER_LETTER = 0.9;
const TEXT_BANNER_GIFT_IMAGE_PENNANTS = 2;

// Attribute IDs / labels that identify a "size" attribute for textile products
const SIZE_ATTR_IDS = new Set([
  'talla',
  'size',
  'talla_ropa',
  'talla_camiseta',
  'talla_sudadera',
  'talla_hoodie',
  'tallas',
]);

/**
 * Returns the size attribute if this product should use the size-quantity grid.
 * Checks V2 attributes first, then falls back to V1 option groups.
 */
function findSizeAttribute(
  attributes?: ProductConfiguratorAttribute[],
  optionGroups?: OptionGroup[]
): ProductConfiguratorAttribute | undefined {
  const isSizeId = (id: string, label: string) =>
    SIZE_ATTR_IDS.has(id.toLowerCase()) ||
    label.toLowerCase().includes('talla') ||
    label.toLowerCase().includes('size');

  // V2 attributes
  const attrMatch = attributes?.find((a) => isSizeId(a.id, a.label));
  if (attrMatch) return attrMatch;

  // V1 option groups — normalize to attribute shape
  const optMatch = optionGroups?.find((g) => isSizeId(g.id, g.label));
  if (optMatch) {
    return {
      id: optMatch.id,
      label: optMatch.label,
      type: 'select',
      required: false,
      options: optMatch.values.map((v) => ({ id: v.id, label: v.label, value: v.value })),
    };
  }

  return undefined;
}

/**
 * Builds a stable unique key for a cart item encoding product + all attribute
 * selections + placement. Two items with the same variantKey are identical.
 */
function buildVariantKey(
  productId: string,
  options: Record<string, string>,
  placement?: string
): string {
  const optsPart = Object.keys(options)
    .sort()
    .filter((k) => options[k])
    .map((k) => `${k}:${options[k]}`)
    .join('|');
  return [productId, optsPart, placement ?? ''].join(';;');
}

// ============================================================================
// PRICING HELPERS
// ============================================================================

function getUnitsPerSheet(
  optionGroups: OptionGroup[],
  selectedOptions: Record<string, string>
): number | undefined {
  for (const group of optionGroups) {
    const valueId = selectedOptions[group.id];
    if (valueId) {
      const val = group.values.find((v) => v.id === valueId);
      if (val?.unitsPerSheet) return val.unitsPerSheet;
    }
  }
  return undefined;
}

function getPreviewImage(
  optionGroups: OptionGroup[],
  selectedOptions: Record<string, string>,
  fallback: string | undefined
): string | undefined {
  let candidate: string | undefined;

  for (const group of optionGroups) {
    const valueId = selectedOptions[group.id];
    if (valueId) {
      const val = group.values.find((v) => v.id === valueId);
      if (val?.previewImage) {
        candidate = safeImageSrc(val.previewImage);
        continue;
      }
      if (group.type === 'image' && val?.value) {
        candidate = safeImageSrc(val.value);
      }
    }
  }
  return candidate ?? (fallback ? safeImageSrc(fallback) : undefined);
}

// ── Print-type–aware surcharge ────────────────────────────────────────────
// Reads print_type / print_colors from selections.options and dispatches:
//   dtf      → placement.surcharge
//   vinilo   → placement.vinylPerColorSurcharge × colors
//   bordado  → placement.embroideryFixedSurcharge

function getPrintSurcharge(
  product: ConfigurableProduct,
  selections: ConfiguratorSelections
): { surcharge: number; label: string } {
  if (!selections.placement || !product.configurator.placement) return { surcharge: 0, label: '' };

  const placementOpt = product.configurator.placement.options.find(
    (o) => o.id === selections.placement
  );
  if (!placementOpt) return { surcharge: 0, label: '' };

  const printType = selections.options['print_type'] ?? '';

  if (printType === 'vinilo') {
    const colors = Math.max(Number(selections.options['print_colors']) || 1, 1);
    const perColor = placementOpt.vinylPerColorSurcharge ?? 0;
    return {
      surcharge: perColor * colors,
      label: `Vinilo textil (${colors} ${colors === 1 ? 'color' : 'colores'})`,
    };
  }

  if (printType === 'bordado') {
    return {
      surcharge: placementOpt.embroideryFixedSurcharge ?? 0,
      label: 'Bordado',
    };
  }

  // DTF (default / explicit)
  return {
    surcharge: placementOpt.surcharge ?? 0,
    label: placementOpt.label,
  };
}

// ── Resolve active tiers (shared helper) ──────────────────────────────────

function resolveActiveTiers(product: ConfigurableProduct, selections: ConfiguratorSelections) {
  const { tiers, combinationPricing } = product.configurator.quantity;
  const optionGroups = product.configurator.options ?? [];
  let activeTiers = tiers;
  if (combinationPricing) {
    const valueIds = optionGroups
      .map((g) => selections.options[g.id])
      .filter((id): id is string => !!id);
    if (valueIds.length > 1) {
      const fullKey = valueIds.join('+');
      if (combinationPricing[fullKey]?.length) activeTiers = combinationPricing[fullKey];
    }
    if (activeTiers === tiers) {
      for (const id of valueIds) {
        if (combinationPricing[id]?.length) {
          activeTiers = combinationPricing[id];
          break;
        }
      }
    }
  }
  return activeTiers;
}

function calculatePricing(
  product: ConfigurableProduct,
  selections: ConfiguratorSelections
): ConfiguratorPricing {
  const textBannerValue = selections.options[TEXT_BANNER_OPTION_ID];
  if (typeof textBannerValue === 'string') {
    const letterCount = textBannerValue.replace(/\s/g, '').length;
    if (letterCount > 0) {
      const subtotal = letterCount * TEXT_BANNER_PRICE_PER_LETTER;
      return {
        unitPrice: TEXT_BANNER_PRICE_PER_LETTER,
        designPrice: 0,
        subtotal,
        total: subtotal,
        letterCount,
        letterUnitPrice: TEXT_BANNER_PRICE_PER_LETTER,
        giftImagePennants: TEXT_BANNER_GIFT_IMAGE_PENNANTS,
      };
    }
  }

  const priceResult = getUnitPrice(product.configurator, selections.options, selections.quantity);
  const { sheetBased } = product.configurator.quantity;
  const designPrice =
    selections.designMode === 'need-design' ? product.configurator.design.designServicePrice : 0;

  // Sheet-based modes — no print surcharge applies
  if (priceResult.ok && priceResult.pricingMode === 'sheet-matrix') {
    const subtotal = priceResult.totalPrice ?? 0;
    const unitPrice = priceResult.effectiveUnitPrice ?? 0;
    return { unitPrice, designPrice, subtotal, total: subtotal + designPrice };
  }

  if (sheetBased) {
    const matchedTier = priceResult.appliedTier;
    const subtotal = matchedTier?.price ?? 0;
    const tierFrom = Math.max(matchedTier?.from ?? 1, 1);
    return {
      unitPrice: subtotal / tierFrom,
      designPrice,
      subtotal,
      total: subtotal + designPrice,
    };
  }

  // ── Standard per-unit mode ──────────────────────────────────────────────
  // basePrice  = engine unit price (size/variant tier, may include qty discount)
  // surcharge  = print-type–aware extra (DTF | vinilo | bordado)
  // unitPrice  = basePrice + surcharge

  const matrixPricing =
    product.configurator.pricing?.mode === 'matrix' ? product.configurator.pricing : null;
  const rawEngineUnitPrice = priceResult.ok ? priceResult.unitPrice : 0;
  const useProductBaseFallback =
    !!matrixPricing &&
    (priceResult.appliedTier?.price ?? rawEngineUnitPrice) === 0 &&
    product.basePrice > 0;
  const engineUnitPrice = useProductBaseFallback ? product.basePrice : rawEngineUnitPrice;
  const engravingSurcharge =
    matrixPricing?.engravingSurcharge && matrixPricing.engravingSurcharge > 0
      ? matrixPricing.engravingSurcharge
      : 0;

  const { surcharge: printSurcharge, label: printSurchargeLabel } = getPrintSurcharge(
    product,
    selections
  );

  const basePrice = engineUnitPrice;
  const unitPrice = basePrice + printSurcharge;
  const productBaseSubtotal = basePrice * selections.quantity;
  const subtotal = unitPrice * selections.quantity;

  // ── Attribute option surcharges ──────────────────────────────────────────
  const attributes = product.configurator.attributes ?? [];
  const attributeSurcharges: Array<{ label: string; amount: number; detail: string }> = [];
  let attributeSurchargeTotal = 0;

  for (const attr of attributes) {
    const selectedId = selections.options[attr.id];
    if (!selectedId) continue;
    const opt = attr.options.find((o) => o.id === selectedId);
    if (!opt?.surcharge || opt.surcharge <= 0) continue;

    const surchargeType = opt.surchargeType ?? 'per_unit';
    let amount: number;
    let detail: string;

    if (surchargeType === 'fixed') {
      amount = opt.surcharge;
      detail = `+${opt.surcharge.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })}`;
    } else {
      amount = opt.surcharge * selections.quantity;
      detail = `${selections.quantity} × ${opt.surcharge.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })}`;
    }

    attributeSurcharges.push({ label: opt.label, amount, detail });
    attributeSurchargeTotal += amount;
  }

  // Quantity discount: compare engine price against first-tier base
  const activeTiers = resolveActiveTiers(product, selections);
  let quantityDiscount: number | undefined;
  let unitPriceBeforeDiscount: number | undefined;

  if (!useProductBaseFallback && activeTiers.length >= 2 && activeTiers[0]) {
    const baseTierPrice = activeTiers[0].price;
    if (baseTierPrice > 0 && engineUnitPrice < baseTierPrice) {
      const pct = Math.round((1 - engineUnitPrice / baseTierPrice) * 100);
      if (pct > 0) {
        quantityDiscount = pct;
        unitPriceBeforeDiscount = baseTierPrice + printSurcharge;
      }
    }
  }

  const total = subtotal + designPrice + attributeSurchargeTotal + engravingSurcharge;

  return {
    unitPrice,
    designPrice,
    subtotal,
    total,
    ...(engravingSurcharge > 0 ? { productBaseSubtotal, engravingSurcharge } : {}),
    ...(printSurcharge > 0 ? { basePrice, printSurcharge, printSurchargeLabel } : {}),
    ...(quantityDiscount != null ? { quantityDiscount, unitPriceBeforeDiscount } : {}),
    ...(attributeSurcharges.length > 0 ? { attributeSurcharges } : {}),
  };
}

// ============================================================================
// STEP VALIDATION
// ============================================================================

function attributeToOptionGroup(attr: ProductConfiguratorAttribute): OptionGroup | null {
  if (attr.type === 'freetext') return null;
  return {
    id: attr.id,
    label: attr.label,
    type: attr.type === 'select' ? 'text' : attr.type,
    values: attr.options.map((o) => ({
      id: o.id,
      label: o.label,
      value: o.value ?? o.label,
      previewImage: o.previewImage,
      unitsPerSheet: o.unitsPerSheet,
    })),
  };
}

function getVisibleSteps(
  steps: ConfiguratorStepId[],
  attributes: ProductConfiguratorAttribute[] | undefined,
  selectedOptions: Record<string, string>
): ConfiguratorStepId[] {
  if (!attributes || attributes.length === 0) return steps;
  return steps.filter((stepId) => {
    // Manejar tanto 'attribute:' como 'option:' (normalizeConfigurator convierte attribute: -> option:)
    const attrId = stepId.startsWith('attribute:')
      ? stepId.slice(10)
      : stepId.startsWith('option:')
        ? stepId.slice(7)
        : null;

    if (!attrId) return true;

    const attr = attributes.find((a) => a.id === attrId);
    if (!attr?.visibleWhen) return true;

    return Object.entries(attr.visibleWhen).every(
      ([key, values]) => selectedOptions[key] != null && values.includes(selectedOptions[key])
    );
  });
}

function isStepValid(
  stepId: ConfiguratorStepId,
  product: ConfigurableProduct,
  selections: ConfiguratorSelections
): boolean {
  if (stepId.startsWith('option:') || stepId.startsWith('attribute:')) {
    const id = stepId.startsWith('option:') ? stepId.slice(7) : stepId.slice(10);
    const attr = product.configurator.attributes?.find((a) => a.id === id);
    if (attr && attr.required === false) return true;
    return !!selections.options[id];
  }
  switch (stepId) {
    case 'design':
      if (selections.designMode === 'ready') return !!selections.designFile;
      if (selections.designMode === 'need-design') return true;
      if (selections.designMode === 'send-later') return true;
      return false;
    case 'placement': {
      if (!selections.placement) return false;
      const cfg = product.configurator.placement;
      if (cfg?.allowSize && cfg.sizeOptions.length > 0) return !!selections.placementSize;
      return true;
    }
    case 'quantity':
      // In size-grid mode, check total across all sizes instead of single quantity
      return false; // handled at call site via canGoNext override below
    case 'summary':
      return true;
    default:
      return true;
  }
}

// ============================================================================
// DRAFT RESTORE
// ============================================================================

/**
 * Reconstruye el estado del configurador desde un borrador guardado,
 * validando cada selección contra la configuración actual del producto
 * (el admin puede haber cambiado opciones desde que se guardó).
 * El archivo de diseño nunca se restaura (File no es serializable); si el
 * borrador estaba en modo "ready", el clamp de paso devuelve al usuario
 * al paso de diseño para re-subirlo.
 */
function computeRestoredState(
  product: ConfigurableProduct,
  draft: import('../../lib/configurator/draft').ConfiguratorDraft
): {
  selections: Pick<
    ConfiguratorSelections,
    'options' | 'designMode' | 'designNotes' | 'placement' | 'placementSize' | 'quantity'
  >;
  sizeQuantities: Record<string, number>;
  currentStep: number;
} | null {
  const configurator = product.configurator;
  const optionGroups = configurator.options ?? [];
  const attributes = configurator.attributes ?? [];

  // Opciones: solo ids que sigan existiendo (freetext acepta cualquier string)
  const options: Record<string, string> = {};
  for (const [key, value] of Object.entries(draft.options ?? {})) {
    if (typeof value !== 'string' || !value) continue;
    const attr = attributes.find((a) => a.id === key);
    const group = optionGroups.find((g) => g.id === key);
    if (key === 'print_type') {
      const technique =
        attr?.options.find((o) => o.id === value) ?? group?.values.find((o) => o.id === value);
      if (!technique || !offeredPrint(technique)) continue;
    }
    const validInAttr = attr?.type === 'freetext' || attr?.options?.some((o) => o.id === value);
    const validInGroup = group?.values?.some((v) => v.id === value);
    if (validInAttr || validInGroup) options[key] = value;
  }

  const designMode: DesignMode =
    draft.designMode === 'ready' ||
    draft.designMode === 'need-design' ||
    draft.designMode === 'send-later'
      ? draft.designMode
      : null;

  const placementValid = configurator.placement?.options?.some((o) => o.id === draft.placement);
  const placement = placementValid ? draft.placement : undefined;
  const placementSize =
    placement && configurator.placement?.sizeOptions?.includes(draft.placementSize ?? '')
      ? draft.placementSize
      : undefined;

  const minQty = configurator.quantity.min;
  const quantity = Math.max(Number(draft.quantity) || minQty, minQty);

  // Tallas (modo grid): solo tallas que existan y cantidades válidas
  const sizeAttr = findSizeAttribute(attributes, optionGroups);
  const isGrid = !!sizeAttr && !configurator.quantity.sheetBased;
  const sizeQuantities: Record<string, number> = {};
  if (isGrid && sizeAttr) {
    for (const [sizeId, qty] of Object.entries(draft.sizeQuantities ?? {})) {
      const n = Number(qty);
      if (Number.isFinite(n) && n > 0 && sizeAttr.options?.some((o) => o.id === sizeId)) {
        sizeQuantities[sizeId] = Math.floor(n);
      }
    }
  }

  const sizeTotal = Object.values(sizeQuantities).reduce((s, q) => s + q, 0);
  const hasContent =
    Object.keys(options).length > 0 || !!designMode || !!placement || sizeTotal > 0;
  if (!hasContent) return null;

  const selections: ConfiguratorSelections = {
    options,
    designMode,
    designNotes: typeof draft.designNotes === 'string' ? draft.designNotes : undefined,
    placement,
    placementSize,
    quantity,
  };

  // Paso seguro: nunca más allá del primer paso inválido
  const visible = getVisibleSteps(configurator.steps, attributes, options);
  const steps =
    isGrid && sizeAttr
      ? visible.filter((s) => s !== `attribute:${sizeAttr.id}` && s !== `option:${sizeAttr.id}`)
      : visible;

  let firstInvalid = Math.max(steps.length - 1, 0);
  for (let i = 0; i < steps.length; i++) {
    const stepId = steps[i];
    if (!stepId) continue;
    let valid: boolean;
    if (stepId === 'quantity') {
      valid = isGrid ? sizeTotal >= minQty : quantity >= minQty;
    } else {
      valid = isStepValid(stepId, product, selections);
    }
    if (!valid) {
      firstInvalid = i;
      break;
    }
  }

  const savedStep = Number.isFinite(draft.currentStep) ? Math.max(draft.currentStep, 0) : 0;
  const currentStep = Math.min(savedStep, firstInvalid, Math.max(steps.length - 1, 0));

  return {
    selections: {
      options,
      designMode,
      designNotes: selections.designNotes,
      placement,
      placementSize,
      quantity,
    },
    sizeQuantities,
    currentStep,
  };
}

// ============================================================================
// MAIN COMPONENT
// ============================================================================

export default function ProductConfigurator({ productId }: ProductConfiguratorProps) {
  const draftKey = productId;
  const [product, setProduct] = useState<ConfigurableProduct | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentStep, setCurrentStep] = useState(0);
  const [isAddingToCart, setIsAddingToCart] = useState(false);
  const [addedToCart, setAddedToCart] = useState(false);
  /** Summary of sizes added in last cart action, for the success screen */
  const [lastAddedSizes, setLastAddedSizes] = useState<Array<{ label: string; qty: number }>>([]);

  const [selections, setSelections] = useState<ConfiguratorSelections>({
    options: {},
    designMode: null,
    quantity: 1,
  });

  /** Per-size quantities when product has a size attribute (textile grid mode) */
  const [sizeQuantities, setSizeQuantities] = useState<Record<string, number>>({});
  const customizeTrackedRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function fetchProduct() {
      try {
        const docRef = doc(db, 'products', productId);
        const snap = await getDoc(docRef);

        if (!snap.exists()) {
          if (!cancelled) setError('Producto no encontrado');
          return;
        }

        const data = snap.data();
        if (!workshopCategory(data.slug)) { if (!cancelled) location.replace('/productos'); return; }
        if (data.slug === treatsSlug) {
          location.replace('/producto/' + treatsSlug);
          return;
        }
        if (data.active === false) {
          if (!cancelled) setError('Este producto ya no está disponible.');
          return;
        }

        let configuratorRaw = data.configurator;
        if (!configuratorRaw && data.configuratorId) {
          const cfgSnap = await getDoc(doc(db, 'product_configurators', data.configuratorId));
          if (cfgSnap.exists()) configuratorRaw = cfgSnap.data().configurator;
        }

        if (!configuratorRaw) {
          if (!cancelled) setError('Este producto no tiene configurador');
          return;
        }

        const configurator = workshopConfig(data.slug,configuratorRaw);

        if (!cancelled) {
          const p: ConfigurableProduct = {
            id: snap.id,
            name: shopName(data.slug) ?? data.name,
            description: workshopText(data.description || '', data.slug),
            images: Array.isArray(data.images)
              ? data.images
                  .filter((img: unknown): img is string => typeof img === 'string')
                  .map((img) => safeImageSrc(img))
              : [],
            slug: data.slug || '',
            basePrice: data.basePrice || 0,
            configurator,
          };
          const feature = getFeaturedProduct(p.slug);
          if (feature) {p.name = feature.name; p.basePrice=feature.price??p.basePrice;}
          p.images = galleryImages(p.slug, p.images);
          setProduct(p);

          // Restaurar borrador guardado (si existe y sigue siendo válido).
          // Un borrador corrupto o incompatible jamás debe impedir cargar el producto.
          let restored: ReturnType<typeof computeRestoredState> = null;
          try {
            const draft = loadConfiguratorDraft(draftKey);
            restored = draft ? computeRestoredState(p, draft) : null;
          } catch (draftErr) {
            logger.warn('[Configurator] Draft restore failed, starting fresh', {
              error: String(draftErr),
            });
            clearConfiguratorDraft(draftKey);
          }
          const params = new URLSearchParams(location.search);
          const requested = params.get('version');
          const mini = data.slug === miniSlug;
          if (mini && restored && (requested || !restored.selections.options.tamano)) {
            restored.selections.options.tamano = editionFor(requested).id;
            restored.selections.quantity = initialQuantity(
              params.get('cantidad'),
              configurator.quantity.min
            );
            restored.currentStep = 0;
          }
          if (restored) {
            setSelections((prev) => ({ ...prev, ...restored.selections }));
            setSizeQuantities(restored.sizeQuantities);
            setCurrentStep(feature ? Math.min(3, restored.currentStep) : restored.currentStep);
            // Los pasos previos ya emitieron su evento en la sesión original
            maxStepTrackedRef.current = restored.currentStep - 1;
            notify.info('Hemos recuperado tu configuración anterior');
            trackCustomEvent('ConfiguratorResumed', {
              product_id: p.id,
              product_name: p.name,
              resumed_step: restored.currentStep + 1,
            });
          } else {
            setSelections((prev) => ({
              ...prev,
              options: mini ? { tamano: editionFor(requested).id } : prev.options,
              quantity: initialQuantity(
                new URLSearchParams(location.search).get('cantidad'),
                configurator.quantity.min
              ),
            }));
          }
        }
      } catch (err) {
        logger.error('[Configurator] Error loading product', err);
        if (!cancelled) setError('Error al cargar el producto');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchProduct();
    return () => {
      cancelled = true;
    };
  }, [productId, draftKey]);

  const allSteps = product?.configurator.steps ?? [];
  const attributes = product?.configurator.attributes;
  const optionGroups = product?.configurator.options ?? [];

  /** Detected size attribute — triggers the textile grid mode (checks V2 attrs + V1 option groups) */
  const sizeAttribute = useMemo(
    () => findSizeAttribute(attributes, optionGroups),
    [attributes, optionGroups]
  );
  /** In grid mode, the size step is folded into StepSizeGrid; remove it from wizard */
  const isSizeGrid = !!sizeAttribute && !product?.configurator.quantity.sheetBased;

  const steps = useMemo(() => {
    const visible = getVisibleSteps(allSteps, attributes, selections.options);
    if (!isSizeGrid || !sizeAttribute) return visible;
    // Remove both V1 (option:X) and V2 (attribute:X) size steps — handled inside StepSizeGrid
    return visible.filter(
      (s) => s !== `attribute:${sizeAttribute.id}` && s !== `option:${sizeAttribute.id}`
    );
  }, [allSteps, attributes, selections.options, isSizeGrid, sizeAttribute]);

  /** Total units across all sizes (for grid mode) */
  const sizeGridTotal = useMemo(
    () => Object.values(sizeQuantities).reduce((s, q) => s + q, 0),
    [sizeQuantities]
  );

  const sizes = useMemo(() => {
    if (!product || !isSizeGrid || !sizeAttribute) return null;
    return getSizePricing(
      product.configurator,
      sizeAttribute,
      selections.options,
      sizeQuantities,
      getPrintSurcharge(product, selections).surcharge
    );
  }, [product, isSizeGrid, sizeAttribute, selections, sizeQuantities]);
  const sizeGridUnitPrice = sizes?.average ?? 0;

  // Clamp currentStep if visible steps shrink
  useEffect(() => {
    if (!getFeaturedProduct(product?.slug) && steps.length > 0 && currentStep >= steps.length) {
      setCurrentStep(steps.length - 1);
    }
  }, [steps.length, currentStep, product?.slug]);

  const currentStepId = steps[currentStep] as ConfiguratorStepId | undefined;

  const pricing = useMemo(() => {
    if (!product) return null;
    // In size-grid mode, use the total across all sizes for pricing so the sidebar
    // shows the correct tier, unit price, and subtotal.
    if (sizes && sizeGridTotal > 0) {
      const designPrice =
        selections.designMode === 'need-design'
          ? product.configurator.design.designServicePrice
          : 0;
      return {
        unitPrice: sizes.average,
        designPrice,
        subtotal: sizes.subtotal,
        total: sizes.subtotal + designPrice,
      } as ConfiguratorPricing;
    }
    return calculatePricing(product, selections);
  }, [product, selections, isSizeGrid, sizeAttribute, sizeGridTotal, sizes]);

  useEffect(() => {
    if (!product || !pricing) return;

    const hasStartedCustomization =
      Object.values(selections.options).some(Boolean) ||
      Boolean(selections.designMode) ||
      Boolean(selections.placement) ||
      Boolean(selections.placementSize) ||
      sizeGridTotal > 0 ||
      currentStep > 0;

    if (!hasStartedCustomization) return;

    const catalogId = product.slug || product.id;
    if (customizeTrackedRef.current === catalogId) return;
    customizeTrackedRef.current = catalogId;

    const quantity = Math.max(isSizeGrid ? sizeGridTotal || 1 : selections.quantity || 1, 1);
    const unitPrice =
      isSizeGrid && sizeGridUnitPrice > 0
        ? sizeGridUnitPrice
        : pricing.total / Math.max(quantity, 1);

    // MiniOrder conoce los precios finales del pack y emite su propio evento de Meta.
    if (product.slug === miniSlug) GA4.trackDesignCreated(product.name);
    else trackCustomizeProduct(
      {
        id: product.id,
        slug: catalogId,
        productSlug: catalogId,
        name: product.name,
        price: unitPrice,
        basePrice: product.basePrice,
      },
      quantity,
      unitPrice
    );

    // Klaviyo: base del flow de recuperación de configuraciones abandonadas.
    // Solo llega a perfiles que Klaviyo ya conoce (login o formulario previo).
    const authEmail = getAuth().currentUser?.email;
    if (authEmail) klaviyoIdentify(authEmail);
    klaviyoStartedConfigurator({
      productId: product.id,
      productName: product.name,
      price: unitPrice,
      imageUrl: safeImageSrc(product.images[0]),
      configuratorUrl: `https://imprimearte.es/configurar/${product.id}`,
    });
  }, [product, pricing, selections, isSizeGrid, sizeGridTotal, sizeGridUnitPrice, currentStep]);

  // En productos por texto (banderín), la cantidad no define precio.
  // Forzamos cantidad mínima para evitar inconsistencias visuales y de carrito.
  useEffect(() => {
    if (!product || !pricing || pricing.letterCount == null) return;
    const fixedQuantity = product.configurator.quantity.min;
    if (selections.quantity !== fixedQuantity) {
      setSelections((prev) =>
        prev.quantity === fixedQuantity ? prev : { ...prev, quantity: fixedQuantity }
      );
    }
  }, [product, pricing?.letterCount, selections.quantity]);

  const canGoNext = useMemo(() => {
    if (!currentStepId || !product) return false;
    if (currentStepId === 'quantity') {
      const min = product.configurator.quantity.min;
      return isSizeGrid ? !!sizes?.valid : selections.quantity >= min;
    }
    return isStepValid(currentStepId, product, selections);
  }, [currentStepId, product, isSizeGrid, sizes, selections]);
  const isLastStep = currentStep === steps.length - 1;

  // ── Funnel: evento por paso completado (solo primera vez por paso) ─────────
  // Permite ver en Meta Events Manager dónde abandona la gente el configurador.
  const maxStepTrackedRef = useRef(-1);
  const stepsRef = useRef(steps);
  stepsRef.current = steps;
  const selectionsRef = useRef(selections);
  selectionsRef.current = selections;
  const currentStepRef = useRef(currentStep);
  currentStepRef.current = currentStep;

  const trackStepCompleted = useCallback(
    (fromIndex: number) => {
      if (!product) return;
      if (fromIndex <= maxStepTrackedRef.current) return;
      maxStepTrackedRef.current = fromIndex;

      const stepId = stepsRef.current[fromIndex];
      if (!stepId) return;
      const semanticId = stepId.startsWith('option:')
        ? stepId.slice(7)
        : stepId.startsWith('attribute:')
          ? stepId.slice(10)
          : stepId;

      const params: Record<string, string | number> = {
        product_id: product.id,
        product_name: product.name,
        step_id: semanticId,
        step_index: fromIndex + 1,
        steps_total: stepsRef.current.length,
      };
      if (stepId === 'design' && selectionsRef.current.designMode) {
        params.design_mode = selectionsRef.current.designMode;
      }
      trackCustomEvent('ConfiguratorStepCompleted', params);
    },
    [product]
  );

  const goNext = useCallback(() => {
    if (canGoNext && !isLastStep) {
      trackStepCompleted(currentStep);
      setCurrentStep((s) => s + 1);
    }
  }, [canGoNext, isLastStep, currentStep, trackStepCompleted]);

  const goBack = useCallback(() => {
    if (currentStep > 0) setCurrentStep((s) => s - 1);
  }, [currentStep]);

  const goToStep = useCallback(
    (index: number) => {
      if (index < currentStep) setCurrentStep(index);
    },
    [currentStep]
  );

  // ── Auto-avance: seleccionar una opción única avanza solo al siguiente paso ──
  // Elimina el click "Siguiente" en pasos de selección simple. El timer se
  // cancela si el usuario navega manualmente antes de que dispare.
  const autoAdvanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // El timer lee la validez vigente al disparar, no la del momento del click
  const canAdvanceRef = useRef(false);

  useEffect(() => {
    canAdvanceRef.current = canGoNext && !isLastStep;
  }, [canGoNext, isLastStep]);

  useEffect(() => {
    return () => {
      if (autoAdvanceTimer.current) clearTimeout(autoAdvanceTimer.current);
    };
  }, []);

  const scheduleAutoAdvance = useCallback(
    (fromIndex: number) => {
      if (autoAdvanceTimer.current) clearTimeout(autoAdvanceTimer.current);
      autoAdvanceTimer.current = setTimeout(() => {
        if (!canAdvanceRef.current) return;
        // Solo avanza si seguimos en el mismo paso desde el que se seleccionó
        if (currentStepRef.current !== fromIndex) return;
        trackStepCompleted(fromIndex);
        setCurrentStep(fromIndex + 1);
      }, 350);
    },
    [trackStepCompleted]
  );

  // ── Persistir borrador en localStorage (recuperable si el usuario se va) ──
  useEffect(() => {
    if (!product || addedToCart) return;
    const hasStarted =
      Object.values(selections.options).some(Boolean) ||
      Boolean(selections.designMode) ||
      Boolean(selections.placement) ||
      Object.values(sizeQuantities).some((q) => q > 0) ||
      currentStep > 0;
    if (!hasStarted) return;

    saveConfiguratorDraft(draftKey, {
      currentStep,
      options: selections.options,
      designMode: selections.designMode,
      designNotes: selections.designNotes,
      placement: selections.placement,
      placementSize: selections.placementSize,
      quantity: selections.quantity,
      sizeQuantities,
    });
  }, [product, addedToCart, selections, sizeQuantities, currentStep, draftKey]);

  // Selection handlers
  const setOption = useCallback(
    (groupId: string, valueId: string) => {
      setSelections((prev) => {
        const newOptions = { ...prev.options, [groupId]: valueId };
        // Limpiar selecciones de atributos que dependen de este
        const dependents =
          attributes?.filter((a) => a.visibleWhen && groupId in a.visibleWhen) ?? [];
        for (const dep of dependents) {
          delete newOptions[dep.id];
        }

        // Auto-correct placement when switching to bordado
        let placement = prev.placement;
        if (groupId === 'print_type' && valueId === 'bordado' && product?.configurator.placement) {
          const allowed = product.configurator.placement.options.filter((o) => o.embroideryAllowed);
          const currentStillAllowed = allowed.some((o) => o.id === placement);
          if (!currentStillAllowed && allowed[0]) {
            placement = allowed[0].id;
          }
        }

        return { ...prev, options: newOptions, placement };
      });
    },
    [attributes, product]
  );

  const setDesignMode = useCallback((mode: DesignMode) => {
    setSelections((prev) => ({
      ...prev,
      designMode: mode,
      designFile: mode === 'ready' ? prev.designFile : undefined,
      referenceFiles: mode === 'need-design' ? prev.referenceFiles : undefined,
      designNotes: mode === 'need-design' ? prev.designNotes : undefined,
    }));
  }, []);

  const setDesignFile = useCallback((file: File | undefined) => {
    setSelections((prev) => ({ ...prev, designFile: file }));
  }, []);

  const setReferenceFiles = useCallback((files: File[]) => {
    setSelections((prev) => ({ ...prev, referenceFiles: files }));
  }, []);

  const setDesignNotes = useCallback((notes: string) => {
    setSelections((prev) => ({ ...prev, designNotes: notes }));
  }, []);

  const setPlacement = useCallback((placement: string) => {
    setSelections((prev) => ({ ...prev, placement, placementSize: undefined }));
  }, []);

  const setPlacementSize = useCallback((placementSize: string) => {
    setSelections((prev) => ({ ...prev, placementSize }));
  }, []);

  const setQuantity = useCallback((quantity: number) => {
    setSelections((prev) => ({ ...prev, quantity }));
  }, []);

  const setSizeQuantity = useCallback((sizeId: string, qty: number) => {
    setSizeQuantities((prev) => ({ ...prev, [sizeId]: qty }));
  }, []);

  // ── Shared: build base customization from current selections ──────────────
  const buildBaseCustomization = useCallback(
    (
      opts: Record<string, string>,
      uploadedDesignUrl: string | undefined,
      includeDesignServicePrice: boolean,
      pricingRef: typeof pricing
    ) => {
      const customization: Record<string, unknown> = { configuratorId: product!.id };

      // All selected options
      for (const group of optionGroups) {
        const valueId = opts[group.id];
        if (valueId) {
          const val = group.values.find((v) => v.id === valueId);
          customization[`option_${group.id}`] = valueId;
          customization[`option_${group.id}_label`] = val?.label;
        }
      }
      // V2 attributes (not in optionGroups)
      if (attributes) {
        for (const attr of attributes) {
          if (!optionGroups.find((g) => g.id === attr.id)) {
            const valueId = opts[attr.id];
            if (valueId) {
              const opt = attr.options.find((o) => o.id === valueId);
              customization[`option_${attr.id}`] = valueId;
              customization[`option_${attr.id}_label`] = opt?.label;
            }
          }
        }
      }

      if (selections.designMode === 'ready') {
        customization.designMode = 'ready';
        customization.uploadedImage = uploadedDesignUrl || null;
      }
      if (selections.designMode === 'need-design') {
        customization.designMode = 'need-design';
        customization.designNotes = selections.designNotes || '';
        if (includeDesignServicePrice) {
          customization.designServicePrice = pricingRef?.designPrice ?? 0;
        }
      }
      if (selections.designMode === 'send-later') {
        customization.designMode = 'send-later';
      }
      if (selections.placement) {
        const placementOpt = product!.configurator.placement?.options.find(
          (o) => o.id === selections.placement
        );
        customization.placement = selections.placement;
        customization.placementLabel = placementOpt?.label;
        if (selections.placementSize) customization.placementSize = selections.placementSize;
      }
      return customization;
    },
    [product, optionGroups, attributes, selections]
  );

  // Add to cart
  const handleAddToCart = useCallback(async () => {
    if (!product || !pricing) return;

    const isTextBannerPricing = pricing.letterCount != null && pricing.letterUnitPrice != null;
    setIsAddingToCart(true);

    try {
      // Upload design file once
      let uploadedDesignUrl: string | undefined;
      if (selections.designMode === 'ready' && selections.designFile) {
        const uid = getAuth().currentUser?.uid;
        const timestamp = Date.now();
        const fileName = `${timestamp}_${selections.designFile.name}`;
        const path = uid
          ? `personalizaciones/${uid}/${product.slug || product.id}/${fileName}`
          : `configurator-uploads/${product.id}/${fileName}`;
        const fileRef = storageRef(storage, path);
        await uploadBytes(fileRef, selections.designFile);
        uploadedDesignUrl = await getDownloadURL(fileRef);
      }

      // ── SIZE GRID MODE: add one cart item per size with qty > 0 ───────────
      if (isSizeGrid && sizeAttribute) {
        const selectedSizes = sizeAttribute.options.filter(
          (opt) => (sizeQuantities[opt.id] ?? 0) > 0
        );
        if (selectedSizes.length === 0) {
          notify.error('Indica al menos una talla con cantidad mayor a 0.');
          return;
        }

        if (!sizes?.valid) {
          notify.error('Revisa las tallas y las cantidades');
          return;
        }
        const groupId = crypto.randomUUID();
        let isFirstSize = true;

        for (const sizeOpt of selectedSizes) {
          const qty = sizeQuantities[sizeOpt.id]!;
          const unitPrice =
            sizes.unitPrices[sizeOpt.id]! + (isFirstSize ? pricing.designPrice / qty : 0);
          const sizeOptions = { ...selections.options, [sizeAttribute.id]: sizeOpt.id };
          const customization = buildBaseCustomization(
            sizeOptions,
            uploadedDesignUrl,
            isFirstSize, // design service price only on first item
            pricing
          );
          customization.groupId = groupId;
          const variantKey =
            buildVariantKey(product.id, sizeOptions, selections.placement) + ':' + groupId;

          addToCart({
            id: product.id,
            slug: product.slug || product.id,
            productSlug: product.slug || product.id,
            name: product.name,
            price: unitPrice,
            quantity: qty,
            image: safeImageSrc(product.images[0]),
            variantKey,
            variantName: sizeOpt.label,
            customization: customization as any,
          });

          isFirstSize = false;
        }

        setLastAddedSizes(
          selectedSizes.map((opt) => ({ label: opt.label, qty: sizeQuantities[opt.id] ?? 0 }))
        );
        clearConfiguratorDraft(draftKey);
        setAddedToCart(true);
        logger.info('[Configurator] Added size grid items to cart', {
          productId: product.id,
          sizes: selectedSizes.map((o) => ({ id: o.id, qty: sizeQuantities[o.id] })),
          totalQty: sizeGridTotal,
          unitPrice: sizeGridUnitPrice,
        });
        return;
      }

      // ── STANDARD MODE ─────────────────────────────────────────────────────
      const priceValidation = getUnitPrice(
        product.configurator,
        selections.options,
        selections.quantity
      );
      if (!isTextBannerPricing && !priceValidation.ok) {
        notify.error(
          priceValidation.error?.message || 'No se pudo resolver el precio para esta configuración'
        );
        return;
      }

      const customization = buildBaseCustomization(
        selections.options,
        uploadedDesignUrl,
        true,
        pricing
      );

      if (!isTextBannerPricing && priceValidation.pricingMode === 'sheet-matrix') {
        if (priceValidation.unitsPerSheet)
          customization.unitsPerSheet = priceValidation.unitsPerSheet;
        if (priceValidation.sheetsNeeded) customization.sheetsNeeded = priceValidation.sheetsNeeded;
      }

      if (isTextBannerPricing) {
        customization.letterCount = pricing.letterCount;
        customization.letterUnitPrice = pricing.letterUnitPrice;
        customization.giftImagePennants =
          pricing.giftImagePennants ?? TEXT_BANNER_GIFT_IMAGE_PENNANTS;
      }

      const isSheetBased = product.configurator.quantity.sheetBased;
      const unitsPerSheet = getUnitsPerSheet(optionGroups, selections.options);
      const cartQuantity = isTextBannerPricing
        ? product.configurator.quantity.min
        : isSheetBased && unitsPerSheet
          ? selections.quantity * unitsPerSheet
          : selections.quantity;
      if (!isTextBannerPricing && isSheetBased) customization.sheets = selections.quantity;

      const variantKey =
        buildVariantKey(product.id, selections.options, selections.placement) +
        ':' +
        crypto.randomUUID();

      addToCart({
        id: product.id,
        slug: product.slug || product.id,
        productSlug: product.slug || product.id,
        name: product.name,
        price: pricing.total / Math.max(cartQuantity, 1),
        quantity: cartQuantity,
        image: safeImageSrc(product.images[0]),
        variantKey,
        customization: customization as any,
      });

      setLastAddedSizes([]);
      clearConfiguratorDraft(draftKey);
      setAddedToCart(true);
      logger.info('[Configurator] Added to cart', {
        productId: product.id,
        quantity: cartQuantity,
        total: pricing.total,
      });
    } catch (err) {
      logger.error('[Configurator] Error adding to cart', err);
      notify.error('Error al añadir al carrito. Inténtalo de nuevo.');
    } finally {
      setIsAddingToCart(false);
    }
  }, [
    product,
    pricing,
    selections,
    optionGroups,
    isSizeGrid,
    sizeAttribute,
    sizeQuantities,
    sizes,
    sizeGridUnitPrice,
    sizeGridTotal,
    buildBaseCustomization,
    draftKey,
  ]);

  // ============================================================================
  // RENDER
  // ============================================================================

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader className="w-8 h-8 text-indigo-500 animate-spin" />
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center">
        <AlertTriangle className="w-12 h-12 text-amber-500 mx-auto mb-4" />
        <h2 className="text-xl font-bold text-gray-900 mb-2">
          {error || 'Producto no disponible'}
        </h2>
        <p className="text-gray-500 mb-6">No pudimos cargar este producto.</p>
        <a href="/" className="text-indigo-600 font-medium hover:underline">
          Volver al inicio
        </a>
      </div>
    );
  }

  if(product.slug===miniSlug)return <Suspense fallback={<p>Abriendo el estudio…</p>}><MiniOrder product={product}/></Suspense>;
  if (getFeaturedProduct(product.slug) && pricing) {
    return (
      <Suspense fallback={<div className="p-12 text-center">Preparando el producto…</div>}>
        <Studio
          product={product}
          selections={selections}
          pricing={pricing}
          sizes={sizes}
          sizeQuantities={sizeQuantities}
          onSize={setSizeQuantity}
          onOption={setOption}
          onQuantity={setQuantity}
          onPlacement={setPlacement}
          onFile={setDesignFile}
          onNotes={setDesignNotes}
          onMode={setDesignMode}
          onStep={setCurrentStep}
          step={currentStep}
          busy={isAddingToCart}
          added={addedToCart}
          onAdd={handleAddToCart}
          surcharge={(id) => getPrintSurcharge(product, { ...selections, placement: id }).surcharge}
        />
      </Suspense>
    );
  }

  if (addedToCart) {
    const isSheetBased = product.configurator.quantity.sheetBased;
    const uph = getUnitsPerSheet(optionGroups, selections.options);

    // Summary label shown in the success screen
    let qtyLabel: string;
    if (isSizeGrid && lastAddedSizes.length > 0) {
      const totalAdded = lastAddedSizes.reduce((s, r) => s + r.qty, 0);
      qtyLabel = `${totalAdded} unidades (${lastAddedSizes.map((r) => `${r.label}: ${r.qty}`).join(', ')})`;
    } else if (isSheetBased) {
      qtyLabel = `${selections.quantity} ${selections.quantity === 1 ? 'hoja' : 'hojas'}${uph ? ` (${selections.quantity * uph} uds.)` : ''}`;
    } else {
      qtyLabel = `${selections.quantity} unidades`;
    }

    const handleAddAnotherVariant = () => {
      // Reset only size quantities (keep color, design, placement) → go back to quantity step
      setSizeQuantities({});
      setAddedToCart(false);
      setLastAddedSizes([]);
      const quantityStepIndex = steps.findIndex((s) => s === 'quantity');
      setCurrentStep(quantityStepIndex >= 0 ? quantityStepIndex : steps.length - 2);
    };

    return (
      <div className="max-w-lg mx-auto px-4 py-16 text-center">
        <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
          <svg
            className="w-8 h-8 text-green-600"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
          </svg>
        </div>
        <h2 className="text-2xl font-bold text-gray-900 mb-2">¡Añadido al carrito!</h2>
        <p className="text-gray-500 mb-1 font-medium">{product.name}</p>
        <p className="text-gray-400 text-sm mb-8">{qtyLabel}</p>

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <a href="/checkout" className="ia-cta">
            Revisar pedido y pagar
          </a>
          <a className="px-6 py-3 font-semibold" href="/cart">
            Ver mi carrito
          </a>
          {isSizeGrid && (
            <button
              type="button"
              onClick={handleAddAnotherVariant}
              className="px-6 py-3 bg-emerald-600 text-white font-semibold rounded-xl hover:bg-emerald-700 transition-colors"
            >
              Añadir otro color / variante
            </button>
          )}
          <a
            href="/"
            className="px-6 py-3 bg-gray-100 text-gray-700 font-semibold rounded-xl hover:bg-gray-200 transition-colors"
          >
            Seguir comprando
          </a>
        </div>
      </div>
    );
  }

  const needsSelection =
    (getFeaturedProduct(product.slug)?.shortName === 'Figuras 3D' && !selections.options.tamano) ||
    (isSizeGrid
      ? !sizes?.valid
      : product.configurator.pricing?.mode === 'matrix' &&
        !getUnitPrice(product.configurator, selections.options, selections.quantity).ok);
  const waitingText = isSizeGrid
    ? 'Elige las tallas para calcular el precio'
    : 'Elige una opción para ver el total';
  const previewImage = getPreviewImage(optionGroups, selections.options, product.images[0]);
  const unitsPerSheet = getUnitsPerSheet(optionGroups, selections.options);
  const isSheetBased = product.configurator.quantity.sheetBased;

  // Resumen de selecciones para la tarjeta de preview móvil ("Negro · DTF")
  const selectedLabels: string[] = [];
  for (const [groupId, valueId] of Object.entries(selections.options)) {
    if (!valueId) continue;
    const attr = attributes?.find((a) => a.id === groupId);
    const label =
      attr?.options?.find((o) => o.id === valueId)?.label ??
      optionGroups.find((g) => g.id === groupId)?.values?.find((v) => v.id === valueId)?.label ??
      (attr?.type === 'freetext' ? valueId : undefined);
    if (label) selectedLabels.push(label);
  }

  return (
    <div className="ia-config max-w-6xl mx-auto px-4 py-2 sm:py-8 overflow-x-hidden">
      {/* Header */}
      <div className="mb-3">
        <a
          href={product.slug ? `/producto/${product.slug}` : '/'}
          className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-3"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver al producto
        </a>
        <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">{product.name}</h1>
        {product.slug === figureSlug && <FigureGallery compact />}
      </div>

      {/* Step progress */}
      <div className="mb-3">
        <StepProgress
          steps={steps}
          currentStep={currentStep}
          optionGroups={optionGroups}
          attributes={attributes}
          onStepClick={goToStep}
        />
      </div>

      {/* Trust signals — visible en todo el flujo */}
      <div className="mb-3">
        <TrustStrip />
      </div>

      {/* Preview móvil — ver lo que configuras; en desktop lo cubre el sidebar */}
      {previewImage && (
        <div className="lg:hidden mb-3 flex items-center gap-3 bg-white rounded-2xl shadow-sm border border-gray-200 p-3">
          {/\.(mp4|webm|ogg)(\?|$)/i.test(previewImage) ? (
            <video
              src={previewImage}
              className="w-20 h-20 object-contain rounded-xl bg-gray-50 shrink-0"
              autoPlay
              muted
              loop
              playsInline
            />
          ) : (
            <img
              key={previewImage}
              src={previewImage}
              alt={product.name}
              className="w-20 h-20 object-contain rounded-xl bg-gray-50 shrink-0"
            />
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-900 leading-snug line-clamp-2">
              {product.name}
            </p>
            {selectedLabels.length > 0 && (
              <p className="text-xs text-gray-500 truncate mt-0.5">{selectedLabels.join(' · ')}</p>
            )}
          </div>
        </div>
      )}

      {/* Content: block on mobile, grid on desktop */}
      <div className="lg:grid lg:grid-cols-5 lg:gap-8">
        {/* Step content */}
        <div className="lg:col-span-3 pb-[80px] sm:pb-0 min-w-0">
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 sm:p-7">
            {/* Option / Attribute steps */}
            {(currentStepId?.startsWith('option:') || currentStepId?.startsWith('attribute:')) &&
              (() => {
                const id = currentStepId!.startsWith('option:')
                  ? currentStepId!.slice(7)
                  : currentStepId!.slice(10);

                // Check V2 attributes first (freetext needs special rendering)
                const attr = attributes?.find((a) => a.id === id);
                if (attr?.type === 'freetext') {
                  return (
                    <StepFreetext
                      attribute={attr}
                      value={selections.options[id] ?? ''}
                      onChange={(val) => setOption(id, val)}
                    />
                  );
                }

                // Standard option group (legacy or V2 non-freetext)
                const group = attr
                  ? attributeToOptionGroup(attr)
                  : (optionGroups.find((g) => g.id === id) ?? null);
                if (!group) return null;
                return (
                  <StepOption
                    group={
                      id === 'print_type'
                        ? { ...group, values: group.values.filter(offeredPrint) }
                        : group
                    }
                    selected={selections.options[id]}
                    onSelect={(valueId) => {
                      setOption(id, valueId);
                      scheduleAutoAdvance(currentStep);
                    }}
                  />
                );
              })()}

            {currentStepId === 'design' && (
              <StepDesign
                config={product.configurator.design}
                designMode={selections.designMode}
                designFile={selections.designFile}
                referenceFiles={selections.referenceFiles || []}
                designNotes={selections.designNotes || ''}
                onDesignModeChange={setDesignMode}
                onDesignFileChange={setDesignFile}
                onReferenceFilesChange={setReferenceFiles}
                onDesignNotesChange={setDesignNotes}
              />
            )}

            {currentStepId === 'placement' && product.configurator.placement && (
              <StepPlacement
                config={product.configurator.placement}
                selected={selections.placement}
                selectedSize={selections.placementSize}
                printType={selections.options['print_type']}
                onSelect={(p) => {
                  setPlacement(p);
                  scheduleAutoAdvance(currentStep);
                }}
                onSizeSelect={(s) => {
                  setPlacementSize(s);
                  scheduleAutoAdvance(currentStep);
                }}
              />
            )}

            {currentStepId === 'quantity' && isSizeGrid && sizeAttribute ? (
              <StepSizeGrid
                sizeAttribute={sizeAttribute}
                sizeQuantities={sizeQuantities}
                prices={sizes!}
                requestedQuantity={selections.quantity}
                minQuantity={product.configurator.quantity.min}
                onSizeQuantityChange={setSizeQuantity}
              />
            ) : (
              currentStepId === 'quantity' && (
                <StepQuantity
                  config={product.configurator.quantity}
                  quantity={selections.quantity}
                  optionGroups={optionGroups}
                  selectedOptions={selections.options}
                  unitsPerSheet={unitsPerSheet}
                  pricing={pricing}
                  onQuantityChange={setQuantity}
                />
              )
            )}

            {currentStepId === 'summary' && pricing && (
              <StepSummary
                product={product}
                selections={selections}
                pricing={pricing}
                isAddingToCart={isAddingToCart}
                onAddToCart={handleAddToCart}
                sizeGridAttribute={isSizeGrid ? sizeAttribute : undefined}
                sizeQuantities={isSizeGrid ? sizeQuantities : undefined}
                sizeGridTotal={isSizeGrid ? sizeGridTotal : undefined}
              />
            )}
          </div>

          {/* Desktop nav buttons */}
          {currentStepId !== 'summary' && (
            <div className="hidden sm:flex justify-between mt-6">
              <button
                type="button"
                onClick={goBack}
                disabled={currentStep === 0}
                className="flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-medium text-gray-600 bg-white border border-gray-200 hover:bg-gray-50 disabled:opacity-0 disabled:pointer-events-none transition-all"
              >
                <ArrowLeft className="w-4 h-4" />
                Anterior
              </button>
              <button
                type="button"
                onClick={goNext}
                disabled={!canGoNext}
                className="flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shadow-sm"
              >
                Siguiente
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Mobile sticky bottom bar */}
          <div className="sm:hidden fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-gray-200 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] px-4 py-3 flex items-center gap-3">
            {currentStepId === 'summary' ? (
              <>
                <div className="flex-1 min-w-0">
                  {pricing && (
                    <>
                      <p className="text-base font-bold text-gray-900 leading-tight">
                        {pricing.total.toLocaleString('es-ES', {
                          style: 'currency',
                          currency: 'EUR',
                        })}
                      </p>
                      <p className="text-xs text-gray-400 leading-tight">total</p>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={goBack}
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 bg-white border border-gray-200 hover:bg-gray-50 transition-all shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Anterior
                </button>
                <button
                  type="button"
                  onClick={handleAddToCart}
                  disabled={isAddingToCart}
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40 transition-colors shadow-sm shrink-0"
                >
                  {isAddingToCart ? (
                    <Loader className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShoppingCart className="w-4 h-4" />
                  )}
                  Añadir
                </button>
              </>
            ) : (
              <>
                <div className="flex-1 min-w-0">
                  {pricing && !needsSelection ? (
                    <>
                      <p className="text-base font-bold text-gray-900 leading-tight">
                        {pricing.total.toLocaleString('es-ES', {
                          style: 'currency',
                          currency: 'EUR',
                        })}
                      </p>
                      <p className="text-xs text-gray-400 leading-tight">total</p>
                    </>
                  ) : (
                    <p className="text-xs text-gray-400">{waitingText}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={goBack}
                  disabled={currentStep === 0}
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 bg-white border border-gray-200 hover:bg-gray-50 disabled:opacity-0 disabled:pointer-events-none transition-all shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Anterior
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  disabled={!canGoNext}
                  className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-sm font-semibold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-40 transition-colors shadow-sm shrink-0"
                >
                  Siguiente
                  <ArrowRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Sidebar — desktop only */}
        <div className="hidden lg:block lg:col-span-2 space-y-6">
          {previewImage && (
            <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4">
              {/\.(mp4|webm|ogg)(\?|$)/i.test(previewImage) ? (
                <video
                  src={previewImage}
                  className="w-full aspect-square object-contain rounded-xl"
                  autoPlay
                  muted
                  loop
                  playsInline
                />
              ) : (
                <img
                  src={previewImage}
                  alt={product.name}
                  className="w-full aspect-square object-contain rounded-xl"
                />
              )}
            </div>
          )}
          {needsSelection && <p className="text-center text-gray-700">{waitingText}</p>}{' '}
          {pricing && !needsSelection && currentStepId !== 'summary' && (
            <PriceDisplay
              pricing={pricing}
              quantity={isSizeGrid ? sizeGridTotal : selections.quantity}
              sheetBased={isSheetBased}
            />
          )}
        </div>
      </div>
    </div>
  );
}
