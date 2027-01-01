import { friendly } from './diplomacy.ts';
import type { World } from './rules.ts';
import { holderOf, type GameState } from './state.ts';

export interface Sight {
  /** Whether the country knows what stands inside of the walls: where it, an ally or a vassal owns the land or holds it now. */
  knowsTown: (province: number) => boolean;
  /** The buildings it may know of, in the order of the state. Elsewhere it is the town itself and what stands outside of it. */
  knownBuildings: (province: number) => readonly string[];
}

/** What a country may know of all towns. What is the same for every province is worked out once. */
export function sightOf({ bundle: { balance, units } }: World, s: GameState, viewer: number): Sight {
  const isFriend = s.factions.map((_, faction) => friendly(s, faction, viewer));
  const visible = new Set([balance.buildings.citadel, ...units.buildings.flatMap(({ id, isInside }) => (isInside ? [] : [id]))]);
  const knowsTown = (province: number): boolean => (isFriend[(s.owner[province] ?? 0) - 1] ?? false) || (isFriend[holderOf(s, province) - 1] ?? false);
  return {
    knowsTown,
    knownBuildings: (province) => {
      const built = s.buildings[province] ?? [];
      return knowsTown(province) ? built : built.filter((id) => visible.has(id));
    },
  };
}
