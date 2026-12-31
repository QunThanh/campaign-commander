import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { random } from '../../src/core/random.ts';
import type { GameState } from '../../src/core/state.ts';
import { tinyPacks } from '../helpers/tinyPacks.ts';
import { changeState, openList, openWar, stateOf, stopReady } from './helpers.ts';
import { openCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

const main = (page: Page) => page.getByRole('main');
const fronts = (page: Page) => main(page).getByRole('region', { name: 'Chiến tranh của bạn', exact: true });
const tiles = (page: Page) => fronts(page).getByRole('button');
const talk = (page: Page, name: string | RegExp = /^Chiến tranh với /) => main(page).getByRole('region', { name });
const act = (page: Page, name: string) => talk(page).getByRole('button', { name, exact: true });

/** Pictures for a look by eye: SHOTS=<folder> npx playwright test fronts. */
const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  const folder = path.resolve(process.env.SHOTS);
  mkdirSync(folder, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(folder, `${name}.png`) });
};
/** The first roll of the dice that is meant. */
const seedWhere = (isMeant: (roll: number) => boolean): number => {
  let seed = 0;
  while (!isMeant(random({ random: seed } as GameState))) seed++;
  return seed;
};

/** Fails the test when the page reports an error. */
const open = async () => {
  const started = await openCampaign({ PACKS_DIR: await writePacks(tinyPacks()) });
  const errors: string[] = [];
  started.page.on('pageerror', (error) => errors.push(error.message));
  started.page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  return { ...started, close: async () => { expect(errors).toEqual([]); await started.app.close(); } };
};
/** I hold c, they hold b. `isWon`: I have taken everything they had instead. */
const fight = (page: Page, { isWon = false, seed = 7 } = {}) => changeState(page, (s, given) => {
  const stake = (land: Record<number, number>, capital: number) => ({ land, capital, landPoints: Object.values(land).reduce((sum, one) => sum + one, 0), men: 5000, killed: given!.isWon ? 5000 : 0 });
  s.owner = [1, 1, 2, 2];
  s.occupier = given!.isWon ? [0, 0, 1, 1] : [0, 2, 1, 0];
  s.wars = [{ sides: [0, 1], since: 4, stakes: [{ ...stake({ 0: 12, 1: 2 }, 0), killed: 0 }, stake({ 2: 2, 3: 12 }, 3)] }];
  if (given!.isWon) s.corps = s.corps.filter(({ faction }) => faction === 0);
  s.factions[0]!.tickets = 2;
  s.turn = 9;
  s.random = given!.seed;
}, { isWon, seed });

test('a war stands beside the small map, and opens with two ways to end it', async () => {
  const { page, close } = await open();
  await expect(fronts(page)).toHaveCount(0);
  await fight(page);
  await expect(tiles(page)).toHaveCount(1);
  const [name] = await tiles(page).evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')));
  expect(name).toMatch(/^Phe Xanh: bạn \d+%, họ \d+%$/);
  const [ours, theirs] = name!.match(/\d+%/g)!;
  await expect(tiles(page)).not.toHaveClass(/ready/);

  await openWar(page, 'Phe Xanh');
  const panel = talk(page, 'Chiến tranh với Phe Xanh');
  await expect(panel).toContainText('Đánh nhau từ lượt 4');
  await expect(panel.getByRole('meter', { name: 'Tiến độ của bạn' })).toHaveAttribute('aria-valuetext', ours!);
  await expect(panel.getByRole('meter', { name: 'Tiến độ của họ' })).toHaveAttribute('aria-valuetext', theirs!);
  expect(await panel.locator('.mark').evaluateAll((all) => all.map((one) => (one as HTMLElement).style.left))).toEqual(['80%', '80%']);
  for (const way of ['Hòa trắng', 'Hòa đàm phán', 'Xem nước này']) await expect(act(page, way)).toBeEnabled();
  await expect(act(page, 'Ra điều kiện')).toHaveCount(0);
  await expect(panel).toContainText('Mỗi lần xin hòa tốn 1 phiếu. Bạn còn 2 phiếu.');
  await shot(page, 'mot-cuoc-chien');

  // The same tile, the cross and Escape close it.
  await openWar(page, 'Phe Xanh');
  await expect(panel).toHaveCount(0);
  await openWar(page, 'Phe Xanh');
  await act(page, 'Đóng').click();
  await expect(panel).toHaveCount(0);
  await openWar(page, 'Phe Xanh');
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);

  await openWar(page, 'Phe Xanh');
  await act(page, 'Xem nước này').click();
  await expect(main(page).getByRole('region', { name: 'Nước', exact: true })).toContainText('Phe Xanh');
  await expect(panel).toHaveCount(0);
  await close();
});

test('a white peace is two clicks away', async () => {
  const { page, close } = await open();
  await fight(page, { seed: seedWhere((roll) => roll < 0.05) });
  await openWar(page, 'Phe Xanh');
  await act(page, 'Hòa trắng').click();
  await expect(page.getByRole('alertdialog', { name: 'Phe Xanh nhận hòa trắng' })).toBeVisible();
  await expect(talk(page)).toHaveCount(0);
  await expect(fronts(page)).toHaveCount(0);
  expect((await stateOf(page)).wars).toEqual([]);
  await close();
});

test('whoever is turned down sees why, and that it cannot ask again at once', async () => {
  const { page, close } = await open();
  await fight(page, { seed: seedWhere((roll) => roll > 0.99) });
  const left = () => page.locator('.notices').evaluate((element) => element.getBoundingClientRect().left);
  const before = await left();
  await openWar(page, 'Phe Xanh');
  // What is told in the middle of the screen stays there.
  expect(await left()).toBe(before);
  await act(page, 'Hòa trắng').click();
  await expect(page.getByRole('alert')).toContainText('Phe Xanh từ chối hòa trắng với bạn.');
  await expect(talk(page)).toBeVisible();
  for (const way of ['Hòa trắng', 'Hòa đàm phán']) {
    await expect(act(page, way)).toBeDisabled();
    await expect(act(page, way)).toContainText('Họ vừa từ chối, phải đợi thêm mới hỏi lại được.');
  }
  await expect(talk(page)).toContainText('Bạn còn 1 phiếu.');
  await shot(page, 'hoa-bi-tu-choi');
  await close();
});

test('a war that is won leads to the table of demands', async () => {
  const { page, close } = await open();
  await fight(page, { isWon: true });
  await expect(tiles(page)).toHaveClass(/ready/);
  await openWar(page, 'Phe Xanh');
  await expect(act(page, 'Hòa đàm phán')).toHaveCount(0);
  await shot(page, 'tu-80-phan-tram');
  await act(page, 'Ra điều kiện').click();
  await expect(main(page).getByRole('region', { name: 'Ra điều kiện' })).toBeVisible();
  await expect(talk(page)).toHaveCount(0);
  await close();
});

test('the small panel goes with its war', async () => {
  const { page, close } = await open();
  await fight(page);
  await openWar(page, 'Phe Xanh');
  await expect(talk(page)).toBeVisible();
  await changeState(page, (s) => { s.wars = []; });
  await expect(talk(page)).toHaveCount(0);
  await expect(fronts(page)).toHaveCount(0);
  await close();
});

/** Five wars, the first of them the newest. Returns the names of the enemies, the oldest war first. */
const fiveWars = async (page: Page): Promise<string[]> => {
  await changeState(page, (s) => {
    const stake = { land: { 0: 10 }, capital: 0, landPoints: 10, men: 1000, killed: 0 };
    const foes = s.factions.flatMap((faction, i) => (i !== s.player && faction.kind === 'major' ? [i] : [])).slice(0, 5);
    s.wars = foes.map((on, i) => ({ sides: [s.player, on], since: 9 - i, stakes: [stake, stake] }));
    s.turn = 12;
    s.factions[s.player]!.tickets = 2;
  });
  const { wars, factions } = await stateOf(page);
  return wars.map(({ sides }) => factions[sides[1]]!.name).reverse();
};

test('the key goes from one war to the next, and does nothing without one', async () => {
  const { app, page } = await openCampaign();
  await page.keyboard.press('3');
  await expect(talk(page)).toHaveCount(0);
  const names = await fiveWars(page);
  for (const name of names) {
    await page.keyboard.press('3');
    await expect(talk(page)).toHaveAttribute('aria-label', `Chiến tranh với ${name}`);
    await expect(fronts(page).getByRole('button', { pressed: true })).toHaveAttribute('aria-label', new RegExp(`^${name}: `));
  }
  await page.keyboard.press('3');
  await expect(talk(page)).toHaveCount(0);
  await main(page).getByRole('button', { name: 'Menu', exact: true }).click();
  await page.keyboard.press('3');
  await page.waitForTimeout(200);
  await expect(talk(page)).toHaveCount(0);
  await app.close();
});

test('five wars find room beside a panel in the smallest window', async () => {
  const { app, page } = await openCampaign();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(960, 600));
  const names = await fiveWars(page);
  await openList(page, 'Ngoại giao');
  await main(page).getByRole('region', { name: 'Ngoại giao' }).getByRole('button', { name: names[0]! }).click();
  await expect(tiles(page)).toHaveCount(5);
  // The newest war is the one beside the small map.
  const boxes = await tiles(page).evaluateAll((all) => all.map((one) => { const { left, right, top, bottom } = one.getBoundingClientRect(); return { name: one.getAttribute('aria-label')!.split(': ')[0]!, left, right, top, bottom }; }));
  const nearest = [...boxes].sort((a, b) => b.bottom - a.bottom || b.right - a.right)[0]!;
  expect(nearest.name).toBe(names.at(-1));
  const panel = (await main(page).getByRole('region', { name: 'Nước', exact: true }).boundingBox())!;
  const mini = (await page.locator('.mini').boundingBox())!;
  for (const { left, right, top, bottom } of [...boxes, ...(await fronts(page).evaluateAll((all) => all.map((one) => { const box = one.getBoundingClientRect(); return { left: box.left, right: box.right, top: box.top, bottom: box.bottom }; })))]) {
    expect(left).toBeGreaterThanOrEqual(panel.x + panel.width);
    expect(right).toBeLessThanOrEqual(mini.x + 0.5);
    expect(top).toBeGreaterThanOrEqual(58);
    expect(bottom).toBeLessThanOrEqual(600);
  }
  await openWar(page, names[2]!);
  const small = (await talk(page).boundingBox())!;
  expect(small.x).toBeGreaterThanOrEqual(panel.x + panel.width);
  expect(small.y).toBeGreaterThanOrEqual(58);
  await shot(page, 'nam-cuoc-chien-960');
  // Not a dry run: whatever lies over the button would take the click.
  const { refusals, wars } = await stateOf(page);
  await act(page, 'Hòa trắng').click();
  await expect.poll(async () => { const now = await stateOf(page); return now.refusals.length + (wars.length - now.wars.length); }).toBe(refusals.length + 1);
  if (await page.locator('.event').count() > 0) await stopReady(page);
  await app.close();
});
