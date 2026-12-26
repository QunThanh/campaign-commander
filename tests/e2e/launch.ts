import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { mapReady } from './helpers.ts';

export interface Started { app: ElectronApplication; page: Page }

/** A folder for saved games and settings that no other test uses, and that is never the player's own. */
export const newUserData = (): string => mkdtempSync(path.join(os.tmpdir(), 'campaign-user-'));

/** Runs on freshly imported packs unless told otherwise (see globalSetup.ts), so editing packs/ never breaks tests. */
export async function launchApp(env: Record<string, string> = {}, userData = newUserData()): Promise<Started> {
  const app = await _electron.launch({
    args: ['.', '--force-color-profile=srgb', '--mute-audio', `--user-data-dir=${userData}`],
    env: { ...process.env, E2E: '1', PACKS_DIR: process.env.IMPORTED_PACKS ?? '', ...env } as Record<string, string>,
  });
  const page = await app.firstWindow();
  return { app, page };
}

/** From the menu into a new game with the default lord and difficulty. */
export async function startCampaign(page: Page, name = ''): Promise<void> {
  await page.getByRole('button', { name: `Ván mới: ${name}` }).first().click();
  // A campaign with stories tells them first.
  const chance = page.getByRole('button', { name: 'Ngẫu nhiên hết', exact: true });
  const begin = page.getByRole('button', { name: 'Bắt đầu', exact: true });
  await expect(chance.or(begin)).toBeVisible();
  if (await chance.isVisible()) await chance.click();
  await begin.click();
  await mapReady(page);
}

/** Starts the app and a new game in the first campaign of the menu. */
export async function openCampaign(env: Record<string, string> = {}, userData = newUserData()): Promise<Started> {
  const started = await launchApp(env, userData);
  await startCampaign(started.page);
  return started;
}
