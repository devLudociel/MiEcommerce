// @vitest-environment node
import { vi, it, expect, beforeEach } from 'vitest';
import sharp from 'sharp';
import { POST, GET } from '../../pages/api/admin/approved-image';
const mock = vi.hoisted(() => ({
  auth: vi.fn(),
  save: vi.fn(),
  read: vi.fn(),
  update: vi.fn(),
  download: vi.fn(),
}));
vi.mock('../auth-helpers', () => ({ verifyAdminAuth: mock.auth }));
vi.mock('../firebase-admin', () => ({
  getAdminApp: () => ({}),
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({ get: async () => ({ data: mock.read, updateTime: 'a' }), update: mock.update }),
    }),
  }),
}));
vi.mock('firebase-admin/storage', () => ({
  getStorage: () => ({
    bucket: () => ({
      file: (name: string) => ({ name, save: mock.save, download: mock.download }),
    }),
  }),
}));
const order = {
  status: 'processing',
  items: [{ name: 'Ana' }, { name: 'Luis', approvedAt: 'ok' }],
};
beforeEach(() => {
  vi.clearAllMocks();
  mock.auth.mockResolvedValue({ success: true, isAdmin: true });
  mock.read.mockReturnValue(order);
});
function context(line: number, body?: Uint8Array<ArrayBuffer>) {
  const url = new URL(
    'http://localhost/api/admin/approved-image?id=order&line=' + line + '&approval=ok'
  );
  return { url, request: new Request(url, { method: body ? 'POST' : 'GET', body }) } as Parameters<
    typeof GET
  >[0];
}
it('deniega acceso a usuarios sin permisos y a artículos sin aprobar', async () => {
  mock.auth.mockResolvedValueOnce({ success: true, isAdmin: false });
  expect((await GET(context(1))).status).toBe(403);
  expect((await POST(context(0, new Uint8Array(4)))).status).toBe(409);
  expect(mock.save).not.toHaveBeenCalled();
});
it('guarda y recupera la imagen solo en su línea', async () => {
  const bytes = new Uint8Array(
    await sharp({ create: { width: 2, height: 2, channels: 3, background: 'white' } })
      .png()
      .toBuffer()
  );
  expect((await POST(context(1, bytes))).status).toBe(200);
  const saved = mock.update.mock.calls[0]![0];
  expect(saved.items[0]).toEqual(order.items[0]);
  expect(saved.items[1].approvedImage).toMatch(/^workshop-approved\/order\/1\//);
  mock.read.mockReturnValue({ ...order, ...saved });
  mock.download.mockResolvedValue([bytes]);
  expect((await GET(context(1))).headers.get('Content-Type')).toBe('image/png');
});

it('devuelve una miniatura privada del diseño guardado', async () => {
  const bytes = await sharp({
    create: { width: 800, height: 800, channels: 3, background: 'blue' },
  })
    .png()
    .toBuffer();
  mock.read.mockReturnValue({
    ...order,
    items: [
      order.items[0],
      { approvedAt: 'ok', approvedImage: 'workshop-approved/order/1/test.png' },
    ],
  });
  mock.download.mockResolvedValue([bytes]);
  const ctx = context(1);
  ctx.url.searchParams.set('preview', '1');
  const res = await GET(ctx);
  expect(res.headers.get('Cache-Control')).toContain('no-store');
  expect(await sharp(Buffer.from(await res.arrayBuffer())).metadata()).toMatchObject({
    width: 280,
    height: 280,
  });
});
