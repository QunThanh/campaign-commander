import { connected, joinable, type NewCountry } from '../../core/founding.ts';
import type { World } from '../../core/rules.ts';

export type Land = Pick<NewCountry, 'replaces' | 'land'>;

export const NO_LAND: Land = { replaces: null, land: [] };

/** What is chosen after a click on a province. */
export function pickLand(w: World, { land }: Land, province: string): Land {
  const { campaign, map } = w.bundle;
  const owner = campaign.owners[province];
  if (owner !== undefined) return { replaces: owner, land: [] };
  if (province === land[0]) return NO_LAND;
  // Whatever hung on a province that is given up goes with it.
  if (land.includes(province)) return { replaces: null, land: connected(w, land.filter((id) => id !== province)) };
  if (joinable(w, land).includes(province)) return { replaces: null, land: [...land, province] };
  return map.provinces.some(({ id }) => id === province) ? { replaces: null, land: [province] } : { replaces: null, land };
}

/** Ids of all provinces the new country will hold. */
export const provincesOf = ({ bundle: { campaign, map } }: World, { replaces, land }: Land): string[] =>
  (replaces === null ? land : map.provinces.flatMap(({ id }) => (campaign.owners[id] === replaces ? [id] : [])));

/** The seat of the new country, or undefined before any land is chosen. */
export function seatOf({ bundle: { campaign } }: World, { replaces, land }: Land): string | undefined {
  return replaces === null ? land[0] : campaign.factions.find(({ id }) => id === replaces)?.capital;
}
