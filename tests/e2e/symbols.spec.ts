import { expect, test, type Page } from '@playwright/test';
import { editJson, tinyPacks, type Files } from '../helpers/tinyPacks.ts';
import { changeState, colorsAt, isClose, screenOf, setOverlayVisible } from './helpers.ts';
import { openCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

const open = async (files: Files) => openCampaign({ PACKS_DIR: await writePacks(files) });
const missing = (page: Page) => page.evaluate(() => (globalThis as unknown as { __e2e: { missing: () => string[] } }).__e2e.missing());
const expectAt = (page: Page, id: string, hex: string) =>
  expect.poll(async () => { const [color] = await colorsAt(page, [await screenOf(page, id)]); return isClose(color, hex) || color; }).toBe(true);

test('images with #CLOTH take the colour of their side', async () => {
  const { app, page } = await open(tinyPacks());
  await expectAt(page, 'a', '#1261b5');
  await expectAt(page, 'd', '#1b1a18');
  expect(await missing(page)).toEqual([]);
  await app.close();
});

test('a building looks as it does in the era of the campaign, if it has a picture for that', async () => {
  const green = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><rect width="100" height="100" fill="#00aa00"/></svg>';
  const { app, page } = await open({ ...tinyPacks(), 'symbols/kieu-mot/buildings/thanh-xua.svg': green, 'symbols/kieu-mot/buildings/thanh-sau.svg': 'not svg' });
  await expectAt(page, 'a', '#00aa00');
  expect(await missing(page)).toEqual([]);
  await app.close();
});

test('an image without #CLOTH keeps its own colours', async () => {
  const { app, page } = await open(editJson(tinyPacks(), 'campaigns/thu/campaign.json', (c) => (c.symbols = 'kieu-hai')));
  await expectAt(page, 'a', '#00aa00');
  await app.close();
});

test('a wide image keeps its proportions and a heavy one stays fast', async () => {
  const wide = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100" viewBox="0 0 300 100"><rect width="300" height="100" fill="#00aa00"/></svg>';
  const path = (i: number) => `<path d="M${i % 100} ${i % 97}l${i % 13} 7l-5 ${i % 11}z" fill="#00aa00" stroke="#000" stroke-width=".1"/>`;
  const heavy = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${Array.from({ length: 5000 }, (_, i) => path(i)).join('')}</svg>`;
  const { app, page } = await open({ ...tinyPacks(), 'symbols/kieu-mot/buildings/thanh.svg': wide, 'symbols/kieu-mot/buildings/trai.svg': heavy });
  await expectAt(page, 'a', '#00aa00');
  const { x, y } = await screenOf(page, 'a');
  const [above] = await colorsAt(page, [{ x, y: y - 22 }]);
  expect(isClose(above, '#cc2200') || above).toBe(true);
  const cost = await page.evaluate(async () => {
    const { view, moveTo } = (globalThis as unknown as { __e2e: { view: () => { k: number; x: number }; moveTo: (v: unknown) => void } }).__e2e;
    moveTo({ ...view(), k: 70 });
    await new Promise((done) => setTimeout(done, 500));
    const times: number[] = [];
    for (let i = 0, last = performance.now(); i < 30; i++) {
      moveTo({ ...view(), x: view().x + 0.01 });
      await new Promise(requestAnimationFrame);
      times.push(performance.now() - last);
      last = performance.now();
    }
    return times.sort((a, b) => a - b)[15]!;
  });
  expect(cost).toBeLessThan(25);
  await app.close();
});

test('a broken image is replaced and reported, and the map still works', async () => {
  const { app, page } = await open({ ...tinyPacks(), 'symbols/kieu-mot/buildings/thanh.svg': 'not svg' });
  await expect.poll(() => missing(page)).toEqual(['buildings/thanh']);
  await expect(page.getByRole('status')).toContainText('buildings/thanh');
  await setOverlayVisible(page, false);
  await expectAt(page, 'b', '#cc2200');
  await app.close();
});

/** Colours of the pack's two marks that are seen anywhere around a province. */
async function marksAround(page: Page, id: string): Promise<string[]> {
  const { x, y } = await screenOf(page, id);
  const points = Array.from({ length: 40 * 40 }, (_, i) => ({ x: x - 80 + (i % 40) * 4, y: y - 80 + Math.floor(i / 40) * 4 }));
  const colors = await colorsAt(page, points);
  return ['#00aa00', '#aa00aa'].filter((hex) => colors.some((color) => isClose(color, hex)));
}
const busy = (page: Page) => changeState(page, (s) => {
  s.works = s.works.map(() => ({ building: 'trai', left: 1, turns: 1, paid: 100 }));
  s.stability = s.stability.map(() => 10);
});

test('own provinces that build or riot carry the marks of the pack', async () => {
  const mark = (fill: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><rect width="100" height="100" fill="${fill}"/></svg>`;
  const { app, page } = await open({ ...tinyPacks(), 'symbols/kieu-mot/marks/work.svg': mark('#00aa00'), 'symbols/kieu-mot/marks/riot.svg': mark('#aa00aa') });
  expect(await marksAround(page, 'a')).toEqual([]);
  await busy(page);
  await expect.poll(() => marksAround(page, 'a')).toEqual(['#00aa00', '#aa00aa']);
  await expect.poll(() => marksAround(page, 'b')).toEqual(['#00aa00', '#aa00aa']);
  expect(await marksAround(page, 'd')).toEqual([]);
  expect(await missing(page)).toEqual([]);
  await app.close();
});

test('a pack without marks draws none and reports nothing', async () => {
  const { app, page } = await open(tinyPacks());
  await busy(page);
  await page.waitForTimeout(300);
  expect(await missing(page)).toEqual([]);
  await app.close();
});
