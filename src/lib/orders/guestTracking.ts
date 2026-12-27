import { createHmac, timingSafeEqual } from 'node:crypto';
import { currentStage, steps, type Piece } from '../production/stages';
import { missingFile, workflow } from '../production/flow';
import { editions } from '../miniyo';

const day = 86400000;
function sign(payload: string, secret: string) {
  return createHmac('sha256', secret)
    .update('guest-tracking:v1:' + payload)
    .digest('base64url');
}
export function guestLink(id: string, secret: string, origin: string, now = Date.now()) {
  if (!secret || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return null;
  const site =
    import.meta.env.DEV && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
      ? origin
      : 'https://imprimearte.es';
  const payload = id + '.' + (now + 90 * day);
  return site + '/seguimiento#' + payload + '.' + sign(payload, secret);
}
export function readTicket(value: unknown, secret: string, now = Date.now()) {
  if (
    !secret ||
    typeof value !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}\.\d{13}\.[\w-]{43}$/.test(value)
  )
    return null;
  const [id = '', expires, proof] = value.split('.');
  if (proof?.length !== 43 || Number(expires) <= now) return null;
  const expected = sign(id + '.' + expires, secret);
  return timingSafeEqual(Buffer.from(proof), Buffer.from(expected)) ? id : null;
}
export function addGuestButton(html: string, url: string) {
  const button =
    '<div style="text-align:center;padding:24px 12px;background:#fff"><a style="display:inline-block;background:#41153e;color:white;font:700 16px Arial;padding:16px 24px;border-radius:28px;text-decoration:none" href="' +
    url +
    '">Ver el estado de mi pedido</a><p style="font:14px Arial;color:#665569">Enlace privado válido durante 90 días. No lo compartas.</p></div>';
  return html.replace(/<body\b[^>]*>/i, (tag) => tag + button);
}
type Item = Piece & {
  quantity?: number;
  customization?: Record<string, unknown>;
  uploadedFiles?: unknown[];
};
type Ticket = Parameters<typeof workflow>[0] & {
  source?: string;
  items?: Item[];
  carrier?: string;
  trackingNumber?: string;
  paymentMethod?: string;
  paymentInfo?: { method?: string };
};
const clean = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 90) : '');
export function publicProgress(id: string, order: Ticket) {
  const flow = workflow(order);
  const status = order.status || 'pending';
  const stop: Record<string, string> = {
    cancelled: 'Pedido cancelado',
    canceled: 'Pedido cancelado',
    refunded: 'Importe devuelto',
    on_hold: 'Pedido en pausa',
  };
  const stopped = Object.hasOwn(stop, status)
    ? stop[status]
    : order.paymentStatus === 'refunded'
      ? 'Importe devuelto'
      : '';
  const paid = flow.paid || order.paymentStatus === 'completed';
  const bizum = (order.paymentMethod || order.paymentInfo?.method) === 'bizum';
  const phase = stopped ? -1 : paid && flow.missing && flow.active ? 1 : flow.stage;
  const items = ((order.items as Item[]) || []).map((line, i) => {
    const c = line.customization || {};
    const version = editions.find((e) => e.id === c.option_tamano);
    const style =
      c.option_estilo === 'pop'
        ? 'Pop Clásico'
        : c.option_estilo === 'attitude'
          ? 'Attitude 08'
          : '';
    const stage = currentStage(line);
    const title = version
      ? clean(c.option_nombre_caja) || 'Figura ' + (i + 1)
      : clean(line.name) || clean(line.productName) || 'Artículo ' + (i + 1);
    const detail = version
      ? ['MINIYO ' + version.name, style, version.cm + ' cm'].filter(Boolean).join(' · ')
      : 'Cantidad · ' + (line.quantity || 1);
    const label =
      stopped ||
      (phase === 4
        ? 'Entregado'
        : phase === 3
          ? 'Enviado'
          : !paid
            ? 'Pendiente de pago'
            : missingFile(line)
              ? 'Falta la foto o el diseño'
              : steps[stage]);
    return {
      title,
      detail,
      label,
      ready: !stopped && (phase >= 3 || stage === 'ready'),
      approval: !stopped && paid && phase < 3 && stage === 'waiting' && !missingFile(line),
    };
  });
  const awaiting = items.some((i) => i.approval);
  const heading =
    stopped ||
    (phase === 0 && !paid
      ? bizum
        ? 'Pendiente de Bizum'
        : order.source === 'whatsapp'
          ? 'Pendiente de pago'
          : 'Pago en comprobación'
      : flow.missing && phase < 3
        ? 'Falta tu foto o diseño'
        : awaiting
          ? 'Esperamos tu aprobación'
          : flow.label);
  const help = stopped
    ? 'Escríbenos si tienes dudas sobre este pedido.'
    : phase === 4
      ? 'Gracias por confiar en nuestro taller.'
      : phase === 3
        ? 'Tu paquete ya ha salido del taller.'
        : !paid
          ? order.source === 'whatsapp'
            ? 'Consulta el pago con el taller por WhatsApp. Si ya pagaste, espera a que lo comprobemos.'
            : bizum
              ? 'Consulta las instrucciones de pago en tu correo. Si ya lo enviaste, espera a que lo comprobemos.'
              : 'Estamos comprobando el pago. No vuelvas a pagar.'
          : flow.missing
            ? 'Envíanos el archivo por WhatsApp para poder empezar.'
            : awaiting
              ? 'Revisa el diseño que te enviamos por WhatsApp y confirma allí si te gusta.'
              : phase === 2
                ? flow.pickup
                  ? 'Escríbenos para acordar la recogida.'
                  : 'Te avisaremos cuando salga del taller.'
                : 'Aquí puedes consultar cómo avanza cada pieza en el taller.';
  return {
    reference: id.slice(0, 8),
    phase,
    paid,
    heading,
    help,
    pickup: flow.pickup,
    items,
    carrier: phase >= 3 && !flow.pickup ? clean(order.carrier) : '',
    tracking: phase >= 3 && !flow.pickup ? clean(order.trackingNumber) : '',
  };
}
export type Progress = ReturnType<typeof publicProgress>;
