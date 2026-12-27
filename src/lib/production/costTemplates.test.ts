import { it, expect } from 'vitest';
import { applyTemplate, initialTemplate, validRecipe } from './costTemplates';
import { saleRow, stats } from './finance';
import { miniSlug } from '../miniyo';
import { profile } from './costProfile';
const item = {
  productSlug: miniSlug,
  quantity: 1,
  customization: { option_tamano: 'original', option_estilo: 'pop' },
};
const pack = {
  items: [item, item, item],
  totalCents: 14990,
  paymentStatus: 'paid',
  shippingInfo: { shippingMethodName: 'Correos' },
};
const r = saleRow('3', pack)!;
const t = initialTemplate(r.profile!.key);
it('uses resin per figure, labor and shipping once per order', () => {
  expect(validRecipe(t.recipe!, r.profile!)).toBe(true);
  expect(stats([applyTemplate(r, t)])).toMatchObject({ units: 3, profit: 5670 });
  expect(
    stats([applyTemplate(saleRow('4', { ...pack, deliveryMode: 'pickup' })!, t)])
  ).toMatchObject({ profit: 6550 });
  expect(
    stats([
      applyTemplate(saleRow('5', { ...pack, shippingInfo: { shippingMethodName: 'MRW' } })!, t),
    ])
  ).toMatchObject({ profit: 5150 });
});
it('preserves saved costs including incomplete ones', () => {
  expect(applyTemplate({ ...r, version: 1 }, t).costs).toEqual(r.costs);
  expect(applyTemplate(r, { recipe: null, version: 2 }).costs).toEqual(r.costs);
});
it('separates styles, quantities and excludes extras or mixed orders', () => {
  const attitude = { ...item, customization: { ...item.customization, option_estilo: 'attitude' } };
  expect(profile([item, attitude])).toBeNull();
  expect(
    profile([{ ...item, customization: { ...item.customization, option_mascota: 'si' } }])
  ).toBeNull();
  expect(profile([{ ...attitude, quantity: 3 }])?.key).toBe('mini-original-attitude-3');
  expect(initialTemplate(profile([item])!.key).recipe).toBeNull();
  expect(profile([{ productSlug: 'totebag-personalizada-algodon', quantity: 2 }])?.count).toBe(2);
});
