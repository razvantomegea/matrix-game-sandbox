import { expect, test } from '@playwright/test';

test('boots with WebGL2, zero console/page errors, and no external requests', async ({
  page,
  baseURL,
}) => {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const externalRequests: string[] = [];

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('request', (req) => {
    const url = req.url();
    if (
      !baseURL ||
      (!url.startsWith(baseURL) && !url.startsWith('data:') && !url.startsWith('blob:'))
    ) {
      externalRequests.push(url);
    }
  });

  await page.goto('/');

  await expect(page.locator('#start-screen')).toBeVisible();
  await expect(page.locator('#jack-in')).toBeVisible();
  await expect(page.locator('#hud')).toBeHidden();
  await expect(page.locator('#start-message')).toHaveText('');

  const box = await page.locator('#game').boundingBox();
  expect(box).not.toBeNull();
  expect(box?.width ?? 0).toBeGreaterThan(0);
  expect(box?.height ?? 0).toBeGreaterThan(0);

  const webgl2Ready = await page.evaluate(
    () => document.createElement('canvas').getContext('webgl2') !== null,
  );
  expect(webgl2Ready).toBe(true);

  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }),
  );

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('shows fallback message when WebGL2 is unavailable', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      if (type === 'webgl2') {
        return null;
      }
      return Reflect.apply(original, this, [type, ...args]);
      // Invariant: 'webgl2' may return null; all other context IDs forward unchanged.
    } as typeof original;
  });

  await page.goto('/');

  await expect(page.locator('#start-screen')).toBeVisible();
  await expect(page.locator('#jack-in')).toBeHidden();
  await expect(page.locator('#start-message')).toHaveText('WebGL2 is required');
  expect(pageErrors).toEqual([]);
});

test('shows refusal message when Pointer Lock rejects', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.requestPointerLock = () =>
      Promise.reject(new DOMException('Refused', 'NotAllowedError'));
  });

  await page.goto('/');
  await page.locator('#jack-in').click();

  await expect(page.locator('#start-message')).toHaveText(
    'Pointer Lock was refused. Click JACK IN to try again.',
  );
  await expect(page.locator('#start-screen')).toBeVisible();
  await expect(page.locator('#hud')).toBeHidden();
  expect(pageErrors).toEqual([]);
});
