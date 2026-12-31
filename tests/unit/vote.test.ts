import { describe, expect, test } from 'vitest';
import { lordOf } from '../../src/core/diplomacy.ts';
import { changeOpinion } from '../../src/core/relations.ts';
import type { SupportReason } from '../../src/core/rules.ts';
import { menOf, type GameState, type TurnEvent } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { holdVotes } from '../../src/core/vote.ts';
import { applyCommand } from '../../src/core/commands.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

const [ME, VASSAL] = [0, 1];
/** My vassal has its capital, a plain province and one in the mountains whose people are of another culture. */
const board = (opinion = 70, more: Partial<Setup> = {}): TestGame => {
  const game = testGame({
    links: 'home-cap cap-plain plain-high', factions: { me: 'home', vassal: 'cap plain high' }, vassals: ['me-vassal'],
    people: { cap: 30_000, plain: 10_000, high: 5000 }, cultures: { high: { other: 1 } }, ...more,
  });
  game.s.turn = 10;
  changeOpinion(game.w, game.s, ME, VASSAL, opinion - 10);
  return game;
};
const support = ({ w, s, p }: TestGame, province = 'plain') => w.rules.relations.support(w, s, ME, VASSAL, p(province));
const lineOf = (game: TestGame, reason: SupportReason, province = 'plain') => support(game, province).reasons.find((one) => one.reason === reason)?.value;

describe('how far a province is for joining', () => {
  test('friendliness, culture, content, people and the capital', () => {
    const game = board();
    expect(['plain', 'cap', 'high'].map((province) => support(game, province).percent)).toEqual([77, 55, 48]);
    expect(support(game, 'cap').reasons).toEqual([
      { reason: 'base', value: 50 }, { reason: 'opinion', value: 5 }, { reason: 'culture', value: 15 }, { reason: 'stability', value: 10 }, { reason: 'people', value: -10 }, { reason: 'capital', value: -15 },
    ]);
  });

  test('every part has its limits', () => {
    expect([60, 100, 20].map((opinion) => lineOf(board(opinion), 'opinion'))).toEqual([0, 20, 0]);
    expect([45_000, 90_000].map((plain) => lineOf(board(70, { people: { plain } }), 'people'))).toEqual([-15, -15]);
    expect(lineOf(board(70, { cultures: { plain: { one: 0.8, other: 0.2 } } }), 'culture')).toBeCloseTo(9, 9);
    const game = board();
    game.s.stability[game.p('plain')] = 50;
    expect(lineOf(game, 'stability')).toBe(-10);
    game.s.cultures[game.p('plain')] = {};
    expect(lineOf(game, 'culture')).toBe(0);
    expect(lineOf(game, 'capital')).toBeUndefined();
  });

  test('it stays between 0 and 100', () => {
    const game = board(100, { people: { plain: 0 } });
    expect(support(game).percent).toBe(95);
    game.w.bundle.balance.vote.base = 90;
    expect(support(game).percent).toBe(100);
    game.w.bundle.balance.vote.base = -90;
    expect(support(game).percent).toBe(0);
  });

  test('religion counts only in campaigns that tell of it', () => {
    const game = board();
    expect(lineOf(game, 'religion')).toBeUndefined();
    const { campaign } = game.w.bundle;
    campaign.religions = [{ id: 'sun', name: 'Sun' }, { id: 'moon', name: 'Moon' }];
    campaign.provinceReligions = { home: 'sun', cap: 'sun', plain: 'moon', high: { sun: 0.25, moon: 0.75 } };
    for (const faction of campaign.factions) faction.religion = 'sun';
    expect(['cap', 'plain', 'high'].map((province) => lineOf(game, 'religion', province))).toEqual([10, -10, -5]);
    // Whoever is not in the campaign believes what its capital does.
    game.s.factions[ME]!.id = 'rebels-1';
    campaign.provinceReligions['home'] = { sun: 0.4, moon: 0.6 };
    expect(lineOf(game, 'religion')).toBe(10);
  });
});

describe('the vote', () => {
  const PRICE = 1800;
  /** Everything is paid for the given provinces, and the vote is due. */
  const due = (ids = ['cap', 'plain', 'high'], opinion = 70, more: Partial<Setup> = {}): TestGame => {
    const game = board(opinion, more);
    game.s.annexations = [{ by: ME, of: VASSAL, left: 0, perTurn: 360, prices: Object.fromEntries(ids.map((id) => [game.p(id), PRICE])) }];
    game.s.consents = [{ by: ME, of: VASSAL }];
    game.corps('me', 'home', 60_000);
    return game;
  };
  const vote = (game: TestGame) => holdVotes(game.w, game.s);
  const holders = ({ s, p }: TestGame, state: GameState = s) => ['home', 'cap', 'plain', 'high'].map((id) => (state.owner[p(id)] ?? 0) - 1);

  test('who is for it joins, who is against it stays with the vassal, and nobody gives money back', () => {
    const game = due(['plain', 'high']);
    const { s, p, corps } = game;
    const troops = corps('vassal', 'plain', 3000);
    s.stability[p('plain')] = 90;
    const money = s.factions.map((one) => one.money);
    expect(vote(game)).toEqual([{ type: 'voted', by: ME, of: VASSAL, joined: [p('plain')], against: [p('high')], percents: [73] }]);
    expect([holders(game), s.stability[p('plain')], s.annexations]).toEqual([[ME, VASSAL, ME, VASSAL], 100, []]);
    expect(s.history.changes).toEqual([{ turn: 10, province: p('plain'), owner: ME + 1, how: 'joined' }]);
    expect(s.factions.map((one) => one.money)).toEqual(money);
    expect([lordOf(s, VASSAL), troops.faction, menOf(troops), s.factions[VASSAL]!.alive]).toEqual([ME, VASSAL, 3000, true]);
    expect(s.consents).toEqual([{ by: ME, of: VASSAL }]);
  });

  test('half is not enough, one percent more is, as things stand on that day', () => {
    const holder = (stability: number) => { const game = due(['plain']); game.s.stability[game.p('plain')] = stability; vote(game); return holders(game)[2]; };
    const at = (stability: number) => { const game = board(); game.s.stability[game.p('plain')] = stability; return support(game).percent; };
    expect([at(34), at(36)]).toEqual([50, 51]);
    expect([holder(34), holder(36)]).toEqual([VASSAL, ME]);
  });

  test('it tells how many were for it, in the order of those that joined', () => {
    const game = due(['cap', 'plain', 'high']);
    game.s.stability[game.p('cap')] = 90;
    expect(['cap', 'plain', 'high'].map((id) => support(game, id).percent)).toEqual([51, 77, 48]);
    expect(vote(game)[0]).toEqual({ type: 'voted', by: ME, of: VASSAL, joined: [game.p('cap'), game.p('plain')], against: [game.p('high')], percents: [51, 77] });
  });

  test('a country that loses its capital gets the best province that is left', () => {
    const game = due(['cap', 'high'], 80, { buildings: { high: ['market', 'farm'] } });
    game.s.cultures[game.p('high')] = { other: 1 };
    game.s.people[game.p('high')] = 40_000;
    vote(game);
    expect(holders(game)).toEqual([ME, ME, VASSAL, VASSAL]);
    expect(game.s.factions[VASSAL]!.capital).toBe(game.p('high'));
  });

  test('when all of them join, the country is gone and its corps are mine', () => {
    const game = due(undefined, 90);
    const { s, p } = game;
    game.corps('vassal', 'plain', 3000);
    const all = ['cap', 'plain', 'high'].map(p);
    // As they stood before the first of them joined.
    const percents = all.map((province) => game.w.rules.relations.support(game.w, s, ME, VASSAL, province).percent);
    expect(vote(game)).toEqual([{ type: 'voted', by: ME, of: VASSAL, joined: all, against: [], percents }, { type: 'annexed', by: ME, of: VASSAL, provinces: all, men: 3000 }]);
    expect([s.factions[VASSAL]!.alive, s.corps.map(({ faction }) => faction), s.consents]).toEqual([false, [ME, ME], []]);
  });

  test('land that belongs to somebody else by now is left alone', () => {
    const game = due(['cap', 'plain'], 80, { factions: { me: 'home', vassal: 'cap plain high', rebels: '' } });
    game.s.owner[game.p('plain')] = 3;
    const { percent } = support(game, 'cap');
    expect(vote(game)).toEqual([{ type: 'voted', by: ME, of: VASSAL, joined: [game.p('cap')], against: [], percents: [percent] }]);
    expect(holders(game)).toEqual([ME, ME, 2, VASSAL]);
    const none = due(['plain'], 80, { factions: { me: 'home', vassal: 'cap plain high', rebels: '' } });
    none.s.owner[none.p('plain')] = 3;
    expect(vote(none)).toEqual([{ type: 'annexStopped', by: ME, of: VASSAL, why: 'lost' }]);
  });

  test('a war of their own puts it off, and nothing more is paid', () => {
    const game = due(['plain'], 70, { links: 'home-cap cap-plain plain-high high-far', factions: { me: 'home', vassal: 'cap plain high', rebels: 'far' }, wars: ['rebels-vassal'] });
    const about = (events: TurnEvent[]) => events.filter(({ type }) => type === 'voted' || type.startsWith('annex'));
    const first = runTurn(game.w, game.s);
    expect([about(first.events), first.state.annexations[0]?.left]).toEqual([[], 0]);
    first.state.wars = [];
    const plain = runTurn(game.w, { ...first.state, annexations: [] }).state;
    const second = runTurn(game.w, first.state);
    expect(about(second.events)).toMatchObject([{ type: 'voted', joined: [game.p('plain')] }]);
    expect(second.state.factions[ME]!.money).toBeGreaterThanOrEqual(plain.factions[ME]!.money);
  });

  test('voting again takes a ticket and five turns more, but no question', () => {
    const game = due(['plain', 'high'], 70, { tickets: { me: 2 } });
    vote(game);
    const events: TurnEvent[] = [];
    for (let seed = 0; seed < 40; seed++) {
      const again = applyCommand(game.w, { ...game.s, random: seed * 7919 }, { type: 'annex', of: VASSAL, provinces: [game.p('high')] });
      expect([again.problem, again.events, again.state.factions[ME]!.tickets]).toEqual([null, [{ type: 'annexStarted', by: ME, of: VASSAL }], 1]);
    }
    let { state } = applyCommand(game.w, game.s, { type: 'annex', of: VASSAL, provinces: [game.p('high')] });
    for (let turn = 10; turn < 15; turn++) {
      expect(events.filter(({ type }) => type === 'voted')).toEqual([]);
      const result = runTurn(game.w, state);
      state = result.state;
      events.push(...result.events);
    }
    expect(events.filter(({ type }) => type === 'voted')).toHaveLength(1);
  });

  test('corps of a chieftain go to what it has left', () => {
    const game = testGame({ links: 'home-seat seat-hut', factions: { me: 'home', chief: 'seat hut' }, chieftains: ['chief'], people: { hut: 5000, seat: 45_000 }, cultures: { seat: { other: 1 } } });
    changeOpinion(game.w, game.s, ME, 1, 50);
    const { p } = game;
    const troops = game.corps('chief', 'hut', 700);
    game.corps('me', 'home', 60_000);
    game.s.annexations = [{ by: ME, of: 1, left: 0, perTurn: 5, prices: { [p('seat')]: 20, [p('hut')]: 5 } }];
    const { state, events } = runTurn(game.w, game.s);
    expect(events).toContainEqual({ type: 'voted', by: ME, of: 1, joined: [p('hut')], against: [p('seat')], percents: [expect.any(Number)] });
    expect(state.corps.find(({ id }) => id === troops.id)).toMatchObject({ faction: 1, at: p('seat') });
  });
});

test('winning people over gets dearer with every point, all provinces of one vote together', () => {
  const { w } = board();
  const price = (bought: number, points: number) => w.rules.relations.persuadePrice(w, 1800, bought, points);
  expect([price(0, 8), price(8, 8), price(16, 8), price(0, 3), price(5, 0)]).toEqual([1440, 2520, 3600, 540, 0]);
  expect(w.rules.relations.persuadePrice(w, 333, 0, 1)).toBe(34);
});

test('a country rather agrees to being bought the more it likes the buyer', () => {
  const chance = (opinion: number) => { const { w, s } = board(opinion); return Number(w.rules.relations.agreeChance(w, s, ME, VASSAL).toFixed(6)); };
  expect([60, 80, 100].map(chance)).toEqual([0.5, 0.7, 0.9]);
  const { w, s } = board(100);
  w.bundle.balance.boons.friend = { kind: 'pact', value: 0.2, buildings: [] };
  s.boons = ['friend'];
  expect(w.rules.relations.agreeChance(w, s, ME, VASSAL)).toBe(0.9);
  changeOpinion(w, s, ME, VASSAL, -40);
  expect(w.rules.relations.agreeChance(w, s, ME, VASSAL)).toBeCloseTo(0.7, 9);
});
