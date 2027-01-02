import { expect, test, type Page } from '@playwright/test';
import { changeState, closeStops, mapReady, openCountry, shot, stateOf, stopReady } from './helpers.ts';
import { launchApp, newUserData, openCampaign } from './launch.ts';

const popup = (page: Page) => page.locator('.event');
const watch = (page: Page): string[] => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  return errors;
};
const setTyranny = (page: Page, value: number) => changeState(page, (s, by: number) => { s.factions[s.player]!.tyranny = by; }, value);

test('a tyrant is punished by all at once, can only give, and the war is still there after the app was closed', async () => {
  const userData = newUserData();
  const { app, page } = await openCampaign({}, userData);
  const errors = watch(page);
  await setTyranny(page, 100);
  await expect(page.locator('.tyrant')).toHaveClass(/hot/);
  await page.getByRole('button', { name: 'Hết lượt' }).click();
  const dialog = page.getByRole('alertdialog', { name: /cùng thảo phạt bạn/ });
  await expect(dialog).toBeVisible();
  await stopReady(page);
  const state = await stateOf(page);
  const war = state.wars.find(({ isPunitive }) => isPunitive)!;
  const all = [war.sides[0], ...war.helpers[0].map(({ faction }) => faction)];
  expect(war.sides[1]).toBe(state.player);
  await expect(dialog.locator('.party li')).toHaveCount(all.length);
  for (const faction of all) await expect(dialog.locator('.party')).toContainText(state.factions[faction]!.name);
  await shot(page, 'tyranny-punished');

  await dialog.getByRole('button', { name: /^Nhường đất, trả tiền/ }).click();
  const table = page.getByRole('region', { name: 'Hòa đàm phán', exact: true });
  await expect(table.getByRole('heading', { name: 'Xin hòa với liên minh' })).toBeVisible();
  await expect(table.getByRole('group', { name: 'Mình đưa', exact: true })).toBeVisible();
  await expect(table.getByRole('group', { name: 'Mình đòi', exact: true })).toHaveCount(0);
  await expect(table.getByLabel(/^Đòi tiền/)).toHaveCount(0);
  await table.getByLabel(/^Đưa tiền/).fill('300');
  await expect(table.locator('.tiles')).toContainText('Đang đưa1');
  await expect(table.locator('.problem')).toHaveCount(0);
  await shot(page, 'tyranny-terms');
  await table.getByRole('button', { name: 'Thôi', exact: true }).click();

  await closeStops(page);
  const front = page.locator('.front.punish');
  await expect(front).toContainText('Thảo phạt');
  await front.click();
  const talk = page.locator('.panel.talk');
  await expect(talk.getByRole('heading', { name: 'Liên minh thảo phạt' })).toBeVisible();
  await expect(talk).toContainText('cần 80%');
  await expect(talk).toContainText('cần 50%');
  await expect(talk.getByRole('button', { name: 'Xin hàng' })).toBeVisible();
  await expect(talk.getByRole('group', { name: 'Kêu gọi đồng minh' })).toHaveCount(0);
  await shot(page, 'tyranny-front');
  const before = await stateOf(page);
  expect(errors).toEqual([]);
  await app.close();

  const again = await launchApp({}, userData);
  await again.page.getByRole('button', { name: 'Chơi tiếp, lượt 2' }).click();
  await mapReady(again.page);
  expect((await stateOf(again.page)).wars).toEqual(before.wars);
  await expect(again.page.locator('.front.punish')).toBeVisible();
  await again.app.close();
});

test('the bar says what it means, a war says what it adds, and a warning comes with who could punish', async () => {
  const { app, page } = await openCampaign();
  const errors = watch(page);
  await setTyranny(page, 62);
  const stat = page.locator('.tyrant');
  await expect(stat).toHaveClass(/warm/);
  await expect(stat).toContainText('62%');
  await stat.hover();
  await expect(stat.locator('.purse')).toBeVisible();
  await expect(stat.locator('.step.now')).toContainText('Láng giềng ghét dần');
  await shot(page, 'tyranny-bar');
  await page.mouse.move(700, 600);

  const state = await stateOf(page);
  const name = state.factions.find((one, i) => i !== state.player && one.kind === 'major')!.name;
  await openCountry(page, name);
  const panel = page.locator('.panel.details');
  await expect(panel.getByRole('meter', { name: 'Bạo ngược', exact: true })).toBeVisible();
  await shot(page, 'tyranny-country');
  await panel.getByRole('button', { name: 'Tuyên chiến', exact: true }).click();
  const question = page.getByRole('alertdialog', { name: 'Tuyên chiến' });
  await expect(question.getByRole('meter', { name: 'Bạo ngược của bạn sẽ tăng' })).toHaveAttribute('aria-valuetext', '62% → 77% (+15)');
  await shot(page, 'tyranny-war');
  await question.getByRole('button', { name: 'Tuyên chiến', exact: true }).click();
  await expect(popup(page)).toContainText('Các nước sắp cùng nhau đánh bạn');
  await stopReady(page);
  await expect(popup(page).getByRole('meter', { name: 'Bạo ngược', exact: true })).toHaveAttribute('aria-valuenow', '77');
  await shot(page, 'tyranny-warning');
  await popup(page).getByRole('button', { name: 'Xem quốc gia' }).click();
  await expect(panel).toContainText('Từ 100% thì các nước cùng thảo phạt bạn');
  await shot(page, 'tyranny-own');
  expect(errors).toEqual([]);
  await app.close();
});

test('whoever is asked to punish somebody can join at once', async () => {
  const { app, page } = await openCampaign();
  const errors = watch(page);
  // A neighbour everybody resents, with the player beside it.
  await page.evaluate(() => {
    const { game } = (globalThis as unknown as { __e2e: { game: import('../../src/core/game.ts').Game } }).__e2e;
    const state = structuredClone(game.state);
    const lands = state.owner.flatMap((owner, province) => (owner === state.player + 1 ? [province] : []));
    const near = lands.flatMap((province) => [...(game.world.graph.neighbours[province] ?? [])]).map((province) => (state.owner[province] ?? 0) - 1)
      .find((one) => one >= 0 && one !== state.player && state.factions[one]?.kind === 'major')!;
    state.factions[near]!.tyranny = 100;
    game.replace(state);
  });
  await page.getByRole('button', { name: 'Hết lượt' }).click();
  const dialog = page.getByRole('alertdialog', { name: /^Cùng thảo phạt/ });
  await expect(dialog).toBeVisible();
  await stopReady(page);
  await shot(page, 'tyranny-call');
  await dialog.getByRole('button', { name: /^Tham gia/ }).click();
  await expect(dialog).toHaveCount(0);
  const state = await stateOf(page);
  expect(state.wars.some(({ isPunitive, helpers }) => isPunitive && helpers[0].some(({ faction }) => faction === state.player))).toBe(true);
  await closeStops(page);
  await page.locator('.front.punish').click();
  await expect(page.locator('.panel.talk')).toContainText('Phe bạn đủ 50% thì được đòi đất, tiền.');
  await shot(page, 'tyranny-helping');
  expect(errors).toEqual([]);
  await app.close();
});
