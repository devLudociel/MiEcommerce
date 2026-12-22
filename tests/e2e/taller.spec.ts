import { test, expect } from '@playwright/test';
for (const width of [390, 1440])
  test('Resumen del taller ' + width, async ({ page, baseURL }) => {
    test.setTimeout(50000);
    expect(['localhost', '127.0.0.1']).toContain(new URL(baseURL!).hostname);
    await page.setViewportSize({ width, height: 910 });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/taller-demo?inicio=1');
    await expect(page.locator('nav a[aria-current=page]')).toHaveText('Resumen');
    expect(await page.locator('body').evaluate((b) => b.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByRole('button', { name: /Falta archivo/ }).click();
    await expect(page.locator('.ah-job')).toHaveCount(2);
    await page.locator('.ah-job').filter({ hasText: 'Carlos' }).click();
    await expect(page.locator('.wb')).toContainText('Carlos');
    await expect(page.locator('.wb input[type=search]').first()).toHaveValue('IA-8120');
    await page.getByRole('link', { name: 'Resumen' }).click();
    await page.getByRole('button', { name: 'Herramientas' }).click();
    await page.getByRole('searchbox', { name: 'Buscar herramientas' }).fill('envios');
    await expect(page.locator('dialog a')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog')).toBeHidden();
    await page.getByRole('navigation').getByText('Estudio MINIYO').click();
    await expect(page).toHaveURL(/#miniyo$/);
    await expect(page.getByRole('heading', { name: /Estudio MINIYO/ })).toBeVisible();
    expect(errors).toEqual([]);
  });

test('Pedido completo del taller sin avisos reales', async ({ page }) => {
  await page.goto('/taller-demo?pedido=IA-8117');
  const flow = page.locator('.oj');
  for (const action of [
    'Simular pago',
    'Simular archivo recibido',
    'Empezar producción',
    'Marcar listo',
    'Preparar envío',
    'Confirmar entrega',
  ]) {
    await flow.getByRole('button', { name: action }).click();
  }
  await expect(flow.locator('h2')).toHaveText('Entregado');
  await expect(page.locator('.wb-row')).toHaveCount(0);
});

test('WhatsApp y aprobación independiente de figuras', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/taller-demo?pedido=IA-8117');
  await expect(page.locator('.wb input[type=search]').first()).toHaveValue('IA-8117');
  const first = page.locator('.wb-row').filter({ hasText: 'Ana' });
  await first.click();
  const dialog = page.locator('dialog[open]');
  await dialog.getByRole('button', { name: 'Enviar propuesta' }).click();
  await expect(dialog.locator('textarea')).toHaveValue(/Ana/);
  await expect(dialog.locator('a[href*="wa.me"]')).toHaveCount(0);
  const stage = dialog.locator('select[name=stage]');
  await expect(stage.locator('option[value=model]')).toHaveJSProperty('disabled', true);
  await stage.selectOption('approved');
  await dialog.getByRole('button', { name: 'Guardar planificación' }).click();
  await expect(first).toContainText('Diseño aprobado');
  await first.click();
  await expect(stage.locator('option[value=model]')).toHaveJSProperty('disabled', false);
  await stage.selectOption('model');
  await dialog.getByRole('button', { name: 'Guardar planificación' }).click();
  await expect(first).toContainText('Modelado 3D');
  await page.locator('.wb-row').filter({ hasText: 'Luis' }).click();
  await expect(stage.locator('option[value=model]')).toHaveJSProperty('disabled', true);
});
