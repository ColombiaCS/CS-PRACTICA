import { expect, test, type BrowserContext } from '@playwright/test';

/*
 * Tutorial de primer uso del jefe, a 390 px. El doble de la API responde
 * "pendiente" solo con la cookie `fixture-tutorial-pendiente`; sin ella el
 * tutorial ya esta visto y no debe abrirse.
 */
async function prepare(context: BrowserContext, pendiente: boolean) {
  await context.addCookies([
    { name: 'access_token', value: 'fixture-jefe', url: 'http://127.0.0.1:3111' },
    ...(pendiente
      ? [{ name: 'qa_tutorial', value: 'fixture-tutorial-pendiente', url: 'http://127.0.0.1:3111' }]
      : []),
  ]);
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1') await route.continue();
    else await route.abort();
  });
}

test('el jefe nuevo ve el tutorial, lo recorre y omitirlo no lo reabre', async ({ page, context }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await prepare(context, true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/jefe');

  const dialogo = page.getByRole('dialog', { name: 'Bienvenido a tu panel' });
  await expect(dialogo).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Paso 1 de 7')).toBeVisible();

  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.getByRole('dialog', { name: 'Tu jornada' })).toBeVisible();
  await expect(page.locator('[data-tutorial-foco]')).toBeVisible();

  const ancho = await page.evaluate(() => ({
    contenido: document.documentElement.scrollWidth,
    ventana: document.documentElement.clientWidth,
  }));
  expect(ancho.contenido).toBeLessThanOrEqual(ancho.ventana + 1);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // El doble de la API es de solo lectura: el guardado falla y queda el respaldo local.
  await page.reload();
  await expect(page.locator('[data-tutorial-portal="jefe"]')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test('con el tutorial ya visto no se abre', async ({ page, context }) => {
  await prepare(context, false);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/jefe');

  await expect(page.locator('[data-tutorial-portal="jefe"]')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
