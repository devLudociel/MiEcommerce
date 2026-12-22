import { it, expect } from 'vitest';
import { acceptsShippingCoupon, deliveryRate, shippingCharge } from './deliveryRates';
const standard = deliveryRate({
  id: 's',
  name: 'Envío Estándar',
  basePrice: 4.99,
  freeShippingThreshold: 50,
});
const urgent = deliveryRate({
  id: 'e',
  name: 'Envío Express',
  basePrice: 9.99,
  freeShippingThreshold: 100,
});
it.each([
  [50, 8.8],
  [54.9, 8.8],
  [99.99, 8.8],
  [100, 0],
  [150, 0],
])('calcula las tarifas en pedidos de %s €', (subtotal, price) => {
  expect(shippingCharge(standard.basePrice, standard.freeShippingThreshold, subtotal!)).toBe(price);
  expect(shippingCharge(urgent.basePrice, urgent.freeShippingThreshold, subtotal!)).toBe(14);
});
it('mantiene los identificadores y limita el cupón a Correos', () => {
  expect(standard).toMatchObject({ name: 'Correos', id: 's' });
  expect(urgent).toMatchObject({ name: 'MRW urgente', id: 'e' });
  expect(acceptsShippingCoupon(standard.name)).toBe(true);
  expect(acceptsShippingCoupon(urgent.name)).toBe(false);
});
it('respeta la recogida y métodos personalizados', () => {
  for (const m of [
    { name: 'Recogida en Tienda', basePrice: 0 },
    { name: 'Entrega local', basePrice: 4.99 },
  ])
    expect(deliveryRate(m)).toEqual(m);
});
