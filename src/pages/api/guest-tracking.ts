import type { APIRoute } from 'astro';
import { getAdminDb } from '../../lib/firebase-admin';
import { publicProgress, readTicket } from '../../lib/orders/guestTracking';
import { checkRateLimit, RATE_LIMIT_CONFIGS } from '../../lib/rate-limiter';

export const prerender = false;
const reply = (status: number, body: unknown = null) =>
  Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
      'Referrer-Policy': 'no-referrer',
    },
  });
export const POST: APIRoute = async ({ request }) => {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply(415);
  const limit = await checkRateLimit(request, RATE_LIMIT_CONFIGS.STANDARD, 'guest-tracking');
  if (!limit.allowed) return reply(429);
  const body = await request.json().catch(() => null);
  const id = readTicket(body?.ticket, import.meta.env.INTERNAL_API_SECRET);
  if (!id) return reply(404);
  try {
    const order = (await getAdminDb().collection('orders').doc(id).get()).data();
    if (!order || (order.userId && order.userId !== 'guest')) return reply(404);
    return reply(200, publicProgress(id, order));
  } catch {
    return reply(503);
  }
};
