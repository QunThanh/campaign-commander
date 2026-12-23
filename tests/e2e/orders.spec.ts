import { expect, test, type Page } from '@playwright/test';
import type { Command } from '../../src/core/commands.ts';
import { tinyPacks } from '../helpers/tinyPacks.ts';
import { cardsOf, changeState, colorsAt, isClose, stateOf, worldToPage, type E2EHook } from './helpers.ts';
import { openCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

const dispatch = (page: Page, command: Command) =>
  page.evaluate((given) => (globalThis as unknown as { __e2e: E2EHook }).__e2e.game.dispatch(given), command);

test('an order becomes an arrow over the border, and goes away with the order', async () => {
  const { app, page } = await openCampaign({ PACKS_DIR: await writePacks(tinyPacks()) });
  await changeState(page, (s) => { s.corps[0]!.at = 0; });
  // Half way from the middle of a to the middle of c, where the two provinces meet.
  const middle = await worldToPage(page, 5, 10);
  const isBlue = async () => isClose((await colorsAt(page, [middle]))[0], '#1261b5', 6);
  expect(await isBlue()).toBe(false);
  expect(await dispatch(page, { type: 'order', corps: 1, order: { type: 'attack', to: 2 } })).toBeNull();
  await expect.poll(isBlue).toBe(true);
  await dispatch(page, { type: 'clearOrder', corps: 1 });
  await expect.poll(isBlue).toBe(false);
  await app.close();
});

const open = async () => openCampaign({ PACKS_DIR: await writePacks(tinyPacks()) });
const side = (page: Page) => page.getByRole('complementary');
/** The panel of the chosen corps; the list of all corps tells the orders again. */
const corpsPanel = (page: Page) => side(page).getByRole('region', { name: 'Quân đoàn', exact: true });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** Corners that neither cards, symbols nor the order bar cover. */
const CORNER: Record<string, [number, number]> = { b: [18, 8], c: [2, 12], d: [18, 12] };
const clickProvince = async (page: Page, id: string) => {
  const { x, y } = await worldToPage(page, ...CORNER[id]!);
  await page.mouse.click(x, y);
};
const clickCard = async (page: Page, province: number) => {
  await expect.poll(async () => (await cardsOf(page)).some((card) => card.province === province && card.corps !== null)).toBe(true);
  const card = (await cardsOf(page)).find((one) => one.province === province && one.corps !== null)!;
  const box = await page.evaluate(() => { const { left, top } = document.querySelector('canvas')!.getBoundingClientRect(); return { left, top }; });
  await page.mouse.click(box.left + card.cx, box.top + card.cy);
};
/** One corps of mine, in the given province. */
const alone = (page: Page, at: number) => changeState(page, (s, place) => {
  s.corps = [{ ...s.corps[0]!, at: place, units: [{ ...s.corps[0]!.units[0]!, men: 5000 }] }];
}, at);

test('a corps is sent by clicking its card, an order and a province, and goes there', async () => {
  const { app, page } = await open();
  await alone(page, 0);
  await clickCard(page, 0);
  await expect(side(page).getByRole('heading', { name: 'Quân đoàn 1' })).toBeVisible();
  await expect(button(page, 'Bắn phá tường')).toBeVisible();
  await button(page, 'Tiến công').click();
  // Own land is not a target: nothing happens.
  await clickProvince(page, 'b');
  expect((await stateOf(page)).corps[0]?.order).toBeNull();
  await expect(button(page, 'Tiến công')).toHaveAttribute('aria-pressed', 'true');
  await clickProvince(page, 'c');
  await expect(corpsPanel(page).getByText('Tiến công Tỉnh C, tới nơi trong lượt này')).toBeVisible();
  await expect(side(page).getByText(/^Sức ta\/địch khoảng \d+,\d$/)).toBeVisible();
  await expect.poll(async () => isClose((await colorsAt(page, [await worldToPage(page, 5, 10)]))[0], '#1261b5', 6)).toBe(true);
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
  await expect(question).toContainText('Tuyên chiến với Phe Xanh? Đây là cuộc chiến vô lý');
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
  await changeState(page, (s) => { s.corps = [{ ...s.corps[0]!, at: 0, units: [{ ...s.corps[0]!.units[0]!, men: 400 }] }]; });
  await clickCard(page, 0);
  // Too few men to work the engines.
  await expect(button(page, 'Bắn phá tường')).toHaveCount(0);
  await button(page, 'Tách đôi').click();
  await expect(side(page).getByRole('alert')).toHaveText('Quân đoàn quá ít người để tách đôi.');
  await changeState(page, (s) => { s.corps[0]!.units[0]!.men = 200; s.recruits = s.recruits.map(() => 0); s.people = s.people.map(() => 0); });
  await button(page, 'Hết lượt').click();
  await expect(page.getByText('Lượt 2', { exact: true })).toBeVisible();
  await expect(side(page).getByRole('heading', { name: 'Quân đoàn 1' })).toHaveCount(0);
  await expect(side(page).getByRole('heading', { name: 'Tỉnh A' })).toBeVisible();
  await app.close();
});
