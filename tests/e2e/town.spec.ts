import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { ShownTown } from '../../src/render/overlay.ts';
import { cardsOf, changeState, nextTurnBrings, shot, stateOf, viewOf, type E2EHook } from './helpers.ts';
import { openCampaign } from './launch.ts';
import { livePacks } from './packsDir.ts';

type HookWindow = typeof globalThis & { __e2e?: E2EHook };
const CLOSE = 14;

/** Puts the town of a province in the middle of what the panels leave free. */
const visit = (page: Page, province: number, k = CLOSE) => page.evaluate(([index, zoom]) => {
  const { view, moveTo, anchor } = (globalThis as HookWindow).__e2e!;
  // Twice: where a town stands is only asked for close by.
  for (let i = 0; i < 2; i++) {
    const v = view();
    const [x, y] = anchor(index!)!;
    moveTo({ ...v, k: zoom!, x: x - (v.w + 440) / zoom! / 2, y: y - v.h / zoom! / 2 });
  }
}, [province, k]);
const townOf = (page: Page, province: number): Promise<ShownTown | null> => page.evaluate((index) => (globalThis as HookWindow).__e2e!.town(index), province);
const ready = (page: Page, province: number) => expect.poll(async () => (await townOf(page, province))?.isReady, { timeout: 15_000 }).toBe(true);
const sorted = (list: readonly string[] = []) => [...list].sort();

/** The campaign with live packs, and every complaint of the page. */
const open = async (change?: (dir: string) => Promise<void>) => {
  const dir = await livePacks();
  await change?.(dir);
  const { app, page } = await openCampaign({ PACKS_DIR: dir });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  const state = await stateOf(page);
  const seat = state.factions[state.player]!.capital;
  return { app, page, errors, seat, close: async () => { expect(errors).toEqual([]); await app.close(); } };
};

test('an own town shows exactly what stands in it, also what is built later', async () => {
  const { page, seat, close } = await open();
  await visit(page, seat);
  await ready(page, seat);
  const standing = async () => sorted((await stateOf(page)).buildings[seat]);
  const drawn = async () => sorted((await townOf(page, seat))?.drawn);
  await expect.poll(drawn).toEqual(await standing());
  expect((await townOf(page, seat))?.isHidden).toBe(false);
  await changeState(page, (s, province) => { s.works[province] = { building: 'truong', left: 1, turns: 2, paid: 0 }; }, seat);
  await expect.poll(drawn).toEqual(await standing());
  await changeState(page, (s, province) => { s.works[province] = null; s.buildings[province] = [...s.buildings[province]!, 'truong']; }, seat);
  await expect.poll(drawn).toContain('truong');
  await close();
});

test('the town of somebody else tells nothing of its inside, until it is taken', async () => {
  const { page, close } = await open();
  const { player, owner } = await stateOf(page);
  const foreign = owner.findIndex((one) => one > 0 && one !== player + 1);
  await changeState(page, (s, province) => { s.buildings[province] = ['thanh', 'tuong', 'trai', 'ruong']; }, foreign);
  await visit(page, foreign);
  await ready(page, foreign);
  await expect.poll(async () => sorted((await townOf(page, foreign))?.drawn)).toEqual(['ruong', 'tuong']);
  expect((await townOf(page, foreign))?.isHidden).toBe(true);
  await shot(page, 'town-hidden');
  await changeState(page, (s, province) => { s.occupier[province] = s.player + 1; }, foreign);
  await expect.poll(async () => sorted((await townOf(page, foreign))?.drawn)).toEqual(['ruong', 'thanh', 'trai', 'tuong']);
  expect((await townOf(page, foreign))?.isHidden).toBe(false);
  await close();
});

test('close by, cards stand at the town and can be picked, and arrows start there', async () => {
  const { page, seat, close } = await open();
  await visit(page, seat);
  await ready(page, seat);
  const mine = (await cardsOf(page)).filter(({ province, corps }) => province === seat && corps !== null);
  expect(mine.length).toBeGreaterThan(0);
  const [card] = mine;
  const anchor = await page.evaluate((index) => (globalThis as HookWindow).__e2e!.anchor(index), seat);
  const view = await viewOf(page);
  expect(Math.abs(card!.cx - (anchor![0] - view.x) * view.k)).toBeLessThan(2);
  const stage = (await page.locator('canvas').first().boundingBox())!;
  await page.mouse.click(stage.x + card!.cx, stage.y + card!.cy);
  await expect(page.getByRole('region', { name: 'Quân đoàn', exact: true })).toBeVisible();

  // On its way the card is half way along its arrow, which runs from town to town.
  const beside = await page.evaluate((index) => (globalThis as HookWindow).__e2e!.game.world.graph.neighbours[index]![0]!, seat);
  await visit(page, seat, 9);
  await changeState(page, (s, [corps, to]) => {
    s.corps = s.corps.map((one) => (one.id === corps ? { ...one, order: { type: 'move' as const, to: to! } } : one));
  }, [card!.corps!, beside]);
  const ends = await page.evaluate((places) => places.map((place) => (globalThis as HookWindow).__e2e!.anchor(place)!), [seat, beside]);
  const moved = (await cardsOf(page)).find(({ corps }) => corps === card!.corps);
  const now = await viewOf(page);
  const [from, to] = ends.map(([x, y]) => [(x - now.x) * now.k, (y - now.y) * now.k] as const);
  const [whole, left, right] = [Math.hypot(from![0] - to![0], from![1] - to![1]), Math.hypot(moved!.cx - from![0], moved!.cy - from![1]), Math.hypot(moved!.cx - to![0], moved!.cy - to![1])];
  expect(Math.min(left, right)).toBeGreaterThan(whole * 0.15);
  expect(left + right).toBeLessThan(whole * 1.6);
  await shot(page, 'town-arrow');
  await close();
});

test('packs without drawings and mountains can be zoomed into all the same', async () => {
  const { page, seat, close } = await open(async (dir) => {
    await rm(path.join(dir, 'symbols/ban-do-tac-chien/town'), { recursive: true });
    await rm(path.join(dir, 'maps/bac-bo/hills.json'));
  });
  await visit(page, seat, 36);
  await ready(page, seat);
  expect((await viewOf(page)).k).toBe(36);
  // Walls and moats need no drawing.
  const { drawn } = (await townOf(page, seat))!;
  const { buildings } = await stateOf(page);
  expect(sorted(drawn)).toEqual(sorted(buildings[seat]!.filter((id) => ['tuong', 'hao', 'ruong'].includes(id))));
  await close();
});

test('a fight is played at the town it is about', async () => {
  const { page, seat, close } = await open();
  await visit(page, seat);
  await ready(page, seat);
  const { player } = await stateOf(page);
  const foe = player === 0 ? 1 : 0;
  await nextTurnBrings(page, [{ type: 'assault', province: seat, attacker: foe, defender: player, factions: [foe, player], won: false, attackersLost: 700, defendersLost: 420, wall: 0, joint: 0, landed: false }]);
  await page.getByRole('button', { name: 'Hết lượt', exact: true }).click();
  await expect(page.locator('.watching')).toBeVisible();
  await shot(page, 'town-fight');
  await expect(page.locator('.watching')).toHaveCount(0);
  await close();
});

test('in a later time the names change with the look', async () => {
  const { page, seat, close } = await open(async (dir) => {
    for (const id of ['loan-12-su-quan', 'loan-12-su-quan-su-chep']) {
      const file = path.join(dir, 'campaigns', id, 'campaign.json');
      await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')), era: 'can-dai' }));
    }
  });
  await changeState(page, (s, province) => { s.buildings[province] = ['thanh', 'tuong', 'hao']; }, seat);
  await visit(page, seat);
  await ready(page, seat);
  await expect.poll(async () => sorted((await townOf(page, seat))?.drawn)).toEqual(['hao', 'thanh', 'tuong']);
  const at = await page.evaluate((index) => { const { anchor, view } = (globalThis as HookWindow).__e2e!; const v = view(); const [x, y] = anchor(index)!; return [(x - v.x) * v.k, (y - v.y) * v.k]; }, seat);
  const stage = (await page.locator('canvas').first().boundingBox())!;
  await page.mouse.click(stage.x + at[0]!, stage.y + at[1]!);
  await expect(page.getByRole('button', { name: 'Lô cốt', exact: true })).toBeVisible();
  await close();
});
