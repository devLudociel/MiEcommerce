import type { DocumentReference } from 'firebase-admin/firestore';
import { Resend } from 'resend';
import { acceptedEmailId } from '../email/acceptedEmailId';
import { workflow } from '../production/flow';
import { record } from '../production/history';
import { guestLink, addGuestButton } from './guestTracking';

// Only the transaction that first marks every piece ready requests this notice.
export async function notifyReady(ref: DocumentReference) {
  try {
    const snap = await ref.get();
    const order = snap.data();
    if (!order || order.readyNotice !== 'pending' || workflow(order).stage !== 2) return;
    const pickup = workflow(order).pickup;
    const title = pickup
      ? 'Tu pedido está listo para recoger'
      : 'Tu pedido está preparado para el envío';
    let state = 'manual',
      description = 'Correo automático desactivado · avisar por WhatsApp';
    if (ref.parent?.id === 'workshopTrials') {
      state = 'simulated';
      description = 'Simulación · ' + title;
    } else if (
      import.meta.env.WORKSHOP_READY_EMAIL === 'true' &&
      order.shippingInfo?.email &&
      order.source !== 'whatsapp'
    ) {
      state = 'failed';
      description = 'No se confirmó el correo · revisar antes de reenviar';
      try {
        const html =
          '<html><body><h2>' +
          title +
          '</h2><p>' +
          (pickup
            ? 'Contacta con el taller para acordar la recogida.'
            : 'Te avisaremos cuando salga del taller.') +
          '</p></body></html>';
        const url =
          (!order.userId || order.userId === 'guest') &&
          guestLink(ref.id, import.meta.env.INTERNAL_API_SECRET, 'https://imprimearte.es');
        const result = await new Resend(import.meta.env.RESEND_API_KEY).emails.send(
          {
            from:
              import.meta.env.RESEND_FROM_EMAIL ||
              import.meta.env.EMAIL_FROM ||
              'noreply@imprimearte.es',
            to: [order.shippingInfo.email],
            subject: 'ImprimeArte · ' + title,
            html: url ? addGuestButton(html, url) : html,
          },
          { idempotencyKey: 'workshop-ready/' + ref.id }
        );
        if (acceptedEmailId(result)) {
          state = 'accepted';
          description = 'Correo aceptado por el proveedor · ' + title;
        }
      } catch {
        /* Keep the warning visible in the order. */
      }
    }
    await ref.update(
      { ...record(order, 'Aviso de pedido listo', description), readyNotice: state },
      { lastUpdateTime: snap.updateTime! }
    );
  } catch {
    console.warn('Revisar el aviso pendiente en el taller.');
  }
}
