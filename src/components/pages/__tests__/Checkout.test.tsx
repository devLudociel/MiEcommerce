import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { calculateShipping, type ShippingQuote } from '../../../lib/shipping';
import Checkout from '../Checkout';
import { groupCart } from '../../cart/Bag';
import { offeredPrint } from '../../../lib/workshopCatalog';

vi.mock('../../../lib/firebase', () => ({ db: {} }));
vi.mock('../../../lib/shipping', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/shipping')>()),
  calculateShipping: vi.fn(),
}));
vi.mock('../../../lib/notifications', () => ({
  notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}));
vi.mock('../../../lib/analytics', () => ({
  ANALYTICS_READY_EVENT: 'analytics-ready',
  trackBeginCheckout: vi.fn(),
  trackAddPaymentInfo: vi.fn(),
}));
vi.mock('../../../lib/klaviyo', () => ({
  klaviyoIdentify: vi.fn(),
  klaviyoPlacedOrder: vi.fn(),
  klaviyoStartedCheckout: vi.fn(),
}));
vi.mock('../../../lib/bundleDiscounts', () => ({
  useBundleDiscounts: () => ({ totalDiscount: 0, appliedDiscounts: [] }),
}));
vi.mock('../../../utils/address', () => ({
  lookupZipES: async () => null,
  autocompleteStreetES: async () => [],
  debounce: (fn: unknown) => fn,
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock('../../checkout/SecureCardPayment', () => ({
  useSecureCardPayment: () => ({ CardElement: null }),
}));
vi.mock('../../../hooks/useConfirmDialog', () => ({
  useConfirmDialog: () => ({ confirm: vi.fn(), ConfirmDialog: () => null }),
}));
vi.mock('../../../store/cartStore', async () => {
  const { atom } = await import('nanostores');
  return {
    cartStore: atom({
      items: [{ id: 'p1', name: 'Camiseta', price: 10, quantity: 2, image: '/camiseta.jpg' }],
      total: 20,
    }),
    cartLoadingStore: atom(false),
    clearCart: vi.fn(),
    updateCartItemQuantity: vi.fn(),
    removeFromCart: vi.fn(),
  };
});

const delivery: ShippingQuote = {
  methodId: 'home',
  methodName: 'Correos',
  price: 8.80,
  originalPrice: 8.80,
  isFree: false,
  estimatedDays: '3-5',
  zoneId: 'islands',
  zoneName: 'Canarias',
};
const pickup: ShippingQuote = {
  ...delivery,
  methodId: 'shop',
  methodName: 'Recogida en tienda',
  price: 0,
  originalPrice: 0,
};
const zip = (value: string) =>
  fireEvent.change(screen.getByLabelText(/Código postal/i), { target: { value } });
const summary = () => within(screen.getByRole('complementary', { name: /Tu pedido/i }));

describe('Personalización del taller', () => {
  it('agrupa tallas sin mezclar diseños ni productos y mantiene cada precio', () => {
    const line = {
      id: 'tee',
      name: 'Camiseta',
      price: 12.3,
      quantity: 2,
      image: '/tee.webp',
      customization: { groupId: 'one' },
    };
    const xl = { ...line, quantity: 4, price: 14.1 };
    const lines = [
      line,
      xl,
      { ...line, customization: { groupId: 'two' } },
      { ...line, id: 'polo' },
    ];
    const groups = groupCart(lines);
    expect(groups.map((g) => g.length)).toEqual([2, 1, 1]);
    expect(groups[0]!.reduce((sum, item) => sum + item.price * item.quantity, 0)).toBeCloseTo(81);
    expect(lines).toHaveLength(4);
  });
  it('mantiene separados dos artículos sin grupo', () => {
    const line = { id: 'fig', name: 'Figura', price: 50, quantity: 1, image: '/fig.webp' };
    expect(groupCart([line, line])).toHaveLength(2);
  });
  it('oculta el bordado sin quitarlo de las reglas de la tarifa', () => {
    const options = ['dtf', 'vinilo', 'bordado'].map((id) => ({ id, label: id }));
    expect(options.filter(offeredPrint).map((o) => o.id)).toEqual(['dtf', 'vinilo']);
    expect(options).toHaveLength(3);
  });
});

describe('Compra como invitado', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    vi.mocked(calculateShipping).mockResolvedValue([delivery, pickup]);
    render(<Checkout />);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('espera una tarifa antes de mostrar envío gratis o un importe final', () => {
    expect(screen.getByText(/comprar como invitado/i)).toBeTruthy();
    expect(summary().queryByText(/gratis/i)).toBeNull();
    expect(summary().getByText(/Por calcular/i)).toBeTruthy();
    expect(summary().queryByRole('button', { name: /Realizar pedido.*€/i })).toBeNull();
    expect(calculateShipping).not.toHaveBeenCalled();
  });

  it('distingue la recogida de un envío y actualiza el precio antes de confirmar', async () => {
    zip('38760');
    const pickupRadio = await screen.findByRole('radio', { name: /Recogida en tienda/i });
    expect((pickupRadio as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('radio', { name: /Correos/i }));
    expect(summary().getByRole('button', { name: /Realizar pedido.*28,80/ })).toBeTruthy();
    fireEvent.click(pickupRadio);
    expect(summary().getByRole('button', { name: /Realizar pedido.*20,00/ })).toBeTruthy();
    expect(calculateShipping).toHaveBeenCalledTimes(1);
    zip('');
    expect(summary().getByText(/Por calcular/i)).toBeTruthy();
    expect(summary().queryByText(/gratis/i)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('ignora respuestas tardías de la dirección anterior', async () => {
    const slow = Promise.withResolvers<ShippingQuote[]>();
    vi.mocked(calculateShipping).mockReturnValueOnce(slow.promise);
    zip('38760');
    zip('35001');
    await screen.findByRole('radio', { name: /Correos/i });
    await act(async () => slow.resolve([{ ...delivery, methodName: 'Antigua tarifa' }]));
    expect(screen.queryByText('Antigua tarifa')).toBeNull();
    expect(screen.getByText('Correos')).toBeTruthy();
  });

  it('rechaza códigos fuera de Canarias y permite reintentar un cálculo fallido', async () => {
    zip('28001');
    expect(screen.getByRole('alert').textContent).toMatch(/Canarias/);
    expect(calculateShipping).not.toHaveBeenCalled();
    vi.mocked(calculateShipping).mockRejectedValueOnce(new Error('Sin conexión'));
    zip('38760');
    fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('radio', { name: /Correos/i })).toBeTruthy();
  });
});
