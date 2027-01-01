import type { Bundle, Point } from '../../core/packs/types.ts';
import type { FromTownWorker, ToTownWorker, TownLand } from '../../townWorker.ts';
import { harbourOf, toTown, type Harbour } from './job.ts';
import { landMask } from './land.ts';
import type { Lines, TownPlan } from './plan.ts';
import { townSpot, type TownSpot } from './spot.ts';

/** The part of a Worker that is used, so tests can stand in for it. */
export interface TownWorkerLike {
  postMessage(message: ToTownWorker): void;
  terminate(): void;
  onmessage: ((event: { data: FromTownWorker }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}
export const spawnTownWorker = (): TownWorkerLike => new Worker(new URL('../../townWorker.ts', import.meta.url), { type: 'module' }) as TownWorkerLike;

/** A plan that is ready to draw. */
export interface ReadyPlan extends Omit<TownPlan, 'terraces'> { outline: Path2D; terraces: { tones: Path2D[]; banks: Path2D; cross: Path2D } | null }

const MOST_PLANS = 200;
const MOST_FAILURES = 2;
const BUSY_MS = 8; // of a frame, for lines that are made ready, so that the map goes on moving
const CHECK_EVERY = 300; // numbers between two looks at the clock

const nextFrame = (): Promise<void> => new Promise((resolve) => { requestAnimationFrame(() => resolve()); });

/** Plans towns on another thread, one at a time, and only those that are seen. */
export class TownPlanner {
  private readonly bundle: Bundle;
  private readonly spawn: () => TownWorkerLike;
  private readonly onReady: (province: number) => void;
  private worker: TownWorkerLike | null = null;
  private job: { id: number; province: number } | null = null;
  private lastId = 0;
  private isClosed = false;
  /** How many provinces `prepare` has gone through. */
  private prepared = 0;
  /** What the frame has asked for, in its order, and whether with paddies. */
  private readonly wanted = new Map<number, boolean>();
  /** The one used last at the end. */
  private readonly plans = new Map<number, ReadyPlan>();
  private readonly failures = new Map<number, number>();
  private readonly spots = new Map<number, TownSpot>();
  private readonly harbours = new Map<number, Harbour | null>();

  constructor(bundle: Bundle, spawn: () => TownWorkerLike, onReady: (province: number) => void) {
    this.bundle = bundle;
    this.spawn = spawn;
    this.onReady = onReady;
  }

  spotOf(province: number): TownSpot {
    const known = this.spots.get(province);
    if (known) return known;
    const { x = 0, y = 0 } = this.bundle.map.provinces[province] ?? {};
    const spot = townSpot(this.ringsOf(province), [x, y]);
    this.spots.set(province, spot);
    return spot;
  }

  /** Finds the places of some more towns, as long as `hasTime`, and tells whether there are any left. */
  prepare(hasTime: () => boolean): boolean {
    const { provinces } = this.bundle.map;
    while (this.prepared < provinces.length && !this.isClosed && hasTime()) this.spotOf(this.prepared++);
    return this.prepared < provinces.length && !this.isClosed;
  }

  /** Where a port would be, null away from the sea. */
  harbourOf(province: number): Harbour | null {
    const known = this.harbours.get(province);
    if (known !== undefined) return known;
    const harbour = harbourOf(this.bundle, this.ringsOf(province), this.spotOf(province));
    this.harbours.set(province, harbour);
    return harbour;
  }

  /** Forgets what the frame before has asked for. */
  beginFrame(): void {
    this.wanted.clear();
  }

  /** Null while there is none. To be asked for the towns next to the middle of the window first. */
  planOf(province: number, hasFarm: boolean): ReadyPlan | null {
    const plan = this.plans.get(province) ?? null;
    if (plan) {
      this.plans.delete(province);
      this.plans.set(province, plan);
    }
    if (!plan || (hasFarm && !plan.hasFarm)) {
      this.wanted.set(province, hasFarm);
      this.askNext();
    }
    return plan;
  }

  dispose(): void {
    this.isClosed = true;
    this.stop();
    this.plans.clear();
    this.wanted.clear();
  }

  private ringsOf(province: number): Point[][] {
    return this.bundle.outlines[this.bundle.map.provinces[province]?.id ?? ''] ?? [];
  }

  private stop(): void {
    this.worker?.terminate();
    this.worker = null;
    this.job = null;
  }

  private askNext(): void {
    if (this.job || this.isClosed) return;
    const open = [...this.wanted].filter(([province]) => (this.failures.get(province) ?? 0) < MOST_FAILURES);
    // The towns first, as they are quick, the terraces after them.
    const bare = open.find(([province]) => !this.plans.has(province));
    const next = bare ?? open.find(([province, hasFarm]) => hasFarm && this.plans.get(province)?.hasFarm === false);
    if (!next) return;
    const [province] = next;
    this.job = { id: ++this.lastId, province };
    try {
      this.worker ??= this.start();
      this.worker.postMessage({ type: 'plan', id: this.job.id, province, harbour: this.harbourOf(province)?.at ?? null, hasFarm: !bare });
    } catch {
      this.fail();
    }
  }

  private start(): TownWorkerLike {
    const made = this.spawn();
    made.onerror = () => { if (this.worker === made) this.fail(); };
    made.onmessage = ({ data }) => {
      if (this.worker !== made || data.id !== this.job?.id) return;
      if ('error' in data) return this.fail();
      void this.take(this.job, data.plan);
    };
    const { mountains, rivers, provinces } = this.bundle.map;
    const land: TownLand = { mountains, rivers, mask: landMask(this.bundle), provinces: provinces.map(({ id, terrain, x, y }, i) => ({ id, terrain, x, y, rings: this.ringsOf(i) })) };
    made.postMessage({ type: 'start', land });
    return made;
  }

  /** The next town gets a fresh worker. */
  private fail(): void {
    const province = this.job?.province;
    this.stop();
    if (province !== undefined) this.failures.set(province, (this.failures.get(province) ?? 0) + 1);
    this.askNext();
  }

  private async take(job: { id: number; province: number }, plan: TownPlan): Promise<void> {
    const ready = await this.finish(job.province, plan);
    if (this.isClosed || this.job?.id !== job.id) return;
    this.job = null;
    this.plans.delete(job.province);
    this.plans.set(job.province, ready);
    const oldest = this.plans.keys().next().value;
    if (this.plans.size > MOST_PLANS && oldest !== undefined) this.plans.delete(oldest);
    this.onReady(job.province);
    this.askNext();
  }

  /** Makes the lines ready for drawing, a little in every frame. */
  private async finish(province: number, plan: TownPlan): Promise<ReadyPlan> {
    let until = performance.now() + BUSY_MS;
    const pathOf = async (codes: Lines): Promise<Path2D> => {
      const path = new Path2D();
      for (let i = 0; i < codes.length; i += 3) {
        const [kind, x = 0, y = 0] = [codes[i], codes[i + 1], codes[i + 2]];
        if (kind === 0) path.moveTo(x, y);
        if (kind === 1) path.lineTo(x, y);
        if (kind === 2) path.closePath();
        if (i % CHECK_EVERY !== 0 || performance.now() < until) continue;
        await nextFrame();
        until = performance.now() + BUSY_MS;
      }
      return path;
    };
    const spot = this.spotOf(province);
    const outline = new Path2D();
    for (const ring of this.ringsOf(province)) {
      ring.map((point) => toTown(spot, point)).forEach(([x, y], i) => (i === 0 ? outline.moveTo(x, y) : outline.lineTo(x, y)));
      outline.closePath();
    }
    if (!plan.terraces) return { ...plan, outline, terraces: null };
    const tones: Path2D[] = [];
    for (const codes of plan.terraces.tones) tones.push(await pathOf(codes));
    return { ...plan, outline, terraces: { tones, banks: await pathOf(plan.terraces.banks), cross: await pathOf(plan.terraces.cross) } };
  }
}
