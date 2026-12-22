type Line = {
  productionStatus?: string;
  uploadedFiles?: unknown[];
  customization?: { [key: string]: unknown };
};
type Ticket = {
  status?: string;
  paymentStatus?: string;
  items?: Line[];
  deliveryMode?: string;
  shippingInfo?: { shippingMethod?: string; shippingMethodName?: string };
};
export function missingFile(line: Line) {
  const c = line.customization;
  return (
    c?.designMode === 'send-later' &&
    !c.uploadedImage &&
    !c.uploadedImagePath &&
    !line.uploadedFiles?.length
  );
}
export function workflow(order: Ticket) {
  const items = order.items ?? [],
    status = order.status || 'pending';
  const method = order.shippingInfo?.shippingMethodName || order.shippingInfo?.shippingMethod || '';
  const pickup =
    order.deliveryMode === 'pickup' ||
    (!order.deliveryMode && /recogida|recoger|retiro|retirar|pick[ -]?up/i.test(method));
  const ready = items.filter((i) => ['ready', 'shipped'].includes(i.productionStatus || '')).length;
  const missing = items.filter((i) => i.productionStatus !== 'shipped' && missingFile(i)).length;
  const paid =
    order.paymentStatus === 'paid' ||
    (!order.paymentStatus && ['paid', 'processing', 'confirmed'].includes(status));
  const active = ['pending', 'paid', 'processing', 'confirmed'].includes(status);
  const delivered = ['delivered', 'completed'].includes(status);
  const sent = status === 'shipped';
  const finished = ready > 0 && ready === items.length;
  const blocked = !paid || missing > 0 || !items.length;
  const stage = delivered ? 4 : sent ? 3 : !active || blocked ? 0 : finished ? 2 : 1;
  const label = delivered
    ? 'Entregado'
    : sent
      ? 'En tránsito'
      : !active
        ? 'Fuera de producción'
        : !paid
          ? 'Revisar el pago'
          : !items.length
            ? 'Sin artículos'
            : missing
              ? 'Falta archivo'
              : finished
                ? pickup
                  ? 'Listo para recoger'
                  : 'Listo para enviar'
                : items.some((i) => i.productionStatus === 'in_production') || ready
                  ? 'En producción'
                  : 'Pendiente de empezar';
  return {
    stage,
    label,
    active,
    ready,
    total: items.length,
    missing,
    paid,
    pickup,
    method,
    canShip: stage === 2 && !pickup,
    canDeliver: sent || (stage === 2 && pickup),
  };
}
