import { afterEach, expect, it, vi } from 'vitest';
import { sendMetaPurchaseEvent } from './metaConversions';
import { trackFBFigureSet, trackFBPurchase } from './facebookPixel';
import type { OrderData } from '../../types/firebase';
import { acceptedEmailId } from '../email/acceptedEmailId';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  localStorage.removeItem('analytics_consent');
  delete window.fbq;
});

it('solo acepta correos con identificador y sin error', () => {
  expect(acceptedEmailId({ data: { id: 'ok' } })).toBe('ok');
  expect(acceptedEmailId({ data: null })).toBeNull();
  expect(
    acceptedEmailId({ id: 'ignored', error: { message: 'failure', name: 'invalid' } })
  ).toBeNull();
});

it('solo mide pedidos cobrados con consentimiento y comparte el ID con el píxel', async () => {
  vi.stubEnv('PUBLIC_FACEBOOK_PIXEL_ID', '123');
  vi.stubEnv('META_CONVERSIONS_API_TOKEN', 'test');
  const post = vi.fn().mockResolvedValue(Response.json({ events_received: 1 }));
  vi.stubGlobal('fetch', post);
  const items = [{ productId: 'mini', name: 'Mini', price: 55, quantity: 1 }];
  const order = {
    id: 'order1',
    total: 55,
    items,
    shippingInfo: { email: 'test@example.com' },
    paymentStatus: 'paid',
  } as unknown as OrderData;
  const send = () => sendMetaPurchaseEvent({ order, orderId: order.id! });
  await send();
  order.paymentStatus = 'pending';
  order.analyticsConsent = true;
  await send();
  expect(post).not.toHaveBeenCalled();
  order.paymentStatus = 'paid';
  await send();
  expect(post).toHaveBeenCalledTimes(1);
  const body = post.mock.calls[0][1].body;
  expect(body).not.toContain('test@example.com');
  const event = JSON.parse(body).data[0];
  expect(event).toMatchObject({
    event_name: 'Purchase',
    event_id: 'order1',
    custom_data: { currency: 'EUR', value: 55 },
  });
  const fb = vi.fn();
  window.fbq = fb;
  const purchase = () => trackFBPurchase({ id: 'order1', total: 55, items }, 'order1');
  purchase();
  expect(fb).not.toHaveBeenCalled();
  localStorage.setItem('analytics_consent', 'granted');
  expect(purchase()).toBe(true);
  expect(fb).toHaveBeenCalledWith('track', 'Purchase', expect.objectContaining({ value: 55 }), {
    eventID: event.event_id,
  });
});

it('agrupa las figuras sin enviar fotos, nombres personalizados ni eventos sin permiso', () => {
  const fb = vi.fn();
  window.fbq = fb;
  const items = [49.97, 49.97, 49.96].map((price) => ({
    slug: 'figuras-personalizadas-3d',
    price,
    quantity: 1,
    name: 'MINIYO',
    customization: { option_nombre_caja: 'Privado', uploadedImagePath: 'foto.png' },
  }));
  for (const name of ['CustomizeProduct', 'AddToCart'] as const) {
    localStorage.setItem('analytics_consent', 'denied');
    expect(trackFBFigureSet(name, items)).toBe(false);
    expect(fb).not.toHaveBeenCalled();
    localStorage.setItem('analytics_consent', 'granted');
    expect(trackFBFigureSet(name, items)).toBe(true);
    expect(fb).toHaveBeenCalledTimes(1);
    expect(fb.mock.calls[0]?.[2]).toMatchObject({
      value: 149.9,
      currency: 'EUR',
      num_items: 3,
      content_ids: ['figuras-personalizadas-3d'],
    });
    expect(JSON.stringify(fb.mock.calls)).not.toMatch(/Privado|foto.png/);
    fb.mockClear();
  }
});
