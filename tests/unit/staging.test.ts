import { describe, expect, test } from 'vitest';
import type { Relation } from '../../src/core/diplomacy.ts';
import type { Point } from '../../src/core/packs/types.ts';
import { cardBoxAt, type CardBox } from '../../src/render/cards.ts';
import { actorsAt, enginePosts, isOnStage, type PartyPlaces, type Stand } from '../../src/render/battle/staging.ts';
import { SETTLE, smokeTime, watchTime } from '../../src/render/battle/timing.ts';
import type { Fight, Party, Siege } from '../../src/render/fights.ts';
import { unknownCard, type CardItem } from '../../src/render/scene.ts';

const PLACE = 7;
const FROM = 3;
const card = (relation: Relation, men: number | null, corps: number | null = null, province = PLACE): CardItem => ({ ...unknownCard(province, relation, false), corps, number: corps, men });
const party = (more: Partial<Party> = {}): Party => ({ relation: 'enemy', card: card('enemy', 3200), corps: [], from: null, rides: false, lost: 980, now: { corps: [], relations: ['enemy'] }, ...more });
const mine = (more: Partial<Party> = {}): Party => party({ relation: 'self', card: card('self', 5000, 1, FROM), corps: [1], from: FROM, lost: 420, now: { corps: [1], relations: [] }, ...more });
const fight = (more: Partial<Fight> = {}): Fight => ({ place: PLACE, atSea: false, attacker: mine(), defender: party(), attackerWon: true, siege: null, ...more });
const siege = (more: Partial<Siege> = {}): Siege => ({ hurt: 15, breaks: true, storms: false, by: 'self', engines: FROM, ...more });
const bombarded = fight({ attacker: null, siege: siege(), attackerWon: false });
const stormed = fight({ siege: siege({ storms: true }) });

const widthOf = (text: string, size: number) => text.length * size * 0.45;
const boxOf = (item: CardItem, cx: number, cy: number): CardBox => cardBoxAt(item, cx, cy, 27, widthOf);
const middle: Point = [400, 300];
const stand: Stand = { middle, scale: 1, hasGuns: false, boxOf };
const starts: PartyPlaces = { attacker: [330, 340], defender: [400, 300] };
const home: PartyPlaces = { attacker: [402, 296], defender: null };
const at = (t: number, one = fight(), from = starts, to = home) => actorsAt(one, t, stand, from, to);
const boxesAt = (t: number, one = fight(), from = starts) => at(t, one, from).map(({ item, cx, cy }) => boxOf(item, cx, cy));

describe('where the cards of a scene are', () => {
  test('they start where they were, and end where the turn has put them', () => {
    expect(at(0)).toMatchObject([{ cx: 330, cy: 340, alpha: 1 }, { cx: 400, cy: 300, alpha: 1 }]);
    expect(at(1800 + SETTLE)[0]).toMatchObject({ cx: 402, cy: 296, alpha: 1 });
    expect(at(1800 + SETTLE, fight({ attackerWon: false }), starts, { attacker: [320, 350], defender: [400, 300] })).toMatchObject([{ cx: 320, cy: 350 }, { cx: 400, cy: 300 }]);
  });

  test('they stand on two sides and do not touch while they fight', () => {
    for (const t of [450, 700, 1200, 1700]) {
      const [a, d] = boxesAt(t);
      expect(a!.x + a!.w).toBeLessThan(d!.x);
    }
    const [a, d] = boxesAt(450, fight(), { ...starts, attacker: [470, 340] });
    expect(d!.x + d!.w).toBeLessThan(a!.x);
  });

  test('an attacker from out of sight stands on the right and appears there', () => {
    const hidden = fight({ attacker: party({ card: card('enemy', null) }), defender: mine({ card: card('self', 2600, 1), from: null }) });
    const [first] = at(0, hidden, { ...starts, attacker: null });
    const [later] = at(450, hidden, { ...starts, attacker: null });
    expect(first!.alpha).toBe(0);
    expect(later).toMatchObject({ alpha: 1 });
    expect(later!.cx).toBeGreaterThan(middle[0]);
  });

  test('the men go down to what is left, "?" stays "?", and so does who is not told of', () => {
    expect(at(0)[0]!.item.men).toBe(5000);
    expect(at(2000)[0]!.item.men).toBe(4580);
    expect(at(1100)[0]!.item.men).toBeLessThan(5000);
    const hidden = fight({ defender: party({ card: card('enemy', null) }) });
    expect([0, 1100, 2000].map((t) => at(t, hidden)[1]!.item.men)).toEqual([null, null, null]);
    expect(at(2000, fight({ defender: party({ lost: null }) }))[1]).toMatchObject({ lost: null, item: { men: 3200 } });
    // Only a part of them fought, or a clash went before: never fewer than nobody.
    expect(at(2000, fight({ defender: party({ lost: 9000 }) }))[1]!.item.men).toBe(0);
  });

  test('a corps that is gone fades and is not there after the scene', () => {
    expect(at(1800)[1]!.alpha).toBe(1);
    expect(at(1800 + SETTLE / 2)[1]!.alpha).toBeCloseTo(0.5);
    expect(at(1800 + SETTLE)[1]!.alpha).toBe(0);
  });

  test('a side without a card has none', () => {
    expect(at(500, fight({ defender: party({ card: null }) })).map(({ item }) => item.relation)).toEqual(['self']);
  });
});

describe('a siege', () => {
  test('the defenders step aside from the wall and come back', () => {
    const back: PartyPlaces = { attacker: null, defender: [400, 300] };
    expect(at(0, bombarded, starts, back)).toMatchObject([{ cx: 400, cy: 300 }]);
    expect(at(900, bombarded, starts, back)[0]!.cx).toBeGreaterThan(middle[0] + 70);
    expect(at(1900 + SETTLE, bombarded, starts, back)).toMatchObject([{ cx: 400, cy: 300, alpha: 1 }]);
  });

  test('who storms waits until the wall is about to fall', () => {
    expect(at(450, stormed)[0]).toMatchObject({ cx: 330, cy: 340 });
    expect(at(1000, stormed)[0]!.cx).toBeLessThan(middle[0] - 70);
    expect(at(2500 + SETTLE, stormed)[0]).toMatchObject({ cx: 402, cy: 296, item: { men: 4580 } });
  });
});

describe('where the engines stand', () => {
  /** What an engine with its feet at a post covers. */
  const covers = ([x, y]: Point, box: { x: number; y: number; w: number; h: number }) => x + 26 > box.x && x - 26 < box.x + box.w && y + 8 > box.y && y - 48 < box.y + box.h;
  test.each([[[-240, 60]], [[-95, 5]], [[95, 5]], [[-60, -90]], [[0, 80]], [[130, -40]]] as [Point][])('with their corps at %j they hide neither its card nor the wall', (camp) => {
    const dir = camp[0] <= 0 ? 1 : -1;
    const posts = enginePosts(boxOf(card('self', 1500, 4), ...camp), dir, false);
    expect(posts).toHaveLength(2);
    for (const post of posts) {
      expect(covers(post, boxOf(card('self', 1500, 4), ...camp))).toBe(false);
      expect(-dir * post[0]).toBeGreaterThanOrEqual(92);
    }
  });
  test('in a storm they leave room for the card of those who wait to run', () => {
    for (const camp of [[-240, -40], [-95, 5], [95, -60]] as Point[]) {
      const dir = camp[0] <= 0 ? 1 : -1;
      const box = boxOf(card('self', 5000, 1), 0, 0);
      const x = -dir * (70 + (dir > 0 ? box.x + box.w : -box.x));
      for (const post of enginePosts(boxOf(card('self', 1500, 4), ...camp), dir, true)) expect(covers(post, boxOf(card('self', 5000, 1), x, -36))).toBe(false);
    }
  });
});

describe('what the map leaves to the scene', () => {
  const box = (item: CardItem) => boxOf(item, 0, 0);
  test('a card on stage is not drawn twice, and none stays hidden', () => {
    const own = box(card('self', 5000, 1));
    for (const [one, long] of [[fight(), 1800], [stormed, 2500]] as const) {
      expect([0, long, long + SETTLE - 1, long + SETTLE].map((t) => isOnStage(one, own, t))).toEqual([true, true, true, false]);
    }
    expect(isOnStage(fight(), box(card('self', 900, 2)), 100)).toBe(false);
  });
  test('of others it takes the card in the province and where they came from', () => {
    const one = fight({ attacker: party({ from: FROM }), defender: mine({ from: null }) });
    expect([card('enemy', 2800), card('enemy', 800, null, FROM), card('enemy', 800, null, 5), card('other', 700)].map((item) => isOnStage(one, box(item), 100))).toEqual([true, true, false, false]);
  });
  test('who has changed sides or made peace in that turn is not drawn twice either', () => {
    const joined = fight({ defender: party({ now: { corps: [9], relations: [] } }) });
    expect(isOnStage(joined, box(card('self', 3200, 9)), 100)).toBe(true);
    const peace = fight({ defender: party({ now: { corps: [], relations: ['other'] } }) });
    expect(isOnStage(peace, box(card('other', 3200)), 100)).toBe(true);
    // Another enemy who has just come there.
    expect(isOnStage(peace, box(card('enemy', 900)), 100)).toBe(false);
  });
  test('while only engines fire, their card stays on the map', () => {
    expect(isOnStage(bombarded, box(card('self', 1500, 4, FROM)), 100)).toBe(false);
    expect(isOnStage(bombarded, box(card('enemy', 3200)), 100)).toBe(true);
  });
});

test.each([['a battle', fight(), 1800, 3600], ['a siege', bombarded, 1900, 3700], ['a storm', stormed, 2500, 4300]] as const)('%s is watched for %3$i ms', (_, one, watch, smoke) => {
  expect([watchTime(one), smokeTime(one)]).toEqual([watch, smoke]);
});
