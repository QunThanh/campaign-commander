import path from 'node:path';
import { expect, test } from '@playwright/test';
import type { Game } from '../../src/core/game.ts';
import type { View } from '../../src/core/view.ts';
import { openCampaign } from './launch.ts';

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
    const none = { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0 };
    state.wars = state.factions.slice(1).map((_, i) => ({ sides: [i, i + 1], since: 1, stakes: [none, none] }));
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
