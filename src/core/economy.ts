import { loseForGood, type Turn } from './battle.ts';
import { enemiesOf } from './diplomacy.ts';
import type { TaxLevel } from './packs/types.ts';
import { owedBy } from './relations.ts';
import { totalOf, type Income, type World } from './rules.ts';
import { repairsWithin } from './works.ts';
import { homecoming, menOf, type Corps, type GameState } from './state.ts';

/** What every faction has to pay its corps this turn, in whole money, in one pass over the corps. */
export function wagesOf(w: World, s: GameState): number[] {
  const wages = s.factions.map(() => 0);
  for (const corps of s.corps) wages[corps.faction] = (wages[corps.faction] ?? 0) + w.rules.economy.wage(w, s, corps);
  return wages.map(Math.round);
}

/** What a country has, and what the next turn brings and takes if nothing changes. */
export interface Books extends Income {
  money: number;
  wages: number;
  /** What it pays to assimilate people: nothing when the wages do not leave enough for it, and then it `isPaused`. */
  assimilation: number;
  /** What it pays for countries it is annexing. When the money is not enough for all of them, `stopsAnnexing` is true and the youngest end. */
  annexation: number;
  stopsAnnexing: boolean;
  /** What melts away because there is too much. */
  inflation: number;
  /** What the player pays for walls that are put up again, as far as the money goes. */
  repairs: number;
  /** The most it can keep of which nothing melts away. */
  safe: number;
  change: number;
  /** Not enough for the wages: the treasury goes below nothing. */
  isShort: boolean;
  /** Turns in a row it will have been in debt after the next one, 0 when it will not be; after more than `debtTurns` it is bankrupt. */
  debt: number;
  debtTurns: number;
  isPaused: boolean;
}

/** What every country has to pay for its provinces that are being assimilated, in whole money. */
export function assimilationCosts(w: World, s: GameState): number[] {
  const costs = s.factions.map(() => 0);
  s.assimilation.forEach((one, province) => {
    const owner = (s.owner[province] ?? 0) - 1;
    if (one && owner >= 0) costs[owner] = (costs[owner] ?? 0) + w.rules.economy.assimilationCost(w, s, province);
  });
  return costs.map(Math.round);
}

/** Whether a country has been in debt for too long. */
export const isBankrupt = (w: World, s: GameState, faction: number): boolean => (s.factions[faction]?.debt ?? 0) > w.bundle.balance.economy.debtTurns;

/** What is left of the money of a country once it has paid its corps, those it assimilates and what melts away. Wages come first. */
function settled(w: World, s: GameState, faction: number, income: number, wages: number, cost: number, safe: number): Pick<Books, 'isPaused' | 'assimilation' | 'inflation'> & { left: number } {
  const paid = (s.factions[faction]?.money ?? 0) + income - wages;
  const isPaused = cost > Math.max(0, paid);
  const assimilation = isPaused ? 0 : cost;
  const inflation = w.rules.economy.inflation(w, paid - assimilation - owedBy(s, faction), safe);
  return { isPaused, assimilation, inflation, left: paid - assimilation - inflation };
}

export function booksOf(w: World, s: GameState, faction: number): Books {
  const income = w.rules.economy.incomes(w, s)[faction] ?? { tax: 0, buildings: 0, ports: 0, trade: 0, tribute: 0 };
  const [money, wages] = [s.factions[faction]?.money ?? 0, wagesOf(w, s)[faction] ?? 0];
  const [cost, safe] = [assimilationCosts(w, s)[faction] ?? 0, w.rules.economy.safeMoney(w, s)[faction] ?? 0];
  const { isPaused, assimilation, inflation, left } = settled(w, s, faction, totalOf(income), wages, cost, safe);
  const due = s.annexations.filter((one) => one.by === faction && one.left > 0 && enemiesOf(s, one.of).length === 0);
  let annexation = 0;
  for (const { perTurn } of due) if (annexation + perTurn <= left) annexation += perTurn;
  const stopsAnnexing = annexation < due.reduce((sum, { perTurn }) => sum + perTurn, 0);
  const isShort = left < 0;
  const repairs = faction === s.player ? repairsWithin(w, s, faction, left - annexation) : 0;
  return {
    ...income, money, wages, assimilation, annexation, stopsAnnexing, inflation, repairs, safe, change: totalOf(income) - wages - assimilation - inflation - annexation - repairs,
    isShort, debt: isShort ? (s.factions[faction]?.debt ?? 0) + 1 : 0, debtTurns: w.bundle.balance.economy.debtTurns, isPaused,
  };
}

/** The state as it would be if a country had another level of taxes. */
export const atTaxLevel = (s: GameState, faction: number, level: TaxLevel): GameState =>
  ({ ...s, factions: s.factions.map((one, i) => (i === faction ? { ...one, taxLevel: level } : one)) });

/** The books at another level of taxes. */
export const booksAt = (w: World, s: GameState, faction: number, level: TaxLevel): Books => booksOf(w, atTaxLevel(s, faction, level), faction);

/** Turns a country still has to wait for a level of taxes, 0 when it may have it now. What was chosen this turn can always be taken back. */
export function taxWait(w: World, s: GameState, faction: number, level: TaxLevel): number {
  const taxed = s.factions[faction]?.taxed;
  if (!taxed || taxed.level === level) return 0;
  return Math.max(0, w.bundle.balance.economy.taxTurns - taxed.turns);
}

/** What one more building in a province would bring every turn, in money and people. */
export function gainOf(w: World, s: GameState, province: number, building: string): { money: number; people: number } {
  const { provinceIncome, growth } = w.rules.economy;
  const earned = (state: GameState) => { const { buildings, ports } = provinceIncome(w, state, province); return buildings + ports; };
  const after = { ...s, buildings: s.buildings.map((list, i) => (i === province ? [...list, building] : list)) };
  return {
    money: earned(after) - earned(s),
    people: growth(w, after, province) - growth(w, s, province),
  };
}

/** A share of the men of a corps goes back to the people of the provinces they came from. */
export function sendHome(s: GameState, corps: Corps, share: number): void {
  const units = [{ class: '', lag: 0, men: loseForGood(corps, share) }];
  for (const [province, men] of homecoming({ units, homes: corps.homes })) {
    s.people[province] = (s.people[province] ?? 0) + men;
    s.peak[province] = Math.max(s.peak[province] ?? 0, s.people[province] ?? 0);
  }
}

/** Every corps of a bankrupt country loses the same share of its men, one at least. They are gone, not back at home. */
function desert(t: Turn, faction: number, share: number): void {
  let men = 0;
  for (const corps of t.s.corps) {
    if (corps.faction !== faction || menOf(corps) === 0) continue;
    men += loseForGood(corps, share);
    // Those who saw others leave have no rest to recover in.
    t.weakened.add(corps.id);
  }
  if (men > 0) t.events.push({ type: 'deserted', faction, men });
}

/** Counts the turns of debt. Whoever has owed for too long is bankrupt, and its men begin to leave. */
function countDebt(t: Turn, i: number): void {
  const { w, s, events } = t;
  const faction = s.factions[i];
  if (!faction) return;
  faction.debt = faction.money < 0 ? faction.debt + 1 : 0;
  if (faction.debt === 0) return;
  const limit = w.bundle.balance.economy.debtTurns;
  if (!isBankrupt(w, s, i)) {
    events.push({ type: 'indebted', faction: i, turns: faction.debt, limit });
    return;
  }
  if (faction.debt === limit + 1) events.push({ type: 'bankrupt', faction: i });
  desert(t, i, w.rules.economy.desertion(w));
}

/** Lords take in their income, pay their corps and what they assimilate, and lose some of what is too much; what is missing is owed. Chieftains have no part in it. */
export function balanceBooks(t: Turn): void {
  const { w, s, assaulted } = t;
  const incomes = w.rules.economy.incomes(w, s, assaulted).map(totalOf);
  const [wages, costs, safe] = [wagesOf(w, s), assimilationCosts(w, s), w.rules.economy.safeMoney(w, s)];
  s.factions.forEach((faction, i) => {
    if (!faction.alive || faction.kind === 'chieftain') return;
    const { taxLevel: level, taxed } = faction;
    faction.taxed = { level, turns: Math.min(w.bundle.balance.economy.taxTurns, taxed.level === level ? taxed.turns + 1 : 1) };
    const income = incomes[i] ?? 0;
    const { isPaused, left } = settled(w, s, i, income, wages[i] ?? 0, costs[i] ?? 0, safe[i] ?? 0);
    if (isPaused) t.paused.add(i);
    // The computer stops saving at some point, but never throws away what it has.
    const most = i === s.player ? Infinity : Math.max(faction.money, w.rules.ai.savings(w, s, i, income));
    const before = faction.money;
    faction.money = Math.floor(Math.min(left, most));
    faction.isSinking = faction.money < 0 && faction.money < before;
    countDebt(t, i);
  });
}

/** People become more every turn, except where there is war. */
export function growPeople(w: World, s: GameState, closed: ReadonlySet<number>): void {
  s.people = s.people.map((people, province) => (s.occupier[province] || closed.has(province) ? people : people + w.rules.economy.growth(w, s, province)));
  rememberPeak(s);
}

/** The most people each province has ever had is what decides how many can be called up. */
export function rememberPeak(s: GameState): void {
  s.peak = s.people.map((people, province) => Math.max(people, s.peak[province] ?? 0));
}
