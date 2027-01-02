import { expect, test, type Page } from '@playwright/test';
import { TINTS } from '../../src/render/tints.ts';
import { tinyPacks } from '../helpers/tinyPacks.ts';
import { cardsOf, changeState, clickMap, colorsAt, isClose, screenOf, setOverlayVisible, shot, showMap, stateOf, worldToPage } from './helpers.ts';
import { openCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

const open = async () => openCampaign({ PACKS_DIR: await writePacks(tinyPacks()) });
const region = (page: Page, name: string) => page.getByRole('main').getByRole('region', { name, exact: true });
/** In the corners of the provinces, away from every card: two of the player, one of another country and one of nobody. */
const SPOTS: Record<'a' | 'b' | 'theirs' | 'free', [number, number]> = { a: [2, 2], b: [18, 8], theirs: [18, 12], free: [2, 12] };
const click = async (page: Page, spot: keyof typeof SPOTS) => clickMap(page, await worldToPage(page, ...SPOTS[spot]));

test('on every map a click opens what the map is about, and what it always did elsewhere', async () => {
  const { app, page } = await open();
  await changeState(page, (s) => { s.corps = []; });
  const opens = async (spot: keyof typeof SPOTS, panel: string, words: string) => {
    await click(page, spot);
    await expect(region(page, panel)).toContainText(words);
  };
  await opens('b', 'Tỉnh', 'Tỉnh B');
  await opens('theirs', 'Tỉnh', 'Tỉnh D');
  await showMap(page, 'Ngoại giao');
  await opens('theirs', 'Nước', 'Phe Xanh');
  await opens('b', 'Nước', 'Phe Đỏ');
  await opens('free', 'Tỉnh', 'Tỉnh C');
  await showMap(page, 'Lính tuyển được');
  await opens('b', 'Tuyển quân', 'Tỉnh B');
  await opens('theirs', 'Tỉnh', 'Tỉnh D');
  await showMap(page, 'Ổn định');
  await opens('b', 'Ổn định', 'Tỉnh B');
  await opens('theirs', 'Tỉnh', 'Tỉnh D');
  await app.close();
});

test('the colours are those of the map that is chosen, without stripes on occupied land', async () => {
  const { app, page } = await open();
  await changeState(page, (s) => {
    s.corps = [];
    s.stability = [100, 50, 100, 20];
    s.occupier[0] = 2;
  });
  await setOverlayVisible(page, false);
  const colors = async () => colorsAt(page, await Promise.all((['a', 'b', 'theirs', 'free'] as const).map((spot) => worldToPage(page, ...SPOTS[spot]))));
  const show = async (name: string, wanted: readonly string[]) => {
    await showMap(page, name);
    await expect.poll(async () => (await colors()).map((color, i) => isClose(color, wanted[i]!))).toEqual(wanted.map(() => true));
  };
  const legend = page.locator('.mode-strip');
  await expect(legend).toHaveCount(0);
  await show('Ổn định', [TINTS.friendship, TINTS.hatred, TINTS.neutral, TINTS.neutral]);
  await expect(legend).toHaveText('bạo loạnyên ổn');
  await showMap(page, 'Ngoại giao');
  await expect(legend).toHaveText('ghétthân thiện');
  // Right under the buttons, over the small map.
  const [strip, buttons] = [(await legend.boundingBox())!, (await page.getByRole('group', { name: 'Kiểu bản đồ' }).boundingBox())!];
  expect(strip.y).toBeGreaterThanOrEqual(buttons.y + buttons.height - 1);
  expect(strip.y - buttons.y - buttons.height).toBeLessThan(6);
  expect(strip.x + strip.width).toBeLessThanOrEqual(buttons.x + buttons.width + 1);
  expect(await legend.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
  await showMap(page, 'Đất nước');
  await expect.poll(async () => isClose((await colors())[1], '#cc2200')).toBe(true);
  await app.close();
});

for (const name of ['Ngoại giao', 'Lính tuyển được', 'Ổn định']) {
  test(`an attack finds its target on the map: ${name}`, async () => {
    const { app, page } = await open();
    await changeState(page, (s) => {
      const stake = { land: {}, capital: 3, landPoints: 1, men: 1, killed: 0, killedBy: {} };
      s.owner[2] = 2;
      s.corps = [{ ...s.corps[0]!, at: 0, order: null, units: [{ ...s.corps[0]!.units[0]!, men: 5000 }] }];
      s.wars = [{ sides: [0, 1], since: 1, stakes: [stake, { ...stake }], helpers: [[], []], quiet: [0, 0] }];
    });
    await showMap(page, name);
    const { x, y } = (await page.locator('.stage').boundingBox())!;
    const card = (await cardsOf(page)).find(({ corps }) => corps !== null)!;
    await clickMap(page, { x: x + card.cx, y: y + card.cy });
    await expect(region(page, 'Quân đoàn')).toBeVisible();
    await page.keyboard.press('a');
    await click(page, 'free');
    await expect.poll(async () => (await stateOf(page)).corps[0]?.order).toEqual({ type: 'attack', to: 2 });
    await expect(region(page, 'Quân đoàn')).toBeVisible();
    await app.close();
  });
}

test('the people of a province are assimilated from the page of its stability, which stays open', async () => {
  const { app, page } = await openCampaign();
  await changeState(page, (s) => {
    s.corps = [];
    const at = s.factions[s.player]!.capital;
    const own = s.factions[s.player]!.culture;
    const other = s.cultures.flatMap((shares) => Object.keys(shares)).find((culture) => culture !== own)!;
    s.cultures[at] = { [own]: 0.5, [other]: 0.5 };
    s.stability[at] = 62;
  });
  await showMap(page, 'Ổn định');
  const capital = await page.evaluate(() => { const { game } = (globalThis as unknown as { __e2e: { game: import('../../src/core/game.ts').Game } }).__e2e; return game.bundle.map.provinces[game.state.factions[game.state.player]!.capital]!.id; });
  await clickMap(page, await screenOf(page, capital));
  const calm = region(page, 'Ổn định');
  await expect(calm).toContainText('62%');
  await expect(calm).toContainText('Thêm 1.000 lính của bạn đóng ở đây thì được +4 mỗi lượt.');
  await shot(page, 'trang-on-dinh');
  await calm.getByRole('button', { name: 'Đồng hóa', exact: true }).click();
  await expect(calm).toContainText('Đang đồng hóa: −1 mỗi lượt. Xong thì hết bị trừ vì khác văn hóa.');
  await calm.getByRole('button', { name: 'Dừng đồng hóa', exact: true }).click();
  await expect(calm.getByRole('button', { name: 'Đồng hóa', exact: true })).toBeVisible();
  await calm.getByRole('button', { name: 'Thuế', exact: true }).click();
  await expect(region(page, 'Thuế')).toBeVisible();
  await app.close();
});

test('the map tells how others stand to each other, their panel gives no number', async () => {
  const { app, page } = await openCampaign();
  await changeState(page, (s) => {
    s.corps = [];
    s.opinions = { '1-2': 47, '0-1': 3, '0-2': -8 };
  });
  const { factions } = await stateOf(page);
  const { capital, name } = factions[1]!;
  const id = await page.evaluate((index) => (globalThis as unknown as { __e2e: { game: import('../../src/core/game.ts').Game } }).__e2e.game.bundle.map.provinces[index]!.id, capital);
  await showMap(page, 'Ngoại giao');
  await clickMap(page, await screenOf(page, id));
  await expect(region(page, 'Nước').getByRole('heading', { name })).toBeVisible();
  await expect(region(page, 'Nước')).not.toContainText('47');
  await expect(page.locator('.mode-strip')).not.toContainText(/\d/);
  await app.close();
});

test('pictures of the four maps, far, in the middle and close by, and in the smallest window', async () => {
  test.skip(!process.env.SHOTS, 'only for a look by eye');
  test.setTimeout(120_000);
  const { app, page } = await openCampaign({ PACKS_DIR: 'packs' });
  await changeState(page, (s) => {
    s.stability = s.stability.map((_, i) => 40 + ((i * 17) % 61));
    s.opinions = Object.fromEntries(s.factions.flatMap((_, a) => s.factions.flatMap((_other, b) => (a < b ? [[`${a}-${b}`, ((a * 53 + b * 37) % 201) - 100]] : []))));
    s.owner = s.owner.map((owner, i) => (i % 4 === 0 ? s.player + 1 : owner));
  });
  const names = ['Đất nước', 'Ngoại giao', 'Lính tuyển được', 'Ổn định'];
  const seat = (await stateOf(page)).factions[(await stateOf(page)).player]!.capital;
  for (const [level, k] of [['xa', 1], ['vua', 5], ['can', 22]] as const) {
    await page.evaluate(([zoom, index]) => {
      const { game, view, moveTo } = (globalThis as unknown as { __e2e: import('./helpers.ts').E2EHook }).__e2e;
      const [v, { x, y }] = [view(), game.bundle.map.provinces[index!]!];
      moveTo({ ...v, k: zoom!, x: x - v.w / zoom! / 2, y: y - v.h / zoom! / 2 });
    }, [k, seat]);
    await page.waitForTimeout(900);
    for (const [i, name] of names.entries()) {
      await showMap(page, name);
      await shot(page, `${level}-${i + 1}`);
    }
  }
  await showMap(page, 'Ngoại giao');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(960, 600));
  await changeState(page, (s) => {
    const stake = { land: {}, capital: 0, landPoints: 1, men: 1, killed: 0, killedBy: {} };
    s.wars = [1, 2, 3, 4, 5].map((foe) => ({ sides: [s.player, foe === s.player ? 6 : foe], since: 1, stakes: [stake, { ...stake }], helpers: [[], []], quiet: [0, 0] }));
  });
  await page.keyboard.press('5');
  await shot(page, 'nho-nhat');
  await app.close();
});
