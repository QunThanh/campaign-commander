import { alliesOf, enemiesOf } from '../../../src/core/diplomacy.ts';
import { isFriend, isHated, opinionOf } from '../../../src/core/relations.ts';
import type { Rules } from '../../../src/core/rules.ts';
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
    ].filter(({ applies }) => applies).map(({ reason, value }) => ({ reason, value }));
    const chance = reasons.reduce((sum, { value }) => sum + value, 0);
    return { chance: Math.min(numbers.max, Math.max(numbers.min, chance)), reasons };
  },
};
export default relations;
