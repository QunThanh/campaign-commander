import { boonOf, cutOf } from '../../../src/core/boons.ts';
import { alliesOf, enemiesOf } from '../../../src/core/diplomacy.ts';
import { isFriend, isHated, opinionOf } from '../../../src/core/relations.ts';
import { atTaxLevel } from '../../../src/core/economy.ts';
import { totalOf, type Rules } from '../../../src/core/rules.ts';
import { strengthOf } from './peace.ts';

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

  vassalChance(w, s, lord, other) {
    const { chanceFactor, chanceMin, chanceMax } = w.bundle.balance.vassals;
    const strengths = w.rules.peace.strengths(w, s);
    const [mine, theirs] = [strengths[lord] ?? 0, strengths[other] ?? 0];
    const chance = mine > 0 ? chanceFactor * (1 - theirs / mine) : 0;
    return Math.min(chanceMax, Math.max(chanceMin, chance + boonOf(w, s, lord, 'pact')));
  },

  annexPrice(w, s, by, of) {
    const { annexPerPoint, annexIncomeShare, annexTurns } = w.bundle.balance.vassals;
    // Lower taxes for a few turns must not make anybody cheaper.
    const income = w.rules.economy.incomes(w, atTaxLevel(s, by, 'normal'))[by];
    return Math.max(annexPerPoint * strengthOf(w, s, of), income ? annexIncomeShare * totalOf(income) * annexTurns : 0) * cutOf(w, s, by, 'annex');
  },
};
export default relations;
