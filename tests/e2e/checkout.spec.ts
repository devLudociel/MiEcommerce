import { test, expect, type Page } from '@playwright/test';

const fillShippingForm = async (page: Page) => {
  await page.getByLabel(/Código postal/i).fill('35001');
  await expect(page.getByRole('combobox', { name: /Provincia/i })).toHaveValue('Las Palmas');
  await page.getByRole('radio', { name: /Envío estándar/i }).check();
  await page.locator('#shipping-first-name').fill('Juan');
  await page.locator('#shipping-last-name').fill('Perez');
  await page.locator('#shipping-email').fill('ok@example.com');
  await page.locator('#shipping-phone').fill('612345678');
  await page.locator('#shipping-address').fill('Calle 123');
  await page.locator('#shipping-city').fill('Las Palmas');
};

test.describe('Checkout flow', () => {
  test.beforeEach(async ({ page, baseURL }) => {
    // Solo se permite cargar archivos locales. Los mocks específicos se registran después.
    const origin = new URL(baseURL!).origin;
    expect(['localhost', '127.0.0.1']).toContain(new URL(origin).hostname);
    await page.route('**/*', (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin || request.method() !== 'GET' || url.pathname.startsWith('/api/')) {
        return route.abort();
      }
      return route.continue();
    });
    // Los precios del test deben ser independientes de las tarifas de la tienda.
    await page.route('**/src/lib/shipping.ts*', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: `
          export const getMinFreeShippingThreshold = async () => null;
          export const isCanaryIslandsPostalCode = code => /^(35|38)[0-9]{3}$/.test(code);
          export const getCanaryIslandProvince = code => !isCanaryIslandsPostalCode(code)
            ? null : code.startsWith('35') ? 'Las Palmas' : 'Santa Cruz de Tenerife';
          export const calculateShipping = async () => [
            {methodId:'standard', methodName:'Envío estándar', price:4.99, zoneId:'test'},
            {methodId:'express', methodName:'Envío Express', price:9.99, zoneId:'test'},
            {methodId:'pickup', methodName:'Recogida en tienda', price:0, zoneId:'test'},
          ];
        `,
      })
    );
    await page.route('**/src/lib/stripe.ts*', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        body: 'export const stripePromise = Promise.resolve(null);',
      })
    );
    // Pre-cargar carrito en localStorage
    await page.addInitScript(
      (cart) => {
        localStorage.setItem('cart', JSON.stringify(cart));
        localStorage.setItem('cart:guest', JSON.stringify(cart));
      },
      {
        items: [{ id: 'p1', name: 'Prod 1', price: 10, quantity: 2, image: 'x.jpg' }],
        total: 20,
      }
    );

    // Interceptar servicios externos para evitar red real
    await page.route('**/api.zippopotam.us/**', (route) =>
      route.fulfill({
        status: 200,
        body: JSON.stringify({ state: 'Las Palmas', places: [{ 'place name': 'Las Palmas' }] }),
      })
    );
    await page.route('**/api.geoapify.com/**', (route) =>
      route.fulfill({ status: 200, body: JSON.stringify({ features: [] }) })
    );

    // Abrir checkout directamente
    await page.goto(baseURL + '/checkout');
  });

  test('muestra la entrega pendiente y permite elegir recogida', async ({ page }) => {
    const summary = page.getByRole('complementary', { name: 'Tu pedido' });
    await expect(summary.getByText('Por calcular')).toBeVisible();
    await expect(summary.getByRole('button', { name: 'Realizar pedido' })).toBeDisabled();
    await page.getByLabel(/Código postal/i).fill('38760');
    const pickup = page.getByRole('radio', { name: /Recogida en tienda/i });
    await expect(pickup).not.toBeChecked();
    await pickup.check();
    await expect(summary.getByRole('button', { name: /Realizar pedido.*20,00/ })).toBeVisible();
    await page.getByLabel(/Código postal/i).clear();
    await expect(summary.getByText('Por calcular')).toBeVisible();
  });

  test('Muestra las opciones de pago', async ({ page }) => {
    await fillShippingForm(page);
    await expect(page.getByText(/Método de Pago|Metodo de Pago/i)).toBeVisible();
  });

  test('Aplicar cupón y ver descuento', async ({ page }) => {
    // Preparar interceptación del endpoint de cupón
    await page.route('**/api/validate-coupon', async (route) => {
      const req = route.request();
      const body = JSON.parse(req.postData() || '{}');
      if (body.code === 'PERC10') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            valid: true,
            coupon: {
              id: 'c1',
              code: 'PERC10',
              description: '10% Descuento',
              type: 'percentage',
              value: 10,
              discountAmount: 2,
              freeShipping: false,
            },
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ valid: false, error: 'No válido' }),
      });
    });

    // Rellenar mínimos necesarios de paso 1 (para que se renderice el bloque del cupón)
    await fillShippingForm(page);

    // Aplicar cupón
    await page.getByPlaceholder('Código de cupón').fill('PERC10');
    await page.getByRole('button', { name: 'Aplicar' }).click();

    // Ver etiqueta de cupón aplicado y línea de descuento
    await expect(page.getByText(/Cupón: PERC10/i)).toBeVisible();
    await expect(page.getByText(/Descuento cupón/i)).toBeVisible();
  });

  test('Eliminar cupón aplicado', async ({ page }) => {
    await page.route('**/api/validate-coupon', async (route) => {
      const body = JSON.parse(route.request().postData() || '{}');
      if (body.code === 'PERC10') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            valid: true,
            coupon: {
              id: 'c1',
              code: 'PERC10',
              description: '10% Descuento',
              type: 'percentage',
              value: 10,
              discountAmount: 2,
              freeShipping: false,
            },
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ valid: false }),
      });
    });

    // Completar mínimos del paso 1
    await fillShippingForm(page);

    // Aplicar y luego eliminar
    await page.getByPlaceholder('Código de cupón').fill('PERC10');
    await page.getByRole('button', { name: 'Aplicar' }).click();
    await expect(page.getByText(/Cupón: PERC10/i)).toBeVisible();
    await page.getByRole('button', { name: 'Quitar cupón' }).click();
    await expect(page.getByText(/Cupón: PERC10/i)).toHaveCount(0);
  });

  test('Cambiar método de envío a Express actualiza coste', async ({ page }) => {
    // Completar mínimos del paso 1
    await fillShippingForm(page);

    // Cambiar a Express
    await page.getByRole('radio', { name: /Envío Express/i }).check();

    await expect(page.getByRole('button', { name: /Realizar pedido.*29,99/ })).toBeVisible();
  });

  test('Cupón de envío gratis muestra GRATIS (Cupón)', async ({ page }) => {
    await page.route('**/api/validate-coupon', async (route) => {
      const body = JSON.parse(route.request().postData() || '{}');
      if (body.code === 'FREESHIP') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            valid: true,
            coupon: {
              id: 'c2',
              code: 'FREESHIP',
              description: 'Envío gratis',
              type: 'free_shipping',
              value: 0,
              discountAmount: 0,
              freeShipping: true,
            },
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ valid: false }),
      });
    });

    // Completar mínimos del paso 1
    await fillShippingForm(page);

    await page.getByPlaceholder('Código de cupón').fill('FREESHIP');
    await page.getByRole('button', { name: 'Aplicar' }).click();

    await expect(page.getByText('Gratis con cupón')).toBeVisible();
  });

  test('Realizar pedido con éxito', async ({ page }) => {
    // Interceptar save-order y send-email
    let saveCalled = false;
    await page.route('**/api/save-order', async (route) => {
      saveCalled = true;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, orderId: 'o123' }),
      });
    });
    await page.route('**/confirmacion?orderId=o123', (route) =>
      route.fulfill({ contentType: 'text/html', body: 'Confirmación simulada' })
    );

    // Paso 1
    await fillShippingForm(page);

    // Seleccionar transferencia para evitar Stripe Elements en e2e
    await page.getByRole('radio', { name: /Transferencia Bancaria/i }).click();

    // Aceptar términos y Realizar pedido
    await page.locator('#checkout-accept-terms').check();
    await page.getByRole('button', { name: /Realizar Pedido/i }).click();

    // Confirmó envío al backend
    await expect.poll(() => saveCalled).toBe(true);

    // Redirige a confirmación o a home si carrito queda vacío antes del redirect con timeout
    await page.waitForURL((url) => url.pathname === '/confirmacion' || url.pathname === '/');
  });
});
