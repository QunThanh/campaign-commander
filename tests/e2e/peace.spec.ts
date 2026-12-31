import { expect, test, type Page } from '@playwright/test';
import { random } from '../../src/core/random.ts';
import type { GameState } from '../../src/core/state.ts';
import { tinyPacks } from '../helpers/tinyPacks.ts';
import { changeState, clickMap, colorsAt, isClose, openList, screenOf, setOverlayVisible, stateOf, stopReady } from './helpers.ts';
import { openCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

const side = (page: Page) => page.getByRole('main');
const button = (page: Page, name: string | RegExp) => side(page).getByRole('button', { name, exact: typeof name === 'string' });
const pickProvince = async (page: Page, id: string) => { const { x, y } = await screenOf(page, id); await clickMap(page, { x: x + 60, y: y + 60 }); };

/** Fails the test when the page reports an error. */
const open = async () => {
  const started = await openCampaign({ PACKS_DIR: await writePacks(tinyPacks()) });
  const errors: string[] = [];
  started.page.on('pageerror', (error) => errors.push(error.message));
  started.page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  return { ...started, close: async () => { expect(errors).toEqual([]); await started.app.close(); } };
};

/** I hold both provinces of the other country, c and d, but own neither. */
const winning = (page: Page) => changeState(page, (s) => {
  const mine = { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0 };
  const theirs = { land: { 2: 2, 3: 12 }, capital: 3, landPoints: 14, men: 2000, killed: 2000 };
  s.owner[2] = 2;
  s.occupier[2] = 1;
  s.occupier[3] = 1;
  s.wars = [{ sides: [0, 1], since: 1, stakes: [mine, theirs] }];
  s.corps = s.corps.filter((corps) => corps.faction === 0);
});

test('peace is signed for land picked on the map', async () => {
  const { page, close } = await open();
  await winning(page);
  await openList(page, 'Chiến sự');
  await side(page).getByRole('region', { name: 'Chiến sự' }).getByRole('button', { name: 'Phe Xanh' }).click();
  await button(page, 'Ra điều kiện').click();
  const table = side(page).getByRole('region', { name: 'Ra điều kiện' });
  await expect(table.getByText('Đất đang chiếm mà không đòi sẽ phải trả lại.')).toBeVisible();
  // The far one is not connected to my land until the near one is taken.
  await expect(table.getByRole('checkbox', { name: 'Tỉnh D' })).toBeDisabled();
  await pickProvince(page, 'c');
  await expect(table.getByRole('checkbox', { name: 'Tỉnh C' })).toBeChecked();
  await expect(table.getByRole('checkbox', { name: 'Tỉnh D' })).toBeEnabled();
  // A tick in the list leaves the keys of the map working.
  await table.getByRole('checkbox', { name: 'Tỉnh D' }).click();
  await page.keyboard.press('Escape');
  await expect(table).toHaveCount(0);
  await button(page, 'Ra điều kiện').click();
  await table.getByRole('checkbox', { name: 'Tỉnh C' }).click();
  await table.getByRole('spinbutton', { name: /quân/ }).fill('100');
  await expect(table.getByText('Số quân đòi quá ít hoặc nhiều hơn số họ có.')).toBeVisible();
  await expect(button(page, 'Ký hòa bình')).toBeDisabled();
  await table.getByRole('spinbutton', { name: /quân/ }).fill('0');
  // The other country has 1,500, and what is left of the points buys less.
  const money = table.getByRole('spinbutton', { name: /tiền/ });
  await expect(table.getByText('Họ có 1.500 tiền')).toBeVisible();
  await money.fill('1501');
  await expect(table.getByText('Bên trả không có đủ tiền.')).toBeVisible();
  await money.fill('-5');
  await expect(table.getByText('Số tiền phải là số nguyên, từ 0 trở lên.')).toBeVisible();
  await money.fill('300');
  await button(page, 'Ký hòa bình').click();
  await expect(table).toHaveCount(0);
  await openList(page, 'Nhật ký');
  await expect(side(page).getByText('Bạn thắng Phe Xanh và ký hòa bình, nhận Tỉnh C và 300 tiền.')).toBeVisible();
  const state = await stateOf(page);
  expect(state.factions.map(({ money: left }) => left)).toEqual([1800, 1200]);
  expect([state.owner, state.occupier, state.wars, state.truces]).toEqual([[1, 1, 1, 2], [0, 0, 0, 0], [], [{ sides: [0, 1], until: 11 }]]);
  await setOverlayVisible(page, false);
  await expect.poll(async () => { const { x, y } = await screenOf(page, 'c'); return isClose((await colorsAt(page, [{ x: x + 60, y: y + 60 }]))[0], '#cc2200'); }).toBe(true);
  await close();
});

test('a ceasefire that is offered can be taken', async () => {
  const { page, close } = await open();
  await winning(page);
  await changeState(page, (s) => { s.peaceOffers = [{ from: 1, terms: null }]; });
  const offer = page.getByRole('alertdialog', { name: 'Phe Xanh xin hòa trắng' });
  await stopReady(page);
  await offer.getByRole('button', { name: 'Đồng ý hòa trắng' }).click();
  await expect(offer).toHaveCount(0);
  expect((await stateOf(page)).wars).toEqual([]);
  await openList(page, 'Nhật ký');
  // All their land was taken, so they pay whatever they have.
  await expect(side(page).getByText(/đã ký hòa trắng, Phe Xanh trả 1\.500 tiền\./)).toBeVisible();
  await close();
});

/** I hold c, they hold b, and nobody has won yet. */
const undecided = (page: Page, more: { peaceOffers?: unknown[]; random?: number } = {}) => changeState(page, (s, extra) => {
  const stake = (land: Record<number, number>, capital: number) => ({ land, capital, landPoints: Object.values(land).reduce((sum, one) => sum + one, 0), men: 5000, killed: 0 });
  s.owner[1] = 1;
  s.owner[2] = s.owner[3] = 2;
  s.occupier = [0, 2, 1, 0];
  s.wars = [{ sides: [0, 1], since: 1, stakes: [stake({ 0: 12, 1: 2 }, 0), stake({ 2: 2, 3: 12 }, 3)] }];
  Object.assign(s, extra);
}, more);

test('a peace is negotiated before the war is won', async () => {
  const { page, close } = await open();
  // A roll of the dice that any chance passes.
  let seed = 0;
  while (random({ random: seed } as GameState) >= 0.05) seed++;
  await undecided(page, { random: seed });
  await openList(page, 'Chiến sự');
  await side(page).getByRole('region', { name: 'Chiến sự' }).getByRole('button', { name: 'Phe Xanh' }).click();
  await expect(button(page, 'Ra điều kiện')).toHaveCount(0);
  await button(page, 'Hòa đàm phán').click();
  const table = side(page).getByRole('region', { name: 'Hòa đàm phán' });
  await expect(table.getByRole('group', { name: 'Mình đòi' }).getByRole('checkbox')).toHaveCount(1);
  await expect(table.getByRole('group', { name: 'Mình đưa' }).getByRole('checkbox', { name: 'Tỉnh B' })).toBeVisible();
  await pickProvince(page, 'c');
  await expect(table.getByRole('checkbox', { name: 'Tỉnh C' })).toBeChecked();
  // Land nobody has taken cannot be talked about.
  await pickProvince(page, 'd');
  await table.getByRole('spinbutton', { name: /Đưa tiền/ }).fill('9999999');
  await expect(table.getByText('Bên trả không có đủ tiền.')).toBeVisible();
  await expect(button(page, 'Đề nghị')).toBeDisabled();
  await table.getByRole('spinbutton', { name: /Đưa tiền/ }).fill('300');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/hoa-dam-phan.png` });
  // Everything can be reached in the smallest window.
  const offer = button(page, 'Đề nghị');
  const { y, height } = (await offer.boundingBox())!;
  expect(y + height).toBeLessThanOrEqual(await page.evaluate(() => innerHeight));
  await offer.click();
  await expect(table).toHaveCount(0);
  await expect(page.getByRole('alertdialog', { name: 'Phe Xanh ký hòa với bạn' })).toBeVisible();
  const { owner, occupier, wars } = await stateOf(page);
  expect([owner, occupier, wars]).toEqual([[1, 1, 1, 2], [0, 0, 0, 0], []]);
  await setOverlayVisible(page, false);
  await close();
});

test('the other side asks for land, and gets it when the player agrees', async () => {
  const { page, close } = await open();
  await undecided(page, { peaceOffers: [{ from: 1, terms: { take: [1], give: [], money: 0 } }] });
  const offer = page.getByRole('alertdialog', { name: 'Phe Xanh muốn đàm phán hòa' });
  await expect(offer).toContainText('Họ muốn: Tỉnh B. Bạn được: không gì cả.');
  await stopReady(page);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ho-de-nghi.png` });
  await offer.getByRole('button', { name: /^Đồng ý/ }).click();
  await expect(offer).toHaveCount(0);
  const { owner, occupier, wars } = await stateOf(page);
  expect([owner, occupier, wars]).toEqual([[1, 2, 2, 2], [0, 0, 0, 0], []]);
  await close();
});

test('relations are worked on, and a war starts from the panel of a country', async () => {
  const { page, close } = await open();
  await pickProvince(page, 'd');
  await button(page, /^Xem nước /).click();
  const panel = side(page).getByRole('region', { name: 'Nước', exact: true });
  await expect(panel.getByRole('meter', { name: 'Thân thiện với bạn' })).toHaveAttribute('aria-valuetext', '10, Bình thường');
  await expect(button(page, 'Liên minh')).toBeDisabled();
  await expect(panel.getByText('Hai bên chưa đủ thân thiện.')).toBeVisible();
  await button(page, 'Cải thiện').click();
  await expect(panel.getByText('Đang cải thiện quan hệ, còn 30 lượt.')).toBeVisible();
  await button(page, 'Hết lượt').click();
  await expect(panel.getByRole('meter')).toHaveAttribute('aria-valuenow', '12');
  await button(page, 'Dừng').click();
  await button(page, 'Tuyên chiến').click();
  await side(page).getByRole('alertdialog').getByRole('button', { name: 'Tuyên chiến' }).click();
  // Too early to demand anything, so terms are talked about.
  await expect(button(page, 'Ra điều kiện')).toHaveCount(0);
  await expect(button(page, 'Hòa đàm phán')).toBeEnabled();
  await openList(page, 'Chiến sự');
  await expect(side(page).getByRole('region', { name: 'Chiến sự' })).toContainText('Phe Xanh');
  await close();
});

test('the panel of a country closes at once, even while it asks about a war', async () => {
  const { page, close } = await open();
  await pickProvince(page, 'd');
  await button(page, /^Xem nước /).click();
  await button(page, 'Tuyên chiến').click();
  await expect(side(page).getByRole('alertdialog')).toBeVisible();
  await button(page, 'Đóng').click();
  await expect(side(page).getByRole('region', { name: 'Nước', exact: true })).toHaveCount(0);
  await expect(side(page).getByRole('alertdialog')).toHaveCount(0);
  await close();
});

test('an alliance is left only after a question', async () => {
  const { page, close } = await open();
  await changeState(page, (s) => { s.alliances = [{ sides: [0, 1], until: 30, since: 1 }]; });
  await pickProvince(page, 'd');
  await button(page, /^Xem nước /).click();
  await button(page, 'Hủy liên minh').click();
  const question = side(page).getByRole('alertdialog', { name: 'Hủy liên minh' });
  await expect(question).toBeVisible();
  const { turn } = await stateOf(page);
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);
  expect((await stateOf(page)).turn).toBe(turn);
  await question.getByRole('button', { name: 'Thôi' }).click();
  expect((await stateOf(page)).alliances).toHaveLength(1);
  await button(page, 'Hủy liên minh').click();
  await question.getByRole('button', { name: 'Hủy liên minh' }).click();
  await expect.poll(async () => (await stateOf(page)).alliances).toEqual([]);
  await close();
});

test('the panel of a country closes when the country is gone', async () => {
  const { page, close } = await open();
  await pickProvince(page, 'd');
  await button(page, /^Xem nước /).click();
  await expect(side(page).getByRole('region', { name: 'Nước', exact: true })).toBeVisible();
  await changeState(page, (s) => { s.factions[1]!.alive = false; s.owner[3] = 1; s.corps = s.corps.filter((corps) => corps.faction === 0); });
  await expect(side(page).getByRole('region', { name: 'Nước', exact: true })).toHaveCount(0);
  await expect(side(page).getByRole('heading', { name: 'Tỉnh D' })).toBeVisible();
  await close();
});
