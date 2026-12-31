import { describe, expect, test } from 'vitest';
import { menOf, type Corps, type GameState, type TurnEvent } from '../../src/core/state.ts';
import { planOf } from '../../src/core/march.ts';
import { runTurn } from '../../src/core/turn.ts';
import { testGame, type TestGame } from '../helpers/world.ts';

const attack = (to: number) => ({ order: { type: 'attack', to } }) as const;
const move = (to: number) => ({ order: { type: 'move', to } }) as const;
const ofType = <T extends TurnEvent['type']>(events: TurnEvent[], type: T) => events.filter((e): e is Extract<TurnEvent, { type: T }> => e.type === type);
const find = (s: GameState, corps: Corps) => s.corps.find((c) => c.id === corps.id);
/** Rules without luck, so the outcome of a fight is known beforehand. */
const noLuck = (game: TestGame) => { game.w.bundle.balance.combat.luck = 0; return game; };

describe('sieges', () => {
  test('an assault that fails goes on until the province falls or the men are gone', () => {
    const game = testGame({ links: 'a-b', factions: { me: 'a', enemy: 'b' }, buildings: { b: ['wall'] }, wars: ['me-enemy'] });
    const { w, p, corps } = game;
    const mine = corps('me', 'a', 3000, attack(p('b')));
    corps('enemy', 'b', 6000);
    let { state, events } = runTurn(w, game.s);
    expect(ofType(events, 'assault')).toMatchObject([{ province: p('b'), attacker: 0, defender: 1, won: false }]);
    expect(find(state, mine)).toMatchObject({ engaged: true, at: p('a'), order: { type: 'attack', to: p('b') } });
    expect(state.wall[p('b')]).toBeLessThan(100);
    let turns = 1;
    while (find(state, mine)?.engaged && turns < 20) { ({ state, events } = runTurn(w, state)); turns++; }
    expect(turns).toBeLessThan(20);
    expect(state.occupier[p('b')] === 1 || !find(state, mine)).toBe(true);
  });

  test('a wall that is hit is not repaired in the same turn', () => {
    const { w, s, p, corps } = testGame({ links: 'a-b', factions: { me: 'a', enemy: 'b' }, buildings: { b: ['wall'] }, wars: ['me-enemy'] });
    corps('me', 'a', 1000, attack(p('b')));
    corps('enemy', 'b', 6000);
    expect(runTurn(w, s).state.wall[p('b')]).toBe(94);
  });
});

describe('taking land', () => {
  /** An attack on land without any defenders by corps of these sizes. */
  const attackBy = (...sizes: number[]) => {
    const game = noLuck(testGame({ links: 'a-b', factions: { me: 'a' } }));
    const { w, s, p, corps } = game;
    s.garrison[p('b')] = 0;
    const mine = sizes.map((men) => corps('me', 'a', men, attack(p('b'))));
    const { state, events } = runTurn(w, s);
    return { owner: state.owner[p('b')], corps: mine.map((one) => find(state, one)), cancelled: ofType(events, 'orderCancelled').length, assaults: ofType(events, 'assault').length, b: p('b'), a: p('a') };
  };

  test('takes more than 20 men', () => {
    const few = attackBy(20);
    expect(few).toMatchObject({ owner: 0, cancelled: 1, assaults: 0, corps: [{ at: few.a, order: null, engaged: false }] });
    const enough = attackBy(21);
    expect(enough).toMatchObject({ owner: 1, cancelled: 0, assaults: 1, corps: [{ at: enough.b }] });
  });

  test('a corps that is too small does not come along with a larger one', () => {
    const both = attackBy(20, 21);
    expect(both).toMatchObject({ owner: 1, cancelled: 1, corps: [{ at: both.a }, { at: both.b }] });
  });

  test('a corps worn down to 20 men gives up its attack', () => {
    const { w, s, p, corps } = noLuck(testGame({ links: 'a-b', factions: { me: 'a', enemy: 'b' }, wars: ['me-enemy'] }));
    const mine = corps('me', 'a', 20, { ...attack(p('b')), engaged: true, full: 900 });
    const { state, events } = runTurn(w, s);
    expect(find(state, mine)).toMatchObject({ at: p('a'), order: null, engaged: false });
    expect(ofType(events, 'assault')).toEqual([]);
  });

  test('a province attacked by too few men still pays and grows', () => {
    const peopleAfter = (men: number) => {
      const { w, s, p, corps } = testGame({ links: 'a-b', factions: { me: 'a', enemy: 'b' }, wars: ['me-enemy'] });
      if (men > 0) corps('me', 'a', men, attack(p('b')));
      return runTurn(w, s).state.people[p('b')];
    };
    expect(peopleAfter(20)).toBe(peopleAfter(0));
    expect(peopleAfter(21)).toBeLessThan(peopleAfter(0) ?? 0);
  });

  test('a lord\'s province is occupied, and freed when it is taken back', () => {
    const { w, s, p, corps } = noLuck(testGame({ links: 'a-b b-c', factions: { me: 'a', enemy: 'c b' }, wars: ['me-enemy'] }));
    const mine = corps('me', 'a', 5000, attack(p('b')));
    const first = runTurn(w, s);
    expect([first.state.owner[p('b')], first.state.occupier[p('b')]]).toEqual([2, 1]);
    expect(ofType(first.events, 'occupied')).toEqual([{ type: 'occupied', province: p('b'), by: 0, from: 1 }]);
    expect(find(first.state, mine)).toMatchObject({ at: p('b'), order: null, engaged: false, resting: false });

    const back = first.state;
    back.corps.push({ ...structuredClone(mine), id: 50, faction: 1, at: p('c'), units: [{ class: 'foot', lag: 0, men: 50_000 }], order: { type: 'attack', to: p('b') } });
    const second = runTurn(w, back);
    expect([second.state.owner[p('b')], second.state.occupier[p('b')]]).toEqual([2, 0]);
    expect(ofType(second.events, 'liberated')).toEqual([{ type: 'liberated', province: p('b'), owner: 1, by: 1 }]);
  });

  test('what a helper takes and kills belongs to the helper', () => {
    const { w, s, p, corps } = noLuck(testGame({ links: 'a-b f-b', factions: { me: 'a', ally: 'f', enemy: 'b' }, wars: ['me-enemy'], alliances: ['me-ally'], helpers: ['me-enemy:ally'] }));
    const friend = corps('ally', 'f', 9000, attack(p('b')));
    corps('enemy', 'b', 1000);
    const { state } = runTurn(w, s);
    expect(state.occupier[p('b')]).toBe(2);
    expect(find(state, friend)?.at).toBe(p('b'));
    const stake = state.wars[0]!.stakes[1];
    expect(stake.killed).toBeGreaterThan(0);
    expect(stake.killedBy).toEqual({ 1: stake.killed });
    expect(state.wars[0]!.helpers[0][0]!.lost).toBeGreaterThan(0);
  });

  test('unowned land changes owner at once', () => {
    const { w, s, p, corps } = noLuck(testGame({ links: 'a-b', factions: { me: 'a' } }));
    corps('me', 'a', 3000, attack(p('b')));
    const { state, events } = runTurn(w, s);
    expect([state.owner[p('b')], state.occupier[p('b')], state.garrison[p('b')]]).toEqual([1, 0, 0]);
    expect(ofType(events, 'captured')).toEqual([{ type: 'captured', province: p('b'), by: 0, from: null }]);
  });

  test('a garrison that holds out is weaker until a turn without an attack', () => {
    const { w, s, p, corps } = noLuck(testGame({ links: 'a-b c', factions: { me: 'a', other: 'c' } }));
    const mine = corps('me', 'a', 500, attack(p('b')));
    const first = runTurn(w, s).state;
    expect(first.garrison[p('b')]).toBeLessThan(600);
    expect(first.garrison[p('b')]).toBeGreaterThan(0);
    expect(find(first, mine)).toBeDefined();
    find(first, mine)!.engaged = false;
    find(first, mine)!.order = null;
    expect(runTurn(w, first).state.garrison[p('b')]).toBe(600);
  });
});

describe('chieftains', () => {
  const setup = () => noLuck(testGame({ links: 'a-seat seat-x x-y a-x', factions: { me: 'a', chief: 'seat x y' }, chieftains: ['chief'], wars: ['me-chief'] }));

  test('taking the seat brings all land and the remaining men', () => {
    const { w, s, p, f, corps } = setup();
    corps('me', 'a', 9000, attack(p('seat')));
    const garrison = corps('chief', 'seat', 1500, { order: { type: 'defend' } });
    const { state, events } = runTurn(w, s);
    expect(['seat', 'x', 'y'].map((id) => state.owner[p(id)])).toEqual([1, 1, 1]);
    expect(state.occupier.every((o) => o === 0)).toBe(true);
    expect(find(state, garrison)).toMatchObject({ faction: 0, number: 2, at: p('seat'), order: null });
    expect(menOf(find(state, garrison)!)).toBe(750);
    expect(state.factions[f('chief')]?.alive).toBe(false);
    expect(state.wars).toEqual([]);
    expect(ofType(events, 'chieftainJoined')).toEqual([{ type: 'chieftainJoined', faction: 1, by: 0, provinces: ['seat', 'x', 'y'].map(p), men: 750 }]);
  });

  test('fewer than 300 remaining men join the corps that attacked', () => {
    const { w, s, p, corps } = setup();
    const mine = corps('me', 'a', 9000, attack(p('seat')));
    corps('chief', 'seat', 500);
    const { state, events } = runTurn(w, s);
    expect(state.corps.map((c) => c.id)).toEqual([mine.id]);
    const [assault] = ofType(events, 'assault');
    expect(menOf(state.corps[0]!)).toBe(9000 - assault!.attackersLost + 250);
  });

  test('another province of a chieftain simply changes owner', () => {
    const { w, s, p, f, corps } = setup();
    corps('me', 'a', 9000, attack(p('x')));
    const { state } = runTurn(w, s);
    expect([state.owner[p('x')], state.occupier[p('x')], state.owner[p('y')]]).toEqual([1, 0, 2]);
    expect(state.factions[f('chief')]?.alive).toBe(true);
  });
});

describe('men lost in a war', () => {
  test('an assault counts the corps, not the militia', () => {
    const { w, s, p, corps } = noLuck(testGame({ links: 'a-b b-c', factions: { me: 'a', enemy: 'c b' }, wars: ['me-enemy'] }));
    corps('me', 'a', 9000, attack(p('b')));
    corps('enemy', 'b', 2000);
    const { state, events } = runTurn(w, s);
    const [assault] = ofType(events, 'assault');
    expect(assault).toMatchObject({ won: true, defendersLost: 1000 });
    expect(state.wars[0]?.stakes.map((stake) => stake.killed)).toEqual([assault!.attackersLost, 1000]);
  });

  test('a province without corps costs the owner no men', () => {
    const { w, s, p, corps } = noLuck(testGame({ links: 'a-b b-c', factions: { me: 'a', enemy: 'c b' }, wars: ['me-enemy'] }));
    corps('me', 'a', 9000, attack(p('b')));
    expect(runTurn(w, s).state.wars[0]?.stakes[1].killed).toBe(0);
  });

  test('a corps that cannot get away is lost entirely', () => {
    const { w, s, p, corps } = noLuck(testGame({ links: 'a-b', factions: { me: 'a', enemy: 'b' }, wars: ['me-enemy'] }));
    corps('me', 'a', 9000, attack(p('b')));
    const enemy = corps('enemy', 'b', 2000);
    const { state, events } = runTurn(w, s);
    expect(state.wars[0]?.stakes[1].killed).toBe(2000);
    expect(ofType(events, 'destroyed')).toEqual([{ type: 'destroyed', corps: enemy.id, faction: 1, province: p('b') }]);
  });

  test('a clash on the road counts too', () => {
    const { w, s, p, corps } = noLuck(testGame({ links: 'a-b b-c c-d', factions: { me: 'a', enemy: 'd b c' }, wars: ['me-enemy'] }));
    const mine = corps('me', 'a', 9000, attack(p('c')));
    const enemy = corps('enemy', 'b', 1000);
    const { state, events } = runTurn(w, s);
    const [clash] = ofType(events, 'clash');
    expect(clash).toMatchObject({ province: p('b'), winner: 0, loser: 1, loserLost: 600 });
    expect(state.wars[0]?.stakes.map((stake) => stake.killed)).toEqual([clash!.winnerLost, 600]);
    expect(find(state, mine)).toMatchObject({ at: p('b'), resting: true, order: { type: 'attack', to: p('c') } });
    // Beaten corps fall back, but not onto the road of the winner when there is another way.
    expect(find(state, enemy)).toMatchObject({ at: p('c'), order: null });
  });
});

describe('marching', () => {
  test('after a clash a corps rests one turn, then goes on by itself', () => {
    const { w, s, p, corps } = noLuck(testGame({ links: 'a-b b-c c-d', factions: { me: 'a', enemy: 'd b c' }, wars: ['me-enemy'] }));
    const mine = corps('me', 'a', 9000, { ...attack(p('d')) });
    corps('enemy', 'b', 700);
    const first = runTurn(w, s).state;
    expect(find(first, mine)).toMatchObject({ at: p('b'), resting: true });
    const second = runTurn(w, first).state;
    expect(find(second, mine)).toMatchObject({ at: p('b'), resting: false });
    expect(find(runTurn(w, second).state, mine)?.at).toBe(p('c'));
  });

  test('a few men block the road like any other corps', () => {
    const { w, s, p, corps } = noLuck(testGame({ links: 'a-b b-c c-d', factions: { me: 'a', enemy: 'd b c' }, wars: ['me-enemy'] }));
    const mine = corps('me', 'a', 9000, { class: 'horse', ...attack(p('d')) });
    corps('enemy', 'b', 1);
    expect(planOf(w, s, mine)?.turns).toBe(3);
    const { state, events } = runTurn(w, s);
    expect(find(state, mine)).toMatchObject({ at: p('b'), resting: true });
    expect(ofType(events, 'clash')).toHaveLength(1);
  });

  describe('a corps breaks up', () => {
    /** What is left of a corps of the player after it was driven out of b and fell back to a. */
    const beaten = (men: number, more: Partial<Corps> = {}) => {
      const game = noLuck(testGame({ links: 'a-b b-c', factions: { me: 'a b', enemy: 'c' }, wars: ['me-enemy'] }));
      const mine = game.corps('me', 'b', men, more);
      game.corps('enemy', 'c', 30_000, attack(game.p('b')));
      const { state, events } = runTurn(game.w, game.s);
      return { left: find(state, mine), home: game.p('a'), destroyed: ofType(events, 'destroyed').length };
    };

    test('with fewer than 20 men after a fight', () => {
      const small = beaten(100);
      expect(small.left?.at).toBe(small.home);
      expect(menOf(small.left!)).toBeLessThan(100);
      expect(beaten(19)).toMatchObject({ left: undefined, destroyed: 1 });
    });

    test('but not when it guards engines', () => {
      expect(beaten(19, { engines: 2 }).left).toMatchObject({ engines: 2 });
    });
  });

  test('a beaten intruder goes back where it came from and forgets its order', () => {
    const { w, s, p, corps } = noLuck(testGame({ links: 'a-b b-c', factions: { me: 'a', enemy: 'c b' }, buildings: { b: ['wall'] }, wars: ['me-enemy'] }));
    const mine = corps('me', 'a', 2000, attack(p('c')));
    corps('enemy', 'b', 3000);
    const { state } = runTurn(w, s);
    expect(find(state, mine)).toMatchObject({ at: p('a'), order: null, engaged: false });
    expect(menOf(find(state, mine)!)).toBeLessThanOrEqual(800 + 240);
  });

  test('cavalry moves two provinces, infantry one; the order ends on arrival', () => {
    const { w, s, p, corps } = testGame({ links: 'a-b b-c', factions: { me: 'a b c' } });
    const [horse, foot] = [corps('me', 'a', 1000, { class: 'horse', ...move(p('c')) }), corps('me', 'a', 1000, move(p('c')))];
    const { state, events } = runTurn(w, s);
    expect(find(state, horse)).toMatchObject({ at: p('c'), order: null });
    expect(find(state, foot)).toMatchObject({ at: p('b'), order: { type: 'move', to: p('c') } });
    expect(ofType(events, 'marched')).toContainEqual({ type: 'marched', corps: horse.id, faction: 0, from: p('a'), to: p('c') });
  });

  test('an order that no longer makes sense is cancelled', () => {
    const { w, s, p, corps } = testGame({ links: 'a-b b-c', factions: { me: 'a', lord: 'b' } });
    const mine = corps('me', 'a', 1000, { ...attack(p('b')), engaged: true });
    const lost = corps('me', 'a', 1000, attack(p('c')));
    const { state, events } = runTurn(w, s);
    expect(find(state, mine)).toMatchObject({ order: null, engaged: false, at: p('a') });
    expect(ofType(events, 'orderCancelled').map((e) => e.corps)).toEqual([mine.id, lost.id]);
  });

  test('two enemies meeting on the land of a third fight without its walls', () => {
    const { w, s, p, corps } = noLuck(testGame({ links: 'a-b b-c', factions: { me: 'a', enemy: 'c', other: 'b' }, buildings: { b: ['wall'] }, wars: ['me-enemy'] }));
    corps('me', 'b', 2000);
    corps('enemy', 'b', 1000);
    const { events } = runTurn(w, s);
    expect(ofType(events, 'clash')).toMatchObject([{ province: p('b'), winner: 0, loser: 1 }]);
  });
});

test('two sides attacking the same province: only the stronger one fights, in any order of the list', () => {
  const play = (reverse: boolean) => {
    const { w, s, p, corps } = testGame({ links: 'a-t b-t', factions: { me: 'a', rival: 'b', enemy: 't' }, wars: ['me-enemy', 'rival-enemy'] });
    corps('me', 'a', 4000, attack(p('t')));
    corps('rival', 'b', 6000, attack(p('t')));
    corps('enemy', 't', 500);
    if (reverse) s.corps.reverse();
    return runTurn(w, s);
  };
  const { state, events } = play(false);
  expect(state.occupier[2 - 1]).toBe(2);
  expect(ofType(events, 'assault')).toHaveLength(1);
  expect(state.corps.find((c) => c.faction === 0)).toMatchObject({ at: 0, engaged: false });
  expect(menOf(state.corps.find((c) => c.faction === 0)!)).toBeGreaterThanOrEqual(4000);
  expect(play(true)).toEqual({ state, events });
});

test('equally strong rivals: the outcome still does not depend on the list', () => {
  const play = (reverse: boolean) => {
    const { w, s, p, corps } = testGame({ links: 'a-t b-t', factions: { me: 'a', rival: 'b', other: '' } });
    corps('me', 'a', 4000, attack(p('t')));
    corps('rival', 'b', 4000, attack(p('t')));
    if (reverse) s.corps.reverse();
    return runTurn(w, s);
  };
  expect(play(true)).toEqual(play(false));
  expect(ofType(play(false).events, 'captured')).toHaveLength(1);
});

describe('between battles', () => {
  test('merging takes the turn and adds up the men', () => {
    const { w, s, corps } = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' } });
    const target = corps('me', 'a', 1000);
    const small = corps('me', 'a', 500, { class: 'horse' });
    small.order = { type: 'merge', into: target.id };
    const { state, events } = runTurn(w, s);
    expect(state.corps.map((c) => c.id)).toEqual([target.id]);
    expect(state.corps[0]?.units).toEqual([{ class: 'foot', lag: 0, men: 1000 }, { class: 'horse', lag: 0, men: 500 }]);
    expect(ofType(events, 'merged')).toEqual([{ type: 'merged', corps: small.id, into: target.id, faction: 0, province: 0 }]);
  });

  test('a merge is off when the partner has gone', () => {
    const { w, s, p, corps } = testGame({ links: 'a-b', factions: { me: 'a b' } });
    const mover = corps('me', 'a', 1000, move(p('b')));
    const waiting = corps('me', 'a', 500, { order: { type: 'merge', into: mover.id } });
    const { state } = runTurn(w, s);
    expect(state.corps).toHaveLength(2);
    expect(find(state, waiting)?.order).toBeNull();
  });

  test('men are lost to hunger, down to the last one', () => {
    const { w, s, p, corps } = testGame({ links: 'a-b b-c c-d', factions: { me: 'a', enemy: 'd b c' }, wars: ['me-enemy'] });
    const [strong, weak, last] = [corps('me', 'c', 1000), corps('me', 'c', 5), corps('me', 'c', 1)];
    const { state, events } = runTurn(w, s);
    expect(menOf(find(state, strong)!)).toBe(960);
    expect(find(state, strong)?.cutOffTurns).toBe(1);
    expect(menOf(find(state, weak)!)).toBe(4);
    expect(find(state, last)).toBeUndefined();
    expect(ofType(events, 'attrition')[0]).toMatchObject({ corps: strong.id, province: p('c'), lost: 40, cutOff: true, surrounded: false });
    expect(ofType(events, 'destroyed').map((e) => e.corps)).toEqual([last.id]);
  });

  test('a small corps stays as long as it loses nobody', () => {
    const game = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' } });
    game.corps('me', 'a', 1);
    let { s } = game;
    for (let i = 0; i < 5; i++) s = runTurn(game.w, s).state;
    expect(s.corps.map(menOf)).toEqual([1]);
  });

  test('the computer repairs its walls, the player only where it asked to', () => {
    const { w, s, p } = testGame({ links: 'a-b b-c', factions: { me: 'a b', other: 'c' }, buildings: { a: ['wall'], b: ['wall'], c: ['wall'] } });
    s.wall = [50, 80, 90];
    s.repairing[p('b')] = true;
    const { state, events } = runTurn(w, s);
    expect(state.wall).toEqual([50, 100, 100]);
    expect(state.repairing[p('b')]).toBe(false);
    expect(ofType(events, 'wallRepaired').map((e) => e.province)).toEqual([p('b'), p('c')]);
  });
});

test('a turn is repeatable and leaves its input alone', () => {
  const { w, s, p, corps } = testGame({ links: 'a-b b-c c-d a-w', factions: { me: 'a', enemy: 'd b c' }, buildings: { b: ['wall'] }, wars: ['me-enemy'] });
  corps('me', 'a', 5000, attack(p('b')));
  corps('me', 'a', 2000, attack(p('w')));
  corps('enemy', 'b', 3000);
  const before = structuredClone(s);
  const [one, two] = [runTurn(w, s), runTurn(w, s)];
  expect(one).toEqual(two);
  expect(s).toEqual(before);
  expect(one.state.turn).toBe(2);
});

describe('the end of a game', () => {
  test('won when no lord is left besides the player; chieftains and wild land do not matter', () => {
    const { w, s } = testGame({ links: 'a-b b-c c-w', factions: { me: 'a b', chief: 'c' }, chieftains: ['chief'] });
    const { state, events } = runTurn(w, s);
    expect(state.outcome).toBe('won');
    expect(ofType(events, 'gameOver')).toEqual([{ type: 'gameOver', outcome: 'won' }]);
    expect(runTurn(w, state)).toEqual({ state, events: [] });
  });

  test('lost when the player owns nothing; a faction without land is gone', () => {
    const { w, s, corps } = testGame({ links: 'a-b', factions: { me: '', x: 'a', y: 'b', z: '' } });
    corps('z', 'a', 1000);
    const { state, events } = runTurn(w, s);
    expect(state.outcome).toBe('lost');
    expect(ofType(events, 'eliminated').map((e) => e.faction)).toEqual([0, 3]);
    expect(state.corps).toEqual([]);
  });
});

describe('two corps attacking each other', () => {
  const duel = (seed: number, enemyMen = 8000) => {
    const { w, s, p, corps } = testGame({ links: 'a-b a-a2 b-b2', factions: { me: 'a a2', enemy: 'b b2' }, wars: ['me-enemy'] });
    s.random = seed * 7919;
    // Cavalry attacks better than it defends, so most of these fights have a winner.
    corps('me', 'a', 8000, { ...attack(p('b')), class: 'horse' });
    corps('enemy', 'b', enemyMen, { ...attack(p('a')), class: 'horse' });
    return { p, ...runTurn(w, s) };
  };

  test('have the same chance, whatever the number of their provinces', () => {
    const wins = { lower: 0, higher: 0 };
    for (let seed = 0; seed < 300; seed++) {
      const { state, p } = duel(seed);
      if (state.occupier[p('b')]) wins.lower++;
      if (state.occupier[p('a')]) wins.higher++;
      expect(Boolean(state.occupier[p('a')]) && Boolean(state.occupier[p('b')])).toBe(false);
    }
    expect(wins.lower + wins.higher).toBeGreaterThan(100);
    expect(wins.lower / (wins.lower + wins.higher)).toBeGreaterThan(0.4);
    expect(wins.lower / (wins.lower + wins.higher)).toBeLessThan(0.6);
  });

  test('the one that is driven out is told that its attack is off', () => {
    const { events, state, p } = duel(1, 2000);
    expect(state.occupier[p('b')]).toBe(1);
    expect(ofType(events, 'assault')).toHaveLength(1);
    expect(ofType(events, 'orderCancelled')).toEqual([{ type: 'orderCancelled', corps: 2, faction: 1, province: p('a') }]);
    expect(state.corps.find((c) => c.id === 2)).toMatchObject({ order: null, engaged: false, at: p('b2') });
  });
});

describe('who still has to be beaten', () => {
  const left = (more: Partial<Parameters<typeof testGame>[0]>) => {
    const { w, s } = testGame({ links: 'a-b b-c', factions: { me: 'a', other: 'b', third: 'c' }, ...more });
    return runTurn(w, s).state.outcome;
  };
  test('a vassal of the player is not won yet', () => {
    expect(left({ factions: { me: 'a', other: 'b c' }, vassals: ['me-other'] })).toBeNull();
    expect(left({ vassals: ['me-other'], alliances: ['me-third'] })).toBeNull();
  });
  test('an ally that is left is not a victory', () => {
    expect(left({ alliances: ['me-other', 'me-third'] })).toBeNull();
    expect(left({ vassals: ['other-third'], alliances: ['me-other'] })).toBeNull();
    expect(left({ factions: { me: 'a b c', other: '' }, alliances: ['me-other'] })).toBe('won');
  });
});
