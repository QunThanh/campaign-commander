import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron, expect, test } from '@playwright/test';
import { tinyPacks } from '../helpers/tinyPacks.ts';
import { newUserData, startCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

const executablePath = path.resolve('release/mac-arm64/Campaign Commander.app/Contents/MacOS/Campaign Commander');

test('the packaged app finds its own packs from any folder and ignores PACKS_DIR', async () => {
  test.skip(!existsSync(executablePath), 'run "npm run dist:mac" first');
  const app = await _electron.launch({
    executablePath, args: [`--user-data-dir=${newUserData()}`], cwd: os.tmpdir(), env: { ...process.env, E2E: '1', PACKS_DIR: await writePacks(tinyPacks()) } as Record<string, string>,
  });
  const page = await app.firstWindow();
  await expect(page.getByRole('button', { name: 'Ván mới' }).first()).toBeEnabled();
  await expect(page.getByRole('heading', { name: 'Chiến dịch thử' })).toHaveCount(0);
  await startCampaign(page);
  await expect(page.locator('canvas[data-layer="map"]')).toBeVisible();
  // Turns run on a worker, which has to be found inside the package too.
  await page.getByRole('button', { name: 'Hết lượt' }).click();
  await expect(page.getByText('Lượt 2', { exact: true })).toBeVisible();
  await app.close();
});
