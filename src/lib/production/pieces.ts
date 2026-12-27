import { z } from 'zod';
import { miniExtras, miniSlug } from '../miniyo';
import type { Item } from './costProfile';
import { parse } from './profit';
const number = z
  .string()
  .regex(/^\d{1,5}([.,]\d{1,4})?$/)
  .refine((v) => parse(v) <= 10000);
export const sheetSchema = z
  .object({
    kg: number,
    lines: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(120),
            qty: z.string().regex(/^[1-9]\d{0,3}$/),
            grams: number,
            extra: number,
          })
          .strict()
      )
      .min(1)
      .max(100),
  })
  .strict();
export type Sheet = z.infer<typeof sheetSchema>;
export const piece = (name: string, grams = '', qty = '1', extra = '0') => ({
  name,
  grams,
  qty,
  extra,
});
export function suggested(items: (Item & { name?: string })[]): Sheet {
  const lines: Sheet['lines'] = [];
  for (const i of items) {
    const c = i.customization;
    const mini = (i.productSlug || i.productId) === miniSlug;
    const qty = String(i.quantity || 1);
    lines.push(
      piece(
        (i.name || 'Producto').slice(0, 120),
        mini ? (c?.option_tamano === 'original' ? '80' : '') : '0',
        qty,
        mini ? '0' : ''
      )
    );
    if (mini)
      for (const e of miniExtras)
        if (c?.['option_' + e.id] && c['option_' + e.id] !== 'no')
          lines.push(piece(e.label, '', qty));
  }
  return { kg: '35', lines: lines.length ? lines : [piece('Producto')] };
}
export function material(s: Sheet) {
  if (!sheetSchema.safeParse(s).success) return '';
  const sum = s.lines.reduce(
    (a, l) => a + Number(l.qty) * ((parse(l.grams) * parse(s.kg)) / 1000 + parse(l.extra)),
    0
  );
  return sum > 10000 ? '' : (sum + 1e-9).toFixed(2);
}
