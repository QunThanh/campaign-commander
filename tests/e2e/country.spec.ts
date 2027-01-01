import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { changeState, clickMap, openList, screenOf, stateOf, type E2EHook } from './helpers.ts';
import { openCampaign } from './launch.ts';

const hud = (page: Page) => page.locator('.hud');
const button = (page: Page, name: string | RegExp) => hud(page).getByRole('button', { name, exact: true });
const works = (page: Page) => hud(page).getByRole('region', { name: 'Xây dựng' });
const row = (page: Page, name: string) => works(page).getByRole('button', { name, exact: true });
const treasury = (page: Page) => hud(page).getByRole('img', { name: /^Tiền: / });
const moneyOf = async (page: Page) => { const s = await stateOf(page); return s.factions[s.player]!.money; };
const openCountry = (page: Page) => hud(page).locator('.home .flag').click();
const endTurn = async (page: Page) => {
  const { turn } = await stateOf(page);
  await button(page, 'Hết lượt').click();
  await expect.poll(async () => (await stateOf(page)).turn).toBe(turn + 1);
  await expect(button(page, 'Hết lượt')).toBeEnabled();
};
/** Nobody bothers the player, and money is no matter unless given. */
const rich = (page: Page, money = 10_000) => changeState(page, (s, given) => { s.factions[s.player]!.money = given!; }, money);
/** Own provinces without a building, with their names. */
const without = (page: Page, building: string) => page.evaluate((id) => {
  const { state, bundle } = (globalThis as unknown as { __e2e: E2EHook }).__e2e.game;
  return state.owner.flatMap((owner, i) => (owner === state.player + 1 && !state.buildings[i]?.includes(id) ? [{ index: i, name: bundle.map.provinces[i]!.name }] : []));
}, building);

test('a province starts a building with a click and gives it up with another one', async () => {
  const { app, page } = await openCampaign();
  const [site] = await without(page, 'cho');
  await openCountry(page);
  await button(page, 'Xây dựng').click();
  await works(page).getByRole('button', { name: 'Chợ', exact: true }).click();
  await row(page, site!.name).click();
  await expect(row(page, site!.name)).toContainText('còn 2 lượt');
  expect(await moneyOf(page)).toBe(300);
  await row(page, site!.name).click();
  await expect(row(page, site!.name)).not.toContainText('còn 2 lượt');
  expect(await moneyOf(page)).toBe(1500);

  // It stands after two turns, and the page stays open all the while.
  await row(page, site!.name).click();
  await endTurn(page);
  await expect(row(page, site!.name)).toContainText('còn 1 lượt');
  // Now something would be lost, so it asks.
  await row(page, site!.name).click();
  const question = works(page).getByRole('alertdialog', { name: 'Hủy xây' });
  await expect(question).toContainText('chỉ nhận lại 600 trong 1.200 tiền');
  const { turn } = await stateOf(page);
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);
  expect((await stateOf(page)).turn).toBe(turn);
  await question.getByRole('button', { name: 'Xây tiếp' }).click();
  await expect(question).toHaveCount(0);
  await endTurn(page);
  await expect(works(page)).toBeVisible();
  await expect(row(page, site!.name)).toHaveCount(0);
  expect((await stateOf(page)).buildings[site!.index]).toContain('cho');
  await app.close();
});

test('building everywhere takes what its button says', async () => {
  const { app, page } = await openCampaign();
  await rich(page, 3000);
  await openCountry(page);
  await button(page, 'Xây dựng').click();
  await works(page).getByRole('button', { name: 'Chợ', exact: true }).click();
  await row(page, 'Xây ở tất cả: 2 tỉnh, 2.400 tiền').click();
  expect(await moneyOf(page)).toBe(600);
  expect((await stateOf(page)).works.filter((work) => work?.building === 'cho')).toHaveLength(2);
  await expect(row(page, 'Xây ở tất cả')).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(works(page).getByRole('button', { name: 'Chợ', exact: true })).toContainText('2 tỉnh đang xây');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Xây dựng')).toContainText('2 đang xây');
  await app.close();
});

test('walls that fall can be put up again without asking', async () => {
  const { app, page } = await openCampaign();
  await openCountry(page);
  const tick = hud(page).getByRole('checkbox', { name: 'Tự sửa khi tường sập' });
  await expect(tick).not.toBeChecked();
  await tick.click();
  await expect(tick).toBeChecked();
  await page.keyboard.press('Escape');
  await expect(tick).toHaveCount(0);
  await openCountry(page);
  await expect(tick).toBeChecked();
  expect((await stateOf(page)).autoRepair).toBe(true);
  await app.close();
});

test('the level of the taxes changes what the next turn brings', async () => {
  const { app, page } = await openCampaign();
  await openCountry(page);
  await expect(hud(page).getByText(/^Hạng \d+\/\d+$/)).toBeVisible();
  const before = await treasury(page).textContent();
  await button(page, 'Thuế').click();
  await expect(button(page, 'Vừa')).toHaveAttribute('aria-pressed', 'true');
  await button(page, 'Cao').click();
  await expect(button(page, 'Cao')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'Vừa')).toHaveAttribute('aria-pressed', 'false');
  expect(await treasury(page).textContent()).not.toBe(before);
  await button(page, 'Vừa').click();
  await expect.poll(() => treasury(page).textContent()).toBe(before);
  // Once a turn has gone by, a new level stays for five.
  await button(page, 'Cao').click();
  await endTurn(page);
  await expect(button(page, 'Vừa')).toBeDisabled();
  await expect(button(page, 'Vừa')).toContainText('Đổi được sau 4 lượt nữa');
  await expect(button(page, 'Cao')).toBeEnabled();
  await app.close();
});

test('foreign provinces come first on the page of cultures, where they are assimilated and found on the map', async () => {
  const { app, page } = await openCampaign();
  // One province that is all foreign, one in part, and more land to look through.
  await changeState(page, (s) => {
    const own = s.owner.flatMap((owner, i) => (owner === s.player + 1 && s.factions[s.player]!.capital !== i ? [i] : []));
    const me = s.factions[s.player]!.culture;
    s.cultures = s.cultures.map((shares, i) => (own.includes(i) || s.factions[s.player]!.capital === i ? { [me]: 1 } : shares));
    s.cultures[own[1]!] = { 'mien-nui': 1 };
    s.cultures[own[2]!] = { [me]: 0.7, 'mien-nui': 0.3 };
  });
  const [whole, part] = await page.evaluate(() => {
    const { state, bundle } = (globalThis as unknown as { __e2e: E2EHook }).__e2e.game;
    return [1, 0.3].map((share) => bundle.map.provinces[state.cultures.findIndex((one, i) => state.owner[i] === state.player + 1 && one['mien-nui'] === share)]!.name);
  });
  await openCountry(page);
  await button(page, 'Văn hóa').click();
  const cultures = hud(page).getByRole('region', { name: 'Văn hóa' });
  const names = cultures.locator('li button[aria-pressed]');
  await expect(names.nth(0)).toHaveAttribute('aria-label', whole!);
  await expect(names.nth(1)).toHaveAttribute('aria-label', part!);
  await expect(names.nth(0)).toContainText('Miền núi 100%');
  await expect(names.nth(0)).toContainText('Ổn định 100%');
  await expect(names.last()).toBeDisabled();

  await names.nth(0).click();
  await expect(names.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(names.nth(0)).toContainText('còn 30 lượt');
  await expect(treasury(page)).toHaveAttribute('aria-label', /Đồng hóa −\d+/);
  await names.nth(0).click();
  await expect(names.nth(0)).toHaveAttribute('aria-pressed', 'false');
  await cultures.getByRole('button', { name: /^Đồng hóa tỉnh trên 20%: 2 tỉnh, \d+\/lượt$/ }).click();
  await expect(cultures.locator('li button[aria-pressed="true"]')).toHaveCount(2);

  const centre = () => page.evaluate(() => { const { x, y } = (globalThis as unknown as { __e2e: E2EHook }).__e2e.view(); return [x, y].join(); });
  const before = await centre();
  await cultures.getByRole('button', { name: `Đưa bản đồ tới ${whole}` }).click();
  await expect.poll(centre).not.toBe(before);
  await expect(cultures).toBeVisible();
  await app.close();
});

test('the mood of a province is told for own land only', async () => {
  const { app, page } = await openCampaign();
  const [mine, theirs] = await page.evaluate(() => {
    const { state, bundle } = (globalThis as unknown as { __e2e: E2EHook }).__e2e.game;
    const idOf = (faction: number) => bundle.map.provinces[state.owner.findIndex((owner, i) => owner === faction + 1 && state.factions[faction]!.capital !== i)]!.id;
    const other = state.factions.findIndex(({ kind }, i) => kind === 'major' && i !== state.player && state.owner.filter((owner) => owner === i + 1).length > 1);
    return [idOf(state.player), idOf(other)];
  });
  await changeState(page, (s) => {
    s.stability = s.stability.map(() => 40);
    s.works = s.works.map(() => ({ building: 'cho', left: 1, turns: 2, paid: 1200 }));
    s.assimilation = s.assimilation.map(() => ({ left: 12, from: { 'mien-nui': 0.5 } }));
    s.factions[s.player]!.taxLevel = 'extreme';
  });
  await clickMap(page, await screenOf(page, mine!));
  const panel = hud(page).getByRole('region', { name: 'Tỉnh', exact: true });
  for (const text of [/Đang bạo loạn/, /Mỗi lượt: thuế −5/, /nữa thì ly khai/, /Đang đồng hóa, còn 12 lượt/, /Đang xây Chợ/]) await expect(panel).toContainText(text);
  await expect(panel).toContainText('40%');
  await clickMap(page, await screenOf(page, theirs!));
  await expect(panel.getByRole('button', { name: /^Xem nước/ })).toBeVisible();
  await expect(panel).not.toContainText(/Ổn định|bạo loạn|ly khai|đồng hóa|Đang xây|Mỗi lượt/i);
  await app.close();
});

test('the longest terrain and the largest numbers fit into the panel of a province', async () => {
  const { app, page } = await openCampaign();
  const hills = await page.evaluate(() => (globalThis as unknown as { __e2e: E2EHook }).__e2e.game.bundle.map.provinces.find(({ terrain }) => terrain === 'hills')!.id);
  await changeState(page, (s) => { s.owner = s.owner.map(() => s.player + 1); s.occupier = s.occupier.map(() => 0); s.people = s.people.map(() => 123_456); });
  await clickMap(page, await screenOf(page, hills));
  const panel = hud(page).getByRole('region', { name: 'Tỉnh', exact: true });
  await expect(panel).toContainText('Trung du, ven biển');
  const room = await panel.locator('.tiles').evaluateAll((all) => all.map((one) => [...one.children].every((tile) => tile.scrollWidth <= tile.clientWidth && tile.getBoundingClientRect().right <= one.getBoundingClientRect().right + 1)));
  expect(room).toEqual([true, true]);
  if (process.env.SHOTS) await shot(page, 'trung-du');
  await app.close();
});

test('a corps at home is filled up from its own page', async () => {
  const { app, page } = await openCampaign();
  await rich(page);
  await changeState(page, (s) => {
    const mine = s.corps.find(({ faction }) => faction === s.player)!;
    mine.units = [{ ...mine.units[0]!, men: 3000 }];
    Object.assign(mine, { raised: 5000, full: 5000, lost: 2000, wins: 5, at: s.factions[s.player]!.capital, engaged: false, order: null });
    s.people[mine.at] = 60_000;
    s.peak[mine.at] = 60_000;
  });
  const mine = (await stateOf(page)).corps.find(({ faction }) => faction === 0)!;
  await openList(page, 'Quân của bạn');
  await hud(page).getByRole('region', { name: 'Quân của bạn' }).getByRole('button', { name: new RegExp(`^Quân đoàn ${mine.number},`) }).click();
  await button(page, 'Tuyển thêm').click();
  const form = hud(page).getByRole('region', { name: 'Tuyển thêm' });
  await expect(form.getByRole('spinbutton', { name: 'Số lính' })).toHaveValue('2000');
  await expect(form).toContainText('khi đó quân đoàn đủ như lúc mới lập');
  await expect(form).toContainText('Tụt từ Úy xuống Sĩ');
  if (process.env.SHOTS) await shot(page, 'tuyen-them');
  // An empty treasury is the reason everywhere on the page.
  await rich(page, 0);
  await expect(form).toContainText('Chưa đủ tiền để tuyển thêm.');
  await expect(form.getByRole('button', { name: 'Bộ binh' })).toContainText('Còn thiếu');
  await rich(page);
  await form.getByRole('button', { name: 'Bộ binh' }).click();
  await expect(form).toHaveCount(0);
  await expect(button(page, 'Tuyển thêm')).toBeDisabled();
  expect((await stateOf(page)).corps.find(({ id }) => id === mine.id)!.units.reduce((sum, { men }) => sum + men, 0)).toBe(5000);
  await app.close();
});

/** Pictures of the pages for a look by eye: SHOTS=<folder> npx playwright test country. */
const shot = async (page: Page, name: string) => {
  const folder = path.resolve(process.env.SHOTS!);
  mkdirSync(folder, { recursive: true });
  // Panels fade in.
  await page.evaluate(() => Promise.all(document.getAnimations().map((one) => one.finished)).then(() => undefined));
  await page.screenshot({ path: path.join(folder, `${name}.png`) });
};

test('pictures of every page', async () => {
  test.skip(!process.env.SHOTS, 'only when asked for');
  const { app, page } = await openCampaign();
  await changeState(page, (s) => {
    s.factions[s.player]!.money = 12_345;
    // As much land as late in a game.
    for (let i = 0, left = 20; i < s.owner.length && left > 0; i++) if (s.owner[i] !== s.player + 1) { s.owner[i] = s.player + 1; s.occupier[i] = 0; left--; }
    const own = s.owner.flatMap((owner, i) => (owner === s.player + 1 && !s.buildings[i]!.some((id) => id === 'cho' || id === 'thanh') ? [i] : []));
    s.factions[s.player]!.taxLevel = 'high';
    s.assimilation[own.find((i) => s.cultures[i]!['mien-nui'] === 1)!] = { left: 12, from: { 'mien-nui': 1 } };
    const { capital } = s.factions[s.player]!;
    s.stability = s.stability.map((_, i) => 100 - (i * 7) % 60);
    Object.assign(s, { stability: s.stability.with(capital, 73.4), works: s.works.with(capital, { building: 'y', left: 1, turns: 1, paid: 600 }) });
    s.works[own[0]!] = { building: 'cho', left: 1, turns: 2, paid: 1200 };
    s.works[own[1]!] = { building: 'thanh', left: 3, turns: 4, paid: 2000 };
  });
  for (const [width, height, size] of [[960, 600, 'nho'], [1440, 900, 'thuong']] as const) {
    await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]?.setContentSize(w!, h!), [width, height]);
    await expect.poll(() => page.evaluate(() => innerHeight)).toBe(height);
    await openCountry(page);
    await shot(page, `${size}-1-quoc-gia`);
    await button(page, 'Thuế').click();
    await shot(page, `${size}-2-thue`);
    await button(page, 'Quay lại').click();
    await button(page, 'Xây dựng').click();
    await shot(page, `${size}-3-cong-trinh`);
    await works(page).getByRole('button', { name: 'Chợ', exact: true }).click();
    await works(page).locator('button[aria-pressed="true"]').first().click();
    await shot(page, `${size}-4-cho`);
    await works(page).locator('.scroll').evaluate((list) => list.scrollTo(0, list.scrollHeight));
    await shot(page, `${size}-5-cho-cuoi`);
    for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');
    await openCountry(page);
    await button(page, 'Văn hóa').click();
    await shot(page, `${size}-6-van-hoa`);
    for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');
    await clickMap(page, await screenOf(page, 'hoa-lu'));
    await shot(page, `${size}-7-tinh`);
    for (let i = 0; i < 3; i++) await page.keyboard.press('Escape');
  }
  await app.close();
});

/** Turn 10. The country beside the player has something of everything to do with others. Returns the names, the player first. */
const entangled = async (page: Page) => {
  await changeState(page, (s) => {
    const me = s.player;
    const [one, two, three, four, five, six, seven] = s.factions.flatMap((faction, i) => (i !== me && faction.kind === 'major' ? [i] : [])) as [number, number, number, number, number, number, number];
    const stake = { land: {}, capital: 0, landPoints: 0, men: 0, killed: 0, killedBy: {} };
    s.turn = 10;
    s.wars = [{ sides: [one, two], since: 4, stakes: [stake, stake], helpers: [[], []], quiet: [0, 0] }];
    s.alliances = [{ sides: [one, three], until: 23, since: 1 }];
    s.truces = [{ sides: [me, one], until: 17 }];
    s.efforts = [{ from: one, to: me, kind: 'improve', until: 18 }, { from: one, to: four, kind: 'provoke', until: 20 }];
    const key = (other: number) => `${Math.min(one, other)}-${Math.max(one, other)}`;
    s.opinions = { [key(five)]: 35, [key(six)]: -71 };
    s.factions[seven]!.lord = one;
  });
  const { factions, player } = await stateOf(page);
  const others = factions.filter((faction, i) => i !== player && faction.kind === 'major');
  return [factions[player]!, ...others].map(({ name }) => name);
};
const country = (page: Page) => hud(page).getByRole('region', { name: 'Nước', exact: true });
const openOther = async (page: Page, name: string) => {
  await openList(page, 'Ngoại giao');
  await hud(page).getByRole('region', { name: 'Ngoại giao' }).getByRole('button', { name }).click();
};
const flagsIn = (page: Page, section: string) => country(page).getByRole('region', { name: section, exact: true }).getByRole('button').evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')));

test('flags with signs tell what a country has to do with others', async () => {
  const { app, page } = await openCampaign();
  const [me, one, two, three, four, five, six, seven] = await entangled(page);
  await openOther(page, one!);
  expect(await flagsIn(page, 'Chiến tranh')).toEqual([`${two}: Đánh nhau từ lượt 4`]);
  expect(await flagsIn(page, 'Đồng minh')).toEqual([`${seven}: Chư hầu`, `${three}: Liên minh, còn 13 lượt`]);
  expect(await flagsIn(page, 'Đang hành động')).toEqual([`${me}: Đang cải thiện, còn 8 lượt`, `${four}: Đang khiêu khích, còn 10 lượt`]);
  expect(await flagsIn(page, 'Trạng thái')).toEqual([`${me}: Đình chiến, còn 7 lượt`, `${five}: Thân thiện 35`, `${six}: Thù địch −71`]);
  // What the flags say is not said a second time in words.
  for (const gone of ['Đang đánh', 'Hai bên hưu chiến', 'Hai bên liên minh', 'Nước chủ']) await expect(country(page)).not.toContainText(gone);

  // Each flag leads to its country, and that one looks back.
  await country(page).getByRole('button', { name: `${two}: ` }).click();
  await expect(country(page).getByRole('heading', { name: two!, exact: true })).toBeVisible();
  expect(await flagsIn(page, 'Chiến tranh')).toEqual([`${one}: Đánh nhau từ lượt 4`]);
  await expect(country(page).getByRole('region', { name: 'Đồng minh', exact: true })).toHaveCount(0);
  await expect(country(page).getByRole('region', { name: 'Đang hành động' })).toHaveCount(0);

  // The own flag leads to the page of the own country, which has the same sections.
  await country(page).getByRole('button', { name: `${one}: ` }).click();
  await country(page).getByRole('button', { name: `${me}: Đình chiến` }).click();
  await expect(button(page, 'Xây dựng')).toBeVisible();
  expect(await flagsIn(page, 'Trạng thái')).toEqual([`${one}: Đình chiến, còn 7 lượt`]);
  await expect(country(page).getByRole('region', { name: 'Chiến tranh' })).toHaveCount(0);
  await app.close();
});

test('a flag says what its sign means to the mouse and to the keyboard, in the smallest window too', async () => {
  const { app, page } = await openCampaign();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(960, 600));
  const [me, one, two] = await entangled(page);
  await openOther(page, one!);
  const tip = page.getByRole('tooltip');
  const flag = (name: string) => country(page).getByRole('button', { name, exact: true });
  const isInside = async () => {
    const { x, y, width, height } = (await tip.boundingBox())!;
    expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
    expect([x + width <= 960, y + height <= 600]).toEqual([true, true]);
  };
  await expect(tip).toHaveCount(0);
  const all = await country(page).locator('.pacts button').all();
  expect(all).toHaveLength(8);
  for (const one of all) {
    await one.hover();
    const [name, words] = (await one.getAttribute('aria-label'))!.split(': ');
    await expect(tip).toContainText(name!);
    await expect(tip).toContainText(words!);
    await isInside();
  }
  await page.mouse.move(700, 300);
  await expect(tip).toHaveCount(0);

  // Scrolled out of sight, the keyboard brings a flag back and still tells about it.
  await country(page).locator('.scroll').evaluate((element) => element.scrollTo(0, 0));
  await country(page).getByRole('button', { name: 'Đóng' }).focus();
  await page.keyboard.press('Tab');
  await expect(flag(`${two}: Đánh nhau từ lượt 4`)).toBeFocused();
  await expect(tip).toContainText('Đánh nhau từ lượt 4');
  for (let i = 1; i < all.length; i++) {
    await page.keyboard.press('Tab');
    await expect(tip).toContainText((await all[i]!.getAttribute('aria-label'))!.split(': ')[1]!);
    await isInside();
  }
  await country(page).locator('.scroll').evaluate((element) => element.scrollBy(0, element.scrollTop > 0 ? -20 : 20));
  await expect(tip).toHaveCount(0);

  await country(page).locator('.scroll').evaluate((element) => element.scrollTo(0, 0));
  await flag(`${me}: Đang cải thiện, còn 8 lượt`).click();
  await page.mouse.move(700, 300);
  await expect(button(page, 'Xây dựng')).toBeVisible();
  await expect(tip).toHaveCount(0);
  await app.close();
});

test('what stands inside of the walls of others is not told', async () => {
  const { app, page } = await openCampaign();
  const buildings = () => hud(page).locator('.icons .medal');
  const namesOf = () => buildings().evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')));
  const unknown = hud(page).getByText('Chưa biết trong thành có gì.');
  await changeState(page, (s) => { for (const list of s.buildings) if (list.includes('thanh')) list.splice(0, list.length, 'thanh', 'tuong', 'trai'); });
  await clickMap(page, await screenOf(page, 'hoa-lu'));
  await expect.poll(namesOf).toEqual(['Thành', 'Tường', 'Trại lính']);
  await expect(unknown).toHaveCount(0);
  await page.keyboard.press('Escape');
  await clickMap(page, await screenOf(page, 'do-dong'));
  await expect(unknown).toBeVisible();
  expect(await namesOf()).toEqual(['Thành', 'Tường']);
  await app.close();
});
