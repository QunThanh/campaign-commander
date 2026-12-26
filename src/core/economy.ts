import { loseForGood, type Turn } from './battle.ts';
import { enemiesOf } from './diplomacy.ts';
import type { TaxLevel } from './packs/types.ts';
import { totalOf, type Income, type World } from './rules.ts';
import { menOf, type GameState } from './state.ts';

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
  change: number;
  /** Not enough for the wages. */
  isShort: boolean;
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

export function booksOf(w: World, s: GameState, faction: number): Books {
  const income = w.rules.economy.incomes(w, s)[faction] ?? { tax: 0, buildings: 0, ports: 0, trade: 0, tribute: 0 };
  const [money, wages] = [s.factions[faction]?.money ?? 0, wagesOf(w, s)[faction] ?? 0];
  const cost = assimilationCosts(w, s)[faction] ?? 0;
  const left = money + totalOf(income) - wages;
  const isPaused = cost > Math.max(0, left);
  const assimilation = isPaused ? 0 : cost;
  const due = s.annexations.filter((one) => one.by === faction && enemiesOf(s, one.of).length === 0);
  let annexation = 0;
  for (const { perTurn } of due) if (annexation + perTurn <= Math.max(0, left) - assimilation) annexation += perTurn;
  const stopsAnnexing = annexation < due.reduce((sum, { perTurn }) => sum + perTurn, 0);
  return { ...income, money, wages, assimilation, annexation, stopsAnnexing, change: totalOf(income) - wages - assimilation - annexation, isShort: left < 0, isPaused };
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

/** Every unpaid corps loses the same share of its men, one at least. */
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

/** Lords take in their income, pay their corps and what they assimilate; where the money ends, men leave. Chieftains have no part in it. */
export function balanceBooks(t: Turn): void {
  const { w, s, assaulted } = t;
  const incomes = w.rules.economy.incomes(w, s, assaulted).map(totalOf);
  const [wages, costs] = [wagesOf(w, s), assimilationCosts(w, s)];
  s.factions.forEach((faction, i) => {
    if (!faction.alive || faction.kind === 'chieftain') return;
    const { taxLevel: level, taxed } = faction;
    faction.taxed = { level, turns: Math.min(w.bundle.balance.economy.taxTurns, taxed.level === level ? taxed.turns + 1 : 1) };
    const [income, wage] = [incomes[i] ?? 0, wages[i] ?? 0];
    const [cost, paid] = [costs[i] ?? 0, faction.money + income - wage];
    // Wages come first. Nobody deserts because of this.
    if (cost > Math.max(0, paid)) t.paused.add(i);
    const left = t.paused.has(i) ? paid : paid - cost;
    if (left < 0) {
      faction.money = 0;
      desert(t, i, w.rules.economy.desertion(w, -left / wage));
      return;
    }
    // The computer stops saving at some point, but never throws away what it has.
    const most = i === s.player ? Infinity : Math.max(faction.money, w.rules.ai.savings(w, s, i, income));
    faction.money = Math.floor(Math.min(left, most));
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
