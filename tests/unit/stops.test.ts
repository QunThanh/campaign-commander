import { describe, expect, test } from 'vitest';
import { applyCommand } from '../../src/core/commands.ts';
import { menOf, type GameState, type Parley, type TurnEvent } from '../../src/core/state.ts';
import { stopReasons } from '../../src/ui/clock.ts';
import { answersTo, gatherStops, isFromState, needsAnswer, OPTIONAL_SCENES, SCENES, stopActs, wantedStops, type SceneId, type Stop } from '../../src/ui/stops.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

/** 0 me, 1 foe, 2 third. Provinces: home 0, field 1, edge 2, near 3, far 4, isle 5. */
const board = (more: Partial<Setup> = {}) => testGame({
  links: 'home-field field-edge edge-near near-far far-isle', factions: { me: 'home field edge', foe: 'near far', third: 'isle' }, wars: ['me-foe'], ...more,
});
const fight = (more: Partial<Extract<TurnEvent, { type: 'assault' }>> = {}): TurnEvent =>
  ({ type: 'assault', province: 2, attacker: 1, defender: 0, factions: [0, 1], won: false, attackersLost: 100, defendersLost: 50, wall: 0, joint: 0, landed: false, ...more });
const scenesOf = (s: GameState, events: TurnEvent[]) => gatherStops(s, events).map(({ scene, other }) => [scene, other]);
const only = (s: GameState, events: TurnEvent[]): Stop => {
  const [stop, ...others] = gatherStops(s, events);
  expect(others).toEqual([]);
  if (!stop) throw new Error('nothing to show');
  return stop;
};
/** Another owner of the war: the province is held by the foe but still belongs to the player. */
const occupy = ({ s }: TestGame, province: number) => { s.occupier[province] = 2; };

const EVENTS: [string, SceneId, number | null, TurnEvent][] = [
  ['warDeclared', 'war', 1, { type: 'warDeclared', by: 1, on: 0, just: false }],
  ['punished', 'punished', 1, { type: 'punished', faction: 0, leader: 1, helpers: [2] }],
  ['tyrannyWarning', 'tyranny', null, { type: 'tyrannyWarning', faction: 0 }],
  ['becameEnemy', 'war', 2, { type: 'becameEnemy', faction: 2, ours: 0, theirs: 1 }],
  ['an attack that failed', 'held', 1, fight()],
  ['occupied', 'lost', 1, { type: 'occupied', province: 2, by: 1, from: 0 }],
  ['captured', 'lost', 1, { type: 'captured', province: 2, by: 1, from: 0 }],
  ['an attack that drove the player out', 'lost', 1, fight({ won: true })],
  ['destroyed', 'gone', null, { type: 'destroyed', corps: 9, faction: 0, province: 1 }],
  ['orderCancelled', 'back', null, { type: 'orderCancelled', corps: 1, faction: 0, province: 3 }],
  ['ceasefire', 'truce', 1, { type: 'ceasefire', sides: [0, 1], payer: null, money: 0 }],
  ['settled', 'truce', 1, { type: 'settled', by: 1, with: 0, take: [2], give: [], money: 0 }],
  ['peace', 'surrender', 1, { type: 'peace', winner: 1, loser: 0, provinces: [2], men: 0, money: 0 }],
  ['allianceEnded', 'apart', 2, { type: 'allianceEnded', sides: [0, 2], by: 2 }],
  ['annexStopped', 'apart', 2, { type: 'annexStopped', by: 0, of: 2, why: 'money' }],
  ['unrest', 'riot', null, { type: 'unrest', provinces: [1], to: 'riot' }],
  ['riot', 'riot', null, { type: 'riot', province: 1 }],
  ['seceded', 'seceded', 2, { type: 'seceded', province: 2, faction: 2, from: [0], provinces: [2] }],
  ['vassalRestless', 'vassal', 2, { type: 'vassalRestless', lord: 0, vassal: 2, why: 'cold', left: 4, isWarning: true }],
  ['vassalLeft', 'vassal', 2, { type: 'vassalLeft', lord: 0, vassal: 2, why: 'cold' }],
  ['indebted', 'debt', null, { type: 'indebted', faction: 0, turns: 1, limit: 5 }],
  ['bankrupt', 'deserted', null, { type: 'bankrupt', faction: 0 }],
  ['deserted', 'deserted', null, { type: 'deserted', faction: 0, men: 300 }],
  ['voted', 'vote', 2, { type: 'voted', by: 0, of: 2, joined: [5], against: [], percents: [60] }],
  ['pledgeDue', 'pledge', null, { type: 'pledgeDue', province: 1, left: 3 }],
  ['pledgeBroken', 'pledge', null, { type: 'pledgeBroken', province: 1, by: 0 }],
  ['allied', 'allied', 2, { type: 'allied', by: 0, with: 2, accepted: true }],
  ['joinedWar', 'called', 1, { type: 'joinedWar', faction: 2, by: 0, on: 1 }],
  ['callRefused', 'called', 1, { type: 'callRefused', faction: 2, by: 0, on: 1 }],
  ['sworn', 'sworn', 2, { type: 'sworn', lord: 0, vassal: 2, isForced: false, left: [] }],
];
test.each(EVENTS)('%s gives the scene %s', (_, scene, other, event) => {
  const { s, corps } = board();
  corps('me', 'field', 1000);
  expect(scenesOf(s, [event])).toEqual([[scene, other]]);
});

test('several events of one kind from one country are one pop-up, from two countries two', () => {
  const { s } = board();
  const events: TurnEvent[] = [{ type: 'occupied', province: 1, by: 1, from: 0 }, { type: 'occupied', province: 2, by: 2, from: 0 }, { type: 'occupied', province: 0, by: 1, from: 0 }];
  const stops = gatherStops(s, events);
  expect(stops.map(({ other, events: told }) => [other, told.length])).toEqual([[1, 2], [2, 1]]);
});

test('a province that was lost is told once, not as a fight and a loss', () => {
  const { s } = board();
  const taken: TurnEvent[] = [fight({ won: true, attacker: 2, defendersLost: 700 }), { type: 'occupied', province: 2, by: 1, from: 0 }];
  // Whoever holds it now is the one to talk to, even when somebody else led the attack.
  expect(only(s, taken)).toEqual({ scene: 'lost', other: 1, events: taken });
});

test('they come in the order of SCENES, offers first', () => {
  const { s } = board();
  s.peaceOffers = [{ from: 1, terms: null }];
  const events: TurnEvent[] = [{ type: 'deserted', faction: 0, men: 1 }, { type: 'indebted', faction: 0, turns: 1, limit: 5 }, { type: 'riot', province: 1 }, { type: 'warDeclared', by: 2, on: 0, just: true }, { type: 'occupied', province: 2, by: 1, from: 0 }];
  const scenes = gatherStops(s, events).map(({ scene }) => scene);
  expect(scenes).toEqual(['offer', 'lost', 'war', 'riot', 'debt', 'deserted']);
  expect(scenes).toEqual(SCENES.filter((scene) => scenes.includes(scene)));
});

test('an offer is there without any event, and gone once it is answered', () => {
  const { w, s } = board();
  s.peaceOffers = [{ from: 1, terms: null }];
  const stop = only(s, []);
  expect([stop.scene, stop.other, needsAnswer(stop)]).toEqual(['offer', 1, true]);
  const { state } = applyCommand(w, s, { type: 'answerCeasefire', from: 1, accept: false });
  expect(gatherStops(state, [])).toEqual([]);
  // The event of the turn that brought the offer does not tell it twice.
  expect(scenesOf(s, [{ type: 'ceasefireOffered', by: 1, to: 0, refused: false, terms: null }])).toEqual([['offer', 1]]);
});

test('gameOver gives no pop-up', () => {
  const { s } = board();
  s.peaceOffers = [{ from: 1, terms: null }];
  s.outcome = 'lost';
  expect(gatherStops(s, [{ type: 'occupied', province: 2, by: 1, from: 0 }, { type: 'gameOver', outcome: 'lost' }])).toEqual([]);
});

test('who beat a corps is known from the fight right before, and from nothing else', () => {
  const { s, corps } = board();
  const [one, engines] = [corps('me', 'field', 1000), corps('me', 'home', 1000, { engines: 2 })];
  const clash: TurnEvent = { type: 'clash', province: 3, winner: 1, loser: 0, factions: [0, 1], winnerLost: 1, loserLost: 1 };
  const cancelled = (id: number): TurnEvent => ({ type: 'orderCancelled', corps: id, faction: 0, province: 3 });
  const gone: TurnEvent = { type: 'destroyed', corps: 9, faction: 0, province: 3 };
  const told = (reasons: TurnEvent[], events: TurnEvent[]) => gatherStops(s, reasons, events).map(({ scene, other }) => [scene, other]);
  const back = cancelled(one.id);
  expect(told([gone, back], [clash, gone, back])).toEqual([['gone', 1], ['back', 1]]);
  expect(told([back], [back, clash])).toEqual([['back', null]]);
  expect(told([back], [clash, { type: 'marched', corps: 5, faction: 1, from: 3, to: 4 }, back])).toEqual([['back', null]]);
  // Engines may have given up firing at a wall right after somebody else was beaten.
  const wall = cancelled(engines.id);
  expect(told([wall], [clash, wall])).toEqual([['back', null]]);
  const flight: TurnEvent[] = [fight({ won: true }), { type: 'occupied', province: 2, by: 1, from: 0 }, back];
  expect(told([back], flight)).toEqual([['back', 1]]);
});

test('an order that a corps gave up is not told when the corps is gone', () => {
  const { s } = board();
  expect(gatherStops(s, [{ type: 'orderCancelled', corps: 77, faction: 0, province: 3 }])).toEqual([]);
});

const actsOf = (game: TestGame, events: TurnEvent[]) => stopActs(game.w, game.s, only(game.s, events));

test.each<[string, TurnEvent, string[]]>([
  ['war', { type: 'warDeclared', by: 1, on: 0, just: false }, ['goToBorder', 'guardBorder']],
  ['held', fight({ wall: 40 }), ['goTo', 'repair']],
  ['lost', { type: 'occupied', province: 2, by: 1, from: 0 }, ['retake', 'propose']],
  ['gone', { type: 'destroyed', corps: 9, faction: 0, province: 1 }, ['raise', 'army']],
  ['back', { type: 'orderCancelled', corps: 1, faction: 0, province: 3 }, ['reorder']],
  ['truce', { type: 'ceasefire', sides: [0, 2], payer: null, money: 0 }, ['improve', 'seeCountry']],
  ['surrender', { type: 'peace', winner: 2, loser: 0, provinces: [], men: 0, money: 0 }, ['seeOwn', 'raise']],
  ['apart', { type: 'allianceEnded', sides: [0, 2], by: 2 }, ['improve', 'seeCountry']],
  ['riot', { type: 'riot', province: 1 }, ['lowerTax', 'goTo']],
  ['seceded', { type: 'seceded', province: 5, faction: 2, from: [0], provinces: [5] }, ['goTo', 'seeCountry']],
  ['vassal', { type: 'vassalRestless', lord: 0, vassal: 2, why: 'cold', left: 4, isWarning: true }, ['improve', 'seeCountry']],
  ['debt', { type: 'indebted', faction: 0, turns: 1, limit: 5 }, ['tax', 'army']],
  ['deserted', { type: 'deserted', faction: 0, men: 300 }, ['tax', 'army']],
])('%s offers its two actions, and the first is the main one', (scene, event, ids) => {
  const game = board({ buildings: { edge: ['wall'] } });
  game.corps('me', 'field', 3000);
  game.corps('me', 'edge', 2000);
  game.s.wall[2] = 40;
  if (scene === 'lost') { occupy(game, 2); game.s.corps.pop(); }
  const acts = actsOf(game, [event]);
  expect(acts.map(({ id }) => id)).toEqual(ids);
  expect(acts.map(({ kind }) => kind)).toEqual(ids.map((_, i) => (i === 0 ? 'main' : undefined)));
});

test('an offer is answered at once, either way', () => {
  const { w, s } = board();
  s.peaceOffers = [{ from: 1, terms: null }];
  expect(stopActs(w, s, only(s, []))).toEqual([
    { id: 'accept', kind: 'main', deed: { type: 'command', commands: [{ type: 'answerCeasefire', from: 1, accept: true }] } },
    { id: 'refuse', kind: 'danger', deed: { type: 'command', commands: [{ type: 'answerCeasefire', from: 1, accept: false }] } },
  ]);
});

test('an act that the game would refuse is left out', () => {
  const game = board({ people: { home: 0, field: 0, edge: 0 } });
  const { s, corps } = game;
  occupy(game, 2);
  const lost: TurnEvent[] = [{ type: 'occupied', province: 2, by: 1, from: 0 }];
  // Nobody is there to take it back.
  expect(actsOf(game, lost).map(({ id }) => id)).toEqual(['propose']);
  // Neither engines nor those who are fighting can go.
  corps('me', 'field', 3000, { engines: 3 });
  corps('me', 'field', 3000, { engaged: true, order: { type: 'attack', to: 2 } });
  expect(actsOf(game, lost).map(({ id }) => id)).toEqual(['propose']);
  s.refusals = [{ sides: [0, 1], until: 9 }];
  expect(actsOf(game, lost)).toEqual([]);
  // Nobody left to call up.
  expect(actsOf(game, [{ type: 'destroyed', corps: 9, faction: 0, province: 1 }]).map(({ id }) => id)).toEqual(['army']);
  // The wall stands, or is being repaired already.
  expect(actsOf(game, [fight()]).map(({ id }) => id)).toEqual(['goTo']);
});

test('what can be bought in the end is not offered against somebody who is gone', () => {
  const game = board();
  const gone = game.s.factions[2];
  if (gone) gone.alive = false;
  expect(actsOf(game, [{ type: 'annexStopped', by: 0, of: 2, why: 'lost' }])).toEqual([]);
});

test('taking back is given to the corps that is there first, idle ones before others', () => {
  const game = board();
  occupy(game, 2);
  const lost: TurnEvent[] = [{ type: 'occupied', province: 2, by: 1, from: 0 }];
  const [busy, slow, quick] = [game.corps('me', 'field', 5000, { order: { type: 'defend' } }), game.corps('me', 'home', 3000, { resting: true }), game.corps('me', 'field', 1000)];
  const taker = () => actsOf(game, lost).find(({ id }) => id === 'retake')?.deed;
  const by = (id: number) => ({ type: 'command', commands: [{ type: 'order', corps: id, order: { type: 'attack', to: 2 } }] });
  expect(taker()).toEqual(by(quick.id));
  quick.order = { type: 'defend' };
  expect(taker()).toEqual(by(slow.id));
  slow.order = { type: 'defend' };
  // All have something to do: the first to arrive, and the stronger of two that arrive together.
  expect(menOf(busy)).toBeGreaterThan(menOf(quick));
  expect(taker()).toEqual(by(busy.id));
});

test('nobody is sent over the sea without being asked', () => {
  const game = testGame({ links: 'home edge-near', seas: 'bay', seaLinks: 'home-bay edge-bay', factions: { me: 'home edge', foe: 'near' }, wars: ['me-foe'], buildings: { home: ['port'] } });
  game.corps('me', 'home', 3000);
  game.s.occupier[game.p('edge')] = 2;
  expect(actsOf(game, [{ type: 'occupied', province: game.p('edge'), by: 1, from: 0 }]).map(({ id }) => id)).toEqual(['propose']);
});

test('the border that is guarded worst is shown, and only those without an order are told to guard', () => {
  const game = testGame({ links: 'home-near field-near', factions: { me: 'home field', foe: 'near' } });
  const { corps, p } = game;
  const [idle, busy] = [corps('me', 'home', 3000), corps('me', 'field', 500, { order: { type: 'attack', to: p('near') } })];
  const war: TurnEvent[] = [{ type: 'warDeclared', by: 1, on: 0, just: true }];
  expect(actsOf(game, war).map(({ deed }) => deed)).toEqual([
    { type: 'centre', province: p('field') }, { type: 'command', commands: [{ type: 'order', corps: idle.id, order: { type: 'defend' } }] },
  ]);
  idle.order = { type: 'defend' };
  expect([actsOf(game, war).length, busy.order?.type]).toEqual([1, 'attack']);
  // A country far away has no border to go to, only a panel.
  expect(actsOf(board(), [{ type: 'warDeclared', by: 2, on: 0, just: true }]).map(({ id }) => id)).toEqual(['seeCountry']);
});

test('at the lowest tax there is nothing to lower', () => {
  const game = board();
  const riot: TurnEvent[] = [{ type: 'unrest', provinces: [1, 2], to: 'riot' }];
  game.s.stability[2] = 40;
  const me = game.s.factions[0]!;
  expect(actsOf(game, riot).map(({ deed }) => deed)).toEqual([{ type: 'command', commands: [{ type: 'setTax', level: 'low' }] }, { type: 'centre', province: 2 }]);
  me.taxLevel = 'low';
  expect(actsOf(game, riot).map(({ id }) => id)).toEqual(['goTo']);
  // A level has to be kept for some turns.
  me.taxLevel = 'high';
  me.taxed = { level: 'high', turns: 1 };
  expect(actsOf(game, riot).map(({ id }) => id)).toEqual(['goTo']);
});

test('men are raised where most of them can be', () => {
  const game = board({ people: { home: 4000, field: 9000, edge: 2000 } });
  expect(actsOf(game, [{ type: 'destroyed', corps: 9, faction: 0, province: 1 }])[0]?.deed).toEqual({ type: 'raise', province: 1 });
  game.s.occupier[1] = 2;
  expect(actsOf(game, [{ type: 'destroyed', corps: 9, faction: 0, province: 1 }])[0]?.deed).toEqual({ type: 'raise', province: 0 });
});

test('a vote of the player that is still open is read from the state, that of somebody else is not', () => {
  const { s } = board();
  const open = [{ province: 5, percent: 43, price: 1800, wishes: ['tower'] }];
  s.ballots = [{ by: 0, of: 2, bought: 0, open }, { by: 1, of: 2, bought: 0, open }];
  const stops = gatherStops(s, []);
  expect(stops).toEqual([{ scene: 'vote', other: 2, events: [] }]);
  expect([wantedStops(stops, OPTIONAL_SCENES), stops.map(needsAnswer), stops.map(isFromState)]).toEqual([stops, [false], [true]]);
  expect(isFromState({ scene: 'vote', other: 2, events: [{ type: 'voted', by: 0, of: 2, joined: [5], against: [], percents: [60] }] })).toBe(false);
  s.ballots = s.ballots.slice(1);
  expect(gatherStops(s, [])).toEqual([]);
});

test('what was promised can be begun at once', () => {
  const game = board({ people: { field: 20_000 } });
  const due: TurnEvent[] = [{ type: 'pledgeDue', province: 1, left: 3 }];
  game.w.bundle.balance.buildable = ['city', 'wall'];
  game.s.pledges[1] = { wishes: ['city', 'wall'], left: 3 };
  game.s.buildings[1] = ['city'];
  expect(actsOf(game, due)).toEqual([
    { id: 'buildPledge', kind: 'main', deed: { type: 'command', commands: [{ type: 'build', province: 1, building: 'wall' }] } }, { id: 'goTo', deed: { type: 'centre', province: 1 } },
  ]);
  game.s.factions[0]!.money = 0;
  expect(actsOf(game, due).map(({ id }) => id)).toEqual(['goTo']);
});

test('all kinds can be switched off but those that wait for a word', () => {
  expect(OPTIONAL_SCENES).toEqual(SCENES.filter((scene) => !['offer', 'call', 'parley', 'vote'].includes(scene)));
  expect(OPTIONAL_SCENES).toHaveLength(20);
  expect(OPTIONAL_SCENES).toContain('tyranny');
});

test('a kind that is switched off has no pop-up, the others keep their order', () => {
  const { s } = board();
  s.peaceOffers = [{ from: 1, terms: null }];
  const stops = gatherStops(s, [{ type: 'riot', province: 1 }, { type: 'occupied', province: 2, by: 1, from: 0 }]);
  expect(wantedStops(stops, ['riot', 'war']).map(({ scene }) => scene)).toEqual(['offer', 'lost']);
  expect(wantedStops(stops, [])).toEqual(stops);
});

test('what ends after this turn is read from the state, until it goes on or the other one has said no', () => {
  const { w, s } = board();
  s.wars = [];
  s.turn = 39;
  s.alliances = [{ sides: [2, 0], until: 40, since: 5 }];
  s.truces = [{ sides: [0, 1], until: 40 }];
  s.opinions = { '0-2': 70 };
  expect(scenesOf(s, [])).toEqual([['renew', 2], ['renew', 1]]);
  expect(gatherStops(s, []).map(isFromState)).toEqual([true, true]);
  expect(wantedStops(gatherStops(s, []), ['renew'])).toEqual([]);
  expect(stopActs(w, s, gatherStops(s, [])[0]!)[0]).toEqual({ id: 'renew', kind: 'main', deed: { type: 'command', commands: [{ type: 'renew', with: 2 }] } });
  s.refusals = [{ sides: [0, 2], until: 44 }];
  expect(scenesOf(s, [])).toHaveLength(2);
  s.refusals = [{ sides: [0, 2], until: 44, isRenewal: true }];
  expect(scenesOf(s, [])).toEqual([['renew', 1]]);
  // Whoever has asked itself is answered all the same.
  s.renewals = [{ by: 2, kind: 'alliance' }];
  expect(scenesOf(s, [])).toHaveLength(2);
  s.turn = 38;
  expect(scenesOf(s, [])).toEqual([]);
});

describe('answers that have a pop-up', () => {
  const [truce, settled]: TurnEvent[] = [{ type: 'ceasefire', sides: [0, 1], payer: null, money: 0 }, { type: 'settled', by: 0, with: 1, take: [], give: [], money: 0 }];
  const terms = { take: [], give: [], money: 0 };
  const allied = (more: object = {}): TurnEvent => ({ type: 'allied', by: 0, with: 2, accepted: true, ...more });
  const sworn = (more: object = {}): TurnEvent => ({ type: 'sworn', lord: 0, vassal: 2, isForced: false, left: [], ...more });

  test('a peace the player has asked for', () => {
    expect(answersTo(0, [{ type: 'proposeCeasefire', to: 1 }], [truce!])).toEqual([truce]);
    expect(answersTo(0, [{ type: 'negotiate', to: 1, terms }], [settled!])).toEqual([settled]);
    // Whoever says yes to them knows already.
    expect(answersTo(0, [{ type: 'answerCeasefire', from: 1, accept: true }], [truce!, settled!])).toEqual([]);
  });

  test('an ally and a vassal, also one that is made to obey', () => {
    expect(answersTo(0, [{ type: 'offerAlliance', to: 2 }], [allied()])).toEqual([allied()]);
    expect(answersTo(0, [{ type: 'offerAlliance', to: 2 }], [allied({ accepted: false })])).toEqual([]);
    expect(answersTo(0, [{ type: 'askVassal', to: 2 }], [sworn(), truce!])).toEqual([sworn()]);
    const peace: TurnEvent = { type: 'peace', winner: 0, loser: 2, provinces: [], men: 0, money: 0 };
    expect(answersTo(0, [{ type: 'demandPeace', from: 2, demand: { provinces: [], men: 0, money: 0, vassal: true } }], [peace, sworn({ isForced: true })])).toEqual([sworn({ isForced: true })]);
  });

  test('not what others do among themselves, and nothing once the game is over', () => {
    expect(answersTo(0, [{ type: 'offerAlliance', to: 2 }], [allied({ by: 1 }), allied({ by: 1, with: 0 }), sworn({ lord: 1 }), { type: 'vassalRefused', lord: 0, by: 2 }])).toEqual([]);
    const { s } = board();
    s.outcome = 'won';
    expect(gatherStops(s, [allied(), sworn()])).toEqual([]);
  });
});

describe('calls to a war', () => {
  /** The ally `pal` (3) fights the foe and calls me. */
  const called = () => {
    const game = testGame({
      links: 'home-near near-far far-isle isle-cove', factions: { me: 'home', foe: 'near', third: 'far', pal: 'isle', other: 'cove' }, wars: ['pal-foe', 'pal-third'], alliances: ['me-pal'],
    });
    game.s.calls = [{ from: 3, on: 1 }, { from: 3, on: 2 }];
    return game;
  };

  test('each is there without any event, for each enemy, and has to be answered', () => {
    const { w, s } = called();
    const stops = gatherStops(s, []);
    expect(stops).toEqual([{ scene: 'call', other: 3, on: 1, events: [] }, { scene: 'call', other: 3, on: 2, events: [] }]);
    expect([stops.map(needsAnswer), stops.map(isFromState), wantedStops(stops, OPTIONAL_SCENES)]).toEqual([[true, true], [true, true], stops]);
    // The event of the turn that brought it does not tell it twice.
    expect(gatherStops(s, [{ type: 'called', by: 3, to: 0, on: 1 }])).toHaveLength(2);
    expect(stopActs(w, s, stops[1]!)).toEqual([
      { id: 'join', kind: 'main', deed: { type: 'command', commands: [{ type: 'answerCall', from: 3, on: 2, accept: true }] } },
      { id: 'decline', kind: 'danger', deed: { type: 'command', commands: [{ type: 'answerCall', from: 3, on: 2, accept: false }] } },
    ]);
    const leftAfter = (accept: boolean) => gatherStops(applyCommand(w, s, { type: 'answerCall', from: 3, on: 2, accept }).state, []).map(({ on }) => on);
    expect(leftAfter(true)).toEqual([1]);
    // Whoever has just said no is not asked by the same country for some turns.
    expect(leftAfter(false)).toEqual([]);
  });

  test('one that has lost its reason is not asked about any more', () => {
    const { s } = called();
    s.wars = s.wars.slice(1);
    expect(gatherStops(s, []).map(({ on }) => on)).toEqual([2]);
  });

  test('those the player has called answer in one pop-up, the others are no answer', () => {
    const answers: TurnEvent[] = [{ type: 'joinedWar', faction: 3, by: 0, on: 1 }, { type: 'callRefused', faction: 4, by: 0, on: 1 }];
    const others: TurnEvent[] = [{ type: 'warDeclared', by: 0, on: 1, just: true }, { type: 'joinedWar', faction: 2, by: 1, on: 0 }];
    // Allies of the enemy that come at once are new enemies, which nobody may miss.
    expect(answersTo(0, [{ type: 'declareWar', on: 1, call: [3, 4] }], [...others, ...answers])).toEqual([others[1], ...answers]);
    expect(answersTo(0, [{ type: 'callAllies', on: 1, allies: [3, 4] }], answers)).toEqual(answers);
    expect(answersTo(0, [{ type: 'declareWar', on: 1 }], others)).toEqual([others[1]]);
    // The player knows what it has said itself.
    expect(answersTo(0, [{ type: 'answerCall', from: 3, on: 1, accept: true }], [{ type: 'joinedWar', faction: 0, by: 3, on: 1 }])).toEqual([]);
    const { s } = called();
    s.calls = [];
    expect(only(s, answers)).toEqual({ scene: 'called', other: 1, events: answers });
    expect(only(s, [others[1]!, ...answers])).toEqual({ scene: 'called', other: 1, events: [others[1], ...answers] });
  });
});

describe('an ally wants peace in the war the player helps in', () => {
  const [ME, FOE, PAL] = [0, 1, 2];
  const asked = (kind: Parley['kind'], more: Partial<Parley> = {}) => {
    const game = testGame({
      links: 'home-near near-far far-isle', factions: { me: 'home', foe: 'near far', pal: 'isle' }, alliances: ['me-pal'], wars: ['pal-foe'], helpers: ['pal-foe:me'], money: { foe: 5000 },
    });
    game.s.occupier[game.p('near')] = ME + 1;
    const terms = kind === 'terms' ? { take: [game.p('near')], give: [], money: 0 } : null;
    game.s.parleys = [{ by: PAL, on: FOE, kind, terms, demand: null, isAnswer: false, ...more }];
    // The points are not what this is about.
    const { rules } = game.w;
    game.w.rules = { ...rules, peace: { ...rules.peace, score: () => ({ progress: 1, points: 99 }) } };
    return game;
  };
  const answer = (accept: boolean) => ({ type: 'command', commands: [{ type: 'answerParley', by: PAL, on: FOE, accept }] });
  const idsOf = ({ w, s }: TestGame) => stopActs(w, s, only(s, [])).map(({ id }) => id);

  test('it waits for a word, with a vote for or against', () => {
    const { w, s } = asked('white');
    const stop = only(s, []);
    expect(stop).toEqual({ scene: 'parley', other: PAL, on: FOE, events: [] });
    expect([needsAnswer(stop), isFromState(stop)]).toEqual([true, true]);
    expect(stopActs(w, s, stop)).toEqual([{ id: 'agree', kind: 'main', deed: answer(true) }, { id: 'fightOn', kind: 'danger', deed: answer(false) }]);
    s.wars = [];
    expect(gatherStops(s, [])).toEqual([]);
  });

  test('where there is land to share a table can be opened, but what the enemy offers is taken or left', () => {
    expect([idsOf(asked('terms')), idsOf(asked('terms', { isAnswer: true }))]).toEqual([['agree', 'fightOn', 'divide'], ['agree', 'fightOn']]);
    const { w, s } = asked('terms');
    expect(stopActs(w, s, only(s, [])).at(-1)?.deed).toEqual({ type: 'parley', by: PAL, on: FOE });
  });

  test('a war that is won is ended without a vote', () => {
    expect(idsOf(asked('demand', { demand: { provinces: [], men: 0, money: 0 } }))).toEqual(['divide', 'agree']);
  });

  test('what comes of it is told, also to those who only helped', () => {
    const { s } = asked('white');
    s.parleys = [];
    s.truces = [{ sides: [ME, FOE], until: 36 }];
    const over: TurnEvent[] = [
      { type: 'ceasefire', sides: [PAL, FOE], payer: null, money: 0, resting: [ME] }, { type: 'settled', by: PAL, with: FOE, take: [], give: [], money: 0, resting: [ME] },
      { type: 'peace', winner: PAL, loser: FOE, provinces: [], men: 0, money: 0, resting: [ME] }, { type: 'peace', winner: FOE, loser: PAL, provinces: [], men: 0, money: 0, resting: [ME] },
    ];
    expect(over.map((event) => scenesOf(s, [event]))).toEqual(over.map(() => [['truce', FOE]]));
    for (const event of over) expect(answersTo(ME, [{ type: 'answerParley', by: PAL, on: FOE, accept: true }], [event])).toEqual([event]);
    expect(answersTo(ME, [{ type: 'demandPeace', from: FOE, demand: { provinces: [], men: 0, money: 0 } }], [{ type: 'peace', winner: ME, loser: FOE, provinces: [], men: 0, money: 0, resting: [PAL] }])).toEqual([]);
  });
});

test('whoever goes on fighting after a peace, or helps no more, is told with it', () => {
  const [ME, FOE, PAL, THEIRS] = [0, 1, 2, 3];
  const { s } = testGame({ links: 'home-near near-far far-isle', factions: { me: 'home', foe: 'near', pal: 'far', theirs: 'isle' } });
  s.truces = [{ sides: [ME, FOE], until: 36 }];
  const truce: TurnEvent = { type: 'ceasefire', sides: [ME, FOE], payer: null, money: 0 };
  const theirs: TurnEvent = { type: 'splitOff', faction: THEIRS, from: FOE, on: ME };
  const mine: TurnEvent = { type: 'splitOff', faction: PAL, from: ME, on: FOE };
  const left: TurnEvent = { type: 'leftWar', faction: ME, by: PAL, on: FOE };
  const other: TurnEvent = { type: 'splitOff', faction: THEIRS, from: PAL, on: FOE };
  expect(only(s, [theirs, mine, truce, left])).toEqual({ scene: 'truce', other: FOE, events: [theirs, mine, truce, left] });
  // Also when the player has only said yes to what they asked.
  expect(answersTo(ME, [{ type: 'answerCeasefire', from: FOE, accept: true }], [theirs, mine, truce, left, other])).toEqual([theirs, mine, left]);
  expect(stopReasons(s, [theirs, mine, left, other], [])).toEqual([theirs, mine, left]);
});

describe('a tyrant', () => {
  const warning: TurnEvent = { type: 'tyrannyWarning', faction: 0 };
  const punished: TurnEvent = { type: 'punished', faction: 0, leader: 1, helpers: [2] };

  test('is not warned once it is punished', () => expect(scenesOf(board().s, [warning, punished])).toEqual([['punished', 1]]));
  test('is warned all the same when somebody else is punished in that turn', () => expect(gatherStops(board().s, [warning], [warning, { ...punished, faction: 2, helpers: [] }]).map(({ scene }) => scene)).toEqual(['tyranny']));
  test('is warned at once when a command has done it, others are not', () => {
    expect(answersTo(0, [{ type: 'declareWar', on: 1 }], [warning])).toEqual([warning]);
    expect(answersTo(0, [{ type: 'declareWar', on: 1 }], [{ ...warning, faction: 2 }])).toEqual([]);
  });
  test('can ask for peace, give something for it, or look at its border', () => {
    const game = board({ tyrants: true });
    game.s.wars[0]!.sides = [1, 0];
    game.s.wars[0]!.isPunitive = true;
    const acts = actsOf(game, [punished]);
    expect(acts.map(({ id, kind }) => [id, kind])).toEqual([['propose', undefined], ['giveIn', 'main'], ['seeField', undefined]]);
    expect(acts.slice(1).map(({ deed }) => deed)).toEqual([{ type: 'terms', faction: 1 }, { type: 'centre', province: 2 }]);
  });
  test('looks at its own page when it is warned', () => expect(actsOf(board(), [warning]).map(({ id }) => id)).toEqual(['seeOwn']));
});
