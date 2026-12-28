import { editions, miniExtras } from './miniyo';
import { styles } from './miniPack';
import type { OrderData, OrderItem } from './firebase';
import { bizumInstructions } from './orders/bizum';
import { pendingPhotos } from './orders/pendingPhotos';
import { button, layout, panel, row, text } from './email/layout';
import {
  generateDesignPreviewHTML,
  generateConfiguratorPreviewHTML,
  generateCustomizationSummary,
} from './email/designPreview';

const money = (amount: number) =>
  Number(amount || 0)
    .toFixed(2)
    .replace('.', ',') + ' €';
function customer(order: OrderData) {
  const info = order.shippingInfo as Partial<Record<'fullName' | 'firstName' | 'lastName', string>>;
  const full = info.fullName || [info.firstName, info.lastName].filter(Boolean).join(' ');
  return { full: text(full), first: text(info.firstName || full.split(' ')[0] || '') };
}
const ref = (order: OrderData) => '#' + order.id?.slice(0, 8);
function photos(order: OrderData) {
  const pending = pendingPhotos(order as Parameters<typeof pendingPhotos>[0]);
  if (!pending) return '';
  return panel(
    '<strong>Nos falta tu foto o diseño</strong><br>Adjunta los archivos por WhatsApp. El mensaje incluye tu número de pedido.' +
      button(pending.url, 'Enviar por WhatsApp')
  );
}

export function bizumPaymentTemplate(order: OrderData) {
  const pay = bizumInstructions(order);
  const content = pay
    ? `Hola, ${customer(order).first}. Hemos recibido tu pedido. Para empezar a prepararlo, envíanos el importe por Bizum con este concepto.
  ${panel(row('Número', pay.phone) + row('Importe', pay.amount) + row('Concepto', pay.concept))}
  Si ya pagaste, no repitas el envío. Te avisaremos cuando comprobemos el ingreso.${photos(order)}`
    : 'Consulta el estado del pedido antes de realizar el pago.';
  return {
    subject: `Paga tu pedido ${ref(order)} por Bizum - ImprimeArte`,
    html: layout('Pago por Bizum', content, order.id),
  };
}

function piece(item: OrderItem & { name?: string; price?: number; previewImageUrl?: string }) {
  const c = item.customization;
  const name = item.name || item.productName || 'Artículo';
  const opts = c as Record<string, unknown> | undefined;
  const version = editions.find((e) => e.id === opts?.option_tamano);
  const style = styles.find((e) => e.id === opts?.option_estilo);
  if (version && style && opts?.option_nombre_caja) {
    const details = [
      style.name,
      version.name + ' · ' + version.cm + ' cm',
      opts.option_color_caja_label && 'Caja ' + opts.option_color_caja_label,
      ...miniExtras.filter((x) => opts['option_' + x.id] === 'si').map((x) => x.label),
    ].filter(Boolean);
    return (
      '<div style="padding:12px 0;border-top:1px solid #ebe6f0">' +
      row(
        'MINIYO · ' + opts.option_nombre_caja,
        money((item.price ?? item.unitPrice) * item.quantity)
      ) +
      '<span style="font-size:14px;color:#614f6a">' +
      text(details.join(' · ')) +
      '</span>' +
      [opts.option_mensaje_caja, opts.option_detalles]
        .filter(Boolean)
        .map((v) => '<br>' + text(v))
        .join('') +
      '</div>'
    );
  }
  const preview = c
    ? generateDesignPreviewHTML(name, c, item.previewImageUrl) || generateConfiguratorPreviewHTML(c)
    : '';
  const description = [item.variantName, c && generateCustomizationSummary(c)]
    .filter(Boolean)
    .join(' · ');
  return `<div style="padding:14px 0;border-top:1px solid #ebe6f0">${row(item.quantity + ' × ' + name, money((item.price ?? item.unitPrice) * item.quantity))}
 ${description ? '<small>' + text(description) + '</small>' : ''}${preview}</div>`;
}

function address(order: OrderData) {
  const info = order.shippingInfo;
  const details = info as typeof info & { shippingMethod?: string; shippingMethodName?: string };
  const pickup =
    (order as OrderData & { deliveryMode?: string }).deliveryMode === 'pickup' ||
    /recogida|recoger|retiro|retirar|pick[ -]?up/i.test(
      details.shippingMethodName || details.shippingMethod || ''
    );
  if (pickup)
    return '<p><strong>Recogida en el taller</strong><br>Te avisaremos cuando puedas pasar a recogerlo.</p>';
  return (
    '<p><strong>Dirección de entrega</strong><br>' +
    [
      customer(order).full,
      text(info.address),
      [info.zipCode, info.city, info.state].filter(Boolean).map(text).join(' · '),
      text(info.country),
      text(info.phone),
      text(info.email),
    ]
      .filter(Boolean)
      .join('<br>') +
    '</p>'
  );
}

export function orderConfirmationTemplate(order: OrderData) {
  const date = order.createdAt?.toDate?.() ?? new Date();
  const estimated = new Date(date);
  estimated.setDate(estimated.getDate() + 7);
  const shipping = Number(order.shipping ?? 0);
  const adjustment = Math.round((order.total - order.subtotal - shipping) * 100) / 100;
  const summary = panel(
    row('Subtotal', money(order.subtotal)) +
      row('Envío', shipping ? money(shipping) : 'Gratis') +
      (adjustment ? row('Ajustes', money(adjustment)) : '') +
      '<div style="border-top:1px solid #dbcce9">' +
      row('Total', money(order.total)) +
      '</div>'
  );
  return {
    subject: `✅ Pedido Confirmado ${ref(order)} - ImprimeArte`,
    html: layout(
      'Pedido confirmado',
      `Gracias por tu compra, ${customer(order).first}. Hemos recibido tu pago.
 ${photos(order)}
 <p><strong>Resumen del pedido</strong><br>${date.toLocaleDateString('es-ES')}</p>
 ${order.items.map(piece).join('')}${summary}${address(order)}
 <p>Fecha estimada de entrega o recogida · ${estimated.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}</p>`,
      order.id
    ),
  };
}

export function orderStatusUpdateTemplate(order: OrderData, newStatus: string) {
  const states = new Map<string, [string, string]>([
    [
      'paid',
      ['Pago confirmado', 'Hemos recibido tu pago. Ahora revisaremos los detalles del pedido.'],
    ],
    ['processing', ['En producción', 'Ya estamos trabajando en tu pedido en el taller.']],
    ['shipped', ['Pedido enviado', 'Tu paquete ha salido del taller.']],
    [
      'delivered',
      ['Pedido entregado', 'Gracias por confiar en nuestro taller. ¡Esperamos que lo disfrutes!'],
    ],
    [
      'cancelled',
      ['Pedido cancelado', 'Hemos cancelado tu pedido. Si tienes dudas, escríbenos por WhatsApp.'],
    ],
  ]);
  const [title, message] = states.get(newStatus) ?? [
    'Novedades de tu pedido',
    'El estado de tu pedido ha cambiado.',
  ];
  return {
    subject: `${title} · Pedido ${ref(order)}`,
    html: layout(
      title,
      `Hola, ${customer(order).first}. ${message}${panel(row('Total del pedido', money(order.total)))}`,
      order.id
    ),
  };
}

export function newsletterWelcomeTemplate(_email: string) {
  return {
    subject: '¡Te damos la bienvenida a ImprimeArte!',
    html: layout(
      'Bienvenido al taller',
      'Gracias por suscribirte. Aquí recibirás ideas de regalos personalizados, novedades y descuentos.' +
        panel(
          '<strong>10 % de descuento en tu próxima compra</strong><br>Usa el código <strong>BIENVENIDA10</strong> al pagar.'
        ) +
        button('https://imprimearte.es', 'Explorar productos') +
        '<p style="text-align:center"><a href="https://instagram.com/imprimarte">Instagram</a> · <a href="https://facebook.com/imprimarte">Facebook</a> · <a href="https://tiktok.com/@imprimarte">TikTok</a></p>' +
        '<p style="font-size:13px;text-align:center"><a style="color:#41153e" href="mailto:info@imprimearte.es?subject=Baja%20del%20bolet%C3%ADn">Darse de baja</a></p>'
    ),
  };
}

export function orderShippingTemplate(
  order: OrderData,
  trackingNumber: string,
  carrier: string,
  trackingUrl?: string
) {
  const code = encodeURIComponent(trackingNumber);
  const carriers: Record<string, string> = {
    correos: 'https://www.correos.es/es/es/herramientas/localizador/envios?numero=' + code,
    mrw:
      'https://www.mrw.es/seguimiento_envios/MRW_resultados_consultas.asp?modo=nacional&envio=' +
      code,
    seur: 'https://www.seur.com/livetracking/',
    dhl: 'https://www.dhl.com/es-es/home/tracking.html',
    gls: 'https://gls-group.com/ES/es/seguimiento-envios',
    ups: 'https://www.ups.com/track?loc=es_ES',
    nacex: 'https://www.nacex.es/cambiaNegocio.do?destino=verEstadosEnvio',
    'correos express': 'https://www.correosexpress.com/wpccont/tcs/index.html',
  };
  const key = carrier.toLowerCase().trim();
  const url =
    trackingUrl && /^https:\/\//i.test(trackingUrl)
      ? trackingUrl
      : Object.hasOwn(carriers, key)
        ? carriers[key]
        : undefined;
  return {
    subject: `📦 ¡Tu pedido ${ref(order)} está en camino! - ImprimeArte`,
    html: layout(
      'Tu pedido está en camino',
      `Hola, ${customer(order).first}. Tu paquete ya ha salido del taller.${panel('<strong>' + text(carrier) + '</strong><br>Localizador<br><strong>' + text(trackingNumber) + '</strong>' + (url ? button(url, 'Localizar mi envío') : ''))}${address(order)}`,
      order.id
    ),
  };
}

export function designReminderTemplate(
  order: OrderData,
  pendingItems: Array<{ name: string; quantity: number }>
) {
  const id = ref(order);
  const items = pendingItems
    .map((i) => text(i.name) + (i.quantity > 1 ? ' × ' + i.quantity : ''))
    .join('<br>');
  return {
    subject: `Falta tu diseño para el pedido ${id} - ImprimeArte`,
    html: layout(
      'Nos falta tu foto o diseño',
      `Hola, ${customer(order).first}. Elegiste enviar el diseño después de comprar. Necesitamos los archivos para empezar a preparar estos artículos.${panel(items)}
 Adjunta tu archivo PNG, JPG, PDF o SVG a un correo dirigido a pedidos@imprimearte.es. Indica el pedido ${text(id)}.
 ${button('mailto:pedidos@imprimearte.es?subject=' + encodeURIComponent('Diseño pedido ' + id), 'Enviar mi diseño')}`,
      order.id
    ),
  };
}
