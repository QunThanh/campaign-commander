import { describe, expect, test } from 'vitest';
import { Game } from '../../src/core/game.ts';
import type { Parley, TurnEvent } from '../../src/core/state.ts';
import { gatherStops, stopActs } from '../../src/ui/stops.ts';
import { stopActWords, stopWords } from '../../src/ui/words.ts';
import { testGame } from '../helpers/world.ts';

/** 0 me, 1 foe, 2 third; provinces home 0, field 1, edge 2, near 3, far 4, isle 5. */
const board = () => {
  const made = testGame({
    links: 'home-field field-edge edge-near near-far far-isle', factions: { me: 'home field edge', foe: 'near far', third: 'isle' }, wars: ['me-foe'],
    people: { home: 9000, field: 8000, edge: 8000 }, buildings: { edge: ['wall'] }, money: { me: 5000 },
  });
  const game = new Game(made.w, made.s, async (state) => ({ state, events: [] }));
  /** Everything the pop-ups say, with a line for every action. */
  const told = (events: TurnEvent[], all: TurnEvent[] = events) => gatherStops(game.state, events, all).map((stop) => {
    const { title, text, figures } = stopWords(game, stop);
    const acts = stopActs(made.w, game.state, stop).map((act) => { const { name, note } = stopActWords(game, stop, act); return note ? `${name}: ${note}` : name; });
    return { title, text, figures: figures.map(({ name, value, isBad }) => `${name}: ${value}${isBad ? ' !' : ''}`), acts };
  });
  return { ...made, game, told };
};
const fight = (province: number, more: Partial<Extract<TurnEvent, { type: 'assault' }>> = {}): TurnEvent =>
  ({ type: 'assault', province, attacker: 1, defender: 0, factions: [0, 1], won: false, attackersLost: 1250, defendersLost: 640, wall: 45, joint: 0, landed: false, ...more });
const occupied = (province: number): TurnEvent => ({ type: 'occupied', province, by: 1, from: 0 });

test('an offer of peace', () => {
  const { s, told } = board();
  s.turn = 13;
  s.peaceOffers = [{ from: 1, terms: null }];
  s.occupier[3] = 1;
  s.occupier[1] = s.occupier[2] = 2;
  expect(told([])).toEqual([{
    title: 'foe xin hòa trắng', text: 'Đồng ý thì chiến tranh kết thúc, hai bên trả lại đất đã chiếm của nhau. Họ trả 1.500 tiền.',
    figures: ['Bạn đang chiếm của họ: 1 tỉnh', 'Họ đang chiếm của bạn: 2 tỉnh !', 'Đã đánh nhau: 12 lượt'],
    acts: ['Đồng ý hòa trắng: Lấy lại 2 tỉnh, trả 1 tỉnh, họ trả 1.500 tiền', 'Vẫn đánh: Từ chối, chiến tranh tiếp tục'],
  }]);
  s.occupier[3] = 0;
  expect(told([])[0]?.acts[0]).toBe('Đồng ý hòa trắng: Lấy lại 2 tỉnh, bạn trả 1.500 tiền');
  s.occupier.fill(0);
  expect(told([])[0]?.text).toContain('Không ai trả tiền.');
  expect(told([])[0]).toMatchObject({ figures: ['Bạn đang chiếm của họ: 0 tỉnh', 'Họ đang chiếm của bạn: 0 tỉnh', 'Đã đánh nhau: 12 lượt'], acts: ['Đồng ý hòa trắng: Chiến tranh kết thúc', 'Vẫn đánh: Từ chối, chiến tranh tiếp tục'] });
});

test('an offer of peace with terms, and why it cannot be accepted any more', () => {
  const { s, told } = board();
  s.occupier[1] = s.occupier[2] = 2;
  s.occupier[3] = 1;
  s.peaceOffers = [{ from: 1, terms: { take: [2], give: [3], money: 600 } }];
  const offer = 'Họ muốn: EDGE và 600 tiền. Bạn được: NEAR. Đất chiếm còn lại thì trả nhau. Hòa bình 10 lượt.';
  expect(told([])[0]).toMatchObject({ title: 'foe muốn đàm phán hòa', text: offer, acts: ['Đồng ý: Mất 1 tỉnh, được 1 tỉnh, lấy lại 1 tỉnh, bạn trả 600 tiền', 'Vẫn đánh: Từ chối, chiến tranh tiếp tục'] });
  s.factions[0]!.money = 100;
  expect(told([])[0]).toMatchObject({ text: `${offer} Chưa đồng ý được: Bên trả không có đủ tiền.`, acts: ['Vẫn đánh: Từ chối, chiến tranh tiếp tục'] });
  s.peaceOffers = [{ from: 1, terms: { take: [], give: [], money: -600 } }];
  expect(told([])[0]).toMatchObject({ text: 'Họ muốn: không gì cả. Bạn được: 600 tiền. Đất chiếm còn lại thì trả nhau. Hòa bình 10 lượt.' });
});

test('peace with terms', () => {
  const { s, told } = board();
  s.wars = [];
  expect(told([{ type: 'settled', by: 1, with: 0, take: [2], give: [3], money: 600 }])[0]).toMatchObject({ title: 'foe ký hòa với bạn', text: 'Chiến tranh kết thúc. Bạn nhận NEAR. foe nhận EDGE và 600 tiền. Đất chiếm còn lại đã trả nhau.' });
  expect(told([{ type: 'settled', by: 0, with: 1, take: [], give: [], money: 600 }])[0]).toMatchObject({ text: 'Chiến tranh kết thúc. Bạn nhận 600 tiền. Đất chiếm còn lại đã trả nhau.' });
  expect(told([{ type: 'ceasefire', sides: [0, 1], payer: 0, money: 900 }])[0]).toMatchObject({ text: 'Chiến tranh kết thúc. Hai bên đã trả lại đất chiếm của nhau. Bạn đã trả 900 tiền.' });
});

test('an alliance or a peace in its last turn', () => {
  const { s, w, told } = board();
  s.wars = [];
  s.turn = 39;
  s.alliances = [{ sides: [0, 2], until: 40, since: 5 }];
  s.opinions = { '0-2': 70 };
  Object.assign(s.factions[0]!, { tickets: 2 });
  const chance = Math.round(w.rules.relations.allianceChance(w, s, 0, 2).chance * 100);
  const text = 'Hết hạn thì hai bên không còn đi qua đất nhau và không còn đánh cùng nhau. Gia hạn được thì thêm 35 lượt.';
  expect(told([])).toEqual([{
    title: 'Liên minh với third hết hạn sau lượt này', text, figures: ['Thân thiện: 70', 'Phiếu ngoại giao: 2'], acts: [`Tái liên minh: 1 phiếu · nhận lời ${chance}%`, 'Xem nước này'],
  }]);
  s.factions[0]!.tickets = 0;
  expect(told([])[0]).toMatchObject({ text: `${text} Chưa gia hạn được: Hết phiếu ngoại giao.`, figures: ['Thân thiện: 70', 'Phiếu ngoại giao: 0 !'], acts: ['Xem nước này'] });
  s.renewals = [{ by: 2, kind: 'alliance' }];
  expect(told([])[0]).toMatchObject({ text: `Họ muốn gia hạn. ${text}`, acts: ['Tái liên minh: Họ muốn gia hạn, không tốn phiếu', 'Xem nước này'] });
  // They have asked, so a little less friendliness since then changes nothing.
  s.opinions = { '0-2': 59 };
  expect(told([])[0]).toMatchObject({ text: `Họ muốn gia hạn. ${text}`, acts: ['Tái liên minh: Họ muốn gia hạn, không tốn phiếu', 'Xem nước này'] });
  s.renewals = [];
  expect(told([])[0]).toMatchObject({ text: `${text} Chưa gia hạn được: Hai bên chưa đủ thân thiện.`, acts: ['Xem nước này'] });
  Object.assign(s, { alliances: [], renewals: [], truces: [{ sides: [0, 1], until: 40 }] });
  s.factions[0]!.tickets = 1;
  expect(told([])).toEqual([{
    title: 'Hòa bình với foe hết hạn sau lượt này', text: 'Hết hạn thì hai bên lại tuyên chiến với nhau được. Gia hạn được thì thêm 10 lượt.', figures: ['Thân thiện: 10', 'Phiếu ngoại giao: 1'],
    acts: ['Gia hạn hòa bình: 1 phiếu · nhận lời 55%', 'Xem nước này'],
  }]);
});

test('a declaration of war, and an enemy through the war of somebody else', () => {
  const { corps, told } = board();
  corps('me', 'edge', 4200);
  corps('me', 'edge', 2000);
  corps('me', 'home', 900);
  expect(told([{ type: 'warDeclared', by: 1, on: 0, just: false }])).toEqual([{
    title: 'foe tuyên chiến với bạn', text: 'Họ không có lý do chính đáng. Hai nước giáp nhau ở 1 tỉnh của bạn.',
    figures: ['Quân của bạn gần đó: 6.200', 'Tỉnh giáp họ: EDGE'], acts: ['Tới biên giới: Đưa bản đồ tới EDGE', 'Phòng thủ biên giới: 2 quân đoàn ở đó'],
  }]);
  expect(told([{ type: 'becameEnemy', faction: 2, ours: 0, theirs: 1 }])).toEqual([{
    title: 'third thành kẻ thù của bạn', text: 'Vì chiến tranh giữa bạn và foe. Hai nước không giáp nhau.', figures: [], acts: ['Xem nước này'],
  }]);
  expect(told([{ type: 'warDeclared', by: 1, on: 0, just: true }])[0]?.text).toMatch(/^Họ có lý do chính đáng\. /);
});

test('land that was held', () => {
  const { s, told } = board();
  s.wall[2] = 45;
  expect(told([fight(2)])).toEqual([{
    title: 'Bạn giữ được EDGE', text: 'foe đánh EDGE nhưng chưa hạ được.', figures: ['Họ mất: 1.250 quân', 'Bạn mất: 640 quân !', 'Tường còn: 45/100'], acts: ['Tới EDGE', 'Sửa tường: 250 tiền mỗi lượt'],
  }]);
  expect(told([fight(2), fight(1, { wall: 0 })])[0]).toMatchObject({ title: 'Bạn giữ được 2 tỉnh', text: 'foe đánh EDGE và FIELD nhưng chưa hạ được.', figures: ['Họ mất: 2.500 quân', 'Bạn mất: 1.280 quân !'] });
});

test('land that was lost', () => {
  const { s, corps, told, w } = board();
  corps('me', 'field', 3000, { number: 3 });
  s.occupier[2] = 2;
  const chance = Math.round(w.rules.peace.ceasefireChance(w, s, 0, 1) * 100);
  expect(told([fight(2, { won: true, defendersLost: 1900 }), occupied(2)])).toEqual([{
    title: 'foe chiếm EDGE', text: 'Tỉnh đang bị tạm chiếm: bạn không thu thuế và không tuyển quân ở đó được. Lấy lại, hoặc hòa trắng thì họ phải trả.',
    figures: ['Bạn mất: 1.900 quân !', 'Quân của bạn gần nhất: Quân đoàn 3, 3.000'], acts: ['Đánh lấy lại: Quân đoàn 3 tiến công EDGE', `Xin hòa trắng: Khả năng họ nhận: ${chance}%, bạn trả 900 tiền`],
  }]);
  s.occupier[1] = s.occupier[0] = 2;
  expect(told([occupied(2), occupied(1), occupied(0)])[0]).toMatchObject({
    title: 'foe chiếm 3 tỉnh của bạn', text: 'EDGE, FIELD và HOME đang bị tạm chiếm: bạn không thu thuế và không tuyển quân ở đó được. Lấy lại, hoặc hòa trắng thì họ phải trả.',
  });
  // What was only occupied by the player goes back to its owner for good.
  expect(told([fight(3, { won: true })])[0]).toMatchObject({ title: 'foe chiếm NEAR', text: 'Bạn không còn giữ NEAR.' });
});

test('corps that are gone, and corps that gave up their orders', () => {
  const { s, corps, told } = board();
  const one = corps('me', 'field', 3400, { number: 1 });
  const gone: TurnEvent = { type: 'destroyed', corps: 77, faction: 0, province: 2 };
  expect(told([gone])).toEqual([{
    title: 'Một quân đoàn đã tan rã ở EDGE', text: 'Quân đoàn không còn đủ lính nên tan rã.', figures: ['Quân đoàn còn lại: 1/4', 'Tổng quân: 3.400', 'Tuyển được nhiều nhất: HOME, 4.500'],
    acts: ['Tuyển quân ở HOME', 'Xem quân của bạn'],
  }]);
  const clash: TurnEvent = { type: 'clash', province: 2, winner: 1, loser: 0, factions: [0, 1], winnerLost: 1, loserLost: 1 };
  const back: TurnEvent = { type: 'orderCancelled', corps: one.id, faction: 0, province: 3 };
  const [first, second] = told([gone, back], [clash, gone, back]);
  expect(first?.text).toBe('foe đánh bại quân đoàn ở EDGE. Số lính còn lại quá ít, hoặc không còn đường rút.');
  expect(second).toEqual({ title: 'Quân đoàn 1 phải quay về', text: 'Quân đoàn 1 thua foe nên bỏ lệnh ở NEAR.', figures: ['Còn lại: 3.400 quân', 'Đang ở: FIELD'], acts: ['Ra lệnh khác: Chọn quân đoàn 1'] });
  expect(told([back])[0]).toMatchObject({ title: 'Quân đoàn 1 phải bỏ lệnh', text: 'Không còn làm được lệnh ở NEAR.' });
  const two = corps('me', 'home', 1000, { number: 2 });
  expect(told([back, { ...back, corps: two.id, province: 4 }])[0]).toMatchObject({
    title: '2 quân đoàn phải bỏ lệnh', text: 'Quân đoàn 1 không còn làm được lệnh ở NEAR. Quân đoàn 2 không còn làm được lệnh ở FAR.', figures: ['Quân đoàn 1: 3.400, FIELD', 'Quân đoàn 2: 1.000, HOME'],
  });
  expect(s.corps).toHaveLength(2);
  expect(told([gone, { ...gone, province: 1 }])[0]).toMatchObject({ title: '2 quân đoàn đã tan rã', text: 'Các quân đoàn ở EDGE và FIELD không còn đủ lính nên tan rã.' });
});

test('peace, as an equal and as the loser', () => {
  const { s, told } = board();
  s.wars = [];
  s.truces = [{ sides: [0, 1], until: s.turn + 35 }];
  expect(told([{ type: 'ceasefire', sides: [0, 1], payer: null, money: 0 }])).toEqual([{
    title: 'foe nhận hòa trắng', text: 'Chiến tranh kết thúc. Hai bên đã trả lại đất chiếm của nhau.', figures: ['Thân thiện: 10', 'Hòa ước giữ: 35 lượt'], acts: ['Cải thiện quan hệ: Với foe', 'Xem nước này'],
  }]);
  const peace: TurnEvent = { type: 'peace', winner: 1, loser: 0, provinces: [2], men: 0, money: 600 };
  expect(told([peace])).toEqual([{
    title: 'Bạn thua và phải ký hòa ước', text: 'foe nhận EDGE và 600 tiền.', figures: ['Đất còn lại: 3 tỉnh', 'Tiền còn: 5.000', 'Hòa ước giữ: 35 lượt'], acts: ['Xem quốc gia', 'Tuyển quân ở HOME'],
  }]);
  expect(told([{ ...peace, provinces: [], money: 0 }])[0]?.text).toBe('foe không đòi gì.');
});

test('friends who go their own way', () => {
  const { s, told } = board();
  s.opinions['0-2'] = -12;
  const figures = ['Thân thiện: −12 !', 'Đồng minh còn lại: 0'];
  const acts = ['Cải thiện quan hệ: Với third', 'Xem nước này'];
  const text = 'Hai bên không còn đi qua đất nhau và không còn đánh cùng nhau.';
  expect(told([{ type: 'allianceEnded', sides: [0, 2], by: 2 }])).toEqual([{ title: 'third hủy liên minh với bạn', text, figures, acts }]);
  expect(told([{ type: 'annexStopped', by: 0, of: 2, why: 'money' }])).toEqual([{
    title: 'Dừng nhập đất của third', text: 'Việc nhập đất của third dừng vì không đủ tiền. Tiền đã trả mất.', figures: ['Thân thiện: −12 !', 'Kho: 5.000'], acts,
  }]);
});

test('vassals who want to leave, and who left', () => {
  const { s, told, w } = board();
  s.factions[2]!.lord = 0;
  s.opinions['0-2'] = -8;
  const tribute = -(w.rules.economy.incomes(w, s)[2]?.tribute ?? 0);
  expect(tribute).toBeGreaterThan(0);
  expect(told([{ type: 'vassalRestless', lord: 0, vassal: 2, why: 'cold', left: 5, isWarning: true }])).toEqual([{
    title: 'third muốn bỏ bạn', text: 'Họ bất mãn vì thân thiện dưới 0. Cứ như vậy thì 5 lượt nữa họ bỏ đi.', figures: ['Thân thiện: −8 !', `Cống mỗi lượt: ${tribute} tiền`, 'Còn: 5 lượt !'],
    acts: ['Cải thiện quan hệ: Thân thiện +2 mỗi lượt', 'Xem nước này'],
  }]);
  expect(told([{ type: 'vassalRestless', lord: 0, vassal: 2, why: 'strong', left: 3, isWarning: true }])[0]?.text).toBe('Họ đã mạnh hơn bạn. Cứ như vậy thì 3 lượt nữa họ bỏ đi.');
  s.factions[2]!.lord = null;
  expect(told([{ type: 'vassalLeft', lord: 0, vassal: 2, why: 'cold' }])).toEqual([{
    title: 'third không còn là chư hầu của bạn', text: 'third bỏ bạn vì bất mãn.', figures: ['Thân thiện: −8 !'], acts: ['Cải thiện quan hệ: Với third', 'Xem nước này'],
  }]);
});

test('people who are about to rise, who rise, and who leave', () => {
  const { s, told } = board();
  [s.stability[1], s.stability[2]] = [58, 54];
  const acts = ['Giảm thuế xuống Thấp: Ổn định +2 mỗi lượt', 'Tới EDGE'];
  const [riot] = told([{ type: 'unrest', provinces: [1, 2], to: 'riot' }]);
  expect(riot).toMatchObject({
    title: '2 tỉnh sắp bạo loạn', text: 'FIELD và EDGE sẽ bạo loạn trong 5 lượt tới. Tỉnh bạo loạn ngừng nộp thuế và ngừng tuyển quân.', figures: ['EDGE: Ổn định 54% !', 'FIELD: Ổn định 58% !', 'Thuế: Vừa'],
  });
  expect(riot?.acts[1]).toBe(acts[1]);
  expect(riot?.acts[0]).toMatch(/^Giảm thuế xuống Thấp: Ổn định \+\d+ mỗi lượt$/);
  expect(told([{ type: 'unrest', provinces: [1], to: 'secession' }])[0]).toMatchObject({ title: 'FIELD sắp ly khai', text: 'FIELD sẽ tách khỏi bạn trong 5 lượt tới, nếu dân ở đó vẫn bất mãn.', figures: ['FIELD: Ổn định 58% !', 'Thuế: Vừa'] });
  // The worst comes first.
  expect(told([{ type: 'unrest', provinces: [2], to: 'riot' }, { type: 'riot', province: 1 }])[0]).toMatchObject({
    title: 'Bạo loạn ở FIELD', text: 'EDGE sẽ bạo loạn trong 5 lượt tới. Tỉnh bạo loạn ngừng nộp thuế và ngừng tuyển quân.',
  });
  expect(told([{ type: 'riot', province: 1 }, { type: 'riot', province: 2 }])[0]).toMatchObject({ title: 'Bạo loạn ở 2 tỉnh', text: 'FIELD và EDGE ngừng nộp thuế và ngừng tuyển quân, tới khi dân yên trở lại.' });
  s.owner[2] = 3;
  expect(told([{ type: 'seceded', province: 2, faction: 2, from: [0], provinces: [2] }])).toEqual([{
    title: 'EDGE tách khỏi bạn', text: 'Dân ở đó lập nước riêng: third. Đây là một nước mới, muốn lấy lại thì phải đánh hoặc thu phục.', figures: ['Bạn mất: 1 tỉnh !', 'Đất còn lại: 2 tỉnh'], acts: ['Tới EDGE', 'Xem nước này'],
  }]);
  // How many of them were the player's is not known when they left several lords.
  expect(told([{ type: 'seceded', province: 2, faction: 2, from: [0, 1], provinces: [2, 3] }])[0]).toMatchObject({ title: 'EDGE và 1 tỉnh khác tách khỏi bạn và foe', figures: ['Đất còn lại: 2 tỉnh'] });
});

test('a treasury below nothing, and what comes of it', () => {
  const { s, corps, told } = board();
  corps('me', 'home', 20_000);
  s.factions[0]!.money = -450;
  const acts = ['Chỉnh thuế', 'Xem quân của bạn: Để giải tán bớt'];
  const figures = [expect.stringMatching(/^Thu mỗi lượt: [\d.]+ tiền$/), 'Lương mỗi lượt: 700 tiền !', 'Kho: −450 !'];
  expect(told([{ type: 'indebted', faction: 0, turns: 1, limit: 5 }])).toEqual([{
    title: 'Kho đang âm', text: 'Kho không đủ trả lương nên nước bạn mắc nợ. Đang nợ thì không xây, không tuyển quân được. Âm 5 lượt liền thì phá sản: quân đào ngũ, các tỉnh mất ổn định.', figures, acts,
  }]);
  const text = 'Kho đã âm quá 5 lượt. Tới khi kho hết âm, mỗi lượt 10% quân bỏ đi hẳn, và lượt nào nợ nhiều thêm thì các tỉnh mất 15 ổn định.';
  expect(told([{ type: 'bankrupt', faction: 0 }, { type: 'deserted', faction: 0, men: 1000 }])).toEqual([{ title: 'Phá sản: 1.000 quân bỏ đi', text, figures, acts }]);
  expect(told([{ type: 'bankrupt', faction: 0 }])).toEqual([{ title: 'Nước bạn đã phá sản', text, figures, acts }]);
});

test('nothing about the men, money, people and works of other countries gets into the words', () => {
  const { s, corps, told } = board();
  const mine = corps('me', 'field', 3000);
  corps('foe', 'near', 2000);
  s.peaceOffers = [{ from: 1, terms: null }];
  s.occupier[2] = 2;
  const texts = () => {
    const events: TurnEvent[] = [
      fight(1), occupied(2), { type: 'warDeclared', by: 1, on: 0, just: false }, { type: 'destroyed', corps: 99, faction: 0, province: 1 }, { type: 'orderCancelled', corps: mine.id, faction: 0, province: 3 }, { type: 'ceasefire', sides: [0, 1], payer: null, money: 0 },
      { type: 'peace', winner: 1, loser: 0, provinces: [2], men: 0, money: 0 }, { type: 'allianceEnded', sides: [0, 2], by: 2 }, { type: 'annexStopped', by: 0, of: 2, why: 'cold' }, { type: 'unrest', provinces: [1], to: 'riot' },
      { type: 'seceded', province: 1, faction: 2, from: [0], provinces: [1] }, { type: 'vassalLeft', lord: 0, vassal: 2, why: 'strong' }, { type: 'deserted', faction: 0, men: 9 }, { type: 'indebted', faction: 0, turns: 1, limit: 5 },
    ];
    return told(events).map(({ title, text, figures }) => [title, text, ...figures]);
  };
  const before = texts();
  expect(before).toHaveLength(14);
  corps('foe', 'far', 90_000);
  corps('third', 'isle', 90_000);
  for (const [i, country] of s.factions.entries()) if (i > 0) country.money = 7;
  for (const province of [3, 4, 5]) {
    s.stability[province] = 3;
    s.people[province] = 5;
    s.buildings[province] = ['market', 'city'];
    s.works[province] = { building: 'wall', left: 1, turns: 3, paid: 1 };
  }
  expect(texts()).toEqual(before);
});

test('a vote: who has joined, and what can still be done about the others', () => {
  const { s, told } = board();
  s.turn = 9;
  s.ballots = [{ by: 0, of: 2, bought: 0, open: [{ province: 5, percent: 43, price: 1800, wishes: [] }] }];
  expect(told([])).toEqual([{
    title: 'Bầu cử ở third', text: 'ISLE chưa thuận. Trong lượt này bạn có thể thêm tiền hoặc hứa xây công trình cho dân ở đó.',
    figures: ['Thân thiện: 10', 'Kho đang có: 5.000 tiền'], acts: [],
  }]);
  // It was theirs until the vote, and is mine since.
  s.history.first = [1, 1, 1, 2, 3, 3];
  s.owner[4] = 1;
  s.history.changes = [{ turn: 8, province: 4, owner: 1, how: 'joined' }];
  expect(told([])[0]).toMatchObject({ title: 'Bầu cử ở third', text: 'ISLE chưa thuận. Trong lượt này bạn có thể thêm tiền hoặc hứa xây công trình cho dân ở đó.' });
});

test('a vote that every province said yes to', () => {
  const { s, told } = board();
  const voted: TurnEvent = { type: 'voted', by: 0, of: 2, joined: [4, 5], against: [], percents: [55, 71] };
  const all = { title: '2 tỉnh về với bạn', text: 'Dân các tỉnh của third đã bỏ phiếu.', figures: ['Đất còn lại: 3 tỉnh'], acts: ['Xem nước này'] };
  expect(told([voted])).toEqual([all]);
  s.factions[2]!.alive = false;
  expect(told([voted])).toEqual([{ ...all, acts: [] }]);
});

test('a line for every province that has joined, with how many were for it as far as that is known', async () => {
  const { w, s } = board();
  s.turn = 9;
  s.history.first = [1, 1, 1, 3, 3, 3];
  s.owner[3] = s.owner[4] = 1;
  s.ballots = [{ by: 0, of: 2, bought: 0, open: [{ province: 5, percent: 43, price: 1800, wishes: [] }] }];
  const votesAfter = async (events: TurnEvent[]) => {
    const game = new Game(w, s, async (state) => ({ state, events }));
    if (events.length > 0) await game.endTurn();
    return gatherStops(game.state, events.filter((event) => event.type === 'voted' && event.by === 0 && event.against.length === 0), events).map((stop) => stopWords(game, stop).votes);
  };
  expect(await votesAfter([])).toEqual([undefined]);
  s.history.changes = [3, 4].map((province) => ({ turn: 8, province, owner: 1, how: 'joined' as const }));
  // NEAR has been won over since, and somebody else's vote says nothing about FAR.
  expect(await votesAfter([{ type: 'voted', by: 1, of: 2, joined: [3], against: [], percents: [99] }, { type: 'voted', by: 0, of: 2, joined: [4], against: [3, 5], percents: [55] }]))
    .toEqual([[{ name: 'NEAR', note: 'đã về' }, { name: 'FAR', note: '55% thuận' }]]);
  // Just loaded: nobody remembers the figures.
  expect(await votesAfter([])).toEqual([[{ name: 'NEAR', note: 'đã về' }, { name: 'FAR', note: 'đã về' }]]);
  s.ballots = [];
  expect(await votesAfter([{ type: 'voted', by: 0, of: 2, joined: [4, 5], against: [], percents: [55, 71] }])).toEqual([[{ name: 'FAR', note: '55% thuận' }, { name: 'ISLE', note: '71% thuận' }]]);
});

test('a promise that runs out, and one that was broken', () => {
  const { s, told } = board();
  s.pledges[1] = { wishes: ['market', 'medic'], left: 3 };
  s.buildings[1] = ['market'];
  expect(told([{ type: 'pledgeDue', province: 1, left: 3 }])).toEqual([{
    title: 'Sắp hết hạn lời hứa với dân FIELD', text: 'Còn phải xây: medic ở FIELD. Quá hạn thì tỉnh bạo loạn và tách ra.',
    figures: ['Còn: 3 lượt !', 'Kho đang có: 5.000 tiền'], acts: ['Tới FIELD'],
  }]);
  expect(told([{ type: 'pledgeBroken', province: 1, by: 0 }])[0]).toMatchObject({ title: 'Thất hứa với dân FIELD', text: 'Quá hạn mà chưa xây đủ những gì đã hứa, nên dân ở đó nổi loạn.' });
});

test('a new ally: what it brings and for how long', () => {
  const { s, told } = board();
  s.turn = 9;
  s.opinions = { '0-2': 64 };
  s.alliances = [{ sides: [0, 2], since: 9, until: 44 }, { sides: [0, 1], since: 1, until: 36 }];
  expect(told([{ type: 'allied', by: 0, with: 2, accepted: true }])).toEqual([{
    title: 'third nhận lời liên minh', text: 'Quân hai bên đi qua đất của nhau được, và không đánh nhau trong thời gian liên minh.',
    figures: ['Liên minh giữ: 35 lượt', 'Thân thiện: 64', 'Đồng minh của bạn: 2 nước'], acts: ['Xem nước này'],
  }]);
});

test('a new vassal: what it pays, and when its land can be asked for', () => {
  const { w, s, told } = board();
  s.turn = 9;
  s.opinions = { '0-2': 72 };
  Object.assign(s.factions[2]!, { lord: 0, sworn: 9 });
  const tribute = -w.rules.economy.incomes(w, s)[2]!.tribute;
  expect(tribute).toBeGreaterThan(0);
  const sworn = (isForced: boolean): TurnEvent => ({ type: 'sworn', lord: 0, vassal: 2, isForced, left: [] });
  const all = {
    title: 'third nhận làm chư hầu', text: 'Họ cống tiền mỗi lượt. Chư hầu chưa tính là đã thắng, phải nhập đất xong mới tính.',
    figures: [`Cống mỗi lượt: ${Math.round(tribute).toLocaleString('vi-VN')} tiền`, 'Thân thiện: 72', 'Hỏi nhập đất được: sau 5 lượt'], acts: ['Xem nước này'],
  };
  expect(told([sworn(false)])).toEqual([all]);
  expect(told([sworn(true)])).toEqual([{ ...all, title: 'third phải làm chư hầu của bạn' }]);
  s.turn = 14;
  expect(told([sworn(false)])[0]!.figures.at(-1)).toBe('Hỏi nhập đất được: ngay');
});

describe('calls to a war', () => {
  const allies = () => {
    const made = testGame({ links: 'home-near near-far far-isle isle-cove', factions: { me: 'home', foe: 'near', pal: 'far isle', third: 'cove' }, wars: ['pal-foe'], alliances: ['me-pal', 'me-third'] });
    const game = new Game(made.w, made.s, async (state) => ({ state, events: [] }));
    const wordsOf = (events: TurnEvent[]) => gatherStops(game.state, events).map((stop) => ({ ...stopWords(game, stop), acts: stopActs(made.w, game.state, stop).map((act) => stopActWords(game, stop, act)) }));
    return { ...made, game, wordsOf };
  };

  test('an ally calls the player, who learns what no costs', () => {
    const { w, s, wordsOf } = allies();
    w.bundle.balance.calls.refused = -12;
    s.calls = [{ from: 2, on: 1 }];
    s.opinions = { '0-1': -20, '0-2': 64 };
    expect(wordsOf([])).toEqual([{
      title: 'pal gọi bạn cùng đánh foe', text: 'pal đang đánh foe. Tham chiến thì foe và mọi nước cùng phe họ thành kẻ thù của bạn, và bạn có phần khi chia đất. Hết lượt mà chưa trả lời là từ chối.',
      figures: [{ name: 'Thân thiện với pal', value: '64', isBad: false }, { name: 'Thân thiện với foe', value: '−20', isBad: true }],
      acts: [{ name: 'Tham chiến', note: 'Đánh foe cùng pal' }, { name: 'Từ chối', note: '−12 thân thiện với pal' }],
    }]);
    s.wars[0]!.sides = [1, 2];
    expect(wordsOf([])[0]?.text).toMatch(/^foe đánh pal\. /);
  });

  test('a purchase that the war would end is told before', () => {
    const { s, wordsOf } = allies();
    s.calls = [{ from: 2, on: 1 }];
    s.annexations = [{ by: 0, of: 1, left: 3, perTurn: 20, prices: { 1: 100 } }];
    expect(wordsOf([])[0]?.text).toContain('Việc nhập đất của foe sẽ dừng, tiền đã trả mất.');
  });

  test('who has come and who has not', () => {
    const { w, wordsOf } = allies();
    Object.assign(w.bundle.balance.calls, { refused: -15, retry: 5 });
    const yes: TurnEvent = { type: 'joinedWar', faction: 2, by: 0, on: 1 };
    const no: TurnEvent = { type: 'callRefused', faction: 3, by: 0, on: 1 };
    expect(wordsOf([yes, no])).toMatchObject([{ title: '1 trong 2 đồng minh tham chiến', text: 'Cùng bạn đánh foe: pal. Từ chối: third, giảm 15 thân thiện, 5 lượt nữa mới gọi lại được.' }]);
    expect(wordsOf([yes])).toMatchObject([{ title: 'pal tham chiến cùng bạn', text: 'Cùng bạn đánh foe: pal.' }]);
    expect(wordsOf([no])).toMatchObject([{ title: 'third từ chối tham chiến', text: 'Từ chối: third, giảm 15 thân thiện, 5 lượt nữa mới gọi lại được.' }]);
  });
});

describe('peace for a side of several countries', () => {
  const [ME, FOE, PAL] = [0, 1, 2];
  const helping = (kind: Parley['kind'], more: Partial<Parley> = {}) => {
    const made = testGame({ links: 'home-near near-far far-isle', factions: { me: 'home', foe: 'near far', pal: 'isle' }, alliances: ['me-pal'], wars: ['pal-foe'], helpers: ['pal-foe:me'], money: { foe: 5000 } });
    const { rules } = made.w;
    made.w.rules = { ...rules, peace: { ...rules.peace, score: () => ({ progress: 1, points: 9.5 }) } };
    made.s.turn = 13;
    made.s.occupier[1] = ME + 1;
    made.s.parleys = [{ by: PAL, on: FOE, kind, terms: null, demand: null, isAnswer: false, ...more }];
    const game = new Game(made.w, made.s, async (state) => ({ state, events: [] }));
    const wordsOf = (events: TurnEvent[] = []) => gatherStops(game.state, events).map((stop) => ({ ...stopWords(game, stop), acts: stopActs(made.w, game.state, stop).map((act) => stopActWords(game, stop, act)) }))[0]!;
    return { ...made, game, wordsOf };
  };

  test('a white one: what the player gets, and what a no means', () => {
    const { s, wordsOf } = helping('white');
    const [first] = [wordsOf()];
    expect(first.title).toBe('pal muốn kết thúc chiến tranh với foe');
    expect(first.text).toMatch(/^Hòa trắng: hai bên trả lại đất đã chiếm của nhau\. Bạn nhận [\d.]+ tiền\. Chống 2 lần liền thì bạn tách ra đánh tiếp một mình\. Hết lượt mà chưa trả lời là đồng ý\.$/);
    expect(first.figures).toEqual([{ name: 'Điểm của riêng bạn', value: '9,5' }, { name: 'Đã đánh nhau', value: '12 lượt' }]);
    expect(first.acts.map(({ name }) => name)).toEqual(['Đồng ý', 'Đánh tiếp']);
    expect(first.acts[1]!.note).toBe('Bỏ phiếu chống, lần 1');
    s.wars[0]!.helpers[0][0]!.against = 1;
    const second = wordsOf();
    expect(second.text).toContain('Bạn đã chống 1 lần. Chống lần nữa mà phe vẫn hòa thì bạn phải đánh tiếp một mình.');
    expect(second.acts[1]!.note).toBe('Chống lần 2: phe hòa thì bạn đánh một mình');
  });

  test('one with terms, by the ally or by the enemy', () => {
    const terms = { take: [1], give: [], money: 600, helped: [{ faction: ME, money: 300 }] };
    const mine = helping('terms', { terms }).wordsOf();
    expect(mine.text).toMatch(/^Phe bạn được: NEAR và 900 tiền\. Phần của bạn: NEAR và 300 tiền\. Đất chiếm còn lại thì trả nhau\. /);
    expect(mine.acts).toMatchObject([{ name: 'Đồng ý', note: 'Bạn nhận NEAR và 300 tiền' }, { name: 'Đánh tiếp' }, { name: 'Chia đất', note: 'Mở bàn hòa' }]);
    const theirs = helping('terms', { terms: { take: [], give: [3], money: -200 }, isAnswer: true });
    theirs.s.occupier[3] = FOE + 1;
    expect(theirs.wordsOf().text).toMatch(/^foe ngỏ lời hòa đàm phán\. Phe bạn mất: ISLE và 200 tiền\. Phần của bạn: không gì cả\. /);
  });

  test('a war that is won: the player chooses first', () => {
    const { wordsOf } = helping('demand', { demand: { provinces: [2], men: 0, money: 0, shares: [{ faction: ME, provinces: [1], money: 0 }] } });
    expect(wordsOf()).toMatchObject({
      title: 'pal muốn kết thúc chiến tranh với foe', text: 'pal đã đủ điểm để ra điều kiện nên không cần biểu quyết. Bạn chọn phần của mình trước, rồi tới các nước kia. Hết lượt mà chưa chia thì game tự chia.',
      acts: [{ name: 'Chia đất', note: 'Mở bàn hòa' }, { name: 'Để game tự chia', note: 'Bạn nhận NEAR' }],
    });
  });

  test('what came of it, for whoever only helped', () => {
    const { s, wordsOf } = helping('white');
    s.parleys = [];
    s.wars = [];
    s.truces = [{ sides: [ME, FOE], until: 48 }];
    s.owner[1] = ME + 1;
    const settled = wordsOf([{ type: 'settled', by: PAL, with: FOE, take: [1, 2], give: [], money: 600, helped: [{ faction: ME, money: 300 }], resting: [ME] }]);
    expect(settled).toMatchObject({ title: 'Pal và foe đã hòa', text: 'Cuộc chiến bạn giúp đã kết thúc. Bạn nhận NEAR và 300 tiền. Đất chiếm còn lại đã trả nhau.' });
    expect(wordsOf([{ type: 'ceasefire', sides: [PAL, FOE], payer: FOE, money: 900, shares: [{ faction: ME, money: 480 }], resting: [ME] }]).text).toBe('Cuộc chiến bạn giúp đã kết thúc. Bạn nhận 480 tiền. Đất chiếm còn lại đã trả nhau.');
    expect(wordsOf([{ type: 'peace', winner: PAL, loser: FOE, provinces: [2], men: 0, money: 0, shares: [{ faction: ME, provinces: [1], money: 0 }], resting: [ME] }]).text).toContain('Bạn nhận NEAR.');
    expect(wordsOf([{ type: 'peace', winner: FOE, loser: PAL, provinces: [3], men: 0, money: 0, resting: [ME] }])).toMatchObject({ title: 'Pal và foe đã hòa', text: 'Cuộc chiến bạn giúp đã kết thúc. Đất chiếm còn lại đã trả nhau.' });
  });
});

describe('peace of the player with helpers on either side', () => {
  const [ME, FOE, PAL, THEIRS] = [0, 1, 2, 3];
  const told = (...events: TurnEvent[]) => {
    const { w, s } = testGame({ links: 'home-near near-far far-isle isle-cove', factions: { me: 'home near', foe: 'cove', pal: 'far', theirs: 'isle' } });
    s.truces = [{ sides: [ME, FOE], until: 36 }];
    const game = new Game(w, s, async (state) => ({ state, events: [] }));
    return stopWords(game, gatherStops(s, events)[0]!);
  };
  const theirs: TurnEvent = { type: 'splitOff', faction: THEIRS, from: FOE, on: ME };

  test('land and money of an ally are not called the player\'s', () => {
    const settled: TurnEvent = { type: 'settled', by: ME, with: FOE, take: [1, 2], give: [], money: 600, helped: [{ faction: PAL, money: 300 }], lands: [{ faction: PAL, provinces: [2] }], resting: [PAL] };
    expect(told(settled).text).toBe('Chiến tranh kết thúc. Bạn nhận NEAR và 600 tiền. Pal nhận FAR và 300 tiền. Đất chiếm còn lại đã trả nhau.');
    const { with: _, ...rest } = settled;
    expect(told({ ...rest, by: FOE, with: ME, take: [], give: [1, 2], money: -600, helped: undefined }).text).toBe('Chiến tranh kết thúc. Bạn nhận NEAR và 600 tiền. Pal nhận FAR. Đất chiếm còn lại đã trả nhau.');
    expect(told({ type: 'ceasefire', sides: [ME, FOE], payer: FOE, money: 1200, shares: [{ faction: PAL, money: 600 }], resting: [PAL] }).text)
      .toBe('Chiến tranh kết thúc. Hai bên đã trả lại đất chiếm của nhau. Họ đã trả 1.200 tiền: bạn nhận 600, pal nhận 600.');
  });

  test('who goes on fighting', () => {
    const truce: TurnEvent = { type: 'ceasefire', sides: [ME, FOE], payer: null, money: 0, resting: [] };
    expect(told(theirs, truce)).toMatchObject({ title: 'foe nhận hòa trắng', text: 'Chiến tranh kết thúc. Hai bên đã trả lại đất chiếm của nhau. Theirs không chịu hòa nên vẫn đánh tiếp với bạn, muốn dừng thì phải hòa riêng.' });
    expect(told({ type: 'splitOff', faction: PAL, from: ME, on: FOE }, truce).text).toContain('Pal không chịu hòa nên đánh tiếp foe một mình, bạn không phải đánh cùng.');
    expect(told(theirs)).toEqual({ title: 'Theirs vẫn đánh tiếp với bạn', text: 'Theirs không chịu hòa nên vẫn đánh tiếp với bạn, muốn dừng thì phải hòa riêng.', figures: [] });
  });

  test('whose help has ended with it', () => {
    expect(told({ type: 'leftWar', faction: ME, by: PAL, on: FOE })).toEqual({ title: 'Bạn thôi giúp pal đánh foe', text: 'Bạn đã hòa với foe nên cũng thôi giúp pal đánh họ, điểm của bạn trong cuộc chiến đó mất.', figures: [] });
    expect(told({ type: 'leftWar', faction: PAL, by: ME, on: FOE })).toEqual({ title: 'Pal thôi giúp bạn đánh foe', text: 'Pal đã hòa với foe nên thôi giúp bạn đánh họ, điểm của nước này trong cuộc chiến mất.', figures: [] });
  });

  test('allies of the enemy that come at once', () => {
    const joined: TurnEvent = { type: 'joinedWar', faction: THEIRS, by: FOE, on: ME };
    expect(told(joined)).toMatchObject({ title: 'Theirs tham chiến cùng foe đánh bạn', text: 'Cùng foe đánh bạn: theirs.' });
    expect(told(joined, { type: 'joinedWar', faction: PAL, by: ME, on: FOE })).toMatchObject({ title: 'pal tham chiến cùng bạn', text: 'Cùng bạn đánh foe: pal. Cùng foe đánh bạn: theirs.' });
  });
});
