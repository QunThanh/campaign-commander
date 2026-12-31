import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { leaveGame, mapReady, openList, stateOf } from './helpers.ts';
import type { NewCountry } from '../../src/core/founding.ts';
import { toSave } from '../../src/core/save.ts';
import { startGame } from '../../src/core/setup.ts';
import { launchApp, newUserData, openCampaign } from './launch.ts';
import { foundingPacks } from './packsDir.ts';
import { firstWorld } from './world.ts';

const FIRST = 'loan-12-su-quan-su-chep';
const saveFile = (userData: string) => path.join(userData, 'saves', `${FIRST}.json`);
const endTurn = async (page: Page, next: number) => {
  await page.getByRole('button', { name: 'Hết lượt' }).click();
  await expect(page.getByText(`Lượt ${next}`, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hết lượt' })).toBeEnabled();
};

test('a game goes on after the app was closed', async () => {
  const userData = newUserData();
  const { app, page } = await launchApp({}, userData);
  await page.getByRole('button', { name: 'Ván mới: Loạn 12 sứ quân', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Đinh Bộ Lĩnh' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Vừa' })).toBeChecked();
  await expect(page.getByText('Nước máy mạnh hơn 25%')).toBeVisible();
  await page.getByRole('radio', { name: 'Trần Lãm' }).check();
  await page.getByRole('radio', { name: 'Khó', exact: false }).and(page.locator('[value="hard"]')).check();
  await page.getByRole('button', { name: 'Bắt đầu', exact: true }).click();
  await mapReady(page);
  await endTurn(page, 2);
  await endTurn(page, 3);
  const before = await stateOf(page);
  expect([before.factions[before.player]?.id, before.difficulty]).toEqual(['tran-lam', 'hard']);
  await app.close();

  const again = await launchApp({}, userData);
  await again.page.getByRole('button', { name: 'Chơi tiếp, lượt 3' }).click();
  await mapReady(again.page);
  await expect(again.page.getByText('Lượt 3', { exact: true })).toBeVisible();
  expect(await stateOf(again.page)).toEqual(before);
  await openList(again.page, 'Nhật ký');
  const log = again.page.getByRole('region', { name: 'Nhật ký' });
  await expect(log).toContainText('Nhật ký không được lưu cùng ván');
  await endTurn(again.page, 4);
  await expect(log).not.toContainText('Nhật ký không được lưu cùng ván');
  await again.app.close();
});

for (const [text, reason, question] of [
  ['{ hỏng', 'Ván đã lưu bị hỏng nên không mở được.', ''],
  ['{"format":99}', 'Ván đã lưu từ phiên bản khác của game nên không mở được.', 'Ván đã lưu sẽ mất'],
] as const) {
  test(`a save that does not open is explained and does not block a new game: ${text}`, async () => {
    const userData = newUserData();
    mkdirSync(path.join(userData, 'saves'));
    writeFileSync(saveFile(userData), text);
    const { app, page } = await launchApp({}, userData);
    await expect(page.getByText(reason)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Chơi tiếp' })).toHaveCount(0);
    // The faulty file is only replaced once a new game really starts.
    await page.getByRole('button', { name: 'Ván mới' }).first().click();
    expect(readFileSync(saveFile(userData), 'utf8')).toBe(text);
    await page.getByRole('button', { name: 'Bắt đầu', exact: true }).click();
    if (question) {
      await expect(page.getByRole('alertdialog')).toContainText(question);
      expect(readFileSync(saveFile(userData), 'utf8')).toBe(text);
      await page.getByRole('button', { name: 'Bỏ ván cũ, bắt đầu' }).click();
    }
    await mapReady(page);
    await expect.poll(() => readFileSync(saveFile(userData), 'utf8').length).toBeGreaterThan(1000);
    await app.close();
  });
}

test('a save that cannot be read is told apart from none, and asked about', async () => {
  const userData = newUserData();
  // Reading a folder as a file fails, as a locked file does.
  mkdirSync(saveFile(userData), { recursive: true });
  const { app, page } = await launchApp({}, userData);
  await expect(page.getByText('Không đọc được file ván đã lưu.')).toBeVisible();
  await page.getByRole('button', { name: 'Ván mới' }).first().click();
  await page.getByRole('button', { name: 'Bắt đầu', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toContainText('Ván đã lưu sẽ mất');
  await app.close();
});

test('starting anew asks before a game is lost, and the menu knows the turn at once', async () => {
  const { app, page } = await openCampaign();
  await endTurn(page, 2);
  await leaveGame(page);
  await expect(page.getByRole('button', { name: 'Chơi tiếp, lượt 2' })).toBeVisible();
  await page.getByRole('button', { name: 'Ván mới' }).first().click();
  await page.getByRole('button', { name: 'Bắt đầu', exact: true }).click();
  await expect(page.getByText('Ván đang chơi ở lượt 2 sẽ mất. Bắt đầu ván mới?')).toBeVisible();
  await page.getByRole('button', { name: 'Thôi' }).click();
  await page.getByRole('button', { name: 'Về menu' }).click();
  await page.getByRole('button', { name: 'Chơi tiếp, lượt 2' }).click();
  await mapReady(page);
  await leaveGame(page);
  await page.getByRole('button', { name: 'Ván mới' }).first().click();
  await page.getByRole('button', { name: 'Bắt đầu', exact: true }).click();
  await page.getByRole('button', { name: 'Bỏ ván cũ, bắt đầu' }).click();
  await mapReady(page);
  await expect(page.getByText('Lượt 1', { exact: true })).toBeVisible();
  await app.close();
});

test('a disk that refuses the save is reported and the game goes on', async () => {
  const userData = newUserData();
  // A file where the folder should be.
  writeFileSync(path.join(userData, 'saves'), '');
  const { app, page } = await openCampaign({}, userData);
  await expect(page.getByRole('alert')).toContainText('Chưa lưu được ván này');
  await endTurn(page, 2);
  await app.close();
});

test('leaving a game that is not on disk tries again, and asks when that fails too', async () => {
  const userData = newUserData();
  writeFileSync(path.join(userData, 'saves'), '');
  const { app, page } = await openCampaign({}, userData);
  await endTurn(page, 2);
  await leaveGame(page);
  const question = page.getByRole('alertdialog', { name: 'Rời ván chưa lưu' });
  await question.getByRole('button', { name: 'Ở lại' }).click();
  await expect(question).toHaveCount(0);
  await leaveGame(page);
  await expect(question).toBeVisible();
  // There is room again.
  rmSync(path.join(userData, 'saves'));
  await question.getByRole('button', { name: 'Ở lại' }).click();
  await leaveGame(page);
  await expect(page.getByRole('button', { name: 'Chơi tiếp, lượt 2' })).toBeVisible();
  await app.close();
});

/** Both ways to play the first campaign, saved on the turns 5 and 7. */
async function twoGames(dir: string): Promise<{ userData: string; fileOf: (mode: '' | '--founded') => string }> {
  const world = await firstWorld(dir);
  const flag = { design: 'gone', emblem: 'gone', second: '#f3c64f', ink: '#fff6df' };
  const founding: NewCountry = { name: 'Đông Hải', king: 'Lê Thành', color: '#ef8577', flag, replaces: null, land: ['an-bien'] };
  const userData = newUserData();
  const fileOf = (mode: '' | '--founded') => path.join(userData, 'saves', `${FIRST}${mode}.json`);
  mkdirSync(path.join(userData, 'saves'));
  const own = startGame(world, { player: 'dinh-bo-linh', difficulty: 'normal', seed: 1 });
  writeFileSync(fileOf(''), toSave(world.bundle, { ...own, turn: 5 }));
  writeFileSync(fileOf('--founded'), toSave(world.bundle, { ...startGame(world, { player: '', difficulty: 'normal', seed: 1, founding }), turn: 7 }));
  return { userData, fileOf };
}

test('each way to play has its own saved game, and neither touches the other', async () => {
  const dir = await foundingPacks();
  const { userData, fileOf } = await twoGames(dir);
  const { app, page } = await launchApp({ PACKS_DIR: dir }, userData);
  const rows = page.getByRole('list', { name: 'Chiến dịch' }).locator('.ways').first().getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Đinh Bộ Lĩnh, lượt 5');
  await expect(rows.nth(1)).toContainText('Đông Hải, lượt 7');
  // The other campaign has no saved games, but can be played both ways as well.
  await expect(page.getByText('Dựng nước của riêng bạn trên bản đồ này')).toHaveCount(1);
  const before = readFileSync(fileOf(''), 'utf8');
  await page.getByRole('button', { name: 'Chơi tiếp Lập quốc, lượt 7' }).click();
  await mapReady(page);
  expect((await stateOf(page)).factions[(await stateOf(page)).player]).toMatchObject({ id: 'founded', name: 'Đông Hải' });
  await endTurn(page, 8);
  await leaveGame(page);
  await expect(rows.nth(1)).toContainText('Đông Hải, lượt 8');
  expect(readFileSync(fileOf(''), 'utf8')).toBe(before);

  const founded = readFileSync(fileOf('--founded'), 'utf8');
  expect(JSON.parse(founded).turn).toBe(8);
  await page.getByRole('button', { name: 'Chơi tiếp, lượt 5' }).click();
  await mapReady(page);
  await endTurn(page, 6);
  await leaveGame(page);
  await expect(rows.nth(0)).toContainText('Đinh Bộ Lĩnh, lượt 6');
  expect(readFileSync(fileOf('--founded'), 'utf8')).toBe(founded);
  await app.close();
});
