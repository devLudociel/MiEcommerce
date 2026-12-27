import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST } from '../save-order';

const createIntent = vi.hoisted(() =>
  vi.fn(async () => ({ id: 'pi_pack', client_secret: 'test_pack' }))
);
vi.mock('stripe', () => ({
  default: class StripeTest {
    paymentIntents = { create: createIntent };
  },
}));
// Mock CSRF protection (tested separately, should not block business logic tests)
vi.mock('../../../lib/csrf', () => ({
  validateCSRF: vi.fn(() => ({ valid: true })),
  createCSRFErrorResponse: vi.fn(),
}));

// Mock FieldValue helpers
vi.mock('firebase-admin/firestore', () => ({
  FieldValue: {
    serverTimestamp: () => new Date(),
    increment: (n: number) => ({ __inc: n }),
  },
  Timestamp: {
    fromMillis: (ms: number) => new Date(ms),
  },
  FieldPath: {
    documentId: () => '__name__',
  },
}));

// Mock Admin DB provider
vi.mock('../../../lib/firebase-admin', async () => {
  const { createDb } = await import('./testDb');
  const db = createDb();
  return {
    getAdminDb: () => db,
    __mockDb: db,
  } as any;
});

describe('API save-order', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('rechaza datos incompletos (400)', async () => {
    const req = new Request('http://local/api/save-order', {
      method: 'POST',
      body: JSON.stringify({ items: [] }),
    });
    const res = await POST({ request: req } as any);
    expect(res.status).toBe(400);
  });

  it('guarda pedido con precios calculados en servidor', async () => {
    // Inicializar wallet usuario
    const { __mockDb } = (await import('../../../lib/firebase-admin')) as any;
    __mockDb.data.shipping_zones['z1'] = {
      active: true,
      priority: 1,
      provinces: ['Las Palmas'],
      postalCodes: [],
    };
    __mockDb.data.shipping_methods['m1'] = {
      active: true,
      zoneId: 'z1',
      basePrice: 0,
    };
    __mockDb.data.products['p1'] = {
      name: 'Prod 1',
      basePrice: 10,
      active: true,
      tags: [],
    };

    const req = new Request('http://local/api/save-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: 'test-key-12345',
        checkoutId: 'test-key-12345',
        items: [{ productId: 'p1', name: 'Prod 1', quantity: 2 }],
        shippingInfo: {
          fullName: 'Juan Pérez',
          email: 'juan@example.com',
          phone: '123456789',
          address: 'Calle Test 123',
          city: 'Madrid',
          state: 'Las Palmas',
          zipCode: '28001',
          country: 'España',
          shippingMethodId: 'm1',
        },
        usedWallet: false,
      }),
    });

    const res = await POST({ request: req } as any);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.orderId).toBeTruthy();

    // Verificaciones en memoria
    const orders = Object.values(__mockDb.data.orders);
    expect(orders.length).toBe(1);
    expect(orders[0].total).toBe(20);

    // NOTA: Wallet debit y cashback ahora se ejecutan en finalize-order (después de confirmar pago)
    // En save-order solo se guarda el pedido, las transacciones de wallet se difieren
    // para evitar debitar fondos antes de confirmar el pago con Stripe
  });

  it('continúa si se solicita wallet sin autenticación (no falla 200)', async () => {
    const { __mockDb } = (await import('../../../lib/firebase-admin')) as any;
    __mockDb.data.shipping_zones['z1'] = {
      active: true,
      priority: 1,
      provinces: ['Las Palmas'],
      postalCodes: [],
    };
    __mockDb.data.shipping_methods['m1'] = {
      active: true,
      zoneId: 'z1',
      basePrice: 0,
    };
    __mockDb.data.products['p1'] = {
      name: 'Prod 1',
      basePrice: 10,
      active: true,
      tags: [],
    };

    const req = new Request('http://local/api/save-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: 'test-key-67890',
        checkoutId: 'test-key-67890',
        items: [{ productId: 'p1', name: 'Prod 1', quantity: 2 }],
        shippingInfo: {
          fullName: 'Juan García',
          email: 'juan2@example.com',
          phone: '987654321',
          address: 'Avenida Test 456',
          city: 'Barcelona',
          state: 'Las Palmas',
          zipCode: '08001',
          country: 'España',
          shippingMethodId: 'm1',
        },
        usedWallet: true,
      }),
    });
    const res = await POST({ request: req } as any);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
  });

  it('ignora __proto__ en customization y no rompe con 500', async () => {
    const { __mockDb } = (await import('../../../lib/firebase-admin')) as any;
    __mockDb.data.shipping_zones['z1'] = {
      active: true,
      priority: 1,
      provinces: ['Las Palmas'],
      postalCodes: [],
    };
    __mockDb.data.shipping_methods['m1'] = {
      active: true,
      zoneId: 'z1',
      basePrice: 0,
    };
    __mockDb.data.products['p1'] = {
      name: 'Prod 1',
      basePrice: 10,
      active: true,
      tags: [],
    };

    const req = new Request('http://local/api/save-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: 'test-key-proto-1',
        checkoutId: 'test-key-proto-1',
        items: [
          {
            productId: 'p1',
            name: 'Prod 1',
            quantity: 1,
            customization: JSON.parse('{"__proto__":{"polluted":"yes"},"safe":"ok"}'),
          },
        ],
        shippingInfo: {
          fullName: 'Ana García',
          email: 'ana2@example.com',
          phone: '987654321',
          address: 'Avenida Test 456',
          city: 'Barcelona',
          state: 'Las Palmas',
          zipCode: '08001',
          country: 'España',
          shippingMethodId: 'm1',
        },
        usedWallet: false,
      }),
    });

    const res = await POST({ request: req } as any);
    expect(res.status).toBe(200);
    expect((Object.prototype as any).polluted).toBeUndefined();
  });

  it('rechaza si la cantidad excede el stock (409)', async () => {
    const { __mockDb } = (await import('../../../lib/firebase-admin')) as any;
    __mockDb.data.shipping_zones['z1'] = {
      active: true,
      priority: 1,
      provinces: ['Las Palmas'],
      postalCodes: [],
    };
    __mockDb.data.shipping_methods['m1'] = {
      active: true,
      zoneId: 'z1',
      basePrice: 0,
    };
    __mockDb.data.products['p1'] = {
      name: 'Prod 1',
      basePrice: 10,
      active: true,
      tags: [],
      trackInventory: true,
      stock: 1,
      allowBackorder: false,
    };

    const req = new Request('http://local/api/save-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: 'test-key-stock-1',
        checkoutId: 'test-key-stock-1',
        items: [{ productId: 'p1', name: 'Prod 1', quantity: 2 }],
        shippingInfo: {
          fullName: 'Ana Pérez',
          email: 'ana@example.com',
          phone: '123456789',
          address: 'Calle Stock 123',
          city: 'Madrid',
          state: 'Las Palmas',
          zipCode: '28001',
          country: 'España',
          shippingMethodId: 'm1',
        },
        usedWallet: false,
      }),
    });

    const res = await POST({ request: req } as any);
    expect(res.status).toBe(409);
    const data = await res.json();
    expect(data.error).toBe('INSUFFICIENT_STOCK');
  });
});

it.each([
  ['Correos', 8.8, 100, 164.9],
  ['MRW urgente', 14, 0, 178.9],
] as const)(
  'conserva cada referencia y recalcula un pack con %s al reintentar',
  async (name, basePrice, freeShippingThreshold, total) => {
    const { __mockDb: db } = (await import('../../../lib/firebase-admin')) as any;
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
        attributes: [
          { id: 'tamano', type: 'select', required: true, label: 'Tamaño', options: [] },
        ],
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
        ...(i === 1 ? { option_mascota: 'si' } : {}),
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
      usedWallet: false,
    });
    const save = async () => {
      const request = new Request('http://local/api/save-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
      const response = await POST({ request } as any);
      const result = await response.json();
      expect(response.status, JSON.stringify(result)).toBe(200);
      return result;
    };
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-12-24T11:00:00Z'));
      const { orderId: id, orderAccessToken } = await save();
      expect((await save()).orderId).toBe(id);
      const { POST: pay } = await import('../create-payment-intent');
      const request = new Request('http://local/api/create-payment-intent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: id, orderAccessToken }),
      });
      createIntent.mockClear();
      const payment = await pay({ request } as any);
      expect(payment.status, await payment.text()).toBe(200);
      expect(createIntent).toHaveBeenCalledTimes(1);
      expect(createIntent).toHaveBeenCalledWith(
        expect.objectContaining({ amount: Math.round(total * 100), currency: 'eur' }),
        { apiVersion: '2024-12-18.acacia', idempotencyKey: 'pi_' + id }
      );
      const order = db.data.orders[id];
      expect(order.total).toBe(total);
      expect(order.items.map((row: any) => row.customization)).toEqual(
        items.map((i) => i.customization)
      );
      expect(order.items.map((row: any) => row.price)).toEqual([49.97, 64.97, 49.96]);
    } finally {
      vi.useRealTimers();
    }
  }
);
