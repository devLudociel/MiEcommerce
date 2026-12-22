import { it, expect } from 'vitest';
import { workshopConfig } from '../configurator/workshop';
import { priceWorkshopItems } from './workshopPricing';
import { miniSlug } from '../miniyo';
const cfg = workshopConfig(miniSlug, {
  version: 2,
  steps: ['attribute:tamano', 'summary'],
  attributes: [
    {
      id: 'tamano',
      type: 'select',
      required: true,
      label: 'Tamaño',
      options: [{ id: '14cm', label: '14 cm' }],
    },
  ],
});
function total(version: string, extras: Record<string, string> = {}) {
  return priceWorkshopItems(
    [{ productId: 'mini', quantity: 2, customization: { option_tamano: version, ...extras } }],
    new Map([['mini', cfg]])
  )[0]?.lineTotal;
}
it.each([
  ['esencial', 89.8],
  ['original', 109.8],
  ['premium', 179.8],
] as const)('valora dos figuras MINIYO %s', (version, price) => {
  expect(total(version)).toBe(price);
});
it('suma todos los extras por figura sin depender de las etiquetas del navegador', () => {
  expect(
    total('original', {
      option_tamano_label: 'Esencial',
      option_mascota: 'si',
      option_bebe: 'si',
      option_tarjeta: 'si',
      option_envoltorio: 'si',
      option_paisaje: 'si',
    })
  ).toBe(221.4);
});
it('rechaza versiones antiguas y extras desconocidos', () => {
  expect(() => total('14cm')).toThrow();
  expect(() => total('original', { option_mascota: 'gratis' })).toThrow();
});
it.each(['classic', 'sweet', 'portrait'])(
  'conserva el precio de pedidos previos con estilo %s',
  (estilo) => {
    expect(total('original', { option_estilo: estilo })).toBe(109.8);
  }
);
it('solo ofrece tamaño y extras para figuras nuevas', () => {
  expect(cfg.attributes?.some((a) => a.id === 'estilo')).toBe(false);
});
