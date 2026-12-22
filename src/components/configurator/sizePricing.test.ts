import { describe, expect, it } from 'vitest';
import { normalizeConfigurator } from '../../lib/configurator';
import { getSizePricing, initialQuantity } from './sizePricing';

const config = normalizeConfigurator({
  version: 2,
  steps: ['attribute:size', 'quantity', 'summary'],
  attributes: [
    {
      id: 'size',
      type: 'select',
      label: 'Talla',
      required: true,
      options: [
        { id: 's', label: 'S' },
        { id: '2xl', label: '2XL' },
      ],
    },
  ],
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
  design: { designServicePrice: 10, formats: ['PNG'], minDpi: 300, requireTransparentBg: false },
});
const attribute = config.attributes![0];

describe('Precio de camisetas por talla', () => {
  it('aplica la tarifa de cada talla y el estampado por unidad', () => {
    const grid = getSizePricing(config, attribute, {}, { s: 2, '2xl': 1 }, 4);
    expect(grid.valid).toBe(true);
    expect(grid.unitPrices).toEqual({ s: 11, '2xl': 13 });
    expect(grid.subtotal).toBe(35);
  });

  it('aplica el tramo conjunto de seis prendas sin usar el precio de la primera talla', () => {
    const grid = getSizePricing(config, attribute, {}, { s: 2, '2xl': 4 }, 6);
    expect(grid.unitPrices).toEqual({ s: 12.3, '2xl': 14.1 });
    expect(grid.subtotal).toBeCloseTo(81);
    expect(grid.average).toBeCloseTo(13.5);
  });

  it('no inventa tallas ni permite continuar sin unidades', () => {
    const grid = getSizePricing(config, attribute, {}, {}, 4);
    expect(grid.valid).toBe(false);
    expect(grid.subtotal).toBe(0);
    expect(grid.average).toBe(0);
  });

  it('no acepta una cantidad manipulada ni inferior al mínimo', () => {
    expect(initialQuantity('3', 1)).toBe(3);
    expect(initialQuantity('3', 10)).toBe(10);
    for (const input of [null, '4.5', '000', '10000', '2e3', '-1', 'abc']) {
      expect(initialQuantity(input, 1)).toBe(1);
    }
  });
});
