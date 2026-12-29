import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { getUserOrdersPaginated, type OrderData } from '../../lib/firebase';
import { progress } from '../../lib/orderProgress';
import OrdersPanel from './OrdersPanel';
import ShipmentTracking from './ShipmentTracking';
import OrderDetail from './OrderDetail';
import AccountMenu from './AccountMenu';

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_: unknown, cb: (u: unknown) => void) => {
    cb({ uid: 'example', getIdToken: async () => 'example' });
    return () => {};
  },
}));
vi.mock('../../lib/firebase', () => ({
  auth: {},
  getUserOrdersPaginated: vi.fn(),
  getCarrierInfo: () => ({ name: 'Correos', url: 'https://www.correos.es/' }),
}));
vi.mock('../hooks/usePublicCatalog', () => ({
  usePublicCatalog: () => ({
    sections: [],
    products: [{ slug: 'figuras-personalizadas-3d', name: 'Figura de resina' }],
  }),
}));
const sample = {
  id: 'MUESTRA1',
  total: 70,
  shipping: 0,
  subtotal: 70,
  status: 'processing',
  createdAt: '2026-12-11',
  shippingInfo: { city: 'Los Llanos de Aridane' },
  paymentInfo: { method: 'transfer' },
  items: [{ name: 'Figura de resina', quantity: 1, price: 70, image: '/tienda/figura.webp' }],
} as unknown as OrderData;
const events = [
  { status: 'shipped', timestamp: '2026-12-10', description: 'Enviado' },
  { status: 'in_transit', timestamp: '2026-12-11', description: 'En camino' },
] as unknown as OrderData['trackingHistory'];
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
describe('Pedidos de clientes', () => {
  it('muestra la última actualización sin cambiar el historial', () => {
    const state = progress({ ...sample, trackingHistory: events });
    expect(state.label).toBe('En tránsito');
    expect(events?.[0]?.status).toBe('shipped');
  });
  it('no sustituye una cancelación por un envío anterior', () => {
    expect(progress({ ...sample, trackingHistory: events, status: 'cancelled' }).label).toBe(
      'Cancelado'
    );
  });
  it('distingue recogida y entrega', () => {
    render(
      <ShipmentTracking
        order={{
          ...sample,
          deliveryMode: 'pickup',
          status: 'delivered',
          trackingNumber: 'ABC123',
          carrier: 'correos',
        }}
      />
    );
    expect(screen.getAllByText('Recogido').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Correos/)).toBeNull();
  });
  it('distingue el fallo de carga de una cuenta sin compras y permite reintentar', async () => {
    vi.mocked(getUserOrdersPaginated)
      .mockRejectedValueOnce(Error())
      .mockResolvedValueOnce({ orders: [], hasMore: false, lastVisible: null });
    render(<OrdersPanel />);
    fireEvent.click(await screen.findByText('Reintentar'));
    expect(await screen.findByText(/Aún no hay pedidos/)).toBeTruthy();
  });
  it('incluye la referencia, la entrega y los productos en el detalle privado', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue({
          ok: true,
          json: async () => ({
            ...sample,
            items: [
              { ...sample.items[0], productSlug: 'figuras-personalizadas-3d' },
              { ...sample.items[0], name: 'Modelo anterior', productSlug: 'modelo-retirado' },
            ],
            trackingHistory: events,
            trackingNumber: 'ABC123',
            carrier: 'correos',
          }),
        })
    );
    render(<OrderDetail orderId="MUESTRA1" />);
    expect(await screen.findByText('Figura de resina')).toBeTruthy();
    expect(screen.getByText('Modelo anterior')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Volver a pedir/ }).getAttribute('href')).toBe(
      '/producto/figuras-personalizadas-3d'
    );
    expect(screen.getByText('ABC123')).toBeTruthy();
    expect(screen.getByText(/Ver en Correos/)).toBeTruthy();
  });
  it('enlaza el último pedido con su ficha', async () => {
    vi.mocked(getUserOrdersPaginated).mockResolvedValueOnce({
      orders: [sample],
      hasMore: false,
      lastVisible: null,
    });
    render(
      <div className="ia-wrap account-layout">
        <AccountMenu path="/account/orders" />
        <div className="account-body">
          <OrdersPanel />
        </div>
      </div>
    );
    expect((await screen.findByText(/Ver detalle y seguimiento/)).getAttribute('href')).toBe(
      '/account/orders/MUESTRA1'
    );
  });
});
