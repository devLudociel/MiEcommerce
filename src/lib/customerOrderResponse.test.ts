import { it, expect, vi } from 'vitest';
import { GET } from '../pages/api/get-order';
const mocks = vi.hoisted(() => ({ get: vi.fn(), where: vi.fn(), verify: vi.fn() }));
vi.mock('./firebase-admin', () => ({
  getAdminAuth: () => ({ verifyIdToken: mocks.verify }),
  getAdminDb: () => ({
    collection: () => ({ where: mocks.where, limit: vi.fn().mockReturnThis(), get: mocks.get }),
  }),
}));
vi.mock('firebase-admin/firestore', () => ({ FieldPath: { documentId: () => 'id' } }));
async function get() {
  const url = new URL('http://localhost/api/get-order?orderId=sample');
  return GET({
    url,
    request: new Request(url, { headers: { authorization: 'Bearer test' } }),
  } as Parameters<typeof GET>[0]);
}
it('entrega los datos del seguimiento de la cuenta sin enviar el identificador interno del empleado', async () => {
  mocks.verify.mockResolvedValue({ uid: 'sample-user' });
  mocks.where.mockReturnThis();
  mocks.get.mockResolvedValue({
    docs: [
      {
        id: 'sample',
        exists: true,
        data: () => ({
          trackingNumber: 'ABC',
          carrier: 'correos',
          trackingHistory: [
            {
              status: 'processing',
              description: 'En taller',
              timestamp: { toDate: () => new Date('2026-01-01') },
              updatedBy: 'internal',
            },
          ],
          shippingInfo: { shippingMethodName: 'Recogida en tienda' },
          subtotal: 50,
          total: 50,
        }),
      },
    ],
  });
  const result = await get();
  expect(mocks.where).toHaveBeenCalledWith('userId', '==', 'sample-user');
  expect(result.headers.get('Cache-Control')).toBe('no-store');
  const order = await result.json();
  expect(order.deliveryMode).toBe('pickup');
  expect(order.trackingNumber).toBe('ABC');
  expect(order.trackingHistory).toEqual([
    { status: 'processing', description: 'En taller', timestamp: '2026-01-01T00:00:00.000Z' },
  ]);
});
it('mantiene privado un pedido no encontrado en la cuenta', async () => {
  mocks.verify.mockResolvedValue({ uid: 'sample-user' });
  mocks.where.mockReturnThis();
  mocks.get.mockResolvedValue({ docs: [] });
  expect((await get()).status).toBe(404);
});
