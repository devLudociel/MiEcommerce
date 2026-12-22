import { describe, expect, it } from 'vitest';
import { normalizeConfigurator } from '../configurator';
import { priceWorkshopItems } from './workshopPricing';

const attr = (id: string, values: string[]) => ({
  id,
  type: 'select',
  label: id,
  required: id !== 'print_colors',
  options: values.map((value) => ({ id: value, label: value })),
});
const design = {
  designServicePrice: 10,
  formats: ['PNG'],
  minDpi: 300,
  requireTransparentBg: false,
};
const configs = new Map([
  [
    'tee',
    normalizeConfigurator({
      version: 2,
      design,
      steps: ['attribute:size', 'quantity', 'summary'],
      attributes: [
        attr('size', ['s', '2xl']),
        attr('color', ['negro', 'rojo']),
        attr('print_type', ['dtf', 'bordado', 'vinilo']),
        attr('print_colors', ['1', '2']),
      ],
      placement: {
        options: [
          {
            id: 'pecho',
            label: 'Pecho',
            surcharge: '6',
            embroideryAllowed: false,
            vinylPerColorSurcharge: 2,
          },
        ],
      },
      pricing: {
        mode: 'matrix',
        quantityInput: { min: 1, step: 1 },
        rules: [
          {
            match: { size: 's' },
            tiers: [
              { from: 1, price: 7 },
              { from: 6, price: 6.3 },
            ],
          },
          {
            match: { size: '2xl' },
            tiers: [
              { from: 1, price: 9 },
              { from: 6, price: 8.1 },
            ],
          },
        ],
      },
    }),
  ],
  [
    'fig',
    normalizeConfigurator({
      version: 2,
      design,
      steps: ['attribute:tamano', 'summary'],
      attributes: [attr('tamano', ['10cm', '12cm', '14cm'])],
      pricing: {
        mode: 'matrix',
        quantityInput: { min: 1, step: 1 },
        rules: [50, 70, 95].map((price, i) => ({
          match: { tamano: 10 + i * 2 + 'cm' },
          tiers: [{ from: 1, price }],
        })),
      },
    }),
  ],
]);

function tee(size: string, quantity: number, extra: Record<string, string> = {}) {
  return {
    productId: 'tee',
    quantity,
    customization: {
      option_size: size,
      option_print_type: 'dtf',
      option_color: 'negro',
      placement: 'pecho',
      groupId: 'pedido',
      designMode: 'send-later',
      ...extra,
    },
  };
}

describe('Tarifas del taller en el servidor', () => {
  it.each([
    ['10cm', 50],
    ['12cm', 70],
    ['14cm', 95],
  ] as const)('calcula la figura de %s', (size, total) => {
    const [line] = priceWorkshopItems(
      [{ productId: 'fig', quantity: 1, customization: { option_tamano: size } }],
      configs
    );
    expect(line?.lineTotal).toBe(total);
  });
  it('mantiene el descuento por volumen y la tarifa de cada talla', () => {
    const lines = priceWorkshopItems([tee('s', 2), tee('2xl', 4)], configs);
    expect(lines.map((line) => line?.lineTotal)).toEqual([24.6, 56.4]);
  });
  it('cobra el servicio de diseño una sola vez por grupo', () => {
    const extra = { designMode: 'need-design' };
    const lines = priceWorkshopItems([tee('s', 2, extra), tee('2xl', 4, extra)], configs);
    expect(lines.map((line) => line?.lineTotal)).toEqual([34.6, 56.4]);
  });
  it('aplica el vinilo por color y rechaza el bordado no permitido', () => {
    expect(
      priceWorkshopItems(
        [tee('s', 1, { option_print_type: 'vinilo', option_print_colors: '2' })],
        configs
      )[0]?.lineTotal
    ).toBe(11);
    expect(() =>
      priceWorkshopItems([tee('s', 1, { option_print_type: 'bordado' })], configs)
    ).toThrow();
  });
  it('rechaza tallas y agrupaciones inválidas', () => {
    expect(() => priceWorkshopItems([tee('x', 1)], configs)).toThrow();
    expect(() =>
      priceWorkshopItems([tee('s', 2), tee('2xl', 4, { option_color: 'rojo' })], configs)
    ).toThrow();
  });
});
