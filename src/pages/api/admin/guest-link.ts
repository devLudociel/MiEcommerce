import { layout } from '../../../lib/email/layout';
import type { APIRoute } from 'astro';
import { Resend } from 'resend';
import { getAdminDb } from '../../../lib/firebase-admin';
import { verifyAdminAuth } from '../../../lib/auth-helpers';
import { checkRateLimit, RATE_LIMIT_CONFIGS } from '../../../lib/rate-limiter';
import { acceptedEmailId } from '../../../lib/email/acceptedEmailId';
import { guestLink, addGuestButton } from '../../../lib/orders/guestTracking';
import { isTrial } from '../../../lib/production/trial';
import { z } from 'zod';
const reply = (status: number, body: object = {}) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
const schema = z
  .object({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
    action: z.enum(['view', 'copy', 'send']),
  })
  .strict();
export const POST: APIRoute = async ({ request }) => {
  const auth = await verifyAdminAuth(request);
  if (!auth.success || !auth.isAdmin) return reply(403);
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply(415);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply(400);
  const { id, action } = parsed.data;
  if (isTrial(id)) return reply(403);
  if (
    action === 'send' &&
    !(await checkRateLimit(request, RATE_LIMIT_CONFIGS.STRICT, 'guest-link-mail')).allowed
  )
    return reply(429);
  try {
    const order = (await getAdminDb().collection('orders').doc(id).get()).data();
    if (!order || (order.userId && order.userId !== 'guest')) return reply(404);
    const url = guestLink(id, import.meta.env.INTERNAL_API_SECRET, new URL(request.url).origin);
    if (!url) return reply(503);
    if (action !== 'send') return reply(200, { url });
    const email = z.string().email().safeParse(order.shippingInfo?.email);
    if (!email.success) return reply(422);
    const mail = await new Resend(import.meta.env.RESEND_API_KEY).emails.send({
      from:
        import.meta.env.RESEND_FROM_EMAIL || import.meta.env.EMAIL_FROM || 'noreply@imprimearte.es',
      to: [email.data],
      subject: 'Seguimiento de tu pedido #' + id.slice(0, 8) + ' · ImprimeArte',
      html: addGuestButton(
        layout('Sigue tu pedido', 'Consulta el estado de cada pieza sin iniciar sesión.', id),
        url
      ),
    });
    return reply(acceptedEmailId(mail) ? 200 : 502);
  } catch {
    return reply(503);
  }
};
