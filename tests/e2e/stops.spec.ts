import { expect, test, type Page } from '@playwright/test';
import { random } from '../../src/core/random.ts';
import { editJson, tinyPacks, type Files } from '../helpers/tinyPacks.ts';
import { changeState, clickMap, closeStops, leaveGame, mapReady, nextStop, openList, stateOf, stopReady, viewOf, worldToPage } from './helpers.ts';
import { newUserData, openCampaign } from './launch.ts';
import { writePacks } from './packsDir.ts';

const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 68"><style>@keyframes go{to{opacity:.5}}rect{animation:go 1s infinite}</style><rect width="80" height="68" fill="#CLOTH"/><rect x="80" width="80" height="68" fill="#FIELD"/></svg>`;

/** Fails the test when the page reports an error. */
const open = async (change: (files: Files) => void = () => {}, userData = newUserData()) => {
  const files = tinyPacks();
  change(files);
  const started = await openCampaign({ PACKS_DIR: await writePacks(files) }, userData);
  const errors: string[] = [];
  started.page.on('pageerror', (error) => errors.push(error.message));
  started.page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  return { ...started, userData, close: async () => { expect(errors).toEqual([]); await started.app.close(); } };
};
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const popup = (page: Page) => page.locator('.event');
const waiting = (page: Page) => page.locator('.waiting');
/** Panels behind the pop-up are out of reach for the roles, but they are still there. */
const panel = (page: Page, name: string) => page.locator(`.panel[aria-label="${name}"]`);

/** I own a, b and c and stand in a with 3,000 men. The other one is about to take c, where nobody is. */
const attacked = (page: Page) => changeState(page, (s) => {
  s.random = 1;
  s.owner = [1, 1, 1, 2];
  s.occupier = [0, 0, 0, 0];
  s.truces = [];
  s.refusals = [];
  s.wall = s.wall.map(() => 0);
  const stake = { land: { 0: 12, 1: 2, 2: 2, 3: 12 }, capital: 0, landPoints: 60, men: 20_000, killed: 0, killedBy: {} };
  s.wars = [{ sides: [0, 1], since: 1, stakes: [stake, { ...stake, capital: 3 }], helpers: [[], []], quiet: [0, 0] }];
  const corps = (id: number, faction: number, at: number, men: number) => ({ ...s.corps[0]!, id, number: id, faction, at, order: null, engaged: false, resting: false, raised: men, full: men, lost: 0, units: [{ ...s.corps[0]!.units[0]!, men }] });
  s.corps = [corps(1, 0, 0, 3000), { ...corps(2, 1, 3, 15_000), order: { type: 'attack', to: 2 } }];
  s.nextCorpsId = 3;
});
const endTurn = (page: Page) => button(page, 'Hết lượt').click();
const lose = async (page: Page) => {
  await attacked(page);
  await endTurn(page);
  await expect(popup(page)).toBeVisible();
  expect((await stateOf(page)).occupier[2]).toBe(2);
};
/** Whatever the other side may do in that turn: only an offer of peace is left to answer. */
const offered = async (page: Page) => {
  await attacked(page);
  await changeState(page, (s) => { s.peaceOffers = [{ from: 1, terms: null }]; });
  await expect(popup(page)).toBeVisible();
};

test('a province that was lost: who, what it cost, and it can be taken back at once', async () => {
  const { page, close } = await open();
  await lose(page);
  const dialog = page.getByRole('alertdialog', { name: 'Phe Xanh chiếm Tỉnh C', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.sides .flag')).toHaveCount(2);
  await expect(dialog.locator('.figures')).toContainText('Quân đoàn 1, 3.000');
  await expect(dialog.getByRole('button')).toHaveText([/Phe Đỏ/, /Phe Xanh/, /Đánh lấy lạiQuân đoàn 1 tiến công Tỉnh C/, /Xin hòa trắngKhả năng họ nhận: \d+%/, 'Đóng']);
  // The packs of this test have no pictures, and nothing is said about it.
  await expect(dialog.locator('.picture img')).toHaveCount(0);
  await stopReady(page);
  await dialog.getByRole('button', { name: 'Đánh lấy lại' }).click();
  await expect(popup(page)).toHaveCount(0);
  expect((await stateOf(page)).corps.find(({ id }) => id === 1)?.order).toEqual({ type: 'attack', to: 2 });
  await close();
});

test('several things of one turn are gone through one by one, what needs an answer first', async () => {
  const { page, close } = await open();
  await attacked(page);
  await changeState(page, (s) => { s.factions[0]!.money = 0; s.corps[0]!.units[0]!.men = 40_000; });
  await endTurn(page);
  await expect(popup(page)).toContainText('Việc 1 trong 2');
  await changeState(page, (s) => { s.peaceOffers = [{ from: 1, terms: null }]; });
  const title = popup(page).getByRole('heading');
  await expect(title).toHaveText('Phe Xanh xin hòa trắng');
  await expect(popup(page)).toContainText('Việc 1 trong 3');
  await stopReady(page);
  await page.keyboard.press('2');
  await expect(title).toHaveText('Phe Xanh chiếm Tỉnh C');
  await expect(popup(page)).toContainText('Việc 2 trong 3');
  await stopReady(page);
  await button(page, 'Xem việc tiếp theo').click();
  await expect(title).toHaveText('Kho đang âm');
  await expect(popup(page)).toContainText('Việc 3 trong 3');
  await stopReady(page);
  await page.keyboard.press('Space');
  await expect(popup(page)).toHaveCount(0);
  await expect(waiting(page)).toHaveCount(0);
  const { turn, wars } = await stateOf(page);
  expect([turn, wars.length]).toEqual([2, 1]);
  await close();
});

test('an offer of peace waits until it is answered, but can be put aside to look at the map', async () => {
  const { page, close } = await open();
  await offered(page);
  await stopReady(page);
  await page.keyboard.press('Space');
  await expect(popup(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(popup(page)).toHaveCount(0);
  await expect(waiting(page)).toContainText('Phe Xanh xin hòa trắng');
  await clickMap(page, await worldToPage(page, 18, 8));
  await expect(panel(page, 'Tỉnh')).toContainText('Tỉnh B');
  await waiting(page).click();
  await expect(popup(page)).toBeVisible();
  await stopReady(page);
  await button(page, 'Để đó, xem bản đồ').click();
  await expect(popup(page)).toHaveCount(0);
  // Space asks again instead of ending the turn.
  await page.keyboard.press('Space');
  await expect(popup(page)).toBeVisible();
  await stopReady(page);
  await page.keyboard.press('1');
  await expect(popup(page)).toHaveCount(0);
  await expect(waiting(page)).toHaveCount(0);
  const { wars, peaceOffers, turn } = await stateOf(page);
  // Whoever accepts knows that there is peace: it is not told again.
  expect([wars, peaceOffers, turn]).toEqual([[], [], 1]);
  await close();
});

test('whoever refuses an offer is not told about it as if something had gone wrong', async () => {
  const { page, close } = await open();
  await offered(page);
  await stopReady(page);
  await popup(page).getByRole('button', { name: /^Vẫn đánh/ }).click();
  await expect(popup(page)).toHaveCount(0);
  expect((await stateOf(page)).peaceOffers).toEqual([]);
  await expect(page.locator('.problem, .notice.bad')).toHaveCount(0);
  await close();
});

test('an offer is still there after the app was left, and to end the turn is to refuse', async () => {
  const { page, close } = await open();
  await offered(page);
  await stopReady(page);
  await page.keyboard.press('Escape');
  // A command saves the game together with the offer.
  await page.keyboard.press('v');
  await page.keyboard.press('s');
  await expect.poll(async () => (await stateOf(page)).corps[0]?.order).toEqual({ type: 'defend' });
  await leaveGame(page);
  await button(page, /^Chơi tiếp, lượt 1/).click();
  await mapReady(page);
  await expect(page.getByRole('alertdialog', { name: 'Phe Xanh xin hòa trắng' })).toBeVisible();
  await stopReady(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  await expect(page.locator('.turn')).toContainText('Lượt 2');
  const { refusals, wars } = await stateOf(page);
  expect([refusals[0]?.sides, wars.length]).toEqual([[1, 0], 1]);
  await close();
});

test('a peace the player asked for is told when they agree, and when they do not', async () => {
  const { page, close } = await open();
  const ask = async (chance: 'yes' | 'no') => {
    await attacked(page);
    // The stronger side is heard, the weaker one is not.
    await changeState(page, (s, wish) => {
      s.refusals = [];
      s.corps[wish === 'yes' ? 0 : 1]!.units[0]!.men = 90_000;
      s.corps[wish === 'yes' ? 1 : 0]!.units[0]!.men = 1000;
    }, chance);
    if (!await panel(page, 'Ngoại giao').isVisible()) await openList(page, 'Ngoại giao');
    await page.getByRole('region', { name: 'Ngoại giao' }).getByRole('button', { name: /Phe Xanh/ }).first().click();
    await button(page, 'Hòa trắng').click();
  };
  await ask('no');
  await expect(popup(page)).toHaveCount(0);
  expect((await stateOf(page)).refusals).toHaveLength(1);
  await button(page, 'Đóng').click();
  await ask('yes');
  await expect(page.getByRole('alertdialog', { name: 'Phe Xanh nhận hòa trắng' })).toBeVisible();
  await expect(popup(page)).toContainText('Hòa ước giữ');
  await close();
});

test('whoever is turned down from a pop-up is told so', async () => {
  const { page, close } = await open();
  await lose(page);
  await changeState(page, (s) => { s.random = 3; s.corps.find(({ faction }) => faction === 1)!.units[0]!.men = 900_000; });
  await stopReady(page);
  await button(page, /^Xin hòa trắng/).click();
  await expect(popup(page)).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveText('Phe Xanh từ chối hòa trắng với bạn.');
  await close();
});

test('actions that lead somewhere open the right page, and what is left waits in the corner', async () => {
  const { page, close } = await open();
  await attacked(page);
  await changeState(page, (s) => { s.factions[0]!.money = 0; s.corps[0]!.units[0]!.men = 40_000; });
  await endTurn(page);
  await expect(popup(page)).toBeVisible();
  // The flag of the other side leads to their panel.
  await stopReady(page);
  await popup(page).getByRole('button', { name: 'Phe Xanh' }).click();
  await expect(popup(page)).toHaveCount(0);
  await expect(panel(page, 'Nước')).toContainText('Phe Xanh');
  await expect(waiting(page)).toContainText('Kho đang âm');
  await waiting(page).click();
  await stopReady(page);
  await button(page, 'Chỉnh thuế').click();
  await expect(panel(page, 'Thuế')).toBeVisible();
  await expect(waiting(page)).toHaveCount(0);
  await close();
});

test('a corps that is gone leads to the province where most men can be called up', async () => {
  const { page, close } = await open();
  await attacked(page);
  // A handful of men in c, too few to go on after a fight.
  await changeState(page, (s) => {
    const [mine, theirs] = s.corps;
    s.corps = [{ ...mine!, at: 2, units: [{ ...mine!.units[0]!, men: 21 }] }, theirs!];
    s.factions[0]!.money = 100_000;
  });
  await endTurn(page);
  await expect(popup(page)).toBeVisible();
  // They may ask for peace right away, which would come first.
  await changeState(page, (s) => { s.peaceOffers = []; });
  const heading = popup(page).getByRole('heading');
  while (!/tan rã/.test(await heading.innerText())) await nextStop(page);
  await stopReady(page);
  await popup(page).getByRole('button', { name: /^Tuyển quân ở Tỉnh A/ }).click();
  await expect(panel(page, 'Tuyển quân')).toContainText('Tỉnh A');
  await close();
});

test('nothing can be pressed by accident in the moment a pop-up appears', async () => {
  const { page, close } = await open();
  await attacked(page);
  await page.evaluate(() => {
    const seen = (globalThis as any).__seen = [] as string[];
    // Everything a hurried player could still be pressing, right when it comes up.
    new MutationObserver((_, observer) => {
      const box = document.querySelector('.event');
      if (!box) return;
      observer.disconnect();
      for (const code of ['Digit1', 'Space', 'Escape']) dispatchEvent(new KeyboardEvent('keydown', { code, key: code === 'Space' ? ' ' : code.replace('Digit', ''), bubbles: true, cancelable: true }));
      for (const one of box.querySelectorAll('button')) one.click();
      setTimeout(() => seen.push(document.querySelector('.event') ? 'there' : 'gone'), 300);
    }).observe(document.body, { childList: true, subtree: true });
  });
  await endTurn(page);
  await expect.poll(() => page.evaluate(() => (globalThis as any).__seen)).toEqual(['there']);
  await expect(popup(page).getByRole('heading')).toHaveText('Phe Xanh chiếm Tỉnh C');
  expect((await stateOf(page)).corps.find(({ id }) => id === 1)?.order).toBeNull();
  await close();
});

test('no key of the game and no click gets behind a pop-up, and the focus comes back', async () => {
  const { page, close } = await open();
  await attacked(page);
  // The button that ends the turn is off for a moment and loses the focus by itself.
  await button(page, 'Menu').focus();
  await page.keyboard.press('Space');
  await expect(popup(page)).toBeVisible();
  await stopReady(page);
  const { k } = await viewOf(page);
  for (const key of ['n', 'a', '3', ']', '+', 'v']) await page.keyboard.press(key);
  await page.mouse.click(30, 400);
  await expect(popup(page)).toBeVisible();
  await expect(page.locator('.panel')).toHaveCount(0);
  const { turn } = await stateOf(page);
  expect([turn, (await viewOf(page)).k]).toEqual([2, k]);
  // Tab stays inside.
  for (let i = 0; i < 7; i++) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement === document.body || document.querySelector('.event')?.closest('dialog')?.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(popup(page)).toHaveCount(0);
  await expect(button(page, 'Menu')).toBeFocused();
  await close();
});

test('the picture of the pack wears the colours of both countries, and stands still for those who want it', async () => {
  const { page, close } = await open((files) => { files['symbols/kieu-mot/events/lost.svg'] = PICTURE; });
  const source = async () => decodeURIComponent((await popup(page).locator('.picture img').getAttribute('src')) ?? '');
  await lose(page);
  await expect.poll(source).toContain('fill="#cc2200"');
  expect(await source()).toContain('fill="#2255cc"');
  expect(await source()).not.toContain('animation:none');
  await closeStops(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await lose(page);
  await expect.poll(source).toContain('*{animation:none!important}</style></svg>');
  await close();
});

test('when the game is over there is only its end', async () => {
  const { page, close } = await open();
  await attacked(page);
  await changeState(page, (s) => { s.owner = [2, 2, 1, 2]; s.corps = s.corps.slice(1); s.factions[0]!.capital = 2; s.factions[1]!.capital = 3; s.wars[0]!.stakes[0] = { ...s.wars[0]!.stakes[0], land: { 2: 12 }, capital: 2, landPoints: 12, men: 0 }; });
  for (let i = 0; i < 8 && !(await stateOf(page)).outcome; i++) {
    await closeStops(page);
    await endTurn(page);
    await page.waitForTimeout(700);
  }
  expect((await stateOf(page)).outcome).toBe('lost');
  await expect(page.getByRole('dialog', { name: 'Kết thúc ván' })).toBeVisible();
  await expect(popup(page)).toHaveCount(0);
  await expect(waiting(page)).toHaveCount(0);
  await close();
});

test('why an action was refused is said on the pop-up, and goes away with it', async () => {
  const { page, close } = await open();
  await lose(page);
  await stopReady(page);
  // As if a turn were being worked out just then.
  await page.evaluate(() => { (globalThis as any).__e2e.game.dispatch = () => 'busy'; });
  await popup(page).getByRole('button', { name: 'Đánh lấy lại' }).click();
  await expect(popup(page).getByRole('alert')).toHaveText('Đang tính lượt, đợi một chút nhé.');
  await closeStops(page);
  await expect(page.locator('.problem, .notice.bad')).toHaveCount(0);
  await close();
});

test('an alliance that ends after this turn is asked about, and goes on', async () => {
  // Without a third country everybody left would be an ally, and the game would be won.
  const { page, close } = await open((files) => Object.assign(files, editJson(files, 'campaigns/thu/campaign.json', (campaign) => {
    campaign.factions.push({ id: 'luc', name: 'Phe Lục', color: '#66cc66', capital: 'c' });
    campaign.owners.c = 'luc';
  })));
  await changeState(page, (s) => {
    s.wars = [];
    s.turn = 30;
    s.alliances = [{ sides: [0, 1], until: 32, since: 1 }];
    s.opinions = { '0-1': 100 };
    // It asks for itself only when it has a ticket.
    s.factions[1]!.tickets = 0;
    s.factions[0]!.tickets = 1;
  });
  await expect(popup(page)).toHaveCount(0);
  await endTurn(page);
  const dialog = page.getByRole('alertdialog', { name: 'Liên minh với Phe Xanh hết hạn sau lượt này', exact: true });
  await expect(dialog).toBeVisible();
  // A roll of the dice that any chance passes.
  let seed = 0;
  while (random({ random: seed }) >= 0.05) seed++;
  await changeState(page, (s, given) => { s.random = given; }, seed);
  await expect(dialog.getByRole('button', { name: /^Tái liên minh/ })).toContainText(/1 phiếu · nhận lời \d+%/);
  await stopReady(page);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/gia-han.png` });
  await dialog.getByRole('button', { name: /^Tái liên minh/ }).click();
  await expect(popup(page)).toHaveCount(0);
  expect((await stateOf(page)).alliances).toEqual([{ sides: [0, 1], until: 67, since: 1 }]);
  await openList(page, 'Ngoại giao');
  await page.getByRole('region', { name: 'Ngoại giao' }).getByRole('button', { name: /Phe Xanh/ }).click();
  await expect(panel(page, 'Nước').getByRole('button', { name: 'Phe Đỏ: Liên minh, còn 36 lượt', exact: true })).toBeVisible();
  await close();
});

test('what ends can be left to end, and is not asked about again in that turn', async () => {
  const { page, close } = await open();
  await changeState(page, (s) => { s.wars = []; s.alliances = []; s.turn = 31; s.truces = [{ sides: [0, 1], until: 32 }]; s.factions[0]!.tickets = 0; });
  await expect(popup(page)).toContainText('Hòa bình với Phe Xanh hết hạn sau lượt này');
  await expect(popup(page)).toContainText('Chưa gia hạn được: Hết phiếu ngoại giao.');
  await stopReady(page);
  await page.keyboard.press('Escape');
  await expect(popup(page)).toHaveCount(0);
  await changeState(page, (s) => { s.factions[0]!.money = 5; });
  await expect(popup(page)).toHaveCount(0);
  await endTurn(page);
  await expect.poll(async () => (await stateOf(page)).truces).toEqual([]);
  await close();
});

/** At peace and liked, with a roll of the dice that is meant. */
const befriended = async (page: Page, isMeant: (roll: number) => boolean) => {
  let seed = 0;
  while (!isMeant(random({ random: seed } as Parameters<typeof random>[0]))) seed++;
  await changeState(page, (s, roll) => {
    s.wars = [];
    s.truces = [];
    s.opinions = { '0-1': 80 };
    s.factions[0]!.tickets = 2;
    // Somebody who is no friend, or the game would be won at once.
    s.factions.push({ ...s.factions[1]!, id: 'rebels-1', name: 'Phe Ba', isRebel: true, capital: 2 });
    s.owner[2] = 3;
    s.random = roll;
  }, seed);
  await openList(page, 'Ngoại giao');
  await panel(page, 'Ngoại giao').getByRole('button', { name: /Phe Xanh/ }).first().click();
};

test('a new ally is told with a picture, and leads to its page', async () => {
  const { page, close } = await open((files) => { files['symbols/kieu-mot/events/allied.svg'] = PICTURE; });
  await befriended(page, (roll) => roll < 0.05);
  await button(page, 'Liên minh').click();
  await expect(page.getByRole('alertdialog', { name: 'Phe Xanh nhận lời liên minh', exact: true })).toBeVisible();
  await expect(popup(page).locator('.picture img')).toBeVisible();
  await expect(popup(page)).toContainText('Đồng minh của bạn1 nước');
  await stopReady(page);
  await button(page, /^Xem nước này/).click();
  await expect(popup(page)).toHaveCount(0);
  await expect(waiting(page)).toHaveCount(0);
  await expect(panel(page, 'Nước').getByRole('region', { name: 'Đồng minh' }).getByRole('button', { name: /^Phe Đỏ: Liên minh, còn \d+ lượt$/ })).toBeVisible();
  await close();
});

test('whoever does not want an alliance says so at once, and when to ask again', async () => {
  const { page, close } = await open();
  await befriended(page, (roll) => roll > 0.99);
  await button(page, 'Liên minh').click();
  await expect(page.getByRole('alert')).toHaveText('Phe Xanh từ chối liên minh với bạn. 5 lượt nữa mới hỏi lại được.');
  await expect(popup(page)).toHaveCount(0);
  await expect(button(page, /^Liên minh/).first()).toBeDisabled();
  await close();
});

/** The other one is my ally, at war with my neighbour, and calls me. */
const calledUpon = (page: Page) => changeState(page, (s) => {
  const [me, pal] = [s.player, s.factions.findIndex((_, i) => i !== s.player)] as [number, number];
  s.factions = [...s.factions, { ...structuredClone(s.factions[pal]!), id: 'third', name: 'Phe Vàng', capital: 2 }];
  const foe = s.factions.length - 1;
  s.owner = [me + 1, me + 1, foe + 1, pal + 1];
  s.occupier = [0, 0, 0, 0];
  s.truces = [];
  s.refusals = [];
  s.alliances = [{ sides: [me, pal], until: s.turn + 30, since: 1 }];
  const stake = { land: { 2: 10 }, capital: 2, landPoints: 10, men: 1000, killed: 0, killedBy: {} };
  s.wars = [{ sides: [pal, foe], since: s.turn, stakes: [stake, stake], helpers: [[], []], quiet: [0, 0] }];
  s.opinions = { [`${Math.min(me, pal)}-${Math.max(me, pal)}`]: 50 };
  s.calls = [{ from: pal, on: foe }];
});
/** The change of friendliness is kept for each pair of countries that differs from the start. */
const friendliness = async (page: Page) => (await stateOf(page)).opinions['0-1'];

test('called by an ally: no costs friendliness, and the war stays somebody else\'s', async () => {
  const { page, close } = await open();
  await calledUpon(page);
  const dialog = page.getByRole('alertdialog', { name: 'Phe Xanh gọi bạn cùng đánh Phe Vàng', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('img', { name: /^Sức hai phe: Phe Xanh \d+, Phe Vàng \d+$/ })).toBeVisible();
  await stopReady(page);
  // It can wait, but it does not go away.
  await page.keyboard.press('Escape');
  await expect(waiting(page)).toContainText('Chưa trả lời. Hết lượt này là từ chối');
  await waiting(page).click();
  await stopReady(page);
  await dialog.getByRole('button', { name: /^Từ chối\s*−15 thân thiện với Phe Xanh$/ }).click();
  await expect(popup(page)).toHaveCount(0);
  expect(await friendliness(page)).toBe(35);
  expect((await stateOf(page)).wars[0]!.helpers).toEqual([[], []]);
  await close();
});

test('called by an ally: yes brings the player into the war at once', async () => {
  const { page, close } = await open();
  await calledUpon(page);
  await stopReady(page);
  await button(page, /^Tham chiến/).click();
  await expect(popup(page)).toHaveCount(0);
  const { wars, player } = await stateOf(page);
  expect(wars[0]!.helpers[0].map(({ faction }) => faction)).toEqual([player]);
  await expect(page.getByRole('region', { name: 'Chiến tranh của bạn', exact: true })).toContainText('0%');
  await close();
});
