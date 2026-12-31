import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { random } from '../../src/core/random.ts';
import type { TurnEvent } from '../../src/core/state.ts';
import { changeState, mapReady, nextStop, openList, stopReady, nextTurnBrings, soundsOf, stateOf } from './helpers.ts';
import { launchApp, newUserData, startCampaign } from './launch.ts';
import { livelyPacks } from './packsDir.ts';

const FIRST = 'loan-12-su-quan-su-chep';
let dir = '';
test.beforeAll(async () => { dir = await livelyPacks(); });

/** Fails the test when the page reports an error, such as a sound that is not allowed to play. */
const launch = async (userData = newUserData()) => {
  const { app, page } = await launchApp({ PACKS_DIR: dir }, userData);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  return { app, page, userData, close: async () => { expect(errors).toEqual([]); await app.close(); } };
};
/** In a game, with nothing heard yet but what goes before it. */
const open = async () => {
  const started = await launch();
  await startCampaign(started.page);
  return started;
};
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const popup = (page: Page) => page.locator('.event');
const heard = async (page: Page) => (await soundsOf(page)).filter((id) => id !== 'opening');
const endTurn = async (page: Page, events: (me: number) => TurnEvent[]) => {
  const { player } = await stateOf(page);
  await nextTurnBrings(page, events(player));
  await button(page, 'Hết lượt').click();
};
const other = (me: number) => (me === 0 ? 1 : 0);

test('the stories have their music', async () => {
  const { page, close } = await launch();
  await button(page, /^Ván mới: /).first().click();
  expect(await soundsOf(page)).toEqual([]);
  await button(page, 'Kể chuyện đời tôi').click();
  await expect.poll(() => soundsOf(page)).toEqual(['opening']);
  await close();
});

test('a declaration of war is heard with its pop-up', async () => {
  const { page, close } = await open();
  await endTurn(page, (me) => [{ type: 'warDeclared', by: other(me), on: me, just: false }]);
  await expect(popup(page)).toBeVisible();
  await expect.poll(() => heard(page)).toEqual(['war']);
  await close();
});

test('an offer that is put aside and looked at again is heard only once', async () => {
  const { page, close } = await open();
  await changeState(page, (s) => { s.peaceOffers = [{ from: s.player === 0 ? 1 : 0, terms: null }]; });
  await expect(popup(page)).toBeVisible();
  await stopReady(page);
  await page.keyboard.press('Escape');
  await expect(popup(page)).toHaveCount(0);
  await page.locator('.waiting').click();
  await expect(popup(page)).toBeVisible();
  await page.waitForTimeout(300);
  expect(await heard(page)).toEqual(['stop']);
  await close();
});

test('the small gong rings once in a turn with two pop-ups, and again in the next turn', async () => {
  const { page, close } = await open();
  const bad = (me: number): TurnEvent[] => [{ type: 'riot', province: 0 }, { type: 'destroyed', corps: 1, faction: me, province: 0 }];
  await changeState(page, (s) => { s.owner[0] = s.player + 1; });
  for (const count of [1, 2]) {
    await endTurn(page, bad);
    await expect(popup(page)).toBeVisible();
    await nextStop(page);
    await expect(popup(page)).toBeVisible();
    await nextStop(page);
    await expect(popup(page)).toHaveCount(0);
    await expect.poll(() => heard(page)).toEqual(Array.from({ length: count }, () => 'stop'));
  }
  await close();
});

test('good news without a pop-up have their sound', async () => {
  const { page, close } = await open();
  await endTurn(page, (me) => [{ type: 'allied', by: other(me), with: me, accepted: true }]);
  await expect.poll(() => heard(page)).toEqual(['ally']);
  await close();
});

test('the horns sound for a war of my own', async () => {
  const { page, close } = await open();
  const { player, factions } = await stateOf(page);
  const on = factions.findIndex(({ alive, kind }, i) => alive && kind === 'major' && i !== player);
  await openList(page, 'Ngoại giao');
  await page.getByRole('region', { name: 'Ngoại giao' }).getByRole('button', { name: new RegExp(factions[on]!.name) }).first().click();
  await button(page, 'Tuyên chiến').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Tuyên chiến' }).click();
  await expect.poll(async () => (await stateOf(page)).wars.length).toBeGreaterThan(0);
  await expect.poll(() => heard(page)).toEqual(['declare']);
  await close();
});

test('turned off in the menu it stays silent, also after the app was closed', async () => {
  const { app, page, userData } = await open();
  await button(page, 'Menu').click();
  await page.getByRole('checkbox', { name: 'Bật tiếng' }).uncheck();
  await button(page, 'Chọn chiến dịch').click();
  await expect(page.getByRole('list', { name: 'Chiến dịch' })).toBeVisible();
  await app.close();

  const again = await launch(userData);
  await button(again.page, 'Cài đặt').click();
  await expect(again.page.getByRole('checkbox', { name: 'Bật tiếng' })).not.toBeChecked();
  await button(again.page, 'Quay lại').click();
  await button(again.page, /^Chơi tiếp/).first().click();
  await mapReady(again.page);
  await endTurn(again.page, (me) => [{ type: 'warDeclared', by: other(me), on: me, just: false }]);
  await expect(popup(again.page)).toBeVisible();
  await again.page.waitForTimeout(500);
  expect(await soundsOf(again.page)).toEqual([]);
  await again.close();
});

test('the end of a game has its music once, and again when it is seen again', async () => {
  const { app, page, userData } = await open();
  await changeState(page, (s) => { s.outcome = 'won'; });
  await expect.poll(() => heard(page)).toEqual(['victory']);
  await button(page, 'Bỏ qua').click();
  await button(page, 'Về menu').click();
  await expect(page.getByRole('list', { name: 'Chiến dịch' })).toBeVisible();
  await app.close();
  const file = path.join(userData, 'saves', `${FIRST}.json`);
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), outcome: 'won' }));

  const again = await launch(userData);
  await button(again.page, /^Chơi tiếp/).first().click();
  await mapReady(again.page);
  await expect(button(again.page, 'Xem lại')).toBeVisible();
  await again.page.waitForTimeout(500);
  expect(await soundsOf(again.page)).toEqual([]);
  await button(again.page, 'Xem lại').click();
  await expect.poll(() => soundsOf(again.page)).toEqual(['victory']);
  await again.close();
});

/** A country that likes me takes my offer, whatever the chance is. */
const winAlly = async (page: Page) => {
  let seed = 0;
  while (random({ random: seed } as Parameters<typeof random>[0]) >= 0.05) seed++;
  await changeState(page, (s, roll) => {
    const ally = s.factions.findIndex(({ kind }, i) => i !== s.player && kind === 'major');
    s.wars = [];
    s.opinions = { [[s.player, ally].sort((a, b) => a - b).join('-')]: 80 };
    s.factions[s.player]!.tickets = 2;
    s.random = roll;
  }, seed);
  const { player, factions } = await stateOf(page);
  const { name } = factions.find(({ kind }, i) => i !== player && kind === 'major')!;
  await openList(page, 'Ngoại giao');
  await page.getByRole('region', { name: 'Ngoại giao' }).getByRole('button', { name }).first().click();
  await button(page, 'Liên minh').click();
  await expect.poll(async () => (await stateOf(page)).alliances.some(({ sides }) => sides.includes(player))).toBe(true);
  return name;
};

test('a new ally is heard once, with its pop-up or without it', async () => {
  const first = await open();
  const name = await winAlly(first.page);
  await expect(popup(first.page)).toContainText(`${name} nhận lời liên minh`);
  await expect(popup(first.page).locator('.picture img')).toBeVisible();
  await expect.poll(() => heard(first.page)).toEqual(['ally']);
  await stopReady(first.page);
  await nextStop(first.page);
  await expect(popup(first.page)).toHaveCount(0);
  expect(await heard(first.page)).toEqual(['ally']);
  await first.close();

  const { page, close } = await launch();
  await button(page, 'Cài đặt').click();
  await page.getByRole('main', { name: 'Cài đặt' }).getByRole('checkbox', { name: 'Có đồng minh mới' }).uncheck();
  await button(page, 'Quay lại').click();
  await startCampaign(page);
  await winAlly(page);
  await expect.poll(() => heard(page)).toEqual(['ally']);
  await expect(popup(page)).toHaveCount(0);
  await openList(page, 'Nhật ký');
  await expect(page.getByRole('region', { name: 'Nhật ký' })).toContainText(`Bạn và ${name} đã liên minh.`);
  await close();
});
