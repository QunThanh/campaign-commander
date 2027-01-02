import { describe, expect, test } from 'vitest';
import { forecast, healScars, losingStability, stabilityWhenTaken } from '../../src/core/stability.ts';
import type { TaxLevel } from '../../src/core/packs/types.ts';
import { raiseProblem, reinforceProblem } from '../../src/core/recruit.ts';
import { changeHands, SCAR, scar, type GameState, type TurnEvent } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { signPeace } from '../../src/core/peace.ts';
import { signTerms } from '../../src/core/settlement.ts';
import { joinProvinces } from '../../src/core/vote.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

const FOREIGN = { other: 1 };
/** The player owns its capital "a" and "b"; "x" and "y" belong to a neighbour who is left in peace. */
const land = (setup: Partial<Setup> = {}): TestGame => testGame({ links: 'a-b b-x x-y', factions: { me: 'a b', other: 'x y' }, ...setup });
const B = 1;

/** Plays until `stop` says so, and returns how many turns that took. */
function turnsUntil({ w, s }: TestGame, stop: (state: GameState, events: TurnEvent[]) => boolean): number {
  let state = s;
  for (let turns = 1; turns <= 150; turns++) {
    const next = runTurn(w, state);
    state = next.state;
    if (stop(state, next.events)) return turns;
  }
  return Infinity;
}
const after = ({ w, s }: TestGame, turns = 1): { state: GameState; events: TurnEvent[] } => {
  let result = { state: s, events: [] as TurnEvent[] };
  for (let i = 0; i < turns; i++) result = runTurn(w, result.state);
  return result;
};

describe('how long a province stays quiet', () => {
  test.each<[string, TaxLevel, Record<string, number>, number, number]>([
    ['own culture, high taxes', 'high', { one: 1 }, 25, 50],
    ['own culture, very high taxes', 'extreme', { one: 1 }, 10, 20],
    ['foreign, medium taxes', 'normal', FOREIGN, 50, 100],
  ])('%s', (_name, level, culture, riot, end) => {
    const make = () => {
      const game = land({ cultures: { b: culture } });
      game.s.factions[0]!.taxLevel = level;
      return game;
    };
    expect(forecast(make().w, make().s, B)).toEqual({ riot, secession: end });
    expect(turnsUntil(make(), (_, events) => events.some((event) => event.type === 'riot' && event.province === B))).toBe(riot);
    expect(turnsUntil(make(), (_, events) => events.some((event) => event.type === 'seceded' && event.province === B))).toBe(end);
  });

  test('medium taxes on the own people never end badly, and nothing goes above 100 or below 0', () => {
    const game = land();
    expect(forecast(game.w, game.s, B)).toEqual({ riot: null, secession: null });
    expect(after(game).state.stability).toEqual([100, 100, 100, 100]);
    game.s.factions[0]!.taxLevel = 'extreme';
    game.s.stability[0] = 3;
    game.w.bundle.campaign.rebels = null;
    expect(after(game).state.stability[0]).toBe(0);
  });

  test('a rioting province is only told how long it has until it breaks away; a capital never does', () => {
    const game = land();
    game.s.factions[0]!.taxLevel = 'high';
    game.s.stability = [40, 40, 100, 100];
    expect([0, 1].map((province) => forecast(game.w, game.s, province))).toEqual([{ riot: null, secession: null }, { riot: null, secession: 20 }]);
  });
});

describe('what changes it', () => {
  const change = ({ w, s }: TestGame, province = B) => w.rules.stability.change(w, s, province);

  test('taxes and foreign people, by their share', () => {
    const game = land({ cultures: { b: { one: 0.4, other: 0.6 } } });
    expect(change(game).tax).toBe(2);
    expect(change(game).foreign).toBeCloseTo(-1.8);
    expect(game.w.rules.stability.foreignShare(game.s, B)).toBeCloseTo(0.6);
    expect(after(game).state.stability[B]).toBe(100);
    game.s.factions[0]!.taxLevel = 'high';
    expect(after(game).state.stability[B]).toBe(96.2);
  });

  test('1,000 men of the owner keep order, 999 do not, and more do no more', () => {
    const guard = (setUp: (game: TestGame) => void, setup: Partial<Setup> = {}) => {
      const game = land(setup);
      setUp(game);
      return change(game).guard;
    };
    expect(guard(({ corps }) => { corps('me', 'b', 999); })).toBe(0);
    expect(guard(({ corps }) => { corps('me', 'b', 1000); })).toBe(4);
    expect(guard(({ corps }) => { corps('me', 'b', 2000); corps('me', 'b', 2000); })).toBe(4);
    expect(guard(({ corps }) => { corps('me', 'b', 500); corps('me', 'b', 500); })).toBe(4);
    expect(guard(({ corps }) => { corps('other', 'b', 5000); }, { alliances: ['me-other'] })).toBe(0);
  });

  test('nothing on occupied land, on that of chieftains and on land nobody owns', () => {
    const game = land({ links: 'a-b b-x x-y y-z', factions: { me: 'a b', other: 'x', chief: 'y' }, chieftains: ['chief'], cultures: { b: FOREIGN, y: FOREIGN, z: FOREIGN }, wars: ['me-other'] });
    game.s.factions[0]!.taxLevel = 'extreme';
    game.s.occupier[B] = 2;
    game.s.stability[B] = 60;
    const none = { tax: 0, guard: 0, foreign: 0, assimilation: 0, boon: 0, debt: 0 };
    expect([1, 3, 4].map((province) => change(game, province))).toEqual([none, none, none]);
    expect(after(game).state.stability).toEqual([95, 60, 100, 100, 100]);
  });

  test('a bankrupt country loses 15 points everywhere but on land it does not hold', () => {
    const game = land({ links: 'a-b b-c b-x x-y', factions: { me: 'a b c', other: 'x y' }, wars: ['me-other'], money: { me: -1_000_000 } });
    game.s.occupier[2] = 2;
    Object.assign(game.s.factions[0]!, { debt: 4, isSinking: true });
    expect(change(game).debt).toBe(0);
    game.s.factions[0]!.debt = 6;
    expect([change(game).debt, change(game, 2).debt, change(game, 3).debt]).toEqual([-15, 0, 0]);
    // Once it owes less than before, its people wait and see.
    game.s.factions[0]!.isSinking = false;
    expect(change(game).debt).toBe(0);
    game.s.factions[0]!.isSinking = true;
    // An army it cannot pay, away from the land that is looked at.
    game.corps('me', 'c', 100_000);
    // Medium taxes give 2 of them back.
    expect(after(game).state.stability).toEqual([87, 87, 100, 100, 100]);
    expect(forecast(game.w, game.s, B)).toEqual({ riot: 4, secession: 8 });
    expect(turnsUntil(game, (_, events) => events.some((event) => event.type === 'riot' && event.province === B))).toBe(4);
  });

  test('a new owner starts at 100; land that was only occupied keeps what it had', () => {
    const { s } = land();
    s.stability[B] = 30;
    changeHands(s, B, { occupier: 2 });
    changeHands(s, B, { occupier: 0 });
    expect(s.stability[B]).toBe(30);
    changeHands(s, B, { owner: 2 });
    expect(s.stability[B]).toBe(100);
  });

  test('a campaign without cultures has no foreigners and no numbers that are none', () => {
    const game = land();
    game.s.cultures = game.s.cultures.map(() => ({}));
    for (const faction of game.s.factions) faction.culture = '';
    expect(game.w.rules.stability.foreignShare(game.s, B)).toBe(0);
    expect(change(game)).toEqual({ tax: 2, guard: 0, foreign: 0, assimilation: 0, boon: 0, debt: 0 });
  });
});

describe('a riot', () => {
  const rioting = (stability: number) => {
    const game = land();
    game.s.stability[B] = stability;
    const corps = game.corps('me', 'b', 500, { full: 1000, lost: 500 });
    return { ...game, one: corps };
  };

  test('stops taxes and recruiting at 50, not above', () => {
    const asked = (stability: number) => {
      const { w, s, one } = rioting(stability);
      const { tax, buildings } = w.rules.economy.provinceIncome(w, s, B);
      return [w.rules.stability.isRioting(w, s, B), tax + buildings, raiseProblem(w, s, 0, B, 'infantry', 100), reinforceProblem(w, s, one, 'infantry', 100)];
    };
    expect(asked(50)).toEqual([true, 0, 'rioting', 'rioting']);
    expect(asked(50.01)).toEqual([false, 100, null, null]);
  });

  test('does not keep the wounded from coming back', () => {
    const { w, s, one } = rioting(20);
    expect(w.rules.recruit.recovery(w, s, one)).toBeGreaterThan(0);
  });

  test('is told when it begins and when it is over', () => {
    const game = rioting(51);
    game.s.factions[0]!.taxLevel = 'high';
    expect(after(game).events).toContainEqual({ type: 'riot', province: B });
    game.s.factions[0]!.taxLevel = 'low';
    game.s.stability[B] = 48;
    expect(after(game).events).toContainEqual({ type: 'calmed', province: B });
  });
});

describe('the warning', () => {
  test('names all provinces of the player at once, every turn from 5 turns before', () => {
    const game = testGame({ links: 'a-b b-c c-d d-x', factions: { me: 'a b c d', other: 'x' } });
    game.s.factions[0]!.taxLevel = 'high';
    game.s.factions[1]!.taxLevel = 'high';
    // After this turn b and c have 5 turns left, d has 6, and x is not ours. The capital "a" riots like others.
    game.s.stability = [100, 62, 61, 64, 55];
    const warnings = (state: GameState) => runTurn(game.w, state).events.filter(({ type }) => type === 'unrest');
    expect(warnings(game.s)).toEqual([{ type: 'unrest', provinces: [1, 2], to: 'riot' }]);
    expect(warnings(after(game).state)).toEqual([{ type: 'unrest', provinces: [1, 2, 3], to: 'riot' }]);
    game.s.stability = [10, 12, 100, 100, 100];
    expect(warnings(game.s)).toEqual([{ type: 'unrest', provinces: [1], to: 'secession' }]);
  });
});

test('how many provinces a level of taxes would make restless', () => {
  const game = testGame({ links: 'a-b b-c c-x', factions: { me: 'a b c', other: 'x' } });
  game.corps('me', 'b', 1000);
  const losing = () => (['normal', 'high', 'extreme'] as const).map((level) => losingStability(game.w, game.s, 0, level));
  expect(losing()).toEqual([0, 2, 3]);
  expect(game.s.factions[0]!.taxLevel).toBe('normal');
  game.s.occupier[2] = 2;
  expect(losing()).toEqual([0, 1, 2]);
});

test('men who take up arms: 15% of the people, 500 at least, never more than live there', () => {
  const { w, s } = land({ people: { a: 10_000, b: 2_000, x: 300 } });
  expect([0, 1, 2].map((province) => w.rules.stability.rebels(w, s, province))).toEqual([1500, 500, 300]);
});

describe('land that changes its owner by war', () => {
  /** "b" and "c" of the other country lie next to the player; "x" is its capital. */
  const front = (setup: Partial<Setup> = {}) => testGame({ links: 'a-b a-c b-x c-x x-y', factions: { me: 'a', other: 'x b c y' }, wars: ['me-other'], ...setup });
  const take = ({ w, s, p }: TestGame, id: string) => {
    signPeace(w, s, s.wars[0]!, 0, { provinces: [p(id)], men: 0, money: 0 });
    return s.stability[p(id)];
  };
  /** One turn, in the same game. */
  const play = (game: TestGame) => {
    const { state, events } = runTurn(game.w, game.s);
    game.s = state;
    return events;
  };

  test('without any fight there it begins at 80', () => expect(take(front(), 'b')).toBe(80));

  test('with a fight there at 65, and where it was stormed at 50, which is a riot', () => {
    const [fought, stormed] = [front(), front()];
    scar(fought.s, fought.p('b'), SCAR.fought);
    scar(stormed.s, stormed.p('b'), SCAR.stormed);
    // What is worse stays.
    scar(stormed.s, stormed.p('b'), SCAR.fought);
    expect([take(fought, 'b'), take(stormed, 'b')]).toEqual([65, 50]);
    expect(stormed.w.rules.stability.isRioting(stormed.w, stormed.s, stormed.p('b'))).toBe(true);
  });

  test('a peace with terms goes by the same, in both directions', () => {
    const { w, s, p } = testGame({ links: 'a-b a-c b-x c-x x-y', factions: { me: 'a c', other: 'x b y' }, wars: ['me-other'] });
    [s.occupier[p('b')], s.occupier[p('c')]] = [1, 2];
    scar(s, p('b'), SCAR.stormed);
    scar(s, p('c'), SCAR.fought);
    signTerms(w, s, 0, 1, { take: [p('b')], give: [p('c')], money: 0 });
    expect([s.owner[p('b')], s.stability[p('b')], s.owner[p('c')], s.stability[p('c')]]).toEqual([1, 50, 2, 65]);
  });

  test('a clash leaves a trace', () => {
    const game = front();
    game.corps('other', 'b', 3000);
    game.corps('me', 'b', 3000);
    expect(play(game).some((event) => event.type === 'clash')).toBe(true);
    expect(take(game, 'b')).toBe(65);
  });

  test('so does shelling, and storming it afterwards counts more', () => {
    const game = front({ buildings: { b: ['city', 'wall'] } });
    game.corps('me', 'a', 5000, { engines: 5, order: { type: 'bombard', to: game.p('b') } });
    expect(play(game).some((event) => event.type === 'bombarded')).toBe(true);
    expect(stabilityWhenTaken(game.w, game.s, game.p('b'))).toBe(65);
    // It was made for the game before that turn.
    game.s.corps.push({ ...game.corps('me', 'a', 90_000, { order: { type: 'attack', to: game.p('b') } }), id: 99, number: 9 });
    expect(play(game).some((event) => event.type === 'occupied')).toBe(true);
    expect([game.s.stability[game.p('b')], take(game, 'b')]).toEqual([100, 50]);
  });

  test('an assault that fails is a fight', () => {
    const game = front({ buildings: { b: ['city', 'wall', 'moat'] } });
    game.corps('other', 'b', 30_000);
    game.corps('me', 'a', 1000, { order: { type: 'attack', to: game.p('b') } });
    expect(play(game)).toContainEqual(expect.objectContaining({ type: 'assault', won: false }));
    expect(take(game, 'b')).toBe(65);
  });

  test('a vote is free of it, and so is land nobody owned', () => {
    const game = front({ wars: [] });
    scar(game.s, game.p('b'), SCAR.stormed);
    joinProvinces(game.w, game.s, 0, 1, [game.p('b')]);
    expect([game.s.stability[game.p('b')], game.s.scars[game.p('b')]]).toEqual([100, SCAR.none]);
    const free = testGame({ links: 'a-b', factions: { me: 'a' } });
    free.corps('me', 'a', 90_000, { order: { type: 'attack', to: free.p('b') } });
    expect(play(free).some((event) => event.type === 'captured')).toBe(true);
    expect([free.s.owner[free.p('b')], free.s.stability[free.p('b')]]).toEqual([1, 100]);
  });

  test('the whole country that is annexed after a vote is free of it', () => {
    const game = front({ wars: [] });
    for (const id of ['b', 'c', 'x', 'y']) scar(game.s, game.p(id), SCAR.fought);
    joinProvinces(game.w, game.s, 0, 1, ['b', 'c', 'x', 'y'].map(game.p));
    expect(game.s.stability).toEqual([100, 100, 100, 100, 100]);
  });

  test('a province that breaks away begins anew', () => {
    const game = front({ cultures: { b: FOREIGN } });
    game.s.stability[game.p('b')] = 1;
    scar(game.s, game.p('b'), SCAR.stormed);
    expect(play(game).some((event) => event.type === 'seceded')).toBe(true);
    expect([game.s.stability[game.p('b')], game.s.scars[game.p('b')]]).toEqual([100, SCAR.none]);
  });

  test('the seat of a chieftain is stormed, its other land only follows', () => {
    const game = testGame({ links: 'a-seat seat-far', factions: { me: 'a', chief: 'seat far' }, chieftains: ['chief'], wars: ['me-chief'] });
    game.corps('me', 'a', 90_000, { order: { type: 'attack', to: game.p('seat') } });
    expect(play(game).some((event) => event.type === 'chieftainJoined')).toBe(true);
    // The riot has had one turn of medium taxes already.
    const { tax } = game.w.rules.stability.change(game.w, game.s, game.p('far'));
    expect([game.p('seat'), game.p('far')].map((province) => (game.s.stability[province] ?? 0) - game.w.rules.stability.change(game.w, game.s, province).guard - tax)).toEqual([50, 80]);
  });

  test('own land that is won back keeps its mood', () => {
    const game = front();
    const { s, p } = game;
    Object.assign(s, { occupier: s.occupier.map((holder, i) => (i === p('a') ? 2 : holder)) });
    s.stability[p('a')] = 72;
    changeHands(s, p('a'), { occupier: 0 });
    expect(s.stability[p('a')]).toBe(72);
  });

  test('once its owner has peace with everybody, all is forgotten', () => {
    const game = front({ links: 'a-b a-c b-x c-x x-y y-z', factions: { me: 'a', other: 'x b c y', third: 'z' }, wars: ['me-other', 'other-third'] });
    scar(game.s, game.p('b'), SCAR.stormed);
    game.s.wars = game.s.wars.slice(1);
    healScars(game.s);
    // It still fights somebody else.
    expect(game.s.scars[game.p('b')]).toBe(SCAR.stormed);
    game.s.wars = [];
    play(game);
    expect(game.s.scars.every((level) => level === SCAR.none)).toBe(true);
    game.s.wars = front().s.wars;
    expect(take(game, 'b')).toBe(80);
  });
});
