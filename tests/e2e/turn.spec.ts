import { expect, test } from '@playwright/test';
import { startGame } from '../../src/core/setup.ts';
import { runTurn } from '../../src/core/turn.ts';
import { stateOf } from './helpers.ts';
import { openCampaign } from './launch.ts';
import { firstWorld } from './world.ts';

test('three turns on the other thread end exactly like three turns here', async () => {
  const { app, page } = await openCampaign();
  const button = page.getByRole('button', { name: 'Hết lượt' });
  for (const turn of [2, 3, 4]) {
    await button.click();
    await expect(page.getByText(`Lượt ${turn}`, { exact: true })).toBeVisible();
    await expect(button).toBeEnabled();
  }
  const world = await firstWorld();
  let expected = startGame(world, { player: world.bundle.campaign.defaultFaction, difficulty: 'normal', seed: 1 });
  for (let i = 0; i < 3; i++) expected = runTurn(world, expected).state;
  expect(await stateOf(page)).toEqual(expected);
  await app.close();
});

test('a double click ends one turn, not two', async () => {
  const { app, page } = await openCampaign();
  await page.getByRole('button', { name: 'Hết lượt' }).dblclick();
  await expect(page.getByText('Lượt 2', { exact: true })).toBeVisible();
  await page.waitForTimeout(900);
  await expect(page.getByText('Lượt 2', { exact: true })).toBeVisible();
  await app.close();
});

test('a turn that fails says so and leaves the game as it was', async () => {
  const { app, page } = await openCampaign();
  const before = await stateOf(page);
  await page.evaluate(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function crash(this: Worker) {
      Worker.prototype.postMessage = send;
      queueMicrotask(() => this.dispatchEvent(new ErrorEvent('error')));
    };
  });
  const button = page.getByRole('button', { name: 'Hết lượt' });
  await button.click();
  await expect(page.getByRole('alert')).toHaveText('Lượt này không tính được. Ván chưa thay đổi, bạn thử lại nhé.');
  expect(await stateOf(page)).toEqual(before);
  await button.click();
  await expect(page.getByText('Lượt 2', { exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await app.close();
});
