import type { APIRoute } from 'astro';
import Stripe from 'stripe';
import { getAdminDb } from '../../lib/firebase-admin';
import { finalizeOrder } from '../../lib/orders/finalizeOrder';
import { FieldValue } from 'firebase-admin/firestore';
import { createScopedLogger } from '../../lib/utils/apiLogger';
import { releaseWalletReservation } from '../../lib/orders/walletReservations';
import { expireReservedOrder, releaseReservedStock } from '../../lib/orders/stock';
import type { OrderData } from '../../types/firebase';
import { sendMetaPurchaseEvent } from '../../lib/analytics/metaConversions';
import { triggerN8nWebhook } from '../../lib/n8n';

const logger = createScopedLogger('stripe-webhook');

// Importante: configurar STRIPE_WEBHOOK_SECRET en el entorno de producción
const stripe = new Stripe(import.meta.env.STRIPE_SECRET_KEY);

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const sig = request.headers.get('stripe-signature') || request.headers.get('Stripe-Signature');
  const webhookSecret = import.meta.env.STRIPE_WEBHOOK_SECRET as string | undefined;

  if (!webhookSecret) {
    return new Response(JSON.stringify({ error: 'Webhook secret not configured' }), {
      status: 500,
    });
  }

  let event: Stripe.Event;
  const body = await request.text();

  try {
    event = stripe.webhooks.constructEvent(body, sig as string, webhookSecret);
  } catch (err: unknown) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    logger.error('[Stripe Webhook] Signature verification failed:', errorMessage);
    return new Response(JSON.stringify({ error: 'Invalid signature' }), { status: 400 });
  }

  try {
    const db = getAdminDb();

    // Idempotencia: evita reprocesar eventos
    const evtRef = db.collection('stripe_events').doc(event.id);
    const evtSnap = await evtRef.get();
    if (evtSnap.exists) {
      return new Response(JSON.stringify({ received: true, duplicate: true }), { status: 200 });
    }

    const type = event.type;
    const data = event.data.object as any;
    const orderId: string | undefined = data?.metadata?.orderId || data?.metadata?.order_id;

    if (!orderId) {
      logger.warn('[Stripe Webhook] Missing orderId in metadata for event', {
        eventId: event.id,
        type,
      });
      await evtRef.set({ processedAt: new Date(), type, note: 'No orderId metadata' });
      return new Response(JSON.stringify({ received: true }), { status: 200 });
    }

    const orderRef = db.collection('orders').doc(orderId);
    const orderSnap = await orderRef.get();

    if (!orderSnap.exists) {
      logger.warn('[Stripe Webhook] Order not found for event', { orderId, type });
      await evtRef.set({
        processedAt: new Date(),
        type,
        orderId,
        note: 'order_not_found',
      });
      return new Response(JSON.stringify({ received: true }), { status: 200 });
    }

    const orderData = orderSnap.data() || {};

    if (type === 'payment_intent.succeeded') {
      const paymentIntent = data as Stripe.PaymentIntent;
      const paymentIntentId = String(paymentIntent?.id || '');
      const paymentIntentAmount = Number(paymentIntent?.amount ?? 0);
      const paymentIntentCurrency = String(paymentIntent?.currency || '').toLowerCase();

      // Keep each retry independent. Only the last transaction result is authoritative.
      const { shouldFinalize, mismatchReason, mismatchDetails, freshOrderData } =
        await db.runTransaction(async (tx) => {
          const freshSnap = await tx.get(orderRef);
          const data = freshSnap.data() || {};
          const reject = (
            mismatchReason: string | null,
            mismatchDetails: Record<string, unknown> = {}
          ) => ({
            shouldFinalize: false,
            mismatchReason,
            mismatchDetails,
            freshOrderData: data,
          });
          if (!freshSnap.exists) return reject('order_not_found');

          const paymentStatus = String(data.paymentStatus || '').toLowerCase();
          if (paymentStatus === 'paid' || paymentStatus === 'completed') {
            return reject(null);
          }

          const reservationStatus = String(data.stockReservationStatus || '');
          const rawExpiresAt = data.stockReservationExpiresAt as
            | { toDate?: () => Date }
            | Date
            | undefined;
          const expiresAt =
            rawExpiresAt instanceof Date ? rawExpiresAt : (rawExpiresAt?.toDate?.() ?? null);

          if (reservationStatus === 'expired') {
            return reject('stock_reservation_expired', { reservationStatus });
          }

          if (reservationStatus === 'reserved' && expiresAt && expiresAt.getTime() < Date.now()) {
            return reject('stock_reservation_expired', {
              reservationStatus,
              expiresAt: expiresAt.toISOString(),
            });
          }

          const orderStatus = String(data.status || '').toLowerCase();
          const allowedStatuses = new Set(['pending', 'reserved']);
          if (!allowedStatuses.has(orderStatus)) {
            return reject(`invalid_order_status:${orderStatus || 'unknown'}`, { orderStatus });
          }

          const expectedAmount = Number(data.totalCents);
          if (!Number.isInteger(expectedAmount) || expectedAmount <= 0) {
            return reject('invalid_order_total_cents', { expectedAmount: data.totalCents });
          }

          const expectedCurrency = String(
            data.paymentCurrency || data.currency || 'eur'
          ).toLowerCase();
          if (!paymentIntentCurrency || paymentIntentCurrency !== expectedCurrency) {
            return reject('currency_mismatch', { expectedCurrency, paymentIntentCurrency });
          }

          const expectedPaymentIntentId = String(data.paymentIntentId || '');
          if (!expectedPaymentIntentId) {
            return reject('missing_payment_intent_id', { expectedPaymentIntentId });
          }
          if (expectedPaymentIntentId !== paymentIntentId) {
            return reject('payment_intent_id_mismatch', {
              expectedPaymentIntentId,
              paymentIntentId,
            });
          }

          if (paymentIntentAmount !== expectedAmount) {
            return reject('amount_mismatch', { expectedAmount, paymentIntentAmount });
          }

          return {
            shouldFinalize: true,
            mismatchReason: null,
            mismatchDetails: {},
            freshOrderData: data,
          };
        });

      if (!shouldFinalize) {
        if (mismatchReason === 'stock_reservation_expired') {
          logger.warn('[webhook_payment_received_for_expired_order]', {
            orderId,
            paymentIntentId,
          });
          await expireReservedOrder({ db, orderId, reason: 'reservation_expired_webhook' });
        }
        if (mismatchReason && mismatchReason !== 'order_not_found') {
          logger.warn('[Stripe Webhook] Payment validation mismatch', {
            orderId,
            reason: mismatchReason,
            paymentIntentId,
            paymentIntentAmount,
            paymentIntentCurrency,
            details: mismatchDetails || {},
          });

          await orderRef.set(
            {
              paymentMismatch: true,
              paymentMismatchReason: mismatchReason,
              paymentMismatchAt: new Date(),
              mismatchPaymentIntentId: paymentIntentId || null,
              paymentIntentAmount,
              paymentIntentCurrency,
              expectedAmount:
                freshOrderData && Number.isInteger(Number(freshOrderData.totalCents))
                  ? Number(freshOrderData.totalCents)
                  : null,
              expectedCurrency: freshOrderData
                ? String(
                    freshOrderData.paymentCurrency || freshOrderData.currency || 'eur'
                  ).toLowerCase()
                : null,
              updatedAt: new Date(),
            },
            { merge: true }
          );
        }

        await evtRef.set({ processedAt: new Date(), type, orderId });
        return new Response(JSON.stringify({ received: true, ignored: true }), { status: 200 });
      }

      try {
        await finalizeOrder({
          db,
          orderId,
          orderData: freshOrderData || orderData,
          requestUrl: request.url,
        });
      } catch (finalizeError) {
        logger.error('[Stripe Webhook] Error applying post-payment actions:', finalizeError);
        return new Response(JSON.stringify({ error: 'Post-payment actions failed' }), {
          status: 500,
        });
      }

      const nextStatus =
        freshOrderData?.status === 'pending'
          ? 'processing'
          : freshOrderData?.status || 'processing';

      await orderRef.set(
        {
          paymentStatus: 'paid',
          paymentMismatch: false,
          status: nextStatus,
          ...(freshOrderData.stockReservationStatus === 'reserved'
            ? { stockReservationStatus: 'captured', stockCapturedAt: new Date() }
            : {}),
          updatedAt: new Date(),
        },
        { merge: true }
      );

      try {
        const orderForCapi = (freshOrderData || orderData) as OrderData;
        await sendMetaPurchaseEvent({
          order: { ...orderForCapi, paymentStatus: 'paid' },
          orderId,
          eventId: orderId,
          testEventCode: import.meta.env.META_CONVERSIONS_API_TEST_EVENT_CODE,
        });
      } catch (capiError) {
        logger.warn('[Stripe Webhook] Meta CAPI failed', { orderId, error: capiError });
      }

      // Trigger n8n: WhatsApp order confirmation
      const n8nWebhookUrl = import.meta.env.N8N_ORDER_NOTIFICATION_WEBHOOK_URL as
        | string
        | undefined;
      if (n8nWebhookUrl) {
        const orderForN8n = (freshOrderData || orderData) as Record<string, unknown>;
        await triggerN8nWebhook(n8nWebhookUrl, {
          event: 'order.paid',
          orderId,
          customerPhone: orderForN8n.customerPhone as string | undefined,
          customerName: orderForN8n.customerName as string | undefined,
          customerEmail: orderForN8n.customerEmail as string | undefined,
          total: orderForN8n.total,
          currency: orderForN8n.paymentCurrency || orderForN8n.currency || 'eur',
          items: orderForN8n.items,
        });
      }
    } else if (type === 'payment_intent.canceled' && data.id === orderData.paymentIntentId) {
      // Un intento rechazado admite reintentos. Solo liberar aquí si Stripe cancela el intento completo.
      if (orderData?.paymentStatus === 'paid') {
        logger.warn(
          '[Stripe Webhook] Received payment failure for already paid order. Skipping deletion.',
          { orderId }
        );
      } else {
        const reservationStatus = String(orderData.walletReservationStatus || '');
        const reservedAmount = Number(orderData.walletReservedAmount || 0);
        const orderUserId = typeof orderData.userId === 'string' ? orderData.userId : null;

        if (
          reservationStatus === 'reserved' &&
          reservedAmount > 0 &&
          orderUserId &&
          orderUserId !== 'guest'
        ) {
          try {
            await releaseWalletReservation({
              db,
              orderId,
              userId: orderUserId,
              amount: reservedAmount,
            });
          } catch (walletError) {
            logger.error('[Stripe Webhook] Failed to release wallet reservation', walletError);
          }
        }

        if (
          orderData?.stockReservationStatus === 'reserved' &&
          Array.isArray(orderData.stockReservedItems)
        ) {
          try {
            await releaseReservedStock({
              db,
              items: orderData.stockReservedItems,
            });
          } catch (stockError) {
            logger.error('[Stripe Webhook] Failed to release stock reservation', stockError);
          }
        }

        await orderRef.delete();
        await db.collection('order_cancellations').add({
          orderId,
          reason: 'payment_failed_webhook',
          createdAt: FieldValue.serverTimestamp(),
        });
      }
    }

    await evtRef.set({ processedAt: new Date(), type, orderId });
    return new Response(JSON.stringify({ received: true }), { status: 200 });
  } catch (error) {
    logger.error('[Stripe Webhook] Error handling event:', error);
    return new Response(JSON.stringify({ error: 'Webhook handler error' }), { status: 500 });
  }
};
