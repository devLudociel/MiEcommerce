import { test, expect } from '@playwright/test';
for (const pack of [
  { width: 390, style: 'Pop Clásico', code: 'pop', pet: false, total: 149.9 },
  { width: 1440, style: 'Attitude 08', code: 'attitude', pet: true, total: 164.9 },
])
  test('MINIYO · pedido de tres figuras · ' + pack.style, async ({ page, baseURL }) => {
    test.setTimeout(65000);
    expect(['localhost', '127.0.0.1']).toContain(new URL(baseURL!).hostname);
    await page.clock.setFixedTime(new Date('2026-12-26T12:00:00Z'));
    await page.setViewportSize({ width: pack.width, height: 844 });
    // Captura local: el píxel nunca se conecta a Meta durante esta prueba.
    const events: Array<{ name: string; value: number; num_items: number }> = [];
    page.on('console', (msg) => {
      if (msg.text().startsWith('pixel-test:')) events.push(JSON.parse(msg.text().slice(11)));
    });
    await page.addInitScript(() => {
      localStorage.setItem('analytics_consent', 'granted');
      Object.assign(window, {
        fbq: (action: string, name: string, data: object) => {
          if (action === 'track') console.log('pixel-test:' + JSON.stringify({ name, ...data }));
        },
      });
    });
    const origin = new URL(baseURL!).origin;
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin && route.request().method() === 'GET'
        ? route.continue()
        : route.abort()
    );
    // Vite sirve el SDK. Solo se sustituye la lectura remota por datos locales.
    await page.route(/deps\/firebase_firestore\.js(?:\?[^#]*)?$/, (route) => {
      const source = new URL(route.request().url());
      if (source.searchParams.has('original')) return route.continue();
      source.searchParams.set('original', '1');
      return route.fulfill({
        contentType: 'text/javascript',
        body: [
          'export * from ' + JSON.stringify(source.href) + ';',
          'const product = ' +
            JSON.stringify({
              id: 'mini',
              slug: 'figuras-personalizadas-3d',
              name: 'MINIYO',
              active: true,
              basePrice: 54.9,
              category: 'figuras',
              images: [],
              configuratorId: 'cfg_figura_resina',
              configurator: {
                version: 2,
                steps: ['attribute:tamano', 'summary'],
                attributes: [
                  { id: 'tamano', type: 'select', label: 'Tamaño', options: [] },
                  {
                    id: 'color_caja',
                    type: 'select',
                    label: 'Caja',
                    options: [{ id: 'lila', label: 'Lila' }],
                  },
                ],
              },
            }) +
            ';',
          'const doc = { id: product.id, data: () => product, exists: () => true };',
          'export async function getDoc(ref) { return ref.path.startsWith("products/") ? doc : {exists:()=>false}; }',
          'export async function getDocs() { return { empty:true, size:0, docs:[], forEach(){} }; }',
        ].join('\n'),
      });
    });
    let privateOrderCalls = 0;
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/api/get-order') privateOrderCalls++;
    });
    const paths: string[] = [];
    await page.route('**/api/**', (route) =>
      route.request().method() === 'POST' ? route.abort() : route.continue()
    );
    await page.route('https://firebasestorage.googleapis.com/**', async (route) => {
      const url = new URL(route.request().url());
      const name = url.searchParams.get('name');
      if (!name || route.request().method() !== 'POST') return route.abort();
      paths.push(name);
      await route.fulfill({
        json: {
          name,
          bucket: url.pathname.split('/')[3],
          contentType: 'image/png',
          size: '68',
          generation: '1',
          metageneration: '1',
        },
      });
    });
    await page.goto('/producto/figuras-personalizadas-3d');
    await page
      .getByRole('button', { name: new RegExp(pack.style) })
      .first()
      .click();
    await page
      .getByRole('button', { name: /3 figuras/ })
      .first()
      .click();
    await page.getByTestId('product-customize').click();
    const names = ['Ana', 'Beto', 'Clara'];
    for (const [i, name] of names.entries()) {
      const section = page.locator('#person-' + i);
      await section.locator('input').first().fill(name);
      await section.locator('input[type=file]').setInputFiles({
        name: name + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
          'base64'
        ),
      });
    }
    if (pack.pet) {
      await page.locator('#person-1 summary').click();
      await page.locator('#person-1 details input').first().check();
    }
    await page.locator('.mp-order button[type=submit]').click();
    await page.waitForURL('**/cart', { timeout: 12000 });
    expect(new Set(paths).size).toBe(3);
    await page.reload();
    for (const name of names) await expect(page.locator('body')).toContainText(name + '.png');
    await page.goto('/checkout');
    for (const name of names)
      await expect(page.locator('body')).toContainText(name + '.png', { timeout: 12000 });
    await expect(page.locator('body')).toContainText(pack.style);
    const price = pack.total.toFixed(2).replace('.', ',');
    await expect(page.locator('body')).toContainText(price);
    await page.route('**/api/save-order', (route) =>
      route.fulfill({
        json: { success: true, orderId: 'mini-test', orderAccessToken: 'demo' },
      })
    );
    await page.getByLabel(/Código postal/i).fill('38001');
    await page.getByRole('radio', { name: /MRW urgente/i }).check();
    await expect(page.locator('.checkout-confirm')).toContainText(
      (pack.total + 14).toFixed(2).replace('.', ',')
    );
    await page.getByRole('radio', { name: /Correos/i }).check();
    await expect(page.locator('.checkout-confirm')).toContainText(price);
    for (const [field, value] of Object.entries({
      'first-name': 'Prueba',
      'last-name': 'Local',
      email: 'test@example.com',
      phone: '612345678',
      address: 'Calle de prueba 1',
      city: 'Santa Cruz de Tenerife',
    }))
      await page.locator('#shipping-' + field).fill(value);
    await page.locator('#payment-bizum').check();
    await page.locator('#checkout-accept-terms').check();
    const request = page.waitForRequest('**/api/save-order', { timeout: 8000 });
    await page.locator('.checkout-confirm').click();
    const order = (await request).postDataJSON();
    expect(order.paymentMethod).toBe('bizum');
    expect(order.total).toBeCloseTo(pack.total, 2);
    expect(order.items).toHaveLength(3);
    order.items.forEach((item: { customization: Record<string, string> }, i: number) => {
      expect(item.customization).toMatchObject({
        option_estilo: pack.code,
        option_tamano: 'original',
        option_nombre_caja: names[i],
        designFileName: names[i] + '.png',
      });
      expect(paths).toContain(item.customization.uploadedImagePath);
    });
    expect(
      new Set(
        order.items.map(
          (item: { customization: Record<string, string> }) => item.customization.uploadedImagePath
        )
      ).size
    ).toBe(3);
    await expect(page).toHaveURL(/confirmacion\?orderId=mini-test/);
    const instructions = page.locator('section[aria-labelledby=bizum-payment]');
    await expect(instructions).toContainText('643 037 152');
    await expect(instructions).toContainText(price + ' €');
    await expect(instructions).toContainText('mini-tes');
    await expect(page.getByText(/Incluye un enlace privado/)).toBeVisible();
    expect(privateOrderCalls).toBe(0);
    for (const [name, value] of [
      ['CustomizeProduct', 149.9],
      ['AddToCart', pack.total],
      ['InitiateCheckout', pack.total],
    ] as const) {
      const matches = events.filter((event) => event.name === name);
      expect(matches, name).toHaveLength(1);
      expect(matches[0]).toMatchObject({ value, currency: 'EUR', num_items: 3 });
    }
    expect(events.some((event) => event.name === 'Purchase')).toBe(false);
  });
