import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_KEYS } from '../../src/ui/shortcuts.ts';
import { keyWords, SHORTCUT_WORDS } from '../../src/ui/words.ts';
import { editJson, tinyPacks } from '../helpers/tinyPacks.ts';
import { cardsOf, changeState, clickMap, mapReady, openList, stateOf, stopReady } from './helpers.ts';
import { launchApp, newUserData } from './launch.ts';
import { writePacks } from './packsDir.ts';

const COMMAND = process.platform === 'darwin' ? 'Meta' : 'Control';
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const settings = (page: Page) => page.getByRole('main', { name: 'Cài đặt' });
/** The button that shows the key of an action and changes it. */
const keyOf = (page: Page, use: string) => settings(page).getByRole('button', { name: new RegExp(`^${use}: `) });
const files = () => editJson(tinyPacks(), 'campaigns/thu/campaign.json', (campaign) => { campaign.calendar = { year: 966, month: 1, day: 1, daysPerTurn: 10 }; });

const open = async (userData = newUserData()) => {
  const { app, page } = await launchApp({ PACKS_DIR: await writePacks(files()) }, userData);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await expect(button(page, 'Cài đặt')).toBeVisible();
  return { app, page, userData, close: async () => { expect(errors).toEqual([]); await app.close(); } };
};
const play = async (page: Page) => {
  await button(page, /^Ván mới: /).first().click();
  await button(page, 'Bắt đầu').click();
  await mapReady(page);
};
/** What is drawn on a key beside a button, or none. */
const signsOf = (page: Page) => page.evaluate(() => [...document.querySelectorAll('[data-key]')].flatMap((one) => {
  const { content } = getComputedStyle(one, '::before');
  return content === 'none' ? [] : [`${one.getAttribute('aria-label') ?? one.textContent}=${content.replaceAll('"', '')}`];
}));

test('every action is listed with its key, and Escape or the button goes back', async () => {
  const { page, close } = await open();
  for (const back of [() => page.keyboard.press('Escape'), () => button(page, 'Quay lại').click()]) {
    await button(page, 'Cài đặt').click();
    for (const [id, code] of Object.entries(DEFAULT_KEYS)) await expect(keyOf(page, SHORTCUT_WORDS[id as keyof typeof DEFAULT_KEYS])).toHaveText(keyWords(code));
    await back();
    await expect(page.getByRole('list', { name: 'Chiến dịch' })).toBeVisible();
  }
  await close();
});

test('in the smallest window everything is reached by scrolling down', async () => {
  const { app, page, close } = await open();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(960, 600));
  await button(page, 'Cài đặt').click();
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(960);
  const { across, down } = await page.locator('.settings .choices').evaluate((one) => ({ across: one.scrollWidth - one.clientWidth, down: one.scrollHeight - one.clientHeight }));
  expect(across).toBe(0);
  expect(down).toBeGreaterThan(0);
  await close();
});

test('another key holds in the game and after the app was closed', async () => {
  const { app, page, userData } = await open();
  await button(page, 'Cài đặt').click();
  await keyOf(page, 'Tiến công').click();
  await expect(keyOf(page, 'Tiến công')).toHaveText('Nhấn phím…');
  await page.keyboard.press('k');
  await expect(keyOf(page, 'Tiến công')).toHaveText('K');
  await page.keyboard.press('Escape');
  await play(page);
  await page.keyboard.press('v');
  await page.keyboard.press('a');
  await expect(button(page, 'Tiến công')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('k');
  await expect(button(page, 'Tiến công')).toHaveAttribute('aria-pressed', 'true');
  await app.close();
  const again = await open(userData);
  await button(again.page, 'Cài đặt').click();
  await expect(keyOf(again.page, 'Tiến công')).toHaveText('K');
  await again.close();
});

test('what the player scrolls with is kept after the app was closed', async () => {
  const { app, page, userData } = await open();
  await button(page, 'Cài đặt').click();
  await expect(page.getByRole('radio', { name: 'Tự nhận' })).toBeChecked();
  await page.getByRole('radio', { name: /^Chuột/ }).check();
  await app.close();
  const again = await open(userData);
  await button(again.page, 'Cài đặt').click();
  await expect(again.page.getByRole('radio', { name: /^Chuột/ })).toBeChecked();
  await again.close();
});

test('a key that is taken changes places, a wrong one is refused, and all can go back', async () => {
  const { page, close } = await open();
  await button(page, 'Cài đặt').click();
  await keyOf(page, 'Tiến công').click();
  await page.keyboard.press('d');
  await expect(keyOf(page, 'Tiến công')).toHaveText('D');
  await expect(keyOf(page, 'Di chuyển')).toHaveText('A');
  await expect(settings(page)).toContainText('Đã đổi chỗ với Di chuyển.');

  await keyOf(page, 'Gộp').click();
  await page.keyboard.press('q');
  await expect(keyOf(page, 'Gộp')).toHaveText('Nhấn phím…');
  await expect(settings(page).getByRole('status')).toContainText('hệ thống');
  await page.keyboard.press('Enter');
  await expect(settings(page).getByRole('status')).toContainText('việc khác');
  await page.keyboard.press('F5');
  await expect(settings(page).getByRole('status')).toContainText('Chỉ dùng được');
  await page.keyboard.press('Escape');
  await expect(keyOf(page, 'Gộp')).toHaveText('G');
  await expect(settings(page)).toBeVisible();

  // Space on the button that has the focus is the key that was asked for, not another click.
  await keyOf(page, 'Hết lượt').click();
  await page.keyboard.press('Space');
  await expect(keyOf(page, 'Hết lượt')).toHaveText('Phím cách');
  await expect(keyOf(page, 'Chạy, dừng thời gian')).toHaveText('N');
  // The keys of the number pad are the same as their twins.
  await keyOf(page, 'Chậm hơn').click();
  await page.keyboard.press('NumpadAdd');
  await expect(keyOf(page, 'Chậm hơn')).toHaveText('+');

  await button(page, 'Về mặc định').click();
  for (const [use, key] of [['Tiến công', 'A'], ['Di chuyển', 'D'], ['Hết lượt', 'N'], ['Chậm hơn', '-']] as const) await expect(keyOf(page, use)).toHaveText(key);
  await close();
});

test('holding Cmd shows the keys, letting go hides them', async () => {
  const { page, close } = await open();
  await play(page);
  await page.keyboard.press('v');
  await expect(button(page, 'Tiến công')).toBeVisible();
  expect(await signsOf(page)).toEqual([]);
  await page.keyboard.down(COMMAND);
  await expect.poll(() => signsOf(page)).toEqual(expect.arrayContaining(['Chạy=Phím cách', 'x2=+', 'Tiến công=A', 'Di chuyển=D', 'Quân của bạn=1', 'Nhật ký=4']));
  expect((await signsOf(page)).some((sign) => /Hết lượt=N/.test(sign))).toBe(true);
  // Each stands at its own button, not in a corner of the panel.
  expect(await page.evaluate(() => [...document.querySelectorAll('[data-key]')].filter((one) => getComputedStyle(one).position === 'static').map((one) => one.className))).toEqual(['home']);
  // The flag of the own country hangs in the corner of the window, not beside the name.
  expect((await page.locator('.home .flag').boundingBox())!.x).toBeLessThan(20);
  await page.keyboard.up(COMMAND);
  expect(await signsOf(page)).toEqual([]);

  await page.keyboard.down(COMMAND);
  await expect.poll(async () => (await signsOf(page)).length).toBeGreaterThan(5);
  await page.evaluate(() => dispatchEvent(new Event('blur')));
  await expect.poll(() => signsOf(page)).toEqual([]);
  await page.keyboard.up(COMMAND);

  // Together with another key it is a shortcut of the system.
  await page.keyboard.down(COMMAND);
  await page.keyboard.press('c');
  await page.waitForTimeout(600);
  expect(await signsOf(page)).toEqual([]);
  await page.keyboard.up(COMMAND);
  await close();
});

test('while it is held a click still adds a corps', async () => {
  const { page, close } = await open();
  await play(page);
  await changeState(page, (s) => {
    s.owner = [1, 1, 1, 2];
    const corps = (id: number, at: number) => ({ ...s.corps[0]!, id, number: id, faction: 0, at, order: null });
    s.corps = [corps(1, 0), corps(2, 1)];
    s.nextCorpsId = 3;
  });
  const middle = async (id: number) => {
    const card = (await cardsOf(page)).find(({ corps }) => corps === id)!;
    const stage = (await page.locator('.stage').boundingBox())!;
    return { x: stage.x + card.cx, y: stage.y + card.cy };
  };
  await clickMap(page, await middle(1));
  await page.keyboard.down(COMMAND);
  await expect.poll(async () => (await signsOf(page)).length).toBeGreaterThan(0);
  await clickMap(page, await middle(2));
  await page.keyboard.up(COMMAND);
  await expect(page.getByRole('heading', { name: '2 quân đoàn', exact: true })).toBeVisible();
  await close();
});

test('a pop-up shows the keys of its own buttons', async () => {
  const { page, close } = await open();
  await play(page);
  await changeState(page, (s) => {
    s.owner = [1, 1, 1, 2];
    const stake = { land: {}, capital: 0, landPoints: 60, men: 20_000, killed: 0, killedBy: {} };
    s.wars = [{ sides: [0, 1], since: 1, stakes: [stake, { ...stake, capital: 3 }], helpers: [[], []], quiet: [0, 0] }];
    s.peaceOffers = [{ from: 1, terms: null }];
  });
  await stopReady(page);
  await page.keyboard.down(COMMAND);
  await expect.poll(async () => (await signsOf(page)).filter((sign) => /hòa trắng|Vẫn đánh|Để đó/.test(sign)).map((sign) => sign.split('=')[1])).toEqual(['1', '2', 'Esc']);
  await page.keyboard.up(COMMAND);
  expect((await stateOf(page)).turn).toBe(1);
  await close();
});

test('no key held with Cmd loads the page again or makes it larger', async () => {
  const { app, close } = await open();
  const roles = await app.evaluate(({ Menu }) => {
    const all = (items: Electron.MenuItem[]): string[] => items.flatMap((item) => [String(item.role ?? ''), ...all(item.submenu?.items ?? [])]);
    return all(Menu.getApplicationMenu()?.items ?? []).map((role) => role.toLowerCase());
  });
  for (const role of ['reload', 'forcereload', 'zoomin', 'zoomout', 'resetzoom', 'toggledevtools']) expect(roles).not.toContain(role);
  for (const role of ['copy', 'paste', 'minimize', 'quit']) expect(roles).toContain(role);
  await close();
});

const checkOf = (page: Page, name: string) => settings(page).getByRole('checkbox', { name, exact: true });
/** At the end of this turn the other side takes c, and nobody can do anything else. */
const loseLand = (page: Page) => changeState(page, (s) => {
  s.random = 1;
  s.owner = [1, 1, 1, 2];
  s.occupier = [0, 0, 0, 0];
  s.wall = s.wall.map(() => 0);
  s.truces = [];
  const stake = { land: { 0: 12, 1: 2, 2: 2, 3: 12 }, capital: 0, landPoints: 60, men: 20_000, killed: 0, killedBy: {} };
  s.wars = [{ sides: [0, 1], since: 1, stakes: [stake, { ...stake, capital: 3 }], helpers: [[], []], quiet: [0, 0] }];
  const corps = (id: number, faction: number, at: number, men: number) => ({ ...s.corps[0]!, id, number: id, faction, at, order: null, engaged: false, resting: false, raised: men, full: men, lost: 0, units: [{ ...s.corps[0]!.units[0]!, men }] });
  s.corps = [corps(1, 0, 0, 3000), { ...corps(2, 1, 3, 15_000), order: { type: 'attack', to: 2 } }];
  s.nextCorpsId = 3;
});

test('what does not stop the time is only told in the log, also after the app was closed', async () => {
  const { app, page, userData } = await open();
  await button(page, 'Cài đặt').click();
  await expect(settings(page).getByRole('checkbox', { name: 'Đề nghị hòa (luôn dừng)' })).toBeDisabled();
  await expect(checkOf(page, 'Kết quả bầu cử (luôn dừng)')).toBeDisabled();
  await checkOf(page, 'Mất tỉnh').uncheck();
  await app.close();

  const again = await open(userData);
  await button(again.page, 'Cài đặt').click();
  await expect(checkOf(again.page, 'Mất tỉnh')).not.toBeChecked();
  await expect(checkOf(again.page, 'Giữ được đất')).toBeChecked();
  await button(again.page, 'Quay lại').click();
  await play(again.page);
  await loseLand(again.page);
  await button(again.page, 'x5').click();
  await button(again.page, 'Chạy').click();
  await expect.poll(async () => (await stateOf(again.page)).turn).toBe(2);
  expect((await stateOf(again.page)).occupier[2]).toBe(2);
  await openList(again.page, 'Nhật ký');
  await expect(again.page.getByRole('region', { name: 'Nhật ký' })).toContainText('Tỉnh C');
  await expect(again.page.locator('.event')).toHaveCount(0);
  await expect(button(again.page, 'Dừng')).toBeVisible();
  await again.close();
});

test('the speed is remembered, but the days wait to be let run', async () => {
  const { app, page, userData } = await open();
  await play(page);
  await button(page, 'x4').click();
  await expect(button(page, 'x4')).toHaveAttribute('aria-pressed', 'true');
  await app.close();

  const again = await open(userData);
  await button(again.page, /^Chơi tiếp/).first().click();
  await mapReady(again.page);
  await expect(button(again.page, 'x4')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(again.page, 'Chạy')).toBeVisible();
  await again.close();
});

test('the keys and what stops the time go back to their defaults apart from each other', async () => {
  const { page, close } = await open();
  await button(page, 'Cài đặt').click();
  await checkOf(page, 'Hòa bình').uncheck();
  await keyOf(page, 'Tiến công').click();
  await page.keyboard.press('j');
  await button(page, 'Về mặc định').click();
  await expect(keyOf(page, 'Tiến công')).toHaveText('A');
  await expect(checkOf(page, 'Hòa bình')).not.toBeChecked();
  await keyOf(page, 'Tiến công').click();
  await page.keyboard.press('j');
  await button(page, 'Dừng khi có mọi việc').click();
  await expect(checkOf(page, 'Hòa bình')).toBeChecked();
  await expect(keyOf(page, 'Tiến công')).toHaveText('J');
  await close();
});
