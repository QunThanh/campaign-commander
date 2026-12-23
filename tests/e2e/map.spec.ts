import { expect, test } from '@playwright/test';
import { colorsAt, isClose, screenOf, setOverlayVisible, setOwner, worldToPage } from './helpers.ts';
import { launchApp, openCampaign } from './launch.ts';

test('provinces, unowned land and sea get their colours, and ownership changes show at once', async () => {
  const { app, page } = await openCampaign();
  await setOverlayVisible(page, false);
  // A chieftain may have settled there.
  await setOwner(page, 'co-loa', null);
  const points = [await screenOf(page, 'hoa-lu'), await screenOf(page, 'co-loa'), await worldToPage(page, 900, 640)];
  const expectColors = (hexes: string[]) => expect.poll(async () => (await colorsAt(page, points)).map((c, i) => isClose(c, hexes[i]!) || c)).toEqual([true, true, true]);

  await expectColors(['#f4cf52', '#f8f7f1', '#d7ebf3']);
  await setOwner(page, 'co-loa', 'dinh-bo-linh');
  await expectColors(['#f4cf52', '#f4cf52', '#d7ebf3']);
  await app.close();
});

test('the packs bridge cannot read outside the packs folder', async () => {
  const { app, page } = await launchApp();
  const read = await page.evaluate(() => {
    const { packs } = window as unknown as { packs: { readText: (path: string) => Promise<string | null> } };
    return Promise.all(['../package.json', '/etc/hosts', 'maps/bac-bo/pack.json'].map((path) => packs.readText(path)));
  });
  expect(read.map((text) => text !== null)).toEqual([false, false, true]);
  await app.close();
});
