import { describe, expect, test } from 'vitest';
import type { TestGame, Setup } from '../helpers/world.ts';
import { testGame } from '../helpers/world.ts';
import type { Effort, GameState, TurnEvent } from '../../src/core/state.ts';
import { groupStrengths } from '../../src/core/vassals.ts';
import { armyOdds, partnersAgainst, pickWars, relate, seekProtectors } from '../../packs/rules/co-ban/lib/rivals.ts';

const FACTIONS: Record<string, string> = { me: 'me', big: 'a b', foe: 'c d' };
/** The player beside a lord, and that one beside another. */
const board = (more: Partial<Setup> = {}): TestGame => testGame({ links: 'me-a a-b b-c c-d', factions: FACTIONS, thinking: true, ...more });

/** What one man on foot is worth in defence, and the militia of a capital, in the balance of the tests. */
const HOLDS = 1.1 * 1.25;
const MILITIA = 2500;

describe('how strong a country is', () => {
  test('a lord counts with its vassals, and so does a vassal', () => {
    const { w, s, corps } = board({ vassals: ['big-foe'] });
    corps('big', 'a', 7000);
    corps('foe', 'c', 3000);
    const own = w.rules.peace.strengths(w, s);
    const both = (own[1] ?? 0) + (own[2] ?? 0);
    expect(groupStrengths(w, s)).toEqual([own[0], both, both]);
  });
});

describe('men against men', () => {
  /** Every country with a corps that stays in its capital. */
  const guarded = (more: Partial<Setup> = {}, all: string[] = ['big']): TestGame => {
    const game = board(more);
    for (const id of all) game.corps(id, (more.factions ?? FACTIONS)[id]?.split(' ')[0] ?? '', 20_000);
    return game;
  };
  const odds = (game: TestGame) => armyOdds(game.w, game.s, game.f('big'), game.f('foe'));

  test('all of one side against all of the other and its capital, wherever they stand and whatever they do', () => {
    const game = guarded();
    game.corps('big', 'a', 6000);
    game.corps('big', 'b', 4000);
    game.corps('foe', 'd', 4000, { order: { type: 'attack', to: game.p('b') } });
    expect(odds(game)).toBeCloseTo(10_000 / (4000 * HOLDS + MILITIA));
  });

  test('walls count', () => {
    const game = guarded({ buildings: { c: ['wall'] } });
    game.corps('big', 'a', 10_000);
    game.corps('foe', 'c', 4000);
    expect(odds(game)).toBeCloseTo(10_000 / ((4000 * HOLDS + MILITIA) * 1.35));
  });

  test('the stable of the enemy does not help the riders of the attacker', () => {
    const game = guarded({ buildings: { c: ['stable'] } });
    game.corps('big', 'a', 1000, { class: 'horse' });
    expect(odds(game)).toBeCloseTo((1000 * 1.35) / MILITIA);
  });

  test('vassals fight on both sides', () => {
    const game = guarded({ links: 'me-a a-b b-c c-d d-e e-f', factions: { ...FACTIONS, page: 'e', squire: 'f' }, vassals: ['big-page', 'foe-squire'] }, ['big', 'page']);
    game.corps('page', 'e', 5000);
    game.corps('squire', 'f', 1000);
    expect(odds(game)).toBeCloseTo(5000 / (1000 * HOLDS + MILITIA));
  });

  test('engines and men at sea do not attack', () => {
    const game = guarded({ seas: 'bay', seaLinks: 'b-bay' });
    game.corps('big', 'a', 9000, { engines: 5 });
    game.corps('big', 'bay', 9000);
    expect(odds(game)).toBe(0);
  });

  test('whoever guards the capital of the attacker stays there', () => {
    const game = board();
    game.corps('big', 'a', 50_000);
    expect(odds(game)).toBe(0);
    game.corps('big', 'a', 5000);
    expect(odds(game)).toBeCloseTo(5000 / MILITIA);
  });

  test('allies count by how likely they are to come', () => {
    const allied = (friend: 'big' | 'foe', change: (game: TestGame) => void = () => {}) => {
      const game = guarded({ links: 'me-a a-b b-c c-d d-e', factions: { ...FACTIONS, pal: 'e' }, alliances: [`${friend}-pal`] }, friend === 'big' ? ['big', 'pal'] : ['big']);
      game.corps('big', 'a', 10_000);
      game.corps('foe', 'c', 4000);
      game.corps('pal', 'e', 5000);
      change(game);
      return game;
    };
    const chance = ({ w, s, f }: TestGame, by: string, on: string, isAttacked: boolean) => w.rules.relations.joinChance(w, s, f(by), f('pal'), f(on), isAttacked).chance;
    const theirs = allied('foe');
    expect(odds(theirs)).toBeCloseTo(10_000 / (4000 * HOLDS + MILITIA + chance(theirs, 'foe', 'big', true) * 5000 * HOLDS));
    const ours = allied('big');
    expect(odds(ours)).toBeCloseTo((10_000 + chance(ours, 'big', 'foe', false) * 5000) / (4000 * HOLDS + MILITIA));
    const resting = allied('foe', ({ s, f }) => s.truces.push({ sides: [f('pal'), f('big')], until: 99 }));
    expect(odds(resting)).toBeCloseTo(10_000 / (4000 * HOLDS + MILITIA));
  });
});

const SEEDS = 200;
/** What comes of the same position under many seeds. */
const overSeeds = <T>({ s }: TestGame, run: (copy: GameState) => T): T[] => Array.from({ length: SEEDS }, (_, seed) => run({ ...structuredClone(s), random: seed * 7919 }));
const feel = ({ s, f }: TestGame, a: string, b: string, value: number) => { s.opinions[[f(a), f(b)].sort((x, y) => x - y).join('-')] = value; };

describe('going to war', () => {
  /** Big hates its neighbour, which has 4,000 men in its capital: 10,400 are enough. */
  const ready = (men = 10_500, more: Partial<Setup> = {}): TestGame => {
    const game = board(more);
    game.s.turn = 9;
    // The first one stays in the capital.
    game.corps('big', 'a', 1000);
    game.corps('big', 'a', men);
    game.corps('foe', 'c', 4000);
    feel(game, 'big', 'foe', -60);
    return game;
  };
  /** Every war that is declared under some seed, as "by-on", and "none" when there is a seed without any. */
  const wars = (game: TestGame): string[] => {
    const names = ({ by, on }: { by: number; on: number }) => [by, on].map((one) => game.s.factions[one]?.id).join('-');
    const declared = (events: TurnEvent[]) => events.flatMap((event) => (event.type === 'warDeclared' ? [names(event)] : []));
    return [...new Set(overSeeds(game, (s) => declared(pickWars(game.w, s)).join(' ') || 'none'))].sort();
  };
  const PEACE = ['none'];
  const WAR = ['big-foe', 'none'];

  test('takes 1.3 times the men that hold the capital', () => {
    expect([wars(ready(10_500)), wars(ready(10_300))]).toEqual([WAR, PEACE]);
  });

  test('takes hatred as well', () => {
    const game = ready(90_000);
    feel(game, 'big', 'foe', -59);
    expect(wars(game)).toEqual(PEACE);
  });

  test('goes against the easiest of those it can beat, the player among them', () => {
    const against = (men: number) => {
      const game = ready(40_000);
      game.corps('me', 'me', men);
      feel(game, 'me', 'big', -60);
      return wars(game);
    };
    expect([against(9000), against(1000)]).toEqual([WAR, ['big-me', 'none']]);
  });

  test('comes one at a time, those of others included', () => {
    const beyond = { links: 'me-a a-b b-c c-d x-y', factions: { ...FACTIONS, one: 'x', two: 'y' } };
    expect(wars(ready(10_500, { ...beyond, wars: ['big-one'] }))).toEqual(PEACE);
    expect(wars(ready(10_500, { ...beyond, wars: ['one-two'], alliances: ['one-big'], helpers: ['one-two:big'] }))).toEqual(PEACE);
    expect(wars(ready(10_500, { ...beyond, wars: ['one-two'] }))).toEqual(WAR);
  });

  test('waits for the fifth turn', () => {
    const at = (turn: number) => { const game = ready(); game.s.turn = turn; return wars(game); };
    expect([at(4), at(5)]).toEqual([PEACE, WAR]);
  });

  test('spares allies, and those it has peace with', () => {
    const resting = ready();
    resting.s.truces.push({ sides: [1, 2], until: 20 });
    expect([wars(resting), wars(ready(10_500, { alliances: ['big-foe'] }))]).toEqual([PEACE, PEACE]);
  });

  test('is nothing for vassals and chieftains, on either side', () => {
    const other = { links: 'me-a a-b b-c c-d x', factions: { ...FACTIONS, lord: 'x' } };
    for (const more of [{ ...other, vassals: ['lord-big'] }, { ...other, vassals: ['lord-foe'] }, { chieftains: ['big'] }, { chieftains: ['foe'] }]) expect(wars(ready(90_000, more))).toEqual(PEACE);
  });

  test('three lords against the player are enough, those who punish it aside, but others can still be attacked', () => {
    const besieged = { links: 'me-a a-b b-c c-d x-y z', factions: { ...FACTIONS, one: 'x', two: 'y', three: 'z' } };
    const against = (enemies: string[], feeling: number) => {
      const game = ready(40_000, { ...besieged, wars: enemies });
      feel(game, 'me', 'big', -60);
      feel(game, 'big', 'foe', feeling);
      return wars(game);
    };
    expect(against(['one-me', 'two-me'], 10)).toEqual(['big-me', 'none']);
    expect(against(['one-me', 'two-me', 'three-me'], 10)).toEqual(PEACE);
    expect(against(['one-me', 'two-me', 'three-me'], -60)).toEqual(WAR);
    const game = ready(40_000, { ...besieged, wars: ['one-me', 'two-me', 'three-me'] });
    feel(game, 'me', 'big', -60);
    feel(game, 'big', 'foe', 10);
    game.s.wars[2]!.isPunitive = true;
    expect(wars(game)).toEqual(['big-me', 'none']);
  });

  test('begins once between two countries that both want it', () => {
    const game = ready();
    game.corps('foe', 'c', 4000);
    const { combat } = game.w.rules;
    game.w.rules = { ...game.w.rules, combat: { ...combat, militia: () => 0, fieldPower: () => 1 } };
    expect(wars(game)).toEqual(['big-foe', 'foe-big', 'none']);
  });

  test('needs men who can attack', () => {
    const game = board();
    game.s.turn = 9;
    game.corps('big', 'a', 50_000, { engines: 5 });
    feel(game, 'big', 'foe', -60);
    expect(wars(game)).toEqual(PEACE);
  });
});

describe('going to war together', () => {
  /** Three neighbours of a capital that needs 8,000 men for even odds; the first of each country stays at home. */
  const around = (men: Record<string, number>, more: Partial<Setup> = {}): TestGame => {
    const game = testGame({ links: 'big-foe pal-foe far-foe me', factions: { me: 'me', big: 'big', foe: 'foe', pal: 'pal', far: 'far' }, thinking: true, tyrants: true, ...more });
    game.s.turn = 9;
    for (const [id, count] of Object.entries(men)) {
      game.corps(id, id, 100);
      game.corps(id, id, count);
      feel(game, id, 'foe', -60);
    }
    game.corps('foe', 'foe', 4000);
    return game;
  };
  const TWO = { big: 6400, pal: 6000 };
  const partners = (game: TestGame, on = 'foe') => partnersAgainst(game.w, game.s, game.f('big'), game.f(on))?.map((one) => game.s.factions[one]?.id) ?? null;
  const declared = (game: TestGame) => overSeeds(game, (s) => pickWars(game.w, s).flatMap((event) => (event.type === 'warDeclared' ? [`${game.s.factions[event.by]?.id}-${game.s.factions[event.on]?.id}`] : [])).join(' ') || 'none');

  test('two that are too weak alone declare war in the same turn, each its own', () => {
    const game = around(TWO);
    expect(partners(game)).toEqual(['big', 'pal']);
    expect([...new Set(declared(game))].sort()).toEqual(['big-foe pal-foe', 'none', 'pal-foe big-foe']);
    const s = overSeeds(game, (copy) => { pickWars(game.w, copy); return copy; }).find(({ wars }) => wars.length > 0)!;
    expect(s.wars.map(({ sides, helpers }) => [sides[1], helpers])).toEqual([[2, [[], []]], [2, [[], []]]]);
  });

  test('even when they are allies', () => {
    // With more men one of them would go alone and call the other.
    const game = around({ big: 5500, pal: 5500 }, { alliances: ['big-pal'] });
    expect(partners(game)).toEqual(['big', 'pal']);
    expect([...new Set(declared(game))].filter((one) => one !== 'none').every((one) => one.split(' ').length === 2)).toBe(true);
  });

  test('whoever can do it alone does', () => {
    expect(partners(around({ big: 10_500, pal: 6000 }))).toEqual(['big']);
  });

  test('no more than it takes, the strongest first', () => {
    expect(partners(around({ big: 4000, pal: 5000, far: 7000 }))).toEqual(['big', 'far']);
    expect(partners(around({ big: 3000, pal: 3000, far: 5000 }))).toEqual(['big', 'far', 'pal']);
    expect(partners(around({ big: 3000, pal: 3000, far: 3000 }))).toBeNull();
  });

  test('not with those who do not hate it, are at war, have peace with it or hold back', () => {
    const without = (change: (game: TestGame) => void, more: Partial<Setup> = {}) => { const game = around(TWO, more); change(game); return partners(game); };
    expect(without((game) => feel(game, 'pal', 'foe', -59))).toBeNull();
    expect(without(() => {}, { wars: ['pal-far'] })).toBeNull();
    expect(without(({ s, f }) => { s.truces.push({ sides: [f('pal'), f('foe')], until: 99 }); })).toBeNull();
    expect(without(() => {}, { links: 'big-foe foe-far far-pal me' })).toBeNull();
    expect(without(({ s, f }) => { s.factions[f('pal')]!.tyranny = 80; })).toBeNull();
    expect(without(({ s, f }) => { s.factions[f('pal')]!.tyranny = 79.5; })).toEqual(['big', 'pal']);
  });

  test('never with the player, and never more than three against it', () => {
    const isMine = around({ big: 6400, me: 6000 }, { links: 'big-foe me-foe pal far' });
    expect(partners(isMine)).toBeNull();
    const against = (more: Partial<Setup>, men: Record<string, number>) => {
      const game = testGame({ links: 'big-me pal-me far-me foe', factions: { me: 'me', big: 'big', foe: 'foe', pal: 'pal', far: 'far' }, thinking: true, ...more });
      for (const [id, count] of Object.entries(men)) { game.corps(id, id, 100); game.corps(id, id, count); feel(game, id, 'me', -60); }
      game.corps('me', 'me', 4000);
      return partners(game, 'me');
    };
    const three = { big: 3000, pal: 3000, far: 5000 };
    expect(against({}, three)).toEqual(['big', 'far', 'pal']);
    expect(against({ wars: ['foe-me'] }, three)).toBeNull();
  });

  test('a lord that has taken too much begins no war, and one that is being punished neither', () => {
    const wars = (change: (game: TestGame) => void) => { const game = around({ big: 20_000 }); change(game); return [...new Set(declared(game))].sort(); };
    expect(wars(({ s, f }) => { s.factions[f('big')]!.tyranny = 79.5; })).toEqual(['big-foe', 'none']);
    expect(wars(({ s, f }) => { s.factions[f('big')]!.tyranny = 80; })).toEqual(['none']);
    expect(wars(({ s, f }) => { s.wars = [{ sides: [f('far'), f('big')], since: 1, stakes: [0, 1].map(() => ({ land: {}, capital: 0, landPoints: 0, men: 0, killed: 0, killedBy: {} })) as never, helpers: [[], []], quiet: [0, 0], isPunitive: true }]; })).toEqual(['none']);
  });
});

describe('friends and enemies', () => {
  const EFFORT = { until: 40 };
  /** What `faction` begins under some seed, as "kind target", each seed by itself. */
  const begins = (game: TestGame, run: (s: GameState) => void, faction = 'big'): string[] => {
    const words = ({ kind, to }: Effort) => `${kind} ${game.s.factions[to]?.id}`;
    return [...new Set(overSeeds(game, (s) => { run(s); return s.efforts.filter(({ from }) => from === game.f(faction)).map(words).join(', ') || 'nothing'; }))].sort();
  };
  const provokes = (game: TestGame) => begins(game, (s) => relate(game.w, s));
  const seeks = (game: TestGame) => begins(game, (s) => seekProtectors(game.w, s));
  /** With so many men each; land gives 10 points to the player and 12 to the others, 1,000 men one more. */
  const armed = (men: Record<string, number>, more: Partial<Setup> = {}): TestGame => {
    const game = board(more);
    for (const [id, count] of Object.entries(men)) game.corps(id, FACTIONS[id]?.split(' ')[0] ?? '', count);
    return game;
  };

  test('it provokes the weakest neighbour, and only one it outweighs 1.3 times', () => {
    expect(provokes(armed({ me: 1000, big: 30_000, foe: 5000 }))).toEqual(['nothing', 'provoke me']);
    expect(provokes(armed({ me: 10_000, big: 30_000, foe: 5000 }))).toEqual(['nothing', 'provoke foe']);
    expect(provokes(armed({ me: 5000, big: 6000, foe: 3000 }))).toEqual(['nothing']);
  });

  test('it leaves friends, allies and those it has peace with alone, and everybody while it is at war', () => {
    const strong = { big: 30_000 };
    const friends = armed(strong);
    feel(friends, 'big', 'foe', 30);
    expect(provokes(friends)).toEqual(['nothing', 'provoke me']);
    expect(provokes(armed(strong, { alliances: ['big-foe'] }))).toEqual(['nothing', 'provoke me']);
    const resting = armed(strong);
    resting.s.truces.push({ sides: [0, 1], until: 99 });
    expect(provokes(resting)).toEqual(['nothing', 'provoke foe']);
    expect(provokes(armed(strong, { wars: ['big-foe'] }))).toEqual(['nothing']);
  });

  test('it gives up when it has become the weaker one, while the other goes on', () => {
    const game = armed({ foe: 9000 });
    game.s.efforts = [{ from: 1, to: 2, kind: 'provoke', ...EFFORT }, { from: 2, to: 1, kind: 'provoke', ...EFFORT }];
    relate(game.w, game.s);
    expect(game.s.efforts).toEqual([{ from: 2, to: 1, kind: 'provoke', ...EFFORT }]);
  });

  test('what the player does is left to the player', () => {
    const game = armed({ big: 9000 });
    game.s.efforts = [{ from: 0, to: 1, kind: 'provoke', ...EFFORT }];
    relate(game.w, game.s);
    expect(game.s.efforts.filter(({ from }) => from === 0)).toHaveLength(1);
  });

  test('a small lord befriends the strongest neighbour, the player among them', () => {
    expect(seeks(armed({ me: 10_000, foe: 20_000 }))).toEqual(['improve foe', 'nothing']);
    expect(seeks(armed({ me: 20_000, foe: 10_000 }))).toEqual(['improve me', 'nothing']);
    expect(seeks(armed({ me: 3000, foe: 3000 }))).toEqual(['nothing']);
  });

  test('but not one that hates it, nor an ally', () => {
    const strong = { me: 10_000, foe: 20_000 };
    const hated = armed(strong);
    feel(hated, 'big', 'foe', -60);
    expect(seeks(hated)).toEqual(['improve me', 'nothing']);
    expect(seeks(armed(strong, { alliances: ['big-foe'] }))).toEqual(['improve me', 'nothing']);
    feel(hated, 'me', 'big', -60);
    expect(seeks(hated)).toEqual(['nothing']);
  });

  test('nor whoever provokes it: it gives up and looks elsewhere', () => {
    const game = armed({ me: 10_000, foe: 20_000 });
    game.s.efforts = [{ from: 1, to: 2, kind: 'improve', ...EFFORT }, { from: 2, to: 1, kind: 'provoke', ...EFFORT }];
    expect(seeks(game)).toEqual(['improve me', 'nothing']);
  });

  test('not even as an enemy of its enemies', () => {
    const useful = armed({ foe: 3000 }, { links: 'me-a a-b b-c c-d x', factions: { ...FACTIONS, hated: 'x' }, wars: ['foe-hated'] });
    feel(useful, 'big', 'hated', -60);
    expect(provokes(useful)).toContain('improve foe');
    useful.s.efforts = [{ from: 2, to: 1, kind: 'provoke', ...EFFORT }];
    expect(provokes(useful).join()).not.toContain('improve foe');
  });

  test('a friendship the player works on is left to the player', () => {
    const game = armed({ foe: 20_000 });
    game.s.efforts = [{ from: 0, to: 1, kind: 'improve', ...EFFORT }, { from: 1, to: 0, kind: 'provoke', ...EFFORT }];
    seekProtectors(game.w, game.s);
    expect(game.s.efforts).toContainEqual({ from: 0, to: 1, kind: 'improve', ...EFFORT });
  });

  test('with little to spend a protector comes before an enemy', () => {
    const game = board({ links: 'me-a a-b b-c c-d b-e', factions: { ...FACTIONS, weak: 'e' }, tickets: { big: 2 } });
    game.corps('big', 'a', 3000);
    game.corps('foe', 'c', 20_000);
    expect(begins(game, (s) => { seekProtectors(game.w, s); relate(game.w, s); })).toEqual(['improve foe', 'nothing', 'provoke me']);
  });
});
