import { expect, test } from 'vitest';
import { anchorsAt } from '../../src/render/anchors.ts';
import { Crossings } from '../../src/render/crossings.ts';
import type { OrderItem } from '../../src/render/scene.ts';
import { testGame } from '../helpers/world.ts';

const { bundle } = testGame({ links: 'a-b', seas: 'bay', seaLinks: 'a-bay', factions: { me: 'a' } }).w;
const spotOf = (province: number) => ({ x: 100 + province, y: 200, scale: 0.05 });

test('close by, things stand at the town; elsewhere and at sea in the middle of their place', () => {
  const [near, close] = [anchorsAt(bundle, 'near', spotOf), anchorsAt(bundle, 'close', spotOf)];
  const [middle, zone] = [bundle.map.provinces[1]!, bundle.map.seas[0]!];
  expect(near(1)).toEqual([middle.x, middle.y]);
  expect(close(1)).toEqual([101, 200]);
  expect([near(2), close(2)]).toEqual([[zone.x, zone.y], [zone.x, zone.y]]);
  expect([near(99), close(99), close(-1)]).toEqual([null, null, null]);
});

test('arrows run from town to town close by', () => {
  const order = { type: 'move', corps: 1, path: [0, 1], stops: [{ at: 1, turn: 1, fight: false }], turns: 1, relation: 'self', isMain: true } as unknown as OrderItem;
  const route = new Crossings(bundle.map, anchorsAt(bundle, 'close', spotOf)).routeOf(order);
  expect([route[0], route.at(-1)]).toEqual([[100, 200], [101, 200]]);
});
