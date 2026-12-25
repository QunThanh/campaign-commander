import { expect, test, type Page } from '@playwright/test';
import { cardsOf, changeState, clickMap, colorsAt, isClose, mapReady, openList, setOverlayVisible, stateOf, worldToPage, type E2EHook } from './helpers.ts';
import { launchApp, newUserData } from './launch.ts';

type HookWindow = typeof globalThis & { __e2e?: E2EHook };
const SHOTS = 'test-results';
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const question = (page: Page, name: string) => page.getByRole('alertdialog', { name, exact: true });

/** A new game as the lord whose capital is a port. */
async function openAtCoast(userData = newUserData()) {
  const started = await launchApp({}, userData);
  const { page } = started;
  await page.getByRole('button', { name: 'Ván mới: ' }).first().click();
  await page.getByRole('radio', { name: 'Trần Lãm' }).check();
  await button(page, 'Bắt đầu').click();
  await mapReady(page);
  return started;
}

const placeOf = (page: Page, id: string) => page.evaluate((wanted) => {
  const { provinces, seas } = (globalThis as HookWindow).__e2e!.game.bundle.map;
  const places = [...provinces, ...seas];
  const at = places.findIndex((place) => place.id === wanted);
  const { x, y } = places[at]!;
  return { at, x, y };
}, id);

const lookAt = (page: Page, x: number, y: number, k: number) => page.evaluate(([wx, wy, zoom]) => {
  const { view, moveTo } = (globalThis as HookWindow).__e2e!;
  const v = view();
  moveTo({ ...v, k: zoom!, x: wx! - (v.w + 440) / zoom! / 2, y: wy! - v.h / zoom! / 2 });
}, [x, y, k]);

const endTurn = async (page: Page, next: number) => {
  await button(page, 'Hết lượt').click();
  await expect(page.getByText(`Lượt ${next}`, { exact: true })).toBeVisible();
  await expect(button(page, 'Hết lượt')).toBeEnabled();
};

/** Clicks open water of a zone, away from its cards. */
const clickZone = async (page: Page, { x, y }: { x: number; y: number }) => clickMap(page, await worldToPage(page, x - 20, y + 45));

/** One corps of ours, strong enough for anything, at the given place. */
const alone = (page: Page, at: number) => changeState(page, (s, place) => {
  const mine = s.corps.find(({ faction }) => faction === s.player)!;
  s.corps = [...s.corps.filter(({ faction }) => faction !== s.player), { ...mine, at: place, order: null, units: [{ ...mine.units[0]!, men: 9000 }], full: 9000, raised: 9000 }];
}, at);

test('zones can be chosen, and corps at sea stand on ships', async () => {
  const { app, page } = await openAtCoast();
  const zone = await placeOf(page, 'tay-bac-vinh');
  await alone(page, zone.at);
  await lookAt(page, zone.x, zone.y, 1.6);
  const ships = (await cardsOf(page)).filter(({ province }) => province === zone.at);
  expect(ships.map(({ item }) => item.atSea)).toEqual([true]);

  await setOverlayVisible(page, false);
  const water = async () => (await colorsAt(page, [await worldToPage(page, zone.x - 20, zone.y + 45)]))[0];
  expect(isClose(await water(), '#d7ebf3')).toBe(true);
  await clickZone(page, zone);
  await expect.poll(async () => isClose(await water(), '#d7ebf3')).toBe(false);
  const panel = page.getByRole('region', { name: 'Vùng biển', exact: true });
  await expect(panel.getByRole('heading', { name: 'Tây bắc vịnh' })).toBeVisible();
  await expect(panel).toContainText('ai cũng vào được');
  // There is no land to look into.
  await expect(button(page, 'Vào tỉnh')).toBeDisabled();
  await panel.getByRole('button', { name: /^Quân đoàn 1, 9\.000 quân/ }).click();
  const corps = page.getByRole('region', { name: 'Quân đoàn', exact: true });
  await expect(corps).toContainText('Đang ở Tây bắc vịnh');
  await expect(corps).toContainText('Lương gấp đôi vì ở trên biển.');
  await expect(button(page, 'Giải tán')).toBeDisabled();
  await setOverlayVisible(page, true);
  await page.screenshot({ path: `${SHOTS}/sea-corps.png` });
  await app.close();
});

test('a port has its price', async () => {
  const { app, page } = await openAtCoast();
  const place = await placeOf(page, 'hai-thanh');
  await lookAt(page, place.x, place.y, 1.6);
  await clickMap(page, await worldToPage(page, place.x, place.y + 8));
  await button(page, 'Dựng công trình').click();
  await expect(button(page, 'Dựng Cảng')).toContainText('1.500');
  await expect(button(page, 'Dựng Cảng')).toContainText('+100 tiền mỗi lượt');
  await page.screenshot({ path: `${SHOTS}/sea-port.png` });
  await button(page, 'Dựng Cảng').click();
  expect((await stateOf(page)).works[place.at]).toMatchObject({ building: 'cang', left: 3 });
  await app.close();
});

test('a corps embarks after a question, stays at sea through a save, and lands', async () => {
  const userData = newUserData();
  const first = await openAtCoast(userData);
  let { page } = first;
  const [port, zone, beach] = [await placeOf(page, 'bo-hai-khau'), await placeOf(page, 'tay-bac-vinh'), await placeOf(page, 'dai-hoang')];
  await alone(page, port.at);
  await openList(page, 'Quân của bạn');
  await page.getByRole('button', { name: /^Quân đoàn 1/ }).first().click();
  await lookAt(page, zone.x, zone.y, 1.6);
  await button(page, 'Di chuyển').click();
  await page.screenshot({ path: `${SHOTS}/sea-targets.png` });
  await clickZone(page, zone);
  await expect(question(page, 'Đi đường biển')).toContainText('Đi đường biển mất 1 lượt, trong đó 1 lượt ở trên biển.');
  await page.screenshot({ path: `${SHOTS}/sea-question.png` });
  // Space must not end the turn behind the question.
  await page.keyboard.press('Space');
  await page.keyboard.press('Escape');
  await expect(question(page, 'Đi đường biển')).toHaveCount(0);
  expect((await stateOf(page)).turn).toBe(1);
  await clickZone(page, zone);
  await question(page, 'Đi đường biển').getByRole('button', { name: 'Đi đường biển' }).click();
  const mine = async () => { const s = await stateOf(page); return s.corps.find(({ faction }) => faction === s.player)!; };
  expect((await mine()).order).toEqual({ type: 'move', to: zone.at });
  await endTurn(page, 2);
  expect(await mine()).toMatchObject({ at: zone.at, order: null });
  const before = await stateOf(page);
  await first.app.close();

  const again = await launchApp({}, userData);
  page = again.page;
  await page.getByRole('button', { name: 'Chơi tiếp, lượt 2' }).click();
  await mapReady(page);
  expect(await stateOf(page)).toEqual(before);

  await openList(page, 'Quân của bạn');
  await page.getByRole('button', { name: /^Quân đoàn 1/ }).first().click();
  await lookAt(page, zone.x, zone.y, 1.6);
  await button(page, 'Tiến công').click();
  await clickMap(page, await worldToPage(page, beach.x, beach.y + 8));
  await question(page, 'Tuyên chiến').getByRole('button', { name: 'Tuyên chiến' }).click();
  // It is at sea already, so there is nothing more to ask.
  await expect(question(page, 'Đi đường biển')).toHaveCount(0);
  expect((await mine()).order).toEqual({ type: 'attack', to: beach.at });
  await page.screenshot({ path: `${SHOTS}/sea-landing.png` });
  await endTurn(page, 3);
  await openList(page, 'Nhật ký');
  await expect(page.getByRole('region', { name: 'Nhật ký' })).toContainText(/đổ bộ (thành công )?vào Đại Hoàng/);
  await again.app.close();
});

test('war is declared before the way by sea is asked about, and both have to be agreed to', async () => {
  const { app, page } = await openAtCoast();
  const [port, target] = [await placeOf(page, 'bo-hai-khau'), await placeOf(page, 'cuu-chan')];
  await alone(page, port.at);
  await openList(page, 'Quân của bạn');
  await page.getByRole('button', { name: /^Quân đoàn 1/ }).first().click();
  await lookAt(page, target.x, target.y, 1.6);
  await button(page, 'Tiến công').click();
  await clickMap(page, await worldToPage(page, target.x, target.y + 8));
  await question(page, 'Tuyên chiến').getByRole('button', { name: 'Tuyên chiến' }).click();
  await expect(question(page, 'Đi đường biển')).toContainText('Chưa chiếm được thì quân ở lại trên biển');
  const mine = async () => { const s = await stateOf(page); return s.corps.find(({ faction }) => faction === s.player)!; };
  expect((await mine()).order).toBeNull();
  await question(page, 'Đi đường biển').getByRole('button', { name: 'Đi đường biển' }).click();
  expect((await mine()).order).toEqual({ type: 'attack', to: target.at });
  await page.screenshot({ path: `${SHOTS}/sea-arrow.png` });
  await app.close();
});
