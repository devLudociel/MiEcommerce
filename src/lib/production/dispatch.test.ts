import { trialId } from './trial';
// @vitest-environment node
import { it, expect, vi, beforeEach } from 'vitest';
import { POST } from '../../pages/api/update-order-tracking';
const stub = vi.hoisted(() => ({ update: vi.fn(), data: vi.fn(), email: vi.fn() }));
vi.mock('../auth-helpers', () => ({
  verifyAdminAuth: async () => ({ success: true, isAdmin: true }),
}));
vi.mock('../firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({
        get: async () => ({ exists: true, updateTime: 'v1', data: stub.data }),
        update: stub.update,
      }),
    }),
  }),
}));
vi.mock('../n8n', () => ({ triggerN8nWebhook: vi.fn() }));
vi.mock('../../pages/api/send-email', () => ({ handleEmailRequest: stub.email }));
const ready = { productionStatus: 'ready' };
const ticket = { status: 'processing', paymentStatus: 'paid', items: [ready, ready] };
beforeEach(() => {
  vi.clearAllMocks();
  stub.data.mockReturnValue(ticket);
});
async function send(id = 'demo') {
  const request = new Request('http://localhost/api/update-order-tracking', {
    method: 'POST',
    headers: { origin: 'http://localhost', host: 'localhost', 'content-type': 'application/json' },
    body: JSON.stringify({
      orderId: id,
      carrier: 'MRW',
      dispatch: true,
      trackingNumber: '123',
    }),
  });
  return POST({ request } as Parameters<typeof POST>[0]);
}
it('no envía un pack a medias', async () => {
  stub.data.mockReturnValue({ ...ticket, items: [ready, { productionStatus: 'pending' }] });
  expect((await send()).status).toBe(409);
  expect(stub.update).not.toHaveBeenCalled();
  expect(stub.email).not.toHaveBeenCalled();
});
it('guarda artículos y salida juntos aunque falle el aviso', async () => {
  stub.email.mockResolvedValue(new Response('{}', { status: 503 }));
  expect(await (await send()).json()).toMatchObject({ success: true, notified: false });
  expect(stub.update).toHaveBeenCalledWith(
    expect.objectContaining({
      status: 'shipped',
      trackingNumber: '123',
      items: [{ productionStatus: 'shipped' }, { productionStatus: 'shipped' }],
    }),
    { lastUpdateTime: 'v1' }
  );
  expect(stub.email).toHaveBeenCalledOnce();
});
it('no repite avisos de una salida ya guardada', async () => {
  stub.data.mockReturnValue({ ...ticket, status: 'shipped' });
  expect((await send()).status).toBe(409);
  expect(stub.email).not.toHaveBeenCalled();
});

it('simula el seguimiento de prueba sin correo', async () => {
  expect(await (await send(trialId)).json()).toMatchObject({ success: true, notified: false });
  expect(stub.email).not.toHaveBeenCalled();
});
