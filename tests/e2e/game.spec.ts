import { expect, test, type Page } from '@playwright/test';
import { clickMap, closeStops, mapReady, openList, openWar, screenOf, stateOf } from './helpers.ts';
import { launchApp, newUserData, openCampaign } from './launch.ts';

const side = (page: Page) => page.getByRole('main');
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const clickProvince = async (page: Page, id: string) => { await clickMap(page, await screenOf(page, id)); };

/** Collects everything the page complains about. */
const watch = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  return errors;
};
const endTurn = async (page: Page) => {
  const { turn } = await stateOf(page);
  await button(page, 'Hết lượt').click();
  await expect(page.getByText(`Lượt ${turn + 1}`, { exact: true })).toBeVisible();
  await closeStops(page);
  await expect(button(page, 'Hết lượt')).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
};

test('a whole war with mouse and buttons, saved in the middle', async () => {
  test.setTimeout(60_000);
  const userData = newUserData();
  const { app, page } = await openCampaign({}, userData);
  const errors = watch(page);

  // Somebody has to stay at home while the others attack.
  await clickProvince(page, 'hoa-lu');
  await button(page, 'Tuyển quân').click();
  await button(page, 'Bộ binh').click();
  await expect.poll(async () => (await stateOf(page)).corps.filter(({ faction }) => faction === 0).length).toBe(4);

  // A neighbour whose land in the hills has no wall.
  await clickProvince(page, 'da-giang');
  await button(page, /^Xem nước /).click();
  await button(page, 'Gây thù').click();
  await expect(side(page).getByText('Đang gây thù, còn 30 lượt.')).toBeVisible();
  await endTurn(page);
  await button(page, 'Tuyên chiến').click();
  await side(page).getByRole('alertdialog').getByRole('button', { name: 'Tuyên chiến' }).click();
  // There is only this one war.
  await openWar(page, '');
  await expect(side(page).getByRole('region', { name: /^Chiến tranh với / }).getByRole('meter')).toHaveCount(2);

  const own = side(page).getByRole('region', { name: 'Quân của bạn' });
  for (const number of [1, 2, 3]) {
    await openList(page, 'Quân của bạn');
    await own.getByRole('button', { name: new RegExp(`^Quân đoàn ${number},`) }).click();
    await button(page, 'Tiến công').click();
    await clickProvince(page, 'da-giang');
    await expect(side(page).getByRole('region', { name: 'Quân đoàn', exact: true }).getByText(/^Tiến công /)).toBeVisible();
  }
  await openList(page, 'Nhật ký');
  const log = side(page).getByRole('region', { name: 'Nhật ký' });
  let hasFought = false;
  for (let turn = 0; turn < 5 && !hasFought; turn++) {
    await endTurn(page);
    hasFought = (await log.getByText(/Bên đánh mất|khi chạm trán/).count()) > 0;
  }
  expect(hasFought).toBe(true);
  const before = await stateOf(page);
  await app.close();

  const again = await launchApp({}, userData);
  const moreErrors = watch(again.page);
  await again.page.getByRole('button', { name: `Chơi tiếp, lượt ${before.turn}` }).click();
  await mapReady(again.page);
  expect(await stateOf(again.page)).toEqual(before);
  for (let i = 0; i < 10; i++) await endTurn(again.page);
  expect((await stateOf(again.page)).turn).toBe(before.turn + 10);
  expect([...errors, ...moreErrors]).toEqual([]);
  await again.app.close();
});
