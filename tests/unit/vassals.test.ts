import { describe, expect, test } from 'vitest';
import { applyCommand, type Command } from '../../src/core/commands.ts';
import { alliesOf, friendly, hostile, lordOf, truceBetween, warBetween } from '../../src/core/diplomacy.ts';
import { eliminate } from '../../src/core/peace.ts';
import { changeOpinion, opinionOf } from '../../src/core/relations.ts';
import { secede } from '../../src/core/rebels.ts';
import { isSea, menOf, type GameState, type TurnEvent } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { swear, vassalProblem } from '../../src/core/vassals.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

const [ME, ALLY, OLD, X, FAR] = [0, 1, 2, 3, 4];
/** A capital counts 10 points, any other province 2, a thousand men 1: with 8,000 men I am worth 20. */
const board = (allyMen = 5000, more: Partial<Setup> = {}): TestGame => {
  const game = testGame({ links: 'a-b b-c c-d d-e e-f', factions: { me: 'a b', ally: 'c', old: 'd', x: 'e', far: 'f' }, alliances: ['me-ally'], ...more });
  game.corps('me', 'a', 8000);
  if (allyMen > 0) game.corps('ally', 'c', allyMen);
  return game;
};
const send = ({ w }: TestGame, s: GameState, command: Command) => applyCommand(w, s, command);
const chance = ({ w, s }: TestGame): number => Number(w.rules.relations.vassalChance(w, s, ME, ALLY).toFixed(6));
/** The answer depends on the state's own dice, so another seed gives another one. */
const answers = (game: TestGame, wanted: 'sworn' | 'vassalRefused') => {
  for (let random = 1; random < 200; random++) {
    const result = send(game, { ...game.s, random }, { type: 'askVassal', to: ALLY });
    if (result.events[0]?.type === wanted) return result;
  }
  throw new Error(`never ${wanted}`);
};

describe('asking an ally to become a vassal', () => {
  test('the chance falls as strength comes closer', () => {
    expect([0, 5000, 8000, 9900].map((men) => chance(board(men)))).toEqual([0.95, 0.5, 0.2, 0.05]);
  });

  test('strength of everybody is counted at once, by who holds the land', () => {
    const { w, s, p } = board();
    s.occupier[p('b')] = X + 1;
    expect(w.rules.peace.strengths(w, s)).toEqual([18, 15, 10, 12, 10]);
  });

  test('it may have no more than 80% of my strength', () => {
    // Of 20 points: 16 are 80%.
    const problem = (men: number) => { const { w, s } = board(men); return vassalProblem(w, s, ME, ALLY); };
    expect([problem(6000), problem(6100), problem(15_000)]).toEqual([null, 'notWeaker', 'notWeaker']);
    expect(chance(board(6000))).toBe(0.4);
  });

  test('it has to be an ally for 5 turns', () => {
    const { w, s } = board();
    const problem = (turn: number) => vassalProblem(w, { ...s, turn }, ME, ALLY);
    s.alliances = [{ sides: [ALLY, ME], until: 45, since: 10 }];
    expect([10, 14, 15, 30].map(problem)).toEqual(['newAlly', 'newAlly', null, null]);
  });

  test('only a lord who is an ally can be asked, and nobody asks the player', () => {
    const game = board(5000, { chieftains: ['far'], alliances: ['me-ally', 'me-far'], vassals: ['me-old', 'ally-x'] });
    const problem = (by: number, to: number) => vassalProblem(game.w, game.s, by, to);
    expect([OLD, X, FAR, ME, 42].map((to) => problem(ME, to))).toEqual(['ownVassal', 'isVassal', 'badTarget', 'badTarget', 'badTarget']);
    expect(problem(ALLY, ME)).toBe('badTarget');
    const { w, s } = board(5000, { alliances: [] });
    expect(vassalProblem(w, s, ME, ALLY)).toBe('notAllied');
  });

  test('who refuses stays an ally and can be asked again after 5 turns', () => {
    const game = board();
    const { state, events } = answers(game, 'vassalRefused');
    expect(events).toEqual([{ type: 'vassalRefused', lord: ME, by: ALLY }]);
    expect([alliesOf(state, ME), lordOf(state, ALLY)]).toEqual([[ALLY], null]);
    const later = (turns: number) => { let s = state; for (let i = 0; i < turns; i++) s = runTurn(game.w, s).state; return vassalProblem(game.w, s, ME, ALLY); };
    expect([later(0), later(4), later(5)]).toEqual(['tooSoon', 'tooSoon', null]);
  });

  test('swearing ends the alliance and gives the place back', () => {
    const { state, events } = answers(board(), 'sworn');
    expect(events[0]).toEqual({ type: 'sworn', lord: ME, vassal: ALLY, isForced: false, left: [] });
    expect([lordOf(state, ALLY), alliesOf(state, ME)]).toEqual([ME, []]);
    expect(state.opinions).toEqual({});
    expect(state.factions[ALLY]!.sworn).toBe(1);
  });
});

describe('what a new vassal gives up', () => {
  const sworn = (more: Partial<Setup>, prepare: (game: TestGame) => void = () => {}): TestGame & { events: TurnEvent[] } => {
    const game = board(5000, more);
    prepare(game);
    return { ...game, events: swear(game.w, game.s, ME, ALLY, false) };
  };

  test('it leaves its other allies without anger and sets its own vassals free', () => {
    const { s, events } = sworn({ alliances: ['me-ally', 'ally-far'], vassals: ['ally-old'] });
    expect([s.alliances, lordOf(s, OLD), s.opinions]).toEqual([[], null, {}]);
    expect(events[0]).toMatchObject({ type: 'sworn', left: [FAR] });
  });

  test('its wars with my friends end, its other wars become mine', () => {
    const { s, p, events } = sworn({ vassals: ['me-old'], wars: ['old-ally', 'x-ally'] }, ({ s, p }) => { s.occupier[p('c')] = OLD + 1; });
    expect([warBetween(s, OLD, ALLY), s.occupier[p('c')], hostile(s, ME, X), hostile(s, OLD, X)]).toEqual([undefined, 0, true, true]);
    expect(events).toContainEqual({ type: 'ceasefire', sides: [OLD, ALLY], payer: null, money: 0 });
    expect(s.wars.map(({ sides }) => sides)).toEqual([[X, ALLY]]);
  });

  test('its efforts end, and so does what it was buying or who was buying it', () => {
    const { s } = sworn({}, ({ s }) => {
      s.efforts = [{ from: ALLY, to: FAR, kind: 'provoke', until: 9 }, { from: FAR, to: ALLY, kind: 'improve', until: 9 }, { from: ME, to: ALLY, kind: 'provoke', until: 9 }];
      s.annexations = [{ by: ALLY, of: FAR, left: 3, perTurn: 10, prices: {} }, { by: X, of: ALLY, left: 3, perTurn: 10, prices: {} }, { by: ME, of: FAR, left: 3, perTurn: 10, prices: {} }];
    });
    expect(s.efforts.map(({ from }) => from)).toEqual([FAR]);
    expect(s.annexations.map(({ by }) => by)).toEqual([ME]);
  });

  test('a vassal that changes its lord starts anew', () => {
    const { s } = sworn({ alliances: [], vassals: ['x-ally'] }, ({ s }) => { s.factions[ALLY]!.restless = 4; s.truces.push({ sides: [ALLY, ME], until: 9 }); });
    expect([lordOf(s, ALLY), s.factions[ALLY]!.restless, truceBetween(s, ME, ALLY)]).toEqual([ME, 0, false]);
  });
});

describe('the end of it', () => {
  test('letting a vassal go costs as much as breaking an alliance', () => {
    const game = board(5000, { alliances: [], vassals: ['me-ally'] });
    game.s.annexations = [{ by: ME, of: ALLY, left: 3, perTurn: 10, prices: {} }];
    const { state, events } = send(game, game.s, { type: 'releaseVassal', vassal: ALLY });
    expect(events).toEqual([{ type: 'annexStopped', by: ME, of: ALLY, why: 'left' }, { type: 'vassalLeft', lord: ME, vassal: ALLY, why: 'released' }]);
    expect([ALLY, OLD, X, FAR].map((other) => opinionOf(game.w, state, ME, other))).toEqual([-30, 0, 0, 0]);
    expect([lordOf(state, ALLY), state.annexations, state.truces]).toEqual([null, [], [{ sides: [ME, ALLY], until: 6 }]]);
    expect(state.factions[ALLY]!.sworn).toBe(0);
    expect(send(game, game.s, { type: 'releaseVassal', vassal: OLD }).problem).toBe('notVassal');
  });

  test('the vassals of a country that is gone are free', () => {
    const { w, s } = board(5000, { vassals: ['x-old', 'x-far'] });
    s.annexations = [{ by: X, of: OLD, left: 3, perTurn: 10, prices: {} }];
    Object.assign(s.factions[OLD]!, { restless: 2, sworn: 1 });
    eliminate(w, s, X);
    expect(s.factions[OLD]!.sworn).toBe(0);
    expect([lordOf(s, OLD), lordOf(s, FAR), s.factions[OLD]!.restless, s.annexations]).toEqual([null, null, 0, []]);
  });

  test('rebels who take the place of a dead vassal obey nobody', () => {
    const { w, s, p } = board(5000, { vassals: ['me-old'] });
    Object.assign(s.factions[OLD]!, { isRebel: true, restless: 3, sworn: 1 });
    s.annexations = [{ by: ME, of: OLD, left: 3, perTurn: 10, prices: {} }];
    s.owner[p('d')] = FAR + 1;
    eliminate(w, s, OLD);
    expect([lordOf(s, OLD), s.annexations]).toEqual([null, []]);
    const events: TurnEvent[] = [];
    secede({ w, s, events } as unknown as Parameters<typeof secede>[0], [p('e')]);
    expect(events).toMatchObject([{ type: 'seceded', faction: OLD }]);
    expect(s.factions[OLD]).toMatchObject({ alive: true, lord: null, sworn: 0, restless: 0 });
  });

  test('a player without land has lost, whatever vassals it had', () => {
    const { w, s, p } = board(5000, { alliances: [], vassals: ['me-old'] });
    for (const id of ['a', 'b']) s.owner[p(id)] = X + 1;
    const { state } = runTurn(w, s);
    expect([state.outcome, lordOf(state, OLD)]).toEqual(['lost', null]);
  });
});

describe('a vassal that wants to leave', () => {
  const realm = (men = 0, opinion = 10, more: Partial<Setup> = {}) => {
    const game = board(men, { alliances: [], vassals: ['me-ally'], ...more });
    changeOpinion(game.w, game.s, ME, ALLY, opinion - 10);
    return game;
  };
  const about = (events: TurnEvent[]) => events.filter(({ type }) => type === 'vassalRestless' || type === 'vassalLeft');
  const play = (game: TestGame, turns: number, change: (s: GameState, turn: number) => void = () => {}) => {
    const events: TurnEvent[][] = [];
    let { s } = game;
    for (let turn = 0; turn < turns; turn++) {
      const result = runTurn(game.w, s);
      s = result.state;
      events.push(about(result.events));
      change(s, turn);
    }
    return { s, events };
  };

  test.each<['strong' | 'cold', () => TestGame]>([['strong', () => realm(12_000)], ['cold', () => realm(0, -50)]])('it leaves after 7 turns on end of being %s, and warns at once and 2 turns before', (why, make) => {
    const { s, events } = play(make(), 7);
    const restless = [6, 5, 4, 3, 2, 1].map((left) => [{ type: 'vassalRestless', lord: ME, vassal: ALLY, why, left, isWarning: left === 6 || left === 2 }]);
    expect(events).toEqual([...restless, [{ type: 'vassalLeft', lord: ME, vassal: ALLY, why }]]);
    expect([lordOf(s, ALLY), s.factions[ALLY]!.restless]).toEqual([null, 0]);
  });

  test('just as strong is no reason, and neither is a friendliness of 0', () => {
    expect(play(realm(10_000), 6).events.flat()).toEqual([]);
    expect(play(realm(0, 0), 1).events.flat()).toEqual([]);
    expect(play(realm(0, -1), 1).events.flat()).toEqual([{ type: 'vassalRestless', lord: ME, vassal: ALLY, why: 'cold', left: 6, isWarning: true }]);
  });

  test('the count starts again when the reason is gone', () => {
    const game = realm(0, -50);
    const { s, events } = play(game, 9, (state, turn) => { if (turn === 5 || turn === 6) changeOpinion(game.w, state, ME, ALLY, turn === 5 ? 90 : -90); });
    expect(events.map(([event]) => (event && 'left' in event ? event.left : null))).toEqual([6, 5, 4, 3, 2, 1, null, 6, 5]);
    expect(lordOf(s, ALLY)).toBe(ME);
  });

  test('it leaves in peace, and whoever was buying it has lost the money', () => {
    const game = realm(12_000);
    game.s.factions[ALLY]!.restless = 6;
    const { s } = play(game, 1);
    expect([s.wars, truceBetween(s, ME, ALLY), hostile(s, ME, ALLY), s.opinions]).toEqual([[], true, false, {}]);
    expect(s.truces).toEqual([{ sides: [ME, ALLY], until: 6 }]);
  });

  test('everybody goes home, nobody is lost', () => {
    const game = realm(12_000, 10, {
      links: 'a-b b-c c-d d-e e-f', seas: 'bay', seaLinks: 'a-bay c-bay', factions: { me: 'a b', ally: 'c', old: 'd', x: 'e', far: 'f' }, alliances: ['me-old'],
    });
    game.s.factions[ALLY]!.restless = 6;
    // On my land, on that of my ally and at sea; and one of mine and one of my ally on its land.
    for (const at of ['b', 'd', 'bay']) game.corps('ally', at, 1000);
    game.corps('me', 'c', 700);
    game.corps('old', 'c', 800);
    const menBy = (s: GameState) => [ME, ALLY, OLD].map((faction) => s.corps.filter((corps) => corps.faction === faction).reduce((sum, corps) => sum + menOf(corps), 0));
    const { s, events } = play(game, 1);
    expect(events.flat()).toMatchObject([{ type: 'vassalLeft' }]);
    expect([menBy(s), s.corps.length]).toEqual([menBy(game.s), game.s.corps.length]);
    for (const corps of s.corps) expect([corps.id, isSea(s, corps.at) || friendly(s, corps.faction, (s.owner[corps.at] ?? 0) - 1)]).toEqual([corps.id, true]);
  });
});

test('vassals that lose their lord are told of', () => {
  const setup = { links: 'a-b b-c c-d d-e', factions: { me: 'a', lord: 'b', one: 'c', two: 'd', far: 'e' }, vassals: ['lord-one', 'lord-two'] };
  const gone = [2, 3].map((vassal) => ({ type: 'vassalLeft', lord: 1, vassal, why: 'lordGone' }));
  const { w, s: dead } = testGame(setup);
  dead.annexations = [{ by: 0, of: 1, left: 2, perTurn: 5, prices: {} }];
  expect(eliminate(w, dead, 1)).toEqual([{ type: 'annexStopped', by: 0, of: 1, why: 'lost' }, ...gone]);
  const obeying = testGame({ ...setup, alliances: ['me-lord'] });
  expect(swear(obeying.w, obeying.s, 0, 1, false).filter(({ type }) => type === 'vassalLeft')).toEqual(gone);
});
