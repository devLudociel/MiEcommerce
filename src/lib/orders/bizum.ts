const bizumPhone = '643 037 152';

type Order = {
  id?: string;
  total?: number;
  status?: string;
  paymentStatus?: string;
  paymentMethod?: string;
  paymentInfo?: { method?: string };
};

/** Datos para pagar por Bizum. Null si no procede pedir el pago. */
export function bizumInstructions(order: Order) {
  const method = order.paymentMethod || order.paymentInfo?.method;
  const pending = !order.paymentStatus || order.paymentStatus === 'pending';
  const closed = ['cancelled', 'canceled', 'refunded'].includes(order.status ?? '');
  if (method !== 'bizum' || !pending || closed) return null;
  return {
    phone: bizumPhone,
    amount: (Number(order.total) || 0).toFixed(2).replace('.', ',') + ' €',
    concept: String(order.id ?? '').slice(0, 8),
  };
}
