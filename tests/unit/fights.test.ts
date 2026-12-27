import { describe, expect, test } from 'vitest';
import type { TurnEvent } from '../../src/core/state.ts';
import { fightsOf } from '../../src/render/fights.ts';
import { testGame, type Setup } from '../helpers/world.ts';

type Of<T extends TurnEvent['type']> = Partial<Extract<TurnEvent, { type: T }>>;

/** home, gate and rear are mine, open and fort (walled) of the enemy, who has hidden behind them out of my sight; far belongs to somebody else. */
const board = (more: Partial<Setup> = {}) => {
  const game = testGame({
    links: 'home-gate gate-open gate-fort open-hidden fort-hidden hidden-far home-rear home-pal pal-open',
    factions: { me: 'home gate rear', foe: 'open fort hidden', third: 'far', pal: 'pal' }, buildings: { fort: ['wall'] }, wars: ['me-foe', 'pal-foe', 'third-foe'], alliances: ['me-pal'], ...more,
  });
  const { p, f, s } = game;
  const both = [f('me'), f('foe')];
  const clash = (at: string, more: Of<'clash'> = {}): TurnEvent => ({ type: 'clash', province: p(at), winner: f('me'), loser: f('foe'), factions: both, winnerLost: 100, loserLost: 300, ...more });
  const assault = (at: string, more: Of<'assault'> = {}): TurnEvent => ({
    type: 'assault', province: p(at), attacker: f('me'), defender: f('foe'), factions: both, won: true, attackersLost: 420, defendersLost: 980, wall: s.wall[p(at)] ?? 0, joint: 0, landed: false, ...more,
  });
  const bombarded = (at: string, more: Of<'bombarded'> = {}): TurnEvent => ({ type: 'bombarded', province: p(at), by: f('me'), holder: f('foe'), factions: both, damage: 15, wall: 85, share: 0.0225, men: 0, own: 0, militia: 38, ...more });
  return { ...game, clash, assault, bombarded, attack: (at: string) => ({ order: { type: 'attack' as const, to: p(at) } }) };
};

describe('who stands there and what is told', () => {
  test('an own attack shows both cards and what both have lost', () => {
    const { w, s, p, corps, assault, attack } = board();
    const mine = corps('me', 'gate', 5000, attack('open'));
    corps('foe', 'open', 3200);
    expect(fightsOf(w, s, [assault('open')])).toMatchObject([{
      place: p('open'), atSea: false, attackerWon: true, siege: null,
      attacker: { relation: 'self', corps: [mine.id], from: p('gate'), lost: 420, rides: false, card: { number: 1, men: 5000 } },
      defender: { relation: 'enemy', corps: [], from: null, lost: 980, card: { corps: null, number: null, men: 3200 } },
    }]);
  });

  test('behind a wall the defenders stay "?", though the log tells what they have lost', () => {
    const { w, s, corps, assault, attack } = board();
    corps('me', 'gate', 5000, attack('fort'));
    corps('foe', 'fort', 3200, { class: 'horse' });
    expect(fightsOf(w, s, [assault('fort')])[0]?.defender).toMatchObject({ card: { men: null, image: null }, rides: false, lost: 980, corps: [] });
  });

  test('of a fight of an ally only the ally tells what it has lost', () => {
    const { w, s, f, p, corps, assault, attack } = board();
    const ally = corps('pal', 'pal', 4000, attack('open'));
    corps('foe', 'open', 3200);
    expect(fightsOf(w, s, [assault('open', { attacker: f('pal'), factions: [f('foe'), f('pal')], attackersLost: 640 })])).toMatchObject([{
      attacker: { relation: 'ally', corps: [ally.id], from: p('pal'), lost: 640, card: { number: 1, men: 4000 } }, defender: { lost: null, card: { men: 3200 } },
    }]);
  });

  test.each(['me-pal', 'pal-me'])('a lord and a vassal count as allies (%s)', (bond) => {
    const { w, s, f, corps, assault, attack } = board({ alliances: [], vassals: [bond] });
    corps('pal', 'pal', 4000, attack('open'));
    expect(fightsOf(w, s, [assault('open', { attacker: f('pal'), factions: [f('foe'), f('pal')] })])[0]?.attacker?.relation).toBe('ally');
  });

  test('fights of others have no scene', () => {
    const { w, s, f, corps, assault, clash, bombarded, attack } = board();
    corps('third', 'far', 4000, attack('hidden'));
    corps('foe', 'hidden', 3200);
    const factions = [f('foe'), f('third')];
    expect(fightsOf(w, s, [bombarded('fort', { by: f('third'), factions }), clash('open', { winner: f('third'), factions }), assault('hidden', { attacker: f('third'), factions })])).toEqual([]);
  });

  test('an enemy from out of sight has no place it came from and is "?"', () => {
    const { w, s, f, corps, assault, attack } = board();
    // It crosses open within the turn.
    corps('foe', 'hidden', 6000, { class: 'horse', ...attack('gate') });
    const mine = corps('me', 'gate', 5000);
    expect(fightsOf(w, s, [assault('gate', { attacker: f('foe'), defender: f('me'), won: false })])).toMatchObject([{
      attackerWon: false, attacker: { relation: 'enemy', card: { men: null }, from: null, corps: [], rides: false, lost: 420 }, defender: { relation: 'self', corps: [mine.id], card: { men: 5000 }, lost: 980 },
    }]);
  });

  test('the card of an enemy says what the map said, not how many of them attacked', () => {
    const { w, s, p, f, corps, assault, attack } = board();
    corps('foe', 'open', 2000, attack('gate'));
    corps('foe', 'open', 800);
    expect(fightsOf(w, s, [assault('gate', { attacker: f('foe'), defender: f('me') })])[0]?.attacker).toMatchObject({ card: { men: 2800 }, from: p('open') });
  });

  test('one part of the enemy out of sight makes all of it "?"', () => {
    const { w, s, f, corps, assault, attack } = board();
    corps('foe', 'open', 2000, attack('gate'));
    corps('foe', 'fort', 800, attack('gate'));
    expect(fightsOf(w, s, [assault('gate', { attacker: f('foe'), defender: f('me') })])[0]?.attacker).toMatchObject({ card: { men: null }, from: null });
  });

  test('several own corps become one card without a number, and come from where most men stood', () => {
    const { w, s, p, f, corps, assault, attack } = board();
    const [a, b] = [corps('me', 'gate', 1700, { class: 'horse', ...attack('open') }), corps('pal', 'pal', 4000, attack('open'))];
    corps('me', 'gate', 900);
    expect(fightsOf(w, s, [assault('open', { factions: [f('me'), f('foe'), f('pal')] })])[0]?.attacker).toMatchObject({ relation: 'self', corps: [a.id, b.id], from: p('pal'), rides: true, card: { relation: 'self', corps: null, number: null, men: 5700 } });
  });

  test('without any corps there is no card where the player can see that', () => {
    const { w, s, corps, assault, attack } = board();
    corps('me', 'gate', 5000, attack('open'));
    expect(fightsOf(w, s, [assault('open')])[0]?.defender).toMatchObject({ card: null, relation: 'enemy' });
    expect(fightsOf(w, s, [assault('fort')])[0]?.defender).toMatchObject({ card: { men: null } });
  });

  test('soldiers of nobody: no card, but losses', () => {
    const { w, s, f, corps, assault, attack } = board({ factions: { me: 'home gate rear', foe: 'fort hidden', third: 'far', pal: 'pal' } });
    corps('me', 'gate', 5000, attack('open'));
    expect(fightsOf(w, s, [assault('open', { defender: null, factions: [f('me')], defendersLost: 600 })])).toMatchObject([{ defender: { relation: 'other', card: null, lost: 600, corps: [], from: null } }]);
  });
});

describe('which side attacks', () => {
  test('on the road whoever stood there defends', () => {
    const { w, s, f, p, corps, clash, attack } = board();
    const mine = corps('me', 'gate', 2000);
    corps('foe', 'open', 5000, attack('gate'));
    expect(fightsOf(w, s, [clash('gate')])).toMatchObject([{ attackerWon: false, attacker: { relation: 'enemy', from: p('open'), lost: 300 }, defender: { corps: [mine.id], lost: 100 } }]);
    expect(fightsOf(w, s, [clash('gate', { winner: f('foe'), loser: f('me') })])).toMatchObject([{ attackerWon: true, attacker: { lost: 100 }, defender: { lost: 300 } }]);
  });

  test('when both have just come, the winner attacks', () => {
    const { w, s, f, corps, clash, attack } = board({ factions: { me: 'home gate rear', foe: 'open fort hidden', third: 'far', pal: 'pal' } });
    const mine = corps('me', 'home', 5000, { class: 'horse', ...attack('open') });
    corps('foe', 'hidden', 5000, { class: 'horse', ...attack('gate') });
    expect(fightsOf(w, s, [clash('open')])).toMatchObject([{ attackerWon: true, attacker: { corps: [mine.id] }, defender: { relation: 'enemy' } }]);
    expect(fightsOf(w, s, [clash('open', { winner: f('foe'), loser: f('me') })])).toMatchObject([{ attackerWon: true, attacker: { relation: 'enemy' }, defender: { corps: [mine.id] } }]);
  });

  test('a corps that marched away in that turn, or that rests, takes no part', () => {
    const { w, s, corps, clash, p, attack } = board();
    corps('me', 'gate', 700, { order: { type: 'move', to: p('rear') } });
    corps('me', 'home', 600, { order: { type: 'move', to: p('gate') }, resting: true });
    const stays = corps('me', 'gate', 5000);
    corps('foe', 'open', 3000, attack('gate'));
    expect(fightsOf(w, s, [clash('gate')])[0]?.defender.corps).toEqual([stays.id]);
  });
});

describe('several events in one province', () => {
  test('a clash and an attack are one scene: the later result, losses added up', () => {
    const { w, s, f, corps, clash, assault, attack } = board();
    corps('me', 'gate', 5000);
    corps('foe', 'open', 3200, attack('gate'));
    const later = assault('gate', { attacker: f('foe'), defender: f('me'), won: true });
    expect(fightsOf(w, s, [clash('gate'), later])).toMatchObject([{ attackerWon: true, attacker: { relation: 'enemy', lost: 300 + 420 }, defender: { lost: 100 + 980 } }]);
  });

  test('of two fights only what the log tells is added up', () => {
    const { w, s, f, corps, clash, assault, attack } = board();
    corps('pal', 'pal', 2000, attack('open'));
    corps('me', 'gate', 5000, attack('open'));
    corps('foe', 'open', 3200);
    expect(fightsOf(w, s, [clash('open', { winner: f('pal'), factions: [f('foe'), f('pal')] }), assault('open')])).toMatchObject([{ attacker: { lost: 100 + 420 }, defender: { lost: 980 } }]);
  });

  test('each province has its own scene, in the order they happened', () => {
    const { w, s, p, clash, assault } = board();
    expect(fightsOf(w, s, [clash('open'), assault('fort'), assault('open')]).map(({ place }) => place)).toEqual([p('open'), p('fort')]);
  });

  test('an attack that finds nobody has no scene', () => {
    const { w, s, corps, assault, attack } = board();
    corps('me', 'gate', 5000, attack('open'));
    expect(fightsOf(w, s, [assault('open', { attackersLost: 0, defendersLost: 0 })])).toEqual([]);
  });
});

test('a fight in a sea zone is at sea', () => {
  const { w, s, p, f, corps, clash, attack } = board({ seas: 'bay gulf', seaLinks: 'gate-bay bay-gulf' });
  const mine = corps('me', 'bay', 2000);
  corps('foe', 'gulf', 2500, attack('gate'));
  expect(fightsOf(w, s, [clash('bay', { factions: [f('me'), f('foe')] })])).toMatchObject([{ place: p('bay'), atSea: true, defender: { corps: [mine.id], card: { atSea: true } }, attacker: { from: p('gulf'), card: { men: 2500 } } }]);
});

describe('engines', () => {
  const siege = (faction: string, at: string, to: string) => {
    const game = board();
    game.corps(faction, at, 2000, { engines: 4, order: { type: 'bombard', to: game.p(to) } });
    return game;
  };

  test('engines alone: the wall, the damage, and whether it falls', () => {
    const { w, s, p, bombarded } = siege('me', 'gate', 'fort');
    expect(fightsOf(w, s, [bombarded('fort')])).toMatchObject([{ place: p('fort'), attacker: null, defender: { relation: 'enemy', card: { men: null }, lost: null }, siege: { hurt: 15, breaks: false, storms: false, by: 'self', engines: p('gate') } }]);
    expect(fightsOf(w, s, [bombarded('fort', { damage: 9, wall: 0 })])[0]?.siege).toMatchObject({ hurt: 9, breaks: true, storms: false });
  });

  test('a wall that falls and is stormed in one turn is one scene', () => {
    const { w, s, p, corps, bombarded, assault, attack } = siege('me', 'home', 'fort');
    const mine = corps('me', 'gate', 5000, attack('fort'));
    expect(fightsOf(w, s, [bombarded('fort', { wall: 0 }), assault('fort')])).toMatchObject([{ attacker: { corps: [mine.id], from: p('gate') }, siege: { breaks: true, storms: true, engines: p('home') } }]);
  });

  test('engines out of sight are not placed', () => {
    const { w, s, f, bombarded } = siege('foe', 'hidden', 'gate');
    expect(fightsOf(w, s, [bombarded('gate', { by: f('foe') })])).toMatchObject([{ defender: { relation: 'self' }, siege: { by: 'enemy', engines: null } }]);
  });
});

test('the state before the turn is not changed', () => {
  const { w, s, corps, bombarded, clash, assault, attack } = board();
  corps('me', 'gate', 5000, attack('open'));
  corps('foe', 'open', 3000, attack('gate'));
  const copy = structuredClone(s);
  fightsOf(w, s, [bombarded('open'), clash('open'), assault('open')]);
  expect(s).toEqual(copy);
});

describe('two fights in one turn', () => {
  test('bombarded at home while it attacks: the corps is shown where it attacks', () => {
    const { w, s, f, corps, assault, bombarded, attack } = board();
    const mine = corps('me', 'gate', 5000, attack('open'));
    const stays = corps('me', 'gate', 700);
    corps('foe', 'open', 3200);
    const [siege, battle] = fightsOf(w, s, [bombarded('gate', { by: f('foe') }), assault('open')]);
    expect(siege).toMatchObject({ siege: { hurt: 15 }, defender: { corps: [stays.id], card: { men: 700 } } });
    expect(battle).toMatchObject({ attacker: { corps: [mine.id], card: { men: 5000 } } });
  });

  test('alone at home it leaves no card behind, and no "?"', () => {
    const { w, s, f, corps, assault, bombarded, attack } = board();
    corps('me', 'gate', 5000, attack('open'));
    corps('foe', 'open', 3200);
    expect(fightsOf(w, s, [bombarded('gate', { by: f('foe') }), assault('open')])[0]).toMatchObject({ defender: { relation: 'self', corps: [], card: null } });
  });

  test('both attack each other and both fail: each is shown once', () => {
    const { w, s, f, p, corps, assault, attack } = board();
    const mine = corps('me', 'gate', 5000, attack('open'));
    corps('foe', 'open', 3200, attack('gate'));
    const fights = fightsOf(w, s, [assault('open', { won: false }), assault('gate', { attacker: f('foe'), defender: f('me'), won: false })]);
    expect(fights).toMatchObject([
      { place: p('open'), attacker: { corps: [mine.id], card: { men: 5000 }, lost: 420 }, defender: { card: null, lost: 980 } },
      { place: p('gate'), attacker: { card: { men: 3200 }, from: p('open'), lost: 420 }, defender: { corps: [], card: null, lost: 980 } },
    ]);
  });

  test('the stack of an enemy goes as one, and what is out of sight stays "?" in both', () => {
    const { w, s, f, corps, assault, bombarded, attack } = board();
    corps('me', 'home', 1500, { order: { type: 'bombard', to: board().p('open') } });
    corps('me', 'gate', 5000);
    corps('foe', 'open', 2000, attack('gate'));
    corps('foe', 'open', 800);
    const seen = fightsOf(w, s, [bombarded('open'), assault('gate', { attacker: f('foe'), defender: f('me'), won: false })]);
    expect(seen.map(({ attacker, defender }) => [attacker?.card?.men, defender.card?.men])).toEqual([[undefined, undefined], [2800, 5000]]);

    const other = board();
    other.corps('me', 'gate', 5000);
    other.corps('foe', 'fort', 2000, other.attack('gate'));
    const hidden = fightsOf(other.w, other.s, [other.bombarded('fort'), other.assault('gate', { attacker: other.f('foe'), defender: other.f('me'), won: false })]);
    expect([hidden[0]?.defender.card?.men, hidden[1]?.attacker?.card?.men]).toEqual([null, null]);
  });

  test('a fight without a scene takes no card from another one', () => {
    const { w, s, f, corps, assault, bombarded, attack } = board();
    const mine = corps('me', 'gate', 5000, attack('open'));
    expect(fightsOf(w, s, [bombarded('gate', { by: f('foe') }), assault('open', { attackersLost: 0, defendersLost: 0 })])).toMatchObject([{ defender: { corps: [mine.id], card: { men: 5000 } } }]);
  });
});

describe('whose cards they are once the turn is over', () => {
  test('nothing has changed: own corps by their number, others by what they are to me', () => {
    const { w, s, corps, assault, attack } = board();
    const mine = corps('me', 'gate', 5000, attack('open'));
    corps('foe', 'open', 3200);
    expect(fightsOf(w, s, [assault('open')], s)[0]).toMatchObject({ attacker: { now: { corps: [mine.id], relations: [] } }, defender: { now: { corps: [], relations: ['enemy'] } } });
  });

  test('corps that have changed sides to me, and an enemy who has made peace', () => {
    const { w, s, f, corps, assault, attack } = board();
    const mine = corps('me', 'gate', 5000, attack('open'));
    const theirs = corps('foe', 'open', 3200);
    const joined = structuredClone(s);
    joined.corps.find(({ id }) => id === theirs.id)!.faction = f('me');
    expect(fightsOf(w, s, [assault('open')], joined)[0]?.defender.now.corps).toEqual([theirs.id]);
    const peace = { ...structuredClone(s), wars: [] };
    expect(fightsOf(w, s, [assault('open')], peace)[0]).toMatchObject({ attacker: { now: { corps: [mine.id] } }, defender: { relation: 'enemy', now: { corps: [], relations: ['other'] } } });
  });

  test('an ally who has left me', () => {
    const { w, s, f, corps, assault, attack } = board();
    corps('pal', 'pal', 4000, attack('open'));
    const alone = { ...structuredClone(s), alliances: [] };
    expect(fightsOf(w, s, [assault('open', { attacker: f('pal'), factions: [f('foe'), f('pal')] })], alone)[0]?.attacker).toMatchObject({ relation: 'ally', now: { corps: [], relations: ['other'] } });
  });
});
