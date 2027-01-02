import { expect, test, type Page } from '@playwright/test';
import { tinyPacks } from '../helpers/tinyPacks.ts';
import { cardsOf, changeState, clickMap, colorsAt, openCountry, openList, stateOf, viewOf, worldToPage } from './helpers.ts';
import { openCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

const open = async () => openCampaign({ PACKS_DIR: await writePacks(tinyPacks()) });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** Longer than the pause that keeps a double click from ending two turns. */
const settle = (page: Page) => page.waitForTimeout(700);
const pickCorps = async (page: Page) => {
  await changeState(page, (s) => { s.corps = [{ ...s.corps[0]!, at: 0, order: null, units: [{ ...s.corps[0]!.units[0]!, men: 5000 }] }]; });
  const { x, y } = (await page.locator('.stage').boundingBox())!;
  const card = (await cardsOf(page)).find(({ corps }) => corps !== null)!;
  await clickMap(page, { x: x + card.cx, y: y + card.cy });
};

test('Space ends the turn, wherever the mouse is and whatever was pressed last', async () => {
  const { app, page } = await open();
  await page.mouse.move(700, 300);
  await page.keyboard.press('Space');
  await expect(page.getByText('Lượt 2', { exact: true })).toBeVisible();
  await settle(page);
  // Over the panels, with a button that has the focus.
  await openList(page, 'Quân của bạn');
  await page.keyboard.press('Space');
  await expect(page.getByText('Lượt 3', { exact: true })).toBeVisible();
  await settle(page);
  await expect(page.getByRole('region', { name: 'Quân của bạn' })).toBeVisible();
  expect((await stateOf(page)).turn).toBe(3);
  await app.close();
});

test('Space does not end the turn while the player types or is asked something', async () => {
  const { app, page } = await open();
  await clickMap(page, await worldToPage(page, 18, 8));
  await button(page, 'Tuyển quân').click();
  await page.getByRole('spinbutton', { name: 'Số lính' }).press('Space');
  await button(page, 'Menu').click();
  await page.keyboard.press('Space');
  await expect(page.getByRole('dialog', { name: 'Menu' })).toContainText('Phím cách');
  await settle(page);
  expect((await stateOf(page)).turn).toBe(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Space');
  await expect(page.getByText('Lượt 2', { exact: true })).toBeVisible();
  await app.close();
});

test('A chooses the attack for the corps that is picked, and gives it up again', async () => {
  const { app, page } = await open();
  await page.keyboard.press('a');
  await pickCorps(page);
  const attack = button(page, 'Tiến công');
  await expect(attack).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('a');
  await expect(attack).toHaveAttribute('aria-pressed', 'true');
  // With Caps Lock on.
  await page.keyboard.press('Shift+A');
  await expect(attack).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('a');
  await clickMap(page, await worldToPage(page, 2, 12));
  await expect.poll(async () => (await stateOf(page)).corps[0]?.order).toEqual({ type: 'attack', to: 2 });
  // Too few men to attack: the key does no more than the button.
  await changeState(page, (s) => { s.corps[0]!.order = null; s.corps[0]!.units[0]!.men = 20; });
  await expect(attack).toBeDisabled();
  await page.keyboard.press('a');
  await expect(attack).toHaveAttribute('aria-pressed', 'false');
  await app.close();
});

test('the country whose panel is open stands out on the map', async () => {
  const { app, page } = await open();
  const [theirs, ours, sea] = [await worldToPage(page, 18, 12), await worldToPage(page, 18, 8), await worldToPage(page, 5, -3)];
  const light = async () => (await colorsAt(page, [theirs, ours, sea])).map((color) => color.reduce((sum, channel) => sum + channel, 0));
  const plain = await light();
  await openCountry(page, 'Phe Xanh');
  await expect(page.getByRole('region', { name: 'Nước', exact: true })).toBeVisible();
  await expect.poll(async () => (await light())[0]! > plain[0]! * 1.1).toBe(true);
  // Nothing else changes.
  expect((await light()).slice(1)).toEqual(plain.slice(1));
  await button(page, 'Đóng').click();
  await expect.poll(light).toEqual(plain);
  await app.close();
});

/** Two own corps at home that can still grow, and one beside the enemy; nobody has an order. */
const withCorps = (page: Page) => changeState(page, (s) => {
  const corps = (id: number, at: number, men: number) => ({ ...s.corps[0]!, id, number: id, faction: s.player, at, order: null, engaged: false, raised: 6000, full: 6000, units: [{ ...s.corps[0]!.units[0]!, men }] });
  s.corps = [corps(1, 0, 5000), corps(2, 0, 4000), corps(3, 1, 3000)];
  s.nextCorpsId = 4;
});
const orderOf = async (page: Page, id: number) => (await stateOf(page)).corps.find((corps) => corps.id === id)?.order ?? null;

test('every order has its key, and does what its button does', async () => {
  const { app, page } = await open();
  await withCorps(page);
  await page.keyboard.press('v');
  await expect(page.getByRole('region', { name: 'Quân đoàn', exact: true })).toContainText('Quân đoàn 1');
  await page.keyboard.press('s');
  await expect.poll(() => orderOf(page, 1)).toEqual({ type: 'defend' });
  await expect(button(page, 'Phòng thủ')).toBeDisabled();
  await page.keyboard.press('x');
  await expect.poll(() => orderOf(page, 1)).toBeNull();
  // Nothing to clear any more: the key is as dead as the button.
  await expect(button(page, 'Hủy lệnh')).toBeDisabled();
  await page.keyboard.press('x');
  await page.keyboard.press('d');
  await expect(button(page, 'Di chuyển')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('d');
  await page.keyboard.press('g');
  await expect(button(page, 'Gộp')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('g');
  // Room for one more corps, since a country may only have so many.
  await changeState(page, (s) => { s.corps = s.corps.slice(0, 1); });
  await page.keyboard.press('t');
  await expect.poll(async () => (await stateOf(page)).corps.length).toBe(2);
  await app.close();
});

test('F fires at walls for corps with engines only', async () => {
  const { app, page } = await open();
  await withCorps(page);
  await page.keyboard.press('v');
  await page.keyboard.press('f');
  await expect(page.getByRole('status').filter({ hasText: 'bắn' })).toHaveCount(0);
  await changeState(page, (s) => { s.corps[0]!.engines = 2; });
  await expect(button(page, 'Bắn phá tường')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('f');
  await expect(button(page, 'Bắn phá tường')).toHaveAttribute('aria-pressed', 'true');
  await app.close();
});

test('E calls up men and B builds, for whatever is picked', async () => {
  const { app, page } = await open();
  await withCorps(page);
  await page.keyboard.press('v');
  await page.keyboard.press('e');
  await expect(page.getByRole('spinbutton', { name: 'Số lính' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await clickMap(page, await worldToPage(page, 18, 8));
  await page.keyboard.press('b');
  await expect(page.getByRole('region', { name: 'Dựng công trình' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('e');
  const men = page.getByRole('spinbutton', { name: 'Số lính' });
  await expect(men).toBeVisible();
  // While a number is typed, no key does anything else.
  await men.fill('');
  await men.press('1');
  await men.press('2');
  await men.press('n');
  await expect(men).toHaveValue(/^0?12$/);
  await expect(page.getByRole('region', { name: 'Quân của bạn' })).toHaveCount(0);
  expect((await stateOf(page)).turn).toBe(1);
  await app.close();
});

test('V goes from one idle corps to the next, and stays where it is when all have orders', async () => {
  const { app, page } = await open();
  await withCorps(page);
  const shown = page.getByRole('region', { name: 'Quân đoàn', exact: true });
  for (const number of [1, 2, 3, 1]) {
    await page.keyboard.press('v');
    await expect(shown).toContainText(`Quân đoàn ${number}`);
  }
  await changeState(page, (s) => { for (const corps of s.corps) corps.order = { type: 'defend' }; });
  await page.keyboard.press('v');
  await expect(shown).toContainText('Quân đoàn 1');
  await app.close();
});

test('the digits open and close the lists and the own country', async () => {
  const { app, page } = await open();
  for (const [key, name] of [['5', 'Nước'], ['6', 'Quân của bạn'], ['8', 'Nhật ký']] as const) {
    const panel = page.getByRole('main').getByRole('region', { name, exact: true });
    await page.keyboard.press(key);
    await expect(panel).toBeVisible();
    await page.keyboard.press(key);
    await expect(panel).toHaveCount(0);
  }
  await expect(page.getByRole('navigation', { name: 'Danh sách' }).getByRole('button')).toHaveCount(2);
  const pressed = page.getByRole('group', { name: 'Kiểu bản đồ' }).getByRole('button', { pressed: true });
  await expect(pressed).toHaveAttribute('aria-label', 'Đất nước');
  for (const [key, name] of [['2', 'Ngoại giao'], ['3', 'Lính tuyển được'], ['4', 'Ổn định'], ['1', 'Đất nước']] as const) {
    await page.keyboard.press(key);
    await expect(pressed).toHaveAttribute('aria-label', name);
  }
  await app.close();
});

test('brackets zoom, plus and minus no longer do, C goes home', async () => {
  const { app, page } = await open();
  const zoom = async () => (await viewOf(page)).k;
  const start = await zoom();
  await page.keyboard.press('+');
  await page.keyboard.press('-');
  await page.keyboard.press('-');
  expect(await zoom()).toBe(start);
  await page.keyboard.press(']');
  await expect.poll(zoom).toBeGreaterThan(start);
  await page.keyboard.press('[');
  await expect.poll(zoom).toBeCloseTo(start);
  await page.keyboard.press(']');
  await page.keyboard.press('c');
  await expect.poll(zoom).toBeCloseTo(start);
  await app.close();
});

test('N ends the turn, and no key acts behind a question', async () => {
  const { app, page } = await open();
  await page.keyboard.press('n');
  await expect(page.getByText('Lượt 2', { exact: true })).toBeVisible();
  await settle(page);
  await button(page, 'Menu').click();
  for (const key of ['n', '6', 'v']) await page.keyboard.press(key);
  await settle(page);
  expect((await stateOf(page)).turn).toBe(2);
  await expect(page.getByRole('region', { name: 'Quân của bạn' })).toHaveCount(0);
  await app.close();
});
