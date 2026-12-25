import { describe, expect, test } from 'vitest';
import { fromSave, toSave } from '../../src/core/save.ts';
import { menOf, type Corps, type GameState, type TurnEvent } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { testGame, type Setup, type TestGame } from '../helpers/world.ts';

/** port-bay-gulf-beach, with a third zone off the gulf. No luck, and a country far away so that nobody wins the game. */
const board = (more: Partial<Setup> = {}): TestGame => {
  const game = testGame({
    links: 'port-inland beach-hill far', factions: { me: 'port inland', foe: 'beach hill', other: 'far' }, wars: ['me-foe'],
    seas: 'bay gulf deep', seaLinks: 'port-bay bay-gulf gulf-beach gulf-deep', buildings: { port: ['port'], beach: ['port'] }, ...more,
  });
  game.w.bundle.balance.combat.luck = 0;
  return game;
};
const turn = ({ w, s }: TestGame) => runTurn(w, s);
const find = (s: GameState, corps: Corps): Corps | undefined => s.corps.find(({ id }) => id === corps.id);
const of = <T extends TurnEvent['type']>(events: TurnEvent[], type: T) => events.filter((event): event is Extract<TurnEvent, { type: T }> => event.type === type);

describe('a fight at sea', () => {
  test('whoever sails into a zone with an enemy has to fight: the beaten keep 40%, the winner rests', () => {
    const game = board();
    const mine = game.corps('me', 'gulf', 5000, { cameFrom: null });
    mine.order = { type: 'move', to: game.p('bay') };
    const theirs = game.corps('foe', 'bay', 1000, { cameFrom: game.p('port') });
    const { state, events } = turn(game);
    expect(of(events, 'clash')).toMatchObject([{ province: game.p('bay'), winner: 0, loser: 1, loserLost: 600 }]);
    expect(find(state, mine)).toMatchObject({ at: game.p('bay'), resting: true });
    expect(menOf(find(state, theirs)!)).toBe(400);
  });

  test('walls and moats at the coast help nobody', () => {
    const fought = (buildings: string[]) => {
      const game = board({ buildings: { port: ['port', ...buildings] } });
      game.corps('me', 'bay', 1000);
      game.corps('foe', 'gulf', 1200, { order: { type: 'move', to: game.p('bay') } });
      return of(turn(game).events, 'clash');
    };
    expect(fought(['wall', 'moat'])).toEqual(fought([]));
    expect(fought([])).toHaveLength(1);
  });

  test('corps of countries at peace share a zone', () => {
    const game = board();
    game.corps('me', 'deep', 1000);
    game.corps('other', 'gulf', 1000, { order: { type: 'move', to: game.p('deep') } });
    const { state, events } = turn(game);
    expect(of(events, 'clash')).toEqual([]);
    expect(state.corps.map(({ at }) => at)).toEqual([game.p('deep'), game.p('deep')]);
  });

  test('allies stay where they are when the alliance ends', () => {
    const game = board({ alliances: ['me-other'] });
    game.corps('other', 'bay', 1000);
    game.s.alliances[0]!.until = 2;
    const { state } = turn(game);
    expect(state.alliances).toEqual([]);
    expect(state.corps[0]!.at).toBe(game.p('bay'));
  });

  describe('the beaten', () => {
    /** 500 men of ours in the gulf are attacked by 5,000 from the deep. */
    const beaten = (cameFrom: string, prepare: (game: TestGame) => void = () => {}, more: Partial<Setup> = {}) => {
      const game = board(more);
      const mine = game.corps('me', 'gulf', 500, { cameFrom: game.p(cameFrom) });
      game.corps('foe', 'deep', 5000, { order: { type: 'move', to: game.p('gulf') } });
      prepare(game);
      const { state, events } = turn(game);
      const left = find(state, mine);
      return { at: left && [...game.w.bundle.map.provinces, ...game.w.bundle.map.seas][left.at]?.id, lost: of(events, 'destroyed').map(({ province }) => province), gulf: game.p('gulf') };
    };

    test('go back where they came from', () => {
      expect(beaten('bay').at).toBe('bay');
    });

    test('go to a friendly coast when an enemy is where they came from', () => {
      const ours = { factions: { me: 'port inland beach', foe: 'hill', other: 'far' } };
      expect(beaten('bay', (game) => game.corps('foe', 'bay', 1000), ours).at).toBe('beach');
      // Land that has been lost is no place to go back to.
      expect(beaten('beach').at).toBe('bay');
    });

    test('go to a free zone next to theirs when no coast is friendly', () => {
      expect(beaten('deep', (game) => game.corps('foe', 'deep', 1000)).at).toBe('bay');
    });

    test('are lost when there is no such zone', () => {
      const { at, lost, gulf } = beaten('bay', (game) => { game.corps('foe', 'bay', 1000); game.corps('foe', 'deep', 1000); });
      expect([at, lost]).toEqual([undefined, [gulf]]);
    });
  });
});

describe('a landing', () => {
  test('has the full strength of the corps', () => {
    const game = board();
    const { w, s, p } = game;
    const [fromSea, fromLand] = [game.corps('me', 'gulf', 1000), game.corps('me', 'hill', 1000)];
    const power = (corps: Corps) => w.rules.combat.attackPower(w, s, [corps], p('beach'));
    expect(power(fromSea)).toBe(1000);
    expect(power(fromSea)).toBe(power(fromLand));
  });

  test('from two zones is an attack from two directions, from one zone it is one', () => {
    const game = board({ seaLinks: 'port-bay bay-gulf gulf-beach gulf-deep deep-beach' });
    const { w, s, p } = game;
    const [a, b, c] = [game.corps('me', 'gulf', 1000), game.corps('me', 'gulf', 1000), game.corps('me', 'deep', 1000)];
    expect(w.rules.combat.jointBonus(w, s, [a, b], p('beach'))).toBe(0);
    expect(w.rules.combat.jointBonus(w, s, [a, b, c], p('beach'))).toBe(0.05);
  });

  test('that fails goes on from the sea, for wages of the sea', () => {
    const game = board({ buildings: { beach: ['wall'] } });
    game.corps('foe', 'beach', 5000);
    const mine = game.corps('me', 'gulf', 3000, { order: { type: 'attack', to: game.p('beach') } });
    const first = turn(game);
    expect(of(first.events, 'assault')).toMatchObject([{ won: false, landed: true }]);
    const left = find(first.state, mine)!;
    expect(left).toMatchObject({ at: game.p('gulf'), engaged: true, order: { type: 'attack', to: game.p('beach') } });
    expect(game.w.rules.economy.wage(game.w, first.state, left)).toBeCloseTo((menOf(left) * 70) / 1000);
    expect(of(runTurn(game.w, first.state).events, 'assault')).toMatchObject([{ won: false, landed: true }]);
  });

  test('that succeeds moves in', () => {
    const game = board();
    const mine = game.corps('me', 'gulf', 5000, { order: { type: 'attack', to: game.p('beach') } });
    const { state, events } = turn(game);
    expect(of(events, 'assault')).toMatchObject([{ won: true, landed: true }]);
    expect(of(events, 'occupied')).toHaveLength(1);
    expect(find(state, mine)).toMatchObject({ at: game.p('beach'), order: null, cameFrom: game.p('gulf') });
  });

  test('is not what an attack by land is called', () => {
    const game = board({ factions: { me: 'port inland beach', foe: 'hill', other: 'far' } });
    game.corps('me', 'beach', 5000, { order: { type: 'attack', to: game.p('hill') } });
    expect(of(turn(game).events, 'assault')).toMatchObject([{ won: true, landed: false }]);
  });
});

describe('a country that has lost its last land', () => {
  const lastLandLost = (faction: 'me' | 'foe') => {
    const game = board();
    game.corps('me', 'bay', 1000);
    game.corps('foe', 'deep', 1000);
    const [loser, winner] = [game.f(faction) + 1, faction === 'me' ? 2 : 1];
    game.s.owner = game.s.owner.map((owner) => (owner === loser ? winner : owner));
    return { game, ...turn(game) };
  };

  test('takes its corps at sea with it, and the game goes on and can be saved', () => {
    const { game, state } = lastLandLost('foe');
    expect(state.corps.map(({ faction }) => faction)).toEqual([0]);
    expect(state.outcome).toBeNull();
    const opened = fromSave(game.w.bundle, toSave(game.w.bundle, state));
    expect(opened.problem).toBeNull();
    expect(runTurn(game.w, opened.state!).state.turn).toBe(3);
  });

  test('has lost the game when it is the player', () => {
    const { state } = lastLandLost('me');
    expect([state.outcome, state.corps.map(({ faction }) => faction)]).toEqual(['lost', [1]]);
  });
});
