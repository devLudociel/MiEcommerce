import { sendMetaPurchaseEvent } from '../../lib/analytics/metaConversions';
import type { OrderData } from '../../types/firebase';
// src/pages/api/finalize-order.ts
import type { APIRoute } from 'astro';
import Stripe from 'stripe';
import { getAdminDb } from '../../lib/firebase-admin';
import { finalizeOrder } from '../../lib/orders/finalizeOrder';
import { validateCSRF, createCSRFErrorResponse } from '../../lib/csrf';
import { verifyAuthToken } from '../../lib/auth/authHelpers';
import { createScopedLogger } from '../../lib/utils/apiLogger';
import { z } from 'zod';

const logger = createScopedLogger('finalize-order');

const stripe = new Stripe(import.meta.env.STRIPE_SECRET_KEY, {
  apiVersion: '2024-12-18.acacia',
});

const finalizeOrderSchema = z.object({
  orderId: z.string().min(1).max(255),
  paymentIntentId: z.string().min(1).max(255),
});

/**
 * Execute post-payment actions for an order after successful payment
 *
 * This endpoint is called from the client after payment confirmation.
 * It's idempotent - if webhook already executed finalizeOrder, it will skip.
 *
 * Actions include:
 * - Wallet debit (if used)
 * - Coupon usage tracking
 * - Cashback credit
 * - Confirmation email
 *
 * SECURITY:
 * - CSRF protection
 * - User authentication required
 * - Validates order ownership (user must own the order OR be admin)
 * - Validates payment was actually successful with Stripe
 * - Validates order exists and belongs to the payment
 */
export const POST: APIRoute = async ({ request }) => {
  // SECURITY: CSRF protection
  const csrfCheck = validateCSRF(request);
  if (!csrfCheck.valid) {
    logger.warn('[finalize-order] CSRF validation failed', { reason: csrfCheck.reason });
    return createCSRFErrorResponse();
  }

  // SECURITY: User authentication required
  const authResult = await verifyAuthToken(request);
  if (!authResult.success) {
    logger.warn('[finalize-order] Unauthenticated access attempt');
    return authResult.error!;
  }

  try {
    const rawData = await request.json();

    // SECURITY: Validate input
    const validationResult = finalizeOrderSchema.safeParse(rawData);
    if (!validationResult.success) {
      logger.error('[finalize-order] Validation failed', validationResult.error.format());
      return new Response(
        JSON.stringify({
          error: 'Datos inválidos',
          details: import.meta.env.PROD ? undefined : validationResult.error.format(),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { orderId, paymentIntentId } = validationResult.data;

    logger.info('[finalize-order] Processing finalization', { orderId, paymentIntentId });

    // Verify payment intent status with Stripe
    let paymentIntent: Stripe.PaymentIntent;
    try {
      paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);
    } catch (stripeError: unknown) {
      logger.error('[finalize-order] Error retrieving payment intent', stripeError);
      return new Response(JSON.stringify({ error: 'Error verificando el pago' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // SECURITY: Verify payment was successful
    if (paymentIntent.status !== 'succeeded') {
      logger.warn('[finalize-order] Payment not succeeded', {
        orderId,
        paymentIntentId,
        status: paymentIntent.status,
      });
      return new Response(JSON.stringify({ error: 'El pago no se completó exitosamente' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // SECURITY: Verify payment is for this order
    const paymentOrderId = paymentIntent.metadata?.orderId || paymentIntent.metadata?.order_id;
    if (paymentOrderId !== orderId) {
      logger.error('[finalize-order] Order ID mismatch', {
        requestedOrderId: orderId,
        paymentOrderId,
      });
      return new Response(JSON.stringify({ error: 'El pago no corresponde a este pedido' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Get order data from Firestore
    const db = getAdminDb();
    const orderRef = db.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();

    if (!orderSnap.exists) {
      logger.error('[finalize-order] Order not found', { orderId });
      return new Response(JSON.stringify({ error: 'Pedido no encontrado' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const orderData = orderSnap.data() || {};

    // SECURITY: Verify order ownership (user must own the order OR be admin)
    const orderUserId = orderData.userId;
    const requestingUserId = authResult.uid;

    if (orderUserId !== requestingUserId && !authResult.isAdmin) {
      logger.warn('[finalize-order] Unauthorized order access attempt', {
        orderId,
        orderUserId,
        requestingUserId,
      });
      return new Response(
        JSON.stringify({ error: 'No tienes permiso para finalizar este pedido' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }

    logger.info('[finalize-order] Order ownership verified', {
      orderId,
      userId: requestingUserId,
      isAdmin: authResult.isAdmin,
    });

    if (['paid', 'completed'].includes(orderData.paymentStatus)) {
      return Response.json({ success: true });
    }
    if (orderData.paymentMethod === 'bizum' || orderData.paymentIntentId !== paymentIntentId ||
        Number(orderData.totalCents) !== paymentIntent.amount ||
        String(orderData.paymentCurrency || orderData.currency || 'eur').toLowerCase() !== paymentIntent.currency ||
        !['pending', 'reserved'].includes(orderData.status) || orderData.stockReservationStatus === 'expired' ||
        (orderData.stockReservationStatus === 'reserved' && orderData.stockReservationExpiresAt?.toMillis?.() < Date.now())) {
      return Response.json({ error: 'El cobro requiere revisión.' }, { status: 409 });
    }

    // Execute post-payment actions (idempotent)
    try {
      await finalizeOrder({
        db,
        orderId,
        orderData,
        requestUrl: request.url,
      });

      logger.info('[finalize-order] Post-payment actions completed', { orderId });
    } catch (finalizeError: unknown) {
      logger.error('[finalize-order] Error executing finalizeOrder', finalizeError);
      return new Response(
        JSON.stringify({
          error: 'Error ejecutando acciones post-pago',
          message: finalizeError instanceof Error ? finalizeError.message : 'Error desconocido',
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Update order status
    await orderRef.set(
      {
        paymentStatus: 'paid',
        ...(orderData.stockReservationStatus === 'reserved'
          ? { stockReservationStatus: 'captured', stockCapturedAt: new Date() } : {}),
        status: orderData?.status === 'pending' ? 'processing' : orderData?.status || 'processing',
        updatedAt: new Date(),
      },
      { merge: true }
    );

    // El navegador puede confirmar antes que el webhook. Ambos comparten el ID.
    await sendMetaPurchaseEvent({ order: { ...orderData, paymentStatus: 'paid' } as OrderData, orderId, eventId: orderId })
      .catch(() => logger.warn('[finalize-order] Meta no disponible', { orderId }));

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Pedido finalizado correctamente',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error: unknown) {
    logger.error('[finalize-order] Unexpected error', error);
    // SECURITY FIX: Don't expose error details in production
    return new Response(
      JSON.stringify({
        error: 'Error procesando solicitud',
        details: import.meta.env.DEV ? (error instanceof Error ? error.message : undefined) : undefined,
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
