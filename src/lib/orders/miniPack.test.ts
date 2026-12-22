import { it, expect } from 'vitest';
import { workshopCategories, workshopCategory } from '../workshopCatalog';
import { miniSlug } from '../miniyo';
import { workshopConfig } from '../configurator/workshop';
import { priceWorkshopItems } from './workshopPricing';
const config = workshopConfig(miniSlug, {
  version: 2,
  steps: ['attribute:tamano', 'summary'],
  attributes: [{ id: 'tamano', type: 'select', required: true, label: 'Tamaño', options: [] }],
});
const configs = new Map([['mini', config]]);
const person = (style = 'pop', size = 'original', extra = false) => ({
  productId: 'mini',
  quantity: 1,
  customization: {
    groupId: 'order1',
    option_estilo: style,
    option_tamano: size,
    ...(extra ? { option_mascota: 'si' } : {}),
  },
});
const price = (people: ReturnType<typeof person>[], date = '2026-12-24') =>
  priceWorkshopItems(people, configs, Date.parse(date)).reduce(
    (acc, r) => acc + Math.round(r!.lineTotal * 100),
    0
  );
it.each([
  [1, 5490],
  [2, 10490],
  [3, 14990],
  [4, 19490],
] as const)('precio para %i Original', (n, total) => {
  for (const style of ['attitude', 'pop'])
    expect(price(Array.from({ length: n }, () => person(style)))).toBe(total);
});
it('cobra un extra solo en la figura elegida y conserva los céntimos', () =>
  expect(price([person(), person('pop', 'original', true), person()])).toBe(16490));
it('no aplica la promoción a otros tamaños ni después de Reyes', () => {
  expect(price([person(), person()], '2027-01-07')).toBe(10980);
  expect(price([person('pop', 'premium'), person('pop', 'premium')])).toBe(17980);
  expect(price([person('pop', 'esencial'), person('pop', 'esencial')])).toBe(8980);
});
it('rechaza combinaciones dentro de un pack', () => {
  expect(() => price([person(), person('attitude')])).toThrow();
  expect(() => price([person(), person('pop', 'premium')])).toThrow();
});
it('solo muestra las seis familias de campaña', () => {
  expect(workshopCategories.map((c) => c.slug)).toEqual([
    'figuras',
    'textiles',
    'sudaderas',
    'talegas',
    'gorras',
    'tazas',
  ]);
  expect(workshopCategories.flatMap((c) => c.products)).toHaveLength(8);
  expect(workshopCategory('chuches-personalizadas')).toBeUndefined();
  expect(workshopCategory('polo-personalizado-con-tu-logo-o-diseno')).toBeUndefined();
});
