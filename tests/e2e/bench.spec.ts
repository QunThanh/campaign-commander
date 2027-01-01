import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { Game } from '../../src/core/game.ts';
import type { View } from '../../src/core/view.ts';
import type { E2EHook } from './helpers.ts';
import { openCampaign } from './launch.ts';
import { livePacks } from './packsDir.ts';

test('10,000 provinces stay smooth while panning and changing 200 owners per frame', async () => {
  test.setTimeout(60_000);
  const { app, page } = await openCampaign({ PACKS_DIR: path.resolve('packs-stress') });
  for (const zoom of [0.2, 1, 4]) {
    const frames = await page.evaluate(async (k) => {
      const { game, view, moveTo } = (globalThis as unknown as { __e2e: { game: Game; view: () => View; moveTo: (v: View) => void } }).__e2e;
      const count = game.state.owner.length;
      const factions = game.state.factions.length;
      const times: number[] = [];
      const start = performance.now();
      let last = start;
      let frame = 0;
      await new Promise<void>((done) => {
        const step = () => {
          const now = performance.now();
          // The first frames include image loading.
          if (frame > 10) times.push(now - last);
          last = now;
          const t = (now - start) / 1000;
          const owner = [...game.state.owner];
          for (let i = 0; i < 200; i++) owner[(frame * 211 + i * 47) % count] = ((frame + i) % factions) + 1;
          game.replace({ ...game.state, owner });
          const v = view();
          moveTo({ ...v, k, x: 4096 + Math.sin(t) * 900 - v.w / k / 2, y: 2048 + Math.cos(t) * 500 - v.h / k / 2 });
          frame++;
          if (now - start < 3000) return void requestAnimationFrame(step);
          done();
        };
        requestAnimationFrame(step);
      });
      return times.sort((a, b) => a - b);
    }, zoom);
    const median = frames[Math.floor(frames.length * 0.5)] ?? Infinity;
    const p99 = frames[Math.floor(frames.length * 0.99)] ?? Infinity;
    console.log(`zoom ${zoom}: median ${median.toFixed(1)} ms, 99% ${p99.toFixed(1)} ms, ${frames.length} frames`);
    expect.soft(median).toBeLessThanOrEqual(17);
    expect.soft(p99).toBeLessThanOrEqual(20);
  }
  await app.close();
});

test('no long frames while a turn of 10,000 provinces at war is worked out', async () => {
  const { app, page } = await openCampaign({ PACKS_DIR: path.resolve('packs-stress') });
  await page.waitForTimeout(1000);
  const { busy, result, save } = await page.evaluate(async () => {
    const { game } = (globalThis as unknown as { __e2e: { game: Game } }).__e2e;
    const state = structuredClone(game.state);
    const none = { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0, killedBy: {} };
    state.wars = state.factions.slice(1).map((_, i) => ({ sides: [i, i + 1], since: 1, stakes: [none, none], helpers: [[], []], quiet: [0, 0] }));
    game.replace(state);
    const nextFrame = () => new Promise<number>((done) => requestAnimationFrame(done));
    for (let i = 0; i < 20; i++) await nextFrame();
    const [whileBusy, after]: [number[], number[]] = [[], []];
    let last = await nextFrame();
    [...document.querySelectorAll('button')].find((button) => button.textContent === 'Hết lượt')?.click();
    while (after.length < 40) {
      const wasBusy = game.isBusy;
      const now = await nextFrame();
      (wasBusy && game.isBusy ? whileBusy : game.state.turn > 1 ? after : whileBusy).push(now - last);
      last = now;
    }
    return { busy: whileBusy, result: after[0] ?? 0, save: Math.max(...after.slice(1)) };
  });
  console.log(`turn: ${busy.length} frames, longest ${Math.max(...busy).toFixed(1)} ms; frame with the result ${result.toFixed(1)} ms; longest after it ${save.toFixed(1)} ms`);
  expect(busy.length).toBeGreaterThan(2);
  expect(Math.max(...busy)).toBeLessThanOrEqual(50);
  await app.close();
});

test('no long frames while the days run and 200 corps are on their way', async () => {
  test.setTimeout(60_000);
  // The packs of this bench have no calendar, and without one there are no days.
  const packs = mkdtempSync(path.join(os.tmpdir(), 'packs-days-'));
  cpSync(path.resolve('packs-stress'), packs, { recursive: true });
  const file = path.join(packs, 'campaigns/thu-tai/campaign.json');
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), calendar: { year: 966, month: 1, day: 1, daysPerTurn: 10 } }));
  const { app, page } = await openCampaign({ PACKS_DIR: packs });
  const { times, turn, travellers } = await page.evaluate(async () => {
    const { game, view, moveTo } = (globalThis as unknown as { __e2e: { game: Game; view: () => View; moveTo: (v: View) => void } }).__e2e;
    const { player } = game.state;
    const state = structuredClone(game.state);
    const neighbours = game.world.graph.neighbours;
    const own = [...neighbours.keys()].slice(0, 400);
    for (const at of own) state.owner[at] = player + 1;
    const pattern = state.corps[0]!;
    const orders = own.flatMap((at) => (neighbours[at] ?? []).filter((to) => own.includes(to)).slice(0, 1).map((to) => ({ at, to }))).slice(0, 200);
    state.corps = orders.map(({ at, to }, i) => ({ ...structuredClone(pattern), id: i + 1, number: i + 1, faction: player, at, order: { type: 'move' as const, to } }));
    state.nextCorpsId = orders.length + 1;
    state.wars = [];
    state.factions[player]!.money = 10_000_000;
    game.replace(state);
    const first = game.bundle.map.provinces[own[100]!]!;
    const v = view();
    moveTo({ ...v, k: 1.2, x: first.x - v.w / 2.4, y: first.y - v.h / 2.4 });
    const nextFrame = () => new Promise<number>((done) => requestAnimationFrame(done));
    for (let i = 0; i < 30; i++) await nextFrame();
    const press = (name: string) => [...document.querySelectorAll('button')].find((one) => (one.ariaLabel ?? one.textContent) === name)?.click();
    press('x5');
    press('Chạy');
    const times: number[] = [];
    let last = await nextFrame();
    let { turn } = game.state;
    let skip = 0;
    const start = last;
    while (game.state.turn < 3 && last - start < 15_000) {
      const now = await nextFrame();
      // The frame that takes the result of a turn is measured above.
      if (game.state.turn !== turn) [turn, skip] = [game.state.turn, 3];
      if (skip === 0) times.push(now - last);
      skip = Math.max(0, skip - 1);
      last = now;
    }
    return { times: times.sort((a, b) => a - b), turn: game.state.turn, travellers: orders.length };
  });
  console.log(`days: ${times.length} frames, median ${times[times.length >> 1]?.toFixed(1)} ms, longest ${times.at(-1)?.toFixed(1)} ms`);
  expect([turn, travellers]).toEqual([3, 200]);
  expect(times.at(-1)).toBeLessThanOrEqual(33.4);
  await app.close();
});

test('towns close by stay smooth, full of buildings and people', async () => {
  const { app, page } = await openCampaign({ PACKS_DIR: await livePacks() });
  const { first, runs, density } = await page.evaluate(async () => {
    const { game, view, moveTo, anchor, town } = (globalThis as unknown as { __e2e: E2EHook }).__e2e;
    const state = structuredClone(game.state);
    const all = game.bundle.units.buildings.map(({ id }) => id);
    // Everything belongs to the player, so nothing is hidden and all of it has to be drawn.
    state.owner = state.owner.map(() => state.player + 1);
    state.buildings = state.buildings.map(() => [...all]);
    state.people = state.people.map(() => 100_000);
    game.replace(state);
    const nextFrame = () => new Promise<number>((done) => requestAnimationFrame(done));
    const go = (place: number, k: number, dx = 0, dy = 0) => {
      const v = view();
      const [x, y] = anchor(place)!;
      moveTo({ ...v, k, x: x - v.w / k / 2 + dx, y: y - v.h / k / 2 + dy });
    };
    for (let i = 0; i < 60; i++) await nextFrame();
    // A first flight: nothing of this town is worked out yet.
    const far = game.bundle.map.provinces.findIndex(({ id }) => id === 'phu-yen');
    const flight: number[] = [];
    let last = await nextFrame();
    const from = view().k;
    for (let i = 0; i < 150; i++) {
      go(far, from * (12 / from) ** Math.min(1, i / 30));
      const now = await nextFrame();
      flight.push(now - last);
      last = now;
    }
    const isReady = town(far)?.isReady ?? false;
    const seat = state.factions[state.player]!.capital;
    const measured: { k: number; times: number[] }[] = [];
    for (const k of [8.6, 12, 18, 25]) {
      go(seat, k);
      for (let i = 0; i < 90; i++) { go(seat, k, Math.sin(i / 11) * 12, Math.cos(i / 11) * 8); await nextFrame(); }
      const times: number[] = [];
      let before = await nextFrame();
      for (let i = 0; i < 70; i++) {
        go(seat, k, Math.sin(i / 11) * 12, Math.cos(i / 11) * 8);
        const now = await nextFrame();
        times.push(now - before);
        before = now;
      }
      measured.push({ k, times: times.sort((a, b) => a - b) });
    }
    return { first: isReady ? Math.max(...flight) : Infinity, runs: measured, density: devicePixelRatio };
  });
  console.log(`first flight: longest frame ${first.toFixed(1)} ms, density ${density}`);
  expect.soft(first).toBeLessThanOrEqual(70);
  for (const { k, times } of runs) {
    const [median, p95] = [times[35] ?? Infinity, times[66] ?? Infinity];
    console.log(`towns at ${k}: median ${median.toFixed(1)} ms, 95% ${p95.toFixed(1)} ms`);
    expect.soft(median).toBeLessThanOrEqual(17);
    expect.soft(p95).toBeLessThanOrEqual(20);
  }
  await app.close();
});
