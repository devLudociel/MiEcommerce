import { it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { reserveStockForOrderTx } from '../../lib/orders/stock';
import Products from '../products/ProductsWithFilters';
import Panel from './AdminProductsPanel';
import { calculateOrderPricing } from '../../lib/orders/pricing';
import { publicCatalog } from '../../lib/workshopCatalog';
import { routeFor } from '../../lib/production/stages';
import { GET as meta } from '../../pages/meta-feed.csv';
import { GET as google } from '../../pages/google-feed.xml';
import { getAdminDb } from '../../lib/firebase-admin';
import type { createDb } from '../../pages/api/__tests__/testDb';

vi.mock('../../store/wishlistStore', () => ({ useWishlist: () => ({ items: [] }) }));
vi.mock('../../lib/firebase', () => ({ db: {}, storage: {} }));
vi.mock('../../lib/firebase-admin', async () => {
  const { createDb } = await import('../../pages/api/__tests__/testDb');
  const db = createDb();
  db.data.products = {};
  return { getAdminDb: () => db };
});
vi.mock('../../lib/notifications', () => ({ notify: { success: vi.fn(), error: console.error } }));
vi.mock('../../lib/configurators', () => ({ loadAllConfigurators: async () => [] }));
vi.mock('../../hooks/useConfirmDialog', () => ({
  useConfirmDialog: () => ({ confirm: async () => true, ConfirmDialog: () => null }),
}));
vi.mock('firebase/storage', () => ({
  ref: vi.fn(),
  uploadBytes: vi.fn(),
  getDownloadURL: async () => 'https://example.com/llavero.png',
}));
vi.mock('firebase/firestore', () => {
  let refresh: () => void;
  return {
    collection: () => getAdminDb().collection('products'),
    doc: (_: unknown, n: string, id: string) => getAdminDb().collection(n).doc(id),
    Timestamp: { now: () => new Date() },
    where: (field: string, __: string, value: unknown) => ({ field, value }),
    limit: vi.fn(),
    query: (c: any, v: any) => c.where(v.field, '==', v.value),
    getDocs: (q: any) => q.get(),
    onSnapshot: (c: any, fn: (v: unknown) => void) => {
      refresh = () => c.where('slug', '!=', '').get().then(fn);
      refresh();
      return () => {};
    },
    addDoc: async (c: any, p: unknown) => {
      const ref = await c.add(p);
      refresh();
      return ref;
    },
    updateDoc: async (ref: any, p: unknown) => {
      await ref.update(p);
      refresh();
    },
  };
});
it('llavero local · borrador, publicación, checkout, producción, feeds, copia y retirada', async () => {
  const db = getAdminDb() as unknown as ReturnType<typeof createDb>;
  const rows = db.data.products!;
  rows.old = { name: 'Antiguo', slug: 'producto-retirado', active: true };
  const catalog = () => publicCatalog(Object.values(rows));
  const change = (el: Element, value: string) => fireEvent.change(el, { target: { value } });
  const press = async (name: string) => {
    const button = await screen.findByRole('button', { name });
    await act(async () => {
      fireEvent.click(button);
    });
  };
  const product = () => rows.products_1;
  const checkout = () =>
    calculateOrderPricing({ items: [{ productId: 'products_1', quantity: 2, price: 1 }] });
  const feeds = async () =>
    Promise.all([meta, google].map(async (f) => (await f({} as never)).text()));
  const { container } = render(<Panel />);
  await press('Nuevo Producto');
  change(screen.getByPlaceholderText(/Ej: Taza/), 'Llavero Océano');
  change(screen.getByPlaceholderText('19.99'), '12.5');
  change(screen.getByLabelText(/Categoría en la tienda/), 'new');
  change(screen.getByPlaceholderText('Ej. Llaveros'), 'Llaveros');
  change(screen.getByLabelText(/Proceso de producción/), 'figuras');
  fireEvent.click(screen.getByLabelText('Controlar existencias'));
  fireEvent.click(screen.getByLabelText('Permitir bajo encargo'));
  fireEvent.change(container.querySelector('input[type=file]')!, {
    target: { files: [new File(['test'], 'llavero.png', { type: 'image/png' })] },
  });
  await waitFor(() => expect(container.querySelector('img[src*="llavero.png"]')).toBeTruthy());
  await press('Guardar borrador');
  await waitFor(() => expect(product()?.publication).toBe('draft'));
  expect(catalog().products).toHaveLength(0);
  await expect(checkout()).rejects.toThrow('inactive');
  fireEvent.click(await screen.findByTitle('Editar'));
  change(screen.getByLabelText(/Visibilidad/), 'published');
  await press('Publicar');
  await waitFor(() => expect(product()?.active).toBe(true));
  expect(product()).toMatchObject({
    slug: 'llavero-oceano',
    shopSection: 'llaveros',
    trackInventory: true,
    allowBackorder: true,
  });
  expect(catalog().products.map((p) => p.slug)).toEqual(['llavero-oceano']);
  expect(catalog().sections[0]?.name).toBe('Llaveros');
  const order = await checkout();
  expect(order.subtotal).toBe(25);
  const reserve = () =>
    db.runTransaction((tx) => reserveStockForOrderTx({ db: db as never, tx, items: order.items }));
  expect((await reserve()).ok).toBe(true);
  product().allowBackorder = false;
  expect((await reserve()).ok).toBe(false);
  product().trackInventory = false;
  expect((await reserve()).ok).toBe(true);
  product().trackInventory = true;
  product().allowBackorder = true;
  const shop = render(<Products />);
  await waitFor(() =>
    expect(shop.container.querySelector('a[href="/producto/llavero-oceano"]')).toBeTruthy()
  );
  expect(shop.container.querySelector('a[href="/producto/producto-retirado"]')).toBeNull();
  shop.unmount();
  db.data.products!.custom = {
    ...product(),
    slug: 'llavero-con-texto',
    readyMade: false,
    configurator: {
      version: 2,
      steps: ['attribute:acabado', 'quantity', 'summary'],
      design: { designServicePrice: 5, formats: ['PNG'], minDpi: 300, requireTransparentBg: false },
      attributes: [
        {
          id: 'acabado',
          type: 'select',
          label: 'Acabado',
          required: true,
          options: [{ id: 'mate', label: 'Mate' }],
        },
      ],
      pricing: {
        mode: 'matrix',
        quantityInput: { min: 1, step: 1 },
        rules: [{ match: { acabado: 'mate' }, tiers: [{ from: 1, price: 13 }] }],
      },
    },
  };
  const custom = (option: string) =>
    calculateOrderPricing({
      items: [
        {
          productId: 'custom',
          quantity: 2,
          customization: { option_acabado: option, designMode: 'need-design' },
        },
      ],
    });
  await expect(custom('matte')).resolves.toMatchObject({ subtotal: 31 });
  await expect(custom('inexistente')).rejects.toThrow();
  delete db.data.products!.custom;
  expect(routeFor(order.items[0]!)).toContain('paint');
  for (const feed of await feeds()) expect(feed).toContain('llavero-oceano');
  await press('Duplicar');
  await waitFor(() => expect(rows.products_2?.publication).toBe('draft'));
  await press('Cancelar');
  fireEvent.click(await screen.findByTitle('Editar'));
  change(screen.getByLabelText(/Visibilidad/), 'hidden');
  await press('Guardar oculto');
  await waitFor(() => expect(product()?.publication).toBe('hidden'));
  await expect(checkout()).rejects.toThrow('inactive');
  for (const feed of await feeds()) expect(feed).not.toContain('llavero-oceano');
  cleanup();
});
