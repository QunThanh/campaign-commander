import { describe, expect, test } from 'vitest';
import type { TurnEvent } from '../../src/core/state.ts';
import { stopReasons, tick, type Clock, type Speed } from '../../src/ui/clock.ts';
import { testGame } from '../helpers/world.ts';

const at = (elapsed: number, speed: Speed = 1, isRunning = true): Clock => ({ elapsed, speed, isRunning });

describe('time', () => {
  test('ten days take ten seconds at speed 1 and two at speed 5', () => {
    expect(tick(at(0), 9_999, 10).isOver).toBe(false);
    expect(tick(at(0), 10_000, 10).isOver).toBe(true);
    expect(tick(at(0, 5), 2_000, 10).isOver).toBe(true);
    expect(tick(at(0, 2), 1_000, 10).clock.elapsed).toBe(2);
  });
  test('time never runs past the end of a turn', () => expect(tick(at(3), 60_000, 10)).toEqual({ clock: at(10), isOver: true }));
  test('time that stands still does not move', () => expect(tick(at(3, 5, false), 60_000, 10)).toEqual({ clock: at(3, 5, false), isOver: false }));
});

describe('what stops the time', () => {
  const { s, p, f } = testGame({ links: 'a-b b-c c-d', factions: { me: 'a b', foe: 'c', other: 'd' } });
  const [me, foe, other, a, b, c] = [f('me'), f('foe'), f('other'), p('a'), p('b'), p('c')];
  const fight = { factions: [me, foe], attackersLost: 1, defendersLost: 1, wall: 0, joint: 0, landed: false };
  const stops = (event: TurnEvent, before: TurnEvent[] = []) => stopReasons(s, [event], before);

  test.each<TurnEvent>([
    { type: 'warDeclared', by: foe, on: me, just: true },
    { type: 'punished', faction: me, leader: foe, helpers: [other] },
    { type: 'tyrannyWarning', faction: me },
    { type: 'becameEnemy', faction: foe, ours: me, theirs: other },
    { type: 'allianceEnded', sides: [foe, me], by: foe },
    { type: 'ceasefireOffered', by: foe, to: me, refused: false, terms: null },
    { type: 'ceasefire', sides: [foe, me], payer: null, money: 0 },
    { type: 'peace', winner: foe, loser: me, provinces: [], men: 0, money: 0 },
    { type: 'assault', province: a, attacker: foe, defender: me, won: false, ...fight },
    { type: 'assault', province: a, attacker: foe, defender: me, won: true, ...fight },
    { type: 'captured', province: a, by: foe, from: me },
    { type: 'occupied', province: a, by: foe, from: me },
    { type: 'destroyed', corps: 1, faction: me, province: a },
    { type: 'orderCancelled', corps: 1, faction: me, province: a },
    { type: 'indebted', faction: me, turns: 1, limit: 5 },
    { type: 'bankrupt', faction: me },
    { type: 'deserted', faction: me, men: 10 },
    { type: 'riot', province: a },
    { type: 'seceded', province: a, faction: other, from: [me], provinces: [a] },
    { type: 'unrest', provinces: [a], to: 'riot' },
    { type: 'vassalRestless', lord: me, vassal: foe, why: 'cold', left: 4, isWarning: true },
    { type: 'vassalLeft', lord: me, vassal: foe, why: 'cold' },
    { type: 'annexStopped', by: me, of: foe, why: 'money' },
    { type: 'voted', by: me, of: foe, joined: [b], against: [], percents: [60] },
    { type: 'settled', by: foe, with: me, take: [], give: [], money: 0 },
    { type: 'called', by: other, to: me, on: foe },
    { type: 'ceasefire', sides: [foe, other], payer: null, money: 0, resting: [me] },
    { type: 'settled', by: foe, with: other, take: [], give: [], money: 0, resting: [me] },
    { type: 'peace', winner: foe, loser: other, provinces: [], men: 0, money: 0, resting: [me] },
    { type: 'pledgeDue', province: a, left: 3 },
    { type: 'pledgeBroken', province: b, by: me },
    { type: 'gameOver', outcome: 'lost' },
  ])('$type that has to do with the player', (event) => expect(stops(event)).toEqual([event]));

  test.each<TurnEvent>([
    { type: 'punished', faction: foe, leader: me, helpers: [other] },
    { type: 'tyrannyWarning', faction: foe },
    { type: 'warDeclared', by: foe, on: other, just: true },
    { type: 'joinedWar', faction: other, by: foe, on: me },
    { type: 'allianceEnded', sides: [foe, other], by: foe },
    // It was told a turn ahead.
    { type: 'allianceEnded', sides: [foe, me], by: null },
    { type: 'ceasefireOffered', by: foe, to: other, refused: true, terms: null },
    { type: 'ceasefire', sides: [foe, other], payer: null, money: 0 },
    { type: 'peace', winner: foe, loser: other, provinces: [], men: 0, money: 0 },
    { type: 'assault', province: c, attacker: other, defender: foe, won: false, ...fight, factions: [foe, other] },
    { type: 'captured', province: c, by: other, from: foe },
    { type: 'occupied', province: c, by: other, from: foe },
    { type: 'destroyed', corps: 1, faction: foe, province: c },
    { type: 'orderCancelled', corps: 1, faction: foe, province: c },
    { type: 'indebted', faction: foe, turns: 1, limit: 5 },
    { type: 'bankrupt', faction: foe },
    { type: 'deserted', faction: foe, men: 10 },
    { type: 'riot', province: c },
    { type: 'seceded', province: c, faction: other, from: [foe], provinces: [c] },
    { type: 'vassalRestless', lord: foe, vassal: other, why: 'cold', left: 4, isWarning: true },
    { type: 'vassalLeft', lord: foe, vassal: other, why: 'cold' },
    { type: 'annexStopped', by: foe, of: other, why: 'money' },
    { type: 'voted', by: foe, of: other, joined: [b], against: [], percents: [60] },
    { type: 'settled', by: foe, with: other, take: [], give: [], money: 0 },
    { type: 'pledgeDue', province: p('c'), left: 3 },
    { type: 'pledgeBroken', province: b, by: foe },
  ])('$type among others does not', (event) => expect(stops(event)).toEqual([]));

  test.each<TurnEvent>([
    { type: 'warDeclared', by: me, on: foe, just: true },
    { type: 'ceasefireOffered', by: me, to: foe, refused: true, terms: null },
    { type: 'peace', winner: me, loser: foe, provinces: [], men: 0, money: 0 },
    { type: 'assault', province: c, attacker: me, defender: foe, won: false, ...fight },
    { type: 'captured', province: c, by: me, from: foe },
    { type: 'built', province: a, building: 'wall', by: me },
    { type: 'assimilated', province: a },
    { type: 'annexed', by: me, of: foe, provinces: [c], men: 0 },
    { type: 'effortEnded', by: me, on: foe, kind: 'improve' },
    { type: 'marched', corps: 1, faction: me, from: a, to: b },
    { type: 'vassalLeft', lord: me, vassal: foe, why: 'released' },
    { type: 'annexStopped', by: me, of: foe, why: 'cancelled' },
    // Told by the ballot in the state.
    { type: 'voted', by: me, of: foe, joined: [], against: [b], percents: [] },
  ])('$type that the player brought about does not', (event) => expect(stops(event)).toEqual([]));

  test('unrest stops it again only when another province is restless', () => {
    const before: TurnEvent[] = [{ type: 'unrest', provinces: [a, b], to: 'riot' }];
    const unrest = (provinces: number[], to: 'riot' | 'secession' = 'riot'): TurnEvent => ({ type: 'unrest', provinces, to });
    expect(stops(unrest([a, b]), before)).toEqual([]);
    expect(stops(unrest([b]), before)).toEqual([]);
    expect(stops(unrest([a, b]), [unrest([a])])).toEqual([unrest([a, b])]);
    expect(stops(unrest([a], 'secession'), before)).toEqual([unrest([a], 'secession')]);
  });

  test('what goes on from turn to turn stops it once', () => {
    const unpaid: TurnEvent = { type: 'deserted', faction: me, men: 10 };
    expect(stops(unpaid, [{ type: 'deserted', faction: me, men: 20 }])).toEqual([]);
    expect(stops(unpaid, [{ type: 'deserted', faction: foe, men: 20 }])).toEqual([unpaid]);
    expect(stops({ type: 'indebted', faction: me, turns: 2, limit: 5 })).toEqual([]);
  });

  test('a vassal that wants to leave stops it as often as it warns', () => {
    const restless = (left: number, isWarning: boolean): TurnEvent => ({ type: 'vassalRestless', lord: me, vassal: foe, why: 'cold', left, isWarning });
    expect(stops(restless(5, false), [restless(6, true)])).toEqual([]);
    expect(stops(restless(2, true), [restless(3, false)])).toEqual([restless(2, true)]);
  });
});
