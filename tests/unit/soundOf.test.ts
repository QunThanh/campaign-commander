import { describe, expect, test } from 'vitest';
import type { TurnEvent } from '../../src/core/state.ts';
import type { Fight, Siege } from '../../src/render/fights.ts';
import { newsSound, sceneCues, stopSound } from '../../src/ui/soundOf.ts';
import type { SceneId, Stop } from '../../src/ui/stops.ts';

const ME = 0;
const stop = (scene: SceneId): Stop => ({ scene, other: 1, events: [] });

describe('pop-ups', () => {
  test.each([['war', 'war'], ['truce', 'peace'], ['surrender', 'stop'], ['offer', 'stop'], ['lost', 'stop'], ['held', 'stop'], ['allied', 'ally'], ['sworn', 'vassal'], ['call', 'war'], ['called', 'declare'], ['punished', 'war'], ['tyranny', 'stop']] as const)('"%s" sounds like %s', (scene, sound) => {
    expect(stopSound(stop(scene), false)).toBe(sound);
  });
  test('the small gong rings once a turn, the others every time', () => {
    expect([stopSound(stop('lost'), true), stopSound(stop('war'), true), stopSound(stop('truce'), true), stopSound(stop('allied'), true), stopSound(stop('sworn'), true)]).toEqual([null, 'war', 'peace', 'ally', 'vassal']);
  });
});

describe('news without a pop-up', () => {
  const sworn: TurnEvent = { type: 'sworn', lord: ME, vassal: 2, isForced: false, left: [] };
  const allied: TurnEvent = { type: 'allied', by: 1, with: ME, accepted: true };
  const peace: TurnEvent = { type: 'peace', winner: ME, loser: 1, provinces: [], men: 0, money: 0 };
  const war: TurnEvent = { type: 'warDeclared', by: ME, on: 1, just: true };

  test('each good thing has its sound', () => {
    expect([[sworn], [allied], [peace], [war]].map((events) => newsSound(ME, events))).toEqual(['vassal', 'ally', 'peace', 'declare']);
  });
  test('of several the vassal goes first, then the ally, then peace', () => {
    expect([newsSound(ME, [peace, allied, sworn]), newsSound(ME, [peace, allied])]).toEqual(['vassal', 'ally']);
  });
  test('what was turned down, lost, or is the business of others is silent', () => {
    const silent: TurnEvent[] = [
      { ...allied, accepted: false }, { ...allied, with: 2 }, { ...sworn, lord: 1 }, { ...peace, winner: 1, loser: ME }, { ...war, by: 1, on: 2 }, { ...war, by: 1, on: ME }, { type: 'built', province: 0, building: 'x', by: ME },
    ];
    expect(silent.map((event) => newsSound(ME, [event]))).toEqual(silent.map(() => null));
  });
  test('a ceasefire is left to its pop-up', () => {
    expect(newsSound(ME, [{ type: 'renewed', by: ME, with: 1, kind: 'truce', accepted: true }])).toBe('ally');
    expect(newsSound(ME, [{ type: 'renewed', by: ME, with: 1, kind: 'truce', accepted: false }])).toBeNull();
    expect(newsSound(ME, [{ type: 'ceasefire', sides: [ME, 1], payer: null, money: 0 }])).toBeNull();
  });
});

describe('battles on the map', () => {
  const party = { relation: 'enemy', card: null, corps: [], from: null, rides: false, lost: 100, now: { corps: [], relations: [] } } as const;
  const battle: Fight = { place: 1, atSea: false, attacker: party, defender: party, attackerWon: true, siege: null };
  const siege = (more: Partial<Siege>): Siege => ({ hurt: 15, breaks: false, storms: false, by: 'self', engines: 2, ...more });
  const cracked: Fight = { ...battle, attacker: null, siege: siege({}) };
  const broken: Fight = { ...battle, attacker: null, siege: siege({ breaks: true }) };
  const stormed: Fight = { ...battle, siege: siege({ breaks: true, storms: true }) };

  test.each<[string, Fight[], [string, number][]]>([
    ['a battle', [battle], [['battle', 0]]],
    ['a wall that cracks', [cracked], [['siege', 0]]],
    ['a wall that falls and is stormed', [stormed], [['breach', 0], ['battle', 700]]],
    ['three battles at once', [battle, battle, battle], [['battle', 0]]],
    ['one wall that cracks and one that falls', [cracked, broken], [['breach', 0]]],
    ['a storm here and a battle there', [stormed, battle], [['breach', 0], ['battle', 0]]],
    ['nothing', [], []],
  ])('%s', (_, fights, cues) => {
    expect(sceneCues(fights, 'melee').map(({ id, after }) => [id, after])).toEqual(cues);
    expect(sceneCues(fights, 'guns').map(({ id, after }) => [id, after])).toEqual(cues.map(([id, after]) => [`${id}-guns`, after]));
  });
});
