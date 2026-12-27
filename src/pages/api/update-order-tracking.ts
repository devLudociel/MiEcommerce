import {record} from '../../lib/production/history';
import { workshopCollection, isTrial } from '../../lib/production/trial';
import { workflow } from '../../lib/production/flow';
// src/pages/api/update-order-tracking.ts
import type { APIRoute } from 'astro';
import { getAdminDb } from '../../lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { validateCSRF, createCSRFErrorResponse } from '../../lib/csrf';
import { verifyAdminAuth } from '../../lib/auth-helpers';
import { z } from 'zod';
import { triggerN8nWebhook } from '../../lib/n8n';

// Simple console logger for API routes (avoids import issues)
const logger = {
  info: (msg: string, data?: unknown) => console.log(`[INFO] ${msg}`, data ?? ''),
  warn: (msg: string, data?: unknown) => console.warn(`[WARN] ${msg}`, data ?? ''),
  error: (msg: string, error?: unknown) => console.error(`[ERROR] ${msg}`, error ?? ''),
  debug: (msg: string, data?: unknown) => console.log(`[DEBUG] ${msg}`, data ?? ''),
};

const updateOrderTrackingSchema = z.object({
  orderId: z.string().min(1).max(255),
  dispatch: z.boolean().optional(),
  trackingNumber: z.string().min(1).max(100).optional(),
  carrier: z.string().min(1).max(100).optional(),
  trackingUrl: z
    .string()
    .url()
    .max(500)
    .regex(/^https?:\/\//i)
    .optional(),
  estimatedDelivery: z.string().datetime().optional(), // ISO date string
  notes: z.string().max(1000).optional(),
});

/**
 * Update order tracking information (Admin only)
 *
 * SECURITY:
 * - CSRF protection
 * - Requires admin authentication
 * - Validates order exists
 * - Uses Admin SDK to bypass security rules
 */
export const POST: APIRoute = async ({ request }) => {
  // SECURITY: CSRF protection
  const csrfCheck = validateCSRF(request);
  if (!csrfCheck.valid) {
    logger.warn('[update-order-tracking] CSRF validation failed:', csrfCheck.reason);
    return createCSRFErrorResponse();
  }

  // SECURITY: Admin authentication check
  const authResult = await verifyAdminAuth(request);
  if (!authResult.success || !authResult.isAdmin) {
    logger.warn('[update-order-tracking] Admin auth failed:', authResult.error);
    return new Response(JSON.stringify({ error: authResult.error }), {
      status: authResult.isAuthenticated ? 403 : 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const rawData = await request.json();

    // SECURITY: Validate input
    const validationResult = updateOrderTrackingSchema.safeParse(rawData);
    if (!validationResult.success) {
      logger.error('[update-order-tracking] Validation failed:', validationResult.error.format());
      return new Response(
        JSON.stringify({
          error: 'Datos inválidos',
          details: import.meta.env.PROD ? undefined : validationResult.error.format(),
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { orderId, trackingNumber, carrier, trackingUrl, estimatedDelivery, notes } =
      validationResult.data;

    logger.info('[update-order-tracking] Updating order tracking', { orderId });

    // Get order from Firestore
    const db = getAdminDb();
    const orderRef = db.collection(workshopCollection(orderId)).doc(orderId);
    const orderSnap = await orderRef.get();

    if (!orderSnap.exists) {
      logger.error('[update-order-tracking] Order not found', { orderId });
      return new Response(JSON.stringify({ error: 'Pedido no encontrado' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Build update data
    const updateData: Record<string, unknown> = {
      updatedAt: FieldValue.serverTimestamp(),
    };

    if (trackingNumber !== undefined) updateData.trackingNumber = trackingNumber;
    if (carrier !== undefined) updateData.carrier = carrier;
    if (trackingUrl !== undefined) updateData.trackingUrl = trackingUrl;
    if (estimatedDelivery !== undefined) {
      updateData.estimatedDelivery = new Date(estimatedDelivery);
    }
    if (notes !== undefined) updateData.trackingNotes = notes;

    // Update order tracking
    if (validationResult.data.dispatch) {
      const current = orderSnap.data()!;
      if (!workflow(current).canShip || !carrier || (!trackingNumber && trackingUrl)) {
        return new Response(
          JSON.stringify({
            error: 'Revisa el pago, los artículos y el seguimiento antes de enviar.',
          }),
          { status: 409 }
        );
      }
      updateData.status = 'shipped';
      updateData.shippedAt = FieldValue.serverTimestamp();
      updateData.items = current.items.map((item: Record<string, unknown>) => ({
        ...item,
        productionStatus: 'shipped',
      }));
      updateData.trackingNumber = trackingNumber || '';
      updateData.trackingUrl = trackingUrl || '';
    }
    Object.assign(updateData,record(orderSnap.data()||{},validationResult.data.dispatch?"Enviado":"Seguimiento actualizado",[carrier,trackingNumber].filter(Boolean).join(" · ")));
    await orderRef.update(updateData, { lastUpdateTime: orderSnap.updateTime! });
    let notified = false;

    logger.info('[update-order-tracking] Order tracking updated successfully', { orderId });

    // Trigger n8n: WhatsApp shipping notification
    const n8nWebhookUrl = import.meta.env.N8N_ORDER_NOTIFICATION_WEBHOOK_URL as string | undefined;
    if (!isTrial(orderId) && n8nWebhookUrl && trackingNumber && carrier) {
      const orderData = orderSnap.data() || {};
      const shippingInfo = orderData.shippingInfo as Record<string, string> | undefined;
      // Resolve phone: try top-level customerPhone, then shippingInfo.phone
      const customerPhone =
        (orderData.customerPhone as string | undefined) || shippingInfo?.phone || '';
      const customerName =
        (orderData.customerName as string | undefined) ||
        [shippingInfo?.firstName, shippingInfo?.lastName].filter(Boolean).join(' ') ||
        '';
      try {
        await triggerN8nWebhook(n8nWebhookUrl, {
          event: 'order.status.shipped',
          orderId,
          trackingNumber,
          carrier,
          trackingUrl,
          customerPhone,
          customerName,
          customerEmail:
            (orderData.customerEmail as string | undefined) || shippingInfo?.email || '',
        });
      } catch {
        logger.warn('Aviso de envío pendiente de verificar');
      }
    }

    // Optionally send tracking update email to customer
    if (!isTrial(orderId) && trackingNumber && carrier) {
      try {
        const { handleEmailRequest } = await import('./send-email');
        const headers = new Headers(request.headers);
        headers.delete('content-length');
        headers.delete('x-internal-secret');
        const mail = await handleEmailRequest(
          new Request(new URL('/api/send-email', request.url), {
            method: 'POST',
            headers,
            body: JSON.stringify({
              orderId,
              type: 'tracking-update',
              trackingNumber,
              carrier,
              trackingUrl,
            }),
          })
        );
        const receipt = mail.ok && (await mail.json());
        notified = !!receipt?.emailId;
      } catch (emailError) {
        logger.error(
          '[update-order-tracking] Error sending tracking email (non-critical):',
          emailError
        );
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        notified,
        message: 'Información de tracking actualizada correctamente',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  } catch (error: unknown) {
    logger.error('[update-order-tracking] Error:', error);
    // SECURITY FIX: Don't expose error details in production
    return new Response(
      JSON.stringify({
        error: 'Error actualizando tracking del pedido',
        details: import.meta.env.DEV
          ? error instanceof Error
            ? error.message
            : undefined
          : undefined,
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};
