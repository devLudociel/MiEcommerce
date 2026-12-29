// @vitest-environment node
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

vi.mock('../../../lib/auth-helpers', () => ({
  verifyAdminAuth: async () => ({
    success: true,
    isAuthenticated: true,
    isAdmin: ctx.admin,
    uid: 'local',
  }),
  getSecurityHeaders: () => ({}),
}));
vi.mock('../../../lib/auth/authHelpers', () => ({
  verifyAuthToken: async () => ({ success: false }),
  verifyAdminAuth: async () => ({ success: true, isAdmin: true }),
}));
vi.mock('../../../lib/n8n', () => ({ triggerN8nWebhook: vi.fn() }));
const ctx = vi.hoisted(() => ({ admin: true, mail: [] as any[], pi: null as any }));
vi.mock('resend', () => ({
  Resend: class {
    emails = {
      send: async (data: any) => {
        ctx.mail.push(data);
        return { data: { id: 'local-' + ctx.mail.length } };
      },
    };
  },
}));
vi.mock('stripe', async (importOriginal) => {
  const Stripe = (await importOriginal<any>()).default;
  return {
    default: class extends Stripe {
      constructor() {
        super('sk_test_local');
        this.paymentIntents.retrieve = async () => ({
          ...ctx.pi,
          status: 'requires_payment_method',
        });
        this.paymentIntents.create = async (data: any) =>
          (ctx.pi = { ...data, id: 'pi_sandbox_miniyo', client_secret: 'local', livemode: false });
      }
    },
  };
});
import { routeFor, currentStage } from '../../../lib/production/stages';
import { workflow } from '../../../lib/production/flow';
const call = async (handler: any, body: any, headers = {}) =>
  handler({
    request: new Request('http://localhost/api/test', {
      method: 'POST',
      headers: {
        host: 'localhost',
        origin: 'http://localhost',
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  });
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it.each(['card', 'bizum'])('MINIYO %s', async (paymentMethod) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-26T12:00:00Z'));
  ctx.mail = [];
  vi.stubEnv('INTERNAL_API_SECRET', 'local-only');
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_local');
  vi.stubEnv('META_CONVERSIONS_API_TOKEN', 'test');
  vi.stubEnv('PUBLIC_FACEBOOK_PIXEL_ID', 'test');
  const events: any[] = [];
  vi.stubGlobal('fetch', async (url: any, opt: any) => {
    if (String(url).startsWith('https://graph.facebook.com/')) {
      events.push(JSON.parse(opt.body).data[0]);
      return Response.json({ events_received: 1 });
    }
    throw Error('Network disabled');
  });
  const { __mockDb: db } = (await import('../../../lib/firebase-admin')) as any;
  const collection = db.collection.bind(db);
  db.collection = (name: string) => {
    const c = collection(name),
      doc = c.doc.bind(c);
    c.doc = (id: string) => {
      const ref = doc(id);
      ref.delete = async () => {
        delete db.data[name][ref.id];
      };
      return ref;
    };
    return c;
  };
  const name = 'Correos',
    basePrice = 8.8,
    freeShippingThreshold = 100;
  db.data.shipping_zones.canarias = {
    active: true,
    priority: 10,
    provinces: ['Santa Cruz de Tenerife'],
    postalCodes: [],
  };
  db.data.shipping_methods.pack = {
    active: true,
    zoneId: 'canarias',
    name,
    basePrice,
    freeShippingThreshold,
  };
  db.data.products.mini = {
    name: 'MINIYO',
    slug: 'figuras-personalizadas-3d',
    basePrice: 19.9,
    active: true,
    tags: [],
    configurator: {
      version: 2,
      steps: ['attribute:tamano', 'summary'],
      attributes: [{ id: 'tamano', type: 'select', required: true, label: 'Tamaño', options: [] }],
    },
  };
  const items = ['Ana', 'Beto', 'Clara'].map((person, i) => ({
    productId: 'mini',
    name: 'MINIYO',
    quantity: 1,
    price: 1,
    customization: {
      groupId: 'familia',
      option_tamano: 'original',
      option_estilo: 'pop',
      option_nombre_caja: person,
      uploadedImagePath: 'configurator-uploads/mini/' + i + '.png',
      designMode: 'ready',
    },
  }));
  const key = 'mini-pack-test-' + freeShippingThreshold;
  const body = JSON.stringify({
    idempotencyKey: key,
    checkoutId: key,
    items,
    shippingInfo: {
      fullName: 'Prueba Taller',
      email: 'test@example.com',
      phone: '123456789',
      address: 'Calle Test 123',
      city: 'Los Llanos de Aridane',
      state: 'Santa Cruz de Tenerife',
      zipCode: '38760',
      country: 'España',
      shippingMethodId: 'pack',
    },
    paymentMethod,
    analyticsConsent: true,
    usedWallet: false,
  });

  const payload = {
    ...JSON.parse(body),
    checkoutId: key + paymentMethod,
    idempotencyKey: key + paymentMethod,
  };
  const result = await (await call(POST, payload)).json();
  console.log('RESULT', result.totals, result.error);
  const { orderId, orderAccessToken } = result;
  const read = () => db.data.orders[orderId];
  expect(read().totalCents).toBe(14990);
  expect(read().shippingCost).toBe(0);
  expect(read().items.map((i: any) => i.customization.option_nombre_caja)).toEqual([
    'Ana',
    'Beto',
    'Clara',
  ]);
  expect(workflow(read()).canShip).toBe(false);
  const { POST: guest } = await import('../guest-tracking');
  const ticketFrom = () => ctx.mail[0].html.match(/\/seguimiento#([^"]+)/)?.[1];
  const progress = async () => {
    const res = await call(guest, { ticket: ticketFrom() });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    return res.json();
  };
  const { POST: pay } = await import('../create-payment-intent');
  const r = await call(pay, { orderId, orderAccessToken });
  if (paymentMethod === 'card') {
    expect(r.status).toBe(200);
    expect(ctx.pi.amount).toBe(14990);
    console.log('STRIPE', ctx.pi.amount, ctx.pi.currency, ctx.pi.metadata.orderId);
    const { POST: hook } = await import('../stripe-webhook');
    const stripe = new (await import('stripe')).default('sk_test_local');
    const failed = {
      id: 'evt_declined',
      type: 'payment_intent.payment_failed',
      data: {
        object: {
          ...ctx.pi,
          status: 'requires_payment_method',
          last_payment_error: { code: 'card_declined' },
        },
      },
    };
    const declineSig = stripe.webhooks.generateTestHeaderString({
      payload: JSON.stringify(failed),
      secret: 'whsec_local',
    });
    const declineResponse = await call(hook, failed, { 'stripe-signature': declineSig });
    expect(declineResponse.status).toBe(200);
    console.log('AFTER DECLINE', read()?.paymentStatus, ctx.mail.length, events.length);
    expect(read()?.paymentStatus).toBe('pending');
    expect(ctx.mail.length).toBe(0);
    expect(events.length).toBe(0);
    const retry = await (await call(POST, payload)).json();
    expect(retry.orderId).toBe(orderId);
    expect(retry.orderAccessToken).toBeUndefined();
    const second = await call(pay, { orderId, orderAccessToken });
    expect(second.status).toBe(200);
    expect((await second.json()).paymentIntentId).toBe(ctx.pi.id);
    const data = {
      id: 'evt_local',
      type: 'payment_intent.succeeded',
      data: { object: { ...ctx.pi, status: 'succeeded' } },
    };
    const sig = stripe.webhooks.generateTestHeaderString({
      payload: JSON.stringify(data),
      secret: 'whsec_local',
    });
    const unrelated = {
      ...data,
      id: 'evt_unrelated',
      data: { object: { ...data.data.object, id: 'pi_unrelated' } },
    };
    const unrelatedSig = stripe.webhooks.generateTestHeaderString({
      payload: JSON.stringify(unrelated),
      secret: 'whsec_local',
    });
    const ignored = await call(hook, unrelated, { 'stripe-signature': unrelatedSig });
    expect((await ignored.json()).ignored).toBe(true);
    expect(read().paymentIntentId).toBe(ctx.pi.id);
    expect(read().paymentStatus).toBe('pending');
    expect(ctx.mail).toHaveLength(0);
    expect(events).toHaveLength(0);
    const webhook = () => call(hook, data, { 'stripe-signature': sig });
    expect((await webhook()).status).toBe(200);
    expect(read().paymentMismatch).toBe(false);
    expect((await (await webhook()).json()).duplicate).toBe(true);
  } else {
    expect(r.status).toBe(409);
    expect((await progress()).heading).toBe('Pendiente de Bizum');
    const { POST: confirm } = await import('../admin/confirm-payment');
    expect((await call(confirm, { orderId })).status).toBe(200);
    expect((await call(confirm, { orderId })).status).toBe(409);
  }
  expect(read().paymentStatus).toBe('paid');
  expect(ctx.mail).toHaveLength(paymentMethod === 'bizum' ? 2 : 1);
  expect(ctx.mail.at(-1).subject).toContain('Pedido Confirmado');
  const first = await progress();
  expect(first.items.map((p: any) => p.title)).toEqual(['Ana', 'Beto', 'Clara']);
  expect(first.phase).toBe(1);
  expect(JSON.stringify(first)).not.toContain('test@example.com');
  const invalid = async (ticket: string) =>
    expect((await call(guest, { ticket })).status).toBe(404);
  await invalid(ticketFrom().replace(orderId, 'other'));
  await invalid(orderId);
  await invalid(orderAccessToken);
  const { POST: stage } = await import('../admin/update-item-status');
  const { POST: track } = await import('../update-order-tracking');
  const { POST: deliver } = await import('../admin/update-order-status');
  const ship = () =>
    call(track, { orderId, dispatch: true, carrier: 'Correos', trackingNumber: 'LOCAL-TEST-123' });
  expect((await ship()).status).toBe(409);
  for (let itemIndex = 0; itemIndex < 3; itemIndex++) {
    for (const next of routeFor(read().items[itemIndex]).slice(1)) {
      const previous = currentStage(read().items[itemIndex]);
      const rr = await call(stage, { orderId, itemIndex, stage: next, previous });
      expect(rr.status, next).toBe(200);
      if (next === 'waiting') expect((await progress()).items[itemIndex].approval).toBe(true);
    }
  }
  expect(workflow(read()).canShip).toBe(true);
  expect(await progress()).toMatchObject({ phase: 2, tracking: '' });
  expect((await ship()).status).toBe(200);
  expect(await progress()).toMatchObject({
    phase: 3,
    carrier: 'Correos',
    tracking: 'LOCAL-TEST-123',
  });
  expect(ctx.mail).toHaveLength(paymentMethod === 'bizum' ? 3 : 2);
  expect(ctx.mail.at(-1).subject).toContain('en camino');
  expect(workflow(read()).canDeliver).toBe(true);
  expect((await call(deliver, { id: orderId, status: 'delivered' })).status).toBe(200);
  console.log(
    'END',
    paymentMethod,
    read().status,
    ctx.mail.map((m) => m.subject),
    events.map((e) => [e.event_name, e.custom_data.value])
  );
  expect(read().status).toBe('delivered');
  expect((await progress()).phase).toBe(4);
  ctx.mail.forEach((m) => expect(m.html).toContain('/seguimiento#'));
  db.data.orders[orderId].userId = 'other';
  await invalid(ticketFrom());
  db.data.orders[orderId].userId = null;
  const { readTicket } = await import('../../../lib/orders/guestTracking');
  expect(readTicket(ticketFrom(), 'local-only', Date.now() + 91 * 86400000)).toBeNull();
  expect(ctx.mail.length).toBe(paymentMethod === 'card' ? 2 : 3);
  const { POST: adminLink } = await import('../admin/guest-link');
  for (const action of ['copy', 'view']) {
    const result = await call(adminLink, { id: orderId, action });
    expect(result.status).toBe(200);
    expect(readTicket((await result.json()).url.split('#')[1], 'local-only')).toBe(orderId);
  }
  expect(
    (await call(adminLink, { id: orderId, action: 'send', email: 'another@example.com' })).status
  ).toBe(400);
  expect((await call(adminLink, { id: orderId, action: 'send' })).status).toBe(200);
  expect(ctx.mail.at(-1).to).toEqual(['test@example.com']);
  expect(ctx.mail.at(-1).html).toContain('/seguimiento#');
  db.data.orders[orderId].userId = 'member';
  expect((await call(adminLink, { id: orderId, action: 'copy' })).status).toBe(404);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({
    event_name: 'Purchase',
    event_id: orderId,
    custom_data: { currency: 'EUR', value: 149.9 },
  });
  expect(read().items.every((i: any) => i.productionStatus === 'shipped')).toBe(true);
});

it('WhatsApp · pack, reintento, pago manual y foto pendiente', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-26T12:00:00Z'));
  const { POST: create } = await import('../admin/whatsapp-order');
  const { blankGroup, blankPiece, quote } = await import('../../../lib/orders/whatsapp');
  const { __mockDb: db } = (await import('../../../lib/firebase-admin')) as any;
  const { POST: pay } = await import('../admin/confirm-payment');
  db.data.products.mini={name:'MINIYO',slug:blankGroup().slug,active:true};
  const group = {
    ...blankGroup(),
    quantity: 3,
    pieces: ['Ana', 'Beto', 'Clara'].map((name) => ({ ...blankPiece(), name })),
  };
  const draft = {
    key: crypto.randomUUID(),
    firstName: 'María',
    lastName: '',
    phone: '600000000',
    email: '',
    delivery: 'correos',
    address: 'Calle Prueba',
    city: 'Breña Alta',
    zipCode: '38710',
    date: '',
    method: 'bizum',
    paid: false,
    groups: [group],
    totalCents: 14990,
  };
  const before = ctx.mail.length;
  const { saleRow } = await import('../../../lib/production/finance');
  const { POST: saveCosts } = await import('../admin/finance');
  const pet = { ...blankGroup(), pieces: [{ ...blankPiece(), extras: ['mascota'] }] };
  const shirt = { ...blankGroup('camiseta-personalizada-100-algodon-disena-la-tuya'), cents: 2000 };
  db.data.products.shirt={name:'Camiseta',slug:shirt.slug,active:true};
  for (const [groups, totalCents, lines] of [
    [[pet], 7870, 2],
    [[shirt], 2880, 1],
    [[pet, shirt], 9870, 3],
  ] as const) {
    const response = await call(create, {
      ...draft,
      groups,
      key: crypto.randomUUID(),
      totalCents,
      paid: true,
    });
    expect(response.status).toBe(201);
    const { id } = await response.json();
    const row = saleRow(id, db.data.orders[id])!;
    expect(row.amount).toBe(totalCents);
    expect(row.sheet?.lines).toHaveLength(lines);
    const sheet = {
      kg: '35',
      lines: [{ name: 'Material de prueba', qty: '1', grams: '80', extra: '0' }],
    };
    const costs = { ...row.costs, material: '2.80' };
    const body = { id, version: 0, costs, sheet };
    expect((await call(saveCosts, { ...body, costs: { ...costs, material: '0' } })).status).toBe(
      400
    );
    expect((await call(saveCosts, body)).status).toBe(200);
    expect((await call(saveCosts, body)).status).toBe(409);
    expect(db.data.orders[id].costs).toBeUndefined();
    expect(db.data.adminOrderCosts[id].sheet).toEqual(sheet);
  }
  expect((await call(create, { ...draft, totalCents: 100 })).status).toBe(409);
  expect(
    (await call(create, { ...draft, groups: [{ ...group, pieces: [blankPiece()] }] })).status
  ).toBe(400);
  const res = await call(create, draft);
  expect(res.status).toBe(201);
  const { id } = await res.json();
  expect((await (await call(create, draft)).json()).id).toBe(id);
  expect(db.data.orders[id]).toMatchObject({
    source: 'whatsapp',
    totalCents: 14990,
    paymentStatus: 'pending',
    shipping: 0,
    userId: null,
  });
  expect((await call(pay, { orderId: id })).status).toBe(200);
  expect((await call(pay, { orderId: id })).status).toBe(409);
  for (let index = 0; index < 3; index++)
    expect((await call(create, { id, index, file: crypto.randomUUID() + '.jpeg' })).status).toBe(
      200
    );
  expect(workflow(db.data.orders[id]).stage).toBe(1);
  expect(ctx.mail.length).toBe(before);
  expect(quote([blankGroup()], 'correos').total).toBe(6370);
  expect(quote([group], 'mrw').total).toBe(16390);
  expect(quote([group], 'pickup', Date.parse('2027-01-08')).total).toBe(16470);
});

it('Producción en lote · transacción entre pedidos y controles de avance', async () => {
  const { __mockDb: db } = (await import('../../../lib/firebase-admin')) as any;
  const { POST: advance } = await import('../admin/production-batch');
  const orders = db.data.orders;
  const figure = {
    name: 'MINIYO',
    productionStage: 'print',
    productionStatus: 'in_production',
    approvedAt: '2026-12-24',
    productionNotes: 'Conservar',
  };
  for (const id of ['pack', 'other'])
    orders[id] = {
      status: 'processing',
      paymentStatus: 'paid',
      items: [{ ...figure }, { ...figure }, { ...figure }],
    };
  const lines = [0, 1, 2].map((itemIndex) => ({ orderId: 'pack', itemIndex }));
  const extra = { orderId: 'other', itemIndex: 0 };
  const payload = { lines: [...lines, extra], previous: 'print', next: 'cure' };
  const run = async (body: unknown) => (await call(advance, body)).status;
  expect(await run({ ...payload, lines: [extra, extra] })).toBe(400);
  expect(await run({ ...payload, next: 'paint' })).toBe(409);
  orders.other.paymentStatus = 'pending';
  expect(await run(payload)).toBe(409);
  orders.other.paymentStatus = 'paid';
  orders.other.items[0].customization = { designMode: 'send-later' };
  expect(await run(payload)).toBe(409);
  delete orders.other.items[0].customization;
  orders.other.items[0].productionStage = 'waiting';
  expect(await run({ ...payload, lines: [extra], previous: 'waiting', next: 'approved' })).toBe(
    409
  );
  expect(await run(payload)).toBe(409);
  expect(orders.pack.items.every((i: any) => i.productionStage === 'print')).toBe(true);
  orders.other.items[0].productionStage = 'print';
  expect(await run(payload)).toBe(200);
  expect(await run(payload)).toBe(409);
  expect(
    orders.pack.items.every(
      (i: any) => i.productionStage === 'cure' && i.productionNotes === 'Conservar'
    )
  ).toBe(true);
  expect(orders.other.items.map((i: any) => i.productionStage)).toEqual(['cure', 'print', 'print']);
});

it('Historial y aviso único al completar el pack, incluso si se reabre', async () => {
  const { __mockDb: db } = (await import('../../../lib/firebase-admin')) as any;
  const { POST: advance } = await import('../admin/production-batch');
  const { POST: done } = await import('../admin/notice-done');
  vi.stubEnv('WORKSHOP_READY_EMAIL', 'true');
  vi.stubEnv('RESEND_API_KEY', 'local-only');
  vi.stubEnv('INTERNAL_API_SECRET', 'local-only');
  const run = (orderId: string, indices: number[]) =>
    call(advance, {
      lines: indices.map((itemIndex) => ({ orderId, itemIndex })),
      previous: 'pack',
      next: 'ready',
    });
  const start = ctx.mail.length;
  for (const id of ['store', 'chat']) {
    const order = (db.data.orders[id] = {
      source: id === 'chat' ? 'whatsapp' : 'shop',
      status: 'processing',
      paymentStatus: 'paid',
      shippingInfo: { email: 'test@example.com' },
      items: [0, 1, 2].map(() => ({
        name: 'MINIYO',
        productionStage: 'pack',
        productionStatus: 'in_production',
        approvedAt: '2026-12-24',
      })),
    } as any);
    const read = () => db.data.orders[id];
    expect((await run(id, [0, 1])).status).toBe(200);
    expect(read().readyNotice).toBeUndefined();
    expect((await run(id, [2])).status).toBe(200);
    expect(read().readyNotice).toBe(id === 'store' ? 'accepted' : 'manual');
    expect(read().activity.filter((e: any) => e.title === 'Pedido completo')).toHaveLength(1);
    if (id === 'chat') {
      expect((await call(done, { id })).status).toBe(200);
      expect((await call(done, { id })).status).toBe(409);
    }
    read().items[2] = {
      ...order.items[2],
      productionStage: 'pack',
      productionStatus: 'in_production',
    };
    expect((await run(id, [2])).status).toBe(200);
    expect(ctx.mail.length).toBe(start + 1);
  }
});

it('deniega acceso a datos y operaciones del taller sin permisos de administrador', async () => {
  const finance = await import('../admin/finance');
  const whatsapp = await import('../admin/whatsapp-order');
  const batch = await import('../admin/production-batch');
  const link = await import('../admin/guest-link');
  const paid = await import('../admin/confirm-payment');
  ctx.admin = false;
  try {
    for (const handler of [
      finance.GET,
      finance.POST,
      whatsapp.POST,
      batch.POST,
      link.POST,
      paid.POST,
    ]) {
      expect((await call(handler, {})).status).toBe(403);
    }
  } finally {
    ctx.admin = true;
  }
});
