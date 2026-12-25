import { applyCommand, type Command, type Problem } from './commands.ts';
import type { Bundle, Tile } from './packs/types.ts';
import type { World } from './rules.ts';
import type { GameState, TurnEvent } from './state.ts';

export interface TurnResult { state: GameState; events: TurnEvent[] }
/** Plays a turn somewhere, here or on another thread. */
export type TurnRunner = (state: GameState) => Promise<TurnResult>;

/** One play-through: the only place where the interface reads and changes the state of a game. */
export class Game {
  readonly world: World;
  /** Goes up on every change, so renderers know when to upload again. */
  revision = 0;

  private readonly runTurn: TurnRunner;
  private readonly indexByPx = new Int32Array(65536).fill(-1);
  private readonly listeners = new Set<() => void>();
  private current: GameState;
  private happened: readonly TurnEvent[] = [];
  private busy = false;

  constructor(world: World, state: GameState, runTurn: TurnRunner) {
    this.world = world;
    this.current = state;
    this.runTurn = runTurn;
    const { provinces, seas } = world.bundle.map;
    [...provinces, ...seas].forEach((place, i) => (this.indexByPx[place.px] = i));
  }

  get bundle(): Bundle { return this.world.bundle; }
  /** Replaced on every change, never modified. */
  get state(): GameState { return this.current; }
  /** What happened in the last turn, then what the player's commands have caused since. */
  get events(): readonly TurnEvent[] { return this.happened; }
  /** True while a turn is being worked out. */
  get isBusy(): boolean { return this.busy; }

  /** Carries out a command, or says why not. */
  dispatch(command: Command): Problem | 'busy' | null {
    if (this.busy) return 'busy';
    const { state, events, problem } = applyCommand(this.world, this.current, command);
    if (problem) return problem;
    this.change(state, [...this.happened, ...events]);
    return null;
  }

  /** Plays a turn for everybody. When it fails, the game is as it was before. */
  async endTurn(): Promise<'done' | 'busy' | 'failed'> {
    if (this.busy) return 'busy';
    this.busy = true;
    const result = await this.play();
    this.busy = false;
    if (!result) return 'failed';
    this.change(result.state, result.events);
    return 'done';
  }

  /** Puts another state in place, such as a saved one. */
  replace(state: GameState): void {
    this.change(state, []);
  }

  /**
   * Province under a point in world units. When there is none, the nearest centre within `reach`
   * is used, so seats on small islands can still be picked, and after that the sea zone there.
   */
  provinceAt(x: number, y: number, reach: number): number | null {
    const province = this.drawnAt('provinces', x, y);
    if (province !== null) return province;
    let best: number | null = null;
    let bestDistance = reach;
    this.bundle.map.provinces.forEach((province, i) => {
      const distance = Math.hypot(province.x - x, province.y - y);
      // Written this way round so that NaN never matches.
      if (!(distance < bestDistance)) return;
      best = i;
      bestDistance = distance;
    });
    return best ?? this.drawnAt('seas', x, y);
  }

  /** What the code images of a layer show at a point. */
  private drawnAt(layer: Tile['layer'], x: number, y: number): number | null {
    for (const { tile, data } of this.bundle.rasters) {
      if (tile.layer !== layer) continue;
      const col = Math.floor(((x - tile.x) / tile.w) * tile.cols);
      const row = Math.floor(((y - tile.y) / tile.h) * tile.rows);
      if (!(col >= 0 && row >= 0 && col < tile.cols && row < tile.rows)) continue;
      const index = this.indexByPx[data[row * tile.cols + col] ?? 0] ?? -1;
      if (index >= 0) return index;
    }
    return null;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private async play(): Promise<TurnResult | null> {
    try {
      return await this.runTurn(this.current);
    } catch {
      return null;
    }
  }

  private change(state: GameState, events: readonly TurnEvent[]): void {
    this.current = state;
    this.happened = events;
    this.revision++;
    for (const listener of this.listeners) listener();
  }
}
