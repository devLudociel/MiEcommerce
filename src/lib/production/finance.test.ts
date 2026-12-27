import { it, expect } from 'vitest';
import { saleRow, stats, breakdown, valid } from './finance';
const pack = {
  paymentStatus: 'paid',
  totalCents: 14990,
  shipping: 0,
  shippingInfo: { shippingMethodName: 'Correos' },
  items: Array.from({ length: 3 }, () => ({ name: 'MINIYO', quantity: 1 })),
};
const costs = {
  material: '2,80',
  shipping: '8,80',
  supplies: '0',
  packaging: '0',
  other: '6',
  fee: '0',
  hours: '7',
  rate: '10',
};
it('counts pack shipping once even when free to the customer', () => {
  const row = saleRow('3', pack, { costs })!;
  expect(row.charged).toBe(0);
  expect(breakdown(costs)).toEqual({ expenses: 1760, labor: 7000, total: 8760 });
  expect(stats([row])).toMatchObject({
    units: 3,
    profit: 6230,
    margin: 6230 / 14990,
    products: [['MINIYO', 3]],
  });
});
it('keeps incomplete costs out of profit and margin', () => {
  const r = saleRow('4', pack)!;
  expect(r.costs.shipping).toBe('8,80');
  expect(stats([r]).margin).toBeNull();
  expect(stats([r, saleRow('3', pack, { costs })!])).toMatchObject({
    complete: 1,
    sales: 29980,
    profit: 6230,
    covered: 14990,
  });
  expect(valid('-1')).toBe(false);
  expect(valid('abc')).toBe(false);
});
it('excludes pending, refunded and cancelled orders', () => {
  for (const patch of [
    { paymentStatus: 'pending' },
    { paymentStatus: 'refunded' },
    { status: 'cancelled' },
  ])
    expect(saleRow('x', { ...pack, ...patch })).toBeNull();
});
