import type { Turn } from './battle.ts';
import { callEverybody } from './calls.ts';
import { hostile } from './diplomacy.ts';
import { sendHome, startWar } from './peace.ts';
import { changeOpinion } from './relations.ts';
import type { World } from './rules.ts';
import { addCorps, changeHands, corpsAt, MAX_FACTIONS, newCorps, type Faction, type GameState } from './state.ts';

/** What a province stops at when it cannot break away. */
const LAST_STRAW = 1;
const WORST = -200;

/** The provinces in groups that hang together. */
function groupsOf({ graph }: World, provinces: readonly number[]): number[][] {
  const left = new Set(provinces);
  return provinces.flatMap((first) => {
    if (!left.delete(first)) return [];
    const group = [first];
    for (const at of group) for (const next of graph.neighbours[at] ?? []) if (left.delete(next)) group.push(next);
    return [group.sort((a, b) => a - b)];
  });
}

/** The place of a new country: that of rebels who are gone and no longer spoken of, else one more, or null when the map is full. */
function freePlace({ s, events }: Turn): number | null {
  const isNews = (faction: number) => events.some((event) => event.type === 'eliminated' && event.faction === faction);
  const old = s.factions.findIndex(({ isRebel, alive }, i) => isRebel && !alive && !isNews(i));
  if (old >= 0) return old;
  return s.factions.length < MAX_FACTIONS ? s.factions.length : null;
}

/** The culture most people of these provinces belong to, or '' in a campaign without cultures. */
function cultureOf(s: GameState, provinces: readonly number[]): string {
  const people = new Map<string, number>();
  for (const province of provinces) {
    for (const [culture, share] of Object.entries(s.cultures[province] ?? {})) people.set(culture, (people.get(culture) ?? 0) + share * (s.people[province] ?? 0));
  }
  return [...people].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))[0]?.[0] ?? '';
}

/** A country like any other lord's, but with a name and a colour the campaign keeps for rebels. */
function countryOf({ w, s }: Turn, provinces: readonly number[], place: number): Faction | null {
  const { rebels } = w.bundle.campaign;
  const capital = [...provinces].sort((a, b) => (s.people[b] ?? 0) - (s.people[a] ?? 0) || a - b)[0];
  if (!rebels || capital === undefined) return null;
  const others = s.factions.filter((_, i) => i !== place);
  const ids = new Set(others.map(({ id }) => id));
  const colors = new Set(others.filter(({ alive }) => alive).map(({ color }) => color));
  let number = 1;
  while (ids.has(`rebels-${number}`)) number++;
  return {
    id: `rebels-${number}`, name: rebels.name.replace('{province}', () => w.bundle.map.provinces[capital]?.name ?? ''),
    color: rebels.colors.find((color) => !colors.has(color)) ?? rebels.colors[number % rebels.colors.length] ?? '#cccccc',
    kind: 'major', capital, alive: true, culture: cultureOf(s, provinces), money: w.bundle.balance.stability.rebelMoney, tickets: w.bundle.balance.tickets.start, taxLevel: 'normal', taxed: { level: 'normal', turns: w.bundle.balance.economy.taxTurns }, isRebel: true, lord: null, sworn: 0, restless: 0, debt: 0, isSinking: false, tyranny: 0,
  };
}

/** Every province puts a corps of its own people in the field. */
function takeUpArms({ w, s }: Turn, faction: number, provinces: readonly number[]): void {
  for (const province of provinces) {
    const men = w.rules.stability.rebels(w, s, province);
    if (men <= 0) continue;
    s.people[province] = (s.people[province] ?? 0) - men;
    addCorps(s, newCorps(s, faction, province, [{ class: w.bundle.balance.levyClass, lag: 0, men }]));
  }
}

/** Founds a country for every group of neighbouring provinces. Where that is not possible they stay, as angry as can be. */
export function secede(t: Turn, provinces: number[]): void {
  const { w, s, events } = t;
  const founded = groupsOf(w, provinces).flatMap((group) => {
    const place = freePlace(t);
    const country = place === null ? null : countryOf(t, group, place);
    if (place === null || !country) {
      for (const province of group) s.stability[province] = LAST_STRAW;
      return [];
    }
    const from = [...new Set(group.map((province) => (s.owner[province] ?? 0) - 1))].sort((a, b) => a - b);
    s.factions[place] = country;
    for (const province of group) {
      changeHands(s, province, { owner: place + 1 });
      s.repairing[province] = false;
    }
    takeUpArms(t, place, group);
    return [{ place, country, from, group }];
  });
  for (const { place, country, from, group } of founded) {
    for (const old of from) {
      changeOpinion(w, s, place, old, WORST);
      startWar(w, s, place, old);
    }
    events.push({ type: 'seceded', province: country.capital, faction: place, from, provinces: group });
  }
  // Once all land has changed hands, so that nobody is sent where the next country begins.
  for (const { place, group } of founded) {
    for (const province of group) for (const corps of corpsAt(s, province)) if (hostile(s, corps.faction, place)) sendHome(w, s, corps);
  }
  // Whoever has lost land to them asks for help; they have no allies themselves.
  for (const { place, from } of founded) for (const old of from) events.push(...callEverybody(w, s, old, place));
}
