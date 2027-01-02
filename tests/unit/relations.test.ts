import { describe, expect, test } from 'vitest';
import { applyCommand, type Command } from '../../src/core/commands.ts';
import { allied, truceBetween, warBetween } from '../../src/core/diplomacy.ts';
import { declareWar, eliminate, signPeace } from '../../src/core/peace.ts';
import { changeOpinion, isFriend, isHated, opinionOf } from '../../src/core/relations.ts';
import { endingWith } from '../../src/core/renewal.ts';
import { startGame } from '../../src/core/setup.ts';
import type { GameState, TurnEvent } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { realWorlds, SU_CHEP } from '../helpers/realWorld.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

/** me borders near and foe; far borders nobody but foe. */
const board = (more: Partial<Setup> = {}) => testGame({ links: 'me-near me-foe foe-far', factions: { me: 'me', near: 'near', foe: 'foe', far: 'far' }, ...more });
const [ME, NEAR, FOE, FAR] = [0, 1, 2, 3];
const set = (game: TestGame, a: number, b: number, value: number) => changeOpinion(game.w, game.s, a, b, value - opinionOf(game.w, game.s, a, b));
const opinion = (game: TestGame, a: number, b: number, s = game.s) => opinionOf(game.w, s, a, b);
const send = (game: TestGame, command: Command) => applyCommand(game.w, game.s, command);
const after = (game: TestGame, turns: number, s = game.s): { s: GameState; events: TurnEvent[] } => {
  const events: TurnEvent[] = [];
  let now = s;
  for (let i = 0; i < turns; i++) { const result = runTurn(game.w, now); now = result.state; events.push(...result.events); }
  return { s: now, events };
};

describe('friendliness', () => {
  test('one number for both sides, 10 at first, never beyond 100', () => {
    const game = board();
    expect(opinion(game, ME, NEAR)).toBe(10);
    changeOpinion(game.w, game.s, NEAR, ME, 15);
    expect([opinion(game, ME, NEAR), opinion(game, NEAR, ME), opinion(game, ME, FOE)]).toEqual([25, 25, 10]);
    changeOpinion(game.w, game.s, ME, NEAR, 500);
    expect(opinion(game, ME, NEAR)).toBe(100);
    changeOpinion(game.w, game.s, ME, NEAR, -500);
    expect(opinion(game, ME, NEAR)).toBe(-100);
  });

  test('friends from 30, hatred from -60 down or during a war', () => {
    const game = board();
    const at = (value: number) => { set(game, ME, NEAR, value); return [isFriend(game.w, game.s, ME, NEAR), isHated(game.w, game.s, ME, NEAR)]; };
    expect([29, 30, -59, -60].map(at)).toEqual([[false, false], [true, false], [false, false], [false, true]]);
    set(game, ME, FOE, 50);
    declareWar(game.w, game.s, ME, FOE);
    expect(isHated(game.w, game.s, ME, FOE)).toBe(true);
    expect(isFriend(game.w, game.s, ME, FOE)).toBe(false);
  });

  test('drifts back to 10 by one point every 5 turns', () => {
    const game = board();
    set(game, ME, NEAR, 12);
    set(game, ME, FOE, 8);
    expect([5, 10, 30].map((turns) => { const { s } = after(game, turns); return [opinion(game, ME, NEAR, s), opinion(game, ME, FOE, s)]; })).toEqual([[11, 9], [10, 10], [10, 10]]);
  });
});

describe('actions of a country', () => {
  test('improving gives 2 a turn for 30 turns, provoking takes 5', () => {
    const game = board();
    game.s = send(game, { type: 'effort', on: NEAR, kind: 'improve' }).state;
    game.s = send(game, { type: 'effort', on: FOE, kind: 'provoke' }).state;
    const one = after(game, 1).s;
    expect([opinion(game, ME, NEAR, one), opinion(game, ME, FOE, one)]).toEqual([12, 5]);
    const { s, events } = after(game, 30);
    expect([opinion(game, ME, NEAR, s), opinion(game, ME, FOE, s)]).toEqual([70, -100]);
    expect(s.efforts).toEqual([]);
    expect(events.filter((e) => e.type === 'effortEnded')).toEqual([{ type: 'effortEnded', by: ME, on: NEAR, kind: 'improve' }, { type: 'effortEnded', by: ME, on: FOE, kind: 'provoke' }]);
    expect(opinion(game, ME, NEAR, after(game, 1, s).s)).toBeLessThanOrEqual(70);
  });

  test('both sides improving adds up', () => {
    const game = board();
    game.s.efforts = [{ from: ME, to: NEAR, kind: 'improve', until: 31 }, { from: NEAR, to: ME, kind: 'improve', until: 31 }];
    expect(opinion(game, ME, NEAR, after(game, 5).s)).toBe(30);
  });

  test('at most two at once, one per country; stopping keeps the points', () => {
    const game = board();
    const act = (on: number, kind: 'improve' | 'provoke' = 'improve') => send(game, { type: 'effort', on, kind });
    game.s = act(NEAR).state;
    expect([act(NEAR, 'provoke').problem, act(ME).problem, act(42).problem]).toEqual(['alreadyActing', 'badTarget', 'badTarget']);
    game.s = act(FOE).state;
    expect(act(FAR).problem).toBe('maxEfforts');
    game.s = after(game, 4).s;
    game.s = send(game, { type: 'stopEffort', on: NEAR }).state;
    expect(game.s.efforts.map(({ to }) => to)).toEqual([FOE]);
    expect(opinion(game, ME, NEAR)).toBe(18);
    expect(send(game, { type: 'stopEffort', on: NEAR }).problem).toBe('notActing');
    expect(act(FAR).problem).toBeNull();
  });

  test('no improving with an enemy, no provoking of an ally; a war ends the improving', () => {
    const game = board({ wars: ['me-foe'], alliances: ['me-near'] });
    expect(send(game, { type: 'effort', on: FOE, kind: 'improve' }).problem).toBe('atWar');
    expect(send(game, { type: 'effort', on: NEAR, kind: 'provoke' }).problem).toBe('alreadyAllied');
    const calm = board();
    calm.s = send(calm, { type: 'effort', on: FOE, kind: 'improve' }).state;
    declareWar(calm.w, calm.s, ME, FOE);
    expect(calm.s.efforts).toEqual([]);
  });
});

describe('what events change', () => {
  test('a war without a reason costs 10 with every country at the border', () => {
    const game = board();
    const { state, events } = send(game, { type: 'declareWar', on: FOE });
    expect(events).toContainEqual({ type: 'warDeclared', by: ME, on: FOE, just: false });
    expect([NEAR, FOE, FAR].map((other) => opinion(game, ME, other, state))).toEqual([0, -40, 10]);
  });

  test('from -60 down there is a reason', () => {
    const game = board();
    set(game, ME, FOE, -59);
    expect(send(game, { type: 'declareWar', on: FOE }).events).toContainEqual({ type: 'warDeclared', by: ME, on: FOE, just: false });
    set(game, ME, FOE, -60);
    const { state, events } = send(game, { type: 'declareWar', on: FOE });
    expect(events).toContainEqual({ type: 'warDeclared', by: ME, on: FOE, just: true });
    expect([opinion(game, ME, NEAR, state), opinion(game, ME, FOE, state)]).toEqual([10, -100]);
  });

  test('friends of the victim mind, those who hate it approve', () => {
    const game = board();
    set(game, ME, FOE, -60);
    set(game, FOE, FAR, 30);
    set(game, FOE, NEAR, -60);
    const { state } = send(game, { type: 'declareWar', on: FOE });
    expect([opinion(game, ME, FAR, state), opinion(game, ME, NEAR, state)]).toEqual([-10, 25]);
  });

  test('taking land costs 20 with the loser, a peace without land nothing', () => {
    for (const [provinces, change] of [[['b'], -20], [[], 0]] as const) {
      const game = testGame({ links: 'a-b b-c', factions: { me: 'a', enemy: 'c b' } });
      declareWar(game.w, game.s, 0, 1);
      const before = opinion(game, 0, 1);
      signPeace(game.w, game.s, game.s.wars[0]!, 0, { provinces: provinces.map(game.p), men: 0, money: 0 });
      expect(opinion(game, 0, 1) - before).toBe(change);
    }
  });
});

describe('alliances', () => {
  const reasons = (game: TestGame) => Object.fromEntries(game.w.rules.relations.allianceChance(game.w, game.s, ME, NEAR).reasons.map(({ reason, value }) => [reason, Number(value.toFixed(6))]));
  const chance = (game: TestGame) => game.w.rules.relations.allianceChance(game.w, game.s, ME, NEAR).chance;
  const warm = (value = 60, more: Partial<Setup> = {}) => { const game = board(more); set(game, ME, NEAR, value); return game; };

  test('each line of the chance', () => {
    expect(reasons(warm())).toEqual({ friendly: 0.4, culture: 0.2 });
    expect(chance(warm())).toBeCloseTo(0.6, 9);
    expect(reasons(warm(75))).toMatchObject({ friendly: 0.55 });
    const foreign = warm();
    foreign.s.factions[NEAR]!.culture = 'other';
    expect(reasons(foreign)).toMatchObject({ culture: -0.2 });

    const shared = warm(60, { wars: ['me-foe', 'near-foe'] });
    expect(reasons(shared)).toMatchObject({ commonEnemy: 0.2 });
    const hated = warm(60, { wars: ['me-foe'] });
    expect(reasons(hated)).not.toHaveProperty('commonEnemy');
    set(hated, NEAR, FOE, -60);
    expect(reasons(hated)).toMatchObject({ commonEnemy: 0.2 });

    const friend = warm(60, { wars: ['me-foe'] });
    set(friend, NEAR, FOE, 30);
    expect(reasons(friend)).toMatchObject({ warOnFriend: -0.3 });
    const badCompany = warm(60, { alliances: ['me-foe'] });
    set(badCompany, NEAR, FOE, -60);
    expect(reasons(badCompany)).toMatchObject({ alliedWithHated: -0.3 });
    const weak = warm();
    weak.corps('near', 'near', 14_000);
    expect(reasons(weak)).toMatchObject({ weak: -0.15 });
  });

  test('the chance stays between 5% and 95%', () => {
    const best = warm(100, { wars: ['me-foe', 'near-foe'] });
    expect(chance(best)).toBe(0.95);
    const worst = warm(60, { wars: ['me-foe'] });
    set(worst, NEAR, FOE, 30);
    worst.s.factions[NEAR]!.culture = 'other';
    expect(chance(worst)).toBe(0.05);
  });

  test('is only considered from 60, and a refusal lasts 5 turns', () => {
    const game = warm(59);
    expect(send(game, { type: 'offerAlliance', to: NEAR }).problem).toBe('tooCold');
    set(game, ME, NEAR, 60);
    const answers = new Set<boolean>();
    for (let seed = 0; seed < 40; seed++) {
      game.s.random = seed * 7919;
      const { state, events } = send(game, { type: 'offerAlliance', to: NEAR });
      const [answer] = events;
      if (answer?.type !== 'allied') throw new Error('no answer');
      answers.add(answer.accepted);
      expect(allied(state, ME, NEAR)).toBe(answer.accepted);
      if (answer.accepted) { expect(state.alliances).toEqual([{ sides: [ME, NEAR], until: 36, since: 1 }]); continue; }
      const later = (turn: number) => applyCommand(game.w, { ...state, turn }, { type: 'offerAlliance', to: NEAR }).problem;
      expect([later(1), later(5), later(6)]).toEqual(['tooSoon', 'tooSoon', null]);
    }
    expect(answers).toEqual(new Set([true, false]));
  });

  test('last 35 turns, then end by themselves with 10 points, and the corps go home', () => {
    const game = board({ wars: ['me-foe'], links: 'me-near near-foe foe-far' });
    game.s.alliances = [{ sides: [ME, NEAR], until: 36, since: 1 }];
    set(game, ME, NEAR, 60);
    const guest = game.corps('me', 'near', 3000);
    game.s.turn = 34;
    const during = after(game, 1);
    expect(allied(during.s, ME, NEAR)).toBe(true);
    const over = after(game, 2);
    expect(over.s.turn).toBe(36);
    expect(over.s.alliances).toEqual([]);
    expect(over.events).toContainEqual({ type: 'allianceEnded', sides: [ME, NEAR], by: null });
    expect(opinion(game, ME, NEAR, over.s)).toBeGreaterThanOrEqual(69);
    expect(over.s.corps.find((c) => c.id === guest.id)?.at).toBe(game.p('me'));
  });

  test('an alliance does not run out while both fight in one war', () => {
    const game = board({ wars: ['me-foe'], helpers: [], alliances: [] });
    game.s.alliances = [{ sides: [ME, NEAR], until: 2, since: 1 }];
    game.s.wars[0]!.helpers[0].push({ faction: NEAR, men: 0, lost: 0, against: 0 });
    expect(endingWith(game.s, ME)).toEqual([]);
    const during = after(game, 3);
    expect(allied(during.s, ME, NEAR)).toBe(true);
    during.s.wars = [];
    expect(endingWith(during.s, ME)).toEqual([{ kind: 'alliance', with: NEAR }]);
    expect(allied(runTurn(game.w, during.s).state, ME, NEAR)).toBe(false);
  });

  test('a siege fought together stops for the one who no longer has a war there', () => {
    const game = board({ wars: ['me-foe'], links: 'me-foe near-foe foe-far' });
    game.s.alliances = [{ sides: [ME, NEAR], until: 2, since: 1 }];
    game.corps('foe', 'foe', 9000);
    const friend = game.corps('near', 'near', 2000, { order: { type: 'attack', to: game.p('foe') } });
    const { s } = after(game, 1);
    expect(s.corps.find((c) => c.id === friend.id)).toMatchObject({ engaged: false, order: null });
  });

  test('ending one early costs 40 there and 10 everywhere, and forbids war for 5 turns', () => {
    const game = board({ alliances: ['me-near'] });
    set(game, ME, NEAR, 70);
    expect(send(game, { type: 'declareWar', on: NEAR }).problem).toBe('alreadyAllied');
    const { state, events } = send(game, { type: 'endAlliance', with: NEAR });
    expect(events).toEqual([{ type: 'allianceEnded', sides: [ME, NEAR], by: ME }]);
    expect([NEAR, FOE, FAR].map((other) => opinion(game, ME, other, state))).toEqual([30, 0, 0]);
    expect([truceBetween({ ...state, turn: 5 }, ME, NEAR), truceBetween({ ...state, turn: 6 }, ME, NEAR)]).toEqual([true, false]);
  });

  test('an alliance ends provoking', () => {
    const game = warm(100);
    game.s.efforts = [{ from: NEAR, to: ME, kind: 'provoke', until: 20 }];
    for (let seed = 0; !allied(game.s, ME, NEAR) && seed < 50; seed++) game.s = send({ ...game, s: { ...game.s, allianceAsked: {}, random: seed * 7919 } }, { type: 'offerAlliance', to: NEAR }).state;
    expect(allied(game.s, ME, NEAR)).toBe(true);
    expect(game.s.efforts).toEqual([]);
  });
});

test('a lost country leaves no opinions and no actions behind', () => {
  const game = board();
  set(game, ME, NEAR, 50);
  set(game, NEAR, FOE, -50);
  set(game, ME, FOE, 20);
  game.s.efforts = [{ from: ME, to: NEAR, kind: 'improve', until: 9 }, { from: NEAR, to: FOE, kind: 'provoke', until: 9 }, { from: ME, to: FOE, kind: 'improve', until: 9 }];
  eliminate(game.w, game.s, NEAR);
  expect(game.s.efforts).toEqual([{ from: ME, to: FOE, kind: 'improve', until: 9 }]);
  expect(Object.keys(game.s.opinions)).toHaveLength(1);
  expect(opinion(game, ME, FOE)).toBe(20);
});

describe('the computer', () => {
  const overSeeds = (s: GameState, run: (copy: GameState) => unknown) => new Set(Array.from({ length: 60 }, (_, seed) => run({ ...structuredClone(s), random: seed * 7919 })));

  test('a lord declares war on the player only when it hates it', () => {
    const wars = (value: number) => {
      const game = testGame({ links: 'me-near', factions: { me: 'me', near: 'near' }, thinking: true });
      for (const men of [1000, 10_000]) game.corps('near', 'near', men);
      game.s.turn = 9;
      set(game, 0, 1, value);
      return overSeeds(game.s, (copy) => { game.w.rules.ai.diplomacy(game.w, copy); return warBetween(copy, 0, 1) !== undefined; });
    };
    expect(wars(-59)).toEqual(new Set([false]));
    expect(wars(-60)).toEqual(new Set([true, false]));
  });

  test('lords provoke and improve within the limits; chieftains and the player do nothing by themselves', async () => {
    const w = (await realWorlds())[SU_CHEP]!;
    let s = startGame(w, { player: 'dinh-bo-linh', difficulty: 'normal', seed: 4 });
    const kinds = new Set<string>();
    for (let turn = 0; turn < 40 && !s.outcome; turn++) {
      s = runTurn(w, s).state;
      const by = new Map<number, number[]>();
      for (const { from, to, kind } of s.efforts) {
        kinds.add(kind);
        expect(s.factions[from]).toMatchObject({ kind: 'major', alive: true });
        expect(from).not.toBe(s.player);
        by.set(from, [...(by.get(from) ?? []), to]);
      }
      for (const targets of by.values()) { expect(targets.length).toBeLessThanOrEqual(2); expect(new Set(targets).size).toBe(targets.length); }
    }
    expect(kinds).toEqual(new Set(['improve', 'provoke']));
    expect(Object.keys(s.opinions).length).toBeGreaterThan(5);
  });

  test('a player who does nothing is still attacked in some games', async () => {
    const w = (await realWorlds())[SU_CHEP]!;
    let attacked = 0;
    for (let seed = 0; seed < 10; seed++) {
      let s = startGame(w, { player: 'dinh-bo-linh', difficulty: 'normal', seed });
      const isAttacked = () => s.wars.some(({ sides }) => sides.includes(s.player));
      for (let turn = 0; turn < 200 && !s.outcome && !isAttacked(); turn++) s = runTurn(w, s).state;
      attacked += Number(isAttacked());
    }
    expect(attacked).toBeGreaterThan(3);
  }, 30_000);
});

test('cultures come from the campaign: lords have their own, chieftains that of their seat', async () => {
  const w = (await realWorlds())[SU_CHEP]!;
  const s = startGame(w, { player: 'dinh-bo-linh', difficulty: 'normal', seed: 4 });
  for (const faction of s.factions) {
    const seat = w.bundle.map.provinces[faction.capital]?.id ?? '';
    const isHigh = faction.kind === 'chieftain' && w.bundle.campaign.population[seat] === 5000;
    expect(faction.culture).toBe(isHigh ? 'mien-nui' : 'mien-xuoi');
  }
  expect(new Set(s.factions.map((faction) => faction.culture)).size).toBe(2);
});

describe('dealing with vassals', () => {
  /** far obeys near, or the player. */
  const with_ = (lord: string, more: Partial<Setup> = {}) => { const game = board({ vassals: [`${lord}-far`], ...more }); set(game, ME, FAR, 90); set(game, ME, NEAR, 90); return game; };
  const war = (game: TestGame, on: number) => send(game, { type: 'declareWar', on }).problem;
  const offer = (game: TestGame, to: number) => send(game, { type: 'offerAlliance', to }).problem;

  test('no war on friends, whoever they obey, nor on one whose lord has a truce', () => {
    expect(war(with_('me'), FAR)).toBe('ownVassal');
    expect(war(with_('near', { alliances: ['me-near'] }), FAR)).toBe('allysVassal');
    const calm = with_('near');
    expect(war(calm, FAR)).toBeNull();
    calm.s.truces.push({ sides: [NEAR, ME], until: 9 });
    expect(war(calm, FAR)).toBe('truce');
  });

  test('own vassals cannot be provoked, those of others can', () => {
    expect(send(with_('me'), { type: 'effort', on: FAR, kind: 'provoke' }).problem).toBe('ownVassal');
    expect(send(with_('me'), { type: 'effort', on: FAR, kind: 'improve' }).problem).toBeNull();
    expect(send(with_('near'), { type: 'effort', on: FAR, kind: 'provoke' }).problem).toBeNull();
  });

  test('vassals make no alliances, and neither does somebody fighting my vassals', () => {
    expect([offer(with_('me'), FAR), offer(with_('near'), FAR), offer(with_('near'), NEAR)]).toEqual(['ownVassal', 'isVassal', null]);
    expect(offer(with_('me', { wars: ['far-near'] }), NEAR)).toBe('atWar');
    expect(offer(with_('near', { wars: ['me-far'] }), NEAR)).toBe('atWar');
  });

  test('a country with as many allies as it may have takes no other one', () => {
    const more = { links: 'me-near me-foe foe-far far-last', factions: { me: 'me', near: 'near', foe: 'foe', far: 'far', last: 'last' } };
    const busy = (alliances: string[]) => { const game = board({ ...more, alliances }); game.w.bundle.balance.maxAllies = 2; set(game, ME, NEAR, 90); return offer(game, NEAR); };
    expect([busy(['near-foe', 'far-near']), busy(['near-foe'])]).toEqual(['theyAreFull', null]);
  });
});
