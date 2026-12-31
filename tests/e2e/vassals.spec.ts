import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { tinyPacks } from '../helpers/tinyPacks.ts';
import { changeState, clickMap, closeStops, colorsAt, isClose, mapReady, openList, openWar, screenOf, setOverlayVisible, stateOf, stopReady } from './helpers.ts';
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
  await page.evaluate(() => Promise.all(document.getAnimations().filter((one) => Number.isFinite(one.effect?.getComputedTiming().endTime)).map((one) => one.finished.catch(() => undefined))).then(() => undefined));
  await page.screenshot({ path: path.join(folder, `${name}.png`) });
};

const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 68"><rect width="80" height="68" fill="#CLOTH"/></svg>';
const open = async (userData = newUserData()) => {
  const files = tinyPacks();
  for (const scene of ['vote', 'sworn']) files[`symbols/kieu-mot/events/${scene}.svg`] = PICTURE;
  const packs = { PACKS_DIR: await writePacks(files) };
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
  s.alliances = [{ sides: [0, 1], until: 90, since: -99 }];
  s.opinions = { '0-1': 100 };
  s.corps = s.corps.filter((corps) => corps.faction === 0);
  s.factions[0]!.money = 50_000;
  s.random = 1;
});

/** A vassal for long enough, with C and D; both would vote no, and something can be built in each. */
const readyToAnnex = (page: Page) => changeState(page, (s) => {
  s.alliances = [];
  s.factions[1]!.lord = 0;
  s.factions[1]!.sworn = 0;
  s.owner[2] = 2;
  s.consents = [{ by: 0, of: 1 }];
  s.history = { ...s.history, first: [...s.owner], changes: [] };
  s.buildings[2] = [];
  s.buildings[3] = [];
});
const table = (page: Page) => side(page).getByRole('region', { name: 'Chọn tỉnh để nhập' });
const popup = (page: Page) => page.locator('.event');

test('an ally becomes a vassal, its provinces are asked for, and a purchase is paid turn by turn', async () => {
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
  await expect(page.getByRole('alertdialog', { name: 'Phe Xanh nhận làm chư hầu', exact: true })).toBeVisible();
  await expect(popup(page).locator('.picture img')).toBeVisible();
  await expect(popup(page)).toContainText('Hỏi nhập đất đượcsau 5 lượt');
  // A low window cuts the picture off at the top, but not the head of the lord, 170 of 680 from there.
  const cutOff = await popup(page).locator('.picture img').evaluate((img) => {
    const { offsetWidth: w, offsetHeight: h } = img as HTMLElement;
    const drawn = Math.max(h, (w * 680) / 1600);
    return ((drawn - h) * parseFloat(getComputedStyle(img).objectPosition.split(' ')[1]!)) / 100 / drawn * 680;
  });
  expect(cutOff).toBeLessThan(175);
  await stopReady(page);
  await shot(page, 'co-chu-hau');
  await popup(page).getByRole('button', { name: 'Xem nước này' }).click();
  await expect(popup(page)).toHaveCount(0);
  await expect(country(page).getByText(/^Chư hầu của bạn, cống /)).toBeVisible();
  await expect(button(page, 'Tuyên chiến')).toHaveCount(0);
  await expect(button(page, 'Nhập đất')).toBeDisabled();
  await shot(page, 'chu-hau');

  await readyToAnnex(page);
  await button(page, 'Nhập đất').click();
  await expect(table(page).getByRole('checkbox')).toHaveCount(2);
  await expect(table(page)).toContainText('Tiền không hoàn, kể cả khi tỉnh không thuận.');
  await expect(table(page)).toContainText('Đã đồng ý, không phải hỏi lại');
  await table(page).getByRole('button', { name: /^Tỉnh D thuận/ }).click();
  await expect(table(page)).toContainText('Là kinh đô của họ');
  await shot(page, 'chon-tinh');
  await table(page).getByRole('checkbox', { name: /Tỉnh C/ }).click();
  await table(page).getByRole('checkbox', { name: /Tỉnh D/ }).click();
  await expect(button(page, 'Hỏi nhập đất')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(table(page)).toHaveCount(0);
  await button(page, 'Nhập đất').click();
  await button(page, 'Hỏi nhập đất').click();
  await expect(table(page)).toHaveCount(0);
  await expect(country(page).getByText(/^Đang nhập đất, còn 5 lượt/)).toBeVisible();
  const { perTurn, prices } = (await stateOf(page)).annexations[0]!;
  expect(Object.keys(prices)).toEqual(['2', '3']);
  await openList(page, 'Ngoại giao');
  await expect(side(page).getByRole('region', { name: 'Ngoại giao' })).toContainText('chư hầu của bạn, nhập đất còn 5 lượt');
  await shot(page, 'ngoai-giao');
  const before = (await stateOf(page)).factions[0]!.money;
  await endTurn(page);
  const after = await stateOf(page);
  // Income less wages is far from hiding a payment.
  expect(after.factions[0]!.money).toBeLessThan(before + 2000 - perTurn);
  expect(after.annexations[0]!.left).toBe(4);
  await close();
});

test('provinces that said no are won over with money and with a promise, also after the app was closed', async () => {
  const userData = newUserData();
  const { page, packs, close } = await open(userData);
  await befriended(page);
  await readyToAnnex(page);
  await changeState(page, (s) => {
    s.annexations = [{ by: 0, of: 1, left: 1, perTurn: 10, prices: { 2: 25, 3: 25 } }];
    // Nobody is content there, but not so much that money could do nothing.
    s.stability = [100, 100, 45, 45];
    s.opinions = { '0-1': 70 };
  });
  await endTurn(page);
  await expect(popup(page)).toContainText('Bầu cử ở Phe Xanh');
  await expect(popup(page).locator('.picture img')).toBeVisible();
  await expect(popup(page).locator('.votes')).toHaveCount(0);
  const { ballots } = await stateOf(page);
  expect(ballots[0]!.open.map(({ province }) => province)).toEqual([2, 3]);
  const list = () => page.getByRole('group', { name: 'Các tỉnh chưa thuận' });
  const offers = await list().getByRole('button').allTextContents();
  expect(offers).toHaveLength(4);
  // In the smallest window it scrolls inside and still shows how to close it.
  const box = (await popup(page).boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(await page.evaluate(() => innerHeight));
  await stopReady(page);
  await shot(page, 'bau-cu');
  await close();

  const again = await launchApp(packs, userData);
  const { page: next } = again;
  await next.getByRole('button', { name: /^Chơi tiếp/ }).click();
  await mapReady(next);
  await expect(popup(next)).toContainText('Bầu cử ở Phe Xanh');
  expect([(await stateOf(next)).ballots, await next.getByRole('group', { name: 'Các tỉnh chưa thuận' }).getByRole('button').allTextContents()]).toEqual([ballots, offers]);
  await stopReady(next);
  const row = (name: string) => next.getByRole('group', { name: 'Các tỉnh chưa thuận' }).getByRole('listitem', { name });
  await row('Tỉnh C').getByRole('button', { name: /^Thêm \d+%: .* tiền$/ }).click();
  await expect(row('Tỉnh C')).toHaveCount(0);
  // The next one moves up into its place, where the second click of a double click would fall.
  await expect(row('Tỉnh D').getByRole('button', { name: /^Hứa xây: / })).toBeDisabled();
  await expect(popup(next).locator('.votes li')).toHaveText(['Tỉnh Cđã về']);
  await row('Tỉnh D').getByRole('button', { name: /^Hứa xây: / }).click();
  await expect(popup(next)).toHaveCount(0);
  const state = await stateOf(next);
  expect([state.owner, state.ballots, state.outcome, state.pledges[3]?.left]).toEqual([[1, 1, 1, 1], [], 'won', expect.any(Number)]);
  await next.getByRole('button', { name: 'Bỏ qua' }).click();
  await next.getByRole('button', { name: 'Xem bản đồ' }).click();
  await setOverlayVisible(next, false);
  const spot = async () => { const { x, y } = await screenOf(next, 'd'); return { x: x + 60, y: y + 60 }; };
  await expect.poll(async () => isClose((await colorsAt(next, [await spot()]))[0], '#cc2200')).toBe(true);
  await setOverlayVisible(next, true);
  await clickMap(next, await spot());
  await expect(next.getByRole('region', { name: 'Tỉnh', exact: true })).toContainText(/Đã hứa xây: .* · còn \d+ lượt/);
  await shot(next, 'loi-hua');
  await again.app.close();
});

test('a vote that everybody said yes to lists the provinces, also beside one that said no', async () => {
  const userData = newUserData();
  const { page, packs, close } = await open(userData);
  await befriended(page);
  await readyToAnnex(page);
  await changeState(page, (s) => {
    s.annexations = [{ by: 0, of: 1, left: 1, perTurn: 10, prices: { 2: 25, 3: 25 } }];
    s.stability = [100, 100, 100, 45];
    s.opinions = { '0-1': 70 };
  });
  await endTurn(page);
  await expect(popup(page)).toContainText('Bầu cử ở Phe Xanh');
  await expect(popup(page).locator('.votes li')).toHaveText([/^Tỉnh C\d+% thuận$/]);
  await expect(page.getByRole('group', { name: 'Các tỉnh chưa thuận' }).getByRole('listitem')).toHaveCount(1);
  await close();

  // How many were for it is not in the save.
  const again = await launchApp(packs, userData);
  const { page: next } = again;
  await next.getByRole('button', { name: /^Chơi tiếp/ }).click();
  await mapReady(next);
  await expect(popup(next).locator('.votes li')).toHaveText(['Tỉnh Cđã về']);
  await again.app.close();
});

test('two provinces that both said yes', async () => {
  const { page, close } = await open();
  await befriended(page);
  await readyToAnnex(page);
  await changeState(page, (s) => {
    // One more that stays with them, so that there is still somebody to look at.
    s.owner[1] = 2;
    for (const corps of s.corps) if (corps.faction === 0) corps.at = 0;
    s.annexations = [{ by: 0, of: 1, left: 1, perTurn: 10, prices: { 1: 25, 2: 25 } }];
    s.stability = [100, 100, 100, 100];
    s.opinions = { '0-1': 90 };
  });
  await endTurn(page);
  await expect(popup(page)).toContainText('2 tỉnh về với bạn');
  await expect(popup(page)).toContainText('Dân các tỉnh của Phe Xanh đã bỏ phiếu.');
  await expect(popup(page).locator('.votes li')).toHaveText([/^Tỉnh B\d+% thuận$/, /^Tỉnh C\d+% thuận$/]);
  await stopReady(page);
  await shot(page, 'bau-xong');
  await popup(page).getByRole('button', { name: 'Xem nước này' }).click();
  await expect(country(page)).toContainText('Phe Xanh');
  await close();
});

test('a beaten country is made a vassal and gives land as well', async () => {
  const { page, close } = await open();
  await changeState(page, (s) => {
    const mine = { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0, killedBy: {} };
    const theirs = { land: { 2: 2, 3: 12 }, capital: 3, landPoints: 14, men: 2000, killed: 2000, killedBy: {} };
    s.owner[2] = 2;
    s.occupier[2] = 1;
    s.occupier[3] = 1;
    s.wars = [{ sides: [0, 1], since: 1, stakes: [mine, theirs], helpers: [[], []], quiet: [0, 0] }];
    s.corps = s.corps.filter((corps) => corps.faction === 0);
    // So few men that the land each side holds decides who is stronger.
    for (const corps of s.corps) for (const unit of corps.units) unit.men = 10;
  });
  await openWar(page, 'Phe Xanh');
  await button(page, 'Ra điều kiện').click();
  const table = side(page).getByRole('region', { name: 'Ra điều kiện' });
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
  await expect(page.getByRole('alertdialog', { name: 'Phe Xanh phải làm chư hầu của bạn', exact: true })).toBeVisible();
  await closeStops(page);
  await expect(popup(page)).toHaveCount(0);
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
  await readyToAnnex(page);
  await openOther(page);
  await button(page, 'Nhập đất').click();
  await button(page, 'Hỏi nhập đất').click();
  await endTurn(page);
  await endTurn(page);
  const before = await stateOf(page);
  expect(before.annexations.map(({ left }) => left)).toEqual([3]);
  await close();

  const again = await launchApp(packs, userData);
  await again.page.getByRole('button', { name: /^Chơi tiếp/ }).click();
  await mapReady(again.page);
  expect(await stateOf(again.page)).toEqual(before);
  await openOther(again.page);
  await expect(country(again.page).getByText(/^Đang nhập đất, còn 3 lượt/)).toBeVisible();
  await button(again.page, 'Dừng nhập đất').click();
  await question(again.page, 'Dừng nhập đất').getByRole('button', { name: 'Dừng nhập đất' }).click();
  await expect(country(again.page).getByText(/^Đang nhập đất/)).toHaveCount(0);
  expect((await stateOf(again.page)).annexations).toEqual([]);
  await again.app.close();
});
