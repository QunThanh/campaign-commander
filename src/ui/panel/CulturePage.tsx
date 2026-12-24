import { assimilateEverywhere, assimilationProblem } from '../../core/assimilation.ts';
import type { Command } from '../../core/commands.ts';
import type { Game } from '../../core/game.ts';
import { holderOf } from '../../core/state.ts';
import { Icon } from '../art.tsx';
import { assimilateAllWords, cultureWords, numberWords, provinceName, stabilityWords, TEXT, turnsWords } from '../words.ts';
import { Act, Head, Panel } from './parts.tsx';

interface Props { game: Game; isLocked: boolean; onRun: (command: Command) => void; onShow: (province: number) => void; onBack: () => void; onClose: () => void }

/** Who lives in the provinces of the country, those with most foreign people first. A click assimilates them, another one stops it. */
export function CulturePage({ game, isLocked, onRun, onShow, onBack, onClose }: Props) {
  const { world, state, bundle } = game;
  const { player } = state;
  const { foreignShare } = world.rules.stability;
  const stabilityOf = (province: number) => state.stability[province] ?? 100;
  const land = state.owner.flatMap((owner, province) => (owner === player + 1 ? [{ province, share: foreignShare(state, province) }] : []));
  land.sort((a, b) => b.share - a.share || stabilityOf(a.province) - stabilityOf(b.province) || a.province - b.province);
  const everywhere = assimilateEverywhere(world, state, player);
  const hasAny = everywhere.provinces.length > 0;

  return (
    <Panel place="details" name={TEXT.cultures.name}>
      <Head title={TEXT.cultures.name} note={TEXT.cultures.note} onBack={onBack} onClose={onClose} />
      <div className="body">
        <Act
          name={hasAny ? assimilateAllWords(bundle, everywhere) : TEXT.cultures.all} note={hasAny ? undefined : TEXT.cultures.none}
          kind="main" icon="three-friends" isOff={isLocked || !hasAny} onClick={() => onRun({ type: 'assimilateAll' })}
        />
      </div>
      <ul className="lines">
        {land.map(({ province }) => {
          const going = state.assimilation[province];
          const isOff = !going && assimilationProblem(world, state, player, province) !== null;
          const name = provinceName(bundle, province);
          const holder = holderOf(state, province) - 1;
          const cost = numberWords(world.rules.economy.assimilationCost(world, state, province));
          const notes = [
            `${cultureWords(bundle, state.cultures[province] ?? {})}. ${TEXT.cultures.stability(stabilityWords(stabilityOf(province)))}`,
            ...(going ? [TEXT.cultures.going(turnsWords(going.left))] : []), ...(isOff ? [] : [TEXT.cultures.cost(cost)]),
          ];
          const why = holder === player ? null : TEXT.province.heldBy(state.factions[holder]?.name ?? '?');
          return (
            <li key={province} className="split">
              <button
                type="button" aria-label={name} aria-pressed={Boolean(going)} aria-description={[...notes, ...(why ? [why] : [])].join('. ')} disabled={isLocked || isOff}
                onClick={() => onRun({ type: going ? 'stopAssimilation' : 'assimilate', province })}
              >
                <span className="tick">{going && <Icon name="check" />}</span>
                <span className="grow">{name}{notes.map((note) => <small key={note}>{note}</small>)}{why && <small className="problem">{why}</small>}</span>
              </button>
              <button type="button" className="plain" aria-label={TEXT.cultures.show(name)} title={TEXT.cultures.show(name)} onClick={() => onShow(province)}><Icon name="position-marker" /></button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
