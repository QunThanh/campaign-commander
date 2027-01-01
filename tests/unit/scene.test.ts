import { describe, expect, test } from 'vitest';
import type { Corps, TurnEvent } from '../../src/core/state.ts';
import { colorOf, sceneOf, type CardItem } from '../../src/render/scene.ts';
import { testGame, type TestGame } from '../helpers/world.ts';

const cardsAt = ({ w, s, p }: TestGame, id: string): CardItem[] => sceneOf(w, s, []).cards.get(p(id)) ?? [];
/** home | open and walled next to it | behind and wild further away; friend is an ally's. */
const board = () => testGame({
  links: 'home-open home-walled walled-behind home-friend behind-wild home-bare',
  factions: { me: 'home', ally: 'friend', enemy: 'open walled behind', third: '' },
  buildings: { walled: ['wall'] }, wars: ['me-enemy'], alliances: ['me-ally'],
});

test('own and allied corps are shown one by one, with number and men', () => {
  const g = board();
  const [one, two] = [g.corps('me', 'home', 4800), g.corps('me', 'home', 900)];
  const ally = g.corps('ally', 'friend', 3000);
  expect(cardsAt(g, 'home')).toMatchObject([
    { corps: one.id, relation: 'self', number: 1, men: 4800, image: 'foot-now', far: false },
    { corps: two.id, relation: 'self', number: 2, men: 900 },
  ]);
  expect(cardsAt(g, 'friend')).toMatchObject([{ corps: ally.id, relation: 'ally', number: 1, men: 3000 }]);
});

test('the rank is shown for own and allied corps, never for others', () => {
  const g = board();
  g.corps('me', 'home', 1000, { wins: 5 });
  g.corps('me', 'home', 1000, { wins: 1 });
  g.corps('ally', 'friend', 1000, { wins: 15 });
  g.corps('enemy', 'open', 1000, { wins: 15 });
  expect(['home', 'friend', 'open'].map((id) => cardsAt(g, id).map((card) => card.rank))).toEqual([[2, 0], [4], [0]]);
});

test('where only totals are seen, each country has one card that does not tell how many corps it has', () => {
  const g = board();
  g.corps('enemy', 'open', 2000);
  const single = cardsAt(g, 'open');
  g.s.corps[0]!.units[0]!.men = 1200;
  g.corps('enemy', 'open', 800);
  expect(cardsAt(g, 'open')).toEqual(single);
  expect(single).toEqual([{ corps: null, province: g.p('open'), relation: 'enemy', number: null, men: 2000, image: 'foot-now', rank: 0, strain: null, far: false, atSea: false }]);
  g.corps('third', 'open', 500);
  expect(cardsAt(g, 'open').map(({ relation, men }) => [relation, men])).toEqual([['enemy', 2000], ['other', 500]]);
});

test('a hidden province next door looks the same whatever stands in it', () => {
  const g = board();
  const empty = cardsAt(g, 'walled');
  expect(empty).toEqual([{ corps: null, province: g.p('walled'), relation: 'enemy', number: null, men: null, image: null, rank: 0, strain: null, far: false, atSea: false }]);
  g.corps('enemy', 'walled', 5000);
  expect(cardsAt(g, 'walled')).toEqual(empty);
  g.corps('enemy', 'walled', 700, { class: 'horse' });
  g.corps('third', 'walled', 700, { order: { type: 'defend' } });
  expect(cardsAt(g, 'walled')).toEqual(empty);
});

test('a hidden province further away is marked as far; land nobody owns has no secret', () => {
  const g = board();
  expect(cardsAt(g, 'behind')).toMatchObject([{ relation: 'enemy', men: null, far: true }]);
  expect(cardsAt(g, 'wild')).toEqual([]);
  expect(cardsAt(g, 'bare')).toEqual([]);
});

test('own corps on hidden land are shown next to the "?"', () => {
  const g = board();
  const corps = g.corps('me', 'walled', 1000);
  expect(cardsAt(g, 'walled').map((card) => card.corps)).toEqual([corps.id, null]);
});

const image = (units: Corps['units'], change: (g: TestGame) => void = () => {}) => {
  const g = board();
  g.w.bundle.units.eras = [{ id: 'old', name: '' }, { id: 'mid', name: '' }, { id: 'now', name: '' }, { id: 'next', name: '' }];
  change(g);
  g.corps('me', 'home', 0, { units });
  return cardsAt(g, 'home')[0]?.image;
};

test('the newest units stand for a corps, and their picture is as many eras back as they are', () => {
  expect(image([{ class: 'horse', lag: 1, men: 900 }, { class: 'levy', lag: 0, men: 10 }])).toBe('levy-now');
  expect(image([{ class: 'horse', lag: 2, men: 900 }])).toBe('horse-old');
});

test('among units of one era: no role, then cavalry, siege, regulars, levies', () => {
  const all = ['levy', 'foot', 'siege', 'horse', 'plane'].map((id) => ({ class: id, lag: 0, men: 100 }));
  const found = [5, 4, 3, 2, 1].map((count) => image(all.slice(0, count)));
  expect(found).toEqual(['plane-now', 'horse-now', 'siege-now', 'foot-now', 'levy-now']);
});

test('a corps with engines has their picture, whoever works them', () => {
  const g = board();
  const mine = g.corps('me', 'home', 1000, { class: 'horse', engines: 1 });
  expect(sceneOf(g.w, g.s, []).cards.get(g.p('home'))?.find(({ corps }) => corps === mine.id)?.image).toBe('siege-now');
});

test('only own and allied corps show that they are losing men', () => {
  const g = testGame({ links: 'a-b b-c c-d', factions: { me: 'a c', enemy: 'b d' }, wars: ['me-enemy'] });
  g.corps('me', 'c', 1000);
  g.corps('enemy', 'd', 1000);
  const { cards } = sceneOf(g.w, g.s, []);
  expect(cards.get(g.p('c'))?.[0]?.strain).toMatchObject({ cutOff: true, loss: 0.04 });
  expect(cards.get(g.p('d'))?.[0]).toMatchObject({ men: 1000, rank: 0, strain: null });
});

test('symbols have the colour of the relation', () => {
  const style = { clothColor: '#1', allyColor: '#2', enemyColor: '#3', ink: '#4' } as never;
  expect((['self', 'ally', 'enemy', 'other'] as const).map((relation) => colorOf(style, relation))).toEqual(['#1', '#2', '#3', '#4']);
});

const ordersOf = ({ w, s }: TestGame) => sceneOf(w, s, []).orders;

test('orders are drawn for own and allied corps, never for others, however well they are seen', () => {
  const g = board();
  const mine = g.corps('me', 'home', 1000, { order: { type: 'attack', to: g.p('open') } });
  const ally = g.corps('ally', 'friend', 1000, { order: { type: 'move', to: g.p('home') } });
  g.corps('enemy', 'open', 1000, { order: { type: 'attack', to: g.p('home') } });
  g.corps('third', 'home', 1000, { order: { type: 'move', to: g.p('open') } });
  expect(ordersOf(g).map(({ corps, relation, type }) => [corps, relation, type])).toEqual([[mine.id, 'self', 'attack'], [ally.id, 'ally', 'move']]);
  expect(ordersOf(g)[0]).toMatchObject({ path: [g.p('home'), g.p('open')], turns: 1, men: 1000 });
});

test('the largest corps with the same target is the main arrow, only one when they are equal', () => {
  const g = board();
  const attack = { order: { type: 'attack', to: g.p('open') } } as const;
  g.corps('me', 'home', 1000, attack);
  const [large] = [g.corps('me', 'home', 3000, attack), g.corps('me', 'home', 3000, attack)];
  const alone = g.corps('me', 'home', 500, { order: { type: 'attack', to: g.p('bare') } });
  expect(ordersOf(g).filter((order) => order.isMain).map((order) => order.corps)).toEqual([large!.id, alone.id]);
});

test('a longer way has its stops, a bombardment goes straight', () => {
  const g = testGame({ links: 'a-b b-c c-d', factions: { me: 'a b c', enemy: 'd' }, wars: ['me-enemy'], buildings: { d: ['wall'] } });
  g.corps('me', 'a', 1000, { order: { type: 'attack', to: g.p('d') } });
  g.corps('me', 'b', 1000, { engines: 2, order: { type: 'bombard', to: g.p('d') } });
  const [march, shot] = ordersOf(g);
  expect(march).toMatchObject({ path: [0, 1, 2, 3], turns: 3 });
  expect(march?.stops).toHaveLength(3);
  expect(shot).toMatchObject({ type: 'bombard', path: [1, 3], stops: [], turns: 1, waits: false });
  g.s.corps[1]!.order = { type: 'bombard', to: g.p('d'), waits: true };
  expect(ordersOf(g)[1]).toMatchObject({ type: 'bombard', waits: true });
});

test('the arrow of an ally does not tell whether corps stand behind walls', () => {
  const stopsWith = (isManned: boolean) => {
    const g = testGame({
      links: 'home-friend home-near friend-near near-far friend-out out-away', factions: { me: 'home', ally: 'friend', enemy: 'near far out away' },
      buildings: { near: ['wall'], out: ['wall'] }, wars: ['me-enemy', 'ally-enemy'], alliances: ['me-ally'],
    });
    g.corps('ally', 'friend', 1000, { order: { type: 'attack', to: g.p('away') } });
    if (isManned) g.corps('enemy', 'out', 1000);
    return ordersOf(g).map(({ stops, turns }) => ({ stops, turns }));
  };
  expect(stopsWith(true)).toEqual(stopsWith(false));
});

test('an order without a way any more draws nothing', () => {
  const g = testGame({ links: 'a-b c-d', factions: { me: 'a', enemy: 'd' }, wars: ['me-enemy'] });
  g.corps('me', 'a', 1000, { order: { type: 'attack', to: g.p('d') } });
  expect(ordersOf(g)).toEqual([]);
});

const edgesOf = ({ w, s }: TestGame) => sceneOf(w, s, []).edges;

test('borders show moats everywhere, and defenders of others only where they are seen', () => {
  const g = board();
  g.s.buildings[g.p('behind')] = ['moat'];
  g.corps('me', 'home', 1000, { order: { type: 'defend' } });
  g.corps('ally', 'friend', 1000);
  g.corps('enemy', 'open', 1000, { order: { type: 'defend' } });
  g.corps('enemy', 'walled', 1000, { order: { type: 'defend' } });
  expect(edgesOf(g)).toEqual([
    { province: g.p('home'), relation: 'self', moat: false, defended: true },
    { province: g.p('open'), relation: 'enemy', moat: false, defended: true },
    { province: g.p('behind'), relation: 'enemy', moat: true, defended: false },
  ]);
});

test('corps that wait to merge defend too, corps on hostile land do not fortify it', () => {
  const g = board();
  const target = g.corps('me', 'home', 1000);
  g.corps('me', 'home', 1000, { order: { type: 'merge', into: target.id } });
  g.corps('me', 'open', 1000, { order: { type: 'defend' } });
  expect(edgesOf(g).map((edge) => edge.province)).toEqual([g.p('home')]);
});

test('fights of the last turn are marked where the player saw them or took part', () => {
  const g = board();
  const [open, walled, behind, home] = [g.p('open'), g.p('walled'), g.p('behind'), g.p('home')];
  const [me, enemy, third] = [g.f('me'), g.f('enemy'), g.f('third')];
  const assault = (province: number, attacker: number): TurnEvent => ({ type: 'assault', province, attacker, defender: enemy, factions: [attacker, enemy], won: false, attackersLost: 1, defendersLost: 1, wall: 50, joint: 0, landed: false });
  const fights = (events: Parameters<typeof sceneOf>[2]) => sceneOf(g.w, g.s, events).fights;
  expect(fights([assault(open, third)])).toEqual([open]);
  expect(fights([assault(behind, third), assault(walled, third)])).toEqual([]);
  expect(fights([assault(walled, me)])).toEqual([walled]);
  expect(fights([{ type: 'clash', province: behind, winner: enemy, loser: me, factions: [enemy, me], winnerLost: 1, loserLost: 1 }])).toEqual([behind]);
  expect(fights([{ type: 'bombarded', province: home, by: enemy, holder: me, factions: [enemy, me], damage: 5, wall: 50, share: 0.0075, men: 0, own: 0, militia: 5 }, assault(home, enemy)])).toEqual([home]);
  expect(fights([{ type: 'bombarded', province: walled, by: me, holder: enemy, factions: [me, enemy], damage: 5, wall: 50, share: 0.0075, men: 0, own: 0, militia: 5 }])).toEqual([walled]);
});

test('only damaged walls get a bar', () => {
  const g = board();
  expect(sceneOf(g.w, g.s, []).walls.size).toBe(0);
  g.s.wall[g.p('walled')] = 40;
  expect([...sceneOf(g.w, g.s, []).walls]).toEqual([[g.p('walled'), 40]]);
});

test('building and riots are marked in own provinces only', () => {
  const g = board();
  const work = { building: 'market', left: 1, turns: 2, paid: 100 };
  g.s.works = g.s.works.map(() => work);
  g.s.stability = g.s.stability.map(() => 10);
  const { works, riots } = sceneOf(g.w, g.s, []);
  expect([works, riots]).toEqual([new Set([g.p('home')]), new Set([g.p('home')])]);
  g.s.stability[g.p('home')] = 100;
  g.s.works[g.p('home')] = null;
  const calm = sceneOf(g.w, g.s, []);
  expect([calm.works.size, calm.riots.size]).toEqual([0, 0]);
});

test('what is built on occupied land is marked for the one who builds it', () => {
  const g = testGame({ links: 'home-taken home-lost', factions: { me: 'home lost', enemy: 'taken' }, wars: ['me-enemy'] });
  g.s.occupier[g.p('taken')] = 1;
  g.s.occupier[g.p('lost')] = 2;
  g.s.works = g.s.works.map(() => ({ building: 'tower', left: 1, turns: 1, paid: 100 }));
  expect(sceneOf(g.w, g.s, []).works).toEqual(new Set([g.p('home'), g.p('taken')]));
});

describe('at sea', () => {
  /** Our coast touches the bay; the gulf lies beyond it, and the deep is out of sight. */
  const sea = () => testGame({
    links: 'home friend beach', factions: { me: 'home', ally: 'friend', enemy: 'beach', third: '' }, wars: ['me-enemy'], alliances: ['me-ally'],
    seas: 'bay gulf deep', seaLinks: 'home-bay bay-gulf gulf-deep deep-beach',
  });
  const unknown = (g: TestGame, zone: string) => ({ corps: null, province: g.p(zone), relation: 'other', number: null, men: null, image: null, rank: 0, strain: null, far: true, atSea: false });

  test('our corps and those of allies are shown one by one, on ships', () => {
    const g = sea();
    const [mine, ally] = [g.corps('me', 'bay', 3000), g.corps('ally', 'bay', 1000)];
    expect(cardsAt(g, 'bay')).toMatchObject([
      { corps: mine.id, province: g.p('bay'), relation: 'self', men: 3000, atSea: true },
      { corps: ally.id, province: g.p('bay'), relation: 'ally', men: 1000, atSea: true },
    ]);
    g.corps('me', 'home', 1000);
    expect(cardsAt(g, 'home')).toMatchObject([{ atSea: false }]);
  });

  test('others in a zone we see have one card with the total', () => {
    const g = sea();
    g.corps('enemy', 'bay', 2000);
    g.corps('enemy', 'bay', 500);
    g.corps('third', 'bay', 300);
    expect(cardsAt(g, 'bay')).toMatchObject([
      { corps: null, relation: 'enemy', number: null, men: 2500, rank: 0, atSea: true },
      { corps: null, relation: 'other', number: null, men: 300, atSea: true },
    ]);
  });

  test('a zone we see and that is empty has no card', () => {
    expect(cardsAt(sea(), 'bay')).toEqual([]);
  });

  test('a zone out of sight has one "?" whether or not somebody is there', () => {
    const g = sea();
    expect(cardsAt(g, 'gulf')).toEqual([unknown(g, 'gulf')]);
    g.corps('enemy', 'gulf', 2000);
    g.corps('third', 'gulf', 700);
    expect(cardsAt(g, 'gulf')).toEqual([unknown(g, 'gulf')]);
  });

  test('a corps of an ally out of our sight is shown beside the "?"', () => {
    const g = sea();
    const ally = g.corps('ally', 'deep', 1000);
    g.corps('enemy', 'deep', 1000);
    expect(cardsAt(g, 'deep')).toMatchObject([{ corps: ally.id, atSea: true }, unknown(g, 'deep')]);
  });
});

describe('towns', () => {
  const town = () => testGame({
    links: 'home-foe home-friend', factions: { me: 'home', enemy: 'foe', ally: 'friend' }, people: { foe: 70_000 }, alliances: ['me-ally'],
    buildings: Object.fromEntries(['home', 'foe', 'friend'].map((id) => [id, ['city', 'wall', 'barracks', 'market']])),
  });
  const work = { building: 'medic', left: 1, turns: 1, paid: 600 };
  const townOf = ({ w, s, p }: TestGame, id: string) => sceneOf(w, s, []).townOf(p(id));

  test('of others tell only what can be seen from outside', () => {
    const g = town();
    g.s.works[g.p('foe')] = { ...work };
    g.s.wall[g.p('foe')] = 45;
    expect(townOf(g, 'foe')).toEqual({ buildings: ['city', 'wall'], isHidden: true, work: null, wall: 45, people: 70_000 });
    expect(JSON.stringify(townOf(g, 'foe'))).not.toMatch(/barracks|market|medic/);
    expect(sceneOf(g.w, g.s, []).mostPeople).toBe(70_000);
  });

  test('of the player tell what is being built, those of an ally do not', () => {
    const g = town();
    for (const id of ['home', 'friend']) g.s.works[g.p(id)] = { ...work };
    expect(townOf(g, 'home')).toMatchObject({ buildings: ['city', 'wall', 'barracks', 'market'], isHidden: false, work: 'medic' });
    expect(townOf(g, 'friend')).toMatchObject({ isHidden: false, work: null });
  });

  test('are hidden as soon as the alliance is over', () => {
    const g = town();
    expect(townOf(g, 'friend').isHidden).toBe(false);
    g.s.alliances = [];
    expect(townOf(g, 'friend')).toMatchObject({ isHidden: true, buildings: ['city', 'wall'] });
  });

  test('without any people still give a number to divide by', () => {
    const g = town();
    g.s.people = g.s.people.map(() => 0);
    expect(sceneOf(g.w, g.s, []).mostPeople).toBe(1);
  });
});
