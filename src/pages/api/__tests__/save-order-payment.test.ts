import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { POST } from '../save-order';

vi.mock('../../../lib/csrf', () => ({
  validateCSRF: () => ({ valid: true }),
  createCSRFErrorResponse: () => new Response(null, { status: 403 }),
}));
vi.mock('firebase-admin/firestore', () => ({
  FieldValue: { serverTimestamp: () => new Date(), increment: (n: number) => ({ __inc: n }) },
  Timestamp: { fromMillis: (ms: number) => new Date(ms) },
  FieldPath: { documentId: () => '__name__' },
}));
vi.mock('../../../lib/firebase-admin', async () => {
  const { createDb } = await import('./testDb');
  const db = createDb();
  return { getAdminDb: () => db, __mockDb: db };
});

const send = vi.hoisted(() => vi.fn());
vi.mock('../send-email', () => ({ sendPurchaseEmail: send }));
beforeEach(async () => {
  const { __mockDb } = (await import('../../../lib/firebase-admin')) as any;
  __mockDb.data.shipping_zones.z1 = { active: true, provinces: ['Las Palmas'], postalCodes: [] };
  __mockDb.data.shipping_methods.m1 = { active: true, zoneId: 'z1', basePrice: 0 };
  __mockDb.data.products.p1 = { name: 'Prod 1', basePrice: 10, active: true, tags: [] };
  send.mockReset().mockResolvedValue(new Response('{}'));
});
afterEach(() => vi.unstubAllGlobals());

const buy = (paymentMethod: string, key: string) =>
  POST({
    request: new Request('http://local/api/save-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: key,
        checkoutId: key,
        paymentMethod,
        items: [{ productId: 'p1', name: 'Prod 1', quantity: 1 }],
        shippingInfo: {
          fullName: 'Laura Pérez',
          email: 'laura@example.com',
          phone: '600000000',
          address: 'Calle Real 1',
          city: 'Los Llanos',
          state: 'Las Palmas',
          zipCode: '38760',
          country: 'España',
          shippingMethodId: 'm1',
        },
      }),
    }),
  } as Parameters<typeof POST>[0]);

it('un pedido por Bizum queda pendiente y pide el correo con las instrucciones', async () => {
  const response = await buy('bizum', 'bizum-key-12345');
  expect(response.status).toBe(200);
  const { orderId } = await response.json();
  const { __mockDb } = (await import('../../../lib/firebase-admin')) as any;
  expect(__mockDb.data.orders[orderId]).toMatchObject({
    analyticsConsent: false,
    paymentMethod: 'bizum',
    paymentStatus: 'pending',
  });
  expect(send).toHaveBeenCalledWith(orderId, 'bizum-payment');
  await buy('bizum', 'bizum-key-12345');
  expect(send).toHaveBeenCalledTimes(1);
});
it('la tarjeta no recibe instrucciones de Bizum', async () => {
  expect((await buy('card', 'card-key-123456')).status).toBe(200);
  expect(send).not.toHaveBeenCalled();
});
it('ya no acepta transferencia ni contra reembolso', async () => {
  for (const method of ['transfer', 'cash', 'paypal'])
    expect((await buy(method, method + '-key-12345')).status).toBe(400);
});
