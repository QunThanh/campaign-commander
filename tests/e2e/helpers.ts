import type { Page } from '@playwright/test';
import type { Game } from '../../src/core/game.ts';
import type { GameState } from '../../src/core/state.ts';
import type { View } from '../../src/core/view.ts';
import type { CardBox } from '../../src/render/cards.ts';

/** Test hook set by the map screen when the app runs with E2E=1. */
export interface E2EHook { game: Game; view: () => View; moveTo: (view: View) => void; missing: () => string[]; cards: () => CardBox[] }
type HookWindow = typeof globalThis & { __e2e?: E2EHook };

export const mapReady = (page: Page) => page.waitForFunction(() => (globalThis as HookWindow).__e2e !== undefined);

export const stateOf = (page: Page): Promise<GameState> => page.evaluate(() => (globalThis as HookWindow).__e2e!.game.state);

/** Puts a changed copy of the state into the game. `change` runs in the page, so it can only use its arguments. */
export const changeState = <T = undefined>(page: Page, change: (state: GameState, value: T) => void, value?: T): Promise<void> =>
  page.evaluate(([code, given]) => {
    const { game } = (globalThis as HookWindow).__e2e!;
    const state = structuredClone(game.state);
    // eslint-disable-next-line no-new-func
    (new Function(`return (${code})`)() as (s: GameState, v: unknown) => void)(state, given);
    game.replace(state);
  }, [change.toString(), value] as const);

/** Cards of corps on the map, in pixels of the map. */
export const cardsOf = (page: Page): Promise<CardBox[]> => page.evaluate(() => [...(globalThis as HookWindow).__e2e!.cards()]);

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

/** Colours of the visible page at some points, as [r, g, b]. */
export async function colorsAt(page: Page, points: { x: number; y: number }[]): Promise<number[][]> {
  const png = await page.screenshot({ scale: 'css' });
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
