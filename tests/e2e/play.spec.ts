import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { editJson, tinyPacks } from '../helpers/tinyPacks.ts';
import { changeState, colorsAt, isClose, mapReady, screenOf, stateOf, setOverlayVisible, type E2EHook } from './helpers.ts';
import { launchApp, openCampaign, startCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

const viewOf = (page: Page) => page.evaluate(() => ({ ...(globalThis as unknown as { __e2e: E2EHook }).__e2e.view() }));
const clickProvince = async (page: Page, id: string) => { const { x, y } = await screenOf(page, id); await page.mouse.click(x, y); };
const panel = (page: Page) => page.getByRole('complementary');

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
  await expect(panel(page).locator('.buildings strong')).toHaveText(['Thành lũy', 'Hào', 'Trại lính', 'Lò rèn', 'Kho lương', 'Ruộng lúa', 'Bến thuyền']);
  // A long panel scrolls; it must not make the map taller than the window.
  expect(await page.evaluate(() => document.querySelector('.map-stage')!.clientHeight - innerHeight)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(panel(page).getByText('Bấm vào một tỉnh')).toBeVisible();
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
    await page.mouse.move(stage.x + 5, stage.y + 5);
    await page.mouse.down();
    await page.mouse.move(stage.x + stage.width - 5, stage.y + stage.height - 5, { steps: 5 });
    await expect(box).toBeVisible();
  };
  const before = await viewOf(page);
  await draw();
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await page.mouse.up();
  await expect(panel(page).getByText('Bấm vào một tỉnh')).toBeVisible();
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
  for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -120);
  await expect.poll(async () => (await viewOf(page)).k).toBeGreaterThan(k * 1.5);
  const after = await screenOf(page, 'hoa-lu');
  expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(2);
  await expect(page.getByText('Mức gần')).toBeVisible();
  await page.getByRole('button', { name: 'Toàn bản đồ' }).click();
  await expect(page.getByText('Mức xa')).toBeVisible();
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
  await page.getByRole('button', { name: 'Chọn chiến dịch' }).click();
  await startCampaign(page, 'Loạn 12 sứ quân (theo lược đồ)');
  await clickProvince(page, 'dang-chau');
  await expect(panel(page).getByText('Đinh Bộ Lĩnh', { exact: true }).first()).toBeVisible();
  await app.close();
});

const open = async () => openCampaign({ PACKS_DIR: await writePacks(tinyPacks()) });
const button = (page: Page, name: string) => panel(page).getByRole('button', { name, exact: true });
/** Beside the symbol and below the cards. */
const pickProvince = async (page: Page, id: string) => { const { x, y } = await screenOf(page, id); await page.mouse.click(x + 60, y + 60); };

test('one building a turn, then the button says why not', async () => {
  const { app, page } = await open();
  await pickProvince(page, 'a');
  await button(page, 'Dựng Trại').click();
  await expect(button(page, 'Dựng Trại')).toBeDisabled();
  await expect(panel(page).getByText('Tỉnh đã có công trình này.')).toBeVisible();
  await pickProvince(page, 'b');
  await expect(button(page, 'Dựng Trại')).toBeDisabled();
  await expect(panel(page).getByText('Mỗi lượt chỉ dựng được một công trình.')).toBeVisible();
  await button(page, 'Hết lượt').click();
  await expect(button(page, 'Dựng Trại')).toBeEnabled();
  await app.close();
});

test('a corps of as many men as the player wants is raised, also where one stands already', async () => {
  const { app, page } = await open();
  await pickProvince(page, 'b');
  const men = panel(page).getByRole('spinbutton', { name: 'Số lính' });
  await expect(men).toHaveValue('5000');
  await men.fill('5001');
  await expect(button(page, 'Bộ binh')).toBeDisabled();
  await expect(panel(page).getByText('Không đủ người để tuyển.').first()).toBeVisible();
  await men.fill('901');
  await expect(panel(page).getByText('901 Lính giáo').first()).toBeVisible();
  const before = (await stateOf(page)).corps.length;
  await button(page, 'Bộ binh').click();
  await expect(panel(page).getByRole('button', { name: /^Quân đoàn \d+ 901$/ })).toBeVisible();
  expect((await stateOf(page)).corps).toHaveLength(before + 1);
  // What is left is offered next.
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
  await expect(panel(page).getByRole('region', { name: 'Tỉnh', exact: true })).not.toContainText('quân:');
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
  await expect(panel(page).getByText('Bạn tạm chiếm Tỉnh D của Phe Xanh.')).toBeVisible();
  await page.evaluate(() => (globalThis as unknown as { __e2e: E2EHook }).__e2e.game.dispatch({ type: 'demandPeace', from: 1, demand: { provinces: [3], men: 0 } }));
  await expect(panel(page).getByText('Bạn đã thống nhất đất nước ở lượt 2.')).toBeVisible();
  await expect(button(page, 'Hết lượt')).toBeDisabled();
  await pickProvince(page, 'a');
  await expect(button(page, 'Dựng Trại')).toBeDisabled();
  await button(page, 'Về menu').click();
  await expect(page.getByRole('list', { name: 'Chiến dịch' })).toBeVisible();
  await app.close();
});

test('what was chosen is shown at the top of the panel, however far it was scrolled', async () => {
  const { app, page } = await openCampaign();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(960, 600));
  // Wars make the panel long.
  await changeState(page, (s) => {
    const none = { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0 };
    s.wars = [1, 2, 3].map((other) => ({ sides: [s.player, s.player === other ? 0 : other], since: 1, stakes: [none, none] }));
  });
  const own = panel(page).getByRole('region', { name: 'Quân của bạn' }).getByRole('button').last();
  await own.scrollIntoViewIfNeeded();
  await own.click();
  await expect(panel(page).getByRole('heading', { name: /^Quân đoàn \d+$/ })).toBeInViewport();
  await app.close();
});

test('a bar without progress is empty', async () => {
  const { app, page } = await open();
  await changeState(page, (s) => {
    const none = { land: { 3: 20 }, capital: 3, landPoints: 20, men: 1000, killed: 0 };
    s.wars = [{ sides: [0, 1], since: 1, stakes: [none, none] }];
  });
  const fill = panel(page).getByRole('meter', { name: 'Tiến độ của bạn' }).locator('.fill');
  expect(await fill.evaluate((element) => element.getBoundingClientRect().width)).toBe(0);
  await app.close();
});

test('the buttons below the map cover none of it', async () => {
  const { app, page } = await openCampaign();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(960, 600));
  await expect.poll(() => page.evaluate(() => innerHeight)).toBe(600);
  const [map, first] = [page.locator('canvas[data-layer="map"]'), page.getByRole('button', { name: 'Chọn chiến dịch' })];
  await expect.poll(async () => {
    const [canvas, button] = [await map.boundingBox(), await first.boundingBox()];
    return canvas !== null && button !== null && canvas.y + canvas.height <= button.y;
  }).toBe(true);
  await app.close();
});
