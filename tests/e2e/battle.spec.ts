import { expect, test, type Page } from '@playwright/test';
import type { GameState, TurnEvent } from '../../src/core/state.ts';
import { cardsOf, changeState, leaveGame, nextStop, nextTurnBrings, soundsOf, stateOf, stopReady, viewOf, type E2EHook } from './helpers.ts';
import { launchApp, startCampaign } from './launch.ts';
import { livelyPacks } from './packsDir.ts';

type HookWindow = typeof globalThis & { __e2e?: E2EHook };
let dir = '';
test.beforeAll(async () => { dir = await livelyPacks(); });

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const popup = (page: Page) => page.locator('.event');
const scene = (page: Page) => page.locator('.watching');
const heard = async (page: Page) => (await soundsOf(page)).filter((id) => id !== 'opening');
const turnOf = async (page: Page) => (await stateOf(page)).turn;
/** ms since the page was opened, by its own clock. */
const now = (page: Page) => page.evaluate(() => performance.now());

/** Corps 1 of the player stands at home, corps 2 of an enemy in a province beside it, and both are in the middle of the window. */
const open = async () => {
  const { app, page } = await launchApp({ PACKS_DIR: dir });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await startCampaign(page);
  await changeState(page, (s) => {
    const { game, moveTo, view } = (globalThis as HookWindow).__e2e!;
    const me = s.player;
    const foe = me === 0 ? 1 : 0;
    const home = s.factions[me]!.capital;
    const beside = game.world.graph.neighbours[home]![0]!;
    s.owner[beside] = foe + 1;
    s.occupier[beside] = 0;
    s.truces = [];
    const stake = { land: {}, capital: 0, landPoints: 60, men: 20_000, killed: 0, killedBy: {} };
    s.wars = [{ sides: [Math.min(me, foe), Math.max(me, foe)], since: 1, stakes: [stake, stake], helpers: [[], []], quiet: [0, 0] }];
    const corps = (id: number, faction: number, at: number, men: number) => ({ ...s.corps[0]!, id, number: id, faction, at, order: null, engaged: false, resting: false, engines: 0, raised: men, full: men, lost: 0, units: [{ ...s.corps[0]!.units[0]!, men }] });
    s.corps = [corps(1, me, home, 5000), corps(2, foe, beside, 3000)];
    s.nextCorpsId = 3;
    const { x, y } = game.bundle.map.provinces[home]!;
    const k = 2.2; // scenes are played from the middle level on
    moveTo({ ...view(), k, x: x - (view().w + 480) / 2 / k, y: y - view().h / 2 / k });
  });
  await cardsOf(page);
  const { player, factions } = await stateOf(page);
  return { app, page, errors, me: player, foe: player === 0 ? 1 : 0, home: factions[player]!.capital, close: async () => { expect(errors).toEqual([]); await app.close(); } };
};
type Opened = Awaited<ReturnType<typeof open>>;

/** They come to my capital: `won` tells whether they take it, which is what stops the time in any case. */
const attack = ({ me, foe, home }: Opened, won = false): TurnEvent[] => [{ type: 'assault', province: home, attacker: foe, defender: me, factions: [foe, me], won, attackersLost: 700, defendersLost: 420, wall: 0, joint: 0, landed: false }];
/** A meeting in the open that I win, which stops nothing. */
const victory = ({ me, foe, home }: Opened): TurnEvent[] => [{ type: 'clash', province: home, winner: me, loser: foe, factions: [me, foe], winnerLost: 200, loserLost: 900 }];
const endTurn = async (page: Page, events: readonly TurnEvent[], change?: (s: GameState) => void) => {
  await nextTurnBrings(page, events, change);
  await button(page, 'Hết lượt').click();
};

test('the pop-up comes after the scene, and no day goes by', async () => {
  const game = await open();
  const { page, close } = game;
  await button(page, 'x5').click();
  await nextTurnBrings(page, attack(game));
  await button(page, 'Chạy').click();
  await expect(scene(page)).toBeVisible();
  const begun = await now(page);
  const day = await page.locator('.turn').innerText();
  expect(day).toContain('Ngày 11 tháng 1');
  while (await now(page) < begun + 1300) {
    expect(await popup(page).count()).toBe(0);
    expect(await page.locator('.turn').innerText()).toBe(day);
    await page.waitForTimeout(60);
  }
  await expect(popup(page)).toBeVisible();
  await expect(scene(page)).toHaveCount(0);
  expect(await turnOf(page)).toBe(2);
  await close();
});

const WAYS: [string, (page: Page) => Promise<void>][] = [
  ['Space', (page) => page.keyboard.press('Space')], ['Escape', (page) => page.keyboard.press('Escape')], ['a click', (page) => page.mouse.click(900, 500)],
];
for (const [name, skip] of WAYS) test(`${name} skips the scene, and does nothing else`, async () => {
  const game = await open();
  const { page, close } = game;
  await endTurn(page, attack(game));
  await expect(scene(page)).toBeVisible();
  // Its first moment belongs to what was meant for the button.
  await page.waitForTimeout(450);
  await expect(popup(page)).toHaveCount(0);
  await skip(page);
  await expect(popup(page)).toBeVisible({ timeout: 300 });
  await stopReady(page);
  expect(await turnOf(page)).toBe(2);
  await expect(popup(page)).toBeVisible();
  await expect(page.locator('.details')).toHaveCount(0);
  await expect(button(page, 'Chạy')).toHaveCount(1);
  await close();
});

test('a double click on the button that ends the turn does not skip it, and no other key gets through', async () => {
  const game = await open();
  const { page, close } = game;
  await nextTurnBrings(page, attack(game));
  await button(page, 'Hết lượt').dblclick();
  await expect(scene(page)).toBeVisible();
  await page.waitForTimeout(500);
  for (const key of ['Enter', 'e', 'Tab', 'l']) await page.keyboard.press(key);
  await expect(scene(page)).toBeVisible();
  expect(await turnOf(page)).toBe(2);
  await expect(popup(page)).toBeVisible();
  await close();
});

test('an offer that comes in the same turn waits as well', async () => {
  const game = await open();
  const { page, close } = game;
  await endTurn(page, victory(game), (s) => { s.peaceOffers = [{ from: s.player === 0 ? 1 : 0, terms: null }]; });
  await expect(scene(page)).toBeVisible();
  await page.waitForTimeout(900);
  await expect(popup(page)).toHaveCount(0);
  await expect(page.locator('.waiting')).toHaveCount(0);
  await expect(popup(page)).toContainText('xin hòa trắng');
  await close();
});

test('the end of the game waits for the last battle, and can be skipped to', async () => {
  const game = await open();
  const { page, close } = game;
  await endTurn(page, victory(game), (s) => { s.outcome = 'won'; });
  await expect(scene(page)).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator('.ending')).toHaveCount(0);
  expect(await heard(page)).toEqual(['battle']);
  await page.keyboard.press('Escape');
  await expect(page.locator('.ending')).toBeVisible({ timeout: 500 });
  await expect.poll(() => heard(page)).toEqual(['battle', 'victory']);
  await close();
});

test('without a pop-up the days go on during the scene', async () => {
  const game = await open();
  const { page, close } = game;
  await button(page, 'x5').click();
  await nextTurnBrings(page, victory(game));
  await button(page, 'Chạy').click();
  await expect.poll(() => turnOf(page)).toBe(2);
  await expect(page.locator('.turn')).toContainText(/Ngày 1[3-8] tháng 1/, { timeout: 1200 });
  await expect(scene(page)).toHaveCount(0);
  await expect(button(page, 'Dừng')).toBeVisible();
  await close();
});

test('at x5 the next turn starts on time, and every card is there again', async () => {
  const game = await open();
  const { page, close } = game;
  await button(page, 'x5').click();
  await nextTurnBrings(page, victory(game));
  await button(page, 'Chạy').click();
  await expect.poll(() => turnOf(page)).toBe(2);
  const begun = await now(page);
  // While the smoke of the first battle hangs over the place.
  await nextTurnBrings(page, victory(game));
  await expect.poll(() => turnOf(page), { intervals: [30] }).toBe(3);
  expect(await now(page) - begun).toBeLessThan(2700);
  await button(page, 'Dừng').click();
  const own = async () => (await cardsOf(page)).filter(({ corps }) => corps === 1).length;
  await expect.poll(own, { timeout: 4000 }).toBe(1);
  const foes = (await cardsOf(page)).filter(({ item }) => item.relation === 'enemy');
  expect(new Set(foes.map(({ province }) => province)).size).toBe(foes.length);
  await close();
});

test('the map can be moved and zoomed out in the middle of it, and the pop-up still comes', async () => {
  const game = await open();
  const { page, close } = game;
  await endTurn(page, attack(game));
  await expect(scene(page)).toBeVisible();
  const { x, y, k, w, h } = await viewOf(page);
  const move = (view: object) => page.evaluate((to) => (globalThis as HookWindow).__e2e!.moveTo({ ...(globalThis as HookWindow).__e2e!.view(), ...to }), view);
  await move({ x: x + 60, y: y - 40 });
  await page.waitForTimeout(150);
  await move({ k: 0.2, x: x + w / k / 2 - w / 0.4, y: y + h / k / 2 - h / 0.4 });
  await page.waitForTimeout(150);
  await move({ k, x: x + 5000, y });
  await expect(popup(page)).toBeVisible();
  await close();
});

const AT_ONCE: [string, (page: Page) => Promise<unknown>][] = [
  ['on the whole map', (page) => page.evaluate(() => { const { view, moveTo } = (globalThis as HookWindow).__e2e!; moveTo({ ...view(), k: 0.2, x: 0, y: 0 }); })],
  ['with nothing in the window', (page) => page.evaluate(() => { const { view, moveTo } = (globalThis as HookWindow).__e2e!; const v = view(); moveTo({ ...v, k: 6, x: v.x + 400, y: v.y + 400 }); })],
  ['behind a panel', (page) => page.evaluate(() => {
    const { game, view, moveTo } = (globalThis as HookWindow).__e2e!;
    const { x, y } = game.bundle.map.provinces[game.state.factions[game.state.player]!.capital]!;
    const v = view();
    moveTo({ ...v, x: x - 100 / v.k, y: y - 20 / v.k });
  })],
  ['with reduced motion', (page) => page.emulateMedia({ reducedMotion: 'reduce' })],
];
for (const [name, prepare] of AT_ONCE) test(`${name} the pop-up comes at once`, async () => {
  const game = await open();
  const { page, close } = game;
  await prepare(page);
  await cardsOf(page);
  await endTurn(page, attack(game));
  await expect(popup(page)).toBeVisible({ timeout: 500 });
  await expect(scene(page)).toHaveCount(0);
  expect((await heard(page)).includes('battle')).toBe(false);
  await close();
});

test('leaving in the middle leaves nothing behind', async () => {
  const game = await open();
  const { page, close } = game;
  await endTurn(page, [...victory(game), { type: 'allied', by: game.foe, with: game.me, accepted: true }]);
  await expect.poll(() => heard(page)).toEqual(['battle']);
  await leaveGame(page);
  await expect(page.getByRole('list', { name: 'Chiến dịch' })).toBeVisible();
  await page.waitForTimeout(2500);
  await expect(popup(page)).toHaveCount(0);
  expect(await heard(page)).toEqual(['battle']);
  await close();
});

test('the battle is heard with its scene, then the gong', async () => {
  const game = await open();
  const { page, close } = game;
  await endTurn(page, attack(game));
  await expect(scene(page)).toBeVisible();
  await expect.poll(() => heard(page)).toEqual(['battle']);
  await expect(popup(page)).toBeVisible();
  await expect.poll(() => heard(page)).toEqual(['battle', 'stop']);
  await close();
});

test('turned off, a battle is silent', async () => {
  const game = await open();
  const { page, close } = game;
  await button(page, 'Menu').click();
  await page.getByRole('checkbox', { name: 'Bật tiếng' }).uncheck();
  await page.keyboard.press('Escape');
  await endTurn(page, attack(game));
  await expect(popup(page)).toBeVisible();
  await page.waitForTimeout(300);
  expect(await heard(page)).toEqual([]);
  await close();
});

test('a battle that the rules have worked out is shown and heard as well', async () => {
  const game = await open();
  const { page, close, home } = game;
  await changeState(page, (s, to) => { s.corps[1]!.order = { type: 'attack', to }; }, home);
  await button(page, 'Hết lượt').click();
  await expect(scene(page)).toBeVisible();
  await expect.poll(() => heard(page)).toContain('battle');
  await expect(popup(page)).toBeVisible();
  const { corps } = await stateOf(page);
  expect(corps.find(({ id }) => id === 1)?.units[0]?.men).toBeLessThan(5000);
  await close();
});

test('a turn without a battle sends the cards of the last scene home at once', async () => {
  const game = await open();
  const { page, close } = game;
  await endTurn(page, victory(game));
  await expect.poll(() => heard(page)).toEqual(['battle']);
  await expect.poll(async () => (await cardsOf(page)).some(({ corps }) => corps === 1)).toBe(false);
  await expect(button(page, 'Hết lượt')).toBeEnabled();
  await endTurn(page, []);
  await expect.poll(() => turnOf(page), { intervals: [30] }).toBe(3);
  expect((await cardsOf(page)).filter(({ corps }) => corps === 1)).toHaveLength(1);
  await close();
});

test('good news are heard although the next turn comes before the end of the scene', async () => {
  const game = await open();
  const { page, close } = game;
  await endTurn(page, [...victory(game), { type: 'allied', by: game.foe, with: game.me, accepted: true }]);
  await expect.poll(() => heard(page)).toEqual(['battle']);
  await expect(button(page, 'Hết lượt')).toBeEnabled();
  await endTurn(page, []);
  await expect.poll(() => heard(page)).toEqual(['battle', 'ally']);
  await close();
});

test('only what is in the window is heard', async () => {
  const game = await open();
  const { page, close } = game;
  const far = await page.evaluate(() => {
    const { game: { bundle }, view } = (globalThis as HookWindow).__e2e!;
    const v = view();
    return bundle.map.provinces.findIndex(({ x, y }) => x < v.x - 30 || y < v.y - 30 || x > v.x + v.w / v.k + 30 || y > v.y + v.h / v.k + 30);
  });
  expect(far).toBeGreaterThanOrEqual(0);
  await endTurn(page, [...victory(game), { type: 'bombarded', province: far, by: game.me, holder: game.foe, factions: [game.me, game.foe], damage: 20, wall: 0, share: 0.03, men: 0, own: 0, militia: 50 }]);
  await expect.poll(() => heard(page)).toEqual(['battle']);
  await page.waitForTimeout(500);
  expect(await heard(page)).toEqual(['battle']);
  await close();
});

test('a scene that cannot be worked out does not stop the game', async () => {
  const game = await open();
  const { page } = game;
  // The scene is the first to ask for this after a turn.
  await page.evaluate(() => {
    const before = globalThis.matchMedia;
    globalThis.matchMedia = () => {
      globalThis.matchMedia = before;
      throw new Error('no scene');
    };
  });
  await nextTurnBrings(page, attack(game));
  await button(page, 'Hết lượt').click();
  await expect(popup(page)).toBeVisible();
  await nextStop(page);
  await expect(button(page, 'Hết lượt')).toBeEnabled();
  await button(page, 'Hết lượt').click();
  await expect.poll(() => turnOf(page)).toBe(3);
  expect(game.errors).toEqual([expect.stringContaining('no scene')]);
  await game.app.close();
});
