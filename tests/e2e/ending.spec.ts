import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { changeState, leaveGame, mapReady, stateOf } from './helpers.ts';
import { launchApp, newUserData, openCampaign } from './launch.ts';
import { storyPacks } from './packsDir.ts';

const FIRST = 'loan-12-su-quan-su-chep';
const heroes = JSON.parse(readFileSync(path.resolve('packs/stories/muoi-hai-su-quan/heroes.json'), 'utf8')) as { heroes: Record<string, { history: string[] }>; history: string[] };

let dir = '';
test.beforeAll(async () => { dir = await storyPacks(); });
const open = (userData = newUserData()) => openCampaign({ PACKS_DIR: dir }, userData);
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const end = (page: Page) => page.getByRole('dialog', { name: 'Kết thúc ván' });
const shot = (page: Page) => end(page).locator('.shot p').last();

const settled = (page: Page) => page.waitForFunction(() => !document.querySelector('.ending > [inert]'));

/** The player wins on turn 12, after taking five provinces in February, one that joins in March, and one of March lost again. */
const win = (page: Page) => changeState(page, (s) => {
  const others = s.owner.flatMap((owner, i) => (owner !== s.player + 1 ? [i] : []));
  const [a, b, c, d, e, f, g] = others as [number, number, number, number, number, number, number];
  const own = s.player + 1;
  const take = (turn: number, province: number, how: 'taken' | 'joined' = 'taken') => s.history.changes.push({ turn, province, owner: own, how });
  for (const province of [a, b, c, d, e]) take(5, province);
  take(7, f, 'joined');
  take(8, g);
  s.history.changes.push({ turn: 9, province: g, owner: 0, how: 'taken' });
  for (const { province, owner } of s.history.changes) s.owner[province] = owner;
  s.turn = 12;
  s.outcome = 'won';
});
const namesOf = async (page: Page, turn: number): Promise<string[]> => {
  const { history: { changes } } = await stateOf(page);
  const { provinces } = JSON.parse(readFileSync(path.join(dir, `maps/${JSON.parse(readFileSync(path.join(dir, `campaigns/${FIRST}/campaign.json`), 'utf8')).map}/map.json`), 'utf8')) as { provinces: { name: string }[] };
  return changes.filter((one) => one.turn === turn).map(({ province }) => province).sort((x, y) => x - y).map((i) => provinces[i]!.name);
};

test('a victory shows the film, the map and the last page', async () => {
  // Film and map are watched to their ends, which takes half a minute.
  test.setTimeout(75_000);
  const { app, page } = await open();
  await win(page);
  const { story } = await stateOf(page);
  const { stories, eve } = JSON.parse(readFileSync(path.join(dir, 'stories/muoi-hai-su-quan/stories.json'), 'utf8'));
  const told = story.map((one) => stories.find(({ id }: { id: string }) => id === one.story).options.find(({ id }: { id: string }) => id === one.option).told as string);
  for (const text of [...told, eve.text]) await expect(shot(page)).toHaveText(text);
  await expect(end(page).locator('.lapse')).toBeVisible();
  await expect(end(page).getByRole('heading', { name: 'Thống nhất' })).toBeVisible({ timeout: 13_000 });
  await expect(end(page).getByText('Ngày 21 tháng 4 năm 966, sau 3 tháng. Đánh được 5 tỉnh, thu phục 1 tỉnh.')).toBeVisible();
  for (const text of [...told, ...heroes.heroes['dinh-bo-linh']!.history, ...heroes.history]) await expect(end(page).getByText(text)).toBeVisible();
  await button(page, 'Về menu').click();
  await expect(page.getByRole('list', { name: 'Chiến dịch' })).toBeVisible();
  await app.close();
});

test('every part can be skipped, by button or key, and all of it seen again', async () => {
  const { app, page } = await open();
  await win(page);
  await expect(shot(page)).toBeVisible();
  // A key or click that comes at once was meant to end the turn.
  await page.keyboard.press('Space');
  await expect(end(page).locator('.lapse')).toHaveCount(0);
  await settled(page);
  await page.keyboard.press('Space');
  await expect(end(page).locator('.lapse')).toBeVisible();
  await settled(page);
  await expect(end(page).locator('.film')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(end(page).getByRole('heading', { name: 'Thống nhất' })).toBeVisible();
  await expect(button(page, 'Về menu')).toBeFocused();
  await button(page, 'Xem lại').click();
  await expect(shot(page)).toBeVisible();
  await button(page, 'Bỏ qua').click();
  await button(page, 'Bỏ qua').click();
  await button(page, 'Xem bản đồ').click();
  await expect(end(page)).toHaveCount(0);
  await expect(button(page, 'Hết lượt')).toBeDisabled();
  await button(page, 'Trang kết').click();
  await expect(end(page).getByRole('heading', { name: 'Thống nhất' })).toBeVisible();
  expect((await stateOf(page)).turn).toBe(12);
  await app.close();
});

test('the map names the month and the land that was won', async () => {
  const { app, page } = await open();
  await win(page);
  const [five, joined] = [await namesOf(page, 5), await namesOf(page, 7)];
  await button(page, 'Bỏ qua').click();
  const lines = end(page).locator('.gains li');
  // Read together: a month may be gone a moment later.
  await expect(lines).toHaveText([`Tháng 2 năm 966: ${five.slice(0, 3).join(', ')} và 2 tỉnh nữa`, `Tháng 3 năm 966: ${joined[0]}`]);
  await expect(end(page).locator('.when')).toContainText('Tháng 4 năm 966');
  await expect(end(page).locator('.when')).toContainText('11 trên 52 tỉnh');
  await app.close();
});

test('a defeat shows only the last page', async () => {
  const { app, page } = await open();
  await changeState(page, (s) => { s.turn = 12; s.outcome = 'lost'; });
  await expect(end(page).getByRole('heading', { name: 'Thất bại' })).toBeVisible();
  await expect(end(page).getByText('Trụ được tới tháng 4 năm 966.')).toBeVisible();
  await expect(end(page).getByText(heroes.history[0]!)).toBeVisible();
  await expect(button(page, 'Xem lại')).toHaveCount(0);
  await expect(button(page, 'Về menu')).toBeFocused();
  await app.close();
});

test('an old saved game that was won shows its last page', async () => {
  const userData = newUserData();
  const { app, page } = await open(userData);
  await changeState(page, (s) => { s.turn = 12; });
  await button(page, 'Hết lượt').click();
  await expect(page.getByText('Lượt 13', { exact: true })).toBeVisible();
  await expect(button(page, 'Hết lượt')).toBeEnabled();
  await leaveGame(page);
  await app.close();
  const file = path.join(userData, 'saves', `${FIRST}.json`);
  const { boons: _boons, story: _story, history: _history, ...old } = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...old, outcome: 'won' }));

  const again = await launchApp({ PACKS_DIR: dir }, userData);
  await again.page.getByRole('button', { name: 'Chơi tiếp, lượt 13' }).click();
  await mapReady(again.page);
  await expect(end(again.page).getByRole('heading', { name: 'Thống nhất' })).toBeVisible();
  // Nothing is known of how it was won, so nothing is claimed.
  await expect(end(again.page).getByText('Ngày 1 tháng 5 năm 966, sau 4 tháng.', { exact: true })).toBeVisible();
  await expect(button(again.page, 'Xem lại')).toHaveCount(0);
  await again.app.close();
});

test('with reduced motion the pictures stand still', async () => {
  const { app, page } = await open();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await win(page);
  await expect(shot(page)).toBeVisible();
  expect(await end(page).evaluate((one) => one.getAnimations({ subtree: true }).length)).toBe(0);
  await app.close();
});

test('the last page fits into the smallest window', async () => {
  const { app, page } = await open();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(960, 600));
  await win(page);
  await button(page, 'Bỏ qua').click();
  await button(page, 'Bỏ qua').click();
  const box = await button(page, 'Về menu').boundingBox();
  expect(box !== null && box.y >= 0 && box.y + box.height <= 600).toBe(true);
  await app.close();
});
