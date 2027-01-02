import type { StoryPack } from './stories.ts';

export const PACK_TYPES = ['maps', 'rules', 'units', 'symbols', 'stories', 'campaigns'] as const;
export type PackType = (typeof PACK_TYPES)[number];

export type Point = [number, number];
/** [x0, y0, x1, y1] in world units. */
export type Box = [number, number, number, number];

export interface PackManifest { id: string; type: PackType; name: string; format: 1; extends?: string; order?: number }
export interface PackIssue { pack: string; file: string; path: string; message: string; level: 'error' | 'warning' }
export interface PackEntry { dir: string; manifest: PackManifest }
export interface Catalog { packs: Record<PackType, Map<string, PackEntry>>; issues: PackIssue[] }

/** Where the levels of the map begin, in CSS pixels per world unit. Without `names` the first level is the one with names of provinces, without `close` there is no close view. */
export interface ZoomSteps { max: number; mid: number; near: number; names?: number; close?: number }

/** Only decides how fast the people of a province grow. */
export const TERRAINS = ['plain', 'hills', 'mountain'] as const;
export type Terrain = (typeof TERRAINS)[number];
export interface Province { id: string; name: string; modern: string; px: number; x: number; y: number; terrain: Terrain }
/** A part of the sea where corps can be. It has no owner, no people and no buildings. */
export interface Sea { id: string; name: string; px: number; x: number; y: number }
export interface Tile { layer: 'provinces' | 'base' | 'seas'; file: string; x: number; y: number; w: number; h: number; cols: number; rows: number }
export interface Region { id: string; code: number; name: string; x: number; y: number }
export interface Link { a: string; b: string; border: Point[] }
export interface River { name: string; width: number; lines: Point[][] }
export interface MapLabel { text: string; x: number; y: number; kind: 'sea' | 'land'; maxZoom?: number }
export interface MapPack {
  unitKm: number;
  home: Box;
  bounds: Box;
  zoom: ZoomSteps;
  provinces: Province[];
  links: Link[];
  /** Empty on a map without a sea to sail on. */
  seas: Sea[];
  /** From a province to a zone, without a border, or from one zone to the next. */
  seaLinks: Link[];
  regions: Region[];
  tiles: Tile[];
  rivers: River[];
  /** [x, y, size] */
  mountains: [number, number, number][];
  labels: MapLabel[];
}

/** What a building does. The balance file says which building of the units pack plays each part. */
export const BUILDING_ROLES = ['citadel', 'wall', 'moat', 'barracks', 'stable', 'forge', 'tower', 'medic', 'port'] as const;
export const COMBAT_NUMBERS = [
  'eraLagPenalty', 'stableBonus', 'wallBonus', 'moatBonus', 'towerBonus', 'defendStance', 'attackStance', 'militia', 'openMilitia', 'capitalMilitia', 'luck', 'jointMinMen',
  'minMen', 'breakUpMen', 'captureMen', 'wallDamageMin', 'wallDamageMax', 'wallDamagePerMan', 'menPerEngine', 'bombardDamage', 'bombardMax', 'bombardRange', 'wallRepair',
  'closeWinBonus', 'shellMen', 'shellMilitia', 'militiaRecovery',
] as const;
export const SUPPLY_NUMBERS = [
  'cutOffFirst', 'cutOffStep', 'cutOffMax', 'surroundedPerProvince', 'surroundedMax', 'totalMax',
] as const;
/** After `wearyAfter` turns of war the progress of both sides grows by `wearyPerTurn`, a share, every turn. */
export const PEACE_NUMBERS = [
  'capitalBase', 'provinceBase', 'perBuilding', 'maxBuildings', 'menPerPoint', 'capitalProgress', 'demandAt', 'normalPriceUpTo', 'truceTurns',
  'ceasefireMin', 'ceasefireMax', 'ceasefireRetry', 'chancePerPoint', 'wearyAfter', 'wearyPerTurn',
] as const;
export const DIFFICULTY_NUMBERS = ['garrison', 'chieftainMen', 'power'] as const;
export const CHIEFTAIN_NUMBERS = ['minProvinces', 'maxProvinces', 'share'] as const;
export const START_NUMBERS = ['capitalMen', 'otherMen', 'playerCorps', 'largeCorps', 'smallCorps', 'largeFrom'] as const;
/** Shares of the people who can be called up, of cavalry, and how many corps a country may have. */
export const RAISE_NUMBERS = ['share', 'foreignShare', 'cavalryShare', 'baseCorps', 'provincesPerCorps'] as const;
/** Shares of the men lost in battle who come back each turn, and of the full strength they come back to. */
export const RECOVERY_NUMBERS = ['perTurn', 'medicPerTurn', 'limit'] as const;
/** Money at the start, taxes, trade, and what a camp makes cheaper. Shares, except for amounts of money and `seaWage`, which multiplies the wages of corps at sea. */
export const ECONOMY_NUMBERS = [
  'startMoney', 'taxPerThousand', 'taxTurns', 'tradePerFriend', 'tradeMax', 'desertion', 'inflationAtWar', 'inflationRate', 'debtTurns', 'campWage', 'campPrice', 'enginePrice', 'moneyPerPoint', 'seaWage',
] as const;
/** Points of friendliness, from -100 to 100, and lengths in turns. */
export const RELATION_NUMBERS = [
  'start', 'friend', 'ally', 'hatred', 'driftTurns', 'effortTurns', 'maxEfforts', 'improve', 'provoke', 'warTarget', 'warFriends', 'warHaters', 'unjustWar',
  'landTaken', 'allianceTurns', 'allianceKept', 'allianceBroken', 'allianceBrokenOthers', 'breakTruce', 'allianceRetry', 'renewBase', 'renewPerPoint', 'renewAsk',
] as const;
/** What makes a country more or less willing to become an ally. */
export const ALLIANCE_NUMBERS = [
  'base', 'perPoint', 'sameCulture', 'otherCulture', 'commonEnemy', 'warOnFriend', 'alliedWithHated', 'weak', 'weakBelow', 'min', 'max',
] as const;
/**
 * The chance that a weaker ally becomes a vassal, the share of a peace that forces one, what a vassal pays its lord, after how many
 * turns on end a discontent one leaves, and the price of annexing: money for a point of strength, but at least a share of the income.
 */
export const VASSAL_NUMBERS = [
  'chanceFactor', 'chanceMin', 'chanceMax', 'retry', 'peaceShare', 'tribute', 'restlessTurns', 'annexTurns', 'annexAt', 'annexPerPoint', 'annexIncomeShare',
  'annexIncomeTurns', 'allyTurns', 'strengthAt', 'serveTurns', 'warnAgain', 'agreeBase', 'agreePerPoint', 'agreeMax',
] as const;
/**
 * Votes on joining another country, in percent: what each part counts for at most or for each point of it; above `passAt` a province joins.
 * Then what one more percent costs, as a share of the price of the province: `stepPrice` more after every `step` of them, up to `stepMost` times,
 * and no province more than `maxAdded`. Then promises: turns on top of those the buildings take, how many of them there can be, and when to remind.
 */
export const VOTE_NUMBERS = [
  'base', 'perOpinion', 'culture', 'religion', 'stabilityFrom', 'perStability', 'peoplePerPoint', 'peopleMax', 'capital', 'passAt', 'step', 'stepPrice', 'stepMost', 'maxAdded', 'spareTurns', 'maxWishes', 'warnTurns',
] as const;
/** Chances that an ally joins a war when it is called, the friendliness a no costs, after how many turns it can be called again, and what joining costs with the enemy. */
export const CALL_NUMBERS = ['base', 'perPoint', 'attacked', 'hatesThem', 'friendOfThem', 'unjust', 'busy', 'outmatched', 'min', 'max', 'refused', 'retry', 'joined'] as const;
/**
 * Votes of a side on peace: chances that a helper is for it, a good share being from `goodFrom` of its points on and heavy losses from `bledFrom` of its men on.
 * Then the share of all votes that has to be passed, the most one country has, after how many votes against it in a row a helper leaves, and how many turns to wait after a no.
 */
export const COUNCIL_NUMBERS = ['base', 'goodShare', 'goodFrom', 'nothing', 'losing', 'bled', 'bledFrom', 'hatesThem', 'min', 'max', 'passAbove', 'mostWeight', 'splitAfter', 'retry'] as const;
/** How many tickets a country begins with and can keep, and after how many turns there is another one. */
export const TICKET_NUMBERS = ['start', 'most', 'every'] as const;
/**
 * How resented conquests make a country, from 0 to 100: a war with and without a reason, one percent of the points of the whole map, and what a turn of peace takes away.
 * From `resentedAt` on its neighbours like it less every turn by `resentment`, at `warnAt` the player is warned, at `punishedAt` others go to war together, after which `afterPeace` is left.
 * From `restrainedAt` on the computer declares no war, and `chancePerPoint` is what a point given away adds to the chance of peace for whoever is punished.
 * `demandAt` is the progress, as a share, from which on those who punish can end the war; the punished needs as much as in any other war.
 */
export const TYRANNY_NUMBERS = ['justWar', 'unjustWar', 'perLandPercent', 'calm', 'resentedAt', 'resentment', 'warnAt', 'punishedAt', 'afterPeace', 'restrainedAt', 'chancePerPoint', 'demandAt'] as const;
/** What an advantage of the player changes. */
export const BOON_KINDS = [
  'money', 'tax', 'wage', 'raise', 'build', 'attack', 'defence', 'cavalry', 'siege', 'joint', 'guard', 'veteran', 'recovery', 'hunger', 'opinion', 'pact', 'annex', 'stability', 'growth',
] as const;
export type BoonKind = (typeof BOON_KINDS)[number];
/** Those that take a share away from a price or a loss. */
export const CUT_KINDS: readonly BoonKind[] = ['wage', 'raise', 'build', 'hunger', 'annex'];
/** Those that are counted in whole coins, men and points. */
export const WHOLE_KINDS: readonly BoonKind[] = ['money', 'guard', 'opinion'];
/** `buildings` are those a boon of the kind 'build' makes cheaper; empty for the others. */
export interface Boon { kind: BoonKind; value: number; buildings: string[] }
export const DIFFICULTIES = ['easy', 'normal', 'hard', 'extreme'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
/** How hard a country taxes its land. `rate` multiplies what its provinces pay. */
export const TAX_LEVELS = ['low', 'normal', 'high', 'extreme'] as const;
export type TaxLevel = (typeof TAX_LEVELS)[number];
/**
 * A province riots at `riotAt` and below. What adds to its stability every turn, also below 0: that many men of the owner, people
 * of other cultures, and being assimilated. Then turns of warning, and what a new country begins with. Last how stable land is
 * that was taken by war: given at a peace without a fight there, with one, and stormed.
 */
export const STABILITY_NUMBERS = ['riotAt', 'guardMen', 'guard', 'foreign', 'assimilating', 'warnTurns', 'rebelShare', 'rebelMin', 'rebelMoney', 'bankrupt', 'ceded', 'fought', 'stormed'] as const;
export const ASSIMILATION_NUMBERS = ['turns', 'minShare', 'costPerThousand'] as const;
export type Numbers<Keys extends readonly string[]> = Record<Keys[number], number>;

/** One class inside the mix a new corps is made of. `lag` counts eras behind the campaign's. */
export interface MixPart { class: string; lag: number; share: number }
/** Reached with a number of wins; `bonus` is a share added to attack and defence. */
export interface Rank { name: string; wins: number; bonus: number }
/** The map has signs for this many. */
export const MAX_RANKS = 4;
/** What one building costs in money and turns, and does for the province it stands in. Shares are of the tax, or of the people on the first day. */
/** `tax` and `growth` are shares; `money` is a fixed sum every turn. With `coast` it stands only where a sea zone touches the province. */
export interface Construction { price: number; turns: number; needs: string | null; tax: number; growth: number; money: number; coast: boolean }
/** A country founded on empty land: how many provinces it may have besides its capital, and what the capital is given at least. */
export interface Founding { extra: number; people: number; buildings: string[] }
export interface Balance {
  marchSpeed: Record<string, number>;
  jointAttackBonus: number[];
  attack: Record<string, number>;
  defence: Record<string, number>;
  /** `farm` only says where the close view draws fields, so a pack may leave it out. */
  buildings: Record<(typeof BUILDING_ROLES)[number], string> & { farm: string | null };
  siegeClass: string;
  /** Trained infantry. */
  regularClass: string;
  /** Infantry raised from the population without training. */
  levyClass: string;
  cavalryClass: string;
  combat: Numbers<typeof COMBAT_NUMBERS>;
  supply: Numbers<typeof SUPPLY_NUMBERS>;
  peace: Numbers<typeof PEACE_NUMBERS>;
  difficulty: Record<Difficulty, Numbers<typeof DIFFICULTY_NUMBERS>>;
  chieftains: Numbers<typeof CHIEFTAIN_NUMBERS>;
  start: Numbers<typeof START_NUMBERS> & { mixes: MixPart[][] };
  raise: Numbers<typeof RAISE_NUMBERS>;
  recovery: Numbers<typeof RECOVERY_NUMBERS>;
  /** The most people of other cultures in a province next to them. */
  cultureMix: number;
  /** Lowest first; empty when experience plays no part. */
  ranks: Rank[];
  /** By building id. Whatever can be built is listed here, and may need another building first. */
  construction: Record<string, Construction>;
  /** `wages` for one turn and `prices` are for 1,000 men, by class. `growth` is the share of the people of the first day born every turn. */
  economy: Numbers<typeof ECONOMY_NUMBERS> & { growth: Record<Terrain, number>; wages: Record<string, number>; prices: Record<string, number> };
  /** `stability` is what a level adds to the stability of every province each turn; it may be negative. */
  taxLevels: Record<TaxLevel, { rate: number; stability: number }>;
  stability: Numbers<typeof STABILITY_NUMBERS>;
  /** How many turns it takes, the share of foreign people above which a province is worth it, and what 1,000 of them cost a turn. */
  assimilation: Numbers<typeof ASSIMILATION_NUMBERS>;
  /** What a country may build on own land, and on land it has occupied in a war. */
  buildable: string[];
  buildableOccupied: string[];
  maxAllies: number;
  relations: Numbers<typeof RELATION_NUMBERS>;
  alliance: Numbers<typeof ALLIANCE_NUMBERS>;
  vassals: Numbers<typeof VASSAL_NUMBERS>;
  tickets: Numbers<typeof TICKET_NUMBERS>;
  vote: Numbers<typeof VOTE_NUMBERS>;
  calls: Numbers<typeof CALL_NUMBERS>;
  council: Numbers<typeof COUNCIL_NUMBERS>;
  /** Without it nobody is resented or punished for conquests. */
  tyranny: Numbers<typeof TYRANNY_NUMBERS> | null;
  /** By id. The stories before a campaign give them to the player. */
  boons: Record<string, Boon>;
  /** Without it no country can be founded. */
  founding: Founding | null;
}

/** A building together with everything it needs, what is needed first. */
export function withNeeds(balance: Pick<Balance, 'construction'>, building: string): string[] {
  const chain = [building];
  for (const id of chain) {
    const needs = balance.construction[id]?.needs;
    if (needs && !chain.includes(needs)) chain.push(needs);
  }
  return chain.reverse();
}

export interface Era { id: string; name: string }
export interface UnitClass { id: string; name: string; eras: Record<string, string> }
/** `name` is the one of the era of the campaign. What is not `isInside` of the walls can be seen by everybody. */
export interface Building { id: string; name: string; note: string; showAt: 'mid' | 'near'; isInside: boolean }
/** `retired` are ids of buildings that are gone but may still stand in older saved games. */
export interface UnitsPack { eras: Era[]; classes: UnitClass[]; buildings: Building[]; retired: string[] }

/** How large a corps is: strokes (I, II, III) or crosses (X, XX), from a number of men. */
export interface SizeMark { from: number; mark: string }
/** Battles are shown hand to hand or with guns. */
export const BATTLE_KINDS = ['melee', 'guns'] as const;
export type BattleKind = (typeof BATTLE_KINDS)[number];
/** Kinds of buildings that find room in a town, besides the one in its middle. */
export const TOWN_LOTS = 8;
/** How towns look from close by. */
export const TOWN_LOOKS = ['old', 'modern'] as const;
export type TownLook = (typeof TOWN_LOOKS)[number];
export interface SymbolStyle {
  sea: string; coast: string; land: string; unowned: string; river: string; mountain: string;
  /** Symbols of the player, of allies, of enemies; `ink` is for everybody else. */
  clothColor: string; allyColor: string; enemyColor: string; ink: string;
  /** Cards of corps that are neither ours nor hostile. */
  neutralColor: string;
  /** From the smallest number of men upwards, starting at 0. */
  sizeMarks: SizeMark[];
  provinceBorderPx: number; factionBorderPx: number;
  /** Era -> how its battles look; hand to hand when it is not named. */
  battleEras: Record<string, BattleKind>;
  /** Era -> how its towns look; old when it is not named. */
  townEras: Record<string, TownLook>;
}

/** flags.json of a symbols pack. `d` are paths: designs on 90 by 60, emblems on 512 by 512, both filled with evenodd. */
export interface FlagPart { id: string; name: string; d: string }
/** What a flag can be put together from: `paints` for the cloth, which is the colour of the country, `inks` for what lies on it. */
export interface FlagKit { paints: string[]; inks: string[]; designs: FlagPart[]; emblems: FlagPart[] }

export interface Culture { id: string; name: string }
/** `culture` is '' in campaigns without cultures, and `religion` in those without religions. */
export interface Faction { id: string; name: string; color: string; capital: string; culture: string; religion: string }
/** Powers that are not in the list of factions: small ones placed at random on unowned land, or rebels. `name` holds one "{province}". */
export interface Chieftains { name: string; colors: string[] }
/** The day a campaign begins, and how many days a turn stands for. Every month has 30 days. */
export interface Calendar { year: number; month: number; day: number; daysPerTurn: number }
/** The year in which the land was one again in the sources, and a sentence that says so. */
export interface Unification { year: number; text: string }
/** Percent of games won when the computer played: by lord, and by free province with it alone and with three provinces, if that was measured. */
export interface Starts { lords: Record<string, number>; empty: Record<string, number[]> }
export interface Campaign {
  map: string; rules: string; units: string; symbols: string; era: string; defaultFaction: string;
  factions: Faction[];
  /** province id -> faction id; provinces left out are unowned */
  owners: Record<string, string>;
  /** province id -> building ids */
  buildings: Record<string, string[]>;
  /** province id -> people when the game starts, for every province. Numbers for the game, not history. */
  population: Record<string, number>;
  /** Empty when cultures play no part. */
  cultures: Culture[];
  /** province id -> culture id, for every province of a campaign with cultures */
  /** One culture, or the share of each. */
  provinceCultures: Record<string, string | Record<string, number>>;
  /** Empty when religions play no part. */
  religions: Culture[];
  /** In the form of `provinceCultures`. What people believe stays as it is, so the state has no copy of it. */
  provinceReligions: Record<string, string | Record<string, number>>;
  regionColors: Record<string, string>;
  /** Shown as the owner of provinces nobody holds. */
  unownedName: string;
  chieftains: Chieftains | null;
  /** Name and colours of countries founded by provinces that break away; without them none does. */
  rebels: Chieftains | null;
  /** Without one, only turns are counted. */
  calendar: Calendar | null;
  /** Set beside the end of a game; without it nothing is compared. */
  unification: Unification | null;
  /** How hard each beginning is; without it nothing is told. */
  starts: Starts | null;
  /** The pack with the lives of its lords; without one a game begins at once. */
  stories: string | null;
}

export interface Raster { tile: Tile; data: Uint16Array }

/** Everything one campaign needs, already validated. */
export interface Bundle {
  manifest: PackManifest;
  campaign: Campaign;
  map: MapPack;
  outlines: Record<string, Point[][]>;
  /** The shape of the mountains, from the foot to the top: closed lines for every height. Null when the map has none, then it shows signs. */
  hills: Point[][][] | null;
  rasters: Raster[];
  balance: Balance;
  units: UnitsPack;
  style: SymbolStyle;
  stories: StoryPack | null;
  /** Pictures of flags that the campaign brings along, by faction id. The interface makes up the others. */
  flags: Record<string, string>;
  /** Null when the symbols pack has none: then nobody can make a flag. */
  flagKit: FlagKit | null;
  /** Folders to search for images: the pack itself first, then the packs it extends. */
  symbolsDirs: string[];
  /** Folders to search for rule code, in the same order. */
  rulesDirs: string[];
}
