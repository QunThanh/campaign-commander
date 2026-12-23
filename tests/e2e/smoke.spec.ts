import { expect, test } from '@playwright/test';
import { launchApp } from './launch.ts';

test('window opens isolated and offline', async () => {
  const { app, page } = await launchApp();
  await expect(page.getByRole('heading', { name: 'Campaign Commander' })).toBeVisible();
  expect(await page.evaluate(() => typeof (window as unknown as { require?: unknown }).require)).toBe('undefined');
  const fonts = await page.evaluate(async () => {
    const faces = await Promise.all(['700 16px "Saira Condensed"', '400 16px "Be Vietnam Pro"'].map((f) => document.fonts.load(f, 'Đỗ Động')));
    return faces.map((f) => f.length);
  });
  expect(fonts).toEqual([1, 1]);
  const remote = await page.evaluate(() => performance.getEntriesByType('resource').filter((r) => /^https?:/.test(r.name)).length);
  expect(remote).toBe(0);
  await app.close();
});
