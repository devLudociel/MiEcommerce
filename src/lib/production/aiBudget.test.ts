// @vitest-environment node
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { monthKey, emptyBudget, finish, reserve, available } from './aiBudget';
import { accountUsage } from './imageProvider';
import { POST as preview } from '../../pages/api/miniyo';
import { POST, GET } from '../../pages/api/admin/miniyo';
import { verifyAdminAuth } from '../auth-helpers';
const db = vi.hoisted(() => {
  const records = new Map<string, any>();
  const ref = (key: string) => ({
    key,
    get: async () => ({ data: () => records.get(key), exists: records.has(key) }),
  });
  type Ref = ReturnType<typeof ref>;
  const tx = {
    get: (r: Ref) => r.get(),
    set: (r: Ref, x: unknown) => records.set(r.key, x),
    create: (r: Ref, x: unknown) => records.set(r.key, x),
    update: (r: Ref, x: object) => records.set(r.key, { ...records.get(r.key), ...x }),
  };
  return {
    records,
    collection: (path: string) => ({ doc: (id: string) => ref(path + '/' + id) }),
    runTransaction: (fn: (t: typeof tx) => unknown) => fn(tx),
  };
});
const verify = vi.hoisted(() => vi.fn());
vi.mock('../firebase-admin', () => ({
  getAdminDb: () => db,
  getAdminAuth: () => ({ verifyIdToken: verify }),
}));
vi.mock('../auth-helpers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../auth-helpers')>()),
  verifyAdminAuth: vi.fn(),
}));
const call = vi.fn();
const ledger = () => db.records.get('miniyoBudgets/' + monthKey());
beforeEach(() => {
  db.records.clear();
  call.mockReset();
  vi.stubGlobal('fetch', call);
  vi.stubEnv('MINIYO_WORKFLOW', 'automatic');
  vi.stubEnv('OPENAI_API_KEY', 'fake-for-unit-tests');
  vi.mocked(verifyAdminAuth).mockResolvedValue({
    isAdmin: true,
    isAuthenticated: true,
    success: true,
    uid: 'u',
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
async function post(id = crypto.randomUUID(), consent = 'yes', customer = false) {
  const body = new FormData();
  const photo = await sharp({ create: { width: 8, height: 8, channels: 3, background: 'white' } })
    .png()
    .toBuffer();
  body.set('photo', new Blob([new Uint8Array(photo)]), 'test.png');
  for (const [k, v] of Object.entries({
    requestId: id,
    quality: 'medium',
    version: 'original',
    notes: 'gafas de prueba',
    job: 'abc',
    consent,
  }))
    body.set(k, v);
  if (customer) body.set('style', 'portrait');
  return (customer ? preview : POST)({
    request: new Request('http://localhost/api/admin/miniyo', {
      method: 'POST',
      body,
      headers: { Authorization: 'Bearer test' },
    }),
  } as Parameters<typeof POST>[0]);
}
it('renueva al entrar el mes en Canarias incluso en verano', () => {
  expect(monthKey(new Date('2026-07-31T23:01Z'))).toBe('2026-08');
  expect(monthKey(new Date('2026-12-31T23:59Z'))).toBe('2026-12');
});
it('incluye texto, referencia y salida, redondeando hacia arriba', () => {
  expect(
    accountUsage({
      input_tokens: 1000,
      input_tokens_details: { text_tokens: 100, image_tokens: 900 },
      output_tokens: 1000,
    })
  ).toMatchObject({ micros: 37700, cents: 5 });
  expect(accountUsage({})).toBeNull();
});
it('bloquea reservas concurrentes al límite y se cierra ante un sobrecoste', () => {
  const last = reserve({ ...emptyBudget(), spent: 950 })!;
  expect(available(last)).toBe(0);
  expect(reserve(last)).toBeNull();
  expect(finish(last, 50).spent).toBe(1000);
  expect(reserve(finish(reserve(emptyBudget())!, 55))).toBeNull();
});
it('rechaza acceso ajeno, falta de clave y falta de permiso', async () => {
  expect((await post(undefined, 'no')).status).toBe(400);
  vi.stubEnv('OPENAI_API_KEY', '');
  expect((await post()).status).toBe(503);
  vi.mocked(verifyAdminAuth).mockResolvedValue({
    isAuthenticated: true,
    isAdmin: false,
    success: false,
  });
  expect((await post()).status).toBe(403);
  expect(
    (await GET({ request: new Request('http://localhost') } as Parameters<typeof GET>[0])).status
  ).toBe(403);
  expect(call).not.toHaveBeenCalled();
});
it('reserva antes de enviar, liquida, no reenvía duplicados y no guarda fotos ni texto', async () => {
  const id = crypto.randomUUID();
  call.mockImplementation(async (_url, { body }) => {
    expect(ledger().reserved).toBe(50);
    expect(body.get('prompt')).toContain('MINIYO Attitude 08');
    expect(body.get('prompt')).toContain('pies descalzos');
    expect(body.get('prompt')).not.toMatch(/zapatos simples|ambos zapatos|zapatos anchos/);
    expect(body.getAll('image[]').map((file: File) => file.name)).toEqual([
      'referencia.jpg',
      'attitude.jpg',
      'attitude-coleccion.jpg',
    ]);
    expect(body.get('prompt')).toContain('La tercera imagen');
    expect(body.get('n')).toBe('1');
    expect(body.get('prompt')).toContain('gafas de prueba');
    expect(body.get('prompt')).toContain('tres formas grandes');
    expect(body.get('prompt')).not.toContain('Hasta dos accesorios');
    expect(body.get('image[]').type).toBe('image/jpeg');
    return Response.json({
      data: [{ b64_json: 'iVBORw0KGgo=' }],
      usage: { input_tokens: 1000, output_tokens: 1000 },
    });
  });
  expect((await post(id)).status).toBe(200);
  expect(ledger()).toMatchObject({ reserved: 0, spent: 5, count: 1 });
  expect((await post(id)).status).toBe(409);
  expect(call).toHaveBeenCalledTimes(1);
  expect(JSON.stringify([...db.records.values()])).not.toMatch(/gafas|iVBOR/);
});
it('retiene reservas inciertas, libera rechazos y deniega otro intento al agotar saldo', async () => {
  call.mockResolvedValueOnce(new Response(null, { status: 401 })).mockRejectedValueOnce(Error());
  await post();
  expect(ledger().reserved).toBe(0);
  await post();
  expect(ledger().reserved).toBe(50);
  ledger().spent = 950;
  expect((await post()).status).toBe(429);
  expect(call).toHaveBeenCalledTimes(2);
});
it('una sola composición por cuenta verificada al mes, con presupuesto compartido', async () => {
  vi.stubEnv('MINIYO_CUSTOMER_PREVIEWS', 'false');
  const request = () => post(undefined, 'yes', true);
  expect((await request()).status).toBe(503);
  vi.stubEnv('MINIYO_CUSTOMER_PREVIEWS', 'true');
  verify
    .mockResolvedValueOnce({ uid: 'client' })
    .mockResolvedValue({ uid: 'client', email: 'test@example.com', email_verified: true });
  expect((await request()).status).toBe(403);
  expect((await post(undefined, 'no', true)).status).toBe(400);
  call.mockImplementation(async (_url, { body }) => {
    expect(ledger().reserved).toBe(100);
    if (body.get('size') === '1024x1536') {
      expect(body.get('prompt')).toContain('MINIYO Attitude 08');
      expect(body.get('prompt')).toContain('pies descalzos');
      expect(body.get('prompt')).not.toMatch(/zapatos simples|ambos zapatos|zapatos anchos/);
      expect(body.getAll('image[]').map((file: File) => file.name)).toEqual([
        'referencia.jpg',
        'attitude.jpg',
        'attitude-coleccion.jpg',
      ]);
      expect(body.get('prompt')).toContain('La tercera imagen');
      return Response.json({
        data: [{ b64_json: 'iVBORw0KGgo=' }],
        usage: { input_tokens: 1000, output_tokens: 1000 },
      });
    }
    expect(body.getAll('image[]').map((file: File) => file.name)).toEqual([
      'original.png',
      'referencia.jpg',
    ]);
    expect(Buffer.from(await body.get('image[]').arrayBuffer()).toString('base64')).toBe(
      'iVBORw0KGgo='
    );
    expect(body.get('n')).toBe('1');
    expect(body.get('prompt')).toContain('TRES figuras');
    expect(body.get('prompt')).toContain('idénticos el rostro, expresión, mirada, sonrisa');
    expect(body.get('prompt')).toMatch(
      /Izquierda Esencial: .*sin estampado.*Centro Original: .*réplica exacta.*Derecha Premium: .*Hasta dos accesorios/
    );
    expect(body.get('prompt')).not.toContain('gafas de prueba');
    expect(body.get('size')).toBe('1536x1024');
    expect(body.get('n')).toBe('1');
    return Response.json({
      data: [{ b64_json: 'iVBORw0KGgo=' }],
      usage: { input_tokens: 1000, output_tokens: 1000 },
    });
  });
  const r = await request();
  expect(r.status).toBe(200);
  expect(r.headers.has('X-Miniyo-Budget')).toBe(false);
  expect((await request()).status).toBe(429);
  expect(call).toHaveBeenCalledTimes(2);
  const files = await r.formData();
  expect(files.has('original') && files.has('comparison')).toBe(true);
  expect(ledger()).toMatchObject({ spent: 10, reserved: 0, count: 2 });
});
it('si falta saldo no inicia la comparativa y si falla la segunda conserva el Original', async () => {
  vi.stubEnv('MINIYO_CUSTOMER_PREVIEWS', 'true');
  verify.mockResolvedValue({ uid: 'client', email: 'test@example.com', email_verified: true });
  call
    .mockResolvedValueOnce(
      Response.json({
        data: [{ b64_json: 'iVBORw0KGgo=' }],
        usage: { input_tokens: 1000, output_tokens: 1000 },
      })
    )
    .mockRejectedValueOnce(Error());
  const result = await post(undefined, 'yes', true);
  const files = await result.formData();
  expect(files.has('original')).toBe(true);
  expect(files.has('comparison')).toBe(false);
  expect(ledger()).toMatchObject({ spent: 5, reserved: 50, count: 1 });
  ledger().spent = 900;
  verify.mockResolvedValue({ uid: 'other', email: 'other@example.com', email_verified: true });
  expect((await post(undefined, 'yes', true)).status).toBe(429);
  expect(call).toHaveBeenCalledTimes(2);
});
it('una repetición local por intento completado conserva el consumo y no funciona en producción', async () => {
  vi.stubEnv('MINIYO_CUSTOMER_PREVIEWS', 'true');
  verify.mockResolvedValue({ uid: 'client', email: 'test@example.com', email_verified: true });
  call.mockImplementation(async () =>
    Response.json({
      data: [{ b64_json: 'iVBORw0KGgo=' }],
      usage: { input_tokens: 1000, output_tokens: 1000 },
    })
  );
  const first = crypto.randomUUID();
  const again = () => post(undefined, 'yes', true);
  expect((await post(first, 'yes', true)).status).toBe(200);
  vi.stubEnv('MINIYO_LOCAL_RETRY_SHA256', createHash('sha256').update(first).digest('hex'));
  vi.stubEnv('DEV', false);
  expect((await again()).status).toBe(429);
  vi.stubEnv('DEV', true);
  call.mockResolvedValueOnce(new Response(null, { status: 400 }));
  expect((await again()).status).toBe(502);
  expect((await again()).status).toBe(200);
  expect((await again()).status).toBe(429);
  expect(ledger()).toMatchObject({ spent: 20, reserved: 0, count: 4 });
});

it('el taller manual impide generar desde la tienda aunque siga activa la antigua prueba', async () => {
  vi.stubEnv('MINIYO_CUSTOMER_PREVIEWS', 'true');
  vi.stubEnv('MINIYO_WORKFLOW', 'manual');
  expect((await post(undefined, 'yes', true)).status).toBe(503);
  expect(call).not.toHaveBeenCalled();
  expect(db.records.size).toBe(0);
});
