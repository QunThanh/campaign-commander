import type { Context } from '../pen.ts';
import type { House } from '../plan.ts';

/** What differs between the towns of two times, besides the pictures of the pack. */
export interface Look {
  ground: string; street: string;
  /** From the lowest layer up; what comes after the second only shows close up. */
  roads: readonly (readonly [color: string, width: number, dash?: number[]])[];
  /** The picture of a house. */
  houseOf: (house: House) => string;
  /** `health`: 0 to 100. What is missing lies as rubble. `isFine`: with the lines that would be thinner than a pixel from further away. */
  wall: (c: Context, health: number, bends: readonly number[], isFine: boolean) => void;
  moat: (c: Context, bends: readonly number[], isFine: boolean) => void;
}
