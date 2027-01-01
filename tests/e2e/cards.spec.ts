import { expect, test, type Page } from '@playwright/test';
import type { CardBox } from '../../src/render/cards.ts';
import { mix } from '../../src/render/colors.ts';
import { editJson, tinyPacks, type Files } from '../helpers/tinyPacks.ts';
import { cardsOf, changeState, clickMap, colorsAt, isClose, setOverlayVisible, worldToPage } from './helpers.ts';
import { openCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

/** Me in a and b, an enemy in c, an ally in d. */
const three = (): Files => editJson(tinyPacks(), 'campaigns/thu/campaign.json', (c) => {
  c.factions.push({ id: 'luc', name: 'Phe Lục', color: '#66cc66', capital: 'c' });
  c.owners.c = 'luc';
});
const open = async () => {
  const started = await openCampaign({ PACKS_DIR: await writePacks(three()) });
  await changeState(started.page, (s) => {
    const none = { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0, killedBy: {} };
    s.wars = [{ sides: [0, 2], since: 1, stakes: [none, none], helpers: [[], []], quiet: [0, 0] }];
    s.alliances = [{ sides: [0, 1], until: 99, since: 1 }];
  });
  return started;
};
/** The ribbon of a card, between the number of men and its forked end. */
const ribbonOf = async (page: Page, { x, w, cy, size }: CardBox) => {
  const stage = await page.evaluate(() => { const box = document.querySelector('canvas')!.getBoundingClientRect(); return { x: box.left, y: box.top }; });
  return { x: stage.x + x + w - size * 0.17, y: stage.y + cy + size * 0.24 };
};

test('cards have the colour of the relation, whatever colour their country has', async () => {
  const { app, page } = await open();
  await expect.poll(async () => new Set((await cardsOf(page)).map((card) => card.item.relation)).size).toBe(3);
  await expect.poll(async () => {
    const cards = await cardsOf(page);
    const found = await Promise.all((['self', 'ally', 'enemy'] as const).map(async (relation) => ribbonOf(page, cards.find((card) => card.item.relation === relation)!)));
    const colors = await colorsAt(page, found);
    return ['#1261b5', '#23823a', '#d0142c'].map((hex, i) => isClose(colors[i], mix(hex, '#000000', 0.35), 6) || colors[i]);
  }).toEqual([true, true, true]);
  await app.close();
});

test('occupied land keeps the colour of its owner under stripes of the occupier', async () => {
  const { app, page } = await open();
  await changeState(page, (s) => { s.occupier[2] = 1; });
  await setOverlayVisible(page, false);
  const points = await Promise.all(Array.from({ length: 60 }, (_, i) => worldToPage(page, 3 + i * 0.05, 15)));
  const share = async () => {
    const colors = await colorsAt(page, points);
    return ['#66cc66', '#cc2200'].map((hex) => colors.filter((color) => isClose(color, hex)).length > 10);
  };
  await expect.poll(share).toEqual([true, true]);
  // The stripes belong to the map: after moving it, every point of the land has the colour it had.
  const before = await colorsAt(page, points);
  // By whole pixels: between them the edges of the stripes are mixed anew.
  await page.mouse.move(900, 450);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(820, 450, { steps: 4 });
  await page.mouse.up({ button: 'middle' });
  await page.waitForTimeout(200);
  const after = await colorsAt(page, await Promise.all(Array.from({ length: 60 }, (_, i) => worldToPage(page, 3 + i * 0.05, 15))));
  const same = after.filter((color, i) => color.every((channel, j) => Math.abs(channel - (before[i]?.[j] ?? NaN)) <= 3)).length;
  expect(same).toBeGreaterThan(50);
  await app.close();
});

test('clicking a card selects that corps', async () => {
  const { app, page } = await open();
  await changeState(page, (s) => { s.corps[1]!.at = s.corps[0]!.at; });
  const mine = async () => (await cardsOf(page)).filter((card) => card.item.relation === 'self');
  // Before the change is painted there are two cards as well, but in two provinces.
  await expect.poll(async () => (await mine()).map((card) => card.province)).toEqual([0, 0]);
  for (const card of await mine()) {
    await clickMap(page, await ribbonOf(page, (await mine()).find(({ corps }) => corps === card.corps)!));
    await expect(page.getByRole('main').getByRole('heading', { name: `Quân đoàn ${card.item.number}` })).toBeVisible();
  }
  await app.close();
});

test('experience is shown on the card and explained in the panel', async () => {
  const { app, page } = await open();
  await changeState(page, (s) => { s.corps[0]!.wins = 5.27; });
  await expect.poll(async () => (await cardsOf(page)).find((card) => card.corps === 1)?.item.rank).toBe(2);
  const card = (await cardsOf(page)).find((one) => one.corps === 1)!;
  await clickMap(page, await ribbonOf(page, card));
  const panel = page.getByRole('main').getByRole('region', { name: 'Quân đoàn', exact: true });
  await expect(panel.getByText('Úy, +6%')).toBeVisible();
  await expect(panel.getByText('5,2, lên Tá khi đạt 10')).toBeVisible();
  await app.close();
});
