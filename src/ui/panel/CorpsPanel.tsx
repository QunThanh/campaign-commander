import type { Game } from '../../core/game.ts';
import { menOf, type Corps } from '../../core/state.ts';
import { oddsOf } from '../../core/targets.ts';
import { experienceWords, kindName, numberWords, oddsWords, orderWords, provinceName, strainWords, TEXT, unitName } from '../words.ts';

interface Props { game: Game; corps: Corps }

export function CorpsPanel({ game, corps }: Props) {
  const { world, state, bundle } = game;
  const faction = state.factions[corps.faction];
  const strain = world.rules.supply.strain(world, state, corps);
  const experience = experienceWords(world, corps);
  const [back, upTo] = [world.rules.recruit.recovery(world, state, corps), world.rules.recruit.recoversTo(world, corps)];
  const target = corps.order?.type === 'attack' ? corps.order.to : null;

  return (
    <section className="corps" aria-label={TEXT.corps.name}>
      <div>
        <h2>{TEXT.corps.number(corps.number)}</h2>
        <p className="owner"><i style={{ background: faction?.color }} /><span>{TEXT.corps.place(faction?.name ?? '?', provinceName(bundle, corps.at))}</span></p>
      </div>
      <dl className="facts">
        <dt>{TEXT.corps.men}</dt><dd>{numberWords(menOf(corps))}</dd>
        {corps.units.map((unit) => [
          <dt key={`${unit.class}/${unit.lag}`} className="part">{unitName(bundle, unit)}</dt>,
          <dd key={`${unit.class}/${unit.lag}/men`}>{numberWords(unit.men)}</dd>,
        ])}
        {corps.engines > 0 && [<dt key="engines">{kindName(bundle, 'siege')}</dt>, <dd key="engines/number">{TEXT.corps.working(world.rules.combat.workingEngines(world, corps), corps.engines)}</dd>]}
        {corps.lost > 0 && menOf(corps) < upTo && [<dt key="recovery">{TEXT.corps.recovery}</dt>, <dd key="recovery/men">{back > 0 ? TEXT.corps.recovering(numberWords(back), numberWords(upTo)) : TEXT.corps.notRecovering}</dd>]}
        {bundle.balance.ranks.length > 0 && (
          <>
            <dt>{TEXT.corps.rank}</dt><dd>{experience.rank}</dd>
            <dt title={TEXT.corps.winsNote}>{TEXT.corps.wins}</dt><dd>{experience.wins}</dd>
          </>
        )}
        <dt>{TEXT.corps.speed}</dt><dd>{TEXT.corps.perTurn(world.rules.movement.speed(world, corps))}</dd>
      </dl>
      <div>
        <p className="order">{orderWords(game, corps)}</p>
        {target !== null && <p className="muted">{oddsWords(oddsOf(world, state, corps, target))}</p>}
        {corps.resting && <p className="muted">{TEXT.corps.resting}</p>}
        {strain && <p className="problem">{strainWords(strain)}</p>}
      </div>
    </section>
  );
}
