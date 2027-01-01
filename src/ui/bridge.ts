import type { SaveStore } from '../../electron/saves.ts';
import type { PackSource } from '../core/packs/source.ts';

/** What electron/preload.ts puts on the window. */
interface Bridge { packs: PackSource; saves: SaveStore; isScrollNatural?: () => Promise<boolean>; isE2E: boolean }

const bridge = globalThis as unknown as Bridge;

export const packSource: PackSource = bridge.packs;
export const saves: SaveStore = bridge.saves;

/** Whether the system scrolls a page along with the fingers. */
export async function isScrollNatural(): Promise<boolean> {
  try {
    return (await bridge.isScrollNatural?.()) ?? true;
  } catch {
    return true;
  }
}

/** Gives end-to-end tests access to live state. Does nothing in normal use. */
export function exposeForTests(value: unknown, name = '__e2e'): void {
  if (bridge.isE2E) Object.assign(globalThis, { [name]: value });
}

/** Decides everything left to chance in a new game. Always the same in tests. */
export function newSeed(): number {
  if (bridge.isE2E) return 1;
  return crypto.getRandomValues(new Uint32Array(1))[0] ?? 1;
}
