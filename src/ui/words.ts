import { annexOffer, hasAgreed, isWaiting, turnsToServe } from '../core/annex.ts';
import { dateOf, DAYS_PER_MONTH, type GameDate } from '../core/calendar.ts';
import { tally } from '../core/chronicle.ts';
import { orderProblem, purchasesEnded, realmCommand, type Command, type Problem, type RealmAct } from '../core/commands.ts';
import type { CallProblem } from '../core/calls.ts';
import { needsPlayer } from '../core/council.ts';
import { alliesOf, allied, countriesAtWar, foesGained, isHelping, lordOf, relationOf, truceBetween, warBetween, warsBehind, warsOf } from '../core/diplomacy.ts';
import { booksOf, gainOf, type Books } from '../core/economy.ts';
import { eraBehind } from '../core/eras.ts';
import type { Game } from '../core/game.ts';
import { nextRank, rankOf } from '../core/experience.ts';
import { planOf, voyageOf } from '../core/march.ts';
import type { Bundle, Calendar, Difficulty, Rank, TaxLevel, Terrain } from '../core/packs/types.ts';
import type { Stage, StoryNote } from '../core/packs/stories.ts';
import { placeAt } from '../core/places.ts';
import { missingOf, pledgeTerms } from '../core/pledges.ts';
import { mostCorps, type mostToJoin } from '../core/recruit.ts';
import { isFriend, isHated, isJustWar, opinionOf } from '../core/relations.ts';
import { totalOf, type AllianceReason, type JoinReason, type Rules, type Strain, type SupportReason, type World } from '../core/rules.ts';
import { holderOf, homecoming, isSea, menOf, type AnnexStop, type Ballot, type Corps, type CorpsKind, type Effort, type GameState, type PactKind, type Parley, type Payment, type TurnEvent, type TyrannyReason, type Unit, type Work } from '../core/state.ts';
import type { standingOf } from '../core/standing.ts';
import type { SendAction } from '../core/targets.ts';
import type { BattleWords } from '../render/battle/play.ts';
import type { MapMode } from '../render/tints.ts';
import type { assimilateEverywhere } from '../core/assimilation.ts';
import { stabilityWhenTaken, type forecast } from '../core/stability.ts';
import { turnsToTicket } from '../core/tickets.ts';
import { endingWith, hasOffered, renewProblem } from '../core/renewal.ts';
import { compensation, heldFrom, receiverOf, signProblem } from '../core/settlement.ts';
import { pointsOf } from '../core/spoils.ts';
import { punishersOf, punishmentOf } from '../core/punish.ts';
import { leavingReason, turnsToAsk } from '../core/vassals.ts';
import { persuadeOffer, persuadeProblem, pledgeProblem } from '../core/vote.ts';
import { buildPrice, refundOf, repairStep } from '../core/works.ts';
import type { CallRow, Camp } from './odds.ts';
import type { SectionId, Sign, SignKind } from './pacts.ts';
import { membersOf, type Punisher, type TyrannyView } from './tyranny.ts';
import { LONGEST_NAME, type NameProblem } from '../core/founding.ts';
import type { StartLevel } from '../core/starts.ts';
import type { Mode, SavedNote, SavedProblem } from './savedGames.ts';
import { KEY_SIGNS, type ShortcutId } from './shortcuts.ts';
import { bestMuster, borderWith, joinedFrom, menAt, provincesOf, retakerOf, type OptionalScene, type SceneId, type Stop, type StopAct } from './stops.ts';

// Everything the player reads is here, except messages about faulty packs (core) and graphics (render). Names come from the packs.

export const numberWords = (value: number): string => Math.round(value).toLocaleString('vi-VN').replace('-', '−');
/** "+500", "−140" or "0". */
export const changeWords = (value: number): string => {
  const rounded = Math.round(value);
  if (rounded === 0) return '0';
  return `${rounded > 0 ? '+' : '−'}${numberWords(Math.abs(rounded))}`;
};
export const percentWords = (share: number): string => `${Math.round(share * 100)}%`;
/** Points of a war, which may be fractions. */
export const pointWords = (points: number): string => points.toLocaleString('vi-VN', { maximumFractionDigits: 1 });

export const DIFFICULTY_NAMES: Record<Difficulty, string> = { easy: 'Dễ', normal: 'Vừa', hard: 'Khó', extreme: 'Cực khó' };

export const TAX_NAMES: Record<TaxLevel, string> = { low: 'Thấp', normal: 'Vừa', high: 'Cao', extreme: 'Rất cao' };
export const TERRAIN_NAMES: Record<Terrain, string> = { plain: 'Đồng bằng', hills: 'Trung du, ven biển', mountain: 'Miền núi' };

const EFFORT_WORDS = { improve: 'cải thiện quan hệ', provoke: 'gây thù' } as const;

/** `power` is what the rules multiply the strength of the computer by. */
export function difficultyNote(power: number): string {
  const percent = Math.round((power - 1) * 100);
  if (percent === 0) return 'Nước máy đánh ngang sức';
  return percent < 0 ? `Nước máy yếu hơn ${-percent}%` : `Nước máy mạnh hơn ${percent}%`;
}

export const SAVE_PROBLEM_WORDS: Record<SavedProblem, string> = {
  broken: 'Ván đã lưu bị hỏng nên không mở được.',
  version: 'Ván đã lưu từ phiên bản khác của game nên không mở được.',
  packs: 'Ván đã lưu dùng bộ gói khác với hiện tại nên không mở được.',
  unreadable: 'Không đọc được file ván đã lưu. Có thể một chương trình khác đang giữ file này.',
};

/** What starting a new game would cost, or null when no saved game could ever be opened again. */
export const START_WORDS: Record<StartLevel, string> = { good: 'Thuận lợi', fair: 'Vừa sức', hard: 'Gian nan', dire: 'Hiểm nghèo' };

export function replaceQuestion(saved: SavedNote | null, mode: Mode = 'campaign'): string | null {
  if (saved?.turn != null && mode === 'founded') return `Ván Lập quốc ở lượt ${saved.turn} sẽ mất, ván theo chiến dịch vẫn còn. Bắt đầu ván mới?`;
  if (saved?.turn != null) return `Ván đang chơi ở lượt ${saved.turn} sẽ mất. Bắt đầu ván mới?`;
  if (saved?.problem === 'unreadable') return 'Ván đã lưu sẽ mất, dù có thể vẫn còn tốt và chỉ đang bị giữ. Bắt đầu ván mới?';
  if (saved?.problem === 'packs') return 'Ván đã lưu sẽ mất, dù có thể mở lại được nếu trả gói về như cũ. Bắt đầu ván mới?';
  if (saved?.problem === 'version') return 'Ván đã lưu sẽ mất, dù có thể mở lại được bằng đúng phiên bản game đã lưu nó. Bắt đầu ván mới?';
  return null;
}

/** Whether the player helps `main` in its war with `on`. */
function isHelpedBy(state: GameState, main: number, on: number): boolean {
  const war = warBetween(state, main, on);
  return war !== undefined && needsPlayer(state, war, main);
}

/** Why something cannot be done now. */
export const PROBLEM_WORDS: Record<Problem | 'busy', string> = {
  busy: 'Đang tính lượt, đợi một chút nhé.',
  gameOver: 'Ván đã kết thúc.',
  noCorps: 'Không tìm thấy quân đoàn này của bạn.',
  engaged: 'Quân đoàn đang giao chiến nên chưa đổi lệnh được.',
  badTarget: 'Không chọn được mục tiêu này.',
  friendly: 'Đây là đất của bạn hoặc của đồng minh.',
  notFriendly: 'Chỉ di chuyển được tới đất của bạn hoặc của đồng minh, hay một vùng biển.',
  atSea: 'Quân đang ở trên biển, phải lên bờ mới giải tán được.',
  needsWar: 'Phải có chiến tranh với nước này trước.',
  noRoute: 'Không có đường tới đó.',
  tooFew: 'Quân đoàn quá ít người để tách đôi.',
  tooFewToAttack: 'Quân đoàn quá ít lính để đánh chiếm tỉnh.',
  notYours: 'Bạn không nắm giữ tỉnh này.',
  besieged: 'Tỉnh đang bị đánh nên chưa tuyển được.',
  rioting: 'Dân đang bạo loạn nên không tuyển được.',
  tooFewPeople: 'Không đủ người để tuyển.',
  fullCorps: 'Quân đoàn đã đủ số lính như lúc mới lập.',
  tooManyCorps: 'Đã đủ số quân đoàn. Có thêm tỉnh hoặc gộp bớt thì mới lập thêm được.',
  needsBuilding: 'Tỉnh còn thiếu công trình cần có trước.',
  noMoney: 'Không đủ tiền.',
  noSiege: 'Không có máy công thành nào đủ lính để bắn.',
  hasEngines: 'Quân đoàn có máy công thành chỉ bắn phá tường, không tiến công.',
  noWall: 'Tỉnh này không còn tường để bắn.',
  tooFar: 'Tỉnh này ở quá xa tầm bắn.',
  atWar: 'Hai bên đang có chiến tranh.',
  notAtWar: 'Hai bên không có chiến tranh.',
  truce: 'Hai bên đang hưu chiến.',
  alreadyAllied: 'Hai bên đang là đồng minh.',
  notAllied: 'Hai bên không phải đồng minh.',
  maxAllies: 'Bạn đã có đủ số đồng minh tối đa.',
  theyAreFull: 'Họ đã đủ đồng minh.',
  ownVassal: 'Nước này là chư hầu của bạn.',
  isVassal: 'Nước này đang là chư hầu của nước khác.',
  notVassal: 'Nước này chưa là chư hầu của bạn.',
  alreadyAnnexing: 'Nước này đang được nhập đất rồi.',
  notAnnexing: 'Bạn không đang nhập đất của nước này.',
  theyAreAtWar: 'Họ đang có chiến tranh, phải đợi xong.',
  tooDistant: 'Nước này không giáp đất của bạn, đồng minh hay chư hầu.',
  landLeft: 'Mỗi nước phải còn ít nhất một tỉnh.',
  notWeaker: 'Nước này chưa yếu hơn bạn.',
  newAlly: 'Hai bên liên minh chưa đủ lâu.',
  newVassal: 'Họ làm chư hầu chưa đủ lâu.',
  allysVassal: 'Nước này là chư hầu của đồng minh bạn.',
  alreadyActing: 'Đang có một việc với nước này rồi.',
  maxEfforts: 'Đang làm đủ số việc ngoại giao tối đa cùng lúc.',
  notActing: 'Không có việc nào đang làm với nước này.',
  tooCold: 'Hai bên chưa đủ thân thiện.',
  tooSoon: 'Họ vừa từ chối, phải đợi thêm mới hỏi lại được.',
  alreadyIn: 'Họ đang đánh nước này rồi.',
  alliedWithThem: 'Họ đang liên minh với nước kia.',
  punishingTogether: 'Hai bên đang cùng đi thảo phạt.',
  punitive: 'Không gọi thêm ai được vào cuộc thảo phạt.',
  punished: 'Nước bị thảo phạt chỉ được xin hòa hoặc xin hàng, không được đòi gì.',
  helping: 'Bạn đang giúp đồng minh đánh nước này rồi.',
  councilWait: 'Phe bạn vừa bỏ phiếu chống, phải đợi thêm mới biểu quyết lại được.',
  notEnding: 'Chưa tới lượt cuối nên chưa gia hạn được.',
  noOffer: 'Lời đề nghị này không còn nữa.',
  notBuildable: 'Không dựng được công trình này.',
  alreadyBuilt: 'Tỉnh đã có công trình này.',
  busyBuilding: 'Tỉnh đang xây một công trình khác.',
  notBuilding: 'Tỉnh không xây gì để hủy.',
  sameCulture: 'Không có dân khác văn hóa để đồng hóa.',
  alreadyAssimilating: 'Tỉnh đang được đồng hóa rồi.',
  notAssimilating: 'Tỉnh không được đồng hóa nên không có gì để dừng.',
  notDamaged: 'Tường không bị hỏng.',
  taxKept: 'Mức thuế vừa đổi, phải giữ thêm vài lượt.',
  noTicket: 'Hết phiếu ngoại giao.',
  noBallot: 'Đã quá hạn, phải bầu lại.',
  tooAgainst: 'Tỉnh này còn quá nhiều người chống.',
  nothingToBuild: 'Tỉnh này không còn gì để xây.',
  progress: 'Tiến độ chiến tranh chưa đủ để đòi.',
  points: 'Đòi quá số điểm đang có.',
  notAdjacent: 'Tỉnh đòi phải nối liền với đất của bạn.',
  notTheirs: 'Có tỉnh muốn lấy không còn lấy được nữa.',
  notOurs: 'Có tỉnh muốn nhường không còn nhường được nữa.',
  mayDemand: 'Tiến độ đã đủ để ra điều kiện, không cần đàm phán.',
  men: 'Số quân đòi quá ít hoặc nhiều hơn số họ có.',
  money: 'Bên trả không có đủ tiền.',
  badMoney: 'Số tiền phải là số nguyên, từ 0 trở lên.',
};

/** What to say when some of the commands to several corps were turned down. The most common reason stands for all. */
export function refusalWords(refused: readonly (Problem | 'busy')[], sent: number): string {
  const count = (problem: Problem | 'busy') => refused.filter((other) => other === problem).length;
  const [main] = [...new Set(refused)].sort((a, b) => count(b) - count(a));
  if (!main) return '';
  return sent === 1 ? PROBLEM_WORDS[main] : `${refused.length} quân đoàn không nhận được lệnh. ${PROBLEM_WORDS[main]}`;
}

/** The name of a province or a sea zone. */
export const placeName = ({ map }: Bundle, place: number): string => placeAt(map, place)?.name ?? '?';

/** What soldiers of a class were called in their era. */
export function unitName(bundle: Bundle, unit: Unit): string {
  const found = bundle.units.classes.find(({ id }) => id === unit.class);
  return found?.eras[eraBehind(bundle, unit.lag) ?? ''] ?? found?.name ?? unit.class;
}

// ---------- Money ----------

/** What a treasury that will be below nothing means, by how long it has been so already. */
function debtWords(owed: number, limit: number): string {
  if (owed === 0) return `Lượt tới kho sẽ âm. Âm ${limit} lượt liền thì phá sản.`;
  if (owed < limit) return `Nợ lượt ${owed}/${limit}.`;
  return `${owed === limit ? 'Lượt tới' : 'Đang'} phá sản: quân đào ngũ, các tỉnh mất ổn định.`;
}

/** What a country has and what the next turn does to it, item by item. */
export function moneyWords({ money, tax, buildings, ports, trade, tribute, wages, assimilation, annexation, stopsAnnexing, repairs, inflation, safe, change, isShort, debt, debtTurns, isPaused }: Books): { value: string; lines: [string, string][]; warning: string | null } {
  return {
    value: `${numberWords(money)} (${changeWords(change)})`,
    lines: [['Thuế', changeWords(tax)], ['Công trình', changeWords(buildings)], ...(ports > 0 ? [['Tiền cảng', changeWords(ports)] as [string, string]] : []), ['Giao thương', changeWords(trade)], ...(tribute !== 0 ? [['Tiền cống', changeWords(tribute)] as [string, string]] : []), ['Lương', changeWords(-wages)], ...(assimilation > 0 ? [['Đồng hóa', changeWords(-assimilation)] as [string, string]] : []), ...(annexation > 0 ? [['Nhập đất', changeWords(-annexation)] as [string, string]] : []), ...(repairs > 0 ? [['Sửa tường', changeWords(-repairs)] as [string, string]] : []), ...(inflation > 0 ? [['Lạm phát', changeWords(-inflation)] as [string, string]] : []), ['Mức kho an toàn', numberWords(safe)]],
    warning: isShort ? debtWords(debt - 1, debtTurns) : isPaused ? 'Lượt tới không đủ tiền nên đồng hóa tạm dừng.' : stopsAnnexing ? 'Lượt tới không đủ tiền nên việc nhập đất sẽ dừng.' : null,
  };
}

export const buildingName = ({ units }: Bundle, building: string): string => units.buildings.find(({ id }) => id === building)?.name ?? building;

/** "+60 tiền mỗi lượt, 20 lượt hoàn vốn", "+100 dân mỗi lượt", or nothing when it brings neither. */
export function gainWords(world: World, state: GameState, province: number, building: string): string {
  const { money, people } = gainOf(world, state, province, building);
  const price = buildPrice(world, state, state.player, building);
  const parts = [
    ...(Math.round(money) > 0 ? [`${changeWords(money)} tiền mỗi lượt, ${numberWords(Math.ceil(price / money))} lượt hoàn vốn`] : []),
    ...(people > 0 ? [`${changeWords(people)} dân mỗi lượt`] : []),
  ];
  return parts.join(', ');
}

/** What a building brings, or its note when that is neither money nor people. */
export function buildingWords(world: World, state: GameState, province: number, building: string): string {
  const { balance, units } = world.bundle;
  const gain = gainWords(world, state, province, building);
  if (!gain) return units.buildings.find(({ id }) => id === building)?.note ?? '';
  return building === balance.buildings.port ? `${gain}. Cho quân xuống biển` : gain;
}

export const turnsWords = (turns: number): string => `còn ${turns} lượt`;
export const dateWords = ({ year, month, day }: GameDate): string => `Ngày ${day} tháng ${month} năm ${year}`;
/** "21 tháng 2 năm 966 · Lượt 6": the day a turn began. */
export function turnWords(calendar: Calendar | null, turn: number): string {
  if (!calendar) return TEXT.game.turn(turn);
  const { year, month, day } = dateOf(calendar, turn);
  return `${day} tháng ${month} năm ${year} · ${TEXT.game.turn(turn)}`;
}
/** "4 lượt (40 ngày)". `day`: days of this turn that have gone by already. */
export const lengthWords = (calendar: Calendar | null, turns: number, day = 0): string => `${turns} lượt${calendar ? ` (${Math.max(0, turns * calendar.daysPerTurn - day)} ngày)` : ''}`;
/** "còn 2 lượt (20 ngày)", for what is being built */
export const leftWords = (calendar: Calendar | null, turns: number, day = 0): string => `còn ${lengthWords(calendar, turns, day)}`;
/** "1.200 tiền, 2 lượt (20 ngày)" */
export const priceWords = (calendar: Calendar | null, price: number, turns: number): string => `${numberWords(price)} tiền, ${lengthWords(calendar, turns)}`;
export const workWords = (bundle: Bundle, { building, left }: Work, day = 0): string => `Đang xây ${buildingName(bundle, building)}, ${leftWords(bundle.campaign.calendar, left, day)}`;
export const buildAllWords = ({ provinces, cost }: { provinces: readonly number[]; cost: number }): string => `Xây ở tất cả: ${provinces.length} tỉnh, ${numberWords(cost)} tiền`;
/** Asked once some turns of work would be lost. */
export const cancelQuestion = (bundle: Bundle, province: number, work: Work): string =>
  `Hủy xây ${buildingName(bundle, work.building)} ở ${placeName(bundle, province)}? Đã xây ${work.turns - work.left}/${work.turns} lượt nên chỉ nhận lại ${numberWords(refundOf(work))} trong ${numberWords(work.paid)} tiền.`;

export const standingWords = ({ place, of }: ReturnType<typeof standingOf>): string => `Hạng ${place}/${of}`;

/** What a level of taxes leaves after the wages, and what it does to the stability of the provinces. `losing` of them go down. */
export function taxNotes({ bundle }: World, { change }: Books, level: TaxLevel, losing: number): string[] {
  return [`${changeWords(change)} mỗi lượt sau khi trả lương`, `Ổn định ${changeWords(bundle.balance.taxLevels[level].stability)} mỗi lượt`, ...(losing > 0 ? [`${losing} tỉnh sẽ mất dần ổn định`] : [])];
}

/** Rounded up: riots begin at a whole number, and nobody should read it before they do. */
export const stabilityWords = (stability: number): string => `${Math.ceil(stability)}%`;

/** How content a province will be with whoever gets it at a peace. */
export function takenWords(world: World, state: GameState, province: number): { text: string; isBad: boolean } {
  const stability = stabilityWhenTaken(world, state, province);
  const isBad = stability <= world.bundle.balance.stability.riotAt;
  return { text: `Ổn định sẽ là ${stabilityWords(stability)}${isBad ? ', bạo loạn ngay' : ''}`, isBad };
}

type StabilityChange = ReturnType<Rules['stability']['change']>;
const STEP_NAMES: Record<keyof StabilityChange, string> = { tax: 'thuế', guard: 'quân đóng giữ', foreign: 'dân khác văn hóa', assimilation: 'đồng hóa', boon: 'lợi thế của bạn', debt: 'phá sản' };
/** A change of stability, which need not be whole. */
export const signedWords = (value: number): string => (value === 0 ? '0' : `${value > 0 ? '+' : '−'}${Math.abs(value).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}`);
/** Everything that changes the stability of a province, one by one. */
export const stepRows = (change: StabilityChange): [string, string][] =>
  (Object.keys(STEP_NAMES) as (keyof StabilityChange)[]).filter((key) => change[key] !== 0).map((key) => [STEP_NAMES[key], signedWords(change[key])]);

/** What changes the stability of a province every turn, or '' when nothing does. */
export function stepWords(change: StabilityChange): string {
  const parts = stepRows(change).map(([name, value]) => `${name} ${value}`);
  return parts.length > 0 ? `Mỗi lượt: ${parts.join(', ')}.` : '';
}

/** What comes next if nothing changes, or null. */
export function forecastWords({ riot, secession }: ReturnType<typeof forecast>): string | null {
  if (riot !== null) return `Còn khoảng ${riot} lượt nữa thì bạo loạn.`;
  return secession === null ? null : `Còn khoảng ${secession} lượt nữa thì ly khai.`;
}

export const assimilateAllWords = ({ balance }: Bundle, { provinces, cost }: ReturnType<typeof assimilateEverywhere>): string =>
  `Đồng hóa tỉnh trên ${percentWords(balance.assimilation.minShare)}: ${provinces.length} tỉnh, ${numberWords(cost)}/lượt`;

const lackWords = (bundle: Bundle, building: string | null | undefined): string => (building ? `Cần có ${buildingName(bundle, building)} trước.` : PROBLEM_WORDS.needsBuilding);
const shortWords = (state: GameState, price: number): string => `Còn thiếu ${numberWords(Math.max(0, price - (state.factions[state.player]?.money ?? 0)))} tiền.`;

/** Why the player cannot build something, with what is missing. */
export function buildRefusal(world: World, state: GameState, building: string, problem: Problem): string {
  const { bundle } = world;
  if (problem === 'needsBuilding') return lackWords(bundle, bundle.balance.construction[building]?.needs);
  return problem === 'noMoney' ? shortWords(state, buildPrice(world, state, state.player, building)) : PROBLEM_WORDS[problem];
}

/** Why the player cannot raise a corps, with what is missing. */
export function raiseRefusal(world: World, state: GameState, province: number, kind: CorpsKind, men: number, problem: Problem): string {
  const { rules, bundle } = world;
  if (problem === 'needsBuilding') return lackWords(bundle, rules.recruit.needs(world, kind));
  if (problem === 'noMoney') return shortWords(state, rules.economy.raiseCost(world, state, province, kind, men));
  if (problem === 'tooFewPeople' && kind === 'siege' && men <= rules.recruit.available(world, state, province)) return TEXT.province.perEngine(numberWords(bundle.balance.combat.menPerEngine));
  return PROBLEM_WORDS[problem];
}

/** What a new corps adds to the wages, and a warning when the next turn cannot pay them. */
export function upkeepWords(before: Books, after: Books): { text: string; warning: string | null } {
  const missing = -(after.money + after.change);
  return {
    text: `Thêm ${numberWords(after.wages - before.wages)} lương mỗi lượt.`,
    warning: after.isShort ? `Lượt tới thiếu ${numberWords(missing)} tiền trả lương, kho sẽ âm.` : null,
  };
}

/** Why no more men can join a corps than this. */
export function joinLimitWords({ men, limit }: ReturnType<typeof mostToJoin>): string {
  const none = { room: 'Quân đoàn đã đủ số lính như lúc mới lập.', people: 'Tỉnh không còn ai để tuyển.', money: 'Chưa đủ tiền để tuyển thêm.' };
  const some = { room: 'khi đó quân đoàn đủ như lúc mới lập', people: 'tỉnh không còn ai để tuyển', money: 'chỉ đủ tiền tới đó' };
  return men === 0 ? none[limit] : `Tối đa ${numberWords(men)} lính: ${some[limit]}.`;
}

/** Whether to send the men of a corps home, and where that is. */
export function disbandQuestion({ state, bundle }: Game, corps: Corps): { title: string; text: string } {
  const homes = [...homecoming(corps)].map(([province, men]) => {
    const lost = state.owner[province] === state.player + 1 ? '' : ' (không còn là đất của bạn)';
    return `${numberWords(men)} người về ${placeName(bundle, province)}${lost}`;
  });
  return { title: `Giải tán quân đoàn ${corps.number}?`, text: `Lính về quê làm dân: ${homes.join(', ')}.${corps.engines > 0 ? ' Máy công thành sẽ mất.' : ''}` };
}

// ---------- Advantages ----------

/** The rank that a number of wins is good for, or the wins themselves. */
const rankWords = (ranks: readonly Rank[], wins: number): string => {
  const rank = ranks.filter((one) => one.wins <= wins).at(-1);
  return rank ? `bậc ${rank.name}` : `kinh nghiệm ${winsWords(wins)}`;
};

/** What an advantage of the player does, or '' for one that is gone from the balance. */
export function boonWords(bundle: Bundle, id: string): string {
  const { boons, ranks } = bundle.balance;
  const boon = boons[id];
  if (!boon) return '';
  const { kind, value, buildings } = boon;
  // Advantages are small, so a half counts: "2,5".
  const hundredths = (value * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
  const [percent, points] = [`${hundredths}%`, `+${hundredths} điểm %`];
  switch (kind) {
    case 'money': return `+${numberWords(value)} tiền đầu ván`;
    case 'tax': return `Thuế +${percent}`;
    case 'wage': return `Lương lính −${percent}`;
    case 'raise': return `Tuyển quân rẻ hơn ${percent}`;
    case 'build': return `Xây ${buildings.map((building) => buildingName(bundle, building)).join(', ')} rẻ hơn ${percent}`;
    case 'attack': return `Sức đánh +${percent}`;
    case 'defence': return `Sức thủ +${percent}`;
    case 'cavalry': return `Kỵ binh đánh +${percent}`;
    case 'siege': return `Vây thành: phá tường, bắn phá +${percent}`;
    case 'joint': return `Mưu lược: đánh từ 2 hướng trở lên ${points}`;
    case 'guard': return `Quân đoàn ở kinh đô thêm ${numberWords(value)} lính`;
    case 'veteran': return `Quân đoàn ở kinh đô có sẵn ${rankWords(ranks, value)}`;
    case 'recovery': return `Quân hồi nhanh hơn ${percent}`;
    case 'hunger': return `Hao quân khi bị cắt đường, bị vây giảm ${percent}`;
    case 'opinion': return `Thân thiện đầu ván +${value} với mọi sứ quân`;
    case 'pact': return `Dễ mời làm đồng minh, chư hầu ${points}`;
    case 'annex': return `Nhập đất rẻ hơn ${percent}`;
    case 'stability': return `Ổn định +${value} mỗi lượt`;
    case 'growth': return `Dân tăng nhanh hơn ${percent}`;
  }
}

// ---------- Stories ----------

export const STAGE_NAMES: Record<Stage, string> = { birth: 'Lúc sinh', childhood: 'Thuở nhỏ', youth: 'Thiếu niên', rise: 'Lập thân', eve: 'Trước cơn loạn' };
export const noteWords = ({ kind, source }: StoryNote): string => (kind === 'chronicle' ? `Theo chính sử: ${source}` : `Theo truyền thuyết: ${source}`);
/** "Trần Lãm, đầu năm 966" */
/** "Lê Thành, vua nước Đông Hải" */
export const kingWords = (king: string, country: string): string => `${king}, vua nước ${country}`;
/** "Đầu năm 966. Kinh đô An Biên, 2 tỉnh." */
export function foundedWords(date: GameDate | null, capital: string, provinces: number): string {
  const when = date && startWords('', date).replace(/^, /, '');
  return `${when ? `${when.charAt(0).toUpperCase()}${when.slice(1)}. ` : ''}Kinh đô ${capital}, ${provinces} tỉnh.`;
}
export const NAME_PROBLEM_WORDS: Record<NameProblem, string> = { empty: 'Chưa đặt tên.', long: `Tên dài nhất ${LONGEST_NAME} chữ.`, taken: 'Tên này đã có sứ quân khác dùng.' };
export const startWords = (name: string, date: GameDate | null): string => `${name}${date ? `, ${date.month <= 3 ? 'đầu năm' : `tháng ${date.month} năm`} ${date.year}` : ''}`;

// ---------- Orders ----------

const arrivalWords = (turns: number | undefined): string => {
  if (turns === undefined) return 'không còn đường tới';
  return turns <= 1 ? 'tới nơi trong lượt này' : `tới nơi sau ${turns} lượt`;
};

export function orderWords({ world, state, bundle }: Game, corps: Corps): string {
  const { order } = corps;
  if (!order) return 'Chưa có lệnh';
  switch (order.type) {
    case 'defend': return 'Phòng thủ';
    case 'merge': return `Gộp vào quân đoàn ${state.corps.find(({ id }) => id === order.into)?.number ?? '?'}`;
    case 'bombard': return `${order.waits ? 'Chờ bắn lại' : 'Bắn phá tường'} ${placeName(bundle, order.to)}`;
    case 'move': return `Di chuyển tới ${placeName(bundle, order.to)}, ${arrivalWords(planOf(world, state, corps)?.turns)}`;
    case 'attack': {
      const target = placeName(bundle, order.to);
      return corps.engaged ? `Đang giao chiến ở ${target}` : `Tiến công ${target}, ${arrivalWords(planOf(world, state, corps)?.turns)}`;
    }
  }
}

// Rounded down, so that nobody seems to have reached a rank they do not have.
const winsWords = (wins: number): string => (Math.floor(wins * 10) / 10).toLocaleString('vi-VN');

/** What new men do to the rank of a corps, or null when it has not won anything yet. */
export function rankAfterWords({ bundle: { balance } }: World, before: Corps, after: Corps): { text: string; isDrop: boolean } | null {
  if (before.wins <= 0) return null;
  const [had, has] = [rankOf(balance, before), rankOf(balance, after)];
  const nameOf = (rank: number) => balance.ranks[rank - 1]?.name ?? '';
  const left = `kinh nghiệm còn ${winsWords(after.wins)}.`;
  if (has < had) return { text: has > 0 ? `Tụt từ ${nameOf(had)} xuống ${nameOf(has)}, ${left}` : `Mất cấp ${nameOf(had)}, ${left}`, isDrop: true };
  return { text: has > 0 ? `Vẫn giữ cấp ${nameOf(has)}, ${left}` : `K${left.slice(1)}`, isDrop: false };
}

/** The rank of a corps and what it is worth, and how far it is from the next one. */
export function experienceWords({ bundle: { balance } }: World, corps: Corps): { rank: string; short: string; wins: string } {
  const [rank, next] = [balance.ranks[rankOf(balance, corps) - 1], nextRank(balance, corps)];
  const wins = winsWords(corps.wins);
  return {
    rank: rank ? `${rank.name}, +${percentWords(rank.bonus)} công và thủ` : 'Chưa có',
    short: rank ? `${rank.name}, +${percentWords(rank.bonus)}` : 'Chưa có',
    wins: next ? `${wins}, lên ${next.name} khi đạt ${next.wins}` : wins,
  };
}

export function warQuestion(world: World, state: GameState, on: number): { title: string; text: string } {
  const title = `Tuyên chiến với ${state.factions[on]?.name ?? '?'}?`;
  const reason = () => {
    if (isHated(world, state, state.player, on)) return 'Hai bên đang thù ghét nhau nên đây là cuộc chiến hợp lý.';
    if (isJustWar(world, state, state.player, on)) return 'Họ đang cùng phe với kẻ thù của bạn nên đây là cuộc chiến hợp lý.';
    return `Đây là cuộc chiến vô lý: mọi nước giáp bạn sẽ giảm ${-world.bundle.balance.relations.unjustWar} thân thiện.`;
  };
  const parts = [
    reason(),
    ...purchaseWords(world, state, { type: 'declareWar', on }),
  ];
  return { title, text: parts.join(' ') };
}

// ---------- Tyranny ----------

/** In percent, rounded down: 100 is only told once it is reached. */
const DECIMAL = 10;
export const tyrannyPercent = (value: number): string => `${pointWords(Math.floor(value * DECIMAL + 1e-6) / DECIMAL)}%`;
const signedPoints = (value: number): string => `${value < 0 ? '−' : '+'}${pointWords(Math.abs(value))}`;
const TYRANNY_REASON_WORDS: Record<TyrannyReason, string> = { war: 'Tuyên chiến hợp lý', unjustWar: 'Tuyên chiến vô lý', land: 'Lấy đất bằng chiến tranh' };
export interface TyrannyStep { text: string; at: string; isNow: boolean }

/** How resented the player is: what the last turn has changed, what comes at which value, and what a turn of peace brings. */
export function tyrannyWords(world: World, state: GameState, { faction, value, isPunished }: TyrannyView, events: readonly TurnEvent[]): { value: string; lines: [string, string][]; steps: TyrannyStep[]; calm: [string, string] } {
  const { tyranny } = world.bundle.balance;
  const { resentedAt = 0, warnAt = 0, punishedAt = 0, calm = 0 } = tyranny ?? {};
  const added = new Map<TyrannyReason, number>();
  for (const event of events) if (event.type === 'tyranny' && event.faction === faction) added.set(event.why, (added.get(event.why) ?? 0) + event.by);
  const gains = [...added].map(([why, by]): [string, string] => [TYRANNY_REASON_WORDS[why], signedPoints(by)]);
  const rest = (): [string, string][] => {
    if (isPunished) return [['Đang bị thảo phạt', 'đứng yên']];
    if (gains.length > 0 || value === 0) return gains;
    if (value >= punishedAt) return [['Đã đầy', 'không giảm']];
    return [countriesAtWar(state).has(faction) ? ['Đang có chiến tranh', 'không giảm'] : ['Hòa bình', signedPoints(-calm)]];
  };
  const steps = [[resentedAt, 'Láng giềng ghét dần'], [warnAt, 'Sắp bị thảo phạt'], [punishedAt, 'Các nước cùng thảo phạt']] as const;
  const now = steps.filter(([at]) => value >= at).at(-1);
  return {
    value: tyrannyPercent(value), lines: rest(), steps: steps.map((step) => ({ text: step[1], at: `từ ${step[0]}%`, isNow: step === now })), calm: ['Mỗi lượt không có chiến tranh', signedPoints(-calm)],
  };
}

const PUNISHER_WORDS: Record<Punisher['role'], string> = { leader: 'đứng đầu', neighbour: 'láng giềng', friend: 'bạn bè' };
export interface PartyRow { faction: number; name: string; note: string }
const partyRows = (state: GameState, members: readonly Punisher[]): PartyRow[] =>
  members.map(({ faction, strength, role }) => ({ faction, name: state.factions[faction]?.name ?? '?', note: `${PUNISHER_WORDS[role]}, ${TEXT.calls.strength(strength)}` }));

/** Who fights beside a main country for sure, and whom it may still call, each as a sentence. */
export function campWords(state: GameState, main: number, { members }: Camp): string[] {
  const nameOf = (faction: number) => (faction === state.player ? 'bạn' : (state.factions[faction]?.name ?? '?'));
  const sure = members.filter(({ role }) => role === 'vassal' || role === 'helper').map(({ faction, role }) => {
    if (role === 'helper') return nameOf(faction);
    return `${lordOf(state, main) === faction ? 'nước chủ' : 'chư hầu'} ${nameOf(faction)}`;
  });
  const maybe = members.filter(({ role }) => role === 'callable').map(({ faction, strength }) => `${nameOf(faction)} (${TEXT.calls.strength(strength)})`);
  return [
    ...(sure.length > 0 ? [`Chắc chắn đánh cùng ${nameOf(main)}: ${sure.join(', ')}.`] : []),
    ...(maybe.length > 0 ? [`${upperFirst(nameOf(main))} có thể gọi: ${maybe.join(', ')}.`] : []),
  ];
}

const JOIN_REASON_WORDS: Record<JoinReason, string> = {
  ally: 'Là đồng minh, và mức thân thiện', attacked: 'Bạn đang bị đánh', hatesThem: 'Họ thù ghét nước kia', friendOfThem: 'Họ là bạn bè của nước kia',
  unjust: 'Bạn tuyên chiến vô lý', busy: 'Họ đang có cuộc chiến khác', outmatched: 'Phe kia mạnh hơn cả phe bạn lẫn họ',
};
const CALL_PROBLEM_WORDS: Record<CallProblem, string> = {
  notAtWar: 'chưa có chiến tranh', notAllied: 'không phải đồng minh', alreadyIn: 'đang đánh nước này rồi', alliedWithThem: 'đang liên minh với nước kia', truce: 'đang hòa bình với nước kia', tooSoon: 'vừa từ chối', punitive: 'không ai được gọi vào cuộc thảo phạt',
};
const signedPercent = (value: number): string => `${value > 0 ? '+' : ''}${percentWords(value).replace('-', '−')}`;

/** What stands under the name of an ally or a vassal that could come along, and what makes up its chance. */
export function callRowWords({ strength, reasons, problem, wait, isVassal }: CallRow): { note: string; reasons: { name: string; value: string }[] } {
  const known = reasons.map(({ reason, value }) => ({ name: JOIN_REASON_WORDS[reason], value: signedPercent(value) }));
  if (isVassal) return { note: `${TEXT.calls.strength(strength)}, ${TEXT.calls.vassal}`, reasons: known };
  if (problem === 'tooSoon') return { note: `còn ${wait} lượt nữa mới gọi lại được`, reasons: known };
  return { note: problem ? CALL_PROBLEM_WORDS[problem] : TEXT.calls.strength(strength), reasons: known };
}

/** Which purchases a command would end, as a sentence, or nothing. */
function purchaseWords(world: World, state: GameState, command: Command): string[] {
  const ended = purchasesEnded(world, state, command);
  return ended.length > 0 ? [`Việc nhập đất của ${namesOf(state, ended)} sẽ dừng, tiền đã trả mất.`] : [];
}

/** Whose war makes a country an enemy of the player that has no war with it, or null. */
export function hostilityWords(state: GameState, faction: number): string | null {
  const [war] = warBetween(state, state.player, faction) ? [] : warsBehind(state, state.player, faction);
  if (!war) return null;
  const nameOf = (one: number) => (one === state.player ? 'bạn' : (state.factions[one]?.name ?? '?'));
  if (war.theirs === faction && isHelping(state, state.player, faction)) return `Họ là kẻ thù vì bạn đang giúp ${nameOf(war.ours)} đánh họ. Thắng thì bạn có phần khi chia đất.`;
  return `Họ là kẻ thù vì chiến tranh giữa ${nameOf(war.ours)} và ${nameOf(war.theirs)}. Muốn đòi đất của họ thì phải tuyên chiến riêng.`;
}

const namesOf = (state: GameState, factions: readonly number[]): string => factions.map((one) => state.factions[one]?.name ?? '?').join(', ');

/** What the player should know before it asks a country to obey, lets it go, or stops to annex it. */
export function realmQuestion(world: World, state: GameState, act: RealmAct, on: number): { title: string; text: string; warning: string | null } {
  const name = state.factions[on]?.name ?? '?';
  const { player } = state;
  const { allianceBroken, allianceBrokenOthers } = world.bundle.balance.relations;
  switch (act) {
    case 'askVassal': {
      const chance = percentWords(world.rules.relations.vassalChance(world, state, player, on));
      return { title: `Mời ${name} làm chư hầu?`, text: `Họ nhận lời ${chance}. Chư hầu không tính là đã thắng, phải nhập đất xong mới tính.`, warning: foesWords(state, on) };
    }
    case 'stopAnnex': return { title: `Dừng nhập đất của ${name}?`, text: 'Tiền đã trả sẽ mất.', warning: null };
    case 'releaseVassal': {
      const text = `${name} sẽ giảm ${-allianceBroken} thân thiện với bạn, mọi nước khác giảm ${-allianceBrokenOthers}.`;
      return { title: `Thả ${name}?`, text: [text, ...purchaseWords(world, state, realmCommand(act, on))].join(' '), warning: null };
    }
  }
}

/** What asking a country for some of its provinces would cost, and how likely it agrees. */
export function annexWords(world: World, state: GameState, of: number, provinces: readonly number[]): { price: string; short: string | null; answer: string } {
  const { player } = state;
  const { total, perTurn, turns, missing } = annexOffer(world, state, player, of, provinces);
  return {
    price: `Tổng ${numberWords(total)} tiền, ${turns} lượt, mỗi lượt ${numberWords(perTurn)}`,
    short: missing > 0 ? `Có thể thiếu ${numberWords(missing)} tiền` : null,
    answer: hasAgreed(state, player, of) ? `Đã đồng ý, không phải hỏi lại${state.consents.some((one) => one.by === player && one.of === of && one.prices) ? ', giá giữ như lần đầu' : ''}` : `Họ đồng ý ${percentWords(world.rules.relations.agreeChance(world, state, player, of))}`,
  };
}

const SUPPORT_WORDS: Record<SupportReason, string> = {
  base: 'Khởi đầu', opinion: 'Thân thiện', culture: 'Văn hóa', religion: 'Tôn giáo', stability: 'Ổn định', people: 'Số dân', capital: 'Là kinh đô của họ',
};
/** How a province would vote about joining the player today, and why. */
export function supportWords(world: World, state: GameState, of: number, province: number): { percent: string; isFor: boolean; reasons: { name: string; value: string }[] } {
  const { percent, reasons } = world.rules.relations.support(world, state, state.player, of, province);
  return { percent: percentWords(percent / 100), isFor: percent > world.bundle.balance.vote.passAt, reasons: reasons.map(({ reason, value }) => ({ name: SUPPORT_WORDS[reason], value: reason === 'base' ? numberWords(value) : changeWords(value) })) };
}

interface OfferWords { name: string; problem: string | null }
/** The two ways to win over a province that said no. */
export function ballotWords(world: World, state: GameState, ballot: Ballot, province: number): { pay: OfferWords; pledge: OfferWords } {
  const { player } = state;
  const { points, cost } = persuadeOffer(world, state, ballot, province);
  const wishes = ballot.open.find((one) => one.province === province)?.wishes ?? [];
  const terms = pledgeTerms(world, state, player, wishes);
  const problemOf = (problem: Problem | null) => {
    if (problem === 'noMoney') return shortWords(state, cost);
    return problem === 'tooAgainst' ? `Cần thêm quá ${world.bundle.balance.vote.maxAdded}%, tiền không đủ thuyết phục.` : problem && PROBLEM_WORDS[problem];
  };
  const [pay, pledge] = [persuadeProblem(world, state, player, province), pledgeProblem(world, state, player, province)];
  return {
    pay: { name: `Thêm ${points}%${pay === 'tooAgainst' ? '' : `: ${numberWords(cost)} tiền`}`, problem: problemOf(pay) },
    pledge: { name: wishes.length > 0 ? `Hứa xây: ${wishes.map((id) => buildingName(world.bundle, id).toLocaleLowerCase('vi')).join(', ')} · ${numberWords(terms.cost)} tiền · hạn ${terms.turns} lượt` : 'Hứa xây', problem: problemOf(pledge) },
  };
}

/** What was promised to the people of a province and is still missing, or null. */
export function pledgeWords(world: World, state: GameState, province: number): { text: string; isUrgent: boolean } | null {
  const pledge = state.pledges[province];
  if (!pledge) return null;
  const missing = missingOf(state, province).map((id) => buildingName(world.bundle, id).toLocaleLowerCase('vi'));
  const text = missing.length > 0 ? `Đã hứa xây: ${missing.join(', ')} · ${turnsWords(pledge.left)}` : 'Đã xây đủ những gì đã hứa.';
  return { text, isUrgent: missing.length > 0 && pledge.left <= world.bundle.balance.vote.warnTurns };
}

/** Whom the player has to fight as soon as a country obeys it, or null. */
export function foesWords(state: GameState, vassal: number): string | null {
  const foes = foesGained(state, state.player, vassal);
  const name = (one: number) => `${namesOf(state, [one])}${truceBetween(state, state.player, one) ? ' (khi hết hưu chiến)' : ''}`;
  return foes.length > 0 ? `Bạn sẽ thành kẻ thù của ${foes.map(name).join(', ')}.` : null;
}

/** How many diplomacy tickets the player has, and when there is another one. */
export function ticketWords(world: World, state: GameState): { value: string; note: string } {
  const { most } = world.bundle.balance.tickets;
  const { tickets = 0, lord = null } = state.factions[state.player] ?? {};
  const value = `${tickets}/${most}`;
  if (lord !== null) return { value, note: 'Chư hầu không được thêm phiếu' };
  return { value, note: tickets >= most ? 'Đã đủ, phiếu mới sẽ mất' : `Thêm 1 phiếu sau ${turnsToTicket(world, state)} lượt` };
}

/** Why something cannot be done with a country. Only the strength of an ally is told: its corps can be seen anyway. */
export function countryProblemWords(world: World, state: GameState, faction: number, problem: Problem): string {
  if (problem === 'noTicket') return `Hết phiếu, ${ticketWords(world, state).note.replace(/^./, (first) => first.toLocaleLowerCase('vi'))}`;
  const { allyTurns, serveTurns, strengthAt } = world.bundle.balance.vassals;
  if (problem === 'newAlly') return `Phải liên minh đủ ${allyTurns} lượt, ${turnsWords(turnsToAsk(world, state, state.player, faction))}.`;
  if (problem === 'newVassal') return `Phải làm chư hầu đủ ${serveTurns} lượt, ${turnsWords(turnsToServe(world, state, faction))}.`;
  if (problem !== 'notWeaker' || !allied(state, state.player, faction)) return PROBLEM_WORDS[problem];
  const strengths = world.rules.peace.strengths(world, state);
  const [theirs, mine] = [faction, state.player].map((one) => numberWords(strengths[one] ?? 0));
  return `Sức họ phải không quá ${percentWords(strengthAt)} sức bạn (${theirs} so với ${mine}).`;
}

export interface RealmLine { short: string; long: string; isBad: boolean }
/** How a vassal of the player, or a country it annexes, is doing: that it wants to leave, and how the purchase goes. */
export function realmLineWords(world: World, state: GameState, faction: number): RealmLine[] {
  const lines: RealmLine[] = [];
  const restless = lordOf(state, faction) === state.player ? (state.factions[faction]?.restless ?? 0) : 0;
  const why = restless > 0 ? leavingReason(world, state, faction) : null;
  if (why) lines.push({ short: 'sắp bỏ đi', long: `Họ muốn bỏ bạn vì ${LEAVING_WORDS[why]}, ${turnsWords(world.bundle.balance.vassals.restlessTurns - restless)}.`, isBad: true });
  const purchase = state.annexations.find(({ by, of }) => by === state.player && of === faction);
  if (!purchase) return lines;
  const left = turnsWords(purchase.left);
  if (isWaiting(state, purchase)) return [...lines, { short: 'nhập đất tạm dừng', long: `Việc nhập đất tạm dừng vì họ đang có chiến tranh, ${left}.`, isBad: false }];
  return [...lines, { short: `nhập đất ${left}`, long: `Đang nhập đất, ${left}, mỗi lượt ${numberWords(purchase.perTurn)} tiền.`, isBad: false }];
}

const SMALL_NUMBERS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín', 'mười'];
/** "gấp đôi", or how many times as much. */
const timesWords = (times: number): string => (times === 2 ? 'gấp đôi' : `gấp ${times.toLocaleString('vi-VN')} lần`);
export const seaWageWords = ({ balance }: Bundle): string => `Lương ${timesWords(balance.economy.seaWage)} vì ở trên biển.`;

/** What an order costs those who have to go by sea for it. Null when nobody who would take it has to. */
export function sailQuestion(world: World, state: GameState, corps: readonly Corps[], action: 'attack' | 'move', to: number): { title: string; text: string } | null {
  const { bundle } = world;
  const takers = corps.filter((one) => (action !== 'move' || one.at !== to) && orderProblem(world, state, one, { type: action, to }) === null);
  const voyages = takers.flatMap((one) => voyageOf(world, state, { ...one, order: { type: action, to } }) ?? []);
  if (voyages.length === 0) return null;
  const [turns, atSea] = [Math.max(...voyages.map((one) => one.turns)), Math.max(...voyages.map((one) => one.atSea))];
  const wages = voyages.reduce((sum, one) => sum + one.wages, 0);
  const isSame = voyages.every((one) => one.turns === turns && one.atSea === atSea);
  const times = timesWords(bundle.balance.economy.seaWage);
  const who = voyages.length === takers.length ? `Cả ${takers.length}` : `${voyages.length} trong ${takers.length}`;
  const those = atSea === 1 ? 'lượt đó' : `${SMALL_NUMBERS[atSea] ?? atSea} lượt đó`;
  const parts = [
    ...(takers.length > 1 ? [`${who} quân đoàn đi đường biển.`] : []),
    `Đi đường biển mất ${isSame ? '' : 'tới '}${turns} lượt, trong đó ${atSea} lượt ở trên biển.`,
    `Lương ${those} là ${numberWords(wages)} tiền, ${times} trên cạn.`,
    ...(action === 'attack' ? [`Chưa chiếm được thì quân ở lại trên biển và vẫn trả lương ${times}.`] : []),
    ...(isSea(state, to) ? [`Quân ở lại đó thì mỗi lượt vẫn trả lương ${times}.`] : []),
  ];
  return { title: `Đi đường biển tới ${placeName(bundle, to)}?`, text: parts.join(' ') };
}

/** How friendly a country is to the player. */
export function opinionWords(world: World, state: GameState, faction: number): { value: number; label: string } {
  const value = opinionOf(world, state, state.player, faction);
  const labels: [boolean, string][] = [
    [relationOf(state, faction) === 'enemy', 'Kẻ thù'],
    [allied(state, state.player, faction), 'Đồng minh'],
    [lordOf(state, faction) === state.player, 'Chư hầu của bạn'],
    [isHated(world, state, state.player, faction), 'Thù ghét'],
    [value >= world.bundle.balance.relations.ally, 'Có thể liên minh'],
    [isFriend(world, state, state.player, faction), 'Bạn bè'],
  ];
  return { value, label: labels.find(([applies]) => applies)?.[1] ?? 'Bình thường' };
}

const SIGN_WORDS: Record<SignKind, (count: number) => string> = {
  war: (turn) => `Đánh nhau từ lượt ${turn}`, lord: () => 'Nước chủ', vassal: () => 'Chư hầu', ally: (left) => `Liên minh, ${turnsWords(left)}`,
  improve: (left) => `Đang cải thiện, ${turnsWords(left)}`, provoke: (left) => `Đang khiêu khích, ${turnsWords(left)}`, annex: (left) => `Đang nhập đất, ${turnsWords(left)}`,
  truce: (left) => `Đình chiến, ${turnsWords(left)}`, friend: (points) => `Thân thiện ${numberWords(points)}`, hostile: (points) => `Thù địch ${numberWords(points)}`,
};
/** What the sign on a flag stands for. */
export const signWords = ({ kind, count }: Sign): string => SIGN_WORDS[kind](count ?? 0);

export const ALLIANCE_REASON_WORDS: Record<AllianceReason, string> = {
  friendly: 'Mức thân thiện',
  culture: 'Nền văn hóa',
  commonEnemy: 'Có kẻ thù chung',
  warOnFriend: 'Bạn đang đánh bạn của họ',
  alliedWithHated: 'Bạn liên minh với nước họ ghét',
  weak: 'Bạn yếu hơn họ nhiều',
  boon: 'Tiếng tăm của bạn',
};

export function breakQuestion(world: World, state: GameState, faction: number): string {
  const { allianceBroken, allianceBrokenOthers } = world.bundle.balance.relations;
  const name = state.factions[faction]?.name ?? '?';
  const text = `Hủy liên minh với ${name}? ${name} sẽ giảm ${-allianceBroken} thân thiện với bạn, mọi nước khác giảm ${-allianceBrokenOthers}.`;
  return [text, ...purchaseWords(world, state, { type: 'endAlliance', with: faction })].join(' ');
}

export const turnsLeftWords = (state: GameState, until: number): string => `còn ${Math.max(0, until - state.turn)} lượt`;

export function strainWords({ cutOff, surrounded, loss }: Strain): string {
  const trouble = [cutOff ? 'cô lập' : '', surrounded ? 'bao vây' : ''].filter(Boolean).join(' và ');
  return `Bị ${trouble}: mất khoảng ${percentWords(loss)} quân mỗi lượt`;
}

/** `odds` is our power over theirs, null when nobody knows. */
export const oddsWords = (odds: number | null): string =>
  (odds === null ? 'Chưa rõ quân địch nên không ước lượng được' : `Sức ta/địch khoảng ${odds.toLocaleString('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}`);

const EMPTY_TARGETS: Record<SendAction, string> = {
  attack: 'Không có tỉnh nào đi tới để đánh được.',
  move: 'Không có tỉnh nào khác của bạn hay đồng minh đi tới được.',
  bombard: 'Không có tỉnh địch nào còn tường trong tầm bắn.',
};
const PICK_TARGET: Record<SendAction, string> = {
  attack: 'Chọn một tỉnh được tô đỏ để tiến công.',
  move: 'Chọn một tỉnh hoặc vùng biển được tô xanh để di chuyển tới.',
  bombard: 'Chọn một tỉnh được tô đỏ để bắn phá tường.',
};
/** What to do next once an order is chosen. */
export const targetHint = (action: SendAction, targets: number): string => (targets > 0 ? PICK_TARGET[action] : EMPTY_TARGETS[action]);

/** Kinds of new corps. The pack names the siege engines of the era. */
export function kindName({ units, balance, campaign }: Bundle, kind: CorpsKind): string {
  if (kind === 'infantry') return 'Bộ binh';
  if (kind === 'cavalry') return 'Kỵ binh';
  const siege = units.classes.find(({ id }) => id === balance.siegeClass);
  return siege?.eras[campaign.era] ?? siege?.name ?? 'Máy phá tường';
}
/** "2.400 Quân dân, 600 Kỵ binh" */
export const unitsWords = (bundle: Bundle, units: readonly Unit[]): string => units.map((unit) => `${numberWords(unit.men)} ${unitName(bundle, unit)}`).join(', ');

/** "Miền xuôi 88%, Miền núi 12%", the largest first. */
export const cultureWords = ({ campaign }: Bundle, shares: Record<string, number>): string =>
  Object.entries(shares).sort(([, a], [, b]) => b - a).map(([id, share]) => `${campaign.cultures.find((culture) => culture.id === id)?.name ?? id} ${percentWords(share)}`).join(', ');

/** The culture most people of a province have. */
export function mainCultureWords(bundle: Bundle, shares: Record<string, number>): string {
  const [main] = Object.entries(shares).sort(([, a], [, b]) => b - a);
  return main ? cultureWords(bundle, Object.fromEntries([main])) : '?';
}

/** Foreign corps of one country: how many men, and which kinds, but not how many of each. */
export function totalWords(bundle: Bundle, corps: readonly Corps[]): string {
  const kinds = [...new Set(corps.flatMap((one) => [...one.units.map((unit) => unitName(bundle, unit)), ...(one.engines > 0 ? [kindName(bundle, 'siege')] : [])]))].sort((a, b) => a.localeCompare(b, 'vi'));
  return `${numberWords(corps.reduce((sum, one) => sum + menOf(one), 0))} quân: ${kinds.join(', ')}`;
}

/** How the player could find out who stands in a hidden province. */
export function hiddenWords({ bundle }: World, state: GameState, province: number): string {
  const tower = bundle.units.buildings.find(({ id }) => id === bundle.balance.buildings.tower)?.name.toLocaleLowerCase('vi') ?? 'công trình quan sát';
  if (isSea(state, province)) return 'Không có quân hay tỉnh nào của bạn ở gần để nhìn thấy vùng này.';
  if ((state.wall[province] ?? 0) > 0) return `Chưa rõ quân số vì có tường che. Muốn thấy thì cần ${tower} ở tỉnh kề bên của bạn, hoặc phá đổ tường.`;
  return 'Chưa rõ quân số. Muốn thấy thì bạn phải giữ một tỉnh kề bên.';
}

export const OUTCOME_WORDS = {
  won: (turn: number): string => `Bạn đã thống nhất đất nước ở lượt ${turn}.`,
  lost: (): string => 'Bạn không còn tỉnh nào.',
};

/** "Tháng 3 năm 967", or the turn in a campaign without a calendar. */
export function monthWords(calendar: Calendar | null, turn: number): string {
  if (!calendar) return TEXT.game.turn(turn);
  const { month, year } = dateOf(calendar, turn);
  return `Tháng ${month} năm ${year}`;
}
/** How the end of a game compares with history, `gap` being how many years later it came. */
export function versusWords(gap: number, outcome: 'won' | 'lost'): string {
  if (outcome === 'lost') return 'Đất nước thống nhất mà không có bạn';
  if (gap === 0) return 'Cùng năm với chính sử';
  return `${gap < 0 ? 'Sớm' : 'Chậm'} hơn chính sử ${Math.abs(gap)} năm`;
}
/** When a game ended, and what the player had won by then. */
export function endWords({ bundle, state }: Game): string[] {
  const { calendar } = bundle.campaign;
  const { turn, outcome, history, player, factions } = state;
  if (outcome === 'lost') return [`Trụ được tới ${monthWords(calendar, turn).toLowerCase()}.`];
  const months = calendar ? Math.floor(((turn - 1) * calendar.daysPerTurn) / DAYS_PER_MONTH) : 0;
  const when = calendar ? `${dateWords(dateOf(calendar, turn))}, ${months > 0 ? `sau ${months} tháng` : 'chưa đầy một tháng'}.` : `${TEXT.game.turn(turn)}.`;
  // A game from before all this was remembered does not know how its land was won.
  const { taken, joined } = history.since === 1 ? tally(state) : { taken: 0, joined: 0 };
  const gains = [taken > 0 && `đánh được ${taken} tỉnh`, joined > 0 && `thu phục ${joined} tỉnh`].filter(Boolean).join(', ');
  const allies = alliesOf(state, player).flatMap((one) => (factions[one]?.alive ? [factions[one].name] : []));
  return [`${when}${gains && ` ${gains.charAt(0).toUpperCase()}${gains.slice(1)}.`}`, ...(allies.length > 0 ? [`Đồng minh cùng bạn tới cuối: ${allies.join(', ')}.`] : [])];
}

type EventOf<T extends TurnEvent['type']> = Extract<TurnEvent, { type: T }>;
interface Teller {
  state: GameState;
  /** Name of a country inside a sentence and at its start; null stands for land nobody owns. */
  who: (faction: number | null) => string;
  Who: (faction: number | null) => string;
  at: (province: number) => string;
  building: (id: string) => string;
  /** Whether the player is one of these countries. */
  isMe: (...factions: (number | null)[]) => boolean;
  number: (corps: number) => string;
  /** Turns that count as soon when the people are restless. */
  soon: number;
}

const STOP_WORDS: Record<AnnexStop, string> = {
  money: 'không đủ tiền', cold: 'hai bên không còn đủ thân thiện', left: 'họ không còn là chư hầu của bạn', lost: 'họ đã thuộc về nước khác', cancelled: 'bạn đã hủy',
};
const LEAVING_WORDS = { strong: 'đã mạnh hơn', cold: 'bất mãn' };

const PACT_WORDS: Record<PactKind, string> = { alliance: 'liên minh', truce: 'hòa bình' };
const EVENT_WORDS: { [T in TurnEvent['type']]: (event: EventOf<T>, tell: Teller) => string | null } = {
  marched: () => null,
  clash: ({ province, winner, loser, factions, winnerLost, loserLost }, { who, Who, at, isMe }) =>
    (isMe(...factions)
      ? `${Who(winner)} thắng ${who(loser)} khi chạm trán ở ${at(province)}. ${Who(winner)} mất ${numberWords(winnerLost)} quân, ${who(loser)} mất ${numberWords(loserLost)} quân.` : null),
  assault: ({ province, attacker, factions, won, attackersLost, defendersLost, wall, joint, landed }, { Who, at, isMe }) => {
    if (!isMe(...factions)) return null;
    const byLand = won ? `đánh thắng ở ${at(province)}` : `đánh ${at(province)} nhưng chưa hạ được`;
    const bySea = won ? `đổ bộ thành công vào ${at(province)}` : `đổ bộ vào ${at(province)} nhưng chưa hạ được`;
    const result = landed ? bySea : byLand;
    const help = joint > 0 ? `, có hiệp đồng +${percentWords(joint)}` : '';
    const walls = wall > 0 ? ` Tường còn ${numberWords(wall)} máu.` : '';
    return `${Who(attacker)} ${result}${help}. Bên đánh mất ${numberWords(attackersLost)} quân, bên giữ mất ${numberWords(defendersLost)} quân.${walls}`;
  },
  bombarded: ({ province, by, holder, factions, damage, wall, share, men, own, militia }, { Who, at, isMe }) => {
    if (!isMe(...factions)) return null;
    // How many stand behind a foreign wall stays unknown, even that nobody does.
    const behind = () => {
      if (isMe(holder)) return `Trong thành mất ${numberWords(men)} quân và ${numberWords(militia)} dân binh.`;
      return own > 0 ? `Bạn mất ${numberWords(own)} quân ở đó.` : `Quân giữ thành hao khoảng ${Math.max(1, Math.round(share * 100))}%.`;
    };
    return `${Who(by)} bắn phá tường ${at(province)}: tường mất ${numberWords(damage)} máu, còn ${numberWords(wall)}. ${behind()}`;
  },
  captured: ({ province, by, from }, { who, Who, at, isMe }) => (isMe(by, from) ? `${Who(by)} chiếm được ${at(province)} của ${who(from)}.` : null),
  occupied: ({ province, by, from }, { who, Who, at, isMe }) => (isMe(by, from) ? `${Who(by)} tạm chiếm ${at(province)} của ${who(from)}.` : null),
  liberated: ({ province, owner, by }, { who, Who, at, isMe }) => {
    if (!isMe(owner, by)) return null;
    return owner === by ? `${Who(by)} lấy lại được ${at(province)}.` : `${Who(by)} lấy lại ${at(province)} cho ${who(owner)}.`;
  },
  chieftainJoined: ({ faction, by, provinces, men }, { who, Who, isMe }) =>
    // The strength of a foreign army is not news.
    `${Who(faction)} quy phục ${who(by)}, mang theo ${provinces.length} tỉnh${isMe(by) ? ` và ${numberWords(men)} quân` : ''}.`,
  merged: ({ into, faction, province }, { at, isMe, number }) => (isMe(faction) ? `Hai quân đoàn ở ${at(province)} đã gộp thành ${number(into).toLocaleLowerCase('vi')}.` : null),
  attrition: ({ corps, faction, province, lost, cutOff, surrounded }, { at, isMe, number }) => {
    const trouble = [cutOff ? 'cô lập' : '', surrounded ? 'bao vây' : ''].filter(Boolean).join(' và ');
    return isMe(faction) ? `${number(corps)} ở ${at(province)} bị ${trouble}, mất ${numberWords(lost)} quân.` : null;
  },
  deserted: ({ faction, men }, { isMe }) => (isMe(faction) ? `Phá sản: ${numberWords(men)} quân đã bỏ đi.` : null),
  indebted: ({ faction, turns, limit }, { isMe }) => (isMe(faction) ? `Kho đang âm, nợ lượt ${turns}/${limit}.` : null),
  bankrupt: ({ faction }, { isMe }) => (isMe(faction) ? 'Nước bạn đã phá sản: quân đào ngũ, các tỉnh mất ổn định.' : null),
  retreated: ({ corps, faction, from, to }, { at, isMe, number }) => (isMe(faction) ? `${number(corps)} còn quá ít lính, đã kéo máy từ ${at(from)} lùi về ${at(to)}.` : null),
  destroyed: ({ faction, province }, { at, isMe }) => (isMe(faction) ? `Một quân đoàn của bạn ở ${at(province)} đã tan rã.` : null),
  wallRepaired: ({ province }, { state, at, isMe }) => (isMe(holderOf(state, province) - 1) ? `Tường ${at(province)} đã sửa xong.` : null),
  assimilated: ({ province }, { state, at, isMe }) => (isMe((state.owner[province] ?? 0) - 1) ? `Đã đồng hóa xong ${at(province)}.` : null),
  riot: ({ province }, { state, at, isMe }) => (isMe((state.owner[province] ?? 0) - 1) ? `Bạo loạn ở ${at(province)}: tỉnh ngừng nộp thuế và không tuyển quân được.` : null),
  calmed: ({ province }, { state, at, isMe }) => (isMe((state.owner[province] ?? 0) - 1) ? `${at(province)} đã hết bạo loạn.` : null),
  seceded: ({ province, faction, from, provinces }, { state, who, at }) => {
    const others = provinces.length > 1 ? ` và ${provinces.length - 1} tỉnh khác` : '';
    return `${at(province)}${others} tách khỏi ${from.map(who).join(' và ')}, lập ${state.factions[faction]?.name ?? '?'}.`;
  },
  unrest: ({ provinces, to }, { at, soon }) => `${provinces.length} tỉnh sắp ${to === 'riot' ? 'bạo loạn' : 'ly khai'} trong ${soon} lượt tới: ${provinces.map(at).join(', ')}.`,
  built: ({ province, building, by }, { at, isMe, building: nameOf }) => (isMe(by) ? `Đã xây xong ${nameOf(building)} ở ${at(province)}.` : null),
  orderCancelled: ({ corps, faction, province }, { at, isMe, number }) => (isMe(faction) ? `${number(corps)} phải bỏ lệnh ở ${at(province)}.` : null),
  warDeclared: ({ by, on, just }, { who, Who }) => `${Who(by)} tuyên chiến với ${who(on)}${just ? '' : ' mà không có lý do chính đáng'}.`,
  joinedWar: ({ faction, by, on }, { who, Who }) => `${Who(faction)} tham chiến cùng ${who(by)} đánh ${who(on)}.`,
  callRefused: ({ faction, by, on }, { who, Who, isMe }) => (isMe(faction, by) ? `${Who(faction)} từ chối cùng ${who(by)} đánh ${who(on)}.` : null),
  // How the enemy has voted stays among them.
  council: ({ by, on, for: agreed, against, passed }, { who, Who, isMe }) => {
    if (!isMe(...agreed, ...against)) return null;
    const how = against.length > 0 ? `${listWords(against.map(Who))} chống` : 'mọi nước đều thuận';
    return `Phe ${who(by)} ${passed ? 'thuận' : 'không thuận'} hòa với ${who(on)}: ${how}.`;
  },
  leftWar: ({ faction, by, on }, { who, Who, isMe }) => (isMe(faction, by) ? `${Who(faction)} đã hòa với ${who(on)} nên thôi giúp ${who(by)}.` : null),
  // Who is resented and by how much stands in the bar; the log only tells what others did about it.
  tyranny: () => null,
  tyrannyWarning: ({ faction }, { isMe }) => (isMe(faction) ? 'Thanh Bạo ngược đã cao. Nếu đầy, các nước sẽ cùng nhau thảo phạt bạn.' : null),
  punished: ({ faction, leader, helpers }, { who, Who }) => `${Who(leader)}${helpers.length > 0 ? ` cùng ${helpers.map((one) => who(one)).join(', ')}` : ''} tuyên chiến để thảo phạt ${who(faction)}.`,
  leads: ({ faction, on }, { who, Who }) => `${Who(faction)} đứng đầu cuộc thảo phạt ${who(on)}.`,
  splitOff: ({ faction, from, on }, { who, Who }) => `${Who(faction)} không chịu hòa cùng ${who(from)}, đánh tiếp ${who(on)} một mình.`,
  called: ({ by, on }, { who, Who }) => `${Who(by)} kêu gọi bạn cùng đánh ${who(on)}.`,
  allianceEnded: ({ sides: [a, b], by }, { who, Who }) =>
    (by === null ? `Liên minh giữa ${who(a)} và ${who(b)} đã hết hạn.` : `${Who(by)} hủy liên minh với ${who(by === a ? b : a)}.`),
  effortEnded: ({ by, on, kind }, { who, Who, isMe }) => {
    if (isMe(by)) return `Bạn đã làm xong việc ${EFFORT_WORDS[kind]} với ${who(on)}.`;
    return isMe(on) ? `${Who(by)} đã thôi ${EFFORT_WORDS[kind]} với bạn.` : null;
  },
  renewed: ({ by, with: other, kind, accepted }, { who, Who, isMe }) => {
    if (accepted) return `${Who(by)} và ${who(other)} gia hạn ${PACT_WORDS[kind]}.`;
    return isMe(by, other) ? `${Who(other)} từ chối gia hạn ${PACT_WORDS[kind]} với ${who(by)}.` : null;
  },
  allied: ({ by, with: other, accepted }, { who, Who, isMe }) => {
    if (accepted) return `${Who(by)} và ${who(other)} đã liên minh.`;
    return isMe(by, other) ? `${Who(other)} từ chối liên minh với ${who(by)}.` : null;
  },
  sworn: ({ lord, vassal, isForced, left }, { who, Who, isMe }) => {
    // The words about the peace say it already.
    if (isForced && !isMe(...left)) return null;
    if (isMe(lord)) return `${Who(vassal)} nhận làm chư hầu của bạn.`;
    return `${Who(vassal)} thành chư hầu của ${who(lord)}.${isMe(...left) ? ' Liên minh với bạn chấm dứt.' : ''}`;
  },
  vassalRefused: ({ lord, by }, { Who, isMe }) => (isMe(lord) ? `${Who(by)} từ chối làm chư hầu của bạn.` : null),
  vassalRestless: ({ lord, vassal, why, left }, { Who, isMe }) => (isMe(lord) ? `${Who(vassal)} muốn bỏ bạn vì ${LEAVING_WORDS[why]}, ${turnsWords(left)}.` : null),
  vassalLeft: ({ lord, vassal, why }, { who, Who }) => {
    if (why === 'lordGone') return `${Who(vassal)} được tự do vì ${who(lord)} không còn làm nước chủ.`;
    return why === 'released' ? `${Who(lord)} thả ${who(vassal)}.` : `${Who(vassal)} bỏ ${who(lord)} vì ${LEAVING_WORDS[why]}.`;
  },
  becameEnemy: ({ faction, ours, theirs }, { who, Who }) => `${Who(faction)} thành kẻ thù của bạn vì chiến tranh giữa ${who(ours)} và ${who(theirs)}.`,
  annexStarted: ({ by, of }, { who, Who }) => `${Who(by)} bắt đầu nhập đất của ${who(of)}.`,
  annexRefused: ({ by, of }, { Who, isMe }) => (isMe(by) ? `${Who(of)} từ chối để bạn nhập đất.` : null),
  voted: ({ by, of, joined, against }, { state, who, Who, at, isMe }) => {
    // That the whole country has joined is told by itself.
    if (!state.factions[of]?.alive) return null;
    if (!isMe(by)) return joined.length > 0 ? `${Who(by)} nhập ${listWords(joined.map(at))} của ${who(of)}.` : null;
    return `Bầu cử ở ${who(of)}: ${[joined.length > 0 ? `${listWords(joined.map(at))} về với bạn` : '', against.length > 0 ? `${listWords(against.map(at))} chưa thuận` : ''].filter(Boolean).join(', ')}.`;
  },
  persuaded: ({ by, of, province, how }, { who, Who, at, isMe }) => {
    if (!isMe(by)) return `${Who(by)} nhập ${at(province)} của ${who(of)}.`;
    return `${at(province)} về với bạn vì ${how === 'paid' ? 'bạn trả thêm tiền' : 'bạn hứa xây công trình'}.`;
  },
  pledgeKept: ({ province }, { state, at, isMe }) => (isMe((state.owner[province] ?? 0) - 1) ? `Đã xây đủ những gì hứa với dân ${at(province)}.` : null),
  pledgeBroken: ({ province, by }, { at, isMe }) => (isMe(by) ? `Quá hạn mà chưa xây đủ những gì hứa với dân ${at(province)}.` : null),
  pledgeDue: ({ province, left }, { state, at, isMe }) => (isMe((state.owner[province] ?? 0) - 1) ? `Còn ${left} lượt để xây những gì đã hứa với dân ${at(province)}.` : null),
  annexStopped: ({ by, of, why }, { who, Who, isMe }) =>
    (isMe(by) ? `Việc nhập đất của ${who(of)} dừng vì ${STOP_WORDS[why]}. Tiền đã trả mất.` : `${Who(by)} thôi nhập đất của ${who(of)}.`),
  annexed: ({ by, of, provinces, men }, { who, Who, isMe }) =>
    `${Who(by)} đã nhập đất của ${who(of)}: ${provinces.length} tỉnh${isMe(by) && men > 0 ? ` và ${numberWords(men)} quân` : ''}.`,
  ceasefireOffered: ({ by, to, refused, terms }, { state, who, Who, isMe }) => {
    // Whoever helps hears what comes of it, but not what was asked.
    if (!isMe(by, to) && !(refused && isHelpedBy(state, by, to))) return null;
    if (refused) return `${Who(to)} từ chối ${terms ? 'hòa đàm phán' : 'hòa trắng'} với ${who(by)}.`;
    return `${Who(by)} ${terms ? 'muốn đàm phán hòa' : 'xin hòa trắng'} với ${who(to)}.`;
  },
  // What others pay each other stays between them.
  ceasefire: ({ sides: [a, b], payer, money, shares = [], resting = [] }, { who, Who, isMe }) => {
    const given = shares.map(({ faction, money: part }) => `${who(faction)} nhận ${numberWords(part)}`);
    const paid = isMe(a, b, ...resting) && money > 0 ? `, ${who(payer)} trả ${numberWords(money)} tiền${given.length > 0 ? `, trong đó ${listWords(given)}` : ''}` : '';
    return `${Who(a)} và ${who(b)} đã ký hòa trắng${paid}.`;
  },
  settled: (event, { who, Who, at, isMe }) => {
    const { by, with: other, money, resting = [] } = event;
    const isKnown = isMe(by, other, ...resting);
    const seen = isKnown ? money : 0;
    const { taken, given, others } = sharedOut(event);
    const parts = [shareWords(who(by), taken.map(at), seen), shareWords(who(other), given.map(at), -seen), ...others.map(({ faction, provinces, money: part }) => shareWords(who(faction), provinces.map(at), isKnown ? part : 0))].filter(Boolean).join('; ');
    return `${Who(by)} và ${who(other)} đã ký hòa${parts ? `: ${parts}` : ''}.`;
  },
  peace: ({ winner, loser, provinces, men, money, vassal, shares = [] }, { who, Who, at }) => {
    const parts = [provinces.map(at).join(', '), men > 0 ? `${numberWords(men)} quân` : '', money > 0 ? `${numberWords(money)} tiền` : '', vassal ? `${who(loser)} làm chư hầu` : ''].filter(Boolean);
    const gains = [parts.slice(0, -1).join(', '), ...parts.slice(-1)].filter(Boolean).join(' và ');
    const others = shares.map(({ faction, provinces: land, money: part, men: more = 0 }) => `; ${who(faction)} nhận ${goodsWords([...land.map(at), ...(more > 0 ? [`${numberWords(more)} quân`] : [])], part)}`).join('');
    return `${Who(winner)} thắng ${who(loser)} và ký hòa bình, ${gains ? `nhận ${gains}` : 'không đòi gì'}${others}.`;
  },
  eliminated: ({ faction }, { Who }) => `${Who(faction)} đã mất nước.`,
  gameOver: ({ outcome }) => (outcome === 'won' ? 'Bạn đã thống nhất đất nước.' : OUTCOME_WORDS.lost()),
};

/** One line of the log, or null when the player has no part in it and could not have heard of it. */
export function eventWords({ state, bundle }: Game, event: TurnEvent): string | null {
  const nameOf = (faction: number | null, me: string) => {
    if (faction === null || faction < 0) return bundle.campaign.unownedName;
    return faction === state.player ? me : (state.factions[faction]?.name ?? '?');
  };
  const isMe = (...factions: (number | null)[]) => factions.includes(state.player);
  const tell: Teller = {
    state, isMe, soon: bundle.balance.stability.warnTurns,
    who: (faction) => nameOf(faction, 'bạn'),
    Who: (faction) => nameOf(faction, 'Bạn'),
    at: (province) => placeName(bundle, province),
    building: (id) => buildingName(bundle, id),
    number: (corps) => { const found = state.corps.find(({ id }) => id === corps); return found ? `Quân đoàn ${found.number}` : 'Một quân đoàn'; },
  };
  // The table is complete, but the compiler cannot pair an event with its own entry.
  const words = EVENT_WORDS[event.type] as (event: TurnEvent, tell: Teller) => string | null;
  return words(event, tell);
}

/** The province to show for a line of the log. */
export function placeOf(state: GameState, event: TurnEvent): number | null {
  if ('province' in event) return event.province;
  if (event.type === 'marched' || event.type === 'retreated') return event.to;
  if (event.type === 'peace' || event.type === 'chieftainJoined' || event.type === 'annexed' || event.type === 'unrest') return event.provinces[0] ?? null;
  if (event.type === 'settled') return event.take[0] ?? event.give[0] ?? null;
  if (event.type === 'voted') return event.joined[0] ?? event.against[0] ?? null;
  const other = { warDeclared: 'on', joinedWar: 'faction', callRefused: 'faction', called: 'on', splitOff: 'faction', leftWar: 'on', council: 'on', effortEnded: 'on', allied: 'with', renewed: 'with', sworn: 'vassal', vassalRefused: 'by', vassalLeft: 'vassal', vassalRestless: 'vassal', annexStarted: 'of', annexRefused: 'of', annexStopped: 'of', becameEnemy: 'faction', ceasefireOffered: 'by' } as const;
  if (!(event.type in other)) return null;
  const faction = (event as unknown as Record<string, number>)[other[event.type as keyof typeof other]];
  return state.factions[faction ?? -1]?.capital ?? null;
}

/** Provinces and money that change hands; money is left out unless it is above 0. */
/** Who has got what by a peace with terms: the two main countries, and their helpers. */
function sharedOut({ take, give, helped = [], lands = [] }: Extract<TurnEvent, { type: 'settled' }>) {
  const isMain = (province: number) => !lands.some(({ provinces }) => provinces.includes(province));
  const others = [...new Set([...lands, ...helped].map(({ faction }) => faction))].map((faction) => ({
    faction, provinces: lands.find((one) => one.faction === faction)?.provinces ?? [], money: helped.find((one) => one.faction === faction)?.money ?? 0,
  }));
  return { taken: take.filter(isMain), given: give.filter(isMain), others };
}
const goodsWords = (places: readonly string[], money: number): string => listWords([...places, ...(money > 0 ? [`${numberWords(money)} tiền`] : [])]);
const shareWords = (who: string, places: readonly string[], money: number): string => {
  const goods = goodsWords(places, money);
  return goods && `${who} nhận ${goods}`;
};

// ---------- Pop-ups of what stops the time ----------

/** What the player has asked for and was refused, or null for everything else. Where the rules say how long to wait, that is told as well. */
export function refusalOf(game: Game, event: TurnEvent): string | null {
  const { player } = game.state;
  const { relations, vassals } = game.bundle.balance;
  const again = (turns: number) => `${eventWords(game, event) ?? ''} ${turns} lượt nữa mới hỏi lại được.`;
  if (event.type === 'allied') return event.by === player && !event.accepted ? again(relations.allianceRetry) : null;
  if (event.type === 'council' && !event.passed) {
    const { retry } = game.bundle.balance.council;
    return [...event.for, ...event.against].includes(player) ? `${eventWords(game, event) ?? ''} ${retry} lượt nữa mới biểu quyết lại được.` : null;
  }
  if (event.type === 'splitOff') return event.faction === player ? eventWords(game, event) : null;
  if (event.type === 'vassalRefused') return event.lord === player ? again(vassals.retry) : null;
  const isRefused = (event.type === 'ceasefireOffered' && event.refused) || event.type === 'annexRefused' || (event.type === 'renewed' && !event.accepted);
  const isMine = 'by' in event && (event.by === player || (event.type === 'ceasefireOffered' && isHelpedBy(game.state, event.by, event.to)));
  return isRefused && isMine ? eventWords(game, event) : null;
}

export interface StopFigure { name: string; value: string; isBad?: boolean }
/** At most three figures. */
/** `votes` are the provinces that have joined, each with what is known of its vote. */
/** `party` are those who punish a tyrant, or could, and `tyrant` is the country whose bar is shown. */
export interface StopText { title: string; text: string; figures: StopFigure[]; votes?: { name: string; note: string }[]; party?: { title?: string; rows: PartyRow[] }; tyrant?: number }

/** "A", "A và B", "A, B và C" */
const listWords = (names: readonly string[]): string => (names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} và ${names.at(-1)}`);
/** More names than fit are only counted. */
const fewWords = (names: readonly string[], most: number): string => (names.length > most ? `${names.slice(0, most).join(', ')} và ${names.length - most} tỉnh nữa` : names.join(', '));
const provincesWords = (count: number): string => `${count} tỉnh`;
const corpsWords = ({ number }: Corps): string => `Quân đoàn ${number}`;

/** What a pop-up says. Of other countries it tells only what the map, the log or their own panel show anyway. */
export function stopWords(game: Game, stop: Stop): StopText {
  const { state, world, bundle } = game;
  const { player, factions } = state;
  const { scene, other, events } = stop;
  const { balance } = bundle;
  const eventsOf = <T extends TurnEvent['type']>(type: T): EventOf<T>[] => events.filter((event): event is EventOf<T> => event.type === type);
  const at = (province: number) => placeName(bundle, province);
  const nameOf = (faction: number | null) => (faction === player ? 'bạn' : (factions[faction ?? -1]?.name ?? '?'));
  const them = nameOf(other);
  const provinces = provincesOf(stop);
  const places = listWords(provinces.map(at));
  const owned = state.owner.filter((owner) => owner === player + 1).length;
  const men = state.corps.filter(({ faction }) => faction === player);
  const money = factions[player]?.money ?? 0;
  const opinion = opinionOf(world, state, player, other ?? player);
  const landLeft: StopFigure = { name: 'Đất còn lại', value: provincesWords(owned) };
  const friendliness: StopFigure = { name: 'Thân thiện', value: `${opinion < 0 ? '−' : ''}${Math.abs(Math.round(opinion))}`, isBad: opinion < 0 };
  const truce = state.truces.find(({ sides }) => sides.includes(player) && other !== null && sides.includes(other));
  const truceLeft: StopFigure[] = truce ? [{ name: 'Hòa ước giữ', value: `${truce.until - state.turn} lượt` }] : [];
  const tributeOf = (vassal: number): StopFigure => ({ name: 'Cống mỗi lượt', value: `${numberWords(Math.max(0, -(world.rules.economy.incomes(world, state)[vassal]?.tribute ?? 0)))} tiền` });
  const moneyFigures = (): StopFigure[] => {
    const books = booksOf(world, state, player);
    return [
      { name: 'Thu mỗi lượt', value: `${numberWords(totalOf(books))} tiền` }, { name: 'Lương mỗi lượt', value: `${numberWords(books.wages)} tiền`, isBad: books.wages > totalOf(books) },
      { name: 'Kho', value: numberWords(money), isBad: money <= 0 },
    ];
  };

  const wordsOf: Record<SceneId, () => StopText> = {
    offer: () => {
      const { ours, theirs } = heldLand(state, other);
      const from = other ?? player;
      const terms = state.peaceOffers.find((offer) => offer.from === from)?.terms ?? null;
      const problem = terms && signProblem(game.world, state, from, player, terms);
      const wishes = terms && [
        `Họ muốn: ${goodsWords(terms.take.map(at), terms.money) || 'không gì cả'}.`, `Bạn được: ${goodsWords(terms.give.map(at), -terms.money) || 'không gì cả'}.`,
        `Đất chiếm còn lại thì trả nhau. Hòa bình ${balance.peace.truceTurns} lượt.`, ...(problem ? [`Chưa đồng ý được: ${PROBLEM_WORDS[problem]}`] : []),
      ].join(' ');
      return {
        title: terms ? `${them} muốn đàm phán hòa` : `${them} xin hòa trắng`,
        text: wishes ?? `Đồng ý thì chiến tranh kết thúc, hai bên trả lại đất đã chiếm của nhau. ${upperFirst(paymentWords(game, from))}.`,
        figures: [
          { name: 'Bạn đang chiếm của họ', value: provincesWords(theirs) }, { name: 'Họ đang chiếm của bạn', value: provincesWords(ours), isBad: ours > 0 },
          { name: 'Đã đánh nhau', value: `${state.turn - (warBetween(state, player, other ?? player)?.since ?? state.turn)} lượt` },
        ],
      };
    },
    call: () => {
      const foe = nameOf(stop.on ?? null);
      const punishment = other === null || stop.on === undefined ? undefined : punishmentOf(state, { from: other, on: stop.on });
      if (punishment && other !== null && stop.on !== undefined) {
        const [leader, tyrant] = punishment.sides;
        const members = membersOf(world, state, [leader, ...punishment.helpers[0].map(({ faction }) => faction)], tyrant, leader);
        return {
          title: `Cùng thảo phạt ${foe}?`,
          text: [
            `${foe} đánh chiếm quá nhiều nên các nước cùng nhau thảo phạt.`, 'Tham gia thì bạn được chia đất theo điểm của mình. Từ chối thì không mất gì.',
            ...purchaseWords(world, state, { type: 'answerCall', from: other, on: stop.on, accept: true }), 'Hết lượt mà chưa trả lời là từ chối.',
          ].join(' '),
          figures: [], tyrant, party: { rows: partyRows(state, members) },
        };
      }
      const isAttacked = warsOf(state, other ?? player, stop.on ?? player)[0]?.side === 1;
      const figureOf = (faction: number): StopFigure => {
        const value = opinionOf(world, state, player, faction);
        return { name: `Thân thiện với ${nameOf(faction)}`, value: `${value < 0 ? '−' : ''}${Math.abs(Math.round(value))}`, isBad: value < 0 };
      };
      return {
        title: `${them} gọi bạn cùng đánh ${foe}`,
        text: [
          `${isAttacked ? `${foe} đánh ${them}` : `${them} đang đánh ${foe}`}.`, `Tham chiến thì ${foe} và mọi nước cùng phe họ thành kẻ thù của bạn, và bạn có phần khi chia đất.`,
          ...(other === null || stop.on === undefined ? [] : purchaseWords(world, state, { type: 'answerCall', from: other, on: stop.on, accept: true })), 'Hết lượt mà chưa trả lời là từ chối.',
        ].join(' '),
        figures: [other, stop.on].flatMap((faction) => (faction === null || faction === undefined ? [] : [figureOf(faction)])),
      };
    },
    parley: () => {
      const foe = nameOf(stop.on ?? null);
      const war = warBetween(state, other ?? player, stop.on ?? player);
      const parley = state.parleys.find((one) => one.by === other && one.on === stop.on);
      const { splitAfter } = balance.council;
      const against = war?.helpers.flat().find(({ faction }) => faction === player)?.against ?? 0;
      const warning = against > 0
        ? `Bạn đã chống ${against} lần. Chống lần nữa mà phe vẫn hòa thì bạn phải đánh tiếp một mình.`
        : `Chống ${splitAfter} lần liền thì bạn tách ra đánh tiếp một mình.`;
      const terms = parley?.terms ?? null;
      const helped = (terms?.helped ?? []).reduce((sum, { money: part }) => sum + part, 0);
      const sides = terms && [[terms.take, terms.money + helped, 'được'], [terms.give, -terms.money, 'mất']] as const;
      const deal = (sides ?? []).flatMap(([land, paid, how]) => {
        const goods = goodsWords(land.map(at), paid);
        return goods ? [`Phe bạn ${how}: ${goods}.`] : [];
      });
      const mine = parley ? ownPart(game, parley) : '';
      const white = ['Hòa trắng: hai bên trả lại đất đã chiếm của nhau.', ...(mine ? [`Bạn nhận ${mine}.`] : [])];
      const offer = parley?.isAnswer ? [`${foe} ngỏ lời ${terms ? 'hòa đàm phán' : 'hòa trắng'}.`] : [];
      return {
        title: `${them} muốn kết thúc chiến tranh với ${foe}`,
        text: parley?.kind === 'demand'
          ? `${them} đã đủ điểm để ra điều kiện nên không cần biểu quyết. Bạn chọn phần của mình trước, rồi tới các nước kia. Hết lượt mà chưa chia thì game tự chia.`
          : [...offer, ...(terms ? [...deal, `Phần của bạn: ${mine || 'không gì cả'}.`, 'Đất chiếm còn lại thì trả nhau.'] : white), warning, 'Hết lượt mà chưa trả lời là đồng ý.'].join(' '),
        figures: war ? [{ name: 'Điểm của riêng bạn', value: pointWords(pointsOf(world, state, war, player)) }, { name: 'Đã đánh nhau', value: `${state.turn - war.since} lượt` }] : [],
      };
    },
    called: () => {
      const [came, stayed] = [eventsOf('joinedWar').filter(({ on }) => on !== player), eventsOf('callRefused')].map((answers) => answers.map(({ faction }) => nameOf(faction))) as [string[], string[]];
      const theirs = eventsOf('joinedWar').filter(({ on }) => on === player).map(({ faction }) => nameOf(faction));
      const asked = came.length + stayed.length;
      const { refused, retry } = balance.calls;
      const [only] = [...came, ...stayed];
      const single = came.length > 0 ? `${only} tham chiến cùng bạn` : `${only} từ chối tham chiến`;
      return {
        title: asked === 0 ? `${upperFirst(listWords(theirs))} tham chiến cùng ${them} đánh bạn` : asked > 1 ? `${came.length} trong ${asked} đồng minh tham chiến` : single,
        text: [
          ...(came.length > 0 ? [`Cùng bạn đánh ${them}: ${listWords(came)}.`] : []),
          ...(stayed.length > 0 ? [`Từ chối: ${listWords(stayed)}, giảm ${-refused} thân thiện, ${retry} lượt nữa mới gọi lại được.`] : []),
          ...(theirs.length > 0 ? [`Cùng ${them} đánh bạn: ${listWords(theirs)}.`] : []),
        ].join(' '),
        figures: [],
      };
    },
    punished: () => {
      const [event] = eventsOf('punished');
      const members = membersOf(world, state, event ? [event.leader, ...event.helpers] : [], player, event?.leader);
      const isOne = members.length < 2;
      const { peace, tyranny } = balance;
      return {
        title: isOne ? `${them} thảo phạt bạn` : `${members.length} nước cùng thảo phạt bạn`,
        text: `Thanh Bạo ngược đã đầy. ${isOne ? them : 'Liên minh'} đạt ${percentWords(tyranny?.demandAt ?? peace.demandAt)} tiến độ thì được đòi đất. Bạn đạt ${percentWords(peace.demandAt)} thì buộc được họ hòa, nhưng không đòi được gì.`,
        figures: [], party: { rows: partyRows(state, members) },
      };
    },
    tyranny: () => {
      const calm = balance.tyranny?.calm ?? 0;
      const members = membersOf(world, state, punishersOf(world, state, player), player);
      return {
        title: 'Các nước sắp cùng nhau đánh bạn',
        text: `Bạn đánh chiếm quá nhiều. Nếu thanh Bạo ngược đầy, các nước quanh bạn và cả bạn bè sẽ cùng thảo phạt. Mỗi lượt không có chiến tranh thì thanh giảm ${pointWords(calm)}.`,
        figures: [], tyrant: player, ...(members.length > 0 ? { party: { title: 'Có thể tham gia nếu thanh đầy lúc này:', rows: partyRows(state, members) } } : {}),
      };
    },
    war: () => {
      const border = borderWith(world, state, other);
      const [declared] = eventsOf('warDeclared');
      const [drawn] = eventsOf('becameEnemy');
      const reason = drawn ? `Vì chiến tranh giữa ${nameOf(drawn.ours)} và ${nameOf(drawn.theirs)}.` : `Họ ${declared?.just ? 'có' : 'không có'} lý do chính đáng.`;
      const near: StopFigure[] = [
        { name: 'Quân của bạn gần đó', value: numberWords(border.reduce((sum, province) => sum + menAt(state, province), 0)) },
        { name: 'Tỉnh giáp họ', value: fewWords(border.map(at), 2) },
      ];
      return {
        title: declared ? `${them} tuyên chiến với bạn` : `${them} thành kẻ thù của bạn`,
        text: `${reason} ${border.length > 0 ? `Hai nước giáp nhau ở ${border.length} tỉnh của bạn.` : 'Hai nước không giáp nhau.'}`,
        figures: border.length > 0 ? near : [],
      };
    },
    held: () => {
      const fights = eventsOf('assault');
      const [first] = fights;
      const wall = fights.length === 1 ? (first?.wall ?? 0) : 0;
      const lost = fights.reduce((sum, { defendersLost }) => sum + defendersLost, 0);
      return {
        title: `Bạn giữ được ${provinces.length > 1 ? provincesWords(provinces.length) : places}`, text: `${them} đánh ${places} nhưng chưa hạ được.`,
        figures: [
          { name: 'Họ mất', value: `${numberWords(fights.reduce((sum, { attackersLost }) => sum + attackersLost, 0))} quân` }, { name: 'Bạn mất', value: `${numberWords(lost)} quân`, isBad: lost > 0 },
          ...(wall > 0 ? [{ name: 'Tường còn', value: `${numberWords(wall)}/100` }] : []),
        ],
      };
    },
    lost: () => {
      const lost = eventsOf('assault').reduce((sum, { defendersLost }) => sum + defendersLost, 0);
      const occupied = provinces.filter((province) => state.owner[province] === player + 1);
      const subject = provinces.length === 1 ? 'Tỉnh' : listWords(occupied.map(at));
      const taker = retakerOf(world, state, stop)?.corps;
      return {
        title: provinces.length > 1 ? `${them} chiếm ${provincesWords(provinces.length)} của bạn` : `${them} chiếm ${places}`,
        text: occupied.length > 0
          ? `${subject} đang bị tạm chiếm: bạn không thu thuế và không tuyển quân ở đó được. Lấy lại, hoặc hòa trắng thì họ phải trả.`
          : `Bạn không còn giữ ${places}.`,
        figures: [
          ...(lost > 0 ? [{ name: 'Bạn mất', value: `${numberWords(lost)} quân`, isBad: true }] : []),
          ...(taker ? [{ name: 'Quân của bạn gần nhất', value: `${corpsWords(taker)}, ${numberWords(menOf(taker))}` }] : []),
        ],
      };
    },
    gone: () => {
      const count = events.length;
      const best = bestMuster(world, state);
      const who = count > 1 ? 'Các quân đoàn' : 'Quân đoàn';
      return {
        title: count > 1 ? `${count} quân đoàn đã tan rã` : `Một quân đoàn đã tan rã ở ${places}`,
        text: other === null
          ? `${who}${count > 1 ? ` ở ${places}` : ''} không còn đủ lính nên tan rã.`
          : `${them} đánh bại ${who.toLocaleLowerCase('vi')} ở ${places}. Số lính còn lại quá ít, hoặc không còn đường rút.`,
        figures: [
          { name: 'Quân đoàn còn lại', value: `${men.length}/${mostCorps(world, state, player)}` }, { name: 'Tổng quân', value: numberWords(men.reduce((sum, corps) => sum + menOf(corps), 0)) },
          ...(best ? [{ name: 'Tuyển được nhiều nhất', value: `${at(best.province)}, ${numberWords(best.men)}` }] : []),
        ],
      };
    },
    back: () => {
      const given = eventsOf('orderCancelled').flatMap(({ corps: id, province }) => men.filter((one) => one.id === id).map((corps) => ({ corps, province })));
      const [first] = given;
      if (!first) return { title: 'Quân đoàn phải bỏ lệnh', text: '', figures: [] };
      const isOne = given.length === 1;
      const reason = ({ corps, province }: typeof first) => {
        if (other !== null) return `${corpsWords(corps)} thua ${them} nên bỏ lệnh ở ${at(province)}.`;
        return isOne ? `Không còn làm được lệnh ở ${at(province)}.` : `${corpsWords(corps)} không còn làm được lệnh ở ${at(province)}.`;
      };
      return {
        title: `${isOne ? corpsWords(first.corps) : `${given.length} quân đoàn`} ${other === null ? 'phải bỏ lệnh' : 'phải quay về'}`,
        text: given.map(reason).join(' '),
        figures: isOne
          ? [{ name: 'Còn lại', value: `${numberWords(menOf(first.corps))} quân` }, { name: 'Đang ở', value: at(first.corps.at) }]
          : given.slice(0, 3).map(({ corps }) => ({ name: corpsWords(corps), value: `${numberWords(menOf(corps))}, ${at(corps.at)}` })),
      };
    },
    truce: () => {
      const [[made], [settled], [won]] = [eventsOf('ceasefire'), eventsOf('settled'), eventsOf('peace')];
      const figures = [friendliness, ...truceLeft];
      const asides = [
        ...eventsOf('splitOff').map(({ faction, on }) => {
          const name = upperFirst(nameOf(faction));
          if (on === player) return { title: `${name} vẫn đánh tiếp với bạn`, text: `${name} không chịu hòa nên vẫn đánh tiếp với bạn, muốn dừng thì phải hòa riêng.` };
          return { title: `${name} đánh tiếp ${nameOf(on)} một mình`, text: `${name} không chịu hòa nên đánh tiếp ${nameOf(on)} một mình, bạn không phải đánh cùng.` };
        }),
        ...eventsOf('leftWar').map(({ faction, by, on }) => {
          const name = upperFirst(nameOf(faction));
          if (faction === player) return { title: `Bạn thôi giúp ${nameOf(by)} đánh ${nameOf(on)}`, text: `Bạn đã hòa với ${nameOf(on)} nên cũng thôi giúp ${nameOf(by)} đánh họ, điểm của bạn trong cuộc chiến đó mất.` };
          return { title: `${name} thôi giúp bạn đánh ${nameOf(on)}`, text: `${name} đã hòa với ${nameOf(on)} nên thôi giúp bạn đánh họ, điểm của nước này trong cuộc chiến mất.` };
        }),
      ];
      const [aside] = asides;
      const more = asides.map(({ text }) => ` ${text}`).join('');
      if (aside && !made && !settled && !won) return { title: aside.title, text: more.trim(), figures: [] };
      const isHelper = [made, settled, won].some((event) => event?.resting?.includes(player));
      if (isHelper) {
        const [a, b] = made?.sides ?? (settled ? [settled.by, settled.with] : [won?.winner ?? null, won?.loser ?? null]);
        const share = won?.shares?.find(({ faction }) => faction === player);
        const land = [...(settled?.take ?? []), ...(settled?.give ?? [])].filter((province) => state.owner[province] === player + 1);
        const paid = [...(made?.shares ?? []), ...(settled?.helped ?? [])].find(({ faction }) => faction === player)?.money ?? share?.money ?? 0;
        const goods = goodsWords([...land, ...(share?.provinces ?? [])].map(at), paid);
        return { title: `${upperFirst(nameOf(a === other ? b : a))} và ${them} đã hòa`, text: `Cuộc chiến bạn giúp đã kết thúc. ${goods ? `Bạn nhận ${goods}. ` : ''}Đất chiếm còn lại đã trả nhau.${more}`, figures };
      }
      if (settled) {
        const isMine = settled.by === player;
        const { taken, given, others } = sharedOut(settled);
        const [got, lost] = isMine ? [taken, given] : [given, taken];
        const money = isMine ? settled.money : -settled.money;
        const parts = [shareWords('Bạn', got.map(at), money), shareWords(them, lost.map(at), -money), ...others.map(({ faction, provinces, money: part }) => shareWords(upperFirst(nameOf(faction)), provinces.map(at), part))].filter(Boolean).map((part) => `${part}. `).join('');
        return { title: `${them} ký hòa với bạn`, text: `Chiến tranh kết thúc. ${parts}Đất chiếm còn lại đã trả nhau.${more}`, figures };
      }
      // Helpers of whoever is paid have a part of it.
      const toOthers = made?.shares ?? [];
      const own = made && made.payer !== player ? [`bạn nhận ${numberWords(made.money - toOthers.reduce((sum, share) => sum + share.money, 0))}`] : [];
      const split = toOthers.length > 0 ? `: ${[...own, ...toOthers.map((share) => `${nameOf(share.faction)} nhận ${numberWords(share.money)}`)].join(', ')}` : '';
      const paid = made && made.payer !== null && made.money > 0 ? ` ${made.payer === player ? 'Bạn' : 'Họ'} đã trả ${numberWords(made.money)} tiền${split}.` : '';
      return { title: `${them} nhận hòa trắng`, text: `Chiến tranh kết thúc. Hai bên đã trả lại đất chiếm của nhau.${paid}${more}`, figures };
    },
    surrender: () => {
      const [peace] = eventsOf('peace');
      const gains = [...(peace?.provinces ?? []).map(at), ...(peace?.men ? [`${numberWords(peace.men)} quân`] : []), ...(peace?.money ? [`${numberWords(peace.money)} tiền`] : [])];
      return {
        title: 'Bạn thua và phải ký hòa ước', text: gains.length > 0 ? `${them} nhận ${listWords(gains)}.` : `${them} không đòi gì.`,
        figures: [landLeft, { name: 'Tiền còn', value: numberWords(money), isBad: money <= 0 }, ...truceLeft],
      };
    },
    apart: () => {
      const [ended] = eventsOf('allianceEnded');
      const [stopped] = eventsOf('annexStopped');
      if (!ended) return { title: `Dừng nhập đất của ${them}`, text: stopped ? (eventWords(game, stopped) ?? '') : '', figures: [friendliness, { name: 'Kho', value: numberWords(money), isBad: money <= 0 }] };
      return {
        title: `${them} hủy liên minh với bạn`, text: 'Hai bên không còn đi qua đất nhau và không còn đánh cùng nhau.',
        figures: [friendliness, { name: 'Đồng minh còn lại', value: String(alliesOf(state, player).length) }],
      };
    },
    riot: () => {
      const rising = eventsOf('riot').map(({ province }) => province);
      const soon = `trong ${balance.stability.warnTurns} lượt tới`;
      const told = eventsOf('unrest').map(({ provinces: those, to }) => (to === 'riot'
        ? { title: 'sắp bạo loạn', those, text: `${listWords(those.map(at))} sẽ bạo loạn ${soon}. Tỉnh bạo loạn ngừng nộp thuế và ngừng tuyển quân.` }
        : { title: 'sắp ly khai', those, text: `${listWords(those.map(at))} sẽ tách khỏi bạn ${soon}, nếu dân ở đó vẫn bất mãn.` }));
      const worst = told.find(({ title }) => title === 'sắp ly khai') ?? told[0];
      const countOf = (those: readonly number[]) => (those.length > 1 ? provincesWords(those.length) : listWords(those.map(at)));
      const calm = [...provinces].sort((a, b) => (state.stability[a] ?? 0) - (state.stability[b] ?? 0));
      return {
        title: rising.length > 0 ? `Bạo loạn ở ${countOf(rising)}` : `${countOf(worst?.those ?? [])} ${worst?.title ?? ''}`,
        text: told.map(({ text }) => text).join(' ') || `${places} ngừng nộp thuế và ngừng tuyển quân, tới khi dân yên trở lại.`,
        figures: [
          ...calm.slice(0, 2).map((province) => ({ name: at(province), value: `Ổn định ${stabilityWords(state.stability[province] ?? 0)}`, isBad: true })),
          { name: TEXT.country.taxes, value: TAX_NAMES[factions[player]?.taxLevel ?? 'normal'] },
        ],
      };
    },
    seceded: () => {
      const [event] = eventsOf('seceded');
      const count = event?.provinces.length ?? 0;
      return {
        title: `${at(event?.province ?? -1)}${count > 1 ? ` và ${count - 1} tỉnh khác` : ''} tách khỏi ${listWords((event?.from ?? []).map(nameOf))}`,
        text: `Dân ở đó lập nước riêng: ${them}. Đây là một nước mới, muốn lấy lại thì phải đánh hoặc thu phục.`,
        figures: [...(event?.from.length === 1 ? [{ name: 'Bạn mất', value: provincesWords(count), isBad: true }] : []), landLeft],
      };
    },
    renew: () => {
      const kind = endingWith(state, player).find((one) => one.with === other)?.kind ?? 'truce';
      const problem = renewProblem(world, state, player, other ?? player);
      const { tickets = 0 } = factions[player] ?? {};
      const [name, after, turns] = kind === 'alliance'
        ? ['Liên minh', 'hai bên không còn đi qua đất nhau và không còn đánh cùng nhau', balance.relations.allianceTurns]
        : ['Hòa bình', 'hai bên lại tuyên chiến với nhau được', balance.peace.truceTurns];
      const text = [
        hasOffered(state, other ?? player, kind) ? 'Họ muốn gia hạn.' : '', `Hết hạn thì ${after}.`, `Gia hạn được thì thêm ${turns} lượt.`, problem ? `Chưa gia hạn được: ${PROBLEM_WORDS[problem]}` : '',
      ].filter(Boolean).join(' ');
      return { title: `${name} với ${them} hết hạn sau lượt này`, text, figures: [friendliness, { name: 'Phiếu ngoại giao', value: String(tickets), isBad: tickets === 0 }] };
    },
    vote: () => {
      const [voted] = eventsOf('voted');
      const treasury: StopFigure = { name: 'Kho đang có', value: `${numberWords(money)} tiền`, isBad: money < 0 };
      // The state does not remember how many were for it, so after loading a game nobody knows. Whoever was won over later had voted against it.
      const known = new Map(game.events.concat(events).flatMap((event) => (event.type === 'voted' && event.by === player ? event.joined.map((province, i) => [province, event.percents[i]] as const) : [])));
      const votesOf = (joined: readonly number[]) => joined.map((province) => {
        const percent = known.get(province);
        return { name: at(province), note: percent === undefined ? 'đã về' : `${percentWords(percent / 100)} thuận` };
      });
      if (voted) return { title: `${provincesWords(voted.joined.length)} về với bạn`, text: `Dân các tỉnh của ${them} đã bỏ phiếu.`, figures: [landLeft], votes: votesOf(voted.joined) };
      const votes = votesOf(joinedFrom(state, other ?? -1));
      const against = state.ballots.filter(({ by, of }) => by === player && of === other).flatMap(({ open }) => open.map(({ province }) => at(province)));
      const text = `${fewWords(against, 4)} chưa thuận. Trong lượt này bạn có thể thêm tiền hoặc hứa xây công trình cho dân ở đó.`;
      return { title: `Bầu cử ở ${them}`, text, figures: [friendliness, treasury], ...(votes.length > 0 ? { votes } : {}) };
    },
    pledge: () => {
      const due = eventsOf('pledgeDue');
      const broken = eventsOf('pledgeBroken');
      const treasury: StopFigure = { name: 'Kho đang có', value: `${numberWords(money)} tiền`, isBad: money < 0 };
      const missing = due.map(({ province }) => `${missingOf(state, province).map((id) => buildingName(bundle, id).toLocaleLowerCase('vi')).join(', ')} ở ${at(province)}`);
      const dueText = due.length > 0 ? `Còn phải xây: ${missing.join('; ')}. Quá hạn thì tỉnh bạo loạn và tách ra.` : '';
      if (broken.length === 0) return { title: `Sắp hết hạn lời hứa với dân ${places}`, text: dueText, figures: [{ name: 'Còn', value: `${due[0]?.left ?? 0} lượt`, isBad: true }, treasury] };
      return { title: `Thất hứa với dân ${listWords(broken.map(({ province }) => at(province)))}`, text: ['Quá hạn mà chưa xây đủ những gì đã hứa, nên dân ở đó nổi loạn.', dueText].filter(Boolean).join(' '), figures: [landLeft] };
    },
    allied: () => {
      const until = state.alliances.find(({ sides }) => sides.includes(player) && other !== null && sides.includes(other))?.until ?? state.turn;
      return {
        title: `${them} nhận lời liên minh`, text: 'Quân hai bên đi qua đất của nhau được, và không đánh nhau trong thời gian liên minh.',
        figures: [{ name: 'Liên minh giữ', value: `${until - state.turn} lượt` }, friendliness, { name: 'Đồng minh của bạn', value: `${alliesOf(state, player).length} nước` }],
      };
    },
    sworn: () => {
      const wait = turnsToServe(world, state, other ?? -1);
      return {
        title: eventsOf('sworn').some(({ isForced }) => isForced) ? `${them} phải làm chư hầu của bạn` : `${them} nhận làm chư hầu`,
        text: 'Họ cống tiền mỗi lượt. Chư hầu chưa tính là đã thắng, phải nhập đất xong mới tính.',
        figures: [tributeOf(other ?? -1), friendliness, { name: 'Hỏi nhập đất được', value: wait > 0 ? `sau ${wait} lượt` : 'ngay' }],
      };
    },
    vassal: () => {
      const [restless] = eventsOf('vassalRestless');
      const [left] = eventsOf('vassalLeft');
      if (!restless) return { title: `${them} không còn là chư hầu của bạn`, text: left ? (eventWords(game, left) ?? '') : '', figures: [friendliness] };
      return {
        title: `${them} muốn bỏ bạn`,
        text: `${restless.why === 'cold' ? 'Họ bất mãn vì thân thiện dưới 0' : 'Họ đã mạnh hơn bạn'}. Cứ như vậy thì ${restless.left} lượt nữa họ bỏ đi.`,
        figures: [friendliness, tributeOf(restless.vassal), { name: 'Còn', value: `${restless.left} lượt`, isBad: true }],
      };
    },
    debt: () => ({
      title: 'Kho đang âm',
      text: `Kho không đủ trả lương nên nước bạn mắc nợ. Đang nợ thì không xây, không tuyển quân được. Âm ${balance.economy.debtTurns} lượt liền thì phá sản: quân đào ngũ, các tỉnh mất ổn định.`,
      figures: moneyFigures(),
    }),
    deserted: () => {
      const men = eventsOf('deserted').reduce((sum, event) => sum + event.men, 0);
      return {
        title: men > 0 ? `Phá sản: ${numberWords(men)} quân bỏ đi` : 'Nước bạn đã phá sản',
        text: `Kho đã âm quá ${balance.economy.debtTurns} lượt. Tới khi kho hết âm, mỗi lượt ${percentWords(world.rules.economy.desertion(world))} quân bỏ đi hẳn, và lượt nào nợ nhiều thêm thì các tỉnh mất ${Math.abs(balance.stability.bankrupt)} ổn định.`,
        figures: moneyFigures(),
      };
    },
  };
  return wordsOf[scene]();
}

/** How many provinces two countries have occupied of each other: `ours` belong to the player, `theirs` to the other one. */
function heldLand(s: GameState, other: number | null): { ours: number; theirs: number } {
  const war = other === null ? undefined : warBetween(s, s.player, other);
  return war && other !== null ? { ours: heldFrom(s, war, s.player).length, theirs: heldFrom(s, war, other).length } : { ours: 0, theirs: 0 };
}

const upperFirst = (words: string): string => `${words.charAt(0).toLocaleUpperCase('vi')}${words.slice(1)}`;

/** Money of terms another country has offered: above 0 the player pays it. */
function moneyMoved(money: number): string {
  if (money === 0) return '';
  return `${money > 0 ? 'bạn' : 'họ'} trả ${numberWords(Math.abs(money))} tiền`;
}

/** Who pays for a white peace between the player and another country, or nothing when nobody does. */
function paidWords({ world, state }: Game, other: number): string {
  const { payer, money, shares = [] } = compensation(world, state, state.player, other);
  const forHelpers = shares.reduce((sum, { money: part }) => sum + part, 0);
  return `${moneyMoved(payer === state.player ? money : -money)}${payer === other && forHelpers > 0 ? `, bạn nhận ${numberWords(money - forHelpers)}` : ''}`;
}
/** What the player gets in a peace its ally has thought of, or nothing. */
function ownPart({ world, state, bundle }: Game, { by, on, kind, terms, demand }: Parley): string {
  const { player } = state;
  const moneyIn = (payments: readonly Payment[] | undefined) => payments?.find(({ faction }) => faction === player)?.money ?? 0;
  if (kind === 'white') {
    const { payer, shares } = compensation(world, state, by, on);
    return payer === on ? goodsWords([], moneyIn(shares)) : '';
  }
  const share = demand?.shares?.find(({ faction }) => faction === player);
  const land = kind === 'terms' ? (terms?.take ?? []).filter((province) => receiverOf(state, province) === player) : (share?.provinces ?? []);
  return goodsWords(land.map((province) => placeName(bundle, province)), kind === 'terms' ? moneyIn(terms?.helped) : (share?.money ?? 0));
}
export const paymentWords = (game: Game, other: number): string => paidWords(game, other) || 'không ai trả tiền';

/** The button that goes on with what ends after this turn, and what it takes. */
export function renewWords({ world, state }: Game, other: number): { name: string; note: string } {
  const kind = endingWith(state, state.player).find((one) => one.with === other)?.kind ?? 'truce';
  return {
    name: kind === 'alliance' ? 'Tái liên minh' : 'Gia hạn hòa bình',
    note: hasOffered(state, other, kind) ? 'Họ muốn gia hạn, không tốn phiếu' : `1 phiếu · nhận lời ${percentWords(world.rules.relations.renewChance(world, state, state.player, other, kind))}`,
  };
}

/** What a quick action is called, and what comes of it. */
export function stopActWords(game: Game, { scene, other, on }: Stop, { id, deed }: StopAct): { name: string; note?: string } {
  const { state, world, bundle } = game;
  const them = state.factions[other ?? -1]?.name ?? '?';
  const { taxLevels, relations } = bundle.balance;
  const commands = deed.type === 'command' ? deed.commands : [];
  const [command] = commands;
  const place = 'province' in deed ? placeName(bundle, deed.province) : '';
  const corpsOf = (wanted: number) => state.corps.find((corps) => corps.id === wanted);
  const isPunishment = scene === 'call' && other !== null && on !== undefined && punishmentOf(state, { from: other, on }) !== undefined;
  switch (id) {
    case 'accept': {
      const { ours, theirs } = heldLand(state, other);
      const terms = state.peaceOffers.find((offer) => offer.from === other)?.terms ?? null;
      const [taken, given] = [terms?.take.length ?? 0, terms?.give.length ?? 0];
      const parts = [
        taken > 0 ? `mất ${provincesWords(taken)}` : '', given > 0 ? `được ${provincesWords(given)}` : '',
        ours > taken ? `lấy lại ${provincesWords(ours - taken)}` : '', theirs > given ? `trả ${provincesWords(theirs - given)}` : '',
        terms ? moneyMoved(terms.money) : paidWords(game, other ?? state.player),
      ].filter(Boolean).join(', ') || 'chiến tranh kết thúc';
      return { name: terms ? 'Đồng ý' : 'Đồng ý hòa trắng', note: upperFirst(parts) };
    }
    case 'refuse': return { name: 'Vẫn đánh', note: 'Từ chối, chiến tranh tiếp tục' };
    case 'join': return isPunishment ? { name: 'Tham gia', note: 'Không mất thân thiện với nước nào' } : { name: 'Tham chiến', note: `Đánh ${state.factions[on ?? -1]?.name ?? '?'} cùng ${them}` };
    case 'decline': return isPunishment ? { name: 'Từ chối', note: 'Không mất gì' } : { name: 'Từ chối', note: `${changeWords(bundle.balance.calls.refused)} thân thiện với ${them}` };
    case 'agree': {
      const parley = state.parleys.find((one) => one.by === other && one.on === on);
      const mine = parley ? ownPart(game, parley) : '';
      return { name: parley?.kind === 'demand' ? 'Để game tự chia' : 'Đồng ý', note: mine ? `Bạn nhận ${mine}` : 'Bạn không được chia gì' };
    }
    case 'fightOn': {
      const war = warBetween(state, other ?? state.player, on ?? state.player);
      const times = (war?.helpers.flat().find(({ faction }) => faction === state.player)?.against ?? 0) + 1;
      return { name: 'Đánh tiếp', note: times < bundle.balance.council.splitAfter ? `Bỏ phiếu chống, lần ${times}` : `Chống lần ${times}: phe hòa thì bạn đánh một mình` };
    }
    case 'divide': return { name: 'Chia đất', note: 'Mở bàn hòa' };
    case 'goTo': return { name: `Tới ${place}` };
    case 'buildPledge': {
      const names = commands.flatMap((one) => (one.type === 'build' ? [`${buildingName(bundle, one.building)} ở ${placeName(bundle, one.province)}`] : []));
      return { name: 'Xây ngay', note: names.join(', ') };
    }
    case 'goToBorder': return { name: 'Tới biên giới', note: `Đưa bản đồ tới ${place}` };
    case 'guardBorder': return { name: 'Phòng thủ biên giới', note: `${commands.length} quân đoàn ở đó` };
    case 'repair': {
      const cost = commands.reduce((sum, one) => sum + ('province' in one ? repairStep(world, state, one.province).cost : 0), 0);
      return { name: 'Sửa tường', note: `${commands.length > 1 ? `Ở ${provincesWords(commands.length)}, ` : ''}${numberWords(cost)} tiền mỗi lượt` };
    }
    case 'retake': {
      const corps = command?.type === 'order' ? corpsOf(command.corps) : undefined;
      const to = command?.type === 'order' && command.order.type === 'attack' ? placeName(bundle, command.order.to) : '?';
      return { name: 'Đánh lấy lại', ...(corps ? { note: `${corpsWords(corps)} tiến công ${to}` } : {}) };
    }
    case 'giveIn': return { name: 'Nhường đất, trả tiền', note: 'Càng nhường càng dễ nhận' };
    case 'seeField': return { name: 'Xem chiến trường', note: `Đưa bản đồ tới ${place}` };
    case 'renew': return renewWords(game, other ?? state.player);
    case 'propose': return { name: 'Xin hòa trắng', note: `Khả năng họ nhận: ${percentWords(world.rules.peace.ceasefireChance(world, state, state.player, other ?? state.player))}, ${paymentWords(game, other ?? state.player)}` };
    case 'raise': return { name: `Tuyển quân ở ${place}` };
    case 'army': return { name: 'Xem quân của bạn', ...(scene === 'deserted' || scene === 'debt' ? { note: 'Để giải tán bớt' } : {}) };
    case 'reorder': {
      const corps = deed.type === 'corps' ? corpsOf(deed.corps) : undefined;
      return { name: 'Ra lệnh khác', ...(corps ? { note: `Chọn ${corpsWords(corps).toLocaleLowerCase('vi')}` } : {}) };
    }
    case 'improve': return { name: 'Cải thiện quan hệ', note: lordOf(state, other ?? -1) === state.player ? `Thân thiện ${changeWords(relations.improve)} mỗi lượt` : `Với ${them}` };
    case 'seeCountry': return { name: 'Xem nước này' };
    case 'seeOwn': return { name: 'Xem quốc gia' };
    case 'lowerTax': {
      const level = command?.type === 'setTax' ? command.level : 'low';
      return { name: `Giảm thuế xuống ${TAX_NAMES[level]}`, note: `Ổn định ${changeWords(taxLevels[level].stability)} mỗi lượt` };
    }
    case 'tax': return { name: 'Chỉnh thuế' };
  }
}

/** What is printed on a key, by its place on the keyboard. */
export const keyWords = (code: string): string => (code === 'Space' ? 'Phím cách' : (KEY_SIGNS[code] ?? code.replace(/^(Key|Digit)/, '')));

export const SHORTCUT_WORDS: Record<ShortcutId, string> = {
  pause: 'Chạy, dừng thời gian', faster: 'Nhanh hơn', slower: 'Chậm hơn', endTurn: 'Hết lượt',
  attack: 'Tiến công', move: 'Di chuyển', defend: 'Phòng thủ', bombard: 'Bắn phá tường', merge: 'Gộp', split: 'Tách đôi', clear: 'Hủy lệnh',
  men: 'Tuyển quân, tuyển thêm', build: 'Dựng công trình', nextIdle: 'Quân đoàn kế tiếp chưa có lệnh',
  mapCountries: 'Bản đồ đất nước', mapRelations: 'Bản đồ ngoại giao', mapRecruits: 'Bản đồ lính tuyển được', mapStability: 'Bản đồ ổn định',
  army: 'Quân của bạn', wars: 'Lần lượt các cuộc chiến', log: 'Nhật ký', country: 'Trang quốc gia',
  zoomIn: 'Phóng to', zoomOut: 'Thu nhỏ', home: 'Về vùng chính',
};

/** What is written over a battle on the map. */
export const BATTLE_WORDS: BattleWords = { lost: (men) => `−${numberWords(men)}`, wall: (damage) => `Tường −${Math.round(damage)}`, breach: 'Vỡ thành!' };

/** Kinds of pop-ups, as they are chosen in the settings. */
export const STOP_NAMES: Record<OptionalScene, string> = {
  war: 'Bị tuyên chiến, có kẻ thù mới', punished: 'Bị các nước cùng thảo phạt', tyranny: 'Sắp bị thảo phạt', lost: 'Mất tỉnh', held: 'Giữ được đất', riot: 'Sắp hoặc đang bạo loạn', seceded: 'Tỉnh ly khai', gone: 'Mất quân đoàn', back: 'Quân phải bỏ lệnh',
  debt: 'Kho bị âm', deserted: 'Phá sản', truce: 'Hòa bình', surrender: 'Ký hòa ước thua', apart: 'Bị hủy liên minh, nhập đất hỏng', renew: 'Liên minh, hòa bình sắp hết hạn', vassal: 'Chư hầu muốn bỏ hoặc đã bỏ', sworn: 'Có chư hầu mới', allied: 'Có đồng minh mới', called: 'Đồng minh trả lời lời gọi tham chiến', pledge: 'Lời hứa xây công trình sắp hết hạn, hoặc đã vỡ',
};

/** Fixed labels, by the part of the interface they stand in. */
export const TEXT = {
  cancel: 'Thôi',
  close: 'Đóng',
  back: 'Quay lại',
  keyTip: (key: string) => (key.length > 1 ? key : `Phím ${key}`),
  menu: {
    loading: 'Đang đọc các gói…', empty: 'Chưa có chiến dịch nào trong thư mục packs/campaigns.', campaigns: 'Chiến dịch',
    credit: 'Biểu tượng: game-icons.net, của Lorc, Delapouite, HeavenlyDog, Willdabeast, sbed và Carl Olsen, giấy phép CC BY 3.0.',
    resume: (turn: number) => `Chơi tiếp, lượt ${turn}`, start: 'Ván mới', packIssues: 'Gói bị lỗi',
    ways: { campaign: 'Theo chiến dịch', founded: 'Lập quốc' }, about: { campaign: 'Chọn một sứ quân có thật', founded: 'Dựng nước của riêng bạn trên bản đồ này' },
    at: (name: string, turn: number) => `${name}, lượt ${turn}`, goOn: 'Chơi tiếp', resumeFounded: (turn: number) => `Chơi tiếp Lập quốc, lượt ${turn}`,
    more: (count: number) => `Và ${count} mục nữa.`,
  },
  setup: {
    who: 'Bạn là ai?', seat: (capital: string, provinces: number) => `${capital}, ${provinces} tỉnh`, difficulty: 'Độ khó',
    start: 'Bắt đầu', tell: 'Kể chuyện đời tôi', random: 'Ngẫu nhiên hết', back: 'Về menu', startAnew: 'Bắt đầu ván mới', replace: 'Bỏ ván cũ, bắt đầu',
    beginning: (level: string) => `Khởi đầu: ${level}`, measured: 'Đo bằng máy tự chơi.',
  },
  found: {
    name: 'Lập quốc', steps: ['Chọn đất', 'Cờ và tên', 'Thân thế'], map: 'Bản đồ', next: 'Tiếp',
    choose: 'Chọn nơi dựng nước', chooseNote: 'Bấm vào đất trống để dựng nước mới, hoặc bấm vào đất của một sứ quân để thay họ.',
    at: (province: string) => `Dựng nước ở ${province}`, replace: (lord: string) => `Thay ${lord}`,
    takes: (lord: string) => `Bạn nhận nguyên đất, quân và công trình. ${lord} không còn trong ván.`,
    capital: 'Kinh đô', land: 'Đất', people: 'Dân', has: 'Kinh đô có', nothing: 'chưa có gì', provinces: (count: number, names: readonly string[] = []) => `${count} tỉnh${names.length > 0 ? `: ${names.join(', ')}` : ''}`,
    near: (most: number) => `Đất liền kề, thêm tối đa ${most}`, alone: 'Quanh đây không còn đất trống.', peopleOf: (count: number) => `${numberWords(count)} dân`,
    others: 'Khi vào ván, hào trưởng sẽ giữ một phần đất trống còn lại.',
    key: { free: 'Đất trống', owned: 'Đất có chủ', may: 'Thêm được' }, freeLand: (name: string) => `${name}, đất trống`, ownedLand: (name: string, lord: string) => `${name}, đất của ${lord}`,
    country: 'Tên nước', countryNote: 'Hiện trên bản đồ và trong tin tức.', king: 'Tên vua', kingNote: 'Hiện ở trang nước mình và lúc kết thúc.', unnamed: '…', kingOf: (king: string) => `Vua ${king}`,
    color: 'Màu nước, cũng là màu trên bản đồ', design: 'Kiểu cờ', second: 'Màu thứ hai', emblem: 'Biểu tượng', none: 'Không', ink: 'Màu biểu tượng',
    paint: (what: string, color: string) => `${what} ${color}`, invented: 'Các chuyện này là hư cấu.',
  },
  settings: {
    name: 'Cài đặt', sound: 'Âm thanh', hasSound: 'Bật tiếng', scroll: 'Cuộn trên bản đồ', scrollHelp: 'Nếu game nhận nhầm thiết bị, hãy chọn ở đây.',
    devices: { auto: 'Tự nhận', touchpad: 'Touchpad: hai ngón để di chuyển', mouse: 'Chuột: lăn để phóng to, thu nhỏ' },
    stops: 'Dừng khi', stopsHelp: 'Việc không chọn thì ngày vẫn chạy, tin nằm trong Nhật ký.', allStops: 'Dừng khi có mọi việc', offer: 'Đề nghị hòa (luôn dừng)', vote: 'Kết quả bầu cử (luôn dừng)', keys: 'Phím tắt',
    help: 'Bấm vào một phím để đổi. Trong ván, giữ Cmd (Windows: Ctrl) để xem phím.', press: 'Nhấn phím…', reset: 'Về mặc định',
    swapped: (name: string) => `Đã đổi chỗ với ${name}.`,
    groups: { time: 'Thời gian', orders: 'Quân đang chọn', raise: 'Tuyển quân, xây dựng', lists: 'Mở bảng', map: 'Bản đồ' },
    problems: {
      fixed: 'Phím này luôn dùng cho việc khác, hãy chọn phím khác.', system: 'Cmd cùng phím này là lệnh của hệ thống, hãy chọn phím khác.', unknown: 'Chỉ dùng được chữ, số, dấu và phím cách.',
    },
  },
  story: { invented: 'Chuyện không có dấu * là hư cấu.', next: 'Tiếp', help: 'Chọn giúp tôi', rest: 'Ngẫu nhiên phần còn lại', life: 'Thân thế' },
  map: {
    small: 'Bản đồ nhỏ', modes: 'Kiểu bản đồ', modeNames: { countries: 'Đất nước', relations: 'Ngoại giao', recruits: 'Lính tuyển được', stability: 'Ổn định' } satisfies Record<MapMode, string>,
    legend: { relations: ['ghét', 'thân thiện'], recruits: ['ít lính', 'nhiều lính'], stability: ['bạo loạn', 'yên ổn'] } satisfies Record<Exclude<MapMode, 'countries'>, [string, string]>,
    missing: (names: string[]) => `Không vẽ được ảnh: ${names.join(', ')}`,
    exit: 'Chọn chiến dịch', whole: 'Toàn bản đồ', home: 'Về vùng chính', province: 'Vào tỉnh', zoomOut: 'Thu nhỏ', zoomIn: 'Phóng to',
  },
  game: {
    turn: (turn: number) => `Lượt ${turn}`, endTurn: 'Hết lượt', ending: 'Đang tính…', turnFailed: 'Lượt này không tính được. Ván chưa thay đổi, bạn thử lại nhé.',
    unsaved: 'Chưa lưu được ván này. Hãy kiểm tra ổ đĩa còn chỗ trống không; game sẽ thử lại sau lệnh hoặc lượt kế tiếp.',
    menu: 'Menu', saved: 'Ván được tự lưu',
    controls: [
      ['Bấm', 'chọn tỉnh hoặc quân đoàn'], ['Kéo chuột', 'chọn nhiều quân đoàn'], ['Cmd hoặc Ctrl + bấm', 'thêm, bớt quân đoàn'], ['Bấm chuột phải hoặc Esc', 'quay lại một bước'],
      ['Mũi tên', 'di chuyển bản đồ'], ['Touchpad', 'hai ngón để di chuyển, chụm hoặc đẩy để thu nhỏ, phóng to'], ['Chuột', 'lăn để phóng to, thu nhỏ, giữ nút cuộn rồi kéo để di chuyển'],
    ] as [string, string][],
    provinces: 'Số tỉnh', people: 'Dân', men: 'Tổng quân', corps: 'Số quân đoàn', money: 'Tiền', tickets: 'Phiếu ngoại giao',
    listNames: { army: 'Quân của bạn', log: 'Nhật ký' }, lists: 'Danh sách',
    idle: (count: number) => (count > 0 ? `Quân của bạn, ${count} quân đoàn chưa có lệnh` : 'Quân của bạn'),
    leaving: 'Rời ván chưa lưu', leavingQuestion: 'Vẫn chưa lưu được ván này. Rời đi thì mất những gì đã chơi từ lần lưu cuối.', leave: 'Vẫn rời đi', stay: 'Ở lại',
    over: 'Kết thúc ván', won: 'Thống nhất', lost: 'Thất bại',
  },
  ending: { skip: 'Bỏ qua', again: 'Xem lại', map: 'Xem bản đồ', page: 'Trang kết', history: 'Trong sử', begin: 'Bắt đầu', theirs: 'Chính sử', both: 'Chính sử và bạn', own: { won: 'Bạn thống nhất', lost: 'Bạn mất nước' } },
  log: {
    name: 'Nhật ký', note: '5 lượt gần nhất', empty: 'Không có gì đáng kể.',
    notSaved: 'Nhật ký không được lưu cùng ván, nên không xem lại được những gì xảy ra trước khi mở ván.',
  },
  corps: {
    name: 'Quân đoàn', number: (number: number) => `Quân đoàn ${number}`, of: (number: number, country: string) => `Quân đoàn ${number} của ${country}`,
    place: (province: string) => `Đóng ở ${province}`, foreignPlace: (country: string, province: string) => `Quân của ${country}, đóng ở ${province}`,
    zone: (zone: string) => `Đang ở ${zone}`, foreignZone: (country: string, zone: string) => `Quân của ${country}, đang ở ${zone}`, card: (number: number) => `QĐ${number}`, cardOf: (number: number, men: string) => `Quân đoàn ${number}, ${men} quân`, at: (number: number, province: string) => `Quân đoàn ${number}, ${province}`,
    men: 'Quân số', rank: 'Cấp bậc', wins: 'Kinh nghiệm', winsNote: 'Mỗi trận thắng được từ 1 điểm, trận ngang sức được nhiều hơn. Tính trung bình theo số quân, nên lính mới vào sẽ làm giảm.', working: (working: number, all: number) => `${working}/${all} máy đủ lính để bắn`, recovering: (men: string, upTo: string) => `Hồi ${men} quân mỗi lượt, tới ${upTo}.`, notRecovering: 'Quân bị thương chỉ hồi trên đất mình, khi không bị đánh.', speed: 'Tốc độ', wage: 'Lương mỗi lượt', perTurn: (provinces: number) => `${provinces} tỉnh/lượt`, zonePerTurn: '1 vùng/lượt', resting: 'Nghỉ lượt này để chỉnh đốn sau trận đánh.',
    reinforce: 'Tuyển thêm', reinforceNote: (men: string) => `Còn thiếu ${men} lính so với lúc mới lập`,
    own: 'Quân của bạn', count: (count: number, most: number) => `${count}/${most} quân đoàn`, none: 'Bạn không còn quân đoàn nào.',
  },
  orders: {
    name: 'Lệnh', 
    apart: 'Gộp và tách đôi chỉ dùng được khi các quân đoàn đứng cùng một tỉnh.',
    attack: 'Tiến công', move: 'Di chuyển', bombard: 'Bắn phá tường', defend: 'Phòng thủ', merge: 'Gộp', split: 'Tách đôi', clear: 'Hủy lệnh',
    engines: (name: string) => `Quân đoàn có ${name.toLocaleLowerCase('vi')} chỉ bắn phá tường, không tiến công.`,
    mergeEngines: (name: string) => `Sau khi gộp, cả quân đoàn có ${name.toLocaleLowerCase('vi')} nên không tiến công được nữa.`,
    fewMen: (men: string) => `Phải có ít nhất ${men} lính mới đánh chiếm được tỉnh.`,
    disband: 'Giải tán', disbandNote: 'Lính về quê làm dân, không phải trả lương nữa',
    noOrders: 'Chưa có lệnh nào để hủy.', defending: 'Đang phòng thủ rồi.',
    noMates: 'Không có quân đoàn nào khác của bạn ở tỉnh này để gộp.', mergeNote: 'Mất 1 lượt, trong lượt đó cả hai cùng phòng thủ.', mergeInto: (number: number) => `Gộp vào quân đoàn ${number}`,
  },
  group: {
    name: 'Các quân đoàn đang chọn', title: (count: number) => `${count} quân đoàn`, total: (men: string) => `Tổng ${men} quân`,
  },
  sea: { name: 'Vùng biển', note: 'Vùng biển, ai cũng vào được', troops: 'Quân trong vùng', sail: 'Đi đường biển' },
  province: {
    name: 'Tỉnh', modern: 'Nay thuộc', seatOf: (country: string) => `Căn cứ của ${country}`, heldBy: (country: string) => `Đang bị ${country} tạm chiếm`, showCountry: (country: string) => `Xem nước ${country}`,
    people: 'Dân', cultures: 'Văn hóa', recruits: 'Tuyển được', income: 'Thu mỗi lượt', growth: 'Dân tăng', stability: 'Ổn định', rioting: 'Đang bạo loạn: tỉnh ngừng nộp thuế và không tuyển quân được.', terrain: 'Địa hình', wall: 'Máu tường', repair: 'Sửa tường', stopRepair: 'Ngừng sửa', troops: 'Quân trong tỉnh',
    repairNote: ({ points, cost }: { points: number; cost: number }) => `${numberWords(cost)} tiền mỗi lượt, ${numberWords(points)} máu`, repairPaused: (cost: number) => `Tạm dừng: cần ${numberWords(cost)} tiền.`,
    raise: 'Tuyển quân', raiseHint: (province: string, men: string) => `${province}, còn tuyển được ${men} người`, men: 'Số lính', menSlider: 'Kéo để chọn số lính', raiseNote: (money: string) => `Mỗi lần tuyển thành một quân đoàn mới. Kho có ${money} tiền.`, price: (money: string) => `${money} tiền`, noRaise: 'Đất tạm chiếm chưa tuyển quân được.',
    withEngines: (units: string, engines: number, name: string) => `${units}, ${engines} ${name.toLocaleLowerCase('vi')}`,
    perEngine: (men: string) => `Cần ít nhất ${men} lính cho một máy.`, buildings: 'Công trình', noBuildings: 'Chưa xây gì.', hiddenTown: 'Chưa biết trong thành có gì.', buildingHint: 'Rê chuột vào một công trình để xem tác dụng.', aboutBuilding: (name: string, note: string) => `${name}: ${note}`, addBuilding: 'Dựng công trình', buildNote: (province: string, money: string) => `${province}. Kho có ${money} tiền.`, build: (name: string) => `Dựng ${name}`,
    garrison: (men: string) => `${men} người dân giữ đất`, noCorps: 'Không có quân đoàn nào.',
  },
  calm: {
    name: 'Ổn định', now: 'Hiện tại', step: 'Mỗi lượt', why: 'Vì sao tăng, giảm', steady: 'Không có gì làm ổn định thay đổi.', taxes: 'Thuế',
    guarded: (gain: number) => `Đủ quân đóng giữ: ${changeWords(gain)} mỗi lượt.`, unguarded: (men: number, gain: number) => `Thêm ${numberWords(men)} lính của bạn đóng ở đây thì được ${changeWords(gain)} mỗi lượt.`,
    assimilate: 'Đồng hóa', stop: 'Dừng đồng hóa', price: (cost: string, turns: number) => `${cost} tiền mỗi lượt, trong ${turns} lượt`, going: (cost: string, left: string) => `${cost} tiền mỗi lượt, ${left}`,
    meanwhile: (isGoing: boolean, perTurn: number) => `${isGoing ? 'Đang' : 'Trong lúc'} đồng hóa: ${changeWords(perTurn)} mỗi lượt. Xong thì hết bị trừ vì khác văn hóa.`, same: 'Dân ở đây cùng văn hóa, không cần đồng hóa.',
  },
  works: {
    name: 'Xây dựng', busy: (count: number) => (count > 0 ? `${count} đang xây` : 'Chưa xây gì'), note: (money: string) => `Kho có ${money} tiền.`,
    missing: (count: number, busy: number) => [count > 0 ? `Còn ${count} tỉnh chưa có` : 'Không còn tỉnh nào thiếu', ...(busy > 0 ? [`${busy} tỉnh đang xây`] : [])].join(', '),
    everywhere: 'Mọi tỉnh của bạn đều đã có.', all: 'Xây ở tất cả', nowhere: 'Lúc này không tỉnh nào xây được.', noCoast: 'Nước bạn không có tỉnh giáp biển', people: (people: string) => `${people} dân`,
    building: (left: string) => `Đang xây, ${left}. Bấm để hủy.`, cancel: 'Hủy xây', keep: 'Xây tiếp', cancelNote: 'Nhận lại tiền của những lượt chưa xây',
  },
  cultures: {
    name: 'Văn hóa', note: 'Bấm tên tỉnh để đồng hóa, bấm lại để dừng', foreign: (count: number) => (count > 0 ? `${count} tỉnh lạ` : 'Không có tỉnh lạ'),
    all: 'Đồng hóa mọi tỉnh lạ', none: 'Không còn tỉnh nào đáng đồng hóa mà chưa làm.', stability: (stability: string) => `Ổn định ${stability}`,
    going: (left: string) => `Đang đồng hóa, ${left}.`, cost: (cost: string) => `Tốn ${cost} tiền mỗi lượt`, show: (province: string) => `Đưa bản đồ tới ${province}`,
  },
  country: {
    standing: 'Thứ hạng', standingNote: 'Xếp theo số tỉnh và công trình, trong các sứ quân còn lại', taxes: 'Thuế', taxNote: (turns: number) => `Một mức cho cả nước, mỗi mức giữ ít nhất ${turns} lượt`, taxWait: (turns: number) => `Đổi được sau ${turns} lượt nữa`,
    autoRepair: 'Tự sửa khi tường sập', autoRepairNote: 'Tốn tiền theo số máu sửa được',
    name: 'Nước', seat: (province: string) => `Căn cứ ở ${province}`, provinces: 'Số tỉnh', culture: 'Văn hóa',
    opinion: 'Thân thiện với bạn', opinionOf: (value: number, label: string) => `${value}, ${label}`, hatred: 'Thù ghét', friend: 'Bạn bè', ally: 'Có thể liên minh',
    acting: (kind: Effort['kind'], left: string) => `Đang ${EFFORT_WORDS[kind]}, ${left}.`, stop: 'Dừng',
    improve: 'Cải thiện', provoke: 'Gây thù', effortNote: (perTurn: number, turns: number) => `${perTurn > 0 ? '+' : ''}${perTurn} mỗi lượt, trong ${turns} lượt`,
    war: 'Tuyên chiến', justWar: 'Cuộc chiến hợp lý', unjustWar: 'Cuộc chiến vô lý', offer: 'Liên minh', offerNote: (chance: string) => `Nhận lời ${chance}`,
    tribute: (perTurn: number) => `Chư hầu của bạn, cống ${numberWords(perTurn)} tiền mỗi lượt.`,
    askVassal: 'Mời làm chư hầu', releaseVassal: 'Thả chư hầu', releaseNote: 'Mất lòng cả họ lẫn các nước khác',
    annex: 'Nhập đất', annexNote: (total: number, turns: number, perTurn: number) => `Tổng ${numberWords(total)} tiền, ${turns} lượt, mỗi lượt ${numberWords(perTurn)}`, stopAnnex: 'Dừng nhập đất', stopNote: 'Tiền đã trả sẽ mất',
    leave: 'Hủy liên minh', leaveNote: 'Mất lòng cả đồng minh lẫn các nước khác',
    ceasefire: 'Hòa trắng', ceasefireNote: (chance: string, payment: string) => `Nhận lời ${chance} · ${payment}`,
    demand: 'Ra điều kiện', demandNote: 'Đòi đất, quân và tiền', terms: 'Hòa đàm phán', termsNote: (share: string) => `Đổi đất và tiền. Từ ${share} thì ra điều kiện`, reasons: 'Họ nghĩ gì về liên minh',
  },
  pacts: { war: 'Chiến tranh', bound: 'Đồng minh', doing: 'Đang hành động', standing: 'Trạng thái' } satisfies Record<SectionId, string>,
  annex: {
    name: 'Chọn tỉnh để nhập', title: (country: string) => `Nhập đất của ${country}`, how: 'Chọn các tỉnh muốn nhập. Trả đủ tiền thì từng tỉnh bỏ phiếu, trên 50% mới về với bạn. Bấm tỷ lệ để xem vì sao.',
    capital: 'Kinh đô', price: (money: string) => `${money} tiền`, reasonsOf: (province: string, percent: string) => `${province} thuận ${percent}`, none: 'Chưa chọn tỉnh nào.', noRefund: (least: number) => `Tiền không hoàn, kể cả khi tỉnh không thuận. Giữa chừng thiếu tiền, hoặc thân thiện tụt dưới ${least}, thì việc nhập dừng và tiền đã trả mất.`, ask: 'Hỏi nhập đất',
  },
  ballot: {
    name: 'Các tỉnh chưa thuận', against: (percent: string) => `mới ${percent} thuận`, otherwise: (turns: number) => `Không chọn thì tỉnh ở lại với chư hầu, ${turns} lượt sau mới bầu lại được, giá giữ như cũ.`,
  },
  wars: {
    name: 'Chiến tranh của bạn', with: (country: string) => `Chiến tranh với ${country}`, front: (country: string, ours: string, theirs: string) => `${country}: bạn ${ours}, họ ${theirs}`,
    ours: 'Tiến độ của bạn', theirs: 'Tiến độ của họ', enough: 'Đủ để ra điều kiện', see: 'Xem nước này', tickets: (left: number) => `Mỗi lần xin hòa tốn 1 phiếu. Bạn còn ${left} phiếu.`,
    helped: (leader: string, country: string) => `Cuộc chiến của ${leader} với ${country}`, leader: (leader: string) => `${leader} quyết việc hòa. Bạn được hỏi ý trước.`, points: (points: string) => `Điểm của riêng bạn: ${points}`,
    weary: (now: string, after: number, step: string) => `Chiến tranh kéo dài: đã cộng ${now} cho mỗi bên. Sau ${after} lượt đầu, mỗi lượt cộng ${step}.`,
  },
  tyranny: {
    name: 'Bạo ngược', grows: 'Bạo ngược của bạn sẽ tăng', of: (country: string) => `Bạo ngược của ${country}`, resented: 'Láng giềng ghét dần', warned: 'Sắp bị thảo phạt', gain: (now: string, then: string, by: string) => `${now} → ${then} (+${by})`,
    about: (at: number) => `Từ ${at}% thì các nước quanh họ và bạn bè của họ cùng thảo phạt.`, aboutOwn: (at: number, calm: string) => `Từ ${at}% thì các nước cùng thảo phạt bạn. Mỗi lượt không có chiến tranh giảm ${calm}.`,
    free: 'Đất lấy khi thảo phạt không làm tăng Bạo ngược.', kind: 'Thảo phạt', alliance: 'Liên minh thảo phạt', theirs: 'Tiến độ của liên minh', ours: 'Tiến độ của phe bạn', needs: (now: string, goal: string) => `${now}, cần ${goal}`, side: 'Liên minh', withYou: 'Liên minh và bạn',
    led: (leader: string, others: number) => (others > 0 ? `${leader} đứng đầu, cùng ${others} nước` : `${leader} đứng đầu`), against: (country: string) => `Cùng thảo phạt ${country}`, ledBy: (leader: string) => `Cuộc thảo phạt do ${leader} đứng đầu`,
    goals: (most: string, least: string) => `Liên minh đủ ${least} thì được đòi đất, tiền. Bạn đủ ${most} thì buộc được họ hòa, không phải trả gì.`, goalsOf: (country: string, most: string, least: string) => `Phe bạn đủ ${least} thì được đòi đất, tiền. ${country} đủ ${most} thì buộc được phe bạn hòa.`,
    giveIn: 'Xin hàng', giveInNote: 'Nhường đất, trả tiền', title: 'Xin hòa với liên minh', how: 'Bạn đang bị thảo phạt nên không đòi được gì, chỉ nhường đất hoặc trả tiền. Đất không nhường thì trả nhau hết.', giving: 'Đang đưa',
    truce: (turns: number, left: number) => `Ký xong thì hòa bình ${turns} lượt với cả liên minh, Bạo ngược còn ${left}%. Mất 1 phiếu, kể cả khi họ từ chối.`,
  },
  calls: {
    name: 'Kêu gọi đồng minh', strength: (points: number) => `sức ${points}`, vassal: 'chư hầu, luôn theo bạn', chance: (country: string, percent: string) => `${country}: ${percent} nhận lời`, send: 'Gửi lời kêu gọi',
    refused: (points: number, turns: number) => `Ai từ chối thì giảm ${points} thân thiện, ${turns} lượt sau mới gọi lại được.`,
    odds: (ours: string, ourPoints: number, theirs: string, theirPoints: number) => `Sức hai phe: ${ours} ${ourPoints}, ${theirs} ${theirPoints}`, you: 'Bạn',
  },
  time: { name: 'Thời gian', run: 'Chạy', stop: 'Dừng', speed: (speed: number) => `x${speed}` },
  stops: {
    you: 'Bạn', vassal: 'Chư hầu của bạn', count: (at: number, count: number) => `Việc ${at} trong ${count}`, aside: 'Để đó, xem bản đồ', next: 'Xem việc tiếp theo', stay: 'Đóng, vẫn dừng', run: 'Đóng và chạy tiếp',
    unanswered: 'Chưa trả lời. Hết lượt này là từ chối', agreed: 'Chưa trả lời. Hết lượt này là đồng ý', left: (count: number) => `Còn ${count} việc chưa xem`,
  },
  council: {
    name: 'Phe bạn biểu quyết', you: 'Bạn', weight: (share: string) => `${share} số phiếu`, against: (times: number) => `đã chống ${times} lần`, chance: (percent: string) => `${percent} thuận`, agrees: 'thuận', asked: 'chờ bạn',
    how: (share: string, times: number) => `Trên ${share} số phiếu thuận thì hòa được. Ai chống ${times} lần liền thì tách ra đánh tiếp một mình.`, wait: (turns: number) => `Còn ${turns} lượt mới biểu quyết lại được.`,
  },
  terms: {
    helped: (country: string) => `Đòi tiền cho ${country}`, helpedNote: (country: string) => `Trả thẳng cho ${country}`, gives: (country: string) => `${country} đưa`, noGiveOf: (country: string) => `Họ không chiếm tỉnh nào của ${country}.`, noTakeOf: 'Phe bạn không chiếm tỉnh nào của họ.', receives: (country: string) => `${country} nhận`, agree: 'Đồng ý, chia như vậy', theirs: (country: string) => `${country} quyết phần này`,
    name: 'Hòa đàm phán', title: (country: string) => `Hòa đàm phán với ${country}`, how: 'Bấm tỉnh trên bản đồ hoặc trong danh sách. Đất không đòi, không đưa thì trả nhau hết.',
    take: 'Mình đòi', noTake: 'Bạn không chiếm tỉnh nào của họ.', give: 'Mình đưa', noGive: 'Họ không chiếm tỉnh nào của bạn.', asked: 'Đòi tiền', offered: 'Đưa tiền',
    weHave: (money: string) => `Bạn có ${money} tiền`, theyHave: (money: string) => `Họ có ${money} tiền`, lead: 'Đang hơn họ', value: 'Đang đòi', chance: 'Nhận lời',
    truce: (turns: number) => `Ký xong thì hòa bình ${turns} lượt. Mất 1 phiếu, kể cả khi họ từ chối.`, offer: 'Đề nghị',
  },
  peace: {
    name: 'Ra điều kiện', title: (country: string) => `Đòi ${country}`, how: 'Bấm tỉnh trên bản đồ hoặc trong danh sách để thêm, bớt. Tỉnh tô xanh là còn thêm được.',
    occupied: 'đang chiếm', men: 'Số quân đòi thêm', menNote: (least: string) => `0, hoặc từ ${least} trở lên`, money: 'Số tiền đòi thêm', moneyNote: (most: string) => `Họ có ${most} tiền`, price: 'Giá', points: 'Điểm đang có', left: 'Còn lại',
    outgrows: (turns: number) => `Ký xong thì họ mạnh hơn bạn, vì đất không đòi phải trả lại. Cứ như vậy thì ${turns} lượt sau họ bỏ đi.`,
    vassal: 'Bắt làm chư hầu', vassalNote: 'Phải để lại cho họ ít nhất một tỉnh',
    returned: 'Đất đang chiếm mà không đòi sẽ phải trả lại.', sign: 'Ký hòa bình', parts: 'Phần của từng nước', pointsOf: (points: string) => `${points} điểm`,
    helper: 'Mỗi nước chỉ dùng điểm của chính nó.', partOf: (country: string) => `phần của ${country}`, heldBy: (country: string) => `${country} đang chiếm`, problemOf: (country: string, problem: string) => `${country}: ${problem}`,
  },
};
