import { expect, test, type Page } from '@playwright/test';
import type { Command } from '../../src/core/commands.ts';
import { tinyPacks } from '../helpers/tinyPacks.ts';
import { cardsOf, changeState, clickMap, closeStops, colorsAt, isClose, stateOf, worldToPage, type E2EHook } from './helpers.ts';
import { openCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

/** A place on the arrow from a to c that neither the symbol of a nor the card of the corps covers. */
const ARROW: [number, number] = [5, 7.8];

const dispatch = (page: Page, command: Command) =>
  page.evaluate((given) => (globalThis as unknown as { __e2e: E2EHook }).__e2e.game.dispatch(given), command);

test('an order becomes an arrow over the border, and goes away with the order', async () => {
  const { app, page } = await openCampaign({ PACKS_DIR: await writePacks(tinyPacks()) });
  await changeState(page, (s) => { s.corps[0]!.at = 0; });
  // On the way from the middle of a to the middle of c, before the card that stands half way.
  const way = await worldToPage(page, ...ARROW);
  const isBlue = async () => isClose((await colorsAt(page, [way]))[0], '#1261b5', 6);
  expect(await isBlue()).toBe(false);
  expect(await dispatch(page, { type: 'order', corps: 1, order: { type: 'attack', to: 2 } })).toBeNull();
  await expect.poll(isBlue).toBe(true);
  await dispatch(page, { type: 'clearOrder', corps: 1 });
  await expect.poll(isBlue).toBe(false);
  await app.close();
});

const open = async () => openCampaign({ PACKS_DIR: await writePacks(tinyPacks()) });
const side = (page: Page) => page.getByRole('main');
/** The panel of the chosen corps; the list of all corps tells the orders again. */
const corpsPanel = (page: Page) => side(page).getByRole('region', { name: 'Quân đoàn', exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** Corners that neither cards, symbols nor the order bar cover. */
const CORNER: Record<string, [number, number]> = { b: [18, 8], c: [2, 12], d: [18, 12] };
const clickProvince = async (page: Page, id: string) => {
  await clickMap(page, await worldToPage(page, ...CORNER[id]!));
};
const clickCard = async (page: Page, province: number) => {
  await expect.poll(async () => (await cardsOf(page)).some((card) => card.province === province && card.corps !== null)).toBe(true);
  const card = (await cardsOf(page)).find((one) => one.province === province && one.corps !== null)!;
  const box = await page.evaluate(() => { const { left, top } = document.querySelector('canvas')!.getBoundingClientRect(); return { left, top }; });
  await clickMap(page, { x: box.left + card.cx, y: box.top + card.cy });
};
/** One corps of mine, in the given province. */
const alone = (page: Page, at: number) => changeState(page, (s, place) => {
  s.corps = [{ ...s.corps[0]!, at: place, units: [{ ...s.corps[0]!.units[0]!, men: 5000 }] }];
}, at);

test('a corps is sent by clicking its card, an order and a province, and goes there', async () => {
  const { app, page } = await open();
  await alone(page, 0);
  // Engines only fire, all others only attack.
  await changeState(page, (s) => { s.corps[0]!.engines = 2; });
  await clickCard(page, 0);
  await expect(side(page).getByRole('heading', { name: 'Quân đoàn 1' })).toBeVisible();
  await expect(button(page, 'Bắn phá tường')).toBeVisible();
  await expect(button(page, 'Tiến công')).toHaveCount(0);
  await changeState(page, (s) => { s.corps[0]!.engines = 0; });
  await expect(button(page, 'Bắn phá tường')).toHaveCount(0);
  await button(page, 'Tiến công').click();
  // Own land is not a target: nothing happens.
  await clickProvince(page, 'b');
  expect((await stateOf(page)).corps[0]?.order).toBeNull();
  await expect(button(page, 'Tiến công')).toHaveAttribute('aria-pressed', 'true');
  await clickProvince(page, 'c');
  await expect(corpsPanel(page).getByText('Tiến công Tỉnh C, tới nơi trong lượt này')).toBeVisible();
  await expect(side(page).getByText(/^Sức ta\/địch khoảng \d+,\d$/)).toBeVisible();
  await expect.poll(async () => isClose((await colorsAt(page, [await worldToPage(page, ...ARROW)]))[0], '#1261b5', 6)).toBe(true);
  await button(page, 'Hết lượt').click();
  await expect(page.getByText('Lượt 2', { exact: true })).toBeVisible();
  expect((await stateOf(page)).corps.find(({ id }) => id === 1)?.at).toBe(2);
  await app.close();
});

test('provinces an order can go to are pointed out, Escape gives the order up', async () => {
  const { app, page } = await open();
  await alone(page, 0);
  await clickCard(page, 0);
  const plain = await worldToPage(page, ...CORNER.c!);
  const [before] = await colorsAt(page, [plain]);
  await button(page, 'Tiến công').click();
  await expect(page.getByRole('status')).toContainText('Chọn một tỉnh được tô đỏ');
  const redness = async () => { const [color] = await colorsAt(page, [plain]); return (color?.[0] ?? 0) - (color?.[1] ?? 0); };
  await expect.poll(redness).toBeGreaterThan(40);
  await page.keyboard.press('Escape');
  await expect(button(page, 'Tiến công')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => (await colorsAt(page, [plain]))[0]).toEqual(before);
  await expect(side(page).getByRole('heading', { name: 'Quân đoàn 1' })).toBeVisible();
  await app.close();
});

test('attacking a country at peace asks first', async () => {
  const { app, page } = await open();
  await changeState(page, (s) => {
    s.owner[2] = 1;
    s.garrison[2] = 0;
    s.corps = [{ ...s.corps[0]!, at: 2 }];
  });
  await clickCard(page, 2);
  await button(page, 'Tiến công').click();
  await clickProvince(page, 'd');
  const question = side(page).getByRole('alertdialog', { name: 'Tuyên chiến' });
  await expect(question).toContainText('Tuyên chiến với Phe Xanh?');
  await expect(question).toContainText('Đây là cuộc chiến vô lý');
  await question.getByRole('button', { name: 'Thôi' }).click();
  await expect(question).toHaveCount(0);
  expect((await stateOf(page)).wars).toEqual([]);
  await clickProvince(page, 'd');
  await question.getByRole('button', { name: 'Tuyên chiến' }).click();
  await expect(question).toHaveCount(0);
  const state = await stateOf(page);
  expect([state.wars[0]?.sides, state.corps[0]?.order]).toEqual([[0, 1], { type: 'attack', to: 3 }]);
  await app.close();
});

test('corps are split, merged and told to defend', async () => {
  const { app, page } = await open();
  await alone(page, 0);
  await clickCard(page, 0);
  await button(page, 'Tách đôi').click();
  await expect.poll(async () => (await stateOf(page)).corps.length).toBe(2);
  await button(page, 'Gộp').click();
  await button(page, 'Gộp vào quân đoàn 2').click();
  await expect(corpsPanel(page).getByText('Gộp vào quân đoàn 2', { exact: true })).toBeVisible();
  await button(page, 'Phòng thủ').click();
  await expect(button(page, 'Phòng thủ')).toBeDisabled();
  await button(page, 'Hủy lệnh').click();
  await expect(corpsPanel(page).getByText('Chưa có lệnh')).toBeVisible();
  await app.close();
});

test('a refused command says why, and a corps that dies closes its panel', async () => {
  const { app, page } = await open();
  await changeState(page, (s) => { s.corps = [{ ...s.corps[0]!, at: 0, units: [{ ...s.corps[0]!.units[0]!, men: 1 }] }]; });
  await clickCard(page, 0);
  // It has no engines.
  await expect(button(page, 'Bắn phá tường')).toHaveCount(0);
  await button(page, 'Tách đôi').click();
  await expect(side(page).getByRole('alert')).toHaveText('Quân đoàn quá ít người để tách đôi.');
  // Without any land left it starves, down to the last man.
  await changeState(page, (s) => { s.corps[0]!.units[0]!.men = 1; s.occupier = s.occupier.map(() => 2); });
  await button(page, 'Hết lượt').click();
  await expect(page.getByText('Lượt 2', { exact: true })).toBeVisible();
  await expect(page.getByRole('alertdialog', { name: 'Một quân đoàn đã tan rã ở Tỉnh A' })).toBeVisible();
  await closeStops(page);
  await expect(side(page).getByRole('heading', { name: 'Quân đoàn 1' })).toHaveCount(0);
  await expect(side(page).getByRole('heading', { name: 'Tỉnh A' })).toBeVisible();
  await app.close();
});

/** Two corps of mine in a and one in b, and a war with the country that holds d. */
const three = (page: Page) => changeState(page, (s) => {
  const corps = (id: number, at: number, men: number) => ({ ...s.corps[0]!, id, number: id, at, order: null, units: [{ ...s.corps[0]!.units[0]!, men }] });
  s.corps = [corps(1, 0, 5000), corps(2, 0, 4000), corps(3, 1, 3000)];
  s.nextCorpsId = 4;
});
const cardOf = async (page: Page, corps: number) => {
  await expect.poll(async () => (await cardsOf(page)).some((card) => card.corps === corps)).toBe(true);
  const card = (await cardsOf(page)).find((one) => one.corps === corps)!;
  const { x, y } = (await page.locator('.stage').boundingBox())!;
  return { x: x + card.cx, y: y + card.cy };
};
const COMMAND = process.platform === 'darwin' ? 'Meta' : 'Control';

test('several corps are picked with a box or with Cmd and a click, and take orders together', async () => {
  const { app, page } = await open();
  await three(page);
  const [one, two, away] = [await cardOf(page, 1), await cardOf(page, 2), await cardOf(page, 3)];
  const xs = [one.x, two.x, away.x];
  const ys = [one.y, two.y, away.y];
  await page.mouse.move(Math.max(...xs) + 12, Math.max(...ys) + 12);
  await page.mouse.down();
  await page.mouse.move(Math.min(...xs) - 12, Math.min(...ys) - 12, { steps: 6 });
  await page.mouse.up();
  await expect(side(page).getByRole('heading', { name: '3 quân đoàn', exact: true })).toBeVisible();
  // Corps in two provinces can neither merge nor split.
  await expect(button(page, 'Gộp')).toBeDisabled();
  await expect(button(page, 'Tách đôi')).toBeDisabled();
  await button(page, 'Phòng thủ').click();
  await expect.poll(async () => (await stateOf(page)).corps.map(({ order }) => order?.type)).toEqual(['defend', 'defend', 'defend']);

  await page.keyboard.down(COMMAND);
  await clickMap(page, await cardOf(page, 3));
  await page.keyboard.up(COMMAND);
  await expect(side(page).getByRole('heading', { name: '2 quân đoàn', exact: true })).toBeVisible();
  await button(page, 'Tiến công').click();
  await clickProvince(page, 'c');
  await expect.poll(async () => (await stateOf(page)).corps.map(({ order }) => order)).toEqual([{ type: 'attack', to: 2 }, { type: 'attack', to: 2 }, { type: 'defend' }]);
  await button(page, 'Gộp').click();
  await expect.poll(async () => (await stateOf(page)).corps.map(({ order }) => order)).toEqual([{ type: 'defend' }, { type: 'merge', into: 1 }, { type: 'defend' }]);
  await button(page, 'Hết lượt').click();
  await expect(page.getByText('Lượt 2', { exact: true })).toBeVisible();
  expect((await stateOf(page)).corps.filter(({ faction }) => faction === 0).map(({ id }) => id)).toEqual([1, 3]);
  await app.close();
});

test('a group asks once before a war, and says who could not take the order', async () => {
  const { app, page } = await open();
  await three(page);
  await changeState(page, (s) => {
    s.owner[2] = 1;
    s.garrison[2] = 0;
    s.corps[2]!.engaged = true;
    s.corps[2]!.order = { type: 'attack', to: 3 };
  });
  await clickCard(page, 1);
  await page.keyboard.down(COMMAND);
  for (const id of [1, 2]) await clickMap(page, await cardOf(page, id));
  await page.keyboard.up(COMMAND);
  await button(page, 'Tiến công').click();
  await clickProvince(page, 'd');
  const question = side(page).getByRole('alertdialog', { name: 'Tuyên chiến' });
  await question.getByRole('button', { name: 'Tuyên chiến' }).click();
  await expect(question).toHaveCount(0);
  const state = await stateOf(page);
  expect([state.wars.length, state.corps[0]?.order, state.corps[1]?.order]).toEqual([1, { type: 'attack', to: 3 }, { type: 'attack', to: 3 }]);
  await expect(side(page).getByRole('alert')).toHaveText('1 quân đoàn không nhận được lệnh. Quân đoàn đang giao chiến nên chưa đổi lệnh được.');
  await app.close();
});
