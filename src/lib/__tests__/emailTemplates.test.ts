import { describe, it, expect } from 'vitest';
import {
  designReminderTemplate,
  orderConfirmationTemplate,
  bizumPaymentTemplate,
  orderShippingTemplate,
  orderStatusUpdateTemplate,
} from '../emailTemplates';
import { readyTemplate } from '../email/layout';
import { addGuestButton } from '../orders/guestTracking';
import type { OrderData } from '../../types/firebase';

function buildOrder(overrides: Partial<OrderData> = {}): OrderData {
  return {
    id: 'ABCDEFGH123456',
    items: [],
    shippingInfo: {
      firstName: 'Laura',
      lastName: 'Pérez',
      email: 'laura@example.com',
      phone: '600000000',
      address: 'Calle Real 1',
      city: 'Los Llanos',
      state: 'Santa Cruz de Tenerife',
      zipCode: '38760',
      country: 'España',
    },
    paymentInfo: { method: 'card' },
    subtotal: 20,
    shipping: 5,
    total: 25,
    status: 'confirmed',
    paymentStatus: 'paid',
    createdAt: { toDate: () => new Date('2026-07-10T10:00:00Z') } as OrderData['createdAt'],
    ...overrides,
  } as OrderData;
}

describe('designReminderTemplate', () => {
  it('incluye número de pedido en asunto y cuerpo', () => {
    const { subject, html } = designReminderTemplate(buildOrder(), [
      { name: 'Camiseta personalizada', quantity: 1 },
    ]);

    expect(subject).toContain('#ABCDEFGH');
    expect(html).toContain('#ABCDEFGH');
    expect(html).toContain('Camiseta personalizada');
  });

  it('saluda por nombre y muestra cantidad cuando es mayor que 1', () => {
    const { html } = designReminderTemplate(buildOrder(), [{ name: 'Taza mágica', quantity: 3 }]);

    expect(html).toContain('Laura');
    expect(html).toContain('× 3');
  });

  it('escapa HTML en nombres de producto y de cliente', () => {
    const order = buildOrder({
      shippingInfo: {
        ...buildOrder().shippingInfo,
        firstName: '<b>Eva</b>',
      },
    });
    const { html } = designReminderTemplate(order, [
      { name: 'Taza <script>alert(1)</script>', quantity: 1 },
    ]);

    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;b&gt;Eva&lt;/b&gt;');
  });

  it('indica el email de contacto para enviar el diseño', () => {
    const { html } = designReminderTemplate(buildOrder(), [{ name: 'Sudadera', quantity: 1 }]);

    expect(html).toContain('pedidos@imprimearte.es');
  });
});

describe('orderConfirmationTemplate', () => {
  it('explica cómo enviar la foto cuando falta', () => {
    const items = [
      { name: 'MINIYO', price: 44.9, quantity: 1, customization: { designMode: 'send-later' } },
    ] as unknown as OrderData['items'];
    const { html } = orderConfirmationTemplate(buildOrder({ items }));

    expect(html).toContain('https://wa.me/34645341452');
    expect(html).toContain('ABCDEFGH123456');
    expect(html).toContain('Nos falta tu foto o diseño');
  });

  it('no pide fotos si no falta ninguna', () => {
    expect(orderConfirmationTemplate(buildOrder()).html).not.toContain('Nos falta');
  });
});

describe('datos reales del pedido', () => {
  const shippingInfo = {
    ...buildOrder().shippingInfo,
    firstName: undefined,
    lastName: undefined,
    fullName: 'Laura Pérez',
  } as unknown as OrderData['shippingInfo'];

  it('saluda con el nombre que guarda la compra', () => {
    const { html } = orderConfirmationTemplate(buildOrder({ shippingInfo }));

    expect(html).toContain('Gracias por tu compra, Laura');
    expect(html).not.toContain('undefined');
  });

  it('explica cómo pagar por Bizum sin dar el pedido por confirmado', () => {
    const order = buildOrder({
      shippingInfo,
      paymentStatus: 'pending',
      status: 'pending',
      ...({ paymentMethod: 'bizum' } as object),
    });
    const { subject, html } = bizumPaymentTemplate(order);

    expect(html).toContain('643 037 152');
    expect(html).toContain('25,00 €');
    expect(html).toContain('ABCDEFGH');
    expect(subject + html).not.toMatch(/confirmado/i);
    expect(html).not.toContain('undefined');
  });
});

it('distingue recogida y envío e integra un solo enlace privado en la plantilla', () => {
  const pickup = readyTemplate('ABCDEFGH123456', true);
  expect(pickup.html).toContain('Acordar la recogida');
  const shipping = readyTemplate('ABCDEFGH123456', false);
  expect(shipping.html).not.toContain('Acordar la recogida');
  const order = buildOrder();
  for (const mail of [
    pickup,
    shipping,
    orderConfirmationTemplate(order),
    orderStatusUpdateTemplate(order, 'processing'),
    orderShippingTemplate(order, '123', 'Correos'),
    bizumPaymentTemplate(order),
  ]) {
    const html = addGuestButton(mail.html, 'https://imprimearte.es/seguimiento#test');
    expect(html).toContain('logoFac.png');
    expect(html).toContain('#ABCDEFGH');
    expect(html).not.toContain('/admin/');
    expect(html.match(/seguimiento#test/g)).toHaveLength(1);
    expect(html.indexOf('Ver el estado')).toBeGreaterThan(html.indexOf('<h1'));
  }
});
it('escapa el localizador y descarta protocolos no seguros', () => {
  const { html } = orderShippingTemplate(buildOrder(), '<script>', 'MRW', 'javascript:alert(1)');
  expect(html).not.toMatch(/javascript:|<script>/);
  expect(html).toContain('envio=%3Cscript%3E');
});
