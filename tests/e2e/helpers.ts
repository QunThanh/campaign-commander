import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import type { Game } from '../../src/core/game.ts';
import type { GameState, TurnEvent } from '../../src/core/state.ts';
import type { View } from '../../src/core/view.ts';
import type { CardBox } from '../../src/render/cards.ts';
import type { ShownTown } from '../../src/render/overlay.ts';

/** Test hook set by the map screen when the app runs with E2E=1. */
export interface E2EHook { game: Game; view: () => View; moveTo: (view: View) => void; missing: () => string[]; cards: () => CardBox[]; town: (province: number) => ShownTown | null; anchor: (place: number) => [number, number] | null }
type HookWindow = typeof globalThis & { __e2e?: E2EHook };

/** The map is there and takes clicks, which it does not in its first moment. */
export const mapReady = (page: Page) => page.waitForFunction(() => {
  const screen = document.querySelector<HTMLElement>('.game-screen');
  return (globalThis as HookWindow).__e2e !== undefined && screen !== null && !screen.inert;
});

export const stateOf = (page: Page): Promise<GameState> => page.evaluate(() => (globalThis as HookWindow).__e2e!.game.state);
export const viewOf = (page: Page): Promise<View> => page.evaluate(() => (globalThis as HookWindow).__e2e!.view());

/** Puts a changed copy of the state into the game. `change` runs in the page, so it can only use its arguments. */
export const changeState = <T = undefined>(page: Page, change: (state: GameState, value: T) => void, value?: T): Promise<void> =>
  page.evaluate(([code, given]) => {
    const { game } = (globalThis as HookWindow).__e2e!;
    const state = structuredClone(game.state);
    // eslint-disable-next-line no-new-func
    (new Function(`return (${code})`)() as (s: GameState, v: unknown) => void)(state, given);
    game.replace(state);
  }, [change.toString(), value] as const);

/** Waits until the last change is painted: cards are where the last frame has put them. */
const painted = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** Cards of corps on the map, in pixels of the map. */
export const cardsOf = async (page: Page): Promise<CardBox[]> => {
  await painted(page);
  return page.evaluate(() => [...(globalThis as HookWindow).__e2e!.cards()]);
};

/** Position of a province centre in page pixels. */
export const screenOf = (page: Page, id: string): Promise<{ x: number; y: number }> =>
  page.evaluate((provinceId) => {
    const { game, view } = (globalThis as HookWindow).__e2e!;
    const province = game.bundle.map.provinces.find((p) => p.id === provinceId)!;
    const box = document.querySelector('canvas')!.getBoundingClientRect();
    const v = view();
    return { x: box.left + (province.x - v.x) * v.k, y: box.top + (province.y - v.y) * v.k };
  }, id);

export const worldToPage = (page: Page, x: number, y: number): Promise<{ x: number; y: number }> =>
  page.evaluate(([wx, wy]) => {
    const box = document.querySelector('canvas')!.getBoundingClientRect();
    const v = (globalThis as HookWindow).__e2e!.view();
    return { x: box.left + (wx! - v.x) * v.k, y: box.top + (wy! - v.y) * v.k };
  }, [x, y]);

export const setOwner = (page: Page, provinceId: string, factionId: string | null): Promise<void> =>
  page.evaluate(([province, faction]) => {
    const { game } = (globalThis as HookWindow).__e2e!;
    const { state } = game;
    const owner = [...state.owner];
    // Nobody's land is 0, which is what an unknown id gives.
    owner[game.bundle.map.provinces.findIndex((p) => p.id === province)] = state.factions.findIndex((f) => f.id === faction) + 1;
    game.replace({ ...state, owner });
  }, [provinceId, factionId] as const);

export const setOverlayVisible = (page: Page, visible: boolean): Promise<void> =>
  page.evaluate((show) => {
    const overlay = document.querySelector<HTMLElement>('canvas[data-layer="overlay"]');
    if (overlay) overlay.style.visibility = show ? 'visible' : 'hidden';
  }, visible);

type Spot = { x: number; y: number };
/** Moves the map when a panel lies over the given point, as the player would. Returns where the point is now. */
const uncover = async (page: Page, spot: Spot): Promise<Spot> => {
  const now = await page.evaluate(({ x, y }) => {
    if (document.elementFromPoint(x, y)?.closest('.stage')) return { x, y };
    const { view, moveTo } = (globalThis as HookWindow).__e2e!;
    // Right of the panels, below the notices.
    const free = { x: (484 + innerWidth) / 2, y: innerHeight * 0.55 };
    const v = view();
    moveTo({ ...v, x: v.x + (x - free.x) / v.k, y: v.y + (y - free.y) / v.k });
    return free;
  }, spot);
  await painted(page);
  return now;
};

/** Clicks the map at a point given in page pixels. */
export const clickMap = async (page: Page, spot: Spot): Promise<void> => {
  const { x, y } = await uncover(page, spot);
  await page.mouse.click(x, y);
};

/** Opens a list from the buttons at the left. */
export const openList = (page: Page, name: string): Promise<void> => page.getByRole('navigation', { name: 'Danh sách' }).getByRole('button', { name, exact: true }).click();

/** What the map shows: 'Đất nước', 'Ngoại giao', 'Lính tuyển được' or 'Ổn định'. */
export const showMap = (page: Page, name: string): Promise<void> => page.getByRole('group', { name: 'Kiểu bản đồ' }).getByRole('button', { name, exact: true }).click();

/** Opens the panel of a country the way the player does, by a click on its land on the map of relations. The map is left as it was. */
export const openCountry = async (page: Page, name: string): Promise<void> => {
  const before = await viewOf(page);
  await showMap(page, 'Ngoại giao');
  const provinces = await page.evaluate((wanted) => {
    const { owner, factions } = (globalThis as HookWindow).__e2e!.game.state;
    const faction = factions.findIndex((one) => one.alive && one.name === wanted);
    return owner.flatMap((one, province) => (one === faction + 1 ? [province] : []));
  }, name);
  for (const province of provinces) {
    await page.evaluate((index) => {
      const { game, view, moveTo } = (globalThis as HookWindow).__e2e!;
      const { x, y } = game.bundle.map.provinces[index]!;
      const v = view();
      moveTo({ ...v, x: x - (484 + innerWidth) / 2 / v.k, y: y - (innerHeight * 0.55) / v.k });
    }, province);
    await painted(page);
    // Somewhere on its land that no card and no panel covers.
    const spot = await page.evaluate((index) => {
      const { game, view, cards } = (globalThis as HookWindow).__e2e!;
      const v = view();
      const { x, y } = game.bundle.map.provinces[index]!;
      const box = document.querySelector('canvas')!.getBoundingClientRect();
      const steps = Array.from({ length: 41 }, (_, i) => (i - 20) * 6);
      const spots = steps.flatMap((dx) => steps.map((dy) => ({ sx: (x - v.x) * v.k + dx, sy: (y - v.y) * v.k + dy, away: Math.hypot(dx, dy) }))).sort((a, b) => a.away - b.away);
      const found = spots.find(({ sx, sy }) => game.provinceAt(v.x + sx / v.k, v.y + sy / v.k, 0) === index
        && !cards().some((card) => Math.abs(sx - card.cx) < card.w / 2 + 12 && Math.abs(sy - card.cy) < card.h / 2 + 12)
        && document.elementFromPoint(box.left + sx, box.top + sy)?.closest('.stage'));
      return found ? { x: box.left + found.sx, y: box.top + found.sy } : null;
    }, province);
    if (!spot) continue;
    await page.mouse.click(spot.x, spot.y);
    await showMap(page, 'Đất nước');
    await page.evaluate((view) => (globalThis as HookWindow).__e2e!.moveTo(view), before);
    return;
  }
  throw new Error(`no land of ${name} can be clicked`);
};

/** Opens or closes the small panel of the war with a country. */
export const openWar = (page: Page, name: string): Promise<void> => page.getByRole('region', { name: 'Chiến tranh của bạn', exact: true }).getByRole('button', { name: `${name}: bạn` }).click();

/** From a game back to the menu of campaigns. */
export const leaveGame = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: 'Chọn chiến dịch' }).click();
};

/** Colours of the map at some points, as [r, g, b], without what lies on top of it. */
export async function colorsAt(page: Page, points: { x: number; y: number }[]): Promise<number[][]> {
  const png = await page.screenshot({ scale: 'css', style: '.shade, .hud, .mini, .missing { visibility: hidden !important; }' });
  return page.evaluate(async ([data, at]) => {
    const bytes = Uint8Array.from(atob(data as string), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes]));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    return (at as { x: number; y: number }[]).map((p) => [...context.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data.slice(0, 3)]);
  }, [png.toString('base64'), points] as const);
}

export const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export const isClose = (actual: number[] | undefined, hex: string, tolerance = 3): boolean =>
  actual !== undefined && rgb(hex).every((channel, i) => Math.abs(channel - (actual[i] ?? NaN)) <= tolerance);

/** A pop-up about an event takes nothing in its first moment, so that nobody answers it by accident. */
export const stopReady = (page: Page) => page.waitForFunction(() => document.querySelector('.event[data-ready="true"]') !== null);

/** Closes the pop-up that is shown and waits until it is gone, or another one is there. */
export const nextStop = async (page: Page): Promise<void> => {
  await stopReady(page);
  const title = await page.locator('.event h2').innerText();
  await page.keyboard.press('Escape');
  await page.waitForFunction((old) => document.querySelector('.event h2')?.textContent !== old, title);
};

/** Reads and closes every pop-up of the last turn, once its battles are over. Does nothing when there is none. */
export const closeStops = async (page: Page): Promise<void> => {
  await painted(page);
  await page.waitForFunction(() => document.querySelector('.watching') === null);
  while (await page.locator('.event').count() > 0) await nextStop(page);
};

/** The next turn brings these events, and changes nothing else but what `change` does. That one runs in the page, so it can only use its argument. */
export const nextTurnBrings = (page: Page, events: readonly TurnEvent[], change: (state: GameState) => void = () => {}): Promise<void> =>
  page.evaluate(([given, code]) => {
    const { game } = (globalThis as HookWindow).__e2e!;
    const own = game as unknown as { runTurn: (state: GameState) => Promise<{ state: GameState; events: readonly TurnEvent[] }> };
    const before = own.runTurn;
    // Made now: later the page forbids it.
    // eslint-disable-next-line no-new-func
    const apply = new Function(`return (${code})`)() as (s: GameState) => void;
    own.runTurn = async (state) => {
      own.runTurn = before;
      const next = { ...structuredClone(state), turn: state.turn + 1 };
      apply(next);
      return { state: next, events: given };
    };
  }, [events, change.toString()] as const);

/** The sounds that have begun since the app was started. */
export const soundsOf = (page: Page): Promise<string[]> => page.evaluate(() => [...((globalThis as { __sounds?: string[] }).__sounds ?? [])]);

/** Pictures for a look by eye: SHOTS=<folder> npx playwright test. */
export const shot = async (page: Page, name: string) => {
  if (!process.env.SHOTS) return;
  const folder = path.resolve(process.env.SHOTS);
  mkdirSync(folder, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(folder, `${name}.png`) });
};
