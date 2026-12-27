import { sendMetaPurchaseEvent } from '../../../lib/analytics/metaConversions';
import type { APIRoute } from 'astro';
import { z } from 'zod';
import { verifyAdminAuth, getSecurityHeaders } from '../../../lib/auth-helpers';
import { validateCSRF } from '../../../lib/csrf';
import { getAdminDb } from '../../../lib/firebase-admin';
import { finalizeOrder } from '../../../lib/orders/finalizeOrder';

// Pagos que el taller comprueba en su cuenta. La tarjeta solo la confirma Stripe.
const manual = ['bizum', 'transfer', 'cash'];
const open = ['pending', 'processing', 'confirmed'];
const schema = z.object({
  orderId: z
    .string()
    .min(1)
    .max(255)
    .regex(/^[^/]+$/),
});
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: getSecurityHeaders() });

export const POST: APIRoute = async ({ request }) => {
  if (!validateCSRF(request).valid) return reply({ error: 'Petición no válida.' }, 403);
  const auth = await verifyAdminAuth(request);
  if (!auth.isAuthenticated || !auth.isAdmin)
    return reply(
      { error: 'Se requiere acceso de administrador.' },
      auth.isAuthenticated ? 403 : 401
    );
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({ error: 'Pedido no válido.' }, 400);

  const { orderId } = parsed.data;
  try {
    const db = getAdminDb();
    const ref = db.collection('orders').doc(orderId);
    const snap = await ref.get();
    const order = snap.data();
    if (!snap.exists || !order) return reply({ error: 'Pedido no encontrado.' }, 404);
    const method = order.paymentMethod || order.paymentInfo?.method;
    if (
      !manual.includes(method) ||
      (order.paymentStatus || 'pending') !== 'pending' ||
      !open.includes(order.status)
    )
      return reply({ error: 'Este pedido no admite registrar el pago a mano.' }, 409);

    const paid = {
      paymentStatus: 'paid',
      status: order.status === 'pending' ? 'processing' : order.status,
      paymentConfirmedAt: new Date(),
      paymentConfirmedBy: auth.uid ?? null,
      ...(order.stockReservationStatus === 'reserved'
        ? { stockReservationStatus: 'captured', stockCapturedAt: new Date() }
        : {}),
      updatedAt: new Date(),
    };
    // Falla si otra persona cambió el pedido a la vez: así los avisos salen una sola vez.
    await ref.update(paid, { lastUpdateTime: snap.updateTime! });
    if (order.source === 'whatsapp') return reply({ success: true, completed: true });
    const confirmedOrder = { ...order, ...paid };
    await sendMetaPurchaseEvent({
      order: {
        paymentStatus: paid.paymentStatus,
        analyticsConsent: order.analyticsConsent,
        shippingInfo: order.shippingInfo,
        userId: order.userId,
        items: order.items,
        total: order.total,
      },
      orderId,
      eventId: orderId,
    }).catch(() => console.warn('[confirm-payment] Meta no disponible'));
    try {
      await finalizeOrder({
        db,
        orderId,
        orderData: confirmedOrder,
        requestUrl: request.url,
      });
      return reply({ success: true, completed: true });
    } catch (error) {
      console.error('[confirm-payment] Post-payment actions failed', error);
      return reply({ success: true, completed: false });
    }
  } catch (error) {
    console.error('[confirm-payment] Error', error);
    return reply({ error: 'No se pudo registrar el pago. Recarga el pedido.' }, 500);
  }
};
