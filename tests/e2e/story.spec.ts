import path from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { StoryPack } from '../../src/core/packs/stories.ts';
import { boonsOf, drawStories } from '../../src/core/story.ts';
import { changeState, mapReady, stateOf } from './helpers.ts';
import { launchApp, newUserData } from './launch.ts';
import { storyPacks } from './packsDir.ts';

const read = (file: string) => JSON.parse(readFileSync(path.resolve('packs/stories/muoi-hai-su-quan', file), 'utf8'));
const pack = { ...read('stories.json'), ...read('heroes.json') } as StoryPack;
/** What the app tells in tests, where the seed is always 1. */
const drawnFor = (lord: string) => drawStories(readable, lord, 1).map(({ story, options }) => {
  const found = pack.stories.find(({ id }) => id === story)!;
  return { ...found, options: options.map((id) => found.options.find((option) => option.id === id)!) };
});
/** The file leaves out what is empty. */
const readable = { ...pack, stories: pack.stories.map((story) => ({ ...story, only: story.only ?? [], show: story.show ?? 4, options: story.options.map((option) => ({ ...option, note: option.note ?? null, only: option.only ?? [] })) })) };

let dir = '';
test.beforeAll(async () => { dir = await storyPacks(); });
const open = async (userData = newUserData()) => {
  const started = await launchApp({ PACKS_DIR: dir }, userData);
  await started.page.getByRole('button', { name: 'Ván mới: Loạn 12 sứ quân', exact: true }).click();
  return started;
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const answers = (page: Page) => page.locator('.answer');

test('a lord is introduced beside the list', async () => {
  const { app, page } = await open();
  const hero = page.getByRole('region', { name: 'Đinh Bộ Lĩnh' });
  for (const line of pack.heroes['dinh-bo-linh']!.about) await expect(hero.getByText(line)).toBeVisible();
  await page.getByRole('radio', { name: 'Lý Khuê' }).check();
  await expect(hero).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Lý Khuê' }).getByText(pack.heroes['ly-khue']!.about[1]!)).toBeVisible();
  await app.close();
});

test('five stories lead to a game with their boons', async () => {
  const { app, page } = await open();
  await button(page, 'Kể chuyện đời tôi').click();
  const drawn = drawnFor('dinh-bo-linh');
  const chosen = drawn.map(({ id, options }) => ({ story: id, option: options[1]!.id }));
  for (const { question, options } of drawn) {
    await expect(page.getByRole('heading', { name: question })).toBeFocused();
    await expect(answers(page)).toHaveCount(options.length);
    // Nothing goes on before there is an answer.
    await expect(button(page, 'Tiếp')).toBeDisabled();
    await answers(page).filter({ hasText: options[1]!.text }).click();
    await button(page, 'Tiếp').click();
  }
  for (const { options } of drawn) await expect(page.getByText(options[1]!.told)).toBeVisible();
  await button(page, 'Bắt đầu').click();
  const state = await stateOf(page);
  expect(state.story).toEqual(chosen);
  expect(state.boons).toEqual(boonsOf(readable, chosen));
  await page.getByRole('button', { name: /Đinh Bộ Lĩnh/ }).first().click();
  const life = page.getByRole('region', { name: 'Thân thế' });
  for (const { options } of drawn) await expect(life.getByText(options[1]!.told)).toBeVisible();
  await app.close();
});

test('going back keeps the stories and the answers, even through the choice of a lord', async () => {
  const { app, page } = await open();
  await page.getByRole('radio', { name: 'Trần Lãm' }).check();
  await page.getByRole('radio', { name: 'Khó', exact: false }).and(page.locator('[value="hard"]')).check();
  await button(page, 'Kể chuyện đời tôi').click();
  await answers(page).nth(2).click();
  await button(page, 'Tiếp').click();
  const second = await page.locator('.tale').innerText();
  await button(page, 'Quay lại').click();
  await expect(answers(page).nth(2)).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Quay lại').click();
  await expect(page.getByRole('radio', { name: 'Trần Lãm' })).toBeChecked();
  await expect(page.locator('[value="hard"]')).toBeChecked();
  await button(page, 'Kể chuyện đời tôi').click();
  await answers(page).nth(2).click();
  await button(page, 'Tiếp').click();
  expect(await page.locator('.tale').innerText()).toBe(second);
  await app.close();
});

test('chance answers one story, what is left, or everything at once, and a double click opens one game', async () => {
  const { app, page } = await open();
  await button(page, 'Kể chuyện đời tôi').click();
  await button(page, 'Chọn giúp tôi').click();
  await expect(page.locator('.answer[aria-pressed="true"]')).toHaveCount(1);
  const first = await page.locator('.answer[aria-pressed="true"] strong').innerText();
  await button(page, 'Ngẫu nhiên phần còn lại').click();
  const lines = page.locator('.life > li');
  await expect(lines).toHaveCount(5);
  await expect(lines.first()).toContainText(drawnFor('dinh-bo-linh')[0]!.options.find(({ text }) => text === first)!.told);
  for (let i = 0; i < 5; i++) await button(page, 'Quay lại').click();
  await button(page, 'Quay lại').click();
  await button(page, 'Ngẫu nhiên hết').click();
  await expect(lines).toHaveCount(5);
  // Counts the games that open, not the screens: a second one would replace the first at once.
  await page.evaluate(() => {
    const games = new Set<unknown>();
    let hook: { game: unknown } | undefined;
    Object.defineProperty(globalThis, '__e2e', { configurable: true, get: () => hook, set: (next: typeof hook) => { hook = next; if (next) games.add(next.game); } });
    Object.assign(globalThis, { opened: () => games.size });
  });
  await button(page, 'Bắt đầu').dblclick();
  await expect(page.getByText('Lượt 1', { exact: true })).toBeVisible();
  expect((await stateOf(page)).boons).toHaveLength(5);
  expect(await page.evaluate(() => (globalThis as unknown as { opened: () => number }).opened())).toBe(1);
  await app.close();
});

test('leaving in the middle keeps the saved game', async () => {
  const { app, page } = await open();
  await button(page, 'Ngẫu nhiên hết').click();
  await button(page, 'Bắt đầu').click();
  await button(page, 'Hết lượt').click();
  await expect(page.getByText('Lượt 2', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('button', { name: 'Chọn chiến dịch' }).click();
  await page.getByRole('button', { name: 'Ván mới: Loạn 12 sứ quân', exact: true }).click();
  await button(page, 'Kể chuyện đời tôi').click();
  // Asked before anything is told, so nobody chooses five times for nothing.
  await expect(page.getByText('Ván đang chơi ở lượt 2 sẽ mất. Bắt đầu ván mới?')).toBeVisible();
  await button(page, 'Bỏ ván cũ, bắt đầu').click();
  await answers(page).first().click();
  await button(page, 'Tiếp').click();
  await button(page, 'Quay lại').click();
  await button(page, 'Quay lại').click();
  await button(page, 'Về menu').click();
  await page.getByRole('button', { name: 'Chơi tiếp, lượt 2' }).click();
  await expect(page.getByText('Lượt 2', { exact: true })).toBeVisible();
  await app.close();
});

test('a choice from the sources has a star that names them', async () => {
  const { app, page } = await open();
  await button(page, 'Kể chuyện đời tôi').click();
  await answers(page).first().click();
  await button(page, 'Tiếp').click();
  const star = page.getByRole('button', { name: 'Theo chính sử: Đại Việt sử ký toàn thư' });
  await star.hover();
  await expect(star.locator('span')).toBeVisible();
  await expect(page.getByText('Chuyện không có dấu * là hư cấu.')).toBeVisible();
  await app.close();
});

test('the words of a star are never cut off, wherever the choice is told', async () => {
  const { app, page } = await open();
  await button(page, 'Kể chuyện đời tôi').click();
  for (let i = 0; i < 5; i++) {
    const starred = page.locator('.answers li:has(.star) .answer');
    await (await starred.count() > 0 ? starred : answers(page)).first().click();
    await button(page, 'Tiếp').click();
  }
  /** Whether the words of every star lie within the line they belong to, from left to right. */
  const areInside = async (life: Locator) => {
    const stars = life.locator('.star');
    expect(await stars.count()).toBeGreaterThan(1);
    for (const star of await stars.all()) {
      await star.hover();
      const [words, line] = [await star.locator('span').boundingBox(), await life.boundingBox()];
      expect(words && line && words.x >= line.x && words.x + words.width <= line.x + line.width).toBe(true);
    }
  };
  await areInside(page.locator('.sum .life'));
  await button(page, 'Bắt đầu').click();
  await mapReady(page);
  await page.getByRole('button', { name: /Đinh Bộ Lĩnh/ }).first().click();
  await areInside(page.getByRole('region', { name: 'Thân thế' }).locator('.life'));
  await changeState(page, (s) => { s.outcome = 'lost'; });
  await areInside(page.getByRole('dialog').locator('.life'));
  await app.close();
});

test('everything fits into the smallest window', async () => {
  const { app, page } = await open();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(960, 600));
  const isInside = async (name: string) => {
    const box = await button(page, name).boundingBox();
    const size = await page.evaluate(() => [innerWidth, innerHeight] as const);
    expect([name, box !== null && box.x >= 0 && box.y >= 0 && box.x + box.width <= size[0] && box.y + box.height <= size[1]]).toEqual([name, true]);
  };
  await isInside('Kể chuyện đời tôi');
  await button(page, 'Kể chuyện đời tôi').click();
  for (let i = 0; i < 5; i++) {
    await expect(page.locator('.steps .now')).toHaveCount(1);
    await isInside('Tiếp');
    await button(page, 'Chọn giúp tôi').click();
    await button(page, 'Tiếp').click();
  }
  await isInside('Bắt đầu');
  await app.close();
});
