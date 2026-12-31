import { expect, test, type Page } from '@playwright/test';
import { editJson, tinyPacks } from '../helpers/tinyPacks.ts';
import { cardsOf, changeState, clickMap, leaveGame, mapReady, openList, screenOf, stateOf, stopReady } from './helpers.ts';
import { newUserData, openCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const popup = (page: Page) => page.locator('.event');
const time = (page: Page) => page.getByRole('group', { name: 'Thời gian' });
const speed = (page: Page) => time(page).locator('[aria-pressed="true"]');
const turnOf = async (page: Page) => (await stateOf(page)).turn;
const runs = (page: Page) => expect(button(page, 'Dừng')).toBeVisible();
const stands = (page: Page) => expect(button(page, 'Chạy')).toBeVisible();

/** Ten days a turn, so a turn takes 2 s at the highest speed. Nobody does anything unless a test says so. */
const open = async ({ hasCalendar = true, userData = newUserData() } = {}) => {
  const plain = tinyPacks();
  const files = hasCalendar ? editJson(plain, 'campaigns/thu/campaign.json', (campaign) => { campaign.calendar = { year: 966, month: 1, day: 1, daysPerTurn: 10 }; }) : plain;
  const started = await openCampaign({ PACKS_DIR: await writePacks(files) }, userData);
  const errors: string[] = [];
  started.page.on('pageerror', (error) => errors.push(error.message));
  started.page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await changeState(started.page, (s) => {
    s.owner = [1, 1, 1, 2];
    s.occupier = [0, 0, 0, 0];
    s.wall = s.wall.map(() => 0);
    s.wars = [];
    // Nobody can begin a war of their own.
    s.truces = [{ sides: [0, 1], until: 90 }];
    const corps = (id: number, faction: number, at: number, men: number) => ({ ...s.corps[0]!, id, number: id, faction, at, order: null, engaged: false, resting: false, raised: men, full: men, lost: 0, units: [{ ...s.corps[0]!.units[0]!, men }] });
    s.corps = [corps(1, 0, 0, 3000), corps(2, 1, 3, 15_000)];
    s.nextCorpsId = 3;
  });
  return { ...started, userData, close: async () => { expect(errors).toEqual([]); await started.app.close(); } };
};
/** At the end of this turn the other side takes c, or offers peace as well. */
const attacked = (page: Page) => changeState(page, (s) => {
  s.random = 1;
  s.truces = [];
  const stake = { land: { 0: 12, 1: 2, 2: 2, 3: 12 }, capital: 0, landPoints: 60, men: 20_000, killed: 0, killedBy: {} };
  s.wars = [{ sides: [0, 1], since: 1, stakes: [stake, { ...stake, capital: 3 }], helpers: [[], []], quiet: [0, 0] }];
  s.corps[1]!.order = { type: 'attack', to: 2 };
});

test('time stands until the player lets it run; then it ends one turn after the other', async () => {
  const { page, close } = await open();
  await stands(page);
  await page.waitForTimeout(1500);
  await expect(page.locator('.turn')).toHaveText('Ngày 1 tháng 1 năm 966Lượt 1');
  await button(page, 'x5').click();
  await stands(page);
  await button(page, 'Chạy').click();
  await expect(page.locator('.turn')).toContainText(/Ngày [4-9] /);
  expect(await turnOf(page)).toBe(1);
  await expect(page.locator('.turn')).toContainText('Lượt 2');
  await runs(page);
  await expect(page.locator('.turn')).toContainText('Lượt 3');
  await expect(popup(page)).toHaveCount(0);
  await close();
});

test('the log goes back several turns, under the day each began', async () => {
  const { page, close } = await open();
  const build = (building: string) => changeState(page, (s, id) => { s.works = s.works.map((_, i) => (i === 0 ? { building: id, left: 1, turns: 1, paid: 0 } : null)); }, building);
  const log = page.getByRole('region', { name: 'Nhật ký' });
  const count = page.getByRole('button', { name: 'Nhật ký', exact: true }).locator('.count');
  for (const turn of [2, 3]) {
    await build('trai');
    await button(page, 'Hết lượt').click();
    await expect.poll(() => turnOf(page)).toBe(turn);
    await expect(button(page, 'Hết lượt')).toBeEnabled();
    await expect(count).toHaveText('1');
  }
  await openList(page, 'Nhật ký');
  await expect(log.getByRole('heading', { level: 3 })).toHaveText(['21 tháng 1 năm 966 · Lượt 3', '11 tháng 1 năm 966 · Lượt 2']);
  await expect(log.getByRole('listitem')).toHaveCount(2);
  await close();
});

test('Space lets it run and stops it, also right after a click on the button; plus and minus change the speed', async () => {
  const { page, close } = await open();
  await button(page, 'Chạy').click();
  await runs(page);
  await page.keyboard.press('Space');
  await stands(page);
  await page.keyboard.press('Space');
  await runs(page);
  await page.keyboard.press('Space');
  await stands(page);
  await expect(speed(page)).toHaveText('x1');
  await page.keyboard.press('-');
  await expect(speed(page)).toHaveText('x1');
  for (const next of ['x2', 'x3', 'x4', 'x5', 'x5']) {
    await page.keyboard.press('Equal');
    await expect(speed(page)).toHaveText(next);
  }
  await page.keyboard.press('Minus');
  await expect(speed(page)).toHaveText('x4');
  // Another speed does not start it.
  await stands(page);
  expect(await turnOf(page)).toBe(1);
  await close();
});

test('nothing goes by while the player is asked something', async () => {
  const { page, close } = await open();
  await changeState(page, (s) => { s.truces = []; });
  await button(page, 'x5').click();
  const waits = async () => {
    const before = await page.locator('.turn').innerText();
    await page.waitForTimeout(2500);
    expect(await page.locator('.turn').innerText()).toBe(before);
  };
  await openList(page, 'Ngoại giao');
  await page.getByRole('region', { name: 'Ngoại giao' }).getByRole('button', { name: /Phe Xanh/ }).first().click();
  await button(page, 'Chạy').click();
  await button(page, 'Tuyên chiến').click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await waits();
  await page.keyboard.press('Escape');
  await button(page, 'Menu').click();
  await waits();
  await runs(page);
  const turn = await turnOf(page);
  await button(page, 'Đóng').last().click();
  await expect.poll(() => turnOf(page)).toBeGreaterThan(turn);
  await close();
});

for (const [key, does] of [['Space', 'runs on'], ['Escape', 'still stands']] as const) {
  test(`a province that is lost stops the time, and after ${key} it ${does}`, async () => {
    const { page, close } = await open();
    await attacked(page);
    await button(page, 'x5').click();
    await page.keyboard.press('Space');
    await expect(popup(page)).toBeVisible();
    await expect(popup(page).getByRole('heading')).toHaveText(/chiếm Tỉnh C/);
    // Within the first moment a key was meant for the running time.
    await page.keyboard.press('Space');
    await expect(popup(page)).toBeVisible();
    // Whatever else they may do in that turn is not what this is about.
    await changeState(page, (s) => { s.peaceOffers = []; s.wars = []; s.truces = [{ sides: [0, 1], until: 90 }]; });
    await stopReady(page);
    expect(await turnOf(page)).toBe(2);
    await expect(popup(page).getByRole('button', { name: 'Đóng, vẫn dừng' })).toBeVisible();
    await expect(popup(page).getByRole('button', { name: 'Đóng và chạy tiếp' })).toBeVisible();
    await page.keyboard.press(key);
    await expect(popup(page)).toHaveCount(0);
    if (key === 'Escape') {
      await stands(page);
      await page.waitForTimeout(2500);
      expect(await turnOf(page)).toBe(2);
      return close();
    }
    await runs(page);
    await expect.poll(() => turnOf(page)).toBe(3);
    await close();
  });
}

test('an offer has to be answered before time goes on', async () => {
  const { page, close } = await open();
  await attacked(page);
  await changeState(page, (s) => { s.corps[1]!.order = null; s.peaceOffers = [{ from: 1, terms: null }]; });
  await expect(popup(page)).toBeVisible();
  await stopReady(page);
  await page.keyboard.press('Space');
  await expect(popup(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.waiting')).toBeVisible();
  for (const start of [() => page.keyboard.press('Space'), () => button(page, 'Chạy').click()]) {
    await start();
    await expect(popup(page)).toBeVisible();
    await stopReady(page);
    await page.keyboard.press('Escape');
    await expect(popup(page)).toHaveCount(0);
  }
  await page.waitForTimeout(1500);
  await expect(page.locator('.turn')).toHaveText('Ngày 1 tháng 1 năm 966Lượt 1');
  await page.keyboard.press('Space');
  await stopReady(page);
  await page.keyboard.press('1');
  await expect(popup(page)).toHaveCount(0);
  await page.keyboard.press('Space');
  await runs(page);
  await close();
});

test('a peace they agree to while the time runs stops it', async () => {
  const { page, close } = await open();
  await attacked(page);
  await changeState(page, (s) => { s.corps[1]!.order = null; });
  await button(page, 'Chạy').click();
  // How they answer is up to chance: this only puts the peace in its place.
  await page.evaluate(() => {
    const { game } = (globalThis as any).__e2e;
    const dispatch = game.dispatch.bind(game);
    game.dispatch = (command: any) => {
      for (let random = 1; random < 500; random++) {
        const state = structuredClone(game.state);
        state.random = random;
        game.replace(state);
        const result = dispatch(command);
        if (game.state.wars.length === 0) return result;
        game.replace(state);
      }
    };
  });
  await openList(page, 'Ngoại giao');
  await page.getByRole('region', { name: 'Ngoại giao' }).getByRole('button', { name: /Phe Xanh/ }).first().click();
  await button(page, 'Hòa trắng').click();
  await expect(popup(page)).toBeVisible();
  await stopReady(page);
  await page.keyboard.press('Escape');
  await stands(page);
  await close();
});

test('a number that is typed changes neither time nor speed, and is not lost when a turn ends', async () => {
  const { page, close } = await open();
  const { x, y } = await screenOf(page, 'b');
  await clickMap(page, { x, y });
  await page.keyboard.press('e');
  const field = page.getByRole('spinbutton', { name: 'Số lính' });
  await field.fill('');
  await field.pressSequentially('12-');
  await stands(page);
  await expect(speed(page)).toHaveText('x1');
  await button(page, 'x5').click();
  await button(page, 'Chạy').click();
  await field.fill('');
  await field.focus();
  const turn = await turnOf(page);
  await expect.poll(() => turnOf(page)).toBeGreaterThan(turn);
  await expect(field).toBeFocused();
  await close();
});

test('N ends the turn at once and time runs on from its first day, but not when it has just ended by itself', async () => {
  const { page, close } = await open();
  await button(page, 'Chạy').click();
  await expect(page.locator('.turn')).toContainText('Ngày 3 ');
  await page.keyboard.press('n');
  await expect(page.locator('.turn')).toHaveText('Ngày 11 tháng 1 năm 966Lượt 2');
  await runs(page);
  await button(page, 'x5').click();
  // Pressed by the page itself the moment the turn has changed.
  await page.evaluate(() => {
    const { game } = (globalThis as any).__e2e;
    const { turn } = game.state;
    const leave = game.subscribe(() => {
      if (game.state.turn === turn) return;
      leave();
      setTimeout(() => dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyN', key: 'n', bubbles: true })), 100);
    });
  });
  await expect(page.locator('.turn')).toContainText('Lượt 3');
  await page.waitForTimeout(700);
  expect(await turnOf(page)).toBe(3);
  await close();
});

test('it stops when the window is hidden, and leaving in the middle of a turn goes back to its first day', async () => {
  const { page, close } = await open();
  await button(page, 'Chạy').click();
  await runs(page);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  });
  await stands(page);
  await page.keyboard.press('Space');
  await expect(page.locator('.turn')).toContainText('Ngày 3 ');
  await page.keyboard.press('v');
  await page.keyboard.press('s');
  await expect.poll(async () => (await stateOf(page)).corps[0]?.order).toEqual({ type: 'defend' });
  await leaveGame(page);
  await button(page, /^Chơi tiếp, lượt 1/).click();
  await mapReady(page);
  await expect(page.locator('.turn')).toHaveText('Ngày 1 tháng 1 năm 966Lượt 1');
  await stands(page);
  expect((await stateOf(page)).corps[0]?.order).toEqual({ type: 'defend' });
  await close();
});

test('once the game is over nothing runs any more', async () => {
  const { page, close } = await open();
  await button(page, 'x5').click();
  await button(page, 'Chạy').click();
  await changeState(page, (s) => { s.outcome = 'won'; });
  await expect(page.getByRole('heading', { name: 'Thống nhất' })).toBeVisible();
  await button(page, 'Xem bản đồ').click();
  await expect(button(page, 'Chạy')).toBeDisabled();
  await page.keyboard.press('Space');
  await page.waitForTimeout(2200);
  expect(await turnOf(page)).toBe(1);
  await close();
});

test('a campaign without a calendar has no time: Space ends the turn', async () => {
  const { page, close } = await open({ hasCalendar: false });
  await expect(time(page)).toHaveCount(0);
  await page.keyboard.press('Equal');
  await page.keyboard.press('Minus');
  expect(await turnOf(page)).toBe(1);
  await page.keyboard.press('Space');
  await expect(page.locator('.turn')).toHaveText('Lượt 2');
  await button(page, 'Menu').click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu).not.toContainText('Nhanh hơn');
  await expect(menu).not.toContainText('Chạy, dừng');
  await close();
});

test('a corps on its way moves along its arrow day by day, and can be picked meanwhile; others stay', async () => {
  const { page, close } = await open();
  await changeState(page, (s) => {
    s.corps[0]!.order = { type: 'move', to: 1 };
    s.corps[1]!.at = 2;
    s.owner = [1, 1, 2, 2];
  });
  const cards = async () => {
    const found = await cardsOf(page);
    return { mine: found.find(({ corps }) => corps === 1)!, foe: found.find(({ item }) => item.relation !== 'self') };
  };
  const [from, to] = [await screenOf(page, 'a'), await screenOf(page, 'b')];
  const away = (card: { cx: number; cy: number }) => Math.hypot(card.cx - (to.x), card.cy - (to.y));
  const start = await cards();
  await button(page, 'Chạy').click();
  await expect(page.locator('.turn')).toContainText('Ngày 3 ');
  const later = await cards();
  await expect(page.locator('.turn')).toContainText('Ngày 5 ');
  const latest = await cards();
  await page.keyboard.press('Space');
  expect(Math.hypot(from.x - to.x, from.y - to.y)).toBeGreaterThan(40);
  expect(away(later.mine)).toBeLessThan(away(start.mine) - 2);
  expect(away(latest.mine)).toBeLessThan(away(later.mine) - 2);
  expect(latest.foe && [latest.foe.cx, latest.foe.cy]).toEqual(start.foe && [start.foe.cx, start.foe.cy]);
  const { mine } = await cards();
  const stage = (await page.locator('.stage').boundingBox())!;
  await page.mouse.click(stage.x + mine.cx, stage.y + mine.cy);
  await expect(page.getByRole('heading', { name: 'Quân đoàn 1' })).toBeVisible();
  await close();
});

test('the days left of a building go down one by one, and agree with the turns when the turn is over', async () => {
  const { page, close } = await open();
  await changeState(page, (s) => { s.works[1] = { building: 'cho', left: 3, turns: 3, paid: 0 }; });
  const { x, y } = await screenOf(page, 'b');
  await clickMap(page, { x, y });
  const work = page.locator('.panel').getByRole('button', { name: 'Hủy xây' });
  await expect(work).toContainText('còn 3 lượt (30 ngày)');
  await button(page, 'Chạy').click();
  await expect(work).toContainText('còn 3 lượt (29 ngày)');
  await expect(work).toContainText('còn 3 lượt (27 ngày)');
  await page.keyboard.press('n');
  await expect(work).toContainText('còn 2 lượt (20 ngày)');
  await close();
});
