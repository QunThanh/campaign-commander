import { loseForGood, type Turn } from './battle.ts';
import { totalOf, type Income, type World } from './rules.ts';
import { menOf, type GameState } from './state.ts';

/** What every faction has to pay its corps this turn, in whole money, in one pass over the corps. */
export function wagesOf(w: World, s: GameState): number[] {
  const wages = s.factions.map(() => 0);
  for (const corps of s.corps) wages[corps.faction] = (wages[corps.faction] ?? 0) + w.rules.economy.wage(w, s, corps);
  return wages.map(Math.round);
}

/** What a country has, and what the next turn brings and takes if nothing changes. */
export interface Books extends Income { money: number; wages: number; change: number; isShort: boolean }
export function booksOf(w: World, s: GameState, faction: number): Books {
  const income = w.rules.economy.incomes(w, s)[faction] ?? { tax: 0, buildings: 0, trade: 0 };
  const [money, wages] = [s.factions[faction]?.money ?? 0, wagesOf(w, s)[faction] ?? 0];
  const change = totalOf(income) - wages;
  return { ...income, money, wages, change, isShort: money + change < 0 };
}

/** What one more building in a province would bring every turn, in money and people. */
export function gainOf(w: World, s: GameState, province: number, building: string): { money: number; people: number } {
  const { provinceIncome, growth } = w.rules.economy;
  const after = { ...s, buildings: s.buildings.map((list, i) => (i === province ? [...list, building] : list)) };
  return {
    money: provinceIncome(w, after, province).buildings - provinceIncome(w, s, province).buildings,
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

/** Lords take in their income and pay their corps; where the money ends, men leave. Chieftains have no part in it. */
export function balanceBooks(t: Turn): void {
  const { w, s, assaulted } = t;
  const incomes = w.rules.economy.incomes(w, s, assaulted).map(totalOf);
  const wages = wagesOf(w, s);
  s.factions.forEach((faction, i) => {
    if (!faction.alive || faction.kind === 'chieftain') return;
    const [income, wage] = [incomes[i] ?? 0, wages[i] ?? 0];
    const left = faction.money + income - wage;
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
