import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron, expect, test } from '@playwright/test';
import { tinyPacks } from '../helpers/tinyPacks.ts';
import { soundsOf } from './helpers.ts';
import { newUserData, startCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

const executablePath = path.resolve('release/mac-arm64/Campaign Commander.app/Contents/MacOS/Campaign Commander');

test('the packaged app finds its own packs from any folder and ignores PACKS_DIR', async () => {
  test.skip(!existsSync(executablePath), 'run "npm run dist:mac" first');
  const app = await _electron.launch({
    executablePath, args: ['--mute-audio', `--user-data-dir=${newUserData()}`], cwd: os.tmpdir(), env: { ...process.env, E2E: '1', PACKS_DIR: await writePacks(tinyPacks()) } as Record<string, string>,
  });
  const page = await app.firstWindow();
  await expect(page.getByRole('button', { name: 'Ván mới' }).first()).toBeEnabled();
  await expect(page.getByRole('heading', { name: 'Chiến dịch thử' })).toHaveCount(0);
  // Stories and their pictures come from the packs folder beside the program.
  await page.getByRole('button', { name: 'Ván mới' }).first().click();
  await page.getByRole('button', { name: 'Kể chuyện đời tôi' }).click();
  await expect(page.locator('.answers li')).not.toHaveCount(0);
  // So does the music, which the rules for the page have to allow as well.
  await expect.poll(() => soundsOf(page)).toEqual(['opening']);
  // Decoding fails for a picture that is missing or broken.
  await expect.poll(() => page.locator('.scene image').evaluateAll(async (pictures) => {
    const sources = pictures.map((picture) => picture.getAttribute('href') ?? '');
    const isFine = await Promise.all(sources.map((source) => { const image = new Image(); image.src = source; return image.decode().then(() => true, () => false); }));
    return sources.length >= 2 && isFine.every(Boolean);
  })).toBe(true);
  await page.reload();
  await startCampaign(page);
  await expect(page.locator('canvas[data-layer="map"]')).toBeVisible();
  // Turns run on a worker, which has to be found inside the package too.
  await page.getByRole('button', { name: 'Hết lượt' }).click();
  await expect(page.getByText('Lượt 2', { exact: true })).toBeVisible();
  await app.close();
});
