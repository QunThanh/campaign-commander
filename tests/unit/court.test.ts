import { expect, describe, test } from 'vitest';
import { annexOffer } from '../../src/core/annex.ts';
import { pledgedBy } from '../../src/core/pledges.ts';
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
    full.w.bundle.balance.maxAllies = 2;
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
    const { total } = annexOffer(game.w, game.s, BIG, SMALL, ['c', 'd'].map(game.p));
    game.s.factions[BIG]!.money = total + 2 * (wagesOf(game.w, game.s)[BIG] ?? 0) + more;
    return game;
  };
  const bought = (game: TestGame) => court(game.w, game.s).filter(({ type }) => type === 'annexStarted');

  test('it buys only what it can pay to the end', () => {
    expect(bought(rich(0))).toEqual([{ type: 'annexStarted', by: BIG, of: SMALL }]);
    expect(bought(rich(-1))).toEqual([]);
    expect(bought(rich(0, { wars: ['big-far'] }))).toEqual([]);
  });

  test('a price that was agreed on counts, however strong the country has become', () => {
    const game = rich(0);
    game.s.consents = [{ by: BIG, of: SMALL, prices: { [game.p('c')]: 100, [game.p('d')]: 100 } }];
    game.s.factions[BIG]!.money = 200 + 2 * (wagesOf(game.w, game.s)[BIG] ?? 0);
    expect(bought(game)).toHaveLength(1);
  });

  test('one whose income does not feed its army needs more', () => {
    const poor = { people: { a: 10_000 } };
    expect(bought(rich(1000, poor))).toEqual([]);
    expect(bought(rich(5 * 700, poor))).toHaveLength(1);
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
    expect([spendable(game.w, game.s, BIG), purses(game.w, game.s)[BIG]?.money]).toEqual(Array(2).fill(game.s.factions[BIG]!.money - owed));
    let { s } = game;
    const events: TurnEvent[] = [];
    for (let turn = 0; turn < 5; turn++) {
      const result = runTurn(game.w, s);
      s = result.state;
      events.push(...result.events);
    }
    expect(events.filter(({ type }) => type === 'annexStopped' || type === 'annexed').map(({ type }) => type)).toEqual(['annexed']);
    game.s.factions[BIG]!.money = 1;
    expect(spendable(game.w, game.s, BIG)).toBe(0);
  });

  test('it befriends vassals and small chieftains next door', () => {
    const game = board({ vassals: ['big-small'] }, 59);
    const wanted = () => courted(game.w, game.s, BIG);
    expect([wanted(), courted(game.w, game.s, FAR)]).toEqual([[SMALL, CHIEF], []]);
    changeOpinion(game.w, game.s, BIG, SMALL, 1);
    expect(wanted()).toEqual([CHIEF]);
    game.s.annexations = [{ by: FAR, of: CHIEF, left: 3, perTurn: 1, prices: {} }];
    expect(wanted()).toEqual([]);
    game.s.annexations = [];
    game.corps('chief', 'h', 60_000);
    expect(wanted()).toEqual([]);
  });

  test('it does not pay for a vote it is sure to lose, and makes better friends first', () => {
    /** Every province of the vassal says yes with this many percent. */
    const asked = (percent: number, more = 0, buildable: string[] = []) => {
      const game = rich(more);
      game.w.bundle.balance.buildable = buildable;
      game.w.rules = { ...game.w.rules, relations: { ...game.w.rules.relations, support: () => ({ percent, reasons: [] }) } };
      // Asked first: a country that is being bought is not courted any more.
      const isCourted = courted(game.w, game.s, BIG).includes(SMALL);
      return [bought(game).length, isCourted];
    };
    expect([asked(51), asked(50)]).toEqual([[1, false], [0, true]]);
    // Something to promise, or money to add, will do as well, as far as it can be paid.
    expect([asked(20, 10_000, ['market']), asked(20, 0, ['market'])]).toEqual([[1, true], [0, true]]);
    expect([asked(45, 1_000_000), asked(45, 1), asked(20, 1_000_000)]).toEqual([[1, true], [0, true], [0, true]]);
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

describe('tickets', () => {
  const spends = (events: TurnEvent[], states: GameState[]) => events.length + states.reduce((sum, s) => sum + s.efforts.length + s.annexations.length + s.alliances.length, 0);

  test('without one a lord begins nothing', () => {
    const none = { tickets: { big: 0, small: 0, far: 0 } };
    const willing = [board(none), board({ ...none, alliances: ['big-small'] }, 30), board({ ...none, vassals: ['big-small'], people: { a: 90_000 }, money: { big: 1_000_000 } })];
    for (const game of willing) {
      const before = spends([], [game.s]);
      const states = Array.from({ length: 200 }, (_, seed) => ({ ...structuredClone(game.s), random: seed * 7919 }));
      const events = states.flatMap((s) => game.w.rules.ai.diplomacy(game.w, s));
      expect(spends(events, states)).toBe(before * states.length);
    }
  });

  test('the last one is kept for more important things than feelings', () => {
    const efforts = (tickets: number) => {
      const game = board({ vassals: ['big-small'], tickets: { big: tickets, small: 0, far: 0 } }, 10);
      return Array.from({ length: 300 }, (_, seed) => {
        const s = { ...structuredClone(game.s), random: seed * 7919 };
        game.w.rules.ai.diplomacy(game.w, s);
        return s.efforts.length;
      });
    };
    expect(Math.max(...efforts(1))).toBe(0);
    expect(Math.max(...efforts(2))).toBe(1);
    expect(Math.max(...efforts(3))).toBe(2);
  });

  test('a refused alliance costs one as well, and is not asked for again at once', () => {
    const { states } = overSeeds(board({ tickets: { big: 1, small: 1, far: 0 } }));
    const asked = states.filter((s) => (s.factions[BIG]?.tickets ?? 0) + (s.factions[SMALL]?.tickets ?? 0) < 2);
    const refused = asked.filter((s) => s.alliances.length === 0);
    expect(refused.length).toBeGreaterThan(0);
    expect(refused.every((s) => s.refusals.length > 0 && s.refusals.every(({ until }) => until === 15))).toBe(true);
  });
});

describe('provinces that said no', () => {
  /** On the day after the vote; `spare` is what the lord has on top of two turns of wages. */
  const voted = (spare: number, open: { id: string; percent: number; price: number; wishes: string[] }[] = [{ id: 'd', percent: 43, price: 1800, wishes: ['market', 'city'] }], more: Partial<Setup> = {}): TestGame => {
    const game = board({ vassals: ['big-small'], people: { a: 90_000 }, ...more });
    const { w, s, p } = game;
    w.bundle.balance.buildable = ['market', 'city', 'farm', 'barracks'];
    s.consents = [{ by: BIG, of: SMALL }];
    s.ballots = [{ by: BIG, of: SMALL, bought: 0, open: open.map(({ id, ...one }) => ({ province: p(id), ...one })) }];
    s.factions[BIG]!.money = 2 * (wagesOf(w, s)[BIG] ?? 0) + spare;
    return game;
  };
  const answered = (game: TestGame) => game.w.rules.ai.answerVotes(game.w, game.s).flatMap((event) => (event.type === 'persuaded' ? [[event.province, event.how]] : []));

  test('it promises what it can pay for, else pays more, else leaves it', () => {
    const game = voted(3200);
    expect(answered(game)).toEqual([[game.p('d'), 'pledged']]);
    expect([game.s.owner[game.p('d')], game.s.pledges[game.p('d')]?.wishes, pledgedBy(game.w, game.s, BIG)]).toEqual([BIG + 1, ['market', 'city'], 3200]);
    const poorer = voted(3199);
    const before = poorer.s.factions[BIG]!.money;
    expect([answered(poorer), before - poorer.s.factions[BIG]!.money]).toEqual([[[poorer.p('d'), 'paid']], 1440]);
    expect(answered(voted(1440))).toHaveLength(1);
    expect(answered(voted(1439))).toEqual([]);
    // Too many are against it for money, and there is nothing to build.
    expect(answered(voted(1_000_000, [{ id: 'd', percent: 30, price: 1800, wishes: [] }]))).toEqual([]);
  });

  test('the cheaper one comes first', () => {
    const open = (c: number, d: number) => [{ id: 'c', percent: 43, price: c, wishes: ['farm'] }, { id: 'd', percent: 43, price: d, wishes: ['farm'] }];
    const first = (c: number, d: number) => { const game = voted(800, open(c, d)); return [answered(game), game.p('c'), game.p('d')]; };
    const [dearC, , d] = first(9000, 5000);
    expect(dearC).toEqual([[d, 'pledged']]);
    const [dearD, c] = first(5000, 9000);
    expect(dearD).toEqual([[c, 'pledged']]);
  });

  test('the vote of the player is left to the player', () => {
    const game = board({ factions: { me: 'me', big: 'a b', small: 'c d', chief: 'h', far: 'e f' }, vassals: ['me-small'], links: 'me-c c-d d-a a-b b-h b-e e-f' });
    const { w, s, p } = game;
    s.factions[ME]!.money = 1_000_000;
    s.ballots = [{ by: ME, of: SMALL, bought: 0, open: [{ province: p('d'), percent: 43, price: 1800, wishes: ['market'] }] }];
    expect(w.rules.ai.answerVotes(w, s)).toEqual([]);
    expect(s.ballots[0]?.open).toHaveLength(1);
  });

  test('money for a promise is kept, and the promised building comes before all others', () => {
    const game = voted(3200);
    answered(game);
    const d = game.p('d');
    const { money } = game.s.factions[BIG]!;
    expect(spendable(game.w, game.s, BIG)).toBe(money - 3200);
    const { state } = runTurn(game.w, game.s);
    expect([state.works[d]?.building, pledgedBy(game.w, state, BIG)]).toEqual(['market', 2000]);
    expect(state.factions[BIG]!.money).toBeGreaterThanOrEqual(2000);
  });

  test('a promise is kept in a country with a steady income', () => {
    const game = voted(3200);
    answered(game);
    let { s } = game;
    const events: TurnEvent[] = [];
    for (let turn = 0; turn < 40 && !s.outcome; turn++) {
      const result = runTurn(game.w, s);
      s = result.state;
      events.push(...result.events);
    }
    expect(events.filter(({ type }) => type === 'pledgeKept').length).toBeGreaterThan(0);
    expect(events.filter(({ type }) => type === 'pledgeBroken')).toEqual([]);
  });

  test('those left are asked again without asking the country, when there is a ticket and the money', () => {
    const again = (more: Partial<Setup> = {}, money = 1_000_000) => {
      const game = voted(0, undefined, more);
      game.s.factions[BIG]!.money = money;
      let asked = 0;
      const relations = { ...game.w.rules.relations, agreeChance: () => { asked++; return 0; } };
      const events = court({ ...game.w, rules: { ...game.w.rules, relations } }, game.s).filter(({ type }) => type.startsWith('annex'));
      return [asked, events.map(({ type }) => type)];
    };
    expect(again()).toEqual([0, ['annexStarted']]);
    expect(again({ tickets: { big: 0 } })).toEqual([0, []]);
    expect(again({}, 100)).toEqual([0, []]);
  });

  test('the same game always goes the same way', () => {
    const game = voted(3200);
    const run = () => { let { s } = game; for (let turn = 0; turn < 10; turn++) s = runTurn(game.w, s).state; return s; };
    expect(run()).toEqual(run());
  });
});
