import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { tinyPacks } from '../helpers/tinyPacks.ts';
import { changeState, clickMap, colorsAt, isClose, mapReady, openList, screenOf, setOverlayVisible, stateOf } from './helpers.ts';
import { launchApp, newUserData, openCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

const side = (page: Page) => page.getByRole('main');
const button = (page: Page, name: string | RegExp) => side(page).getByRole('button', { name, exact: typeof name === 'string' });
const country = (page: Page) => side(page).getByRole('region', { name: 'Nước', exact: true });
const question = (page: Page, name: string) => side(page).getByRole('alertdialog', { name });
const openOther = async (page: Page) => {
  const { x, y } = await screenOf(page, 'd');
  await clickMap(page, { x: x + 60, y: y + 60 });
  await button(page, /^Xem nước /).click();
};
const endTurn = async (page: Page) => {
  const { turn } = await stateOf(page);
  await button(page, 'Hết lượt').click();
  await expect.poll(async () => (await stateOf(page)).turn).toBe(turn + 1);
};
/** Pictures for a look by eye, in the smallest window there can be: SHOTS=<folder> npx playwright test vassals. */
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  const folder = path.resolve(process.env.SHOTS);
  mkdirSync(folder, { recursive: true });
  // Panels fade in.
  await page.evaluate(() => Promise.all(document.getAnimations().map((one) => one.finished)).then(() => undefined));
  await page.screenshot({ path: path.join(folder, `${name}.png`) });
};

const open = async (userData = newUserData()) => {
  const packs = { PACKS_DIR: await writePacks(tinyPacks()) };
  const started = await openCampaign(packs, userData);
  await started.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(960, 600));
  const errors: string[] = [];
  started.page.on('pageerror', (error) => errors.push(error.message));
  started.page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  return { ...started, packs, close: async () => { expect(errors).toEqual([]); await started.app.close(); } };
};

/** The other country is my ally, likes me and has no men; its land touches mine. */
const befriended = (page: Page) => changeState(page, (s) => {
  s.owner[2] = 1;
  s.alliances = [{ sides: [0, 1], until: 90 }];
  s.opinions = { '0-1': 100 };
  s.corps = s.corps.filter((corps) => corps.faction === 0);
  s.factions[0]!.money = 50_000;
  s.random = 1;
});

test('an ally becomes a vassal, is annexed over 8 turns, and its land is mine', async () => {
  const { page, close } = await open();
  await befriended(page);
  await openOther(page);
  await shot(page, 'dong-minh');
  await button(page, 'Mời làm chư hầu').click();
  await expect(question(page, 'Mời làm chư hầu')).toContainText('Chư hầu không tính là đã thắng');
  // Space answers nothing and ends no turn.
  const { turn } = await stateOf(page);
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);
  expect((await stateOf(page)).turn).toBe(turn);
  await page.keyboard.press('Escape');
  await expect(question(page, 'Mời làm chư hầu')).toHaveCount(0);
  await expect(country(page)).toBeVisible();
  await button(page, 'Mời làm chư hầu').click();
  await question(page, 'Mời làm chư hầu').getByRole('button', { name: 'Mời làm chư hầu' }).click();
  await expect.poll(async () => (await stateOf(page)).factions[1]!.lord).toBe(0);

  await expect(country(page).getByText(/^Chư hầu của bạn, cống /)).toBeVisible();
  await expect(button(page, 'Tuyên chiến')).toHaveCount(0);
  await shot(page, 'chu-hau');
  await button(page, 'Nhập đất').click();
  await expect(question(page, 'Nhập đất')).toContainText('trong 8 lượt');
  await shot(page, 'hoi-nhap-dat');
  await question(page, 'Nhập đất').getByRole('button', { name: 'Nhập đất' }).click();
  await expect(country(page).getByText(/^Đang nhập đất, còn 8 lượt/)).toBeVisible();
  const { perTurn } = (await stateOf(page)).annexations[0]!;
  await openList(page, 'Ngoại giao');
  await expect(side(page).getByRole('region', { name: 'Ngoại giao' })).toContainText('chư hầu của bạn, nhập đất còn 8 lượt');
  await shot(page, 'ngoai-giao');

  const change = async () => page.evaluate(() => {
    const { state } = (globalThis as unknown as { __e2e: { game: { state: { factions: { money: number }[] } } } }).__e2e.game;
    return state.factions[0]!.money;
  });
  const before = await change();
  await endTurn(page);
  // Income less wages is far from hiding a payment.
  expect(await change()).toBeLessThan(before + 2000 - perTurn);
  expect((await stateOf(page)).annexations[0]!.left).toBe(7);
  for (let i = 0; i < 7; i++) await endTurn(page);
  const state = await stateOf(page);
  expect([state.owner, state.annexations, state.factions[1]!.alive, state.outcome]).toEqual([[1, 1, 1, 1], [], false, 'won']);
  await page.getByRole('button', { name: 'Bỏ qua' }).click();
  await page.getByRole('button', { name: 'Xem bản đồ' }).click();
  await setOverlayVisible(page, false);
  await expect.poll(async () => { const { x, y } = await screenOf(page, 'd'); return isClose((await colorsAt(page, [{ x: x + 60, y: y + 60 }]))[0], '#cc2200'); }).toBe(true);
  await close();
});

test('a beaten country is made a vassal and gives land as well', async () => {
  const { page, close } = await open();
  await changeState(page, (s) => {
    const mine = { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0 };
    const theirs = { land: { 2: 2, 3: 12 }, capital: 3, landPoints: 14, men: 2000, killed: 2000 };
    s.owner[2] = 2;
    s.occupier[2] = 1;
    s.occupier[3] = 1;
    s.wars = [{ sides: [0, 1], since: 1, stakes: [mine, theirs] }];
    s.corps = s.corps.filter((corps) => corps.faction === 0);
    // So few men that the land each side holds decides who is stronger.
    for (const corps of s.corps) for (const unit of corps.units) unit.men = 10;
  });
  await openList(page, 'Chiến sự');
  await side(page).getByRole('region', { name: 'Chiến sự' }).getByRole('button', { name: 'Phe Xanh' }).click();
  await button(page, 'Đòi bồi thường').click();
  const table = side(page).getByRole('region', { name: 'Đòi bồi thường' });
  await table.getByRole('checkbox', { name: 'Bắt làm chư hầu' }).click();
  // All land goes back then, unless some of it is asked for.
  await expect(table).toContainText('Ký xong thì họ mạnh hơn bạn');
  await shot(page, 'se-manh-hon');
  await table.getByRole('checkbox', { name: 'Tỉnh C' }).click();
  await expect(table).not.toContainText('Ký xong thì họ mạnh hơn bạn');
  // The last province has to stay with it.
  await expect(table.getByRole('checkbox', { name: 'Tỉnh D' })).toBeDisabled();
  await shot(page, 'ban-hoa-binh');
  await button(page, 'Ký hòa bình').click();
  await expect(table).toHaveCount(0);
  const state = await stateOf(page);
  expect([state.factions[1]!.lord, state.owner, state.occupier, state.wars]).toEqual([0, [1, 1, 1, 2], [0, 0, 0, 0], []]);
  await openList(page, 'Nhật ký');
  await expect(side(page).getByRole('region', { name: 'Nhật ký' })).toContainText('làm chư hầu');
  await close();
});

test('a purchase goes on after the app was closed', async () => {
  const userData = newUserData();
  const { page, packs, close } = await open(userData);
  await befriended(page);
  await changeState(page, (s) => { s.alliances = []; s.factions[1]!.lord = 0; });
  await openOther(page);
  await button(page, 'Nhập đất').click();
  await question(page, 'Nhập đất').getByRole('button', { name: 'Nhập đất' }).click();
  await endTurn(page);
  await endTurn(page);
  const before = await stateOf(page);
  expect(before.annexations.map(({ left }) => left)).toEqual([6]);
  await close();

  const again = await launchApp(packs, userData);
  await again.page.getByRole('button', { name: /^Chơi tiếp/ }).click();
  await mapReady(again.page);
  expect(await stateOf(again.page)).toEqual(before);
  await openOther(again.page);
  await expect(country(again.page).getByText(/^Đang nhập đất, còn 6 lượt/)).toBeVisible();
  await button(again.page, 'Dừng nhập đất').click();
  await question(again.page, 'Dừng nhập đất').getByRole('button', { name: 'Dừng nhập đất' }).click();
  await expect(country(again.page).getByText(/^Đang nhập đất/)).toHaveCount(0);
  expect((await stateOf(again.page)).annexations).toEqual([]);
  await again.app.close();
});
