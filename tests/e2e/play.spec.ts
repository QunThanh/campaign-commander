import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { editJson, tinyPacks } from '../helpers/tinyPacks.ts';
import { isFar, lodOf } from '../../src/core/view.ts';
import { cardsOf, changeState, clickMap, closeStops, colorsAt, isClose, leaveGame, mapReady, openCountry, openList, openWar, screenOf, setOverlayVisible, shot, stateOf, viewOf, type E2EHook } from './helpers.ts';
import { launchApp, openCampaign, startCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

const clickProvince = async (page: Page, id: string) => { await clickMap(page, await screenOf(page, id)); };
const panel = (page: Page) => page.getByRole('main');
const provincePanel = (page: Page) => panel(page).getByRole('region', { name: 'Tỉnh', exact: true });

test('the menu lists campaigns in order', async () => {
  const { app, page } = await launchApp();
  await expect(page.getByRole('list', { name: 'Chiến dịch' }).getByRole('heading')).toHaveText(['Loạn 12 sứ quân', 'Loạn 12 sứ quân (theo lược đồ)']);
  await app.close();
});

test('a broken campaign is locked with the reason, others still open', async () => {
  const files = tinyPacks();
  files['campaigns/hong/pack.json'] = JSON.stringify({ id: 'hong', type: 'campaigns', name: 'Bản hỏng', format: 1, order: 2 });
  files['campaigns/hong/campaign.json'] = editJson(files, 'campaigns/thu/campaign.json', (c) => (c.owners.z = 'do'))['campaigns/thu/campaign.json']!;
  const { app, page } = await launchApp({ PACKS_DIR: await writePacks(files) });
  await expect(page.getByRole('button', { name: 'Ván mới: Bản hỏng' })).toBeDisabled();
  await expect(page.getByText('packs/campaigns/hong/campaign.json')).toBeVisible();
  await expect(page.getByText('owners.z')).toBeVisible();
  await startCampaign(page, 'Chiến dịch thử');
  await app.close();
});

test('a campaign whose rules have no code is locked with the reason', async () => {
  const files = editJson(tinyPacks(), 'rules/ke-thua/pack.json', (p) => (delete p.extends));
  files['rules/ke-thua/balance.json'] = files['rules/co-ban/balance.json']!;
  const { app, page } = await launchApp({ PACKS_DIR: await writePacks(files) });
  await expect(page.getByRole('button', { name: 'Ván mới: Chiến dịch thử' })).toBeDisabled();
  await expect(page.getByText('packs/rules/ke-thua/combat.ts')).toBeVisible();
  await app.close();
});

test('a double click opens the campaign once', async () => {
  const { app, page } = await launchApp();
  await page.getByRole('button', { name: 'Ván mới: Loạn 12 sứ quân', exact: true }).dblclick();
  await page.getByRole('button', { name: 'Bắt đầu', exact: true }).dblclick();
  await mapReady(page);
  await page.waitForTimeout(500);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await setOverlayVisible(page, false);
  await expect.poll(async () => { const [c] = await colorsAt(page, [await screenOf(page, 'hoa-lu')]); return isClose(c, '#f4cf52') || c; }).toBe(true);
  await app.close();
});

test('warnings are shown without locking the campaign', async () => {
  const { ['symbols/kieu-mot/buildings/trai.svg']: _removed, ...files } = tinyPacks();
  const { app, page } = await launchApp({ PACKS_DIR: await writePacks(files) });
  await expect(page.getByRole('button', { name: 'Ván mới: Chiến dịch thử' })).toBeEnabled();
  await expect(page.getByText('packs/symbols/kieu-mot/buildings/trai.svg')).toBeVisible();
  await app.close();
});

test('a campaign that breaks while the menu is open explains itself', async () => {
  const dir = await writePacks(tinyPacks());
  const { app, page } = await launchApp({ PACKS_DIR: dir });
  const button = page.getByRole('button', { name: 'Ván mới: Chiến dịch thử' });
  await expect(button).toBeEnabled();
  await writeFile(path.join(dir, 'campaigns/thu/campaign.json'), '{ broken');
  await button.click();
  await expect(page.getByText('packs/campaigns/thu/campaign.json')).toBeVisible();
  await expect(button).toBeDisabled();
  await app.close();
});

test('another pixel density redraws the map at that density', async () => {
  const { app, page } = await openCampaign();
  const before = await page.evaluate(() => devicePixelRatio);
  // Emulating a density over CDP changes the number without telling the page; the zoom of the window really changes it.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.setZoomFactor(1.5));
  await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBe(before * 1.5);
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('canvas')].every((c) => c.width === Math.round(c.clientWidth * devicePixelRatio)))).toBe(true);
  await app.close();
});

test('an empty packs folder explains itself', async () => {
  const { app, page } = await launchApp({ PACKS_DIR: await writePacks({}) });
  await expect(page.getByText('Chưa có chiến dịch nào')).toBeVisible();
  await app.close();
});

test('clicking a province shows its details; Escape clears it', async () => {
  const { app, page } = await openCampaign();
  await clickProvince(page, 'hoa-lu');
  for (const text of ['Hoa Lư', 'Ninh Bình', 'Đinh Bộ Lĩnh']) await expect(panel(page).getByText(text, { exact: true }).first()).toBeVisible();
  const names = await provincePanel(page).locator('.icons .medal').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')));
  expect(names).toEqual(['Thành', 'Tường', 'Hào', 'Trại lính', 'Lò rèn']);
  await provincePanel(page).getByRole('button', { name: 'Lò rèn' }).hover();
  await expect(provincePanel(page).getByText(/^Lò rèn: ./)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(provincePanel(page)).toHaveCount(0);
  await app.close();
});

test('a seat whose centre is in the sea can be picked', async () => {
  const { app, page } = await openCampaign();
  await page.getByRole('button', { name: 'Toàn bản đồ' }).click();
  await clickProvince(page, 'van-don');
  await expect(panel(page).getByRole('heading', { name: 'Vân Đồn' })).toBeVisible();
  await app.close();
});

/** Beside the panel of the province, which would take the click. */
const drag = async (page: Page, button: 'left' | 'middle' | 'right') => {
  await page.mouse.move(700, 300);
  await page.mouse.down({ button });
  await page.mouse.move(750, 280, { steps: 7 });
  await page.mouse.move(800, 300, { steps: 7 });
  await page.mouse.up({ button });
};
const swipe = (page: Page, change: { deltaX?: number; deltaY?: number; ctrlKey?: boolean }) => page.evaluate((init) => {
  document.querySelector('.stage')!.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 700, clientY: 300, ...init }));
}, change);
/** What the system sends for fingers that go right. */
const right = async (page: Page, pixels: number): Promise<number> => {
  const isNatural: unknown = await page.evaluate('isScrollNatural()');
  return isNatural === true ? -pixels : pixels;
};

test('dragging with the wheel pressed takes the map along and keeps the selection; the right button moves nothing', async () => {
  const { app, page } = await openCampaign();
  await clickProvince(page, 'hoa-lu');
  const before = await screenOf(page, 'hoa-lu');
  await drag(page, 'middle');
  const after = await screenOf(page, 'hoa-lu');
  expect(after.x - before.x).toBeCloseTo(100, 0);
  expect(after.y - before.y).toBeCloseTo(0, 0);
  const view = await viewOf(page);
  await drag(page, 'right');
  expect(await viewOf(page)).toEqual(view);
  await expect(panel(page).getByRole('heading', { name: 'Hoa Lư' })).toBeVisible();
  await app.close();
});

test('two fingers move the window the way they go, a pinch zooms', async () => {
  const { app, page } = await openCampaign();
  const before = await viewOf(page);
  await swipe(page, { deltaX: await right(page, 30), deltaY: 0 });
  const moved = await viewOf(page);
  expect((moved.x - before.x) * before.k).toBeCloseTo(30);
  expect([moved.y, moved.k]).toEqual([before.y, before.k]);
  await swipe(page, { deltaY: -10, ctrlKey: true });
  expect((await viewOf(page)).k).toBeGreaterThan(before.k);
  await app.close();
});

test('a held arrow moves the window until it is let go, or until Cmd is pressed', async () => {
  const { app, page } = await openCampaign();
  const x = async () => (await viewOf(page)).x;
  const before = await x();
  await page.keyboard.down('ArrowRight');
  await expect.poll(x).toBeGreaterThan(before);
  await page.keyboard.up('ArrowRight');
  await page.waitForTimeout(400);
  const rested = await x();
  await page.waitForTimeout(200);
  expect(await x()).toBe(rested);
  await page.keyboard.down('ArrowLeft');
  await expect.poll(x).toBeLessThan(rested);
  await page.keyboard.down('Meta');
  await page.waitForTimeout(100);
  const stopped = await x();
  await page.waitForTimeout(300);
  expect(await x()).toBe(stopped);
  await page.keyboard.up('Meta');
  await page.keyboard.up('ArrowLeft');
  await app.close();
});

test('the right button goes back one step: first the order, then the corps', async () => {
  const { app, page } = await openCampaign();
  await page.keyboard.press('v');
  const attack = page.getByRole('button', { name: 'Tiến công', exact: true });
  await attack.click();
  await expect(attack).toHaveAttribute('aria-pressed', 'true');
  const click = async () => {
    await page.mouse.move(900, 450);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(903, 450);
    await page.mouse.up({ button: 'right' });
  };
  await click();
  await expect(attack).toHaveAttribute('aria-pressed', 'false');
  await click();
  await expect(attack).toHaveCount(0);
  await app.close();
});

test('Space does not move the map, nor press the button that was used last; the wheel pressed meanwhile leaves the box alone', async () => {
  const { app, page } = await openCampaign();
  const view = await viewOf(page);
  await page.getByRole('button', { name: 'Toàn bản đồ' }).focus();
  await page.keyboard.down('Space');
  await page.mouse.move(700, 300);
  await page.mouse.down();
  await page.mouse.move(760, 340, { steps: 4 });
  await expect(page.locator('.select-box')).toBeVisible();
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(800, 380, { steps: 4 });
  await expect(page.locator('.select-box')).toBeVisible();
  await page.mouse.up({ button: 'middle' });
  await page.mouse.up();
  await page.keyboard.up('Space');
  expect(await viewOf(page)).toEqual(view);
  // It let the days run, once.
  await expect(page.getByRole('button', { name: 'Dừng', exact: true })).toBeVisible();
  await app.close();
});

test('dragging with the left button draws a box that picks own corps on the whole map too; Escape drops it', async () => {
  const { app, page } = await openCampaign();
  await page.getByRole('button', { name: 'Toàn bản đồ' }).click();
  const stage = (await page.locator('.stage').boundingBox())!;
  const box = page.locator('.select-box');
  const draw = async () => {
    await page.mouse.move(stage.x + 5, stage.y + stage.height - 5);
    await page.mouse.down();
    await page.mouse.move(stage.x + stage.width - 5, stage.y + 5, { steps: 5 });
    await expect(box).toBeVisible();
  };
  const before = await viewOf(page);
  await draw();
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await page.mouse.up();
  await expect(panel(page).getByRole('region', { name: 'Các quân đoàn đang chọn' })).toHaveCount(0);
  await draw();
  await page.mouse.up();
  await expect(box).toBeHidden();
  const player = (await stateOf(page)).player;
  const mine = (await stateOf(page)).corps.filter(({ faction }) => faction === player).length;
  expect(mine).toBeGreaterThan(1);
  await expect(panel(page).getByRole('heading', { name: `${mine} quân đoàn`, exact: true })).toBeVisible();
  expect(await viewOf(page)).toEqual(before);
  await app.close();
});

/** Draws a box over the whole stage with the left button. */
const boxAll = async (page: Page) => {
  const stage = (await page.locator('.stage').boundingBox())!;
  await page.mouse.move(stage.x + 5, stage.y + stage.height - 5);
  await page.mouse.down();
  await page.mouse.move(stage.x + stage.width - 5, stage.y + 5, { steps: 5 });
  await page.mouse.up();
};

test('a box goes before an order that still needs its target', async () => {
  const { app, page } = await openCampaign();
  await page.getByRole('button', { name: 'Toàn bản đồ' }).click();
  await page.keyboard.press('v');
  await page.keyboard.press('a');
  await expect(page.getByRole('button', { name: 'Tiến công', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const before = await viewOf(page);
  await boxAll(page);
  const { corps, player } = await stateOf(page);
  await expect(panel(page).getByRole('heading', { name: `${corps.filter(({ faction }) => faction === player).length} quân đoàn`, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Tiến công', exact: true })).toHaveAttribute('aria-pressed', 'false');
  expect(await viewOf(page)).toEqual(before);
  await app.close();
});

test('an empty box leaves nothing selected', async () => {
  const { app, page } = await openCampaign();
  await changeState(page, (s) => { s.corps = s.corps.filter(({ faction }) => faction !== s.player); });
  await clickProvince(page, 'hoa-lu');
  await expect(provincePanel(page)).toBeVisible();
  await boxAll(page);
  await expect(provincePanel(page)).toHaveCount(0);
  await app.close();
});

test('while land is chosen for a peace, dragging moves the map and the table stays', async () => {
  const { app, page } = await openCampaign();
  await changeState(page, (s) => {
    const stake = { land: {}, capital: 0, landPoints: 1, men: 1, killed: 0, killedBy: {} };
    s.wars = [{ sides: [s.player, s.player === 1 ? 2 : 1], since: 1, stakes: [stake, { ...stake }], helpers: [[], []], quiet: [0, 0] }];
  });
  const foe = (await stateOf(page)).factions[(await stateOf(page)).wars[0]!.sides[1]]!.name;
  await openWar(page, foe);
  await page.getByRole('button', { name: 'Hòa đàm phán', exact: true }).click();
  const table = panel(page).getByRole('region', { name: 'Hòa đàm phán', exact: true });
  await expect(table).toBeVisible();
  const before = await viewOf(page);
  await page.mouse.move(900, 500);
  await page.mouse.down();
  await page.mouse.move(840, 440, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await viewOf(page)).x).toBeGreaterThan(before.x);
  await expect(table).toBeVisible();
  await app.close();
});

test('the wheel zooms towards the cursor and the detail level follows', async () => {
  const { app, page } = await openCampaign();
  const before = await screenOf(page, 'hoa-lu');
  await page.mouse.move(before.x, before.y);
  const { k } = await viewOf(page);
  const zoom = await page.evaluate(() => (globalThis as unknown as { __e2e: E2EHook }).__e2e.game.bundle.map.zoom);
  for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -120);
  await expect.poll(async () => (await viewOf(page)).k).toBeGreaterThan(k * 1.5);
  const after = await screenOf(page, 'hoa-lu');
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(2);
  expect(lodOf((await viewOf(page)).k, zoom)).toBe('near');
  await page.getByRole('button', { name: 'Toàn bản đồ' }).click();
  await expect.poll(async () => isFar(lodOf((await viewOf(page)).k, zoom))).toBe(true);
  await app.close();
});

test('in the smallest window a game begins where cards of the player can be seen', async () => {
  const { app, page } = await launchApp();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(960, 600));
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(960);
  await startCampaign(page);
  const zoom = await page.evaluate(() => (globalThis as unknown as { __e2e: E2EHook }).__e2e.game.bundle.map.zoom);
  expect(lodOf((await viewOf(page)).k, zoom)).toBe('mid');
  expect((await cardsOf(page)).filter(({ item }) => item.relation === 'self').length).toBeGreaterThan(0);
  await shot(page, 'mid-960');
  await app.close();
});

test('on the far levels corps are dots, and a box around one picks them', async () => {
  const { app, page } = await openCampaign();
  await page.getByRole('button', { name: 'Toàn bản đồ' }).click();
  await expect.poll(async () => (await cardsOf(page)).length).toBe(0);
  const state = await stateOf(page);
  const seat = state.factions[state.player]!.capital;
  const id = await page.evaluate((i) => (globalThis as unknown as { __e2e: E2EHook }).__e2e.game.bundle.map.provinces[i]!.id, seat);
  const count = state.corps.filter(({ faction, at }) => faction === state.player && at === seat).length;
  const { x, y } = await screenOf(page, id);
  // The dot stands above the middle of the province.
  await page.mouse.move(x - 12, y - 16);
  await page.mouse.down();
  await page.mouse.move(x + 12, y - 5, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => document.querySelector('.hud h2')?.textContent ?? '')).toContain(count > 1 ? `${count} quân đoàn` : 'Quân đoàn');
  await shot(page, 'far-pick');
  await app.close();
});


test('after a resize the map stays sharp and clicks still hit', async () => {
  const { app, page } = await openCampaign();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1000, 700));
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(1000);
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('canvas')].every((c) => c.width === Math.round(c.clientWidth * devicePixelRatio) && c.height === Math.round(c.clientHeight * devicePixelRatio)))).toBe(true);
  await clickProvince(page, 'hoa-lu');
  await expect(panel(page).getByRole('heading', { name: 'Hoa Lư' })).toBeVisible();
  await app.close();
});

test('going back to the menu and opening another campaign works', async () => {
  const { app, page } = await openCampaign();
  await leaveGame(page);
  await startCampaign(page, 'Loạn 12 sứ quân (theo lược đồ)');
  await clickProvince(page, 'dang-chau');
  await expect(panel(page).getByText('Đinh Bộ Lĩnh', { exact: true }).first()).toBeVisible();
  await app.close();
});

const open = async () => openCampaign({ PACKS_DIR: await writePacks(tinyPacks()) });
const button = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true });
/** Beside the symbol and below the cards. */
const pickProvince = async (page: Page, id: string) => { const { x, y } = await screenOf(page, id); await clickMap(page, { x: x + 60, y: y + 60 }); };

test('every province builds one thing at a time, and shows it until it stands', async () => {
  const { app, page } = await open();
  await pickProvince(page, 'a');
  await button(page, 'Dựng công trình').click();
  await button(page, 'Dựng Trại').click();
  await expect(button(page, 'Hủy xây')).toContainText('Đang xây Trại, còn 2 lượt');
  await expect(button(page, 'Trại')).toHaveCount(0);
  await expect(button(page, 'Dựng công trình')).toHaveCount(0);
  await pickProvince(page, 'b');
  await button(page, 'Dựng công trình').click();
  await expect(button(page, 'Dựng Trại')).toBeDisabled();
  await expect(panel(page).getByText('Còn thiếu 100 tiền.')).toBeVisible();
  await changeState(page, (s) => { s.factions[0]!.money = 800; });
  await button(page, 'Dựng Trại').click();
  await expect(button(page, 'Hủy xây')).toBeVisible();
  // Nothing is lost yet, so nobody asks.
  await button(page, 'Hủy xây').click();
  await expect(button(page, 'Dựng công trình')).toBeVisible();
  expect((await stateOf(page)).factions[0]!.money).toBe(800);
  await pickProvince(page, 'a');
  for (const turn of [2, 3]) {
    await button(page, 'Hết lượt').click();
    await expect(panel(page).getByText(`Lượt ${turn}`, { exact: true })).toBeVisible();
    await expect(button(page, 'Hết lượt')).toBeEnabled();
  }
  await expect(button(page, 'Trại')).toBeVisible();
  await expect(button(page, 'Hủy xây')).toHaveCount(0);
  await app.close();
});

test('a corps of as many men as the player wants is raised, also where one stands already', async () => {
  const { app, page } = await open();
  await pickProvince(page, 'b');
  await button(page, 'Tuyển quân').click();
  const men = panel(page).getByRole('spinbutton', { name: 'Số lính' });
  await expect(men).toHaveValue('5000');
  await men.fill('5001');
  await expect(button(page, 'Bộ binh')).toBeDisabled();
  await expect(panel(page).getByText('Không đủ người để tuyển.').first()).toBeVisible();
  await men.fill('901');
  await expect(panel(page).getByText('901 Lính giáo').first()).toBeVisible();
  const before = (await stateOf(page)).corps.length;
  const price = 136;
  await expect(button(page, 'Bộ binh')).toContainText(String(price));
  await expect(button(page, 'Bộ binh')).toContainText(/Thêm \d+ lương mỗi lượt/);
  await button(page, 'Bộ binh').click();
  await expect(panel(page).getByRole('button', { name: /^Quân đoàn \d+, 901 quân$/ })).toBeVisible();
  expect((await stateOf(page)).corps).toHaveLength(before + 1);
  expect((await stateOf(page)).factions[0]!.money).toBe(1500 - price);
  // What is left is offered next.
  await button(page, 'Tuyển quân').click();
  await expect(men).toHaveValue('4099');
  await expect(panel(page).getByText('Cần có Trại trước.').first()).toBeVisible();
  await changeState(page, (s) => { s.buildings[1] = ['trai']; });
  await men.fill('499');
  await expect(panel(page).getByText('Cần ít nhất 500 lính cho một máy.')).toBeVisible();
  await changeState(page, (s) => { s.people[1] = 5000; });
  await expect(men).toBeDisabled();
  await app.close();
});

test('a corps of 20 men cannot be sent to attack, and the bar says why', async () => {
  const { app, page } = await open();
  await changeState(page, (s) => {
    const mine = s.corps.find((one) => one.faction === s.player)!;
    mine.engines = 0;
    mine.units = [{ ...mine.units[0]!, men: 20 }];
  });
  const { number } = (await stateOf(page)).corps.find((one) => one.faction === 0)!;
  await openList(page, 'Quân của bạn');
  await panel(page).getByRole('region', { name: 'Quân của bạn' }).getByRole('button', { name: new RegExp(`^Quân đoàn ${number},`) }).click();
  await expect(button(page, 'Tiến công')).toBeDisabled();
  await expect(panel(page).getByText('Phải có ít nhất 21 lính mới đánh chiếm được tỉnh.')).toBeVisible();
  await changeState(page, (s) => { s.corps.find((one) => one.faction === s.player)!.units[0]!.men = 21; });
  await expect(button(page, 'Tiến công')).toBeEnabled();
  await app.close();
});

test('a market costs money and brings some; a wall says what it needs', async () => {
  const { app, page } = await openCampaign();
  // A province without a citadel or a market.
  const id = await page.evaluate(() => {
    const { state, bundle } = (globalThis as unknown as { __e2e: E2EHook }).__e2e.game;
    const found = state.owner.findIndex((owner, i) => owner === state.player + 1 && !state.buildings[i]?.some((one) => one === 'thanh' || one === 'cho'));
    return bundle.map.provinces[found]?.id ?? '';
  });
  const money = panel(page).getByRole('img', { name: /^Tiền: / });
  const taxes = async () => /Công trình ([^ ]+)\./.exec((await money.getAttribute('aria-label')) ?? '')?.[1];
  await expect(money).toContainText('1.500');
  const before = await taxes();
  await clickProvince(page, id);
  await button(page, 'Dựng công trình').click();
  await expect(button(page, 'Dựng Tường')).toBeDisabled();
  await expect(button(page, 'Dựng Tường')).toContainText('Cần có Thành trước.');
  await expect(button(page, 'Dựng Chợ')).toContainText('1.200');
  await expect(button(page, 'Dựng Chợ')).toContainText(/\+\d+ tiền mỗi lượt, \d+ lượt hoàn vốn/);
  await button(page, 'Dựng Chợ').click();
  await expect(money).toContainText('300');
  // It earns nothing until it stands.
  expect(await taxes()).toBe(before);
  await expect(button(page, 'Hủy xây')).toContainText('Đang xây Chợ, còn 2 lượt');
  for (const turn of [2, 3]) {
    await button(page, 'Hết lượt').click();
    await expect(panel(page).getByText(`Lượt ${turn}`, { exact: true })).toBeVisible();
    await expect(button(page, 'Hết lượt')).toBeEnabled();
  }
  await expect(button(page, 'Chợ')).toBeVisible();
  expect(await taxes()).not.toBe(before);
  await app.close();
});

test('disbanding a corps asks first, and sends the men home', async () => {
  const { app, page } = await open();
  const start = await stateOf(page);
  const corps = start.corps.find(({ faction }) => faction === 0)!;
  const men = corps.units.reduce((sum, unit) => sum + unit.men, 0);
  await openList(page, 'Quân của bạn');
  await panel(page).getByRole('region', { name: 'Quân của bạn' }).getByRole('button', { name: new RegExp(`^Quân đoàn ${corps.number},`) }).click();
  await expect(panel(page).getByText('Lương mỗi lượt')).toBeVisible();
  await button(page, 'Giải tán').click();
  const question = panel(page).getByRole('alertdialog', { name: 'Giải tán' });
  await expect(question).toContainText(`${men.toLocaleString('vi-VN')} người về`);
  await question.getByRole('button', { name: 'Thôi' }).click();
  await expect(question).toHaveCount(0);
  await button(page, 'Giải tán').click();
  await question.getByRole('button', { name: 'Giải tán' }).click();
  await expect(question).toHaveCount(0);
  const { corps: left, people } = await stateOf(page);
  expect(left.some(({ id }) => id === corps.id)).toBe(false);
  expect(people[corps.at]).toBe(start.people[corps.at]! + men);
  await app.close();
});

test('a damaged wall can be repaired', async () => {
  const { app, page } = await open();
  // The tiny pack calls its wall "thanh".
  await changeState(page, (s) => { s.wall[0] = 40; s.factions[s.player]!.money = 249; });
  await pickProvince(page, 'a');
  await expect(panel(page).getByText('40/100')).toBeVisible();
  await button(page, 'Sửa tường').click();
  await expect(button(page, 'Ngừng sửa')).toContainText('250 tiền mỗi lượt, 25 máu');
  await expect(panel(page).getByText('Tạm dừng: cần 250 tiền.')).toBeVisible();
  await changeState(page, (s) => { s.factions[s.player]!.money = 5000; });
  await expect(panel(page).getByText('Tạm dừng')).toHaveCount(0);
  await button(page, 'Hết lượt').click();
  await expect(panel(page).getByText('65/100')).toBeVisible();
  await app.close();
});

test('hidden soldiers stay hidden in the panel, with a way to find out', async () => {
  const { app, page } = await open();
  await pickProvince(page, 'd');
  await expect(panel(page).getByText('Chưa rõ quân số vì có tường che.')).toBeVisible();
  await expect(provincePanel(page)).not.toContainText('quân:');
  await app.close();
});

test('the last enemy falls, and the game says so and stops', async () => {
  const { app, page } = await open();
  await changeState(page, (s) => {
    const none = { land: { 3: 20 }, capital: 3, landPoints: 20, men: 1000, killed: 0, killedBy: {} };
    s.owner[2] = 1;
    s.garrison[2] = 0;
    s.wall[3] = 0;
    s.wars = [{ sides: [0, 1], since: 1, stakes: [none, none], helpers: [[], []], quiet: [0, 0] }];
    s.corps = [{ ...s.corps[0]!, at: 2, units: [{ ...s.corps[0]!.units[0]!, men: 9000 }], order: { type: 'attack', to: 3 } }];
  });
  await button(page, 'Hết lượt').click();
  await expect(page.getByText('Lượt 2', { exact: true })).toBeVisible();
  await closeStops(page);
  await openList(page, 'Nhật ký');
  await expect(panel(page).getByText('Bạn tạm chiếm Tỉnh D của Phe Xanh.')).toBeVisible();
  await page.evaluate(() => (globalThis as unknown as { __e2e: E2EHook }).__e2e.game.dispatch({ type: 'demandPeace', from: 1, demand: { provinces: [3], men: 0, money: 0 } }));
  // It can be seen to its end, and the map can still be looked at afterwards.
  await expect(page.getByRole('heading', { name: 'Thống nhất' })).toBeVisible();
  await button(page, 'Xem bản đồ').click();
  await expect(panel(page).getByText('Bạn đã thống nhất đất nước ở lượt 2.')).toBeVisible();
  await expect(button(page, 'Hết lượt')).toBeDisabled();
  await pickProvince(page, 'a');
  await expect(button(page, 'Tuyển quân')).toBeDisabled();
  await button(page, 'Dựng công trình').click();
  await expect(button(page, 'Dựng Trại')).toBeDisabled();
  await button(page, 'Về menu').click();
  await expect(page.getByRole('list', { name: 'Chiến dịch' })).toBeVisible();
  await app.close();
});

test('large numbers of a late game fit beside the button that ends the turn, in the smallest window', async () => {
  const { app, page } = await openCampaign();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(960, 600));
  await expect.poll(() => page.evaluate(() => innerHeight)).toBe(600);
  await changeState(page, (s) => {
    const me = s.factions[s.player]!;
    me.name = 'Nguyễn Thủ Tiệp';
    me.money = 123_456;
    // The longest date there is: the 21st of December.
    s.turn = 36;
    s.owner.forEach((owner, i) => { if (owner === s.player + 1) s.people[i] = 400_000; });
    s.corps.filter(({ faction }) => faction === s.player).forEach((corps) => { corps.units[0]!.men = 160_000; });
  });
  await expect(panel(page).getByRole('img', { name: /^Tiền: 123\.456/ })).toBeVisible();
  // Also right before and after the widths at which the bar changes.
  for (const width of [960, 1080, 1081, 1200, 1201, 1280, 1420, 1421]) {
    await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]?.setContentSize(w, 600), width);
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width);
    const stats = (await page.locator('.stats').boundingBox())!;
    const right = (await page.locator('.top-right').boundingBox())!;
    expect(Math.round(right.x - stats.x - stats.width), `room at ${width}`).toBeGreaterThan(0);
  }
  await app.close();
});

test('in a small window the map fills everything, and a corps picked from the list is not under its panel', async () => {
  const { app, page } = await openCampaign();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(960, 600));
  await expect.poll(() => page.evaluate(() => innerHeight)).toBe(600);
  await expect.poll(() => page.locator('canvas[data-layer="map"]').boundingBox()).toEqual({ x: 0, y: 0, width: 960, height: 600 });
  await openList(page, 'Quân của bạn');
  await panel(page).getByRole('region', { name: 'Quân của bạn' }).getByRole('button', { name: /^Quân đoàn 1,/ }).click();
  const corps = panel(page).getByRole('region', { name: 'Quân đoàn', exact: true });
  await expect(corps.getByRole('heading', { name: 'Quân đoàn 1' })).toBeInViewport();
  const { id } = (await stateOf(page)).corps.find(({ faction, number }) => faction === 0 && number === 1)!;
  const box = (await corps.boundingBox())!;
  await expect.poll(async () => ((await cardsOf(page)).find((card) => card.corps === id)?.cx ?? 0) > box.x + box.width).toBe(true);
  await app.close();
});

test('a panel starts at the top again when it is about something else', async () => {
  const { app, page } = await openCampaign();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(960, 600));
  await changeState(page, (s) => {
    const none = { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0, killedBy: {} };
    s.wars = [{ sides: [1, 2], since: 1, stakes: [none, none], helpers: [[], []], quiet: [0, 0] }];
  });
  const names = (await stateOf(page)).factions.map(({ name }) => name);
  await openCountry(page, names[1]!);
  const country = panel(page).getByRole('region', { name: 'Nước', exact: true });
  // A spacer makes it scroll whatever the panel holds.
  await country.locator('.scroll').evaluate((element) => { element.append(Object.assign(document.createElement('div'), { style: 'height:900px' })); element.scrollTo(0, 60); });
  expect(await country.locator('.scroll').evaluate((element) => element.scrollTop)).toBe(60);
  await country.getByRole('button', { name: `${names[2]}: ` }).click();
  await expect(country.getByRole('heading', { name: names[2]! })).toBeInViewport();
  expect(await country.locator('.scroll').evaluate((element) => element.scrollTop)).toBe(0);
  await app.close();
});

test('a bar without progress is empty', async () => {
  const { app, page } = await open();
  await changeState(page, (s) => {
    const none = { land: { 3: 20 }, capital: 3, landPoints: 20, men: 1000, killed: 0, killedBy: {} };
    s.wars = [{ sides: [0, 1], since: 1, stakes: [none, none], helpers: [[], []], quiet: [0, 0] }];
  });
  await openWar(page, 'Phe Xanh');
  const fill = panel(page).getByRole('meter', { name: 'Tiến độ của bạn' }).locator('.fill');
  expect(await fill.evaluate((element) => element.getBoundingClientRect().width)).toBe(0);
  await app.close();
});

test('nothing at the edge can push the screen aside', async () => {
  const { app, page } = await openCampaign();
  await page.getByRole('button', { name: 'Toàn bản đồ' }).focus();
  await page.evaluate(() => document.querySelector('.game-screen')!.scrollTo(80, 80));
  expect(await page.evaluate(() => { const { scrollLeft, scrollTop } = document.querySelector('.game-screen')!; return [scrollLeft, scrollTop]; })).toEqual([0, 0]);
  await app.close();
});

test('a press on the small map takes the camera there', async () => {
  const { app, page } = await openCampaign();
  const small = (await page.locator('.small-map').boundingBox())!;
  const { k } = await viewOf(page);
  const [x, y] = [small.x + small.width * 0.5, small.y + small.height * 0.4];
  await page.mouse.click(x, y);
  // The frame shows what the window shows, so its middle is where the press was.
  await expect.poll(async () => {
    const frame = (await page.locator('.small-map i').boundingBox())!;
    return Math.hypot(frame.x + frame.width / 2 - x, frame.y + frame.height / 2 - y);
  }).toBeLessThan(3);
  expect((await viewOf(page)).k).toBe(k);
  await app.close();
});

test('the menu explains the controls; Escape closes it before anything else', async () => {
  const { app, page } = await openCampaign();
  await clickProvince(page, 'hoa-lu');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu).toContainText('chọn nhiều quân đoàn');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(provincePanel(page)).toBeVisible();
  await app.close();
});

test('a campaign can bring pictures of flags; other countries get a plain one', async () => {
  const flag = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 60" width="90" height="60"><rect width="90" height="60" fill="#00aa00"/></svg>';
  const { app, page } = await openCampaign({ PACKS_DIR: await writePacks({ ...tinyPacks(), 'campaigns/thu/flags/do.svg': flag }) });
  await expect(page.locator('.home .flag image')).toHaveCount(1);
  await openCountry(page, 'Phe Xanh');
  const head = panel(page).getByRole('region', { name: 'Nước', exact: true }).locator('.head');
  await expect(head.locator('.flag')).toHaveCount(1);
  await expect(head.locator('.flag image')).toHaveCount(0);
  await app.close();
});
