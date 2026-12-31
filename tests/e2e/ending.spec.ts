import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { changeState, leaveGame, mapReady, stateOf } from './helpers.ts';
import { launchApp, newUserData, openCampaign } from './launch.ts';
import { storyPacks } from './packsDir.ts';

const FIRST = 'loan-12-su-quan-su-chep';
const heroes = JSON.parse(readFileSync(path.resolve('packs/stories/muoi-hai-su-quan/heroes.json'), 'utf8')) as { heroes: Record<string, { history: string[] }>; history: string[] };

let dir = '';
const UNIFICATION = { year: 968, text: 'Trong sử, loạn kết thúc năm 968.' };
/** The packs with a year of history in the first campaign, or without. */
const withHistory = (root: string, unification: object | undefined): void => {
  const file = path.join(root, `campaigns/${FIRST}/campaign.json`);
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), unification }));
};
test.beforeAll(async () => {
  dir = await storyPacks();
  withHistory(dir, UNIFICATION);
});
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
test('a victory shows the film, the map and the last page', async () => {
  // Film and map are watched to their ends, which takes half a minute.
  test.setTimeout(75_000);
  const { app, page } = await open();
  await win(page);
  const { story } = await stateOf(page);
  const { stories, eve } = JSON.parse(readFileSync(path.join(dir, 'stories/muoi-hai-su-quan/stories.json'), 'utf8'));
  const told = story.map((one) => stories.find(({ id }: { id: string }) => id === one.story).options.find(({ id }: { id: string }) => id === one.option).told as string);
  await expect(end(page).locator('.versus')).toHaveCount(0);
  for (const text of [...told, eve.text]) await expect(shot(page)).toHaveText(text);
  await expect(end(page).locator('.lapse')).toBeVisible();
  await expect(end(page).locator('.versus')).toHaveCount(0);
  await expect(end(page).getByRole('heading', { name: 'Thống nhất' })).toBeVisible({ timeout: 13_000 });
  await expect(end(page).locator('.versus')).toContainText('Sớm hơn chính sử 2 năm');
  await expect(end(page).locator('.versus')).toContainText(UNIFICATION.text);
  await expect(end(page).locator('.years .mark')).toHaveText(['966Bắt đầu', '968Chính sử', '966Bạn thống nhất']);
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

test('the map tells only the month', async () => {
  const { app, page } = await open();
  await win(page);
  await button(page, 'Bỏ qua').click();
  await expect(end(page).locator('.when')).toHaveText('Tháng 4 năm 966');
  await expect(end(page).locator('.lapse text, .gains')).toHaveCount(0);
  const [box, window] = await Promise.all([end(page).locator('.when').boundingBox(), page.evaluate(() => ({ w: innerWidth, h: innerHeight }))]);
  expect(box !== null && box.x + box.width <= window.w / 2 && box.y >= window.h / 2).toBe(true);
  await app.close();
});

test('the line below runs evenly', async () => {
  const { app, page } = await open();
  await win(page);
  await button(page, 'Bỏ qua').click();
  await expect(end(page).locator('.run i')).toBeAttached();
  const seen = await page.evaluate(() => new Promise<{ at: number; width: number }[]>((done) => {
    const line = document.querySelector('.run i')!;
    const all: { at: number; width: number }[] = [];
    const look = () => {
      all.push({ at: performance.now(), width: line.getBoundingClientRect().width });
      if (all.at(-1)!.at - all[0]!.at > 2000) return done(all);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }));
  const speed = (seen.at(-1)!.width - seen[0]!.width) / (seen.at(-1)!.at - seen[0]!.at);
  expect(speed).toBeGreaterThan(0);
  const steps = seen.slice(1).map(({ at, width }, i) => ({ width: width - seen[i]!.width, most: 3 * speed * (at - seen[i]!.at) }));
  expect(steps.filter(({ width, most }) => width < 0 || width > most)).toEqual([]);
  await app.close();
});

test('a defeat shows only the last page', async () => {
  const { app, page } = await open();
  await changeState(page, (s) => { s.turn = 12; s.outcome = 'lost'; });
  await expect(end(page).getByRole('heading', { name: 'Thất bại' })).toBeVisible();
  await expect(end(page).getByText('Trụ được tới tháng 4 năm 966.')).toBeVisible();
  await expect(end(page).locator('.versus')).toContainText('Đất nước thống nhất mà không có bạn');
  await expect(end(page).locator('.versus')).toContainText(UNIFICATION.text);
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

test('a campaign that tells no year of history claims none', async () => {
  const plain = await storyPacks();
  withHistory(plain, undefined);
  const { app, page } = await openCampaign({ PACKS_DIR: plain });
  await changeState(page, (s) => { s.turn = 12; s.outcome = 'lost'; });
  await expect(end(page).getByRole('heading', { name: 'Thất bại' })).toBeVisible();
  await expect(end(page).locator('.versus')).toHaveCount(0);
  await app.close();
});
