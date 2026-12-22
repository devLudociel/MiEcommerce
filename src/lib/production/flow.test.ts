import { it, expect } from 'vitest';
import { workflow } from './flow';
const ready = { productionStatus: 'ready' };
const ticket = { status: 'processing', paymentStatus: 'paid', items: [ready, ready] };
it('solo sale el pedido completo y pagado', () => {
  expect(workflow(ticket).canShip).toBe(true);
  for (const exception of [
    { paymentStatus: 'pending' },
    { items: [ready, { productionStatus: 'in_production' }] },
    { items: [] },
    { status: 'cancelled' },
    { status: 'shipped' },
  ])
    expect(workflow({ ...ticket, ...exception }).canShip).toBe(false);
});
it('recogida directa y entrega tras envío', () => {
  expect(workflow(ticket).canDeliver).toBe(false);
  expect(
    workflow({ ...ticket, shippingInfo: { shippingMethodName: 'Recogida en taller' } })
  ).toMatchObject({ canShip: false, canDeliver: true });
  expect(workflow({ ...ticket, status: 'shipped' }).canDeliver).toBe(true);
  expect(workflow({ ...ticket, status: 'delivered' }).canDeliver).toBe(false);
});
it('comprueba las fotos pendientes de cada figura', () => {
  const line = { ...ready, customization: { designMode: 'send-later' } };
  expect(workflow({ ...ticket, items: [ready, line] }).canShip).toBe(false);
  expect(
    workflow({
      ...ticket,
      items: [
        ready,
        { ...line, customization: { ...line.customization, uploadedImagePath: 'foto.jpeg' } },
      ],
    }).canShip
  ).toBe(true);
});
