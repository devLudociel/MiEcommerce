// En la copia local se leen las tarifas antiguas de Firestore sin modificar sus documentos.
// Los identificadores de zona y método se conservan para validar el pedido en el servidor.
export const correos = {
  name: 'Correos',
  description: 'Envío estándar a domicilio tras la fabricación.',
  basePrice: 8.8,
  estimatedDays: '3-5',
  pricePerKg: 0,
  maxWeight: 30,
  freeShippingThreshold: 100,
  priority: 20,
};
export const mrw = {
  name: 'MRW urgente',
  description: 'Transporte urgente una vez terminado el pedido.',
  basePrice: 14,
  estimatedDays: '1-2',
  pricePerKg: 0,
  maxWeight: 20,
  freeShippingThreshold: 0,
  priority: 10,
};
export function deliveryRate<T extends { name?: unknown; basePrice?: unknown }>(method: T): T {
  const legacy =
    method.name === 'Envío Estándar' && Number(method.basePrice) === 4.99
      ? correos
      : method.name === 'Envío Express' && Number(method.basePrice) === 9.99
        ? mrw
        : null;
  if (!legacy) return method;
  return { ...method, ...legacy };
}
export function shippingCharge(price: number, minimum: unknown, subtotal: number) {
  const threshold = Number(minimum);
  return threshold > 0 && Math.round(subtotal * 100) >= Math.round(threshold * 100) ? 0 : price;
}
export function acceptsShippingCoupon(name: unknown) {
  return name === correos.name;
}
const euro = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
export const deliverySummary = [correos, mrw]
  .map(
    (m) =>
      m.name +
      ' ' +
      euro.format(m.basePrice) +
      (m.freeShippingThreshold ? ' (sin coste desde ' + m.freeShippingThreshold + ' €)' : '')
  )
  .join(' · ');
