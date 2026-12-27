import { workflow, type missingFile } from './flow';
import { currentStage, steps, type Piece } from './stages';
export type Entry = { at: string; title: string; detail: string };
type Line = Piece & Parameters<typeof missingFile>[0];
export type ActivityOrder = Parameters<typeof workflow>[0] & {
  items?: Line[];
  activity?: Entry[];
  readyNotice?: string;
  source?: string;
  userId?: string | null;
  shippingInfo?: { email?: string };
};
export function record(
  o: ActivityOrder,
  title: string,
  detail = '',
  at = new Date().toISOString()
) {
  return {
    activity: [
      ...(Array.isArray(o.activity) ? o.activity : []).slice(-199),
      { at, title, detail: detail.slice(0, 320) },
    ],
  };
}
export function productionEvent(
  order: ActivityOrder,
  items: Line[],
  indices: number[],
  at = new Date().toISOString()
) {
  const changed = indices.filter(
    (i) => order.items?.[i] && items[i] && currentStage(order.items[i]!) !== currentStage(items[i]!)
  );
  const first = items[changed[0] ?? -1];
  const title = first ? steps[currentStage(first)] : 'Planificación actualizada';
  const detail = (changed.length ? changed : indices)
    .map(
      (i) =>
        'Nº ' +
        (i + 1) +
        (items[i]?.customization?.option_nombre_caja
          ? ' · ' + items[i]?.customization?.option_nombre_caja
          : '')
    )
    .join(' / ');
  const log = record(order, title, detail, at);
  if (order.readyNotice || workflow({ ...order, items }).stage !== 2 || workflow(order).stage === 2)
    return log;
  const manual = order.source === 'whatsapp' || !order.shippingInfo?.email;
  return {
    ...record(
      log,
      'Pedido completo',
      manual ? 'Pendiente de avisar por WhatsApp' : 'Aviso de pedido listo pendiente',
      at
    ),
    readyNotice: manual ? 'manual' : 'pending',
  };
}
export function statusEvent(order: ActivityOrder, status: string) {
  const labels: Record<string, string> = {
    pending: 'Pendiente',
    processing: 'En producción',
    confirmed: 'Confirmado',
    delivered: workflow(order).pickup ? 'Recogido' : 'Entregado',
    cancelled: 'Cancelado',
    refunded: 'Reembolsado',
    on_hold: 'En pausa',
    paid: 'Pagado',
    shipped: 'Enviado',
  };
  return record(order, labels[status] || status);
}
