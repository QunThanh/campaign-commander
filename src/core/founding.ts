import type { World } from './rules.ts';
import type { OwnFlag } from './state.ts';

/** The id of the country the player has made. No campaign may use it. */
export const FOUNDED = 'founded';
export const LONGEST_NAME = 24;

/** `land` are province ids, the capital first; with `replaces` (a faction id) it is empty. */
export interface NewCountry { name: string; king: string; color: string; flag: OwnFlag; replaces: string | null; land: string[] }
export type LandProblem = 'none' | 'owned' | 'apart' | 'many' | 'unknown';
export type NameProblem = 'empty' | 'long' | 'taken';

const indexOf = ({ bundle: { map } }: World, id: string): number => map.provinces.findIndex((province) => province.id === id);
const isFree = ({ bundle: { campaign } }: World, id: string): boolean => !Object.hasOwn(campaign.owners, id);
const nextTo = (w: World, id: string): string[] =>
  (w.graph.neighbours[indexOf(w, id)] ?? []).flatMap((next) => w.bundle.map.provinces[next]?.id ?? []);

/** `land` without whatever no longer hangs together with its first province. */
export function connected(w: World, land: readonly string[]): string[] {
  const kept = land.slice(0, 1);
  for (const id of kept) {
    const near = nextTo(w, id);
    kept.push(...land.filter((one) => near.includes(one) && !kept.includes(one)));
  }
  return kept;
}

/** Free provinces next to the land, by id. */
export const freeAround = (w: World, land: readonly string[]): string[] =>
  [...new Set(land.flatMap((id) => nextTo(w, id)))].filter((id) => isFree(w, id) && !land.includes(id));

/** Free provinces that may still be added, by id. */
export const joinable = (w: World, land: readonly string[]): string[] =>
  (land.length > (w.bundle.balance.founding?.extra ?? 0) ? [] : freeAround(w, land));

export function landProblem(w: World, { replaces, land }: Pick<NewCountry, 'replaces' | 'land'>): LandProblem | null {
  const { campaign, balance } = w.bundle;
  if (replaces !== null) {
    if (!Object.values(campaign.owners).includes(replaces)) return 'unknown';
    return land.length > 0 ? 'owned' : null;
  }
  if (land.length === 0) return 'none';
  if (land.some((id) => indexOf(w, id) < 0) || new Set(land).size < land.length) return 'unknown';
  if (!land.every((id) => isFree(w, id))) return 'owned';
  if (land.length > 1 + (balance.founding?.extra ?? 0)) return 'many';
  return connected(w, land).length < land.length ? 'apart' : null;
}

/** A name as it is shown: composed letters, single spaces and none around it. */
export const tidyName = (name: string): string => name.normalize('NFC').trim().replace(/\s+/g, ' ');
const plain = (name: string): string => tidyName(name).toLowerCase();

/** What is wrong with the name of a country or its king. `replaces` is the lord who will be gone. */
export function nameProblem({ bundle: { campaign } }: World, name: string, replaces: string | null): NameProblem | null {
  const tidy = tidyName(name);
  if (tidy === '') return 'empty';
  if ([...tidy].length > LONGEST_NAME) return 'long';
  return campaign.factions.some((faction) => faction.id !== replaces && plain(faction.name) === plain(tidy)) ? 'taken' : null;
}
