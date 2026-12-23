import { expect, test } from 'vitest';
import { cardColors, mix } from '../../src/render/colors.ts';

const style = { clothColor: '#1261b5', allyColor: '#23823a', enemyColor: '#d0142c', neutralColor: '#c3c8cd', ink: '#1b1a18' } as never;

test('mixing goes from one colour to the other', () => {
  expect([mix('#000000', '#ffffff', 0), mix('#000000', '#ffffff', 0.5), mix('#000000', '#ffffff', 1), mix('#0a0000', '#000000', 0.5)]).toEqual(['#000000', '#808080', '#ffffff', '#050000']);
});

test('cards have the colour of their side, others are silver, and what is written on them can be read', () => {
  expect((['self', 'ally', 'enemy', 'other'] as const).map((relation) => cardColors(style, relation)).map(({ frame, text }) => [frame, text]))
    .toEqual([['#1261b5', '#ffffff'], ['#23823a', '#ffffff'], ['#d0142c', '#ffffff'], ['#c3c8cd', '#1b1a18']]);
});
