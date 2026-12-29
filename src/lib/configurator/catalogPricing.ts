import type {
  ConfigurableProduct,
  ConfiguratorSelections,
  ConfiguratorPricing,
} from '../../types/configurator';
import { getUnitPrice } from './engine';
const TEXT_BANNER_OPTION_ID = 'texto_banderin';
const TEXT_BANNER_PRICE_PER_LETTER = 0.9;
export const TEXT_BANNER_GIFT_IMAGE_PENNANTS = 2;
export function getPrintSurcharge(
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

export function calculatePricing(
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
