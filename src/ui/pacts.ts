import { alliesOf, enemiesOf, lordOf, vassalsOf, warBetween } from '../core/diplomacy.ts';
import { isFriend, isHated, opinionOf } from '../core/relations.ts';
import type { World } from '../core/rules.ts';
import type { Effort, GameState } from '../core/state.ts';

// What a country has to do with others, sorted for the flags in its panel. The words are in words.ts.

export type SignKind = 'war' | 'lord' | 'vassal' | 'ally' | 'improve' | 'provoke' | 'annex' | 'truce' | 'friend' | 'hostile';
/** `count`: the turn a war began, turns left of what ends, or points of friendliness; null for lords and vassals. */
export interface Sign { kind: SignKind; on: number; count: number | null }

export const SECTIONS = ['war', 'bound', 'doing', 'standing'] as const;
export type SectionId = (typeof SECTIONS)[number];

/** The latest end of the treaties a country has with each other one. Two of them may hold at once. */
function trucesOf(s: GameState, faction: number): Map<number, number> {
  const ends = new Map<number, number>();
  for (const { sides: [a, b], until } of s.truces) {
    if (until <= s.turn || (a !== faction && b !== faction)) continue;
    const other = a === faction ? b : a;
    ends.set(other, Math.max(until, ends.get(other) ?? 0));
  }
  return ends;
}

/**
 * What a country has to do with every other one; sections without anything in them are left out.
 * Each country is named once for what it is, and once more for what is being done with it.
 */
export function sectionsOf(w: World, s: GameState, faction: number): { id: SectionId; signs: Sign[] }[] {
  const left = (until: number) => until - s.turn;
  const isAlive = ({ on }: Sign) => s.factions[on]?.alive === true;
  const lord = lordOf(s, faction);

  const war = enemiesOf(s, faction).map((on): Sign => ({ kind: 'war', on, count: warBetween(s, faction, on)?.since ?? null }));
  const bound: Sign[] = [
    ...(lord === null ? [] : [{ kind: 'lord' as const, on: lord, count: null }]),
    ...vassalsOf(s, faction).map((on): Sign => ({ kind: 'vassal', on, count: null })),
    ...alliesOf(s, faction).map((on): Sign => ({ kind: 'ally', on, count: left(s.alliances.find(({ sides }) => sides.includes(faction) && sides.includes(on))?.until ?? s.turn) })),
  ];
  const efforts = (kind: Effort['kind']) => s.efforts.flatMap((effort): Sign[] => (effort.from === faction && effort.kind === kind ? [{ kind, on: effort.to, count: left(effort.until) }] : []));
  const doing: Sign[] = [
    ...efforts('improve'), ...efforts('provoke'),
    ...s.annexations.flatMap((one): Sign[] => (one.by === faction ? [{ kind: 'annex', on: one.of, count: one.left }] : [])),
  ];

  const known = new Set([...war, ...bound].map(({ on }) => on));
  const truces = [...trucesOf(s, faction)].flatMap(([on, until]): Sign[] => (known.has(on) ? [] : [{ kind: 'truce', on, count: left(until) }]));
  for (const { on } of truces) known.add(on);
  const others = s.factions.flatMap((_, on) => (on === faction || known.has(on) ? [] : [on]));
  const feelings = (kind: 'friend' | 'hostile', isMeant: typeof isFriend) => others.flatMap((on): Sign[] => (isMeant(w, s, faction, on) ? [{ kind, on, count: opinionOf(w, s, faction, on) }] : []));

  const signs: Record<SectionId, Sign[]> = { war, bound, doing, standing: [...truces, ...feelings('friend', isFriend), ...feelings('hostile', isHated)] };
  return SECTIONS.flatMap((id) => {
    const alive = signs[id].filter(isAlive);
    return alive.length > 0 ? [{ id, signs: alive }] : [];
  });
}
