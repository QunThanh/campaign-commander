import { describe, expect, test } from 'vitest';
import { DIFFICULTIES } from '../../src/core/packs/types.ts';
import { Game } from '../../src/core/game.ts';
import type { Corps, Order, TurnEvent } from '../../src/core/state.ts';
import { runTurn } from '../../src/core/turn.ts';
import { booksOf } from '../../src/core/economy.ts';
import { stepRows, takenWords, versusWords, refusalOf, signWords, annexWords, ballotWords, pledgeWords, boonWords, dateWords, leftWords, lengthWords, priceWords, hostilityWords, numberWords, percentWords, realmLineWords, realmQuestion, countryProblemWords, TERRAIN_NAMES, hiddenWords, sailQuestion, assimilateAllWords, breakQuestion, forecastWords, stabilityWords, stepWords, taxNotes, buildAllWords, buildingWords, cancelQuestion, joinLimitWords, rankAfterWords, standingWords, turnsWords, workWords, buildRefusal, disbandQuestion, moneyWords, raiseRefusal, DIFFICULTY_NAMES, difficultyNote, eventWords, opinionWords, orderWords, replaceQuestion, SAVE_PROBLEM_WORDS, strainWords, unitName, ticketWords, warQuestion, upkeepWords, campWords, callRowWords } from '../../src/ui/words.ts';
import { oddsOf } from '../../src/ui/odds.ts';
import type { SignKind } from '../../src/ui/pacts.ts';
import { hasCoast } from '../../src/core/works.ts';
import { annexOffer } from '../../src/core/annex.ts';
import { changeOpinion } from '../../src/core/relations.ts';
import { SCAR, scar } from '../../src/core/state.ts';
import { testGame } from '../helpers/world.ts';

test('difficulties are described by the strength in the rules', () => {
  expect(DIFFICULTIES.map((id) => DIFFICULTY_NAMES[id])).toEqual(['Dễ', 'Vừa', 'Khó', 'Cực khó']);
  expect([0.9, 1, 1.15, 1.25, 1.31].map(difficultyNote)).toEqual([
    'Nước máy yếu hơn 10%', 'Nước máy đánh ngang sức', 'Nước máy mạnh hơn 15%', 'Nước máy mạnh hơn 25%', 'Nước máy mạnh hơn 31%',
  ]);
});

test('the signs on flags are told in one line', () => {
  const signs: [SignKind, number | null][] = [['war', 3], ['lord', null], ['vassal', null], ['ally', 13], ['improve', 8], ['provoke', 8], ['annex', 3], ['truce', 7], ['friend', 35], ['hostile', -71]];
  expect(signs.map(([kind, count]) => signWords({ kind, on: 1, count }))).toEqual([
    'Đánh nhau từ lượt 3', 'Nước chủ', 'Chư hầu', 'Liên minh, còn 13 lượt', 'Đang cải thiện, còn 8 lượt', 'Đang khiêu khích, còn 8 lượt', 'Đang nhập đất, còn 3 lượt', 'Đình chiến, còn 7 lượt', 'Thân thiện 35', 'Thù địch −71',
  ]);
});

test('the page of the country is told in short words', () => {
  expect([standingWords({ place: 3, of: 13 }), turnsWords(2), buildAllWords({ provinces: [4, 5, 6], cost: 3600 })]).toEqual(['Hạng 3/13', 'còn 2 lượt', 'Xây ở tất cả: 3 tỉnh, 3.600 tiền']);
});

test('the mood of a province: how content it is, why, and for how long', () => {
  // Never told to be better or worse than what it does: riots begin at 50, and at 0 it is over.
  expect([100, 50.01, 50, 49.5, 0.2, 0].map(stabilityWords)).toEqual(['100%', '51%', '50%', '50%', '1%', '0%']);
  expect(stepWords({ tax: 2, guard: 4, foreign: -1.74, assimilation: -1, boon: 1, debt: -15 })).toBe('Mỗi lượt: thuế +2, quân đóng giữ +4, dân khác văn hóa −1,7, đồng hóa −1, lợi thế của bạn +1, phá sản −15.');
  expect([stepWords({ tax: -5, guard: 0, foreign: 0, assimilation: 0, boon: 0, debt: 0 }), stepWords({ tax: 0, guard: 0, foreign: 0, assimilation: 0, boon: 0, debt: 0 })]).toEqual(['Mỗi lượt: thuế −5.', '']);
  expect([forecastWords({ riot: 12, secession: 40 }), forecastWords({ riot: null, secession: 8 }), forecastWords({ riot: null, secession: null })]).toEqual([
    'Còn khoảng 12 lượt nữa thì bạo loạn.', 'Còn khoảng 8 lượt nữa thì ly khai.', null,
  ]);
});

test('how content a province will be after a peace, and that a riot comes at once', () => {
  const { w, s, p } = testGame({ links: 'a-b b-c c-d', factions: { me: 'a', other: 'b c d' }, wars: ['me-other'] });
  scar(s, p('c'), SCAR.fought);
  scar(s, p('d'), SCAR.stormed);
  expect(['b', 'c', 'd'].map((id) => takenWords(w, s, p(id)))).toEqual([
    { text: 'Ổn định sẽ là 80%', isBad: false }, { text: 'Ổn định sẽ là 65%', isBad: false }, { text: 'Ổn định sẽ là 50%, bạo loạn ngay', isBad: true },
  ]);
  expect(stepRows({ tax: 2, guard: 0, foreign: -1.74, assimilation: 0, boon: 0, debt: 0 })).toEqual([['thuế', '+2'], ['dân khác văn hóa', '−1,7']]);
});

test('what a level of taxes does, and what assimilating everywhere costs', () => {
  const { w, s } = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' }, money: { me: 0 } });
  const books = booksOf(w, s, 0);
  expect(taxNotes(w, books, 'high', 12)).toEqual(['+100 mỗi lượt sau khi trả lương', 'Ổn định −2 mỗi lượt', '12 tỉnh sẽ mất dần ổn định']);
  expect(taxNotes(w, books, 'normal', 0)).toHaveLength(2);
  expect(assimilateAllWords(w.bundle, { provinces: [1, 2], cost: 1050 })).toBe('Đồng hóa tỉnh trên 20%: 2 tỉnh, 1.050/lượt');
});

test('what is being built, and what cancelling it brings back', () => {
  const { w } = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' } });
  const work = { building: 'market', left: 1, turns: 2, paid: 1200 };
  expect(workWords(w.bundle, work)).toBe('Đang xây market, còn 1 lượt');
  w.bundle.campaign.calendar = { year: 966, month: 1, day: 1, daysPerTurn: 10 };
  expect(workWords(w.bundle, work)).toBe('Đang xây market, còn 1 lượt (10 ngày)');
  expect(cancelQuestion(w.bundle, 0, work)).toBe('Hủy xây market ở A? Đã xây 1/2 lượt nên chỉ nhận lại 600 trong 1.200 tiền.');
});

test('why no more men can join a corps, and what they do to its rank', () => {
  expect([joinLimitWords({ men: 2000, limit: 'room' }), joinLimitWords({ men: 1000, limit: 'people' }), joinLimitWords({ men: 0, limit: 'money' })]).toEqual([
    'Tối đa 2.000 lính: khi đó quân đoàn đủ như lúc mới lập.', 'Tối đa 1.000 lính: tỉnh không còn ai để tuyển.', 'Chưa đủ tiền để tuyển thêm.',
  ]);
  const { w, corps } = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' } });
  const with_ = (wins: number) => corps('me', 'a', 1000, { wins });
  expect(rankAfterWords(w, with_(10), with_(7.5))).toEqual({ text: 'Tụt từ Tá xuống Úy, kinh nghiệm còn 7,5.', isDrop: true });
  expect(rankAfterWords(w, with_(2.5), with_(1))).toEqual({ text: 'Mất cấp Sĩ, kinh nghiệm còn 1.', isDrop: true });
  expect(rankAfterWords(w, with_(6), with_(5.5))).toEqual({ text: 'Vẫn giữ cấp Úy, kinh nghiệm còn 5,5.', isDrop: false });
  expect(rankAfterWords(w, with_(0), with_(0))).toBeNull();
});

test('every reason why a saved game does not open has its own sentence', () => {
  expect(SAVE_PROBLEM_WORDS).toEqual({
    broken: 'Ván đã lưu bị hỏng nên không mở được.',
    version: 'Ván đã lưu từ phiên bản khác của game nên không mở được.',
    packs: 'Ván đã lưu dùng bộ gói khác với hiện tại nên không mở được.',
    unreadable: 'Không đọc được file ván đã lưu. Có thể một chương trình khác đang giữ file này.',
  });
});

const board = () => {
  const g = testGame({ links: 'home-next next-far home-other', factions: { me: 'home', enemy: 'next far', third: 'other' }, wars: ['me-enemy'] });
  return { ...g, game: new Game(g.w, g.s, () => Promise.reject(new Error('no turns here'))) };
};

test('an order is told with its target and the turns it takes', () => {
  const { game, corps, p, s } = board();
  const one = corps('me', 'home', 1000);
  const two = corps('me', 'home', 1000);
  const words = (order: Order | null, more: Partial<Corps> = {}) => orderWords(game, Object.assign(one, { order, engaged: false }, more));
  expect(s.corps).toHaveLength(2);
  expect(words(null)).toBe('Chưa có lệnh');
  expect(words({ type: 'attack', to: p('next') })).toBe('Tiến công NEXT, tới nơi trong lượt này');
  expect(words({ type: 'attack', to: p('far') })).toBe('Tiến công FAR, tới nơi sau 2 lượt');
  expect(words({ type: 'attack', to: p('next') }, { engaged: true })).toBe('Đang giao chiến ở NEXT');
  expect(words({ type: 'move', to: p('home') }, { at: p('next') })).toBe('Di chuyển tới HOME, tới nơi trong lượt này');
  expect(words({ type: 'bombard', to: p('next') }, { at: p('home') })).toBe('Bắn phá tường NEXT');
  expect(words({ type: 'bombard', to: p('next'), waits: true }, { at: p('home') })).toBe('Chờ bắn lại NEXT');
  expect(words({ type: 'defend' })).toBe('Phòng thủ');
  expect(words({ type: 'merge', into: two.id })).toBe('Gộp vào quân đoàn 2');
  expect(words({ type: 'attack', to: p('other') }, { at: p('far'), resting: true })).toBe('Tiến công OTHER, tới nơi sau 4 lượt');
});

test('a war is asked about with its reason or its price', () => {
  const { w, s } = board();
  expect(warQuestion(w, s, 2)).toEqual({ title: 'Tuyên chiến với third?', text: 'Đây là cuộc chiến vô lý: mọi nước giáp bạn sẽ giảm 10 thân thiện.' });
  s.opinions['0-2'] = -60;
  expect(warQuestion(w, s, 2).text).toBe('Hai bên đang thù ghét nhau nên đây là cuộc chiến hợp lý.');
});

test('a war is asked about with whom else it brings', () => {
  const { w, s } = testGame({ links: 'a-b b-c c-d', factions: { me: 'a', prey: 'b', lord: 'c', chief: 'd' }, chieftains: ['chief'], vassals: ['lord-prey'] });
  const others = (on: number) => campWords(s, on, oddsOf(w, s, on, []).theirs);
  expect(others(1)).toEqual(['Chắc chắn đánh cùng prey: nước chủ lord.']);
  expect(others(2)).toEqual(['Chắc chắn đánh cùng lord: chư hầu prey.']);
  expect(others(3)).toEqual([]);
  s.annexations = [{ by: 0, of: 3, left: 3, perTurn: 5, prices: {} }];
  s.opinions['0-3'] = 60;
  expect(warQuestion(w, s, 3).text).toContain(' Việc nhập đất của chief sẽ dừng, tiền đã trả mất.');
});

test('whoever may still be called by the other side is named with its strength, whoever helps already only by name', () => {
  const { w, s } = testGame({
    links: 'a-b b-c c-d d-e', factions: { me: 'a', foe: 'b', slave: 'c', pal: 'd', friend: 'e' }, vassals: ['foe-slave'], alliances: ['foe-pal', 'foe-friend'], wars: ['me-foe'], helpers: ['foe-me:pal'],
  });
  w.rules = { ...w.rules, peace: { ...w.rules.peace, strengths: () => [1, 1, 1, 1, 12] } };
  expect(campWords(s, 1, oddsOf(w, s, 1, []).theirs)).toEqual(['Chắc chắn đánh cùng foe: chư hầu slave, pal.', 'Foe có thể gọi: friend (sức 12).']);
});

test('a row of somebody who can be called says how strong it is, or why it cannot be', () => {
  const row = { faction: 1, strength: 15, chance: 0.7, reasons: [{ reason: 'ally' as const, value: 0.5 }, { reason: 'attacked' as const, value: 0.2 }], problem: null, wait: 0, isVassal: false };
  expect(callRowWords(row)).toEqual({ note: 'sức 15', reasons: [{ name: 'Là đồng minh, và mức thân thiện', value: '+50%' }, { name: 'Bạn đang bị đánh', value: '+20%' }] });
  expect(callRowWords({ ...row, chance: null, reasons: [], problem: 'tooSoon', wait: 3 }).note).toBe('còn 3 lượt nữa mới gọi lại được');
  expect(callRowWords({ ...row, chance: null, reasons: [], problem: 'alreadyIn' }).note).toBe('đang đánh nước này rồi');
  expect(callRowWords({ ...row, chance: null, reasons: [], isVassal: true }).note).toBe('sức 15, chư hầu, luôn theo bạn');
});

test('a country that fights for an enemy is an enemy, and says whose war it is', () => {
  const { w, s } = testGame({ links: 'a-b b-c c-d', factions: { me: 'a', x: 'b', v: 'c', z: 'd' }, vassals: ['x-v'], wars: ['me-x'] });
  expect(opinionWords(w, s, 2).label).toBe('Kẻ thù');
  expect(warQuestion(w, s, 2).text).toBe('Họ đang cùng phe với kẻ thù của bạn nên đây là cuộc chiến hợp lý.');
  expect(hostilityWords(s, 2)).toBe('Họ là kẻ thù vì chiến tranh giữa bạn và x. Muốn đòi đất của họ thì phải tuyên chiến riêng.');
  expect([hostilityWords(s, 1), hostilityWords(s, 3)]).toEqual([null, null]);
});

test('an enemy of an ally the player helps: its land is shared, so nobody has to declare a war', () => {
  const { s } = testGame({ links: 'a-b b-c c-d', factions: { me: 'a', x: 'b', v: 'c', pal: 'd' }, vassals: ['x-v'], alliances: ['me-pal'], wars: ['pal-x'], helpers: ['pal-x:me'] });
  expect(hostilityWords(s, 1)).toBe('Họ là kẻ thù vì bạn đang giúp pal đánh họ. Thắng thì bạn có phần khi chia đất.');
  expect(hostilityWords(s, 2)).toBe('Họ là kẻ thù vì chiến tranh giữa pal và x. Muốn đòi đất của họ thì phải tuyên chiến riêng.');
});

describe('vassals and purchases', () => {
  const realm = () => testGame({ links: 'a-b b-c c-d', factions: { me: 'a', vassal: 'b', ally: 'c', foe: 'd' }, vassals: ['me-vassal'], alliances: ['me-ally'], money: { me: 0 } });

  test('asking an ally tells the chance and that it does not count as a win', () => {
    const { w, s } = realm();
    const chance = percentWords(w.rules.relations.vassalChance(w, s, 0, 2));
    expect(realmQuestion(w, s, 'askVassal', 2)).toEqual({ title: 'Mời ally làm chư hầu?', text: `Họ nhận lời ${chance}. Chư hầu không tính là đã thắng, phải nhập đất xong mới tính.`, warning: null });
  });

  test('buying tells the whole price, what is missing, and how likely they agree', () => {
    const { w, s } = realm();
    changeOpinion(w, s, 0, 1, 70);
    const { total, perTurn, missing } = annexOffer(w, s, 0, 1, [1]);
    expect(missing).toBeGreaterThan(0);
    expect(annexWords(w, s, 1, [1])).toEqual({ price: `Tổng ${numberWords(total)} tiền, 5 lượt, mỗi lượt ${numberWords(perTurn)}`, short: `Có thể thiếu ${numberWords(missing)} tiền`, answer: 'Họ đồng ý 70%' });
    s.factions[0]!.money = 1_000_000;
    s.consents = [{ by: 0, of: 1 }];
    expect(annexWords(w, s, 1, [1])).toMatchObject({ short: null, answer: 'Đã đồng ý, không phải hỏi lại' });
    s.consents = [{ by: 0, of: 1, prices: { 1: 300 } }];
    expect(annexWords(w, s, 1, [1])).toMatchObject({ price: 'Tổng 300 tiền, 5 lượt, mỗi lượt 60', answer: 'Đã đồng ý, không phải hỏi lại, giá giữ như lần đầu' });
  });

  test('what a province that said no can be won over for', () => {
    const { w, s } = realm();
    s.factions[0]!.money = 540;
    const ballot = { by: 0, of: 1, bought: 0, open: [{ province: 1, percent: 48, price: 1800, wishes: ['market', 'medic'] }] };
    s.ballots = [ballot];
    const offers = () => ballotWords(w, s, ballot, 1);
    expect(offers()).toEqual({ pay: { name: 'Thêm 3%: 540 tiền', problem: null }, pledge: { name: 'Hứa xây: market, medic · 1.800 tiền · hạn 8 lượt', problem: null } });
    s.factions[0]!.money = 500;
    expect(offers().pay.problem).toBe('Còn thiếu 40 tiền.');
    ballot.open[0] = { province: 1, percent: 20, price: 1800, wishes: [] };
    expect(offers()).toEqual({ pay: { name: 'Thêm 31%', problem: 'Cần thêm quá 20%, tiền không đủ thuyết phục.' }, pledge: { name: 'Hứa xây', problem: 'Tỉnh này không còn gì để xây.' } });
  });

  test('a promise says what is missing and for how long', () => {
    const { w, s } = realm();
    expect(pledgeWords(w, s, 0)).toBeNull();
    s.pledges[0] = { wishes: ['market', 'medic'], left: 4 };
    s.buildings[0] = ['market'];
    expect(pledgeWords(w, s, 0)).toEqual({ text: 'Đã hứa xây: medic · còn 4 lượt', isUrgent: false });
    s.pledges[0].left = 3;
    expect(pledgeWords(w, s, 0)?.isUrgent).toBe(true);
  });

  test('stopping and letting go tell what is lost', () => {
    const { w, s } = realm();
    expect(realmQuestion(w, s, 'stopAnnex', 1)).toEqual({ title: 'Dừng nhập đất của vassal?', text: 'Tiền đã trả sẽ mất.', warning: null });
    expect(realmQuestion(w, s, 'releaseVassal', 1)).toEqual({ title: 'Thả vassal?', text: 'vassal sẽ giảm 40 thân thiện với bạn, mọi nước khác giảm 10.', warning: null });
    s.annexations = [{ by: 0, of: 1, left: 3, perTurn: 5, prices: {} }];
    expect(realmQuestion(w, s, 'releaseVassal', 1).text).toContain('Việc nhập đất của vassal sẽ dừng, tiền đã trả mất.');
  });

  test('a purchase that an unfriendly act would end is named', () => {
    const { w, s } = testGame({ links: 'a-b a-c a-d a-e', factions: { me: 'a', vassal: 'b', prey: 'c', second: 'd', friend: 'e' }, vassals: ['me-vassal', 'me-second'], alliances: ['me-friend'] });
    s.annexations = [{ by: 0, of: 1, left: 1, perTurn: 5, prices: {} }];
    s.opinions = { '0-1': 60 };
    const words = 'Việc nhập đất của vassal sẽ dừng, tiền đã trả mất.';
    const texts = () => [warQuestion(w, s, 2).text, realmQuestion(w, s, 'releaseVassal', 2).text, realmQuestion(w, s, 'releaseVassal', 3).text, breakQuestion(w, s, 4)].map((text) => text.includes(words));
    expect(texts()).toEqual([true, false, true, true]);
    s.opinions = { '0-1': 100 };
    expect(texts()).toEqual([false, false, false, false]);
  });

  test('the strength is told of an ally only', () => {
    const g = realm();
    g.corps('ally', 'c', 60_000);
    const [mine, , theirs] = g.w.rules.peace.strengths(g.w, g.s).map(Math.round);
    expect(countryProblemWords(g.w, g.s, 2, 'notWeaker')).toBe(`Sức họ phải không quá 80% sức bạn (${theirs} so với ${mine}).`);
    expect(countryProblemWords(g.w, g.s, 3, 'notWeaker')).toBe('Nước này chưa yếu hơn bạn.');
    expect(countryProblemWords(g.w, g.s, 2, 'tooSoon')).not.toContain('sức');
  });

  test('how long a new ally or vassal has to wait', () => {
    const { w, s } = realm();
    s.turn = 10;
    s.alliances[0]!.since = 8;
    s.factions[1]!.sworn = 9;
    expect(countryProblemWords(w, s, 2, 'newAlly')).toBe('Phải liên minh đủ 5 lượt, còn 3 lượt.');
    expect(countryProblemWords(w, s, 1, 'newVassal')).toBe('Phải làm chư hầu đủ 5 lượt, còn 4 lượt.');
  });

  test('how a purchase and a vassal are doing, in a line', () => {
    const { w, s } = realm();
    const lines = () => realmLineWords(w, s, 1);
    expect([lines(), realmLineWords(w, s, 2)]).toEqual([[], []]);
    s.annexations = [{ by: 0, of: 1, left: 5, perTurn: 1125, prices: {} }];
    expect(lines()).toEqual([{ short: 'nhập đất còn 5 lượt', long: 'Đang nhập đất, còn 5 lượt, mỗi lượt 1.125 tiền.', isBad: false }]);
    s.wars = testGame({ links: 'a-b', factions: { me: 'a', vassal: 'b', ally: '', foe: '' }, wars: ['foe-vassal'] }).s.wars;
    const waiting = { short: 'nhập đất tạm dừng', long: 'Việc nhập đất tạm dừng vì họ đang có chiến tranh, còn 5 lượt.', isBad: false };
    expect(lines()).toEqual([waiting]);
    s.factions[1]!.restless = 2;
    s.opinions['0-1'] = -1;
    expect(lines()).toEqual([{ short: 'sắp bỏ đi', long: 'Họ muốn bỏ bạn vì bất mãn, còn 5 lượt.', isBad: true }, waiting]);
    // The reason is gone since the last turn, which only the next one finds out.
    delete s.opinions['0-1'];
    expect(lines()).toEqual([waiting]);
    s.annexations = [{ by: 3, of: 1, left: 5, perTurn: 1125, prices: {} }];
    s.factions[1]!.restless = 0;
    expect(lines()).toEqual([]);
    expect(opinionWords(w, s, 1).label).toBe('Chư hầu của bạn');
  });
});

test('tickets are told with when the next one comes, and that none comes on top of the most', () => {
  const { w, s } = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' }, tickets: { me: 2 } });
  s.turn = 2;
  expect(ticketWords(w, s)).toEqual({ value: '2/4', note: 'Thêm 1 phiếu sau 3 lượt' });
  expect(countryProblemWords(w, s, 1, 'noTicket')).toBe('Hết phiếu, thêm 1 phiếu sau 3 lượt');
  s.factions[0]!.tickets = 4;
  expect(ticketWords(w, s)).toEqual({ value: '4/4', note: 'Đã đủ, phiếu mới sẽ mất' });
  // A vassal gets none.
  Object.assign(s.factions[0]!, { tickets: 1, lord: 1 });
  expect(ticketWords(w, s).note).toBe('Chư hầu không được thêm phiếu');
});

test('soldiers have the name of their own era', () => {
  const { w } = board();
  w.bundle.units.eras = [{ id: 'old', name: '' }, { id: 'now', name: '' }];
  w.bundle.units.classes = [{ id: 'foot', name: 'Bộ binh', eras: { old: 'Lính giáo', now: 'Lính súng' } }];
  expect([0, 1, 9].map((lag) => unitName(w.bundle, { class: 'foot', lag, men: 1 }))).toEqual(['Lính súng', 'Lính giáo', 'Lính giáo']);
  expect(unitName(w.bundle, { class: 'gone', lag: 0, men: 1 })).toBe('gone');
});

test('trouble with supplies is told with what it costs', () => {
  expect(strainWords({ cutOff: true, surrounded: false, loss: 0.04 })).toBe('Bị cô lập: mất khoảng 4% quân mỗi lượt');
  expect(strainWords({ cutOff: false, surrounded: true, loss: 0.1 })).toBe('Bị bao vây: mất khoảng 10% quân mỗi lượt');
  expect(strainWords({ cutOff: true, surrounded: true, loss: 0.12 })).toBe('Bị cô lập và bao vây: mất khoảng 12% quân mỗi lượt');
});

/** 0 me, 1 enemy, 2 third; provinces home, next, far, other. */
const MINE: [TurnEvent, string][] = [
  [{ type: 'clash', province: 1, winner: 0, loser: 1, factions: [0, 1], winnerLost: 1100, loserLost: 2000 }, 'Bạn thắng enemy khi chạm trán ở NEXT. Bạn mất 1.100 quân, enemy mất 2.000 quân.'],
  [{ type: 'clash', province: 1, winner: 1, loser: 0, factions: [1, 0], winnerLost: 5, loserLost: 6 }, 'enemy thắng bạn khi chạm trán ở NEXT. enemy mất 5 quân, bạn mất 6 quân.'],
  [{ type: 'assault', province: 1, attacker: 0, defender: 1, factions: [0, 1], won: true, attackersLost: 10, defendersLost: 20, wall: 0, joint: 0, landed: false }, 'Bạn đánh thắng ở NEXT. Bên đánh mất 10 quân, bên giữ mất 20 quân.'],
  [{ type: 'assault', province: 1, attacker: 0, defender: 1, factions: [0, 1], won: true, attackersLost: 10, defendersLost: 20, wall: 0, joint: 0, landed: true }, 'Bạn đổ bộ thành công vào NEXT. Bên đánh mất 10 quân, bên giữ mất 20 quân.'],
  [{ type: 'assault', province: 1, attacker: 0, defender: 1, factions: [0, 1], won: false, attackersLost: 10, defendersLost: 20, wall: 0, joint: 0, landed: true }, 'Bạn đổ bộ vào NEXT nhưng chưa hạ được. Bên đánh mất 10 quân, bên giữ mất 20 quân.'],
  [{ type: 'assault', province: 0, attacker: 1, defender: 0, factions: [1, 0], won: false, attackersLost: 10, defendersLost: 20, wall: 40, joint: 0.05, landed: false }, 'enemy đánh HOME nhưng chưa hạ được, có hiệp đồng +5%. Bên đánh mất 10 quân, bên giữ mất 20 quân. Tường còn 40 máu.'],
  // How many men stand behind a foreign wall is not told, nor whether there are any.
  [{ type: 'bombarded', province: 1, by: 0, holder: 1, factions: [0, 1], damage: 15, wall: 85, share: 0.0225, men: 90, own: 0, militia: 38 }, 'Bạn bắn phá tường NEXT: tường mất 15 máu, còn 85. Quân giữ thành hao khoảng 2%.'],
  [{ type: 'bombarded', province: 1, by: 0, holder: 1, factions: [0, 1], damage: 15, wall: 85, share: 0.0225, men: 0, own: 0, militia: 38 }, 'Bạn bắn phá tường NEXT: tường mất 15 máu, còn 85. Quân giữ thành hao khoảng 2%.'],
  [{ type: 'bombarded', province: 1, by: 0, holder: 1, factions: [0, 1], damage: 2, wall: 98, share: 0.003, men: 0, own: 0, militia: 5 }, 'Bạn bắn phá tường NEXT: tường mất 2 máu, còn 98. Quân giữ thành hao khoảng 1%.'],
  [{ type: 'bombarded', province: 0, by: 1, holder: 0, factions: [0, 1], damage: 15, wall: 85, share: 0.0225, men: 90, own: 0, militia: 75 }, 'enemy bắn phá tường HOME: tường mất 15 máu, còn 85. Trong thành mất 90 quân và 75 dân binh.'],
  [{ type: 'bombarded', province: 3, by: 1, holder: 2, factions: [1, 2, 0], damage: 15, wall: 85, share: 0.0225, men: 300, own: 90, militia: 75 }, 'enemy bắn phá tường OTHER: tường mất 15 máu, còn 85. Bạn mất 90 quân ở đó.'],
  [{ type: 'captured', province: 3, by: 0, from: null }, 'Bạn chiếm được OTHER của Nobody.'],
  [{ type: 'captured', province: 0, by: 1, from: 0 }, 'enemy chiếm được HOME của bạn.'],
  [{ type: 'occupied', province: 1, by: 0, from: 1 }, 'Bạn tạm chiếm NEXT của enemy.'],
  [{ type: 'liberated', province: 0, owner: 0, by: 0 }, 'Bạn lấy lại được HOME.'],
  [{ type: 'liberated', province: 0, owner: 0, by: 2 }, 'third lấy lại HOME cho bạn.'],
  [{ type: 'chieftainJoined', faction: 1, by: 0, provinces: [1, 2], men: 1500 }, 'enemy quy phục bạn, mang theo 2 tỉnh và 1.500 quân.'],
  [{ type: 'merged', corps: 99, into: 1, faction: 0, province: 0 }, 'Hai quân đoàn ở HOME đã gộp thành quân đoàn 1.'],
  [{ type: 'attrition', corps: 1, faction: 0, province: 0, lost: 120, cutOff: true, surrounded: false }, 'Quân đoàn 1 ở HOME bị cô lập, mất 120 quân.'],
  [{ type: 'deserted', faction: 0, men: 1200 }, 'Phá sản: 1.200 quân đã bỏ đi.'],
  [{ type: 'indebted', faction: 0, turns: 2, limit: 5 }, 'Kho đang âm, nợ lượt 2/5.'],
  [{ type: 'bankrupt', faction: 0 }, 'Nước bạn đã phá sản: quân đào ngũ, các tỉnh mất ổn định.'],
  [{ type: 'destroyed', corps: 99, faction: 0, province: 1 }, 'Một quân đoàn của bạn ở NEXT đã tan rã.'],
  [{ type: 'wallRepaired', province: 0 }, 'Tường HOME đã sửa xong.'],
  [{ type: 'built', province: 0, building: 'market', by: 0 }, 'Đã xây xong market ở HOME.'],
  [{ type: 'orderCancelled', corps: 1, faction: 0, province: 1 }, 'Quân đoàn 1 phải bỏ lệnh ở NEXT.'],
  [{ type: 'warDeclared', by: 0, on: 1, just: true }, 'Bạn tuyên chiến với enemy.'],
  [{ type: 'warDeclared', by: 1, on: 0, just: false }, 'enemy tuyên chiến với bạn mà không có lý do chính đáng.'],
  [{ type: 'allianceEnded', sides: [0, 2], by: null }, 'Liên minh giữa bạn và third đã hết hạn.'],
  [{ type: 'allianceEnded', sides: [0, 2], by: 2 }, 'third hủy liên minh với bạn.'],
  [{ type: 'effortEnded', by: 0, on: 2, kind: 'improve' }, 'Bạn đã làm xong việc cải thiện quan hệ với third.'],
  [{ type: 'effortEnded', by: 2, on: 0, kind: 'provoke' }, 'third đã thôi gây thù với bạn.'],
  [{ type: 'allied', by: 0, with: 2, accepted: true }, 'Bạn và third đã liên minh.'],
  [{ type: 'allied', by: 0, with: 2, accepted: false }, 'third từ chối liên minh với bạn.'],
  [{ type: 'sworn', lord: 0, vassal: 2, isForced: false, left: [1] }, 'third nhận làm chư hầu của bạn.'],
  [{ type: 'sworn', lord: 1, vassal: 2, isForced: false, left: [0] }, 'third thành chư hầu của enemy. Liên minh với bạn chấm dứt.'],
  [{ type: 'sworn', lord: 1, vassal: 2, isForced: false, left: [] }, 'third thành chư hầu của enemy.'],
  [{ type: 'vassalRefused', lord: 0, by: 2 }, 'third từ chối làm chư hầu của bạn.'],
  [{ type: 'vassalRestless', lord: 0, vassal: 2, why: 'strong', left: 4, isWarning: true }, 'third muốn bỏ bạn vì đã mạnh hơn, còn 4 lượt.'],
  [{ type: 'vassalRestless', lord: 0, vassal: 2, why: 'cold', left: 1, isWarning: true }, 'third muốn bỏ bạn vì bất mãn, còn 1 lượt.'],
  [{ type: 'vassalLeft', lord: 0, vassal: 2, why: 'released' }, 'Bạn thả third.'],
  [{ type: 'vassalLeft', lord: 0, vassal: 2, why: 'strong' }, 'third bỏ bạn vì đã mạnh hơn.'],
  [{ type: 'vassalLeft', lord: 1, vassal: 2, why: 'cold' }, 'third bỏ enemy vì bất mãn.'],
  [{ type: 'becameEnemy', faction: 2, ours: 0, theirs: 1 }, 'third thành kẻ thù của bạn vì chiến tranh giữa bạn và enemy.'],
  [{ type: 'vassalLeft', lord: 1, vassal: 2, why: 'lordGone' }, 'third được tự do vì enemy không còn làm nước chủ.'],
  [{ type: 'annexStarted', by: 0, of: 2 }, 'Bạn bắt đầu nhập đất của third.'],
  [{ type: 'annexStarted', by: 1, of: 2 }, 'enemy bắt đầu nhập đất của third.'],
  [{ type: 'annexRefused', by: 0, of: 2 }, 'third từ chối để bạn nhập đất.'],
  [{ type: 'voted', by: 0, of: 2, joined: [1, 2], against: [3], percents: [60, 70] }, 'Bầu cử ở third: NEXT và FAR về với bạn, OTHER chưa thuận.'],
  [{ type: 'voted', by: 0, of: 2, joined: [], against: [3], percents: [] }, 'Bầu cử ở third: OTHER chưa thuận.'],
  [{ type: 'voted', by: 1, of: 2, joined: [2], against: [3], percents: [60] }, 'enemy nhập FAR của third.'],
  [{ type: 'persuaded', by: 0, of: 2, province: 0, how: 'paid' }, 'HOME về với bạn vì bạn trả thêm tiền.'],
  [{ type: 'persuaded', by: 0, of: 2, province: 0, how: 'pledged' }, 'HOME về với bạn vì bạn hứa xây công trình.'],
  [{ type: 'persuaded', by: 1, of: 2, province: 2, how: 'pledged' }, 'enemy nhập FAR của third.'],
  [{ type: 'renewed', by: 0, with: 2, kind: 'alliance', accepted: true }, 'Bạn và third gia hạn liên minh.'],
  [{ type: 'renewed', by: 0, with: 2, kind: 'truce', accepted: false }, 'third từ chối gia hạn hòa bình với bạn.'],
  [{ type: 'renewed', by: 1, with: 2, kind: 'truce', accepted: true }, 'enemy và third gia hạn hòa bình.'],
  [{ type: 'pledgeKept', province: 0 }, 'Đã xây đủ những gì hứa với dân HOME.'],
  [{ type: 'pledgeDue', province: 0, left: 3 }, 'Còn 3 lượt để xây những gì đã hứa với dân HOME.'],
  [{ type: 'pledgeBroken', province: 1, by: 0 }, 'Quá hạn mà chưa xây đủ những gì hứa với dân NEXT.'],
  [{ type: 'annexStopped', by: 0, of: 2, why: 'money' }, 'Việc nhập đất của third dừng vì không đủ tiền. Tiền đã trả mất.'],
  [{ type: 'annexStopped', by: 1, of: 2, why: 'money' }, 'enemy thôi nhập đất của third.'],
  [{ type: 'annexed', by: 0, of: 2, provinces: [2, 3], men: 1200 }, 'Bạn đã nhập đất của third: 2 tỉnh và 1.200 quân.'],
  [{ type: 'annexed', by: 1, of: 2, provinces: [2], men: 1200 }, 'enemy đã nhập đất của third: 1 tỉnh.'],
  [{ type: 'ceasefireOffered', by: 1, to: 0, refused: false, terms: null }, 'enemy xin hòa trắng với bạn.'],
  [{ type: 'ceasefireOffered', by: 0, to: 1, refused: true, terms: null }, 'enemy từ chối hòa trắng với bạn.'],
  [{ type: 'ceasefireOffered', by: 1, to: 0, refused: false, terms: { take: [0], give: [], money: 0 } }, 'enemy muốn đàm phán hòa với bạn.'],
  [{ type: 'ceasefireOffered', by: 0, to: 1, refused: true, terms: { take: [1], give: [], money: 0 } }, 'enemy từ chối hòa đàm phán với bạn.'],
  [{ type: 'ceasefire', sides: [1, 0], payer: null, money: 0 }, 'enemy và bạn đã ký hòa trắng.'],
  [{ type: 'ceasefire', sides: [1, 0], payer: 0, money: 900 }, 'enemy và bạn đã ký hòa trắng, bạn trả 900 tiền.'],
  [{ type: 'ceasefire', sides: [1, 2], payer: 1, money: 900 }, 'enemy và third đã ký hòa trắng.'],
  [{ type: 'settled', by: 0, with: 1, take: [1, 2], give: [0], money: 600 }, 'Bạn và enemy đã ký hòa: bạn nhận NEXT, FAR và 600 tiền; enemy nhận HOME.'],
  [{ type: 'settled', by: 1, with: 0, take: [], give: [], money: -600 }, 'enemy và bạn đã ký hòa: bạn nhận 600 tiền.'],
  [{ type: 'settled', by: 1, with: 2, take: [2], give: [], money: 600 }, 'enemy và third đã ký hòa: enemy nhận FAR.'],
  [{ type: 'settled', by: 1, with: 2, take: [], give: [], money: 600 }, 'enemy và third đã ký hòa.'],
  [{ type: 'peace', winner: 0, loser: 1, provinces: [1, 2], men: 1000, money: 0 }, 'Bạn thắng enemy và ký hòa bình, nhận NEXT, FAR và 1.000 quân.'],
  [{ type: 'peace', winner: 0, loser: 1, provinces: [1, 2], men: 1000, money: 2400 }, 'Bạn thắng enemy và ký hòa bình, nhận NEXT, FAR, 1.000 quân và 2.400 tiền.'],
  [{ type: 'peace', winner: 0, loser: 1, provinces: [1], men: 0, money: 0, vassal: true }, 'Bạn thắng enemy và ký hòa bình, nhận NEXT và enemy làm chư hầu.'],
  [{ type: 'peace', winner: 0, loser: 1, provinces: [], men: 0, money: 0, vassal: true }, 'Bạn thắng enemy và ký hòa bình, nhận enemy làm chư hầu.'],
  [{ type: 'peace', winner: 0, loser: 1, provinces: [], men: 0, money: 300 }, 'Bạn thắng enemy và ký hòa bình, nhận 300 tiền.'],
  [{ type: 'peace', winner: 1, loser: 0, provinces: [], men: 0, money: 0 }, 'enemy thắng bạn và ký hòa bình, không đòi gì.'],
  [{ type: 'eliminated', faction: 1 }, 'enemy đã mất nước.'],
  [{ type: 'seceded', province: 1, faction: 2, from: [0], provinces: [1] }, 'NEXT tách khỏi bạn, lập third.'],
  [{ type: 'seceded', province: 1, faction: 2, from: [0, 1], provinces: [1, 3] }, 'NEXT và 1 tỉnh khác tách khỏi bạn và enemy, lập third.'],
  [{ type: 'assimilated', province: 0 }, 'Đã đồng hóa xong HOME.'],
  [{ type: 'riot', province: 0 }, 'Bạo loạn ở HOME: tỉnh ngừng nộp thuế và không tuyển quân được.'],
  [{ type: 'calmed', province: 0 }, 'HOME đã hết bạo loạn.'],
  [{ type: 'unrest', provinces: [0, 1], to: 'riot' }, '2 tỉnh sắp bạo loạn trong 5 lượt tới: HOME, NEXT.'],
  [{ type: 'unrest', provinces: [0], to: 'secession' }, '1 tỉnh sắp ly khai trong 5 lượt tới: HOME.'],
  [{ type: 'gameOver', outcome: 'won' }, 'Bạn đã thống nhất đất nước.'],
];

test.each(MINE)('the player is told about %o', (event, sentence) => {
  const { game, corps } = board();
  corps('me', 'home', 1000);
  expect(eventWords(game, event)).toBe(sentence);
});

test('what others do among themselves stays unknown, news about countries travels', () => {
  const { game } = board();
  const hidden: TurnEvent[] = [
    { type: 'pledgeKept', province: 1 }, { type: 'pledgeDue', province: 1, left: 3 }, { type: 'pledgeBroken', province: 1, by: 1 },
    { type: 'annexRefused', by: 1, of: 2 }, { type: 'voted', by: 1, of: 2, joined: [], against: [3], percents: [] },
    { type: 'marched', corps: 1, faction: 0, from: 0, to: 1 },
    { type: 'clash', province: 2, winner: 1, loser: 2, factions: [1, 2], winnerLost: 1, loserLost: 1 },
    { type: 'assault', province: 3, attacker: 1, defender: 2, factions: [1, 2], won: true, attackersLost: 1, defendersLost: 1, wall: 0, joint: 0, landed: true },
    { type: 'bombarded', province: 3, by: 1, holder: 2, factions: [1, 2], damage: 5, wall: 50, share: 0.0075, men: 10, own: 0, militia: 5 },
    { type: 'captured', province: 3, by: 1, from: 2 }, { type: 'occupied', province: 3, by: 1, from: 2 }, { type: 'liberated', province: 3, owner: 2, by: 2 },
    { type: 'merged', corps: 8, into: 9, faction: 1, province: 1 }, { type: 'attrition', corps: 8, faction: 1, province: 1, lost: 9, cutOff: true, surrounded: false },
    { type: 'assimilated', province: 1 }, { type: 'riot', province: 1 }, { type: 'calmed', province: 1 }, { type: 'deserted', faction: 1, men: 500 }, { type: 'indebted', faction: 1, turns: 1, limit: 5 }, { type: 'bankrupt', faction: 1 }, { type: 'destroyed', corps: 8, faction: 1, province: 1 }, { type: 'wallRepaired', province: 1 }, { type: 'built', province: 1, building: 'market', by: 1 }, { type: 'orderCancelled', corps: 8, faction: 1, province: 0 },
    { type: 'effortEnded', by: 1, on: 2, kind: 'improve' }, { type: 'allied', by: 1, with: 2, accepted: false }, { type: 'renewed', by: 1, with: 2, kind: 'alliance', accepted: false }, { type: 'ceasefireOffered', by: 1, to: 2, refused: true, terms: null }, { type: 'vassalRefused', lord: 1, by: 2 },
    { type: 'sworn', lord: 0, vassal: 1, isForced: true, left: [] }, { type: 'vassalRestless', lord: 1, vassal: 2, why: 'cold', left: 3, isWarning: true },
  ];
  expect(hidden.map((event) => eventWords(game, event))).toEqual(hidden.map(() => null));
  const news: TurnEvent[] = [
    { type: 'seceded', province: 2, faction: 2, from: [1], provinces: [2] }, { type: 'warDeclared', by: 1, on: 2, just: true }, { type: 'allied', by: 1, with: 2, accepted: true }, { type: 'allianceEnded', sides: [1, 2], by: 1 }, { type: 'ceasefire', sides: [1, 2], payer: null, money: 0 },
    { type: 'peace', winner: 1, loser: 2, provinces: [3], men: 0, money: 0 }, { type: 'eliminated', faction: 2 }, { type: 'chieftainJoined', faction: 2, by: 1, provinces: [3], men: 0 },
  ];
  expect(news.map((event) => eventWords(game, event))).not.toContain(null);
});

/** What the player reads after a turn that is really played. */
const logOf = async ({ w, s }: ReturnType<typeof testGame>) => {
  const game = new Game(w, s, async (state) => runTurn(w, state));
  await game.endTurn();
  return game.events.flatMap((event) => eventWords(game, event) ?? []);
};

test.each([['lost', 20_000], ['won', 1000]])('a battle on allied land with own corps is told when it is %s', async (_, men) => {
  const g = testGame({ links: 'home-friend friend-hostile', factions: { me: 'home', ally: 'friend', enemy: 'hostile' }, wars: ['ally-enemy', 'me-enemy'], alliances: ['me-ally'] });
  g.corps('me', 'friend', 3000);
  g.corps('enemy', 'hostile', men, { order: { type: 'attack', to: g.p('friend') } });
  expect(await logOf(g)).toContainEqual(expect.stringMatching(/^enemy đánh (thắng ở )?FRIEND/));
});

test('fire at a wall is told although the province is lost in the same turn', async () => {
  const g = testGame({ links: 'home-hostile home-back', factions: { me: 'back home', enemy: 'hostile' }, wars: ['me-enemy'], buildings: { home: ['wall'] } });
  g.corps('enemy', 'hostile', 20_000, { order: { type: 'attack', to: g.p('home') } });
  g.corps('enemy', 'hostile', 2000, { engines: 2, order: { type: 'bombard', to: g.p('home') } });
  const log = await logOf(g);
  expect(log).toContain('enemy tạm chiếm HOME của bạn.');
  expect(log).toContainEqual(expect.stringMatching(/^enemy bắn phá tường HOME/));
});

test('a saved game that may still open one day is not replaced without a question', () => {
  expect(replaceQuestion(null)).toBeNull();
  expect(replaceQuestion({ name: null, turn: null, problem: 'broken' })).toBeNull();
  expect(replaceQuestion({ name: 'X', turn: 17, problem: null }, 'founded')).toBe('Ván Lập quốc ở lượt 17 sẽ mất, ván theo chiến dịch vẫn còn. Bắt đầu ván mới?');
  expect(replaceQuestion({ name: null, turn: 7, problem: null })).toBe('Ván đang chơi ở lượt 7 sẽ mất. Bắt đầu ván mới?');
  expect(replaceQuestion({ name: null, turn: null, problem: 'unreadable' })).toBe('Ván đã lưu sẽ mất, dù có thể vẫn còn tốt và chỉ đang bị giữ. Bắt đầu ván mới?');
  expect(replaceQuestion({ name: null, turn: null, problem: 'packs' })).toBe('Ván đã lưu sẽ mất, dù có thể mở lại được nếu trả gói về như cũ. Bắt đầu ván mới?');
  expect(replaceQuestion({ name: null, turn: null, problem: 'version' })).toBe('Ván đã lưu sẽ mất, dù có thể mở lại được bằng đúng phiên bản game đã lưu nó. Bắt đầu ván mới?');
});

test('how many men a chieftain brings is told only to the lord who gets them', () => {
  const { game } = board();
  expect(eventWords(game, { type: 'chieftainJoined', faction: 2, by: 1, provinces: [2, 3], men: 1500 })).toBe('third quy phục enemy, mang theo 2 tỉnh.');
});

test('friendliness has a name that follows the limits in the rules', () => {
  const { w, s } = board();
  const label = (value: number) => { s.opinions['0-2'] = value; return opinionWords(w, s, 2); };
  expect([-60, -59, 29, 30, 59, 60].map((value) => label(value).label)).toEqual(['Thù ghét', 'Bình thường', 'Bình thường', 'Bạn bè', 'Bạn bè', 'Có thể liên minh']);
  expect(label(42).value).toBe(42);
  expect(opinionWords(w, s, 1).label).toBe('Kẻ thù');
  s.alliances = [{ sides: [0, 2], until: 9, since: 1 }];
  expect(opinionWords(w, s, 2).label).toBe('Đồng minh');
});

test('leaving an alliance is asked about with its price', () => {
  const { w, s } = board();
  expect(breakQuestion(w, s, 2)).toBe('Hủy liên minh với third? third sẽ giảm 40 thân thiện với bạn, mọi nước khác giảm 10.');
});

test('a building is told by what it would do in this very province', () => {
  const { w, s, p } = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' }, people: { a: 20_000 }, buildings: { a: ['city'] } });
  w.bundle.units.buildings.find(({ id }) => id === 'moat')!.note = 'Hào quanh thành';
  expect(['market', 'farm', 'moat'].map((id) => buildingWords(w, s, p('a'), id))).toEqual(['+60 tiền mỗi lượt, 20 lượt hoàn vốn', '+100 dân mỗi lượt', 'Hào quanh thành']);
  // 10,000 people: 20 more money for 2,000, and 25 more people.
  expect(buildingWords(w, s, p('b'), 'city')).toBe('+20 tiền mỗi lượt, 100 lượt hoàn vốn, +25 dân mỗi lượt');
});

test('a port is told by its money and by what it opens', () => {
  const { w, s, p } = testGame({ links: 'a-b', factions: { me: 'a b' }, seas: 'bay', seaLinks: 'a-bay' });
  expect(buildingWords(w, s, p('a'), 'port')).toBe('+100 tiền mỗi lượt, 15 lượt hoàn vốn. Cho quân xuống biển');
  expect([hasCoast(w, s, 0), hasCoast(w, { ...s, owner: [0, 1] }, 0)]).toEqual([true, false]);
});

test('what a building or a corps still needs is named', () => {
  const { w, s, p } = testGame({ links: 'a-b', factions: { me: 'a b' }, money: { me: 100 } });
  w.bundle.units.buildings = w.bundle.units.buildings.map((one) => ({ ...one, name: { city: 'Thành', stable: 'Chuồng ngựa' }[one.id] ?? one.id }));
  expect(buildRefusal(w, s, 'wall', 'needsBuilding')).toBe('Cần có Thành trước.');
  expect(buildRefusal(w, s, 'wall', 'noMoney')).toBe('Còn thiếu 900 tiền.');
  expect(buildRefusal(w, s, 'wall', 'busyBuilding')).toBe('Tỉnh đang xây một công trình khác.');
  expect(raiseRefusal(w, s, p('a'), 'cavalry', 1000, 'needsBuilding')).toBe('Cần có Chuồng ngựa trước.');
  expect(raiseRefusal(w, s, p('a'), 'infantry', 1000, 'noMoney')).toBe('Còn thiếu 50 tiền.');
  expect(raiseRefusal(w, s, p('a'), 'siege', 499, 'tooFewPeople')).toBe('Cần ít nhất 500 lính cho một máy.');
  expect(raiseRefusal(w, s, p('a'), 'infantry', 9000, 'tooFewPeople')).toBe('Không đủ người để tuyển.');
});

test('the treasury is told with what the next turn brings, item by item', () => {
  const g = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' }, people: { a: 50_000 }, buildings: { a: ['market'] }, money: { me: 2340 } });
  g.corps('me', 'a', 4000);
  const books = booksOf(g.w, g.s, 0);
  expect(books).toEqual({ money: 2340, tax: 500, buildings: 150, ports: 0, trade: 0, tribute: 0, wages: 140, assimilation: 0, annexation: 0, stopsAnnexing: false, repairs: 0, inflation: 0, safe: 3300, change: 510, isShort: false, debt: 0, debtTurns: 5, isPaused: false });
  expect(moneyWords({ ...books, assimilation: 25, change: 485 })).toMatchObject({ value: '2.340 (+485)', lines: [['Thuế', '+500'], ['Công trình', '+150'], ['Giao thương', '0'], ['Lương', '−140'], ['Đồng hóa', '−25'], ['Mức kho an toàn', '3.300']] });
  expect(moneyWords({ ...books, isPaused: true }).warning).toBe('Lượt tới không đủ tiền nên đồng hóa tạm dừng.');
  expect(moneyWords(books)).toEqual({
    value: '2.340 (+510)', lines: [['Thuế', '+500'], ['Công trình', '+150'], ['Giao thương', '0'], ['Lương', '−140'], ['Mức kho an toàn', '3.300']], warning: null,
  });
  expect(moneyWords({ ...books, ports: 100, change: 610 }).lines).toContainEqual(['Tiền cảng', '+100']);
  expect(moneyWords({ ...books, annexation: 450, change: 60 }).lines).toContainEqual(['Nhập đất', '−450']);
  expect(moneyWords({ ...books, stopsAnnexing: true }).warning).toBe('Lượt tới không đủ tiền nên việc nhập đất sẽ dừng.');
  expect(moneyWords({ ...books, tribute: 40, change: 550 }).lines).toContainEqual(['Tiền cống', '+40']);
  expect(moneyWords({ ...books, repairs: 250, change: 260 }).lines).toContainEqual(['Sửa tường', '−250']);
  expect(moneyWords({ ...books, inflation: 1000, change: -490 })).toMatchObject({ value: '2.340 (−490)', lines: expect.arrayContaining([['Lạm phát', '−1.000'], ['Mức kho an toàn', '3.300']]) });
  g.s.factions[0]!.money = 0;
  g.corps('me', 'a', 20_000);
  const warned = (money: number, debt: number) => {
    Object.assign(g.s.factions[0]!, { money, debt });
    const { value, warning } = moneyWords(booksOf(g.w, g.s, 0));
    return [value, warning];
  };
  expect([warned(0, 0), warned(-190, 1), warned(-760, 4), warned(-950, 5), warned(-1140, 6), warned(-100, 1)]).toEqual([
    ['0 (−190)', 'Lượt tới kho sẽ âm. Âm 5 lượt liền thì phá sản.'], ['−190 (−190)', 'Nợ lượt 1/5.'], ['−760 (−190)', 'Nợ lượt 4/5.'],
    ['−950 (−190)', 'Lượt tới phá sản: quân đào ngũ, các tỉnh mất ổn định.'], ['−1.140 (−190)', 'Đang phá sản: quân đào ngũ, các tỉnh mất ổn định.'], ['−100 (−190)', 'Nợ lượt 1/5.'],
  ]);
});

test('disbanding tells who goes where, and which of the places are lost', () => {
  const g = testGame({ links: 'a-b b-c', factions: { me: 'a b', other: 'c' } });
  const corps = g.corps('me', 'a', 3000, { homes: { 0: 2, 2: 1 }, number: 4 });
  const game = new Game(g.w, g.s, () => Promise.reject(new Error('no turns here')));
  expect(disbandQuestion(game, corps)).toEqual({ title: 'Giải tán quân đoàn 4?', text: 'Lính về quê làm dân: 2.000 người về A, 1.000 người về C (không còn là đất của bạn).' });
  expect(disbandQuestion(game, { ...corps, engines: 2 }).text).toMatch(/ Máy công thành sẽ mất\.$/);
});

test('raising a corps tells its wages, and warns when the next turn cannot pay them', () => {
  const books = { tax: 300, buildings: 0, ports: 0, trade: 0, tribute: 0, money: 100, wages: 50, assimilation: 0, annexation: 0, stopsAnnexing: false, repairs: 0, inflation: 0, safe: 3000, change: 250, isShort: false, debt: 0, debtTurns: 5, isPaused: false };
  expect(upkeepWords(books, { ...books, wages: 383, change: -83 })).toEqual({ text: 'Thêm 333 lương mỗi lượt.', warning: null });
  expect(upkeepWords(books, { ...books, money: 0, wages: 1383, change: -1083, isShort: true, debt: 1 })).toEqual({ text: 'Thêm 1.333 lương mỗi lượt.', warning: 'Lượt tới thiếu 1.083 tiền trả lương, kho sẽ âm.' });
});

test('the names of the terrain are those of the rules', () => {
  expect(TERRAIN_NAMES).toEqual({ plain: 'Đồng bằng', hills: 'Trung du, ven biển', mountain: 'Miền núi' });
});

describe('what going by sea means', () => {
  const invasion = () => testGame({
    links: 'inland-port beach-hill', factions: { me: 'port inland', foe: 'beach hill' }, wars: ['me-foe'],
    seas: 'bay gulf', seaLinks: 'port-bay bay-gulf gulf-beach', buildings: { port: ['port'] },
  });

  test('an attack from the sea', () => {
    const { w, s, p, corps } = invasion();
    expect(sailQuestion(w, s, [corps('me', 'port', 3000)], 'attack', p('beach'))).toEqual({
      title: 'Đi đường biển tới BEACH?',
      text: 'Đi đường biển mất 3 lượt, trong đó 2 lượt ở trên biển. Lương hai lượt đó là 420 tiền, gấp đôi trên cạn. Chưa chiếm được thì quân ở lại trên biển và vẫn trả lương gấp đôi.',
    });
  });

  test('a move to a province, and one to a zone', () => {
    const { w, s, p, corps } = invasion();
    s.occupier[p('beach')] = 1;
    const mine = corps('me', 'port', 3000);
    expect(sailQuestion(w, s, [mine], 'move', p('beach'))?.text).toBe('Đi đường biển mất 3 lượt, trong đó 2 lượt ở trên biển. Lương hai lượt đó là 420 tiền, gấp đôi trên cạn.');
    expect(sailQuestion(w, s, [mine], 'move', p('bay'))?.text).toBe('Đi đường biển mất 1 lượt, trong đó 1 lượt ở trên biển. Lương lượt đó là 210 tiền, gấp đôi trên cạn. Quân ở lại đó thì mỗi lượt vẫn trả lương gấp đôi.');
  });

  test('of a group only those who go by sea count', () => {
    const { w, s, p, corps } = invasion();
    s.occupier[p('beach')] = 1;
    const group = [corps('me', 'port', 3000), corps('me', 'beach', 9000)];
    expect(sailQuestion(w, s, group, 'attack', p('hill'))?.text).toMatch(/^1 trong 2 quân đoàn đi đường biển\. Đi đường biển mất 4 lượt, trong đó 2 lượt ở trên biển\. Lương hai lượt đó là 420 tiền/);
    const both = [group[0]!, corps('me', 'port', 1000)];
    expect(sailQuestion(w, s, both, 'move', p('beach'))?.text).toMatch(/^Cả 2 quân đoàn đi đường biển\. .* là 560 tiền/);
    // Engines take no part in an attack, so they pay nothing.
    group.push(corps('me', 'port', 3000, { engines: 2 }));
    expect(sailQuestion(w, s, group, 'attack', p('hill'))?.text).toMatch(/^1 trong 2 .* là 420 tiền/);
  });

  test('nobody is asked who stays on land, or is at sea already', () => {
    const { w, s, p, corps } = invasion();
    expect(sailQuestion(w, s, [corps('me', 'port', 3000)], 'move', p('inland'))).toBeNull();
    expect(sailQuestion(w, s, [corps('me', 'bay', 3000)], 'attack', p('beach'))).toBeNull();
  });

  test('a zone out of sight says how to see it', () => {
    const { w, s, p } = invasion();
    expect(hiddenWords(w, s, p('gulf'))).toBe('Không có quân hay tỉnh nào của bạn ở gần để nhìn thấy vùng này.');
  });
});

test('dates and lengths, with a calendar and without', () => {
  const calendar = { year: 966, month: 1, day: 1, daysPerTurn: 10 };
  expect(dateWords({ year: 967, month: 2, day: 1 })).toBe('Ngày 1 tháng 2 năm 967');
  expect([lengthWords(calendar, 4), lengthWords(null, 4)]).toEqual(['4 lượt (40 ngày)', '4 lượt']);
  expect([priceWords(calendar, 1200, 2), priceWords(null, 1200, 2)]).toEqual(['1.200 tiền, 2 lượt (20 ngày)', '1.200 tiền, 2 lượt']);
});

test('every boon is told in one short line', () => {
  const { w } = testGame({ links: 'a-b', factions: { me: 'a', other: 'b' } });
  expect(Object.keys(w.bundle.balance.boons).map((id) => boonWords(w.bundle, id))).toEqual([
    '+800 tiền đầu ván', 'Thuế +4%', 'Lương lính −4%', 'Tuyển quân rẻ hơn 10%', 'Xây port rẻ hơn 40%', 'Xây barracks rẻ hơn 40%', 'Xây farm rẻ hơn 40%',
    'Xây stable rẻ hơn 40%', 'Xây forge rẻ hơn 40%', 'Xây market rẻ hơn 25%', 'Xây city, wall rẻ hơn 15%', 'Sức đánh +3%', 'Sức thủ +4%', 'Kỵ binh đánh +10%',
    'Vây thành: phá tường, bắn phá +25%', 'Mưu lược: đánh từ 2 hướng trở lên +5 điểm %', 'Quân đoàn ở kinh đô thêm 500 lính', 'Quân đoàn ở kinh đô có sẵn bậc Sĩ',
    'Quân hồi nhanh hơn 25%', 'Hao quân khi bị cắt đường, bị vây giảm 30%', 'Thân thiện đầu ván +10 với mọi sứ quân', 'Dễ mời làm đồng minh, chư hầu +10 điểm %',
    'Nhập đất rẻ hơn 10%', 'Ổn định +1 mỗi lượt', 'Dân tăng nhanh hơn 15%',
  ]);
  w.bundle.balance.boons.attack!.value = 0.025;
  expect(boonWords(w.bundle, 'attack')).toBe('Sức đánh +2,5%');
  expect(boonWords(w.bundle, 'gone')).toBe('');
});

test('what is left of a building goes down with the days of the turn', () => {
  const calendar = { year: 966, month: 1, day: 1, daysPerTurn: 10 };
  expect([leftWords(calendar, 4), leftWords(calendar, 4, 3), leftWords(calendar, 1, 9), leftWords(null, 4, 3)]).toEqual(['còn 4 lượt (40 ngày)', 'còn 4 lượt (37 ngày)', 'còn 1 lượt (1 ngày)', 'còn 4 lượt']);
  const { w } = testGame({ links: 'a-b', factions: { me: 'a b' } });
  w.bundle.campaign.calendar = calendar;
  const work = { building: 'market', left: 2, turns: 2, paid: 0 };
  expect(workWords(w.bundle, work, 4)).toBe('Đang xây market, còn 2 lượt (16 ngày)');
  // What has not begun takes as long as ever.
  expect(priceWords(calendar, 1200, 2)).toBe('1.200 tiền, 2 lượt (20 ngày)');
});

test.each<[TurnEvent, string | null]>([
  [{ type: 'allied', by: 0, with: 2, accepted: false }, 'third từ chối liên minh với bạn. 5 lượt nữa mới hỏi lại được.'],
  [{ type: 'vassalRefused', lord: 0, by: 2 }, 'third từ chối làm chư hầu của bạn. 5 lượt nữa mới hỏi lại được.'],
  [{ type: 'ceasefireOffered', by: 0, to: 1, refused: true, terms: null }, 'enemy từ chối hòa trắng với bạn.'],
  [{ type: 'ceasefireOffered', by: 0, to: 1, refused: true, terms: { take: [1], give: [], money: 0 } }, 'enemy từ chối hòa đàm phán với bạn.'],
  [{ type: 'annexRefused', by: 0, of: 2 }, 'third từ chối để bạn nhập đất.'],
  [{ type: 'renewed', by: 0, with: 2, kind: 'truce', accepted: false }, 'third từ chối gia hạn hòa bình với bạn.'],
  [{ type: 'allied', by: 0, with: 2, accepted: true }, null],
  [{ type: 'renewed', by: 0, with: 2, kind: 'truce', accepted: true }, null],
  [{ type: 'sworn', lord: 0, vassal: 2, isForced: false, left: [] }, null],
  [{ type: 'allied', by: 1, with: 2, accepted: false }, null],
  // It was the player who said no.
  [{ type: 'allied', by: 2, with: 0, accepted: false }, null],
  [{ type: 'ceasefireOffered', by: 1, to: 0, refused: true, terms: null }, null],
  [{ type: 'vassalRefused', lord: 1, by: 2 }, null],
  [{ type: 'annexRefused', by: 1, of: 2 }, null],
  [{ type: 'riot', province: 0 }, null],
])('a refusal is told to whoever has asked: %j', (event, expected) => {
  expect(refusalOf(board().game, event)).toBe(expected);
});

describe('news of a side of several countries', () => {
  const [ME, FOE, PAL] = [0, 1, 2];
  const game = (wars: string[], helpers: string[]) => {
    const { w, s } = testGame({ links: 'a-b b-c', factions: { me: 'a', foe: 'b', pal: 'c' }, alliances: ['me-pal'], wars, helpers });
    return new Game(w, s, async (state) => ({ state, events: [] }));
  };
  const council = (more: object = {}): TurnEvent => ({ type: 'council', by: ME, on: FOE, for: [ME], against: [PAL], passed: false, ...more });

  test('a vote that failed is told at once, and so is being left alone', () => {
    const mine = game(['me-foe'], ['me-foe:pal']);
    expect(refusalOf(mine, council())).toBe('Phe bạn không thuận hòa với foe: pal chống. 3 lượt nữa mới biểu quyết lại được.');
    expect(refusalOf(mine, council({ passed: true, against: [] }))).toBeNull();
    const helping = game(['pal-foe'], ['pal-foe:me']);
    expect(refusalOf(helping, council({ by: PAL, for: [PAL], against: [ME] }))).toBe('Phe pal không thuận hòa với foe: Bạn chống. 3 lượt nữa mới biểu quyết lại được.');
    expect(refusalOf(helping, { type: 'splitOff', faction: ME, from: PAL, on: FOE })).toBe('Bạn không chịu hòa cùng pal, đánh tiếp foe một mình.');
    expect(refusalOf(helping, council({ by: FOE, on: PAL, for: [FOE], against: [3] }))).toBeNull();
  });

  test('whoever helps hears that the enemy will have no peace', () => {
    const refused: TurnEvent = { type: 'ceasefireOffered', by: PAL, to: FOE, refused: true, terms: null };
    const helping = game(['pal-foe'], ['pal-foe:me']);
    expect([eventWords(helping, refused), refusalOf(helping, refused)]).toEqual(Array(2).fill('foe từ chối hòa trắng với pal.'));
    const aside = game(['pal-foe'], []);
    expect([eventWords(aside, refused), refusalOf(aside, refused)]).toEqual([null, null]);
  });

  test('what helpers got is told with the peace, money only to those who took part', () => {
    const mine = game([], []);
    const aside = game([], []);
    const white = (sides: [number, number]): TurnEvent => ({ type: 'ceasefire', sides, payer: FOE, money: 1200, shares: [{ faction: PAL, money: 480 }], resting: [PAL] });
    expect(eventWords(mine, white([ME, FOE]))).toBe('Bạn và foe đã ký hòa trắng, foe trả 1.200 tiền, trong đó pal nhận 480.');
    expect(eventWords(aside, { ...white([PAL, FOE]), shares: [{ faction: ME, money: 480 }], resting: [ME] } as TurnEvent)).toBe('pal và foe đã ký hòa trắng, foe trả 1.200 tiền, trong đó bạn nhận 480.');
    expect(eventWords(aside, { ...white([PAL, FOE]), shares: undefined, resting: [3] } as TurnEvent)).toBe('pal và foe đã ký hòa trắng.');
    expect(eventWords(mine, { type: 'settled', by: ME, with: FOE, take: [1], give: [], money: 600, helped: [{ faction: PAL, money: 300 }], resting: [PAL] })).toBe('Bạn và foe đã ký hòa: bạn nhận B và 600 tiền; pal nhận 300 tiền.');
    expect(eventWords(mine, { type: 'settled', by: ME, with: FOE, take: [1, 2], give: [], money: 600, lands: [{ faction: PAL, provinces: [2] }], resting: [PAL] })).toBe('Bạn và foe đã ký hòa: bạn nhận B và 600 tiền; pal nhận C.');
    expect(eventWords(mine, { type: 'leftWar', faction: PAL, by: ME, on: FOE })).toBe('pal đã hòa với foe nên thôi giúp bạn.');
    expect(eventWords(mine, { type: 'leftWar', faction: PAL, by: 3, on: FOE })).toBeNull();
    expect(eventWords(mine, { type: 'peace', winner: ME, loser: FOE, provinces: [1], men: 0, money: 0, shares: [{ faction: PAL, provinces: [2], money: 300 }], resting: [PAL] })).toBe('Bạn thắng foe và ký hòa bình, nhận B; pal nhận C và 300 tiền.');
  });
});

test('sooner or later than history', () => {
  expect([versusWords(-1, 'won'), versusWords(0, 'won'), versusWords(4, 'won')]).toEqual(['Sớm hơn chính sử 1 năm', 'Cùng năm với chính sử', 'Chậm hơn chính sử 4 năm']);
  expect([versusWords(-1, 'lost'), versusWords(3, 'lost')]).toEqual(Array(2).fill('Đất nước thống nhất mà không có bạn'));
});
