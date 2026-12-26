// @vitest-environment node
import { it, expect, vi, beforeEach } from 'vitest';
import { POST } from '../admin/confirm-payment';

const stub = vi.hoisted(() => ({
  auth: vi.fn(),
  data: vi.fn(),
  update: vi.fn(),
  finalize: vi.fn(),
}));
vi.mock('../../../lib/auth-helpers', () => ({
  verifyAdminAuth: stub.auth,
  getSecurityHeaders: () => ({}),
}));
vi.mock('../../../lib/orders/finalizeOrder', () => ({ finalizeOrder: stub.finalize }));
vi.mock('../../../lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({
        get: async () => ({ exists: true, updateTime: 'v1', data: stub.data }),
        update: stub.update,
      }),
    }),
  }),
}));

const order = {
  status: 'pending',
  paymentStatus: 'pending',
  paymentMethod: 'bizum',
  total: 44.9,
  stockReservationStatus: 'reserved',
};
const confirm = (origin = 'http://localhost') =>
  POST({
    request: new Request('http://localhost/api/admin/confirm-payment', {
      method: 'POST',
      headers: { origin, host: 'localhost', 'content-type': 'application/json' },
      body: JSON.stringify({ orderId: 'A' }),
    }),
  } as Parameters<typeof POST>[0]);
beforeEach(() => {
  stub.auth.mockResolvedValue({ isAuthenticated: true, isAdmin: true, uid: 'admin1' });
  stub.data.mockReturnValue(order);
  stub.update.mockResolvedValue(undefined);
  stub.finalize.mockResolvedValue(undefined);
});

it('registra el Bizum recibido y completa el pedido una vez', async () => {
  const response = await confirm();
  expect(await response.json()).toMatchObject({ success: true, completed: true });
  expect(stub.update).toHaveBeenCalledWith(
    expect.objectContaining({
      paymentStatus: 'paid',
      status: 'processing',
      paymentConfirmedBy: 'admin1',
      stockReservationStatus: 'captured',
    }),
    { lastUpdateTime: 'v1' }
  );
  expect(stub.finalize).toHaveBeenCalledOnce();
});
it('solo lo puede hacer el taller, desde su propia web', async () => {
  expect((await confirm('https://otra.example')).status).toBe(403);
  stub.auth.mockResolvedValue({ isAuthenticated: true, isAdmin: false });
  expect((await confirm()).status).toBe(403);
  expect(stub.update).not.toHaveBeenCalled();
});
it('no toca pedidos con tarjeta, ya pagados o cancelados', async () => {
  for (const patch of [
    { paymentMethod: 'card' },
    { paymentStatus: 'paid' },
    { paymentStatus: 'failed' },
    { status: 'cancelled' },
  ]) {
    stub.data.mockReturnValue({ ...order, ...patch });
    expect((await confirm()).status).toBe(409);
  }
  expect(stub.update).not.toHaveBeenCalled();
  expect(stub.finalize).not.toHaveBeenCalled();
});
it('si alguien lo registró a la vez, no repite los avisos', async () => {
  stub.update.mockRejectedValue(new Error('FAILED_PRECONDITION'));
  expect((await confirm()).status).toBe(500);
  expect(stub.finalize).not.toHaveBeenCalled();
});
it('avisa si el pago quedó guardado pero faltó completar el pedido', async () => {
  stub.finalize.mockRejectedValue(new Error('correo'));
  expect(await (await confirm()).json()).toMatchObject({ success: true, completed: false });
});
