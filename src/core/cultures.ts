import type { Campaign } from './packs/types.ts';
import { random } from './random.ts';
import type { World } from './rules.ts';
import type { GameState } from './state.ts';

/** Shares are whole percents, so that what the player reads is what counts. */
const PERCENT = 100;

/** The culture most people of a province belong to, or '' when the campaign does not say. */
export function mainCulture(cultures: Campaign['provinceCultures'][string] | undefined): string {
  if (cultures === undefined || typeof cultures === 'string') return cultures ?? '';
  return Object.entries(cultures).sort(([, a], [, b]) => b - a)[0]?.[0] ?? '';
}

/** The shares exactly as the campaign gives them. */
export function culturesOf(cultures: Campaign['provinceCultures'][string] | undefined): Record<string, number> {
  if (typeof cultures === 'string') return { [cultures]: 1 };
  return { ...cultures };
}

/** Where two cultures meet, some people belong to the other one. Provinces whose shares are written in the campaign keep them. */
export function mixCultures({ bundle: { campaign, map, balance }, graph }: World, s: GameState): Record<string, number>[] {
  const given = map.provinces.map(({ id }) => campaign.provinceCultures[id]);
  return given.map((own, province) => {
    if (typeof own !== 'string') return culturesOf(own);
    const others = [...new Set((graph.neighbours[province] ?? []).map((next) => mainCulture(given[next])))].filter((culture) => culture !== '' && culture !== own);
    if (others.length === 0) return culturesOf(own);
    const share = Math.floor(random(s) * (balance.cultureMix * PERCENT + 1)) / PERCENT;
    if (share === 0) return culturesOf(own);
    return { [own]: 1 - share, ...Object.fromEntries(others.map((culture) => [culture, share / others.length])) };
  });
}
