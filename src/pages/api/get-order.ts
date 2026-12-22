import type { APIRoute } from 'astro';
import { FieldPath } from 'firebase-admin/firestore';
import { getAdminDb, getAdminAuth } from '../../lib/firebase-admin';

// Simple console logger for API routes (avoids import issues)
const logger = {
  info: (msg: string, data?: any) => console.log(`[INFO] ${msg}`, data || ''),
  warn: (msg: string, data?: any) => console.warn(`[WARN] ${msg}`, data || ''),
  error: (msg: string, error?: any) => console.error(`[ERROR] ${msg}`, error || ''),
  debug: (msg: string, data?: any) => console.log(`[DEBUG] ${msg}`, data || ''),
};

export const GET: APIRoute = async ({ url, request }) => {
  try {
    // SECURITY: Verify user authentication
    const authHeader = request.headers.get('authorization') || request.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Unauthorized - Authentication required' }), {
        status: 401,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          Pragma: 'no-cache',
          Expires: '0',
        },
      });
    }

    const idToken = authHeader.replace('Bearer ', '').trim();
    let decodedToken;

    try {
      decodedToken = await getAdminAuth().verifyIdToken(idToken);
    } catch (verificationError) {
      logger.error('[get-order] Invalid token:', verificationError);
      return new Response(JSON.stringify({ error: 'Unauthorized - Invalid token' }), {
        status: 401,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          Pragma: 'no-cache',
          Expires: '0',
        },
      });
    }

    const orderId = url.searchParams.get('orderId');

    if (!orderId) {
      return new Response(JSON.stringify({ error: 'Order ID is required' }), {
        status: 400,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          Pragma: 'no-cache',
          Expires: '0',
        },
      });
    }

    // Obtener la orden desde Firestore con Admin SDK (ignora reglas)
    const db = getAdminDb();
    let orderSnap;

    if (decodedToken.admin) {
      orderSnap = await db.collection('orders').doc(orderId).get();
    } else {
      const orderQuery = db
        .collection('orders')
        .where('userId', '==', decodedToken.uid)
        .where(FieldPath.documentId(), '==', orderId)
        .limit(1);
      const querySnap = await orderQuery.get();
      orderSnap = querySnap.docs[0];
    }

    if (!orderSnap || !orderSnap.exists) {
      return new Response(JSON.stringify({ error: 'Order not found' }), {
        status: 404,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          Pragma: 'no-cache',
          Expires: '0',
        },
      });
    }

    const orderData = orderSnap.data() as any;

    // Formatear la orden para que coincida con la interfaz esperada
    const iso = (value: unknown) => {
      if (!value) return undefined;
      const date =
        typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function'
          ? value.toDate()
          : new Date(String(value));
      return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
    };
    const createdAtIso = iso(orderData.createdAt);

    const order = {
      id: orderSnap.id,
      date: createdAtIso,
      createdAt: createdAtIso,
      items: orderData.items || [],
      trackingNumber: orderData.trackingNumber,
      carrier: orderData.carrier,
      deliveryMode:
        orderData.deliveryMode ??
        (/recogida/i.test(orderData.shippingInfo?.shippingMethodName ?? '') ? 'pickup' : undefined),
      estimatedDelivery: iso(orderData.estimatedDelivery),
      trackingHistory: Array.isArray(orderData.trackingHistory)
        ? orderData.trackingHistory.map((event: Record<string, unknown>) => ({
            status: event.status,
            description: event.description,
            location: event.location,
            timestamp: iso(event.timestamp),
          }))
        : [],
      couponDiscount: Number(orderData.couponDiscount || 0),
      walletDiscount: Number(orderData.walletDiscount || 0),
      bundleDiscount: Number(orderData.bundleDiscount || 0),
      tax: Number(orderData.tax ?? orderData.iva ?? 0),
      shippingInfo: orderData.shippingInfo || {},
      paymentInfo: { method: orderData.paymentMethod || orderData.paymentInfo?.method },
      paymentMethod: orderData.paymentMethod || orderData.paymentInfo?.method,
      subtotal: Number(orderData.subtotal || 0),
      shipping: Number(orderData.shipping ?? orderData.shippingCost ?? 0),
      total: Number(orderData.total || 0),
      status: orderData.status || 'pending',
      paymentStatus: orderData.paymentStatus || 'pending',
    };

    return new Response(JSON.stringify(order), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        Pragma: 'no-cache',
        Expires: '0',
      },
    });
  } catch (error: unknown) {
    logger.error('Error fetching order:', error);
    // SECURITY FIX: Don't expose error details in production
    return new Response(
      JSON.stringify({
        error: 'Error al obtener pedido',
        details: import.meta.env.DEV
          ? error instanceof Error
            ? error.message
            : undefined
          : undefined,
      }),
      {
        status: 500,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-store',
          Pragma: 'no-cache',
          Expires: '0',
        },
      }
    );
  }
};
