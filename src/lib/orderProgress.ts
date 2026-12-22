import type { OrderData } from '../types/firebase';
export const phases: Record<string, [string, number]> = {
  pending: ['Pendiente de confirmación', 0],
  confirmed: ['Confirmado', 1],
  paid: ['Pagado', 1],
  processing: ['En producción', 2],
  packed: ['Empaquetado', 2],
  shipped: ['Enviado', 3],
  in_transit: ['En tránsito', 3],
  out_for_delivery: ['En reparto', 3],
  delivered: ['Entregado', 4],
  cancelled: ['Cancelado', -1],
  returned: ['Devuelto', -1],
  failed: ['Incidencia de entrega', -1],
  refunded: ['Reembolsado', -1],
  ready_for_pickup: ['Listo para recoger', 3],
  picked_up: ['Recogido', 4],
};
export function timeValue(value: unknown) {
  if (!value) return 0;
  const t = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
  const seconds = t.seconds ?? t._seconds;
  const n =
    typeof t.toDate === 'function'
      ? t.toDate().getTime()
      : typeof seconds === 'number'
        ? seconds * 1000
        : new Date(value as string | number).getTime();
  return Number.isFinite(n) ? n : 0;
}
export function localDate(value: unknown) {
  const time = timeValue(value);
  return time
    ? new Date(time).toLocaleDateString('es-ES', {
        dateStyle: 'medium',
        timeZone: 'Atlantic/Canary',
      })
    : '';
}
export function progress(order: Pick<OrderData, 'trackingHistory' | 'status' | 'deliveryMode'>) {
  const history = [...(order.trackingHistory ?? [])].sort(
    (a, b) => timeValue(b.timestamp) - timeValue(a.timestamp)
  );
  const recent = history[0]?.status;
  const phase = (status: string) =>
    Object.hasOwn(phases, status) ? phases[status]! : (['Estado por confirmar', -1] as const);
  const [label, step] = phase(order.status);
  const event = recent && phase(recent);
  const preferEvent =
    event &&
    (!Object.hasOwn(phases, order.status) ||
      (step >= 0 &&
        (event[1] >= step || recent === 'returned' || (recent === 'failed' && step < 4))));
  const pickup =
    order.deliveryMode === 'pickup' ||
    order.status === 'picked_up' ||
    order.status === 'ready_for_pickup';
  const current = preferEvent ? event : ([label, step] as const);
  return {
    history,
    label:
      pickup && current[0] === 'Entregado'
        ? 'Recogido'
        : pickup && current[0] === 'Enviado'
          ? 'Recogida pendiente'
          : current[0],
    step: current[1],
    pickup,
  };
}
