import type { Graph } from './graph.ts';
import type { Bundle, Difficulty, PackIssue } from './packs/types.ts';
import type { Corps, CorpsKind, GameState, TurnEvent, Unit, War } from './state.ts';

export const RULE_FILES = ['combat', 'movement', 'supply', 'vision', 'recruit', 'peace', 'relations', 'setup', 'ai'] as const;
/** "rules/<folder>/combat" -> the default export of that file */
export type RuleModules = Record<string, unknown>;

/** Everything a turn needs that never changes during a game. */
export interface World { bundle: Bundle; graph: Graph; rules: Rules }
export interface Strain { cutOff: boolean; surrounded: boolean; loss: number }

export type AllianceReason = 'friendly' | 'culture' | 'commonEnemy' | 'warOnFriend' | 'alliedWithHated' | 'weak';

/** One entry per file in a rules pack. Factions are indexes; powers are in men. */
export interface Rules {
  combat: {
    attackPower(w: World, s: GameState, attackers: Corps[], province: number): number;
    defencePower(w: World, s: GameState, province: number): number;
    /** Power of corps that meet on the road, without walls or militia. */
    fieldPower(w: World, s: GameState, corps: Corps[]): number;
    /** How many of its engines the corps still has the men for. */
    workingEngines(w: World, corps: Corps): number;
    /** What walls and moats multiply the defence by. */
    fortification(w: World, s: GameState, province: number): number;
    jointBonus(w: World, s: GameState, attackers: Corps[], province: number): number;
    wallDamage(w: World, attackers: Corps[], won: boolean): number;
    /** Points a wall loses in one turn to engines that fire from afar. */
    bombardment(w: World, corps: Corps[]): number;
    /** ratio = weaker / stronger, 0..1. Returns the share of men each side keeps. */
    assaultLosses(w: World, ratio: number, won: boolean): { attackers: number; defenders: number };
    clashLosses(w: World, ratio: number): { winner: number; loser: number };
    /** How many wins a victory counts for in the experience of the corps that won it. */
    winWorth(w: World, ratio: number): number;
  };
  movement: {
    speed(w: World, corps: Corps): number;
    canPass(s: GameState, faction: number, province: number): boolean;
    stepCost(w: World, s: GameState, corps: Corps, from: number, to: number): number;
  };
  supply: {
    strain(w: World, s: GameState, corps: Corps): Strain | null;
  };
  vision: { sees(w: World, s: GameState, viewer: number, province: number): 'all' | 'total' | 'nothing' };
  recruit: {
    /** How many people of a province can still be called up by its owner. */
    available(w: World, s: GameState, province: number): number;
    /** The class of the infantry a province gives. */
    infantry(w: World, s: GameState, province: number): string;
    /** Whether a corps can be raised here now, if there are people for it. */
    isOpen(w: World, s: GameState, province: number): boolean;
    /** What a new corps of that many men would be made of, or nothing when they are too few for its kind. */
    units(w: World, s: GameState, province: number, kind: CorpsKind, men: number): Unit[];
    /** How many engines a new corps of this kind and size has. */
    engines(w: World, kind: CorpsKind, men: number): number;
    /** How many men lost in battle come back to a corps this turn, where it stands now, and how many men it can come back to. */
    recovery(w: World, s: GameState, corps: Corps): number;
    recoversTo(w: World, corps: Corps): number;
  };
  peace: {
    provincePoints(w: World, s: GameState, province: number, isCapital: boolean): number;
    score(w: World, s: GameState, war: War, attacker: number): { progress: number; points: number };
    landPrice(w: World, war: War, loser: number, province: number): number;
    menPerPoint(w: World): number;
    ceasefireChance(w: World, s: GameState, proposer: number, other: number): number;
  };
  relations: {
    /** Chance that `other` accepts an alliance with `asker`, and what it is made of. */
    allianceChance(w: World, s: GameState, asker: number, other: number): { chance: number; reasons: { reason: AllianceReason; value: number }[] };
  };
  setup: {
    startingCorps(w: World, s: GameState): Corps[];
    garrison(w: World, difficulty: Difficulty): number;
    chieftainMen(w: World, difficulty: Difficulty): number;
  };
  ai: {
    orders(w: World, s: GameState): void;
    /** Allies join attacks the player has ordered next to them. Runs after every player order, so it must not use random numbers. */
    joinPlayer(w: World, s: GameState): void;
    diplomacy(w: World, s: GameState): TurnEvent[];
    /** Raises new corps for the countries of the computer. */
    recruit(w: World, s: GameState): void;
  };
}

/** Functions each file must export, checked before a game starts instead of crashing in the middle of one. */
export const RULE_FUNCTIONS: { [File in keyof Rules]: (keyof Rules[File] & string)[] } = {
  combat: ['attackPower', 'defencePower', 'fieldPower', 'workingEngines', 'fortification', 'jointBonus', 'wallDamage', 'bombardment', 'assaultLosses', 'clashLosses', 'winWorth'],
  movement: ['speed', 'canPass', 'stepCost'],
  supply: ['strain'],
  vision: ['sees'],
  recruit: ['available', 'infantry', 'isOpen', 'units', 'engines', 'recovery', 'recoversTo'],
  peace: ['provincePoints', 'score', 'landPrice', 'menPerPoint', 'ceasefireChance'],
  relations: ['allianceChance'],
  setup: ['startingCorps', 'garrison', 'chieftainMen'],
  ai: ['orders', 'joinPlayer', 'diplomacy', 'recruit'],
};

/** Picks each rule file from the nearest pack that has it. `dirs` is the pack itself, then the packs it extends. */
export function resolveRules(dirs: string[], modules: RuleModules): { rules: Rules | null; issues: PackIssue[] } {
  const issues: PackIssue[] = [];
  const found: Record<string, unknown> = {};
  for (const file of RULE_FILES) {
    const dir = dirs.find((candidate) => Object.hasOwn(modules, `${candidate}/${file}`));
    const place = dir ?? dirs[0] ?? 'rules';
    const report = (path: string, message: string) => issues.push({ pack: place, file: `packs/${place}/${file}.ts`, path, message, level: 'error' });
    if (dir === undefined) {
      report('', 'Không tìm thấy file luật này trong gói và các gói nó kế thừa.');
      continue;
    }
    const functions = modules[`${dir}/${file}`] as Record<string, unknown> | null | undefined;
    for (const name of RULE_FUNCTIONS[file]) if (typeof functions?.[name] !== 'function') report(name, `Thiếu hàm "${name}" trong export default.`);
    found[file] = functions;
  }
  return { rules: issues.length > 0 ? null : (found as unknown as Rules), issues };
}
