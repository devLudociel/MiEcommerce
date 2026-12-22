import { it, expect, vi, beforeEach } from 'vitest';
import { GET, POST } from '../../pages/api/admin/workshop-board';
import { attention, loadFor, toJobs, dateKey } from './board';
import { workshopCategories } from '../workshopCatalog';

const mock = vi.hoisted(() => ({ auth: vi.fn(), read: vi.fn(), update: vi.fn() }));
vi.mock('../auth-helpers', () => ({
  verifyAdminAuth: mock.auth,
  getSecurityHeaders: () => ({ 'Cache-Control': 'no-store' }),
}));
vi.mock('../firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({ doc: () => ({ id: 'A' }) }),
    runTransaction: (fn: Function) => fn({ get: mock.read, update: mock.update }),
  }),
}));
const order = {
  status: 'processing',
  items: [
    {
      name: 'Figura',
      approvedAt: '2026-12-10',
      productSlug: workshopCategories[0]!.products[0],
      quantity: 2,
    },
    {
      name: 'Camiseta',
      quantity: 1,
      personMinutes: 40,
      machineMinutes: 60,
      productionDay: '2026-12-14',
    },
    { name: 'Enviado', productionStatus: 'shipped' },
  ],
};
const plan = {
  orderId: 'A',
  itemIndex: 0,
  status: 'ready',
  personMinutes: 400,
  machineMinutes: 60,
  day: '2026-12-15',
  due: '2026-12-16',
  version: 'v1',
  machine: 'resin',
};
const context = (payload: object) =>
  ({
    request: new Request('http://localhost/api/admin/workshop-board', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  }) as Parameters<typeof POST>[0];
beforeEach(() => {
  vi.clearAllMocks();
  mock.auth.mockResolvedValue({ isAuthenticated: true, isAdmin: true });
  mock.read.mockResolvedValue({ data: () => order, updateTime: { valueOf: () => 'v1' } });
});
it('sugiere siete horas manuales por figura y no inventa tiempos de impresión', () => {
  const rows = toJobs('A', 'v1', order);
  expect(rows.length).toBe(2);
  expect(rows[0]).toMatchObject({
    machine: 'resin',
    personMinutes: 840,
    machineMinutes: null,
    suggested: true,
  });
  expect(rows[1]?.machine).toBe('other');
});
it('distingue tiempo manual, máquinas y trabajo terminado', () => {
  const rows = toJobs('A', 'v1', order);
  const day = '2026-12-14';
  const load = loadFor([...rows, { ...rows[1]!, status: 'ready' }], day);
  expect(load.manual).toBe(40);
  expect(load.equipment[0]?.minutes).toBe(60);
  expect(load.count).toBe(1);
});
it('calcula el límite para otra isla sin confundirlo con la fecha elegida', () => {
  const [job] = toJobs('A', 'v1', { ...order, promisedDate: '2026-12-16', deliveryMode: 'island' });
  expect(job?.due).toBe('2026-12-14');
  expect(job?.day).toBe('');
  expect(attention({ ...job!, day: '2026-12-15' }, '2026-12-13')).toBe('Fuera de plazo');
  expect(attention({ ...job!, status: 'ready' }, '2026-12-17')).toBe('');
});
it('usa la fecha de Canarias en verano', () =>
  expect(dateKey(new Date('2026-07-12T23:30:00Z'))).toBe('2026-07-13'));
it('rechaza la lectura y la edición sin perfil de administrador', async () => {
  mock.auth.mockResolvedValue({ isAuthenticated: true, isAdmin: false });
  expect((await GET(context({}))).status).toBe(403);
  expect((await POST(context(plan))).status).toBe(403);
  expect(mock.read).not.toHaveBeenCalled();
});
it('valida fechas, máquinas y minutos', async () => {
  for (const patch of [
    { day: '2026-02-31' },
    { personMinutes: -1 },
    { machine: 'bordado' },
    { status: 'shipped' },
  ])
    expect((await POST(context({ ...plan, ...patch }))).status).toBe(400);
  expect(mock.update).not.toHaveBeenCalled();
});
it('evita guardar una ficha anterior y alterar piezas enviadas', async () => {
  for (const patch of [{ version: 'v0' }, { itemIndex: 2 }])
    expect((await POST(context({ ...plan, ...patch }))).status).toBe(409);
  expect(mock.update).not.toHaveBeenCalled();
});
it('solo actualiza la planificación de la línea elegida', async () => {
  expect((await POST(context(plan))).status).toBe(200);
  const update = mock.update.mock.calls[0]![1];
  expect(update.items[0]).toMatchObject({
    productionDay: plan.day,
    productionMachine: 'resin',
    productionStatus: 'ready',
    quantity: 2,
  });
  expect(update.items[1]).toEqual(order.items[1]);
  expect(update.status).toBeUndefined();
  expect(update.paymentStatus).toBeUndefined();
});
