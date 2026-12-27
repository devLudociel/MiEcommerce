import type { profile } from './costProfile';
import { parse } from './profit';
import { valid, breakdown, type Row, type Costs } from './finance';

export type Recipe = Omit<Costs, 'shipping' | 'material'> & {
  grams: string;
  kg: string;
  material: string;
};
export type Template = { version: number; recipe: Recipe | null };
export function calculate(
  t: Recipe,
  p: NonNullable<ReturnType<typeof profile>>,
  shipping: string
): Costs {
  const { grams, kg, material, ...rest } = t;
  return {
    ...rest,
    shipping,
    material: p.resin ? ((parse(grams) * p.count * parse(kg)) / 1000 + 1e-10).toFixed(2) : material,
  };
}
export function validRecipe(t: Recipe, p: NonNullable<ReturnType<typeof profile>>) {
  const fields = [
    'grams',
    'kg',
    'material',
    'hours',
    'rate',
    'other',
    'supplies',
    'packaging',
    'fee',
  ] as const;
  return (
    t &&
    typeof t === 'object' &&
    Object.keys(t).length === fields.length &&
    fields.every((k) => typeof t[k] === 'string' && valid(t[k])) &&
    !!breakdown(calculate(t, p, '0'))
  );
}
export function applyTemplate(r: Row, t?: Template) {
  if (!r.profile || !t) return r;
  return {
    ...r,
    template: t,
    sheet:
      r.version || !t.recipe
        ? r.sheet
        : !r.profile.resin
          ? null
          : {
              kg: t.recipe.kg,
              lines: [
                {
                  name: r.items[0]?.name || 'MINIYO',
                  qty: String(r.profile.count),
                  grams: t.recipe.grams,
                  extra: '0',
                },
              ],
            },
    costs: r.version || !t.recipe ? r.costs : calculate(t.recipe, r.profile, r.costs.shipping),
  };
}

export function initialTemplate(key: string): Template {
  return {
    version: 0,
    recipe: /^mini-original-(pop|attitude)-3$/.test(key)
      ? {
          grams: '80',
          kg: '35',
          material: '',
          hours: '7',
          rate: '10',
          other: '6',
          supplies: '0',
          packaging: '0',
          fee: '0',
        }
      : null,
  };
}
