import { currentStage, routeFor, stageUpdate, type Piece } from './stages';
import { missingFile, workflow } from './flow';
import { z } from 'zod';

export const batchSchema = z
  .object({
    previous: z.string(),
    next: z.string(),
    lines: z
      .array(
        z
          .object({
            orderId: z.string().regex(/^[\w-]{1,128}$/),
            itemIndex: z.number().int().min(0).max(9999),
          })
          .strict()
      )
      .min(1)
      .max(50),
  })
  .strict()
  .refine(
    ({ lines }) => new Set(lines.map((l) => l.orderId + ':' + l.itemIndex)).size === lines.length
  );
export type Batch = z.infer<typeof batchSchema>;
export function transition(piece: Piece, paid: boolean, missing: boolean) {
  const previous = currentStage(piece);
  const route = routeFor(piece);
  const next = route[route.indexOf(previous) + 1];
  const reason =
    piece.productionStatus === 'shipped' || !next
      ? 'Terminado'
      : !paid
        ? 'Falta el pago'
        : missing
          ? 'Falta el archivo'
          : next === 'approved'
            ? 'Aprobar por separado'
            : !stageUpdate(piece, next, '')
              ? 'Falta la aprobación'
              : '';
  return { previous, next, reason };
}
type Line = Piece & Parameters<typeof missingFile>[0];
export type BatchOrder = Parameters<typeof workflow>[0] & { items: Line[] };
export function planBatch(batch: Batch, orders: Map<string, BatchOrder>, at: string) {
  const updates = new Map<string, Line[]>();
  for (const { orderId, itemIndex } of batch.lines) {
    const order = orders.get(orderId);
    if (!order || !Array.isArray(order.items) || !workflow(order).active) return null;
    const items = updates.get(orderId) ?? order.items.slice();
    const piece = items[itemIndex];
    if (!piece) return null;
    const action = transition(piece, workflow(order).paid, missingFile(piece));
    if (action.reason || action.previous !== batch.previous || action.next !== batch.next)
      return null;
    const patch = stageUpdate(piece, action.next, at);
    if (!patch) return null;
    items[itemIndex] = { ...piece, ...patch };
    updates.set(orderId, items);
  }
  return updates;
}
export type BatchRow = ReturnType<typeof transition> & Batch['lines'][number] & { label: string };
