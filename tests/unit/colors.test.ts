import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { cardColors, distance, mix, ringAround, ringOn, RINGS } from '../../src/render/colors.ts';

const style = { clothColor: '#1261b5', allyColor: '#23823a', enemyColor: '#d0142c', neutralColor: '#c3c8cd', ink: '#1b1a18' } as never;

test('mixing goes from one colour to the other', () => {
  expect([mix('#000000', '#ffffff', 0), mix('#000000', '#ffffff', 0.5), mix('#000000', '#ffffff', 1), mix('#0a0000', '#000000', 0.5)]).toEqual(['#000000', '#808080', '#ffffff', '#050000']);
});

test('cards have the colour of their side, others are silver, and what is written on them can be read', () => {
  expect((['self', 'ally', 'enemy', 'other'] as const).map((relation) => cardColors(style, relation)).map(({ frame, text }) => [frame, text]))
    .toEqual([['#1261b5', '#ffffff'], ['#23823a', '#ffffff'], ['#d0142c', '#ffffff'], ['#c3c8cd', '#1b1a18']]);
});

test('the ring is gold wherever gold can be seen, and another colour where it cannot', () => {
  expect(['#9fbfe8', '#f4cf52', '#d6cc7c'].map(ringOn)).toEqual([RINGS[0], RINGS[1], RINGS[1]]);
  // A country of several colours has one ring.
  expect([ringAround(['#9fbfe8', '#8c9cf2']), ringAround(['#9fbfe8', '#f4cf52'])]).toEqual([RINGS[0], RINGS[1]]);
  expect(distance('#000000', '#ffffff')).toBeCloseTo(100, 1);
  expect(distance('#9fbfe8', '#9fbfe8')).toBe(0);
});

test('the ring stands out from every colour a country of the packs can have', () => {
  const read = (file: string) => JSON.parse(readFileSync(path.join('packs', file), 'utf8'));
  const campaigns = readdirSync('packs/campaigns').filter((id) => !id.startsWith('.')).map((id) => read(`campaigns/${id}/campaign.json`));
  const kits = readdirSync('packs/symbols').filter((id) => !id.startsWith('.')).map((id) => read(`symbols/${id}/flags.json`));
  const colors: string[] = [...campaigns.flatMap(({ factions, chieftains, rebels }) => [...factions.map(({ color }: { color: string }) => color), ...(chieftains?.colors ?? []), ...(rebels?.colors ?? [])]), ...kits.flatMap(({ paints }) => paints)];
  expect(colors.length).toBeGreaterThan(40);
  expect(colors.filter((color) => distance(ringOn(color), color) < 30)).toEqual([]);
});
