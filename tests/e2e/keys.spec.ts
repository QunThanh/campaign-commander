import { expect, test, type Page } from '@playwright/test';
import { tinyPacks } from '../helpers/tinyPacks.ts';
import { cardsOf, changeState, clickMap, colorsAt, openList, stateOf, worldToPage } from './helpers.ts';
import { openCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

const open = async () => openCampaign({ PACKS_DIR: await writePacks(tinyPacks()) });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** Longer than the pause that keeps a double click from ending two turns. */
const settle = (page: Page) => page.waitForTimeout(700);
const pickCorps = async (page: Page) => {
  await changeState(page, (s) => { s.corps = [{ ...s.corps[0]!, at: 0, order: null, units: [{ ...s.corps[0]!.units[0]!, men: 5000 }] }]; });
  const { x, y } = (await page.locator('.stage').boundingBox())!;
  const card = (await cardsOf(page)).find(({ corps }) => corps !== null)!;
  await clickMap(page, { x: x + card.cx, y: y + card.cy });
};

test('Space ends the turn, wherever the mouse is and whatever was pressed last', async () => {
  const { app, page } = await open();
  await page.mouse.move(700, 300);
  await page.keyboard.press('Space');
  await expect(page.getByText('Lượt 2', { exact: true })).toBeVisible();
  await settle(page);
  // Over the panels, with a button that has the focus.
  await openList(page, 'Quân của bạn');
  await page.keyboard.press('Space');
  await expect(page.getByText('Lượt 3', { exact: true })).toBeVisible();
  await settle(page);
  await expect(page.getByRole('region', { name: 'Quân của bạn' })).toBeVisible();
  expect((await stateOf(page)).turn).toBe(3);
  await app.close();
});

test('Space does not end the turn while the player types or is asked something', async () => {
  const { app, page } = await open();
  await clickMap(page, await worldToPage(page, 18, 8));
  await button(page, 'Tuyển quân').click();
  await page.getByRole('spinbutton', { name: 'Số lính' }).press('Space');
  await button(page, 'Menu').click();
  await page.keyboard.press('Space');
  await expect(page.getByRole('dialog', { name: 'Menu' })).toContainText('Phím cách');
  await settle(page);
  expect((await stateOf(page)).turn).toBe(1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Space');
  await expect(page.getByText('Lượt 2', { exact: true })).toBeVisible();
  await app.close();
});

test('A chooses the attack for the corps that is picked, and gives it up again', async () => {
  const { app, page } = await open();
  await page.keyboard.press('a');
  await pickCorps(page);
  const attack = button(page, 'Tiến công');
  await expect(attack).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('a');
  await expect(attack).toHaveAttribute('aria-pressed', 'true');
  // With Caps Lock on.
  await page.keyboard.press('Shift+A');
  await expect(attack).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('a');
  await clickMap(page, await worldToPage(page, 2, 12));
  await expect.poll(async () => (await stateOf(page)).corps[0]?.order).toEqual({ type: 'attack', to: 2 });
  // Too few men to attack: the key does no more than the button.
  await changeState(page, (s) => { s.corps[0]!.order = null; s.corps[0]!.units[0]!.men = 20; });
  await expect(attack).toBeDisabled();
  await page.keyboard.press('a');
  await expect(attack).toHaveAttribute('aria-pressed', 'false');
  await app.close();
});

test('the country whose panel is open stands out on the map', async () => {
  const { app, page } = await open();
  const [theirs, ours, sea] = [await worldToPage(page, 18, 12), await worldToPage(page, 18, 8), await worldToPage(page, 5, -3)];
  const light = async () => (await colorsAt(page, [theirs, ours, sea])).map((color) => color.reduce((sum, channel) => sum + channel, 0));
  const plain = await light();
  await openList(page, 'Ngoại giao');
  await page.getByRole('main').getByRole('button', { name: /Phe Xanh/ }).first().click();
  await expect(page.getByRole('region', { name: 'Nước', exact: true })).toBeVisible();
  await expect.poll(async () => (await light())[0]! > plain[0]! * 1.1).toBe(true);
  // Nothing else changes.
  expect((await light()).slice(1)).toEqual(plain.slice(1));
  await button(page, 'Đóng').click();
  await expect.poll(light).toEqual(plain);
  await app.close();
});
