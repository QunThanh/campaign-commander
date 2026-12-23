import { expect, test, type Page } from '@playwright/test';
import { editJson, tinyPacks, type Files } from '../helpers/tinyPacks.ts';
import { colorsAt, isClose, screenOf, setOverlayVisible, worldToPage } from './helpers.ts';
import { openCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

const SEA: [number, number] = [-2, 10];
const look = async (page: Page) => {
  await setOverlayVisible(page, false);
  const points = [...(await Promise.all(['a', 'b', 'c', 'd'].map((id) => screenOf(page, id)))), await worldToPage(page, ...SEA)];
  const colors = await colorsAt(page, points);
  await setOverlayVisible(page, true);
  const [symbol] = await colorsAt(page, points.slice(0, 1));
  return { colors, symbol };
};
const expectLook = async (files: Files, provinces: string[], sea: string, symbol: string) => {
  const { app, page } = await openCampaign({ PACKS_DIR: await writePacks(files) });
  await expect.poll(async () => isClose((await look(page)).symbol, symbol)).toBe(true);
  const { colors } = await look(page);
  expect([...provinces, sea].map((hex, i) => isClose(colors[i], hex) || colors[i])).toEqual([true, true, true, true, true]);
  await app.close();
};

test('borders are drawn where two raster tiles meet', async () => {
  const files = editJson(tinyPacks(), 'campaigns/thu/campaign.json', (c) => (c.owners.b = 'xanh'));
  const { app, page } = await openCampaign({ PACKS_DIR: await writePacks(files) });
  await setOverlayVisible(page, false);
  // The vertical border at x = 10 lies exactly on the seam; the one at y = 10 lies inside a tile.
  const points = [await worldToPage(page, 10, 3), await worldToPage(page, 3, 10)];
  await expect.poll(async () => (await colorsAt(page, points)).map((c) => isClose(c, '#1b1a18', 40) || c)).toEqual([true, true]);
  await app.close();
});

const OWNERS = ['#cc2200', '#cc2200', '#f8f7f1', '#2255cc'];

test('a map the game has never seen works from its folder alone, across raster tiles', async () => {
  await expectLook(tinyPacks(), OWNERS, '#d7ebf3', '#1261b5');
});

test('changing one line swaps every symbol and leaves ownership alone', async () => {
  await expectLook(editJson(tinyPacks(), 'campaigns/thu/campaign.json', (c) => (c.symbols = 'kieu-hai')), OWNERS, '#334455', '#00aa00');
});
