import type { Bundle, MapPack, Point } from '../core/packs/types.ts';
import { placeAt } from '../core/places.ts';
import type { Lod } from '../core/view.ts';
import type { TownSpot } from './town/spot.ts';

/** Where cards, arrows, scenes and names of a province or sea zone have their place, in units of the map. */
export type Anchors = (place: number) => Point | null;

export const middlesOf = (map: MapPack): Anchors => (place) => {
  const found = placeAt(map, place);
  return found ? [found.x, found.y] : null;
};

/** Close by it is the town, which does not stand in the very middle; else, and always at sea, the middle. */
export function anchorsAt({ map }: Pick<Bundle, 'map'>, lod: Lod, spotOf: (province: number) => TownSpot): Anchors {
  const middles = middlesOf(map);
  if (lod !== 'close') return middles;
  return (place) => {
    if (!map.provinces[place]) return middles(place);
    const { x, y } = spotOf(place);
    return [x, y];
  };
}
