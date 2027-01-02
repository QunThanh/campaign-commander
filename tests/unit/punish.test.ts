import { describe, expect, test } from 'vitest';
import { bestTerms } from '../../packs/rules/co-ban/ai.ts';
import { answerCall, callProblem, openCalls } from '../../src/core/calls.ts';
import { applyCommand, warProblem } from '../../src/core/commands.ts';
import { countriesAtWar, dropHelpers, foesGained, friendly, hostile, truceBetween } from '../../src/core/diplomacy.ts';
import { canDeclareWar, declareWar, demandProblem, eliminate, settle, signPeace, startWar } from '../../src/core/peace.ts';
import { punish, punishersOf, succeed } from '../../src/core/punish.ts';
import { friendlyPairs, isHated, opinionOf } from '../../src/core/relations.ts';
import { fromSave, toSave } from '../../src/core/save.ts';
import { compensation, proposeCeasefire, proposeTerms, signTerms, termsProblem } from '../../src/core/settlement.ts';
import type { Demand, GameState, Terms, TurnEvent, War } from '../../src/core/state.ts';
import { isPunished } from '../../src/core/tyranny.ts';
import { runTurn } from '../../src/core/turn.ts';
import { swear } from '../../src/core/vassals.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

const [ME, BAD, ONE, TWO, FAR] = [0, 1, 2, 3, 4];
/** `bad` is the tyrant, with `one` and `two` around it, `far` beyond them and the player at the other end. */
const board = (more: Partial<Setup> = {}): TestGame => {
  const game = testGame({ links: 'bad-b2 bad-one b2-two one-far far-me', factions: { me: 'me', bad: 'bad b2', one: 'one', two: 'two', far: 'far' }, tyrants: true, ...more });
  game.s.factions[BAD]!.tyranny = 100;
  return game;
};
/** Strengths are given, by faction. */
const strong = (game: TestGame, ...strengths: number[]): TestGame => { game.w.rules = { ...game.w.rules, peace: { ...game.w.rules.peace, strengths: () => strengths } }; return game; };
const punished = (more: Partial<Setup> = {}, ...strengths: number[]): TestGame & { war: War; events: TurnEvent[] } => {
  const game = strong(board(more), ...(strengths.length > 0 ? strengths : [10, 50, 30, 20, 10]));
  const events = punish(game.w, game.s, BAD);
  return { ...game, war: game.s.wars.find(({ isPunitive }) => isPunitive)!, events };
};
/** The player is the one who is punished. */
const mine = (more: Partial<Setup> = {}, ...strengths: number[]) => {
  const game = strong(testGame({ links: 'me-m2 me-one m2-two one-far', factions: { me: 'me m2', bad: 'far', one: 'one', two: 'two' }, tyrants: true, ...more }), ...(strengths.length > 0 ? strengths : [20, 0, 30, 10]));
  game.s.factions[ME]!.tyranny = 100;
  for (const country of game.s.factions) country.money = 0;
  const events = punish(game.w, game.s, ME);
  return { ...game, war: game.s.wars[0]!, events };
};
const feel = (s: GameState, a: number, b: number, value: number) => { s.opinions[`${Math.min(a, b)}-${Math.max(a, b)}`] = value; };
const kinds = (events: readonly TurnEvent[]) => events.map(({ type }) => type);
const terms = (more: Partial<Terms> = {}): Terms => ({ take: [], give: [], money: 0, ...more });
const demand = (more: Partial<Demand> = {}): Demand => ({ provinces: [], men: 0, money: 0, ...more });

describe('who punishes', () => {
  const who = (more: Partial<Setup> = {}, change: (game: TestGame) => void = () => {}, ...strengths: number[]) => {
    const game = strong(board(more), ...(strengths.length > 0 ? strengths : [10, 50, 20, 30, 10]));
    change(game);
    return punishersOf(game.w, game.s, BAD);
  };

  test('neighbours, the strongest first, and friends from far away, the player among them', () => {
    expect(who()).toEqual([TWO, ONE]);
    expect(who({}, ({ s }) => { feel(s, BAD, FAR, 30); feel(s, BAD, ME, 29); })).toEqual([TWO, ONE, FAR]);
    expect(who({}, ({ s }) => feel(s, BAD, ME, 30))).toEqual([TWO, ONE, ME]);
  });

  test('not its allies and vassals, chieftains, and those who have peace with it', () => {
    expect(who({ alliances: ['bad-two'] })).toEqual([ONE]);
    expect(who({ chieftains: ['two'] })).toEqual([ONE]);
    expect(who({}, ({ s }) => { s.truces.push({ sides: [BAD, TWO], until: 9 }); })).toEqual([ONE]);
    // The neighbour of a vassal is a neighbour, and the vassal is none.
    expect(who({ vassals: ['bad-one'] })).toEqual([TWO, FAR]);
  });

  test('the lord of a neighbour comes instead of it', () => {
    expect(who({ vassals: ['far-one'] }, undefined, 10, 50, 20, 25, 10)).toEqual([FAR, TWO]);
  });

  test('whoever fights it already goes on alone', () => {
    expect(who({ wars: ['two-bad'] })).toEqual([ONE]);
  });

  test('of two who fight each other only the stronger one', () => {
    expect(who({ wars: ['one-two'] })).toEqual([TWO]);
    expect(who({ wars: ['one-two'] }, undefined, 10, 50, 40, 30, 10)).toEqual([ONE]);
  });
});

describe('the war', () => {
  test('is one for all, led by the strongest', () => {
    const { s, war, events } = punished();
    expect(events).toEqual([{ type: 'punished', faction: BAD, leader: ONE, helpers: [TWO] }]);
    expect(s.wars).toHaveLength(1);
    expect([war.sides, war.isPunitive, war.helpers.map((list) => list.map(({ faction }) => faction)), war.isUnjust]).toEqual([[ONE, BAD], true, [[TWO], []], undefined]);
    expect([isPunished(s, BAD), countriesAtWar(s)]).toEqual([true, new Set([BAD, ONE, TWO])]);
  });

  test('vassals fight on both sides, allies on none', () => {
    const { s } = punished({ links: 'bad-b2 bad-one b2-two b2-page one-far far-me x y', factions: { me: 'me', bad: 'bad b2', one: 'one', two: 'two', far: 'far', page: 'page', squire: 'x', pal: 'y' }, vassals: ['bad-page', 'two-squire'], alliances: ['bad-far', 'two-pal', 'bad-pal'] }, 10, 50, 30, 20, 10, 5, 5, 5);
    const [PAGE, SQUIRE, PAL] = [5, 6, 7];
    expect([hostile(s, PAGE, SQUIRE), hostile(s, PAGE, ONE), hostile(s, BAD, SQUIRE)]).toEqual([true, true, true]);
    for (const other of [ONE, TWO, SQUIRE, BAD]) expect([hostile(s, FAR, other), hostile(s, PAL, other)]).toEqual([false, false]);
  });

  test('changes nothing about what they think of each other', () => {
    const game = board();
    feel(game.s, BAD, FAR, 40);
    game.s.efforts.push({ from: BAD, to: TWO, kind: 'improve', until: 20 });
    const before = structuredClone(game.s);
    strong(game, 10, 50, 30, 20, 10);
    expect(friendlyPairs(game.w, game.s)).toEqual([[BAD, FAR]]);
    punish(game.w, game.s, BAD);
    expect([game.s.opinions, game.s.efforts]).toEqual([before.opinions, before.efforts]);
    expect([isHated(game.w, game.s, ONE, BAD), isHated(game.w, game.s, TWO, BAD)]).toEqual([false, false]);
    // But nobody trades with the enemy.
    expect(friendlyPairs(game.w, game.s)).toEqual([]);
  });

  test('waits until there is somebody for it', () => {
    const game = board({ alliances: ['bad-one', 'bad-two'] });
    const { state, events } = runTurn(game.w, game.s);
    expect([state.wars, kinds(events).includes('punished'), state.factions[BAD]!.tyranny]).toEqual([[], false, 100]);
    for (const faction of [ONE, TWO]) game.s.truces.push({ sides: [BAD, faction], until: 2 });
    game.s.alliances = [];
    expect([punish(game.w, game.s, BAD), game.s.wars, game.s.factions[BAD]!.tyranny]).toEqual([[], [], 100]);
  });

  test('begins at the end of the turn, and only once', () => {
    const game = board();
    const first = runTurn(game.w, game.s);
    expect(kinds(first.events).filter((type) => type === 'punished')).toHaveLength(1);
    const second = runTurn(game.w, first.state);
    expect([kinds(second.events).includes('punished'), second.state.wars.length, second.state.factions[BAD]!.tyranny]).toEqual([false, 1, 100]);
  });

  test('a country that is punished is told once, not by every enemy', () => {
    const { w, s } = testGame({ links: 'me-one me-two', factions: { me: 'me', one: 'one', two: 'two' }, tyrants: true });
    s.factions[ME]!.tyranny = 100;
    const { events } = runTurn(w, s);
    expect(kinds(events).filter((type) => type === 'punished' || type === 'becameEnemy')).toEqual(['punished']);
  });

  test('nobody else can be called to it', () => {
    const { w, s } = punished({ alliances: ['one-far', 'bad-me'] });
    expect([callProblem(w, s, ONE, FAR, BAD), callProblem(w, s, BAD, ME, ONE)]).toEqual(['punitive', 'punitive']);
  });

  test('no other war can begin between its two sides, nor within one of them', () => {
    const { s } = punished();
    for (const [a, b] of [[BAD, TWO], [TWO, BAD], [BAD, ONE], [ONE, TWO]] as const) expect(canDeclareWar(s, a, b)).toBe(false);
    const own = mine();
    expect([warProblem(own.s, 2), warProblem(own.s, 3)]).toEqual(['atWar', 'atWar']);
  });

  test('those who punish stay without being allies, until they are gone, obey somebody or have peace', () => {
    const left = (change: (game: TestGame) => void) => {
      const game = punished();
      change(game);
      dropHelpers(game.s);
      return game.war.helpers[0].map(({ faction }) => faction);
    };
    expect(left(() => {})).toEqual([TWO]);
    expect(left(({ w, s }) => { eliminate(w, s, TWO); })).toEqual([]);
    expect(left(({ w, s }) => { swear(w, s, FAR, TWO, false); })).toEqual([]);
    expect(left(({ s }) => { s.truces.push({ sides: [TWO, BAD], until: 9 }); })).toEqual([]);
  });

  test('they march through each other and attack together, and go home afterwards', () => {
    const game = punished({ links: 'bad-b2 bad-one bad-two far me' });
    const { w, s, p } = game;
    expect(friendly(s, ONE, TWO)).toBe(true);
    game.corps('one', 'one', 3000, { order: { type: 'attack', to: p('bad') } });
    game.corps('two', 'two', 3000, { order: { type: 'attack', to: p('bad') } });
    const guest = game.corps('two', 'one', 1000);
    const { state, events } = runTurn(w, s);
    const assault = events.find((event) => event.type === 'assault');
    expect(assault?.type === 'assault' && [assault.won, assault.factions]).toEqual([true, [BAD, ONE, TWO]]);
    state.wars = [];
    settle(w, state);
    expect([friendly(state, ONE, TWO), state.corps.find(({ id }) => id === guest.id)?.at]).toEqual([false, p('two')]);
  });
});

describe('a leader that is gone', () => {
  const led = (more: Partial<Setup> = {}) => {
    const game = punished({ links: 'bad-b2 bad-one b2-two b2-far far-me', ...more });
    game.war.stakes[1].killed = 900;
    game.war.stakes[1].killedBy = { [TWO]: 300, [FAR]: 100 };
    Object.assign(game.war.helpers[0][0]!, { lost: 70 });
    return game;
  };

  test.each<[string, (game: TestGame) => void]>([
    ['lost', ({ w, s }) => { eliminate(w, s, ONE); }],
    ['somebody\'s vassal', ({ w, s }) => { swear(w, s, ME, ONE, false); }],
  ])('is followed by the strongest helper when it is %s', (_, change) => {
    const game = led();
    change(game);
    const [war] = game.s.wars;
    expect([war?.sides, war?.isPunitive, war?.helpers[0].map(({ faction }) => faction)]).toEqual([[TWO, BAD], true, [FAR]]);
    expect([war?.stakes[1].killed, war?.stakes[1].killedBy, war?.stakes[0].killed, war?.stakes[0].capital]).toEqual([900, { [FAR]: 100 }, 70, game.p('two')]);
    expect(isPunished(game.s, BAD)).toBe(true);
  });

  test('without any helper the war is over, and the tyrant starts anew', () => {
    const game = punished({ alliances: ['bad-two'] });
    succeed(game.w, game.s, ONE);
    expect([game.s.wars, game.s.factions[BAD]!.tyranny]).toEqual([[], 20]);
    const other = punished({ alliances: ['bad-two'] });
    eliminate(other.w, other.s, ONE);
    expect([other.s.wars, other.s.factions[BAD]!.tyranny]).toEqual([[], 20]);
  });

  test('somebody else who leaves changes nothing', () => {
    const game = led();
    const before = structuredClone(game.s.wars);
    succeed(game.w, game.s, TWO);
    expect(game.s.wars).toEqual(before);
  });
});

describe('when the player is a neighbour', () => {
  const near = { links: 'bad-b2 bad-one b2-two me-b2 one-far' };

  test('it is asked, and the others do not wait for it', () => {
    const { s, events, war } = punished(near);
    expect(events).toEqual([{ type: 'punished', faction: BAD, leader: ONE, helpers: [TWO] }, { type: 'called', by: ONE, to: ME, on: BAD }]);
    expect([s.calls, openCalls(s), war.helpers[0].map(({ faction }) => faction)]).toEqual([[{ from: ONE, on: BAD }], [{ from: ONE, on: BAD }], [TWO]]);
  });

  test('it joins for nothing', () => {
    const { w, s } = punished(near);
    const before = structuredClone(s.opinions);
    const { state, problem, events } = applyCommand(w, s, { type: 'answerCall', from: ONE, on: BAD, accept: true });
    expect([problem, events, state.calls, state.opinions]).toEqual([null, [{ type: 'joinedWar', faction: ME, by: ONE, on: BAD }], [], before]);
    expect([state.wars[0]!.helpers[0].map(({ faction }) => faction), hostile(state, ME, BAD), friendly(state, ME, TWO)]).toEqual([[TWO, ME], true, true]);
  });

  test('saying no, or nothing, costs nothing', () => {
    const { w, s } = punished(near);
    const before = structuredClone(s);
    expect([answerCall(w, s, ONE, BAD, false), s]).toEqual([[], { ...before, calls: [] }]);
    const other = punished(near);
    const { state } = runTurn(other.w, other.s);
    expect([state.calls, state.refusals, opinionOf(other.w, state, ME, ONE), state.wars[0]!.helpers[0].length]).toEqual([[], [], 10, 1]);
  });

  test('a call is gone when it cannot be followed any more', () => {
    const { w, s } = punished(near);
    s.truces.push({ sides: [ME, BAD], until: 9 });
    expect([openCalls(s), applyCommand(w, s, { type: 'answerCall', from: ONE, on: BAD, accept: true }).problem]).toEqual([[], 'noOffer']);
  });

  test('the next leader asks as well', () => {
    const { w, s } = punished(near);
    eliminate(w, s, ONE);
    expect(openCalls(s)).toEqual([{ from: TWO, on: BAD }]);
  });

  test('alone it is not asked', () => {
    const { s, events } = punished({ links: 'bad-b2 me-b2 one-two two-far' });
    expect([events, s.calls, s.wars, s.factions[BAD]!.tyranny]).toEqual([[], [], [], 100]);
  });
});

test('a game saved in the middle of it goes on the same way', () => {
  const { w, s } = punished({ links: 'bad-b2 bad-one b2-two me-b2 one-far' });
  const { state, problem } = fromSave(w.bundle, toSave(w.bundle, s));
  expect([problem, state]).toEqual([null, s]);
  expect(runTurn(w, state!).state).toEqual(runTurn(w, s).state);
});

describe('what the punished may ask for', () => {
  /** Both sides have some land of the other. */
  const held = () => {
    const game = mine();
    game.s.occupier[game.p('one')] = ME + 1;
    game.s.occupier[game.p('m2')] = ONE + 1;
    for (const country of game.s.factions) country.money = 5000;
    return game;
  };

  test('is no land, no money and no men, however well it does', () => {
    const { w, s, war, p } = held();
    s.owner[p('far')] = ONE + 1;
    expect(demandProblem(w, s, war, ME, demand())).toBe('punished');
    expect(demandProblem(w, s, war, ME, demand({ provinces: [p('one')] }))).toBe('punished');
    expect(applyCommand(w, s, { type: 'demandPeace', from: ONE, demand: demand() }).problem).toBe('punished');
    for (const wish of [terms({ take: [p('one')] }), terms({ money: 1 })]) expect(termsProblem(w, s, ME, ONE, wish)).toBe('punished');
    for (const offer of [terms({ give: [p('one')] }), terms({ money: -1 })]) expect(termsProblem(w, s, ONE, ME, offer)).toBe('punished');
  });

  test('but it may give, before and after 80%', () => {
    const { w, s, war, p } = held();
    expect(war.stakes[0].capital).toBe(p('one'));
    const wish = terms({ give: [p('m2')], money: -500 });
    expect(termsProblem(w, s, ME, ONE, wish)).toBeNull();
    war.stakes[0].men = 1000;
    war.stakes[0].killed = 1000;
    expect(termsProblem(w, s, ME, ONE, wish)).toBeNull();
  });

  test('the others demand as always, but no vassal', () => {
    const { w, s, war, p } = mine({ links: 'me-m2 me-m3 me-one m2-two one-far', factions: { me: 'me m2 m3', bad: 'far', one: 'one', two: 'two' } });
    expect(demandProblem(w, s, war, ONE, demand())).toBe('progress');
    [s.occupier[p('me')], s.occupier[p('m2')], s.occupier[p('m3')]] = [ONE + 1, ONE + 1, TWO + 1];
    expect(demandProblem(w, s, war, ONE, demand({ provinces: [p('me')] }))).toBeNull();
    expect(demandProblem(w, s, war, ONE, demand({ vassal: true }))).toBe('badTarget');
  });
});

describe('how far it has to come', () => {
  /** The leader has 20 points to lose, the punished 20 as well; `killed` thousands of men count a point each. */
  const at = (side: 0 | 1, points: number) => {
    const game = mine();
    Object.assign(game.war.stakes[side], { landPoints: 10, men: 10_000, killed: points * 1000 });
    return game;
  };

  test('50% are enough for those who punish', () => {
    const [less, enough] = [at(1, 9), at(1, 10)];
    expect([demandProblem(less.w, less.s, less.war, ONE, demand()), demandProblem(enough.w, enough.s, enough.war, ONE, demand())]).toEqual(['progress', null]);
    delete enough.war.isPunitive;
    expect(demandProblem(enough.w, enough.s, enough.war, ONE, demand())).toBe('progress');
  });

  test('the punished needs 80%', () => {
    const chance = ({ w, s }: TestGame) => w.rules.peace.ceasefireChance(w, s, ME, ONE);
    const [half, enough] = [at(0, 10), at(0, 16)];
    // Men beyond those it began with do not count, so there are enough of them.
    for (const { war } of [half, enough]) Object.assign(war.stakes[0], { landPoints: 0, men: 20_000 });
    expect([chance(half), chance(enough)]).toEqual([expect.closeTo(0.2), 1]);
  });
});

describe('how likely peace is', () => {
  const chance = (game: ReturnType<typeof mine>, value?: number) => {
    const { peace } = game.w.rules;
    return Number((value === undefined ? peace.ceasefireChance(game.w, game.s, ME, ONE) : peace.termsChance(game.w, game.s, ME, ONE, value, 0)).toFixed(6));
  };

  test('goes by the strength of everybody who punishes', () => {
    expect([chance(mine()), chance(mine(), 0), chance(mine(), -5), chance(mine(), -10)]).toEqual([0.2, 0.2, 0.5, 0.8]);
    // Twice as strong as the leader alone.
    const many = mine({ links: 'me-m2 me-one m2-two m2-far', factions: { me: 'me m2', bad: 'far', one: 'one', two: 'two' } }, 20, 9, 10, 9);
    expect([many.war.helpers[0].length, chance(many)]).toEqual([2, Number((400 / (400 + 28 ** 2)).toFixed(6))]);
  });

  test('vassals count on both sides', () => {
    const game = mine({ links: 'me-m2 me-one m2-two one-far', vassals: ['me-two'] }, 10, 0, 40, 10);
    expect(chance(game)).toBe(0.2);
  });

  test('is as before in every other war', () => {
    const game = mine();
    delete game.war.isPunitive;
    expect([chance(game), chance(game, -5)]).toEqual([Number((400 / 1300).toFixed(6)), Number((400 / 1300 + 0.15).toFixed(6))]);
  });
});

describe('a white peace', () => {
  /** The player holds all that the leader has. */
  const winning = () => {
    const game = mine();
    game.s.occupier[game.p('one')] = ME + 1;
    for (const country of game.s.factions) country.money = 50_000;
    return game;
  };

  test('never brings the punished any money', () => {
    const game = winning();
    expect(compensation(game.w, game.s, ME, ONE)).toEqual({ payer: null, money: 0 });
    delete game.war.isPunitive;
    expect(compensation(game.w, game.s, ME, ONE).payer).toBe(ONE);
  });

  test('costs it some for land it has lost, unless it has beaten the leader', () => {
    const game = mine();
    game.s.factions[ME]!.money = 50_000;
    game.s.occupier[game.p('me')] = ONE + 1;
    expect(compensation(game.w, game.s, ME, ONE)).toEqual({ payer: ME, money: 3000 });
    game.s.occupier[game.p('one')] = ME + 1;
    game.s.occupier[game.p('m2')] = TWO + 1;
    expect(compensation(game.w, game.s, ME, ONE)).toEqual({ payer: null, money: 0 });
  });

  test('is certain from 80% on, without a vote, and for everybody', () => {
    const { w, s, war, p } = winning();
    war.helpers[0][0]!.against = 9;
    war.quiet = [99, 0];
    w.rules = { ...w.rules, relations: { ...w.rules.relations, peaceVote: () => ({ chance: 0, reasons: [] }) } };
    expect(w.rules.peace.ceasefireChance(w, s, ME, ONE)).toBe(1);
    const { state, events } = applyCommand(w, s, { type: 'proposeCeasefire', to: ONE });
    expect(events).toEqual([{ type: 'ceasefire', sides: [ME, ONE], payer: null, money: 0, resting: [TWO] }]);
    expect([state.wars, state.occupier[p('one')], state.factions[ME]!.money, truceBetween(state, ME, TWO)]).toEqual([[], 0, 50_000, true]);
  });
});

describe('the end', () => {
  test('of everything: peace with all of them, no hard feelings, and 20 are left', () => {
    const ends: ((game: ReturnType<typeof mine>) => void)[] = [
      ({ w, s }) => { proposeCeasefire({ ...w, rules: { ...w.rules, peace: { ...w.rules.peace, ceasefireChance: () => 1 }, relations: { ...w.rules.relations, peaceVote: () => ({ chance: 1, reasons: [] }) } } }, s, ME, ONE); },
      ({ w, s, p }) => { s.occupier[p('m2')] = TWO + 1; signTerms(w, s, ME, ONE, terms({ give: [p('m2')] })); },
      ({ w, s, war, p }) => { signPeace(w, s, war, ONE, demand({ provinces: [p('m2')] })); },
    ];
    for (const end of ends) {
      const game = mine();
      const before = structuredClone(game.s.opinions);
      end(game);
      const { s } = game;
      expect([s.wars, s.opinions, s.factions.map(({ tyranny }) => tyranny)]).toEqual([[], before, [20, 0, 0, 0]]);
      expect([truceBetween(s, ME, ONE), truceBetween(s, ME, TWO), s.truces[0]?.until]).toEqual([true, true, 1 + game.w.bundle.balance.peace.truceTurns]);
    }
  });

  test('comes only with the last one who goes on alone', () => {
    const { w, s, war, p } = mine();
    war.helpers[0][0]!.against = 2;
    signTerms(w, s, ME, ONE, terms());
    const [own] = s.wars;
    expect([own?.sides, own?.isPunitive, s.factions[ME]!.tyranny, isPunished(s, ME)]).toEqual([[TWO, ME], true, 100, true]);
    s.occupier[p('two')] = ME + 1;
    expect(demandProblem(w, s, own!, ME, demand({ provinces: [p('two')] }))).toBe('punished');
    proposeCeasefire(w, s, ME, TWO);
    expect([s.wars, s.factions[ME]!.tyranny]).toEqual([[], 20]);
  });
});

describe('the computer', () => {
  /** Two lords punish a third one; the player is far away. */
  const others = () => punished({ links: 'bad-b2 bad-one b2-two me far', thinking: true });

  test('asks for a white peace once it has beaten the leader', () => {
    const { w, s, p } = others();
    s.occupier[p('one')] = BAD + 1;
    const events = w.rules.ai.diplomacy(w, s);
    expect(events).toContainEqual({ type: 'ceasefire', sides: [BAD, ONE], payer: null, money: 0, resting: [TWO] });
    expect(s.owner[p('one')]).toBe(ONE + 1);
  });

  test('offers the punished neither land nor money, and the punished asks for none', () => {
    const { w, s, war, p } = others();
    s.occupier[p('one')] = BAD + 1;
    expect([bestTerms(w, s, war, ONE, true), bestTerms(w, s, war, BAD, false)]).toEqual([null, null]);
    delete war.isPunitive;
    expect(bestTerms(w, s, war, BAD, false)).not.toBeUndefined();
    war.isPunitive = true;
    [s.occupier[p('one')], s.occupier[p('b2')]] = [0, ONE + 1];
    expect(bestTerms(w, s, war, BAD, true)).toEqual(terms({ give: [p('b2')] }));
  });

  test('its leader does not give in to a player that is stronger than itself but not than all', () => {
    const offers = (isPunitive: boolean) => {
      const game = mine({ thinking: true, links: 'me-m2 me-one m2-two m2-far', factions: { me: 'me m2', bad: 'far', one: 'one', two: 'two' } }, 25, 11, 10, 10);
      if (!isPunitive) delete game.war.isPunitive;
      const { w, s } = game;
      w.rules = { ...w.rules, relations: { ...w.rules.relations, peaceVote: () => ({ chance: 1, reasons: [] }) } };
      s.turn = 20;
      return Array.from({ length: 200 }, (_, seed) => {
        const copy = { ...structuredClone(s), random: seed * 7919 };
        w.rules.ai.diplomacy(w, copy);
        return copy.peaceOffers.length;
      }).some((count) => count > 0);
    };
    expect([offers(true), offers(false)]).toEqual([false, true]);
  });
});

test('wars that are like any other are not touched', () => {
  const { w, s } = board();
  declareWar(w, s, ONE, BAD, []);
  expect([s.wars[0]!.isPunitive, friendly(s, ONE, TWO), isHated(w, s, ONE, BAD), proposeTerms(w, s, BAD, ONE, terms({ money: 5 })).length > 0]).toEqual([undefined, false, true, true]);
});

describe('found by the review', () => {
  /** `one` guards its capital with a small corps and has two large ones at the border of the tyrant. */
  const marching = (joins: boolean) => {
    const g = testGame({ links: 'bad-one one-o2 o2-o3 bad-me bad-two', factions: { me: 'me', bad: 'bad', one: 'one o2 o3', two: 'two' }, tyrants: true, thinking: true });
    g.s.factions[BAD]!.tyranny = 100;
    g.corps('bad', 'bad', 5000);
    g.corps('one', 'one', 1000);
    for (let i = 0; i < 2; i++) g.corps('one', 'o2', 9000);
    g.corps('two', 'two', 1000);
    g.corps('me', 'me', 2000);
    punish(g.w, g.s, BAD);
    if (joins) answerCall(g.w, g.s, ONE, BAD, true);
    g.w.rules.ai.orders(g.w, g.s);
    return g.s.corps.filter(({ faction }) => faction >= ONE).map(({ order }) => order);
  };
  test('the others fight on by themselves when the player comes along', () => {
    expect(marching(false).some((order) => order?.type === 'move' || order?.type === 'attack')).toBe(true);
    expect(marching(true)).toEqual(marching(false));
  });

  test('a chieftain only ends a war that drags on, and takes nothing', () => {
    const g = testGame({ links: 'me-m2 m2-x', factions: { me: 'me m2', x: 'x' }, chieftains: ['x'], thinking: true });
    Object.assign(g.w.bundle.balance.peace, { wearyAfter: 10, wearyPerTurn: 0.03 });
    g.corps('x', 'x', 2000);
    const war = startWar(g.w, g.s, 0, 1);
    Object.assign(war.stakes[0], { men: 20_000, killed: 6000 });
    war.since = 1;
    g.s.turn = 60;
    const [owner, money] = [[...g.s.owner], g.s.factions[ME]!.money];
    const events = g.w.rules.ai.diplomacy(g.w, g.s);
    expect(events).toContainEqual(expect.objectContaining({ type: 'peace', winner: 1, loser: ME, provinces: [], money: 0 }));
    expect([g.s.owner, g.s.factions[ME]!.money, g.s.wars]).toEqual([owner, money, []]);
  });

  test('a leader that obeys the player brings no war with the tyrant', () => {
    const g = punished({ links: 'bad-b2 bad-one b2-two one-far far-me', alliances: ['me-one'] });
    expect(foesGained(g.s, ME, ONE)).toEqual([]);
    const events = swear(g.w, g.s, ME, ONE, false);
    expect([hostile(g.s, ME, BAD), g.s.wars[0]!.sides]).toEqual([false, [TWO, BAD]]);
    expect(events).toContainEqual({ type: 'leads', faction: TWO, on: BAD });
  });
});
