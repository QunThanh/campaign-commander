import { boonOf, cutOf } from '../../../src/core/boons.ts';
import { alliesOf, enemiesOf, headOf, isFighting, otherOf, vassalsOf, warsOf } from '../../../src/core/diplomacy.ts';
import { isFriend, isHated, isJustWar, opinionOf } from '../../../src/core/relations.ts';
import { atTaxLevel } from '../../../src/core/economy.ts';
import { culturesOf, mainCulture } from '../../../src/core/cultures.ts';
import { totalOf, type Rules, type World } from '../../../src/core/rules.ts';
import type { GameState } from '../../../src/core/state.ts';
import { leadOf } from '../../../src/core/settlement.ts';
import { strengthOf } from './peace.ts';

/** Rounding errors must not make anything dearer. */
const TOLERANCE = 1e-6;

/** What a country believes: rebels and chieftains, who are not in the campaign, what most people of their capital do. */
function religionOf({ bundle: { campaign, map } }: World, s: GameState, faction: number): string {
  const country = s.factions[faction];
  const known = campaign.factions.find(({ id }) => id === country?.id);
  return known?.religion ?? mainCulture(campaign.provinceReligions[map.provinces[country?.capital ?? -1]?.id ?? '']);
}

/** `most` when all people belong to `own`, and as much below 0 when nobody does. */
const likeness = (shares: Record<string, number>, own: string | undefined, most: number): number =>
  Object.entries(shares).reduce((sum, [one, share]) => sum + (one === own ? most : -most) * share, 0);

const relations: Rules['relations'] = {
  allianceChance(w, s, asker, other) {
    const { alliance: numbers, relations: levels } = w.bundle.balance;
    const enemies = enemiesOf(s, asker);
    const sameCulture = s.factions[asker]?.culture === s.factions[other]?.culture;
    const reasons = [
      { reason: 'friendly' as const, value: numbers.base + numbers.perPoint * Math.max(0, opinionOf(w, s, asker, other) - levels.ally), applies: true },
      { reason: 'culture' as const, value: sameCulture ? numbers.sameCulture : numbers.otherCulture, applies: true },
      { reason: 'commonEnemy' as const, value: numbers.commonEnemy, applies: enemies.some((enemy) => enemy !== other && isHated(w, s, other, enemy)) },
      { reason: 'warOnFriend' as const, value: numbers.warOnFriend, applies: enemies.some((enemy) => enemy !== other && isFriend(w, s, other, enemy)) },
      { reason: 'alliedWithHated' as const, value: numbers.alliedWithHated, applies: alliesOf(s, asker).some((friend) => friend !== other && isHated(w, s, other, friend)) },
      { reason: 'weak' as const, value: numbers.weak, applies: strengthOf(w, s, asker) < numbers.weakBelow * strengthOf(w, s, other) },
      { reason: 'boon' as const, value: boonOf(w, s, asker, 'pact'), applies: boonOf(w, s, asker, 'pact') > 0 },
    ].filter(({ applies }) => applies).map(({ reason, value }) => ({ reason, value }));
    const chance = reasons.reduce((sum, { value }) => sum + value, 0);
    return { chance: Math.min(numbers.max, Math.max(numbers.min, chance)), reasons };
  },

  joinChance(w, s, by, to, on, isAttacked) {
    const { calls: numbers, relations: levels } = w.bundle.balance;
    const [found] = warsOf(s, by, on);
    const isUnjust = found ? found.war.isUnjust === true : !isJustWar(w, s, by, on);
    const strengths = w.rules.peace.strengths(w, s);
    const [ours, theirs] = [found?.war.helpers[found.side] ?? [], found?.war.helpers[otherOf(found.side)] ?? []];
    const sum = (heads: number[]) => [...new Set(heads.flatMap((head) => [head, ...vassalsOf(s, head)]))].reduce((all, one) => all + (strengths[one] ?? 0), 0);
    const [mine, foes] = [sum([by, to, ...ours.map(({ faction }) => faction)]), sum([headOf(s, on), ...theirs.map(({ faction }) => faction)])];
    const reasons = [
      { reason: 'ally' as const, value: numbers.base + numbers.perPoint * Math.max(0, opinionOf(w, s, by, to) - levels.ally), applies: true },
      { reason: 'attacked' as const, value: numbers.attacked, applies: isAttacked },
      { reason: 'hatesThem' as const, value: numbers.hatesThem, applies: isHated(w, s, to, on) },
      { reason: 'friendOfThem' as const, value: numbers.friendOfThem, applies: isFriend(w, s, to, on) },
      { reason: 'unjust' as const, value: numbers.unjust, applies: !isAttacked && isUnjust },
      { reason: 'busy' as const, value: numbers.busy, applies: isFighting(s, to) },
      { reason: 'outmatched' as const, value: numbers.outmatched, applies: foes > mine },
    ].filter(({ applies }) => applies).map(({ reason, value }) => ({ reason, value }));
    const chance = reasons.reduce((all, { value }) => all + value, 0);
    return { chance: Math.min(numbers.max, Math.max(numbers.min, chance)), reasons };
  },

  peaceVote(w, s, war, helper, gets, points) {
    const { council: numbers, calls, relations: levels } = w.bundle.balance;
    const side = war.helpers[1].some(({ faction }) => faction === helper) ? 1 : 0;
    const seat = war.helpers[side].find(({ faction }) => faction === helper);
    // To join the war has cost some friendliness, which is no hatred of old. To punish somebody costs none.
    const before = opinionOf(w, s, helper, war.sides[otherOf(side)]) - (war.isPunitive ? 0 : calls.joined);
    const reasons = [
      { reason: 'base' as const, value: numbers.base, applies: true },
      { reason: 'goodShare' as const, value: numbers.goodShare, applies: points > 0 && gets >= numbers.goodFrom * points },
      { reason: 'nothing' as const, value: numbers.nothing, applies: points > 0 && gets <= 0 },
      { reason: 'losing' as const, value: numbers.losing, applies: leadOf(w, s, war, war.sides[side]) < 0 },
      { reason: 'bled' as const, value: numbers.bled, applies: seat !== undefined && seat.men > 0 && seat.lost >= numbers.bledFrom * seat.men },
      { reason: 'hatesThem' as const, value: numbers.hatesThem, applies: before <= levels.hatred },
    ].filter(({ applies }) => applies).map(({ reason, value }) => ({ reason, value }));
    const chance = reasons.reduce((all, { value }) => all + value, 0);
    return { chance: Math.min(numbers.max, Math.max(numbers.min, chance)), reasons };
  },

  renewChance(w, s, by, other, kind) {
    if (kind === 'alliance') return relations.allianceChance(w, s, by, other).chance;
    const { relations: { renewBase, renewPerPoint }, peace } = w.bundle.balance;
    return Math.min(peace.ceasefireMax, Math.max(peace.ceasefireMin, renewBase + renewPerPoint * opinionOf(w, s, by, other)));
  },

  vassalChance(w, s, lord, other) {
    const { chanceFactor, chanceMin, chanceMax } = w.bundle.balance.vassals;
    const strengths = w.rules.peace.strengths(w, s);
    const [mine, theirs] = [strengths[lord] ?? 0, strengths[other] ?? 0];
    const chance = mine > 0 ? chanceFactor * (1 - theirs / mine) : 0;
    return Math.min(chanceMax, Math.max(chanceMin, chance + boonOf(w, s, lord, 'pact')));
  },

  annexPrice(w, s, by, of) {
    const { annexPerPoint, annexIncomeShare, annexIncomeTurns } = w.bundle.balance.vassals;
    // Lower taxes for a few turns must not make anybody cheaper.
    const income = w.rules.economy.incomes(w, atTaxLevel(s, by, 'normal'))[by];
    return Math.max(annexPerPoint * strengthOf(w, s, of), income ? annexIncomeShare * totalOf(income) * annexIncomeTurns : 0) * cutOf(w, s, by, 'annex');
  },

  agreeChance(w, s, by, of) {
    const { agreeBase, agreePerPoint, agreeMax, annexAt } = w.bundle.balance.vassals;
    return Math.max(0, Math.min(agreeMax, agreeBase + agreePerPoint * (opinionOf(w, s, by, of) - annexAt) + boonOf(w, s, by, 'pact')));
  },

  support(w, s, by, of, province) {
    const { vote, vassals } = w.bundle.balance;
    const { campaign, map } = w.bundle;
    const isCapital = s.factions[of]?.capital === province;
    const reasons = [
      { reason: 'base' as const, value: vote.base, applies: true },
      { reason: 'opinion' as const, value: vote.perOpinion * Math.max(0, opinionOf(w, s, by, of) - vassals.annexAt), applies: true },
      { reason: 'culture' as const, value: likeness(s.cultures[province] ?? {}, s.factions[by]?.culture, vote.culture), applies: true },
      { reason: 'religion' as const, value: likeness(culturesOf(campaign.provinceReligions[map.provinces[province]?.id ?? '']), religionOf(w, s, by), vote.religion), applies: campaign.religions.length > 0 },
      { reason: 'stability' as const, value: vote.perStability * ((s.stability[province] ?? 0) - vote.stabilityFrom), applies: true },
      { reason: 'people' as const, value: -Math.min(vote.peopleMax, (s.people[province] ?? 0) / vote.peoplePerPoint), applies: true },
      { reason: 'capital' as const, value: -vote.capital, applies: isCapital },
    ].filter(({ applies }) => applies).map(({ reason, value }) => ({ reason, value }));
    const sum = reasons.reduce((all, { value }) => all + value, 0);
    return { percent: Math.min(100, Math.max(0, Math.round(sum))), reasons };
  },

  persuadePrice(w, price, bought, points) {
    const { step, stepPrice, stepMost } = w.bundle.balance.vote;
    const steps = Array.from({ length: Math.max(0, points) }, (_, i) => Math.min(stepMost, Math.floor((bought + i) / step) + 1));
    return Math.max(0, Math.ceil(price * stepPrice * steps.reduce((sum, times) => sum + times, 0) - TOLERANCE));
  },
};
export default relations;
