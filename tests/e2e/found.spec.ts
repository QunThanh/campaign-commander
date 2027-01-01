import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { toSave } from '../../src/core/save.ts';
import { startGame } from '../../src/core/setup.ts';
import { changeState, mapReady, shot, stateOf } from './helpers.ts';
import { launchApp, newUserData } from './launch.ts';
import { foundingPacks } from './packsDir.ts';
import { firstWorld } from './world.ts';

const FIRST = 'loan-12-su-quan-su-chep';
let dir = '';
test.beforeAll(async () => { dir = await foundingPacks(); });

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const open = async (userData = newUserData()) => {
  const started = await launchApp({ PACKS_DIR: dir }, userData);
  await started.page.getByRole('button', { name: 'Lập quốc: Loạn 12 sứ quân', exact: true }).click();
  await ready(started.page);
  return started;
};
/** A step takes nothing in its first moment. */
const ready = (page: Page) => page.waitForFunction(() => document.querySelector('.found, .story') !== null && document.querySelector('main[inert]') === null);
const site = (page: Page) => page.locator('.site');
/** Clicks a province of the map where its point is. */
const pick = async (page: Page, id: string) => {
  const spot = await page.evaluate((province) => {
    const path = document.querySelector<SVGPathElement>(`.land-map [data-id="${province}"]`)!;
    const at = new DOMPoint(Number(path.dataset.x), Number(path.dataset.y)).matrixTransform(path.getScreenCTM()!);
    return { x: at.x, y: at.y };
  }, id);
  await page.mouse.click(spot.x, spot.y);
};
const next = async (page: Page) => {
  await button(page, 'Tiếp').click();
  await ready(page);
};
const back = async (page: Page) => {
  await button(page, 'Quay lại').click();
  await ready(page);
};
const name = async (page: Page, country: string, king: string) => {
  await page.getByLabel('Tên nước').fill(country);
  await page.getByLabel('Tên vua').fill(king);
};
/** Answers all five stories with their first option. */
const answerAll = async (page: Page) => {
  for (let i = 0; i < 5; i++) {
    await page.locator('.answer').first().click();
    await next(page);
  }
};

test.describe('land', () => {
  test('free land is founded on, and land next to it added', async () => {
    const { app, page } = await open();
    await expect(site(page)).toContainText('Chọn nơi dựng nước');
    await expect(button(page, 'Tiếp')).toBeDisabled();
    await pick(page, 'dien-chau');
    await expect(site(page).getByRole('heading', { name: 'Dựng nước ở Diễn Châu' })).toBeVisible();
    await expect(site(page)).toContainText('30.000');
    await expect(site(page)).toContainText('Thành, Tường, Trại lính, Chợ');
    await expect(site(page).locator('.start')).toContainText('Khởi đầu: ');
    const near = site(page).getByRole('checkbox');
    await expect(near).toHaveCount(3);
    await shot(page, 'found-land');
    // On the map, and with the keyboard.
    await pick(page, 'hoan-chau');
    await page.getByRole('checkbox', { name: /Hương Khê/ }).focus();
    await page.keyboard.press('Space');
    await expect(site(page)).toContainText('3 tỉnh');
    await expect(site(page)).toContainText('45.000');
    await expect(page.getByRole('checkbox', { name: /Quỳ Châu/ })).toBeDisabled();
    await expect(page.getByRole('checkbox', { name: /Hoan Châu/ })).toBeChecked();
    await page.getByRole('checkbox', { name: /Hoan Châu/ }).uncheck();
    await expect(site(page)).toContainText('2 tỉnh');
    await app.close();
  });

  test('what hung on a province that is given up falls off', async () => {
    const { app, page } = await open();
    await pick(page, 'moc-chau');
    await page.getByRole('checkbox', { name: /Quan Sơn/ }).check();
    await page.getByRole('checkbox', { name: /Quỳ Châu/ }).check();
    await expect(site(page)).toContainText('3 tỉnh');
    await page.getByRole('checkbox', { name: /Quan Sơn/ }).uncheck();
    await expect(site(page)).toContainText('1 tỉnh');
    await app.close();
  });

  test('a lord is replaced with everything he has, and the choice of land is kept while the map moves', async () => {
    const { app, page } = await open();
    await pick(page, 'hoa-lu');
    await expect(site(page).getByRole('heading', { name: 'Thay Đinh Bộ Lĩnh' })).toBeVisible();
    await expect(site(page)).toContainText('Bạn nhận nguyên đất, quân và công trình.');
    await expect(site(page)).toContainText('Hoa Lư');
    await expect(site(page).locator('.start')).toContainText('Khởi đầu: ');
    const map = (await page.locator('.land-map').boundingBox())!;
    const seen = () => page.locator('.land-map').getAttribute('viewBox');
    const before = await seen();
    await button(page, 'Phóng to').click();
    const zoomed = await seen();
    expect(zoomed).not.toBe(before);
    await page.mouse.move(map.x + map.width / 2, map.y + map.height / 2);
    await page.mouse.down();
    await page.mouse.move(map.x + map.width / 2 + 90, map.y + map.height / 2 + 60, { steps: 5 });
    await page.mouse.up();
    const dragged = await seen();
    expect(dragged).not.toBe(zoomed);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(map.x + map.width / 2, map.y + map.height / 2, { steps: 5 });
    await page.mouse.up({ button: 'middle' });
    const grabbed = await seen();
    expect(grabbed).not.toBe(dragged);
    // Let go beside the map, which it does not hear of.
    const beside = (await site(page).boundingBox())!;
    const isRight = beside.x > map.x;
    await page.mouse.move(isRight ? map.x + map.width - 3 : map.x + 3, map.y + map.height / 2);
    await page.mouse.down();
    await page.mouse.move(beside.x + beside.width / 2, beside.y + beside.height / 2);
    await page.mouse.up();
    await page.mouse.move(map.x + map.width / 2, map.y + map.height / 2, { steps: 5 });
    expect(await seen()).toBe(grabbed);
    await page.locator('.land-stage').dispatchEvent('wheel', { deltaX: 25, deltaY: 3 });
    await expect.poll(seen).not.toBe(grabbed);
    // Moved, not zoomed.
    expect((await seen())?.split(' ').slice(2)).toEqual(grabbed?.split(' ').slice(2));
    await expect(site(page).getByRole('heading', { name: 'Thay Đinh Bộ Lĩnh' })).toBeVisible();
    await app.close();
  });

  test('a place without free land around it can be chosen all the same', async () => {
    const { app, page } = await open();
    await pick(page, 'co-loa');
    await expect(site(page)).toContainText('Quanh đây không còn đất trống.');
    await next(page);
    await expect(page.getByLabel('Tên nước')).toBeVisible();
    await app.close();
  });
});

test('all steps fit into the smallest window', async () => {
  const { app, page } = await open();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(960, 600));
  await page.waitForFunction(() => innerWidth === 960);
  const fits = async (step: string) => {
    expect([step, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('main, .work, .work > *')].every((one) => one.scrollWidth <= one.clientWidth + 1))]).toEqual([step, true]);
    for (const one of await page.locator('main .foot button, main .setup-foot button').all()) {
      const box = (await one.boundingBox())!;
      expect([step, box.y >= 0 && box.y + box.height <= 600 && box.x + box.width <= 960]).toEqual([step, true]);
    }
    await shot(page, `small-${step}`);
  };
  await pick(page, 'dien-chau');
  await page.getByRole('checkbox', { name: /Hoan Châu/ }).check();
  await fits('land');
  await next(page);
  await name(page, 'W'.repeat(24), 'W'.repeat(24));
  await fits('make');
  await next(page);
  await answerAll(page);
  await fits('sum');
  await app.close();
});

test('from free land into a game of one’s own', async () => {
  const { app, page } = await open();
  await pick(page, 'an-bien');
  await page.getByRole('checkbox', { name: /Hải Đông/ }).check();
  await next(page);
  await name(page, '  Đông   Hải ', 'Lê Thành');
  await page.getByRole('button', { name: 'Tam giác', exact: true }).click();
  await page.getByRole('button', { name: 'Ngôi sao', exact: true }).click();
  await shot(page, 'found-make');
  await next(page);
  await answerAll(page);
  await expect(page.getByRole('heading', { name: 'Lê Thành, vua nước Đông Hải' })).toBeVisible();
  await expect(page.getByText('Đầu năm 966. Kinh đô An Biên, 2 tỉnh.')).toBeVisible();
  await page.getByRole('radio', { name: 'Khó' }).first().check();
  await shot(page, 'found-sum');
  await button(page, 'Bắt đầu').dblclick();
  await mapReady(page);
  const state = await stateOf(page);
  const { map } = (await firstWorld(dir)).bundle;
  const own = state.factions[state.player]!;
  expect(own).toMatchObject({ id: 'founded', name: 'Đông Hải', king: 'Lê Thành', flag: { design: 'wedge', emblem: 'star' } });
  expect(state.owner.flatMap((owner, i) => (owner === state.player + 1 ? [map.provinces[i]!.id] : [])).sort()).toEqual(['an-bien', 'hai-dong']);
  expect([state.difficulty, state.boons.length, state.story.length]).toEqual(['hard', 5, 5]);
  await expect(page.locator('.game-screen')).toHaveCount(1);
  await page.getByRole('button', { name: /Đông Hải/ }).first().click();
  await expect(page.getByRole('region', { name: 'Nước', exact: true })).toContainText('Vua Lê Thành');
  await shot(page, 'found-game');
  await app.close();
});

test('in place of the default lord', async () => {
  const { app, page } = await open();
  await pick(page, 'hoa-lu');
  await next(page);
  // Whoever is gone leaves the name behind.
  await name(page, 'Đinh Bộ Lĩnh', 'Lê Thành');
  await next(page);
  await answerAll(page);
  await button(page, 'Bắt đầu').click();
  await mapReady(page);
  const { factions, player } = await stateOf(page);
  expect([factions[player]?.id, factions.some(({ id }) => id === 'dinh-bo-linh')]).toEqual(['founded', false]);
  await app.close();
});

test('names that cannot be used are explained, all others are shown as they are written', async () => {
  const { app, page } = await open();
  await pick(page, 'an-bien');
  await next(page);
  const field = page.locator('.names label').first();
  await name(page, '   ', 'Lê Thành');
  await expect(field).toContainText('Chưa đặt tên.');
  await expect(button(page, 'Tiếp')).toBeDisabled();
  await name(page, 'trần lãm'.normalize('NFD'), 'Lê Thành');
  await expect(field).toContainText('Tên này đã có sứ quân khác dùng.');
  await expect(button(page, 'Tiếp')).toBeDisabled();
  await name(page, 'x'.repeat(25), 'Lê Thành');
  await expect(field).toContainText('24');
  await expect(button(page, 'Tiếp')).toBeDisabled();
  await name(page, '<b>&', '<i>&amp;');
  await next(page);
  await answerAll(page);
  await expect(page.getByRole('heading', { name: '<i>&amp;, vua nước <b>&' })).toBeVisible();
  await button(page, 'Bắt đầu').click();
  await mapReady(page);
  expect((await stateOf(page)).factions.at((await stateOf(page)).player)?.name).toBe('<b>&');
  await page.getByRole('button', { name: /<b>&/ }).first().click();
  await expect(page.getByRole('region', { name: 'Nước', exact: true })).toContainText('Vua <i>&amp;');
  await app.close();
});

test('going back keeps everything', async () => {
  const { app, page } = await open();
  await pick(page, 'an-bien');
  await page.getByRole('checkbox', { name: /Hải Đông/ }).check();
  await next(page);
  await name(page, 'Đông Hải', 'Lê Thành');
  await page.getByRole('button', { name: 'Tam giác', exact: true }).click();
  await next(page);
  const questions: string[] = [];
  for (let i = 0; i < 5; i++) {
    questions.push(await page.locator('.tale h2').innerText());
    await page.locator('.answer').nth(1).click();
    await next(page);
  }
  const told = await page.locator('.life li').allInnerTexts();
  await page.getByRole('radio', { name: 'Dễ' }).check();
  for (let i = 4; i >= 0; i--) {
    await back(page);
    await expect(page.locator('.tale h2')).toHaveText(questions[i]!);
    await expect(page.locator('.answer').nth(1)).toHaveAttribute('aria-pressed', 'true');
  }
  await back(page);
  await expect(page.getByLabel('Tên nước')).toHaveValue('Đông Hải');
  await expect(page.getByRole('button', { name: 'Tam giác', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await back(page);
  await expect(page.getByRole('checkbox', { name: /Hải Đông/ })).toBeChecked();
  for (let i = 0; i < 7; i++) await next(page);
  expect(await page.locator('.life li').allInnerTexts()).toEqual(told);
  await expect(page.getByRole('radio', { name: 'Dễ' })).toBeChecked();
  await app.close();
});

test('a saved game of one’s own is only given up when asked, and the other one never', async () => {
  const userData = newUserData();
  const world = await firstWorld(dir);
  const fileOf = (mode: string) => path.join(userData, 'saves', `${FIRST}${mode}.json`);
  mkdirSync(path.join(userData, 'saves'));
  const flag = { design: 'plain', emblem: null, second: '#f3c64f', ink: '#fff6df' };
  writeFileSync(fileOf(''), toSave(world.bundle, startGame(world, { player: 'tran-lam', difficulty: 'normal', seed: 1 })));
  writeFileSync(fileOf('--founded'), toSave(world.bundle, startGame(world, { player: '', difficulty: 'normal', seed: 1, founding: { name: 'Cũ', king: 'Cũ', color: '#ef8577', flag, replaces: null, land: ['an-bien'] } })));
  const [other, old] = [readFileSync(fileOf(''), 'utf8'), readFileSync(fileOf('--founded'), 'utf8')];
  const { app, page } = await open(userData);
  await pick(page, 'co-loa');
  await next(page);
  await name(page, 'Đông Hải', 'Lê Thành');
  await next(page);
  await answerAll(page);
  // The second click of a double click does not answer the question.
  await button(page, 'Bắt đầu').dblclick();
  await expect(page.getByRole('alertdialog')).toContainText('ván theo chiến dịch vẫn còn');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Thôi' }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(readFileSync(fileOf('--founded'), 'utf8')).toBe(old);
  await button(page, 'Bắt đầu').click();
  await button(page, 'Bỏ ván cũ, bắt đầu').click();
  await mapReady(page);
  await expect.poll(() => readFileSync(fileOf('--founded'), 'utf8').includes('Đông Hải')).toBe(true);
  expect(readFileSync(fileOf(''), 'utf8')).toBe(other);
  await app.close();
});

test('a country of one’s own that wins is told of to the end', async () => {
  const { app, page } = await open();
  await pick(page, 'an-bien');
  await next(page);
  await name(page, 'Đông Hải', 'Lê Thành');
  await next(page);
  await answerAll(page);
  await button(page, 'Bắt đầu').click();
  await mapReady(page);
  await changeState(page, (s) => {
    s.owner.forEach((owner, province) => { if (owner !== s.player + 1 && province < 10) s.history.changes.push({ turn: 5, province, owner: s.player + 1, how: 'taken' }); });
    s.turn = 80;
    s.outcome = 'won';
  });
  const end = page.getByRole('dialog', { name: 'Kết thúc ván' });
  await expect(end.locator('.film')).toBeVisible();
  await button(page, 'Bỏ qua').click();
  await expect(end.locator('.lapse')).toBeVisible();
  await button(page, 'Bỏ qua').click();
  await expect(end.locator('.end-page header')).toContainText('Lê Thành, vua nước Đông Hải');
  await expect(end.locator('.end-page header .flag')).toBeVisible();
  await expect(end.locator('.versus')).toContainText('Cùng năm với chính sử');
  await expect(end.locator('.history')).toHaveCount(0);
  await shot(page, 'found-end');
  await app.close();
});
