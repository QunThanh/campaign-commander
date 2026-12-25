import type { ReactNode } from 'react';
import type { Game } from '../../core/game.ts';
import { isSea, menOf, type Corps } from '../../core/state.ts';
import { oddsOf } from '../../core/targets.ts';
import { Icon } from '../art.tsx';
import { experienceWords, kindName, numberWords, oddsWords, orderWords, placeName, seaWageWords, strainWords, TEXT, unitName } from '../words.ts';
import { ORDER_ICONS } from './OrderBar.tsx';
import { CorpsBanner, Face, Head, Panel, sideOf, Tiles } from './parts.tsx';

interface Props { game: Game; corps: Corps; onClose: () => void; children?: ReactNode }

/** Everything about one corps; its orders are the children. */
export function CorpsPanel({ game, corps, onClose, children }: Props) {
  const { world, state, bundle } = game;
  const { cloth, field, style } = sideOf(game, corps.faction);
  const strain = world.rules.supply.strain(world, state, corps);
  const experience = experienceWords(world, corps);
  const hasRanks = bundle.balance.ranks.length > 0;
  const [back, upTo] = [world.rules.recruit.recovery(world, state, corps), world.rules.recruit.recoversTo(world, corps)];
  const target = corps.order?.type === 'attack' ? corps.order.to : null;
  const at = placeName(bundle, corps.at);
  const isAtSea = isSea(state, corps.at);
  const [place, foreignPlace] = isAtSea ? [TEXT.corps.zone, TEXT.corps.foreignZone] : [TEXT.corps.place, TEXT.corps.foreignPlace];
  const working = world.rules.combat.workingEngines(world, corps);

  return (
    <Panel place="details" name={TEXT.corps.name} about={corps.id}>
      <Head
        title={TEXT.corps.number(corps.number)} banner={<CorpsBanner game={game} corps={corps} />} onClose={onClose}
        note={corps.faction === state.player ? place(at) : foreignPlace(state.factions[corps.faction]?.name ?? '?', at)}
      />
      <div className="body">
        <Tiles
          tiles={[
            { name: TEXT.corps.men, value: numberWords(menOf(corps)) },
            ...(hasRanks ? [{ name: TEXT.corps.rank, value: experience.short, title: experience.rank }] : []),
            { name: TEXT.corps.speed, value: isAtSea ? TEXT.corps.zonePerTurn : TEXT.corps.perTurn(world.rules.movement.speed(world, corps)) },
            ...(corps.faction === state.player ? [{ name: TEXT.corps.wage, value: numberWords(world.rules.economy.wage(world, state, corps)), ...(isAtSea ? { title: seaWageWords(bundle) } : {}) }] : []),
            ...(corps.engines > 0 ? [{ name: kindName(bundle, 'siege'), value: `${working}/${corps.engines}`, title: TEXT.corps.working(working, corps.engines) }] : []),
          ]}
        />
        <div className="row">
          <ul className={corps.units.length > 2 ? 'units small' : 'units'} style={style}>
            {corps.units.map((unit) => (
              <li key={`${unit.class}/${unit.lag}`}>
                <Face units={[unit]} cloth={cloth} field={field} />
                <div><strong>{numberWords(unit.men)}</strong><small>{unitName(bundle, unit)}</small></div>
              </li>
            ))}
          </ul>
          {hasRanks && <p className="muted" title={TEXT.corps.winsNote}>{TEXT.corps.wins} <span>{experience.wins}</span></p>}
          {corps.lost > 0 && menOf(corps) < upTo && <p className="muted">{back > 0 ? TEXT.corps.recovering(numberWords(back), numberWords(upTo)) : TEXT.corps.notRecovering}</p>}
          {isAtSea && corps.faction === state.player && <p className="muted">{seaWageWords(bundle)}</p>}
          {strain && <p className="problem">{strainWords(strain)}</p>}
        </div>
        <div className="order">
          {corps.order ? ORDER_ICONS[corps.order.type] : <Icon name="hourglass" />}
          <div>
            <p>{orderWords(game, corps)}</p>
            {target !== null && <p className="muted">{oddsWords(oddsOf(world, state, corps, target))}</p>}
            {corps.resting && <p className="muted">{TEXT.corps.resting}</p>}
          </div>
        </div>
        {children}
      </div>
    </Panel>
  );
}
