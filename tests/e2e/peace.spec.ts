import { expect, test, type Page } from '@playwright/test';
import { tinyPacks } from '../helpers/tinyPacks.ts';
import { changeState, clickMap, colorsAt, isClose, openList, screenOf, setOverlayVisible, stateOf } from './helpers.ts';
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
  await button(page, 'Đòi bồi thường').click();
  const table = side(page).getByRole('region', { name: 'Đòi bồi thường' });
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
  await button(page, 'Đòi bồi thường').click();
  await table.getByRole('checkbox', { name: 'Tỉnh C' }).click();
  await table.getByRole('spinbutton', { name: /quân/ }).fill('100');
  await expect(table.getByText('Số quân đòi quá ít hoặc nhiều hơn số họ có.')).toBeVisible();
  await expect(button(page, 'Ký hòa bình')).toBeDisabled();
  await table.getByRole('spinbutton', { name: /quân/ }).fill('0');
  // The other country has 1,500, and what is left of the points buys less.
  const money = table.getByRole('spinbutton', { name: /tiền/ });
  await expect(table.getByText('Họ có 1.500 tiền')).toBeVisible();
  await money.fill('1501');
  await expect(table.getByText('Số tiền đòi nhiều hơn số họ có.')).toBeVisible();
  await money.fill('-5');
  await expect(table.getByText('Số tiền đòi phải là số nguyên, từ 0 trở lên.')).toBeVisible();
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
  await changeState(page, (s) => { s.ceasefireOffers = [1]; });
  const offer = side(page).getByRole('region', { name: 'Lời xin ngưng chiến' });
  await expect(offer).toContainText('Không trả lời là từ chối.');
  await offer.getByRole('button', { name: 'Nhận' }).click();
  await expect(offer).toHaveCount(0);
  expect((await stateOf(page)).wars).toEqual([]);
  await openList(page, 'Nhật ký');
  await expect(side(page).getByText('Phe Xanh và bạn đã ngưng chiến.').or(side(page).getByText('Bạn và Phe Xanh đã ngưng chiến.'))).toBeVisible();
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
  await expect(button(page, 'Đòi bồi thường')).toBeDisabled();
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
  await changeState(page, (s) => { s.alliances = [{ sides: [0, 1], until: 30 }]; });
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
