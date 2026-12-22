import {workshopCollection} from '../../../lib/production/trial';
import type { APIRoute } from 'astro';
import { verifyAdminAuth } from '../../../lib/auth-helpers';
import { getAdminDb } from '../../../lib/firebase-admin';
import { z } from 'zod';

const updateItemNotesSchema = z.object({
  orderId: z.string().min(1).max(255),
  itemIndex: z.coerce.number().int().min(0),
  notes: z.string().max(5000).optional(),
});

/**
 * API endpoint to update production notes for a specific order item
 * POST /api/admin/update-item-notes
 *
 * Body: { orderId: string, itemIndex: number, notes: string }
 * Headers: Authorization: Bearer <firebase-token>
 *
 * Only accessible by authenticated admin users
 */
export const POST: APIRoute = async ({ request }) => {
  try {
    // Verify admin authentication
    const authResult = await verifyAdminAuth(request);

    if (!authResult.isAuthenticated || !authResult.isAdmin) {
      return new Response(
        JSON.stringify({ error: authResult.error || 'Forbidden: Admin access required' }),
        {
          status: authResult.isAuthenticated ? 403 : 401,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    // Parse request body
    const rawData = await request.json();
    const validationResult = updateItemNotesSchema.safeParse(rawData);
    if (!validationResult.success) {
      return new Response(
        JSON.stringify({
          error: 'Datos inválidos',
          details: import.meta.env.DEV ? validationResult.error.format() : undefined,
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const { orderId, itemIndex, notes } = validationResult.data;

    // Get the order from Firestore
    const adminDb = getAdminDb();
    const orderRef = adminDb.collection(workshopCollection(orderId)).doc(orderId);
    const orderDoc = await orderRef.get();

    if (!orderDoc.exists) {
      return new Response(JSON.stringify({ error: 'Order not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const orderData = orderDoc.data();
    if (!orderData || !orderData.items || !orderData.items[itemIndex]) {
      return new Response(JSON.stringify({ error: 'Item not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Update the specific item's production notes
    const updatedItems = [...orderData.items];
    updatedItems[itemIndex] = {
      ...updatedItems[itemIndex],
      productionNotes: notes || '',
    };

    // Save back to Firestore
    await orderRef.update({
      items: updatedItems,
      updatedAt: new Date(),
    }, {lastUpdateTime:orderDoc.updateTime!});

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Production notes updated successfully',
      }),
      {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  } catch (error) {
    console.error('[update-item-notes] Error:', error);
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
