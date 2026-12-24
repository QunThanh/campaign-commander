import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { editJson, tinyPacks } from '../helpers/tinyPacks.ts';
import { lodOf } from '../../src/core/view.ts';
import { cardsOf, changeState, clickMap, colorsAt, isClose, leaveGame, mapReady, openList, screenOf, stateOf, setOverlayVisible, type E2EHook } from './helpers.ts';
import { launchApp, openCampaign, startCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

const viewOf = (page: Page) => page.evaluate(() => ({ ...(globalThis as unknown as { __e2e: E2EHook }).__e2e.view() }));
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
  expect(names).toEqual(['Thành lũy', 'Hào', 'Trại lính', 'Lò rèn', 'Kho lương', 'Ruộng lúa', 'Bến thuyền']);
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

const drag = async (page: Page, button: 'left' | 'right') => {
  await page.mouse.move(400, 300);
  await page.mouse.down({ button });
  await page.mouse.move(450, 280, { steps: 7 });
  await page.mouse.move(500, 300, { steps: 7 });
  await page.mouse.up({ button });
};

test('dragging with the right button, or with Space, moves the map by the same distance and keeps the selection', async () => {
  const { app, page } = await openCampaign();
  await clickProvince(page, 'hoa-lu');
  const before = await screenOf(page, 'hoa-lu');
  await drag(page, 'right');
  const after = await screenOf(page, 'hoa-lu');
  expect(after.x - before.x).toBeCloseTo(100, 0);
  expect(after.y - before.y).toBeCloseTo(0, 0);
  // Space must not press the button that was used last.
  await page.getByRole('button', { name: 'Hết lượt', exact: true }).focus();
  await page.mouse.move(400, 300);
  await page.keyboard.down('Space');
  await drag(page, 'left');
  await page.keyboard.up('Space');
  expect((await screenOf(page, 'hoa-lu')).x - after.x).toBeCloseTo(100, 0);
  await page.waitForTimeout(700);
  expect((await stateOf(page)).turn).toBe(1);
  await expect(panel(page).getByRole('heading', { name: 'Hoa Lư' })).toBeVisible();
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
  await expect.poll(async () => lodOf((await viewOf(page)).k, zoom)).toBe('far');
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

test('one building a turn, then the button says why not', async () => {
  const { app, page } = await open();
  await pickProvince(page, 'a');
  await button(page, 'Dựng công trình').click();
  await button(page, 'Dựng Trại').click();
  await expect(button(page, 'Trại')).toBeVisible();
  // Everything there is stands here now.
  await expect(button(page, 'Dựng công trình')).toHaveCount(0);
  await pickProvince(page, 'b');
  await button(page, 'Dựng công trình').click();
  await expect(button(page, 'Dựng Trại')).toBeDisabled();
  await expect(panel(page).getByText('Mỗi lượt chỉ dựng được một công trình.')).toBeVisible();
  await button(page, 'Hết lượt').click();
  await expect(button(page, 'Dựng Trại')).toBeEnabled();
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
  await button(page, 'Bộ binh').click();
  await expect(panel(page).getByRole('button', { name: /^Quân đoàn \d+, 901 quân$/ })).toBeVisible();
  expect((await stateOf(page)).corps).toHaveLength(before + 1);
  // What is left is offered next.
  await button(page, 'Tuyển quân').click();
  await expect(men).toHaveValue('4099');
  await men.fill('499');
  await expect(panel(page).getByText('Cần ít nhất 500 lính cho một máy.')).toBeVisible();
  await changeState(page, (s) => { s.people[1] = 5000; });
  await expect(men).toBeDisabled();
  await app.close();
});

test('a damaged wall can be repaired', async () => {
  const { app, page } = await open();
  // The tiny pack calls its wall "thanh".
  await changeState(page, (s) => { s.wall[0] = 40; });
  await pickProvince(page, 'a');
  await expect(panel(page).getByText('40/100')).toBeVisible();
  await button(page, 'Sửa tường').click();
  await expect(button(page, 'Ngừng sửa')).toBeVisible();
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
    const none = { land: { 3: 20 }, capital: 3, landPoints: 20, men: 1000, killed: 0 };
    s.owner[2] = 1;
    s.garrison[2] = 0;
    s.wall[3] = 0;
    s.wars = [{ sides: [0, 1], since: 1, stakes: [none, none] }];
    s.corps = [{ ...s.corps[0]!, at: 2, units: [{ ...s.corps[0]!.units[0]!, men: 9000 }], order: { type: 'attack', to: 3 } }];
  });
  await button(page, 'Hết lượt').click();
  await openList(page, 'Nhật ký');
  await expect(panel(page).getByText('Bạn tạm chiếm Tỉnh D của Phe Xanh.')).toBeVisible();
  await page.evaluate(() => (globalThis as unknown as { __e2e: E2EHook }).__e2e.game.dispatch({ type: 'demandPeace', from: 1, demand: { provinces: [3], men: 0 } }));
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
    const none = { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0 };
    s.wars = [{ sides: [1, 2], since: 1, stakes: [none, none] }];
  });
  await openList(page, 'Ngoại giao');
  const names = (await stateOf(page)).factions.map(({ name }) => name);
  await panel(page).getByRole('region', { name: 'Ngoại giao' }).getByRole('button', { name: names[1]! }).click();
  const country = panel(page).getByRole('region', { name: 'Nước', exact: true });
  // A spacer makes it scroll whatever the panel holds.
  await country.locator('.scroll').evaluate((element) => { element.append(Object.assign(document.createElement('div'), { style: 'height:900px' })); element.scrollTo(0, 60); });
  expect(await country.locator('.scroll').evaluate((element) => element.scrollTop)).toBe(60);
  await country.getByRole('button', { name: names[2]!, exact: true }).click();
  await expect(country.getByRole('heading', { name: names[2]! })).toBeInViewport();
  expect(await country.locator('.scroll').evaluate((element) => element.scrollTop)).toBe(0);
  await app.close();
});

test('a bar without progress is empty', async () => {
  const { app, page } = await open();
  await changeState(page, (s) => {
    const none = { land: { 3: 20 }, capital: 3, landPoints: 20, men: 1000, killed: 0 };
    s.wars = [{ sides: [0, 1], since: 1, stakes: [none, none] }];
  });
  await openList(page, 'Chiến sự');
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
  await openList(page, 'Ngoại giao');
  await expect(panel(page).getByRole('region', { name: 'Ngoại giao' }).locator('.flag')).toHaveCount(1);
  await expect(panel(page).getByRole('region', { name: 'Ngoại giao' }).locator('.flag image')).toHaveCount(0);
  await app.close();
});
