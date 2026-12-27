import {productionEvent} from '../../../lib/production/history';
import {notifyReady} from '../../../lib/orders/readyNotice';
import {workshopCollection} from '../../../lib/production/trial';
import { stageUpdate, currentStage } from '../../../lib/production/stages';
import type { APIRoute } from 'astro';
import { verifyAdminAuth, getSecurityHeaders } from '../../../lib/auth-helpers';
import { getAdminDb } from '../../../lib/firebase-admin';
import { z } from 'zod';

/**
 * API endpoint to update production status for a specific order item
 * POST /api/admin/update-item-status
 *
 * Body: { orderId: string, itemIndex: number, status: string }
 * Headers: Authorization: Bearer <firebase-token>
 *
 * Only accessible by authenticated admin users
 */

const updateItemStatusSchema = z.object({
  orderId: z.string().min(1).max(255),
  itemIndex: z.coerce.number().int().min(0),
  stage: z.string(),
  previous: z.string(),
});

export const POST: APIRoute = async ({ request }) => {
  const headers = getSecurityHeaders();

  try {
    // Verify admin authentication
    const authResult = await verifyAdminAuth(request);

    if (!authResult.isAuthenticated || !authResult.isAdmin) {
      return new Response(
        JSON.stringify({ error: authResult.error || 'Forbidden: Admin access required' }),
        {
          status: authResult.isAuthenticated ? 403 : 401,
          headers,
        }
      );
    }

    // Parse request body
    const rawData = await request.json();
    const validationResult = updateItemStatusSchema.safeParse(rawData);
    if (!validationResult.success) {
      return new Response(
        JSON.stringify({
          error: 'Datos inválidos',
          details: import.meta.env.DEV ? validationResult.error.format() : undefined,
        }),
        { status: 400, headers }
      );
    }

    const { orderId, itemIndex, stage, previous } = validationResult.data;

    // Get the order from Firestore
    const adminDb = getAdminDb();
    const orderRef = adminDb.collection(workshopCollection(orderId)).doc(orderId);
    const orderDoc = await orderRef.get();

    if (!orderDoc.exists) {
      return new Response(JSON.stringify({ error: 'Order not found' }), {
        status: 404,
        headers,
      });
    }

    const orderData = orderDoc.data();
    if (!orderData || !orderData.items || !orderData.items[itemIndex]) {
      return new Response(JSON.stringify({ error: 'Item not found' }), {
        status: 404,
        headers,
      });
    }

    if (
      !['paid', 'processing', 'confirmed', 'pending'].includes(orderData.status) ||
      orderData.items[itemIndex].productionStatus === 'shipped'
    ) {
      return new Response(JSON.stringify({ error: 'Este trabajo ya no está abierto.' }), {
        status: 409,
        headers,
      });
    }
    // Update the specific item's production status
    const item = orderData.items[itemIndex];
    const patch = stageUpdate(item, stage, new Date().toISOString());
    if (!patch || currentStage(item) !== previous)
      return new Response(
        JSON.stringify({ error: 'Comprueba la aprobación o actualiza la ficha.' }),
        { status: 409, headers }
      );
    const updatedItems = [...orderData.items];
    updatedItems[itemIndex] = {
      ...updatedItems[itemIndex],
      ...patch,
    };

    // Save back to Firestore
    const log=productionEvent(orderData,updatedItems,[itemIndex]);
    await orderRef.update(
      {
        ...log,items: updatedItems,
        updatedAt: new Date(),
      },
      { lastUpdateTime: orderDoc.updateTime! }
    );

    if("readyNotice" in log&&log.readyNotice==="pending")await notifyReady(orderRef);
    return new Response(
      JSON.stringify({
        success: true,
        patch,
        message: 'Production status updated successfully',
      }),
      {
        status: 200,
        headers,
      }
    );
  } catch (error) {
    console.error('[update-item-status] Error:', error);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers,
    });
  }
};
