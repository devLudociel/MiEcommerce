import { test, expect } from '@playwright/test';
test('MINIYO conserva fotos distintas hasta la compra', async ({ page, baseURL }) => {
  test.setTimeout(65000);
  expect(['localhost', '127.0.0.1']).toContain(new URL(baseURL!).hostname);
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
    .getByRole('button', { name: /Pop Clásico/ })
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
    await section
      .locator('input[type=file]')
      .setInputFiles({
        name: name + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
          'base64'
        ),
      });
  }
  await page.locator('#person-1 summary').click();
  await page.locator('#person-1 details input').first().check();
  await page.locator('.mp-order button[type=submit]').click();
  await page.waitForURL('**/cart', { timeout: 12000 });
  expect(new Set(paths).size).toBe(3);
  await page.reload();
  for (const name of names) await expect(page.locator('body')).toContainText(name + '.png');
  await page.goto('/checkout');
  for (const name of names)
    await expect(page.locator('body')).toContainText(name + '.png', { timeout: 12000 });
  await expect(page.locator('body')).toContainText('Pop Clásico');
  await expect(page.locator('body')).toContainText('164,90');
});
