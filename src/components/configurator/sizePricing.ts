import { getUnitPrice } from '../../lib/configurator';
import type { ProductConfigurator, ProductConfiguratorAttribute } from '../../types/configurator';

export function initialQuantity(input: string | null, minimum: number) {
  return input && /^[1-9]\d{0,2}$/.test(input) ? Math.max(Number(input), minimum) : minimum;
}

/** El tramo depende del total del pedido, pero cada talla usa su propia regla. */
export function getSizePricing(
  configurator: ProductConfigurator,
  sizeAttribute: ProductConfiguratorAttribute,
  options: Record<string, string>,
  quantities: Record<string, number>,
  printSurcharge: number
) {
  const count = sizeAttribute.options.reduce((sum, size) => sum + (quantities[size.id] ?? 0), 0);
  const tierQuantity = Math.max(count, configurator.quantity.min);
  const unitPrices: Record<string, number> = {};
  let subtotal = 0;
  let valid = count >= configurator.quantity.min && count > 0;
  for (const size of sizeAttribute.options) {
    const selected = { ...options, [sizeAttribute.id]: size.id };
    const result = getUnitPrice(configurator, selected, tierQuantity);
    const units = quantities[size.id] ?? 0;
    if (!result.ok || !Number.isFinite(result.unitPrice)) {
      if (units) valid = false;
      continue;
    }
    const price = result.unitPrice + printSurcharge;
    unitPrices[size.id] = price;
    if (!Number.isInteger(units) || units < 0 || units > 999 || (units > 0 && price <= 0))
      valid = false;
    subtotal += units * price;
  }
  return { unitPrices, subtotal, average: count ? subtotal / count : 0, valid };
}
