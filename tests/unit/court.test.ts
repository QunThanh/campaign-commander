import { expect, describe, test } from 'vitest';
import { annexOffer } from '../../src/core/annex.ts';
import { alliesOf, lordOf } from '../../src/core/diplomacy.ts';
import { wagesOf } from '../../src/core/economy.ts';
import { changeOpinion, owedBy } from '../../src/core/relations.ts';
import type { GameState, TurnEvent } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { purses, spendable } from '../../packs/rules/co-ban/lib/budget.ts';
import { court, courted } from '../../packs/rules/co-ban/lib/court.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

const [ME, BIG, SMALL, CHIEF, FAR] = [0, 1, 2, 3, 4];
/** The player on one side; a large lord with a small one and a chieftain next to it, and another lord behind. */
const board = (more: Partial<Setup> = {}, opinion = 60): TestGame => {
  const game = testGame({
    links: 'me-a a-b b-c c-d b-h d-e e-f', factions: { me: 'me', big: 'a b', small: 'c d', chief: 'h', far: 'e f' }, chieftains: ['chief'], money: { big: 0, small: 0, far: 0 }, thinking: true, ...more,
  });
  game.corps('big', 'b', 20_000);
  game.s.turn = 10;
  changeOpinion(game.w, game.s, BIG, SMALL, opinion - 10);
  return game;
};
/** Everything that happens over many seeds, each from the same position. */
const overSeeds = ({ w, s }: TestGame, seeds = 400): { events: TurnEvent[]; states: GameState[] } => {
  const states = Array.from({ length: seeds }, (_, seed) => ({ ...structuredClone(s), random: seed * 7919 }));
  return { events: states.flatMap((state) => court(w, state)), states };
};
const kinds = (events: TurnEvent[]) => [...new Set(events.map(({ type }) => type))].sort();

describe('allies', () => {
  test('two lords who like each other become allies', () => {
    const { events, states } = overSeeds(board());
    expect(kinds(events)).toEqual(['allied']);
    const pairs = states.filter((s) => s.alliances.length > 0);
    // 4% a turn for either of the two to ask, and not everybody says yes.
    expect(pairs.length).toBeGreaterThan(0);
    expect(pairs.length).toBeLessThan(states.length * 0.08);
    expect(pairs.every((s) => alliesOf(s, BIG).join() === String(SMALL))).toBe(true);
    expect(overSeeds(board({}, 59)).events).toEqual([]);
  });

  test('never with the player, a full country or a vassal of another', () => {
    const player = board({}, 10);
    changeOpinion(player.w, player.s, ME, BIG, 90);
    expect(overSeeds(player).events).toEqual([]);
    const full = board({ alliances: ['small-far', 'small-me'] });
    expect(overSeeds(full).events.filter(({ type }) => type === 'allied')).toEqual([]);
    expect(overSeeds(board({ vassals: ['far-small'] })).events).toEqual([]);
  });

  test('nobody allies with an enemy of its friends', () => {
    expect(overSeeds(board({ wars: ['far-small'], alliances: ['big-far'] })).events.filter(({ type }) => type === 'allied')).toEqual([]);
    expect(overSeeds(board({ wars: ['me-big'], alliances: ['small-me'] })).events.filter(({ type }) => type === 'allied')).toEqual([]);
  });
});

describe('vassals', () => {
  test('a weaker ally is asked to become a vassal', () => {
    const { events, states } = overSeeds(board({ alliances: ['big-small'] }, 30));
    expect(kinds(events)).toEqual(['sworn', 'vassalRefused']);
    expect(events.length).toBeGreaterThan(states.length * 0.05);
    expect(events.length).toBeLessThan(states.length * 0.16);
    expect(states.every((s) => lordOf(s, BIG) === null)).toBe(true);
  });

  test('not while it is at war, and never the player', () => {
    expect(overSeeds(board({ alliances: ['big-small'], wars: ['small-far'] }, 30)).events).toEqual([]);
    expect(overSeeds(board({ alliances: ['big-me'] }, 30)).events).toEqual([]);
  });

  test('a vassal makes no plans of its own', () => {
    const game = board({ vassals: ['big-small'], money: { small: 1_000_000 } }, 30);
    changeOpinion(game.w, game.s, SMALL, FAR, 80);
    changeOpinion(game.w, game.s, SMALL, CHIEF, 80);
    const { events, states } = overSeeds(game);
    expect([events, states.some((s) => s.alliances.length > 0 || s.annexations.length > 0)]).toEqual([[], false]);
  });
});

describe('buying countries', () => {
  /** With exactly what it takes to buy the vassal, and `more` on top. */
  const rich = (more: number, setup: Partial<Setup> = {}) => {
    const game = board({ vassals: ['big-small'], people: { a: 90_000 }, ...setup });
    const { total } = annexOffer(game.w, game.s, BIG, SMALL);
    game.s.factions[BIG]!.money = total + 2 * (wagesOf(game.w, game.s)[BIG] ?? 0) + more;
    return game;
  };
  const bought = (game: TestGame) => court(game.w, game.s).filter(({ type }) => type === 'annexStarted');

  test('it buys only what it can pay to the end', () => {
    expect(bought(rich(0))).toEqual([{ type: 'annexStarted', by: BIG, of: SMALL }]);
    expect(bought(rich(-1))).toEqual([]);
    expect(bought(rich(0, { wars: ['big-far'] }))).toEqual([]);
  });

  test('one whose income does not feed its army needs more', () => {
    const poor = { people: { a: 10_000 } };
    expect(bought(rich(1000, poor))).toEqual([]);
    expect(bought(rich(8 * 700, poor))).toHaveLength(1);
  });

  test('nothing is worked out for those who cannot pay', () => {
    const game = rich(0);
    game.s.factions[BIG]!.money = 100;
    let asked = 0;
    const relations = { ...game.w.rules.relations, annexPrice: (...args: Parameters<typeof game.w.rules.relations.annexPrice>) => { asked++; return game.w.rules.relations.annexPrice(...args); } };
    court({ ...game.w, rules: { ...game.w.rules, relations } }, game.s);
    expect(asked).toBe(0);
  });

  test('one at a time', () => {
    const game = rich(1_000_000);
    changeOpinion(game.w, game.s, BIG, CHIEF, 60);
    expect(bought(game)).toHaveLength(1);
    expect(bought(game)).toEqual([]);
  });

  test('money it owes is not spent on anything else', () => {
    const game = rich(0);
    court(game.w, game.s);
    const owed = owedBy(game.s, BIG);
    expect(owed).toBeGreaterThan(0);
    expect([spendable(game.s, BIG), purses(game.w, game.s)[BIG]?.money]).toEqual(Array(2).fill(game.s.factions[BIG]!.money - owed));
    let { s } = game;
    const events: TurnEvent[] = [];
    for (let turn = 0; turn < 8; turn++) {
      const result = runTurn(game.w, s);
      s = result.state;
      events.push(...result.events);
    }
    expect(events.filter(({ type }) => type === 'annexStopped' || type === 'annexed').map(({ type }) => type)).toEqual(['annexed']);
    game.s.factions[BIG]!.money = 1;
    expect(spendable(game.s, BIG)).toBe(0);
  });

  test('it befriends vassals and small chieftains next door', () => {
    const game = board({ vassals: ['big-small'] }, 59);
    const wanted = () => courted(game.w, game.s, BIG);
    expect([wanted(), courted(game.w, game.s, FAR)]).toEqual([[SMALL, CHIEF], []]);
    changeOpinion(game.w, game.s, BIG, SMALL, 1);
    expect(wanted()).toEqual([CHIEF]);
    game.s.annexations = [{ by: FAR, of: CHIEF, left: 3, perTurn: 1 }];
    expect(wanted()).toEqual([]);
    game.s.annexations = [];
    game.corps('chief', 'h', 60_000);
    expect(wanted()).toEqual([]);
  });

  test('and works on it', () => {
    const game = board({ vassals: ['big-small'] }, 10);
    const targets = new Set(Array.from({ length: 400 }, (_, seed) => {
      const s = { ...structuredClone(game.s), random: seed * 7919 };
      game.w.rules.ai.diplomacy(game.w, s);
      return s.efforts.filter(({ from, kind }) => from === BIG && kind === 'improve').map(({ to }) => to);
    }).flat());
    expect(targets).toContain(SMALL);
    expect(targets).toContain(CHIEF);
  });
});
