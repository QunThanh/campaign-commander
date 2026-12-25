import type { MapPack } from './packs/types.ts';

/**
 * Where a corps can be. Provinces come first, then the sea zones, so a place below the number of provinces
 * is also a province index. Like province indexes, places exist at runtime only: files name them by id.
 */
export interface Place { id: string; name: string; px: number; x: number; y: number }

export const placeAt = (map: MapPack, index: number): Place | undefined => map.provinces[index] ?? map.seas[index - map.provinces.length];
