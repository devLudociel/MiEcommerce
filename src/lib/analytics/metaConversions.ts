// src/lib/analytics/metaConversions.ts
import { createHash } from 'crypto';
import type { OrderData, OrderItem } from '../../types/firebase';
import { createScopedLogger } from '../utils/apiLogger';

const logger = createScopedLogger('meta-capi');

const META_API_VERSION = 'v25.0';
const DEFAULT_CURRENCY = 'EUR';

type StringMap = Record<string, string>;

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function normalize(
  value: string,
  options?: { digitsOnly?: boolean; lower?: boolean }
): string | null {
  if (!value) return null;
  let normalized = value.trim();
  if (!normalized) return null;
  if (options?.digitsOnly) {
    normalized = normalized.replace(/\D+/g, '');
  }
  if (options?.lower !== false) {
    normalized = normalized.toLowerCase();
  }
  return normalized || null;
}

function hashField(value?: string, options?: { digitsOnly?: boolean; lower?: boolean }): string | null {
  if (!value) return null;
  const normalized = normalize(value, options);
  if (!normalized) return null;
  return sha256(normalized);
}

function addHashedField(
  target: StringMap,
  key: string,
  value?: string,
  options?: { digitsOnly?: boolean; lower?: boolean }
) {
  const hashed = hashField(value, options);
  if (hashed) {
    target[key] = hashed;
  }
}

function buildContents(items: OrderItem[]): Array<{ id: string; quantity: number; item_price?: number }> {
  const contents: Array<{ id: string; quantity: number; item_price?: number }> = [];

  for (const item of items) {
    const id = String(item.productSlug || item.productId || '').trim();
    if (!id) continue;
    const quantity = Math.max(1, Number(item.quantity) || 1);
    const unitPrice =
      Number.isFinite(Number(item.unitPrice)) && Number(item.unitPrice) > 0
        ? Number(item.unitPrice)
        : Number.isFinite(Number((item as any).price)) && Number((item as any).price) > 0
          ? Number((item as any).price)
        : Number.isFinite(Number(item.totalPrice)) && Number(item.totalPrice) > 0
          ? Number(item.totalPrice) / quantity
          : undefined;

    const content: { id: string; quantity: number; item_price?: number } = { id, quantity };
    if (Number.isFinite(unitPrice)) {
      content.item_price = Number(unitPrice);
    }
    contents.push(content);
  }

  return contents;
}

type PurchaseOrder = Pick<OrderData, 'analyticsConsent' | 'paymentStatus' | 'shippingInfo' | 'userId' | 'items' | 'total'>;
function buildUserData(order: PurchaseOrder, orderId: string): StringMap | null {
  const shipping = order.shippingInfo;
  if (!shipping) return null;

  const userData: StringMap = {};

  addHashedField(userData, 'em', shipping.email);
  const digits = shipping.phone?.replace(/\D/g, '') || '';
  addHashedField(userData, 'ph', digits.length === 9 ? '34' + digits : digits.replace(/^00/, ''));
  addHashedField(userData, 'fn', shipping.firstName);
  addHashedField(userData, 'ln', shipping.lastName);
  addHashedField(userData, 'ct', shipping.city);
  addHashedField(userData, 'st', shipping.state);
  addHashedField(userData, 'zp', shipping.zipCode, { digitsOnly: true });
  addHashedField(userData, 'country', shipping.country === 'España' ? 'es' : shipping.country);

  const externalIdSource = order.userId || orderId;
  addHashedField(userData, 'external_id', externalIdSource);

  return Object.keys(userData).length ? userData : null;
}

export async function sendMetaPurchaseEvent(params: {
  order: PurchaseOrder;
  orderId: string;
  eventId?: string;
  testEventCode?: string;
}) {
  if (params.order.analyticsConsent !== true || params.order.paymentStatus !== 'paid') return;
  const pixelId = import.meta.env.PUBLIC_FACEBOOK_PIXEL_ID;
  const accessToken = import.meta.env.META_CONVERSIONS_API_TOKEN;

  if (!pixelId || !accessToken) {
    logger.debug('[Meta CAPI] Missing pixel ID or access token. Skipping.');
    return;
  }

  const { order, orderId } = params;
  const userData = buildUserData(order, orderId);

  if (!userData) {
    logger.warn('[Meta CAPI] Missing user data. Skipping event.', { orderId });
    return;
  }

  const items = Array.isArray(order.items) ? order.items : [];
  const contents = buildContents(items);
  if (contents.length === 0) {
    logger.warn('[Meta CAPI] Missing catalog contents. Skipping event.', { orderId });
    return;
  }
  const numItems = contents.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);

  const eventId = params.eventId || orderId;
  const event = {
    event_name: 'Purchase',
    event_time: Math.floor(Date.now() / 1000),
    event_id: eventId,
    action_source: 'website',
    event_source_url: 'https://imprimearte.es/checkout',
    user_data: userData,
    custom_data: {
      currency: DEFAULT_CURRENCY,
      value: Number(order.total) || 0,
      content_type: 'product',
      content_ids: contents.map((item) => item.id),
      contents,
      num_items: numItems,
      order_id: orderId,
    },
  };

  const payload: Record<string, unknown> = {
    data: [event],
    access_token: accessToken,
  };

  const testEventCode = params.testEventCode || import.meta.env.META_CONVERSIONS_API_TEST_EVENT_CODE;
  if (testEventCode) {
    payload.test_event_code = testEventCode;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);

  try {
    const response = await fetch(`https://graph.facebook.com/${META_API_VERSION}/${pixelId}/events`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const body = await response.json().catch(() => null);
    if (!response.ok) {
      logger.warn('[Meta CAPI] Request failed', {
        status: response.status,
        code: body?.error?.code,
        orderId,
      });
      return;
    }

    logger.info('[Meta CAPI] Purchase event sent', {
      orderId,
      eventsReceived: body?.events_received,
      fbTraceId: body?.fbtrace_id,
    });
  } catch (error) {
    logger.warn('[Meta CAPI] Request error', { orderId, error });
  } finally {
    clearTimeout(timeout);
  }
}
