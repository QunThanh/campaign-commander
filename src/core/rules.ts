import type { Graph } from './graph.ts';
import type { Bundle, Difficulty, PackIssue } from './packs/types.ts';
import type { Corps, CorpsKind, Demand, GameState, PactKind, Share, TurnEvent, Unit, War } from './state.ts';

export const RULE_FILES = ['combat', 'movement', 'supply', 'vision', 'recruit', 'economy', 'stability', 'peace', 'relations', 'setup', 'ai'] as const;
/** "rules/<folder>/combat" -> the default export of that file */
export type RuleModules = Record<string, unknown>;

/** Everything a turn needs that never changes during a game. */
export interface World { bundle: Bundle; graph: Graph; rules: Rules }
export interface Strain { cutOff: boolean; surrounded: boolean; loss: number }

/** Money of one turn. `buildings` is what they add to the taxes. */
/** `ports` is the money buildings bring whatever the taxes are. */
/** `tribute` comes from vassals; what a vassal gives its lord is below 0. */
export interface Income { tax: number; buildings: number; ports: number; trade: number; tribute: number }
/** In whole money, as it reaches the treasury. */
export const totalOf = ({ tax, buildings, ports, trade, tribute }: Income): number => Math.round(tax + buildings + ports + trade + tribute);

/** What makes an ally more or less willing to join a war. */
export type JoinReason = 'ally' | 'attacked' | 'hatesThem' | 'friendOfThem' | 'unjust' | 'busy' | 'outmatched';
/** What makes a helper more or less willing to end a war. */
export type VoteReason = 'base' | 'goodShare' | 'nothing' | 'losing' | 'bled' | 'hatesThem';
export type AllianceReason = 'friendly' | 'culture' | 'commonEnemy' | 'warOnFriend' | 'alliedWithHated' | 'weak' | 'boon';

/** What speaks for or against joining another country. */
export type SupportReason = 'base' | 'opinion' | 'culture' | 'religion' | 'stability' | 'people' | 'capital';

/** One entry per file in a rules pack. Factions are indexes; powers are in men. */
export interface Rules {
  combat: {
    attackPower(w: World, s: GameState, attackers: Corps[], province: number): number;
    /** `against`: the attackers, since only those who fight them defend it; without it everybody on the side of the holder does. */
    defencePower(w: World, s: GameState, province: number, against?: readonly number[]): number;
    /** Men who hold a province besides the corps when none of them is missing. */
    militia(w: World, s: GameState, province: number): number;
    /** Power of corps that meet on the road, without walls or militia. */
    fieldPower(w: World, s: GameState, corps: Corps[]): number;
    /** How many of its engines the corps still has the men for. */
    workingEngines(w: World, corps: Corps): number;
    /** What walls and moats multiply the defence by. */
    fortification(w: World, s: GameState, province: number): number;
    jointBonus(w: World, s: GameState, attackers: Corps[], province: number): number;
    wallDamage(w: World, s: GameState, attackers: Corps[], won: boolean): number;
    /** Points a wall loses in one turn to engines that fire from afar. */
    bombardment(w: World, s: GameState, corps: Corps[]): number;
    /** The shares of the men and of the full militia that are lost behind a wall that loses so many points to engines. */
    shelling(w: World, damage: number): { men: number; militia: number };
    /** ratio = weaker / stronger, 0..1. Returns the share of men each side keeps. */
    assaultLosses(w: World, ratio: number, won: boolean): { attackers: number; defenders: number };
    clashLosses(w: World, ratio: number): { winner: number; loser: number };
    /** How many wins a victory counts for in the experience of the corps that won it. */
    winWorth(w: World, ratio: number): number;
  };
  movement: {
    speed(w: World, corps: Corps): number;
    canPass(s: GameState, faction: number, province: number): boolean;
    /** Whether a corps may take this step at all, on a way that ends there or goes on. */
    canStep(w: World, s: GameState, faction: number, from: number, to: number, isLast: boolean): boolean;
    stepCost(w: World, s: GameState, corps: Corps, from: number, to: number): number;
  };
  supply: {
    strain(w: World, s: GameState, corps: Corps): Strain | null;
  };
  /** Of a sea zone nobody ever sees more than the total. */
  vision: { sees(w: World, s: GameState, viewer: number, province: number): 'all' | 'total' | 'nothing' };
  recruit: {
    /** How many people of a province can still be called up by its owner. */
    available(w: World, s: GameState, province: number): number;
    /** The class of the infantry a province gives. */
    infantry(w: World, s: GameState, province: number): string;
    /** The building a province must have to give this kind of corps. */
    needs(w: World, kind: CorpsKind): string | null;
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
  economy: {
    /** What every faction earns this turn, in one pass over the map. `closed` are provinces that were attacked. */
    incomes(w: World, s: GameState, closed?: ReadonlySet<number>): Income[];
    /** What a province gives to an owner who holds it. */
    provinceIncome(w: World, s: GameState, province: number): Omit<Income, 'trade' | 'tribute'>;
    /** What a corps, or men who are not one yet, cost this turn where they stand. */
    wage(w: World, s: GameState, corps: Pick<Corps, 'faction' | 'at' | 'units'>): number;
    /** The price of a new corps, in whole money. */
    raiseCost(w: World, s: GameState, province: number, kind: CorpsKind, men: number): number;
    /** New people of a province this turn. */
    growth(w: World, s: GameState, province: number): number;
    /** Share of the men who leave a bankrupt country every turn. */
    desertion(w: World): number;
    /** How much money every country can keep without losing any of it, all of them in one pass. */
    safeMoney(w: World, s: GameState): number[];
    /** What melts away of the money a country has after its wages when only `safe` of it is safe, in whole money. */
    inflation(w: World, money: number, safe: number): number;
    /** What it costs this turn to assimilate the foreign people of a province. */
    assimilationCost(w: World, s: GameState, province: number): number;
  };
  stability: {
    /** What a turn does to the stability of a province, item by item; nothing where it plays no part. */
    change(w: World, s: GameState, province: number): { tax: number; guard: number; foreign: number; assimilation: number; boon: number; debt: number };
    /** Whether a province pays no taxes and gives no men because of its mood. */
    isRioting(w: World, s: GameState, province: number): boolean;
    /** People of other cultures than the owner's, from 0 to 1. */
    foreignShare(s: GameState, province: number): number;
    /** Men who take up arms when it breaks away. */
    rebels(w: World, s: GameState, province: number): number;
  };
  peace: {
    /** Everything each country can throw into a war, land and men, in points; all of them in one pass. */
    strengths(w: World, s: GameState): number[];
    provincePoints(w: World, s: GameState, province: number, isCapital: boolean): number;
    /** What the length of a war adds to the progress of both sides, from 0 to 1, so that none goes on for ever. */
    weariness(w: World, s: GameState, war: War): number;
    /** How far the side of a country has come, and the points of that country alone: a main country or a helper. */
    score(w: World, s: GameState, war: War, country: number): { progress: number; points: number };
    landPrice(w: World, war: War, loser: number, province: number): number;
    menPerPoint(w: World): number;
    moneyPerPoint(w: World): number;
    /** What it costs to make the loser a vassal, for a winner with that many points. */
    vassalPrice(w: World, points: number): number;
    /** Chance that `other` agrees to a white peace. */
    ceasefireChance(w: World, s: GameState, proposer: number, other: number): number;
    /** Chance that `other` agrees to terms worth `value` points to `by`, which is ahead by `lead` points. */
    termsChance(w: World, s: GameState, by: number, other: number, value: number, lead: number): number;
  };
  relations: {
    /** Chance that `other` accepts an alliance with `asker`, and what it is made of. */
    allianceChance(w: World, s: GameState, asker: number, other: number): { chance: number; reasons: { reason: AllianceReason; value: number }[] };
    /** Chance that `to` joins the war of `by`, its ally, against `on`, also before it is declared. `isAttacked`: `by` has not begun it. */
    joinChance(w: World, s: GameState, by: number, to: number, on: number, isAttacked: boolean): { chance: number; reasons: { reason: JoinReason; value: number }[] };
    /** Chance that a helper is for a peace that gives it `gets` points, when it has earned `points` in the war. */
    peaceVote(w: World, s: GameState, war: War, helper: number, gets: number, points: number): { chance: number; reasons: { reason: VoteReason; value: number }[] };
    /** Chance that `other` goes on with an alliance or a peace when `by` asks. */
    renewChance(w: World, s: GameState, by: number, other: number, kind: PactKind): number;
    /** Chance that a weaker ally agrees to become the vassal of `lord`. */
    vassalChance(w: World, s: GameState, lord: number, other: number): number;
    /** What it costs `by` to annex a country, all turns together. */
    annexPrice(w: World, s: GameState, by: number, of: number): number;
    /** Chance that a country agrees to let its provinces vote on joining `by`. */
    agreeChance(w: World, s: GameState, by: number, of: number): number;
    /** How many percent of a province of `of` are for joining `by`, whole, and what that is made of. Without any chance. */
    support(w: World, s: GameState, by: number, of: number, province: number): { percent: number; reasons: { reason: SupportReason; value: number }[] };
    /** What `points` more percent cost in a province of the given price, after `bought` in the same vote. */
    persuadePrice(w: World, price: number, bought: number, points: number): number;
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
    /** What each helper of the winner would choose out of what `demand` leaves, those with most points first. Whoever has a share in it already is left out. */
    shares(w: World, s: GameState, war: War, winner: number, demand: Demand): Share[];
    /** Everything a winner of the computer asks for, with the shares of its helpers. The player chooses first when it is one of them; `first` is what it wants, else that is worked out as well. */
    claims(w: World, s: GameState, war: War, winner: number, first?: Share): Demand;
    /** Countries of the computer decide what to do about provinces that have just voted against joining them. The votes of the player are left alone. */
    answerVotes(w: World, s: GameState): TurnEvent[];
    /** Raises new corps for the countries of the computer. */
    recruit(w: World, s: GameState): void;
    /** Lets those of the given factions that the computer plays spend money on buildings. */
    build(w: World, s: GameState, factions: number[]): void;
    /** Every country but the player's chooses its taxes and what it assimilates, for the turn to come. */
    govern(w: World, s: GameState): void;
    /** The most money a country of the computer puts aside, for what it earns in a turn. */
    savings(w: World, s: GameState, faction: number, income: number): number;
    /** What every country of the computer may spend on its walls this turn, by faction. */
    repairBudget(w: World, s: GameState): number[];
  };
}

/** Functions each file must export, checked before a game starts instead of crashing in the middle of one. */
export const RULE_FUNCTIONS: { [File in keyof Rules]: (keyof Rules[File] & string)[] } = {
  combat: ['attackPower', 'defencePower', 'militia', 'shelling', 'fieldPower', 'workingEngines', 'fortification', 'jointBonus', 'wallDamage', 'bombardment', 'assaultLosses', 'clashLosses', 'winWorth'],
  movement: ['speed', 'canPass', 'canStep', 'stepCost'],
  supply: ['strain'],
  vision: ['sees'],
  recruit: ['available', 'infantry', 'needs', 'isOpen', 'units', 'engines', 'recovery', 'recoversTo'],
  economy: ['incomes', 'provinceIncome', 'wage', 'raiseCost', 'growth', 'desertion', 'safeMoney', 'inflation', 'assimilationCost'],
  stability: ['change', 'isRioting', 'foreignShare', 'rebels'],
  peace: ['strengths', 'provincePoints', 'score', 'landPrice', 'menPerPoint', 'moneyPerPoint', 'vassalPrice', 'ceasefireChance', 'termsChance'],
  relations: ['allianceChance', 'joinChance', 'peaceVote', 'renewChance', 'vassalChance', 'annexPrice', 'agreeChance', 'support', 'persuadePrice'],
  setup: ['startingCorps', 'garrison', 'chieftainMen'],
  ai: ['orders', 'joinPlayer', 'diplomacy', 'shares', 'claims', 'answerVotes', 'recruit', 'build', 'govern', 'savings', 'repairBudget'],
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
