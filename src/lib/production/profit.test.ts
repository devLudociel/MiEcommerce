import { it, expect } from 'vitest';
import { figure, estimate } from './profit';

const sample = {
  ...figure,
  material: '4',
  supplies: '2',
  pack: '2,50',
  rate: '10',
  runtime: '120',
  watts: '140',
  energy: '0,24',
};
it('requires explicit costs, even when zero', () => {
  expect(estimate(figure).invalid).toContain('material');
  expect(estimate({ ...sample, material: '0' }).result).not.toBeNull();
});
it('distinguishes hourly pay available from profit after labour', () => {
  const r = estimate(sample).result!;
  expect(r).toMatchObject({ cost: 78.57, profit: -28.57, floor: 78.57, target: 98.22 });
  expect(r.availablePerHour).toBeCloseTo(5.92);
  expect(r.profitPerHour).toBeCloseTo(-4.08);
});
it('only multiplies per-unit expenses by quantity', () => {
  expect(estimate({ ...sample, units: '2', other: '1' }).result).toMatchObject({
    cost: 88.07,
    revenue: 100,
    profit: 11.93,
    kwh: 0.28,
  });
});
it('rounds commission in cents on the sale and the target', () => {
  const input = { ...sample, price: '100', fee: '5' };
  const r = estimate(input).result!;
  expect(r).toMatchObject({ cost: 83.57, profit: 16.43, floor: 82.71, target: 104.77 });
  expect(estimate({ ...input, price: String(r.target) }).result!.margin).toBeGreaterThanOrEqual(20);
  expect(estimate({ ...input, price: '104.76' }).result!.margin).toBeLessThan(20);
});
it('handles Tirma without machine or labour time', () => {
  expect(
    estimate({
      ...sample,
      units: '14',
      price: '1,20',
      material: '0.50',
      supplies: '0',
      pack: '0',
      minutes: '0',
      runtime: '0',
      watts: '',
      energy: '',
    }).result
  ).toMatchObject({ revenue: 16.8, profit: 9.8, availablePerHour: null, profitPerHour: null });
});
it('rejects invalid quantities, costs and impossible targets', () => {
  for (const units of ['0', '1.5', '-1'])
    expect(estimate({ ...sample, units }).invalid).toContain('units');
  expect(estimate({ ...sample, pack: '-1' }).invalid).toContain('pack');
  expect(estimate({ ...sample, fee: '80' }).result).toBeNull();
});
