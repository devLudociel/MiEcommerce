import { it, expect } from 'vitest';
import { bizumInstructions } from './bizum';

const order = {
  id: 'ABCDEFGH123456',
  total: 104.9,
  paymentMethod: 'bizum',
  paymentStatus: 'pending',
};

it('indica número, importe y concepto mientras el Bizum no está cobrado', () => {
  expect(bizumInstructions(order)).toEqual({
    phone: '643 037 152',
    amount: '104,90 €',
    concept: 'ABCDEFGH',
  });
  expect(
    bizumInstructions({ ...order, paymentMethod: undefined, paymentInfo: { method: 'bizum' } })
  ).not.toBeNull();
});
it('no pide otro pago si ya está cobrado, cancelado o es con tarjeta', () => {
  expect(bizumInstructions({ ...order, paymentStatus: 'paid' })).toBeNull();
  expect(bizumInstructions({ ...order, status: 'cancelled' })).toBeNull();
  expect(bizumInstructions({ ...order, paymentMethod: 'card' })).toBeNull();
});
