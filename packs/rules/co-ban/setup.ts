import type { Rules, World } from '../../../src/core/rules.ts';
import { menOf, type Corps, type GameState, type Unit } from '../../../src/core/state.ts';

/** Splits men over one of the starting mixes, in tens. The first unit takes what rounding leaves over. */
function unitsOf({ bundle: { balance } }: World, men: number, mixNumber: number): Unit[] {
  const { mixes } = balance.start;
  const mix = mixes[mixNumber % mixes.length] ?? [];
  const units = mix.map((part) => ({ class: part.class, lag: part.lag, men: Math.round((men * part.share) / 10) * 10 }));
  const [first] = units;
  if (first) first.men += men - units.reduce((sum, unit) => sum + unit.men, 0);
  return units.filter((unit) => unit.men > 0);
}

/** Capital first, then the provinces farthest from it. */
function posts(w: World, s: GameState, faction: number): number[] {
  const capital = s.factions[faction]?.capital ?? 0;
  const others = s.owner.flatMap((owner, province) => (owner === faction + 1 && province !== capital ? [province] : []));
  return [capital, ...others.sort((a, b) => w.graph.km(capital, b) - w.graph.km(capital, a) || a - b)];
}

const setup: Rules['setup'] = {
  startingCorps(w, s) {
    const { start, levyClass } = w.bundle.balance;
    const corps: Corps[] = [];
    const add = (faction: number, number: number, at: number, units: Unit[], order: Corps['order']) =>
      corps.push({ id: corps.length + 1, faction, number, at, cameFrom: null, units, order, engaged: false, resting: false, cutOffTurns: 0, wins: 0, engines: 0, full: menOf({ units }), lost: 0, raised: menOf({ units }), homes: { [at]: menOf({ units }) } });

    let lords = 0;
    s.factions.forEach((faction, i) => {
      if (!faction.alive) return;
      if (faction.kind === 'chieftain') {
        add(i, 1, faction.capital, [{ class: levyClass, lag: 0, men: setup.chieftainMen(w, s.difficulty) }], { type: 'defend' });
        return;
      }
      lords++;
      const places = posts(w, s, i);
      const large = places.length >= start.largeFrom ? start.largeCorps : start.smallCorps;
      places.slice(0, i === s.player ? start.playerCorps : large).forEach((at, n) => {
        add(i, n + 1, at, unitsOf(w, n === 0 ? start.capitalMen : start.otherMen, i === s.player ? n : lords + n * 2), null);
      });
    });
    return corps;
  },
  garrison: (w, difficulty) => w.bundle.balance.difficulty[difficulty].garrison,
  chieftainMen: (w, difficulty) => w.bundle.balance.difficulty[difficulty].chieftainMen,
};
export default setup;
