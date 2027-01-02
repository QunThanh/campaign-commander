import type { Command } from '../../core/commands.ts';
import { booksOf } from '../../core/economy.ts';
import type { Game } from '../../core/game.ts';
import { standingOf } from '../../core/standing.ts';
import { holderOf } from '../../core/state.ts';
import { Banner, Icon } from '../art.tsx';
import type { IconName } from '../icons.ts';
import { hasLife, Life } from '../Life.tsx';
import type { RunningClock } from '../runningClock.ts';
import type { Selection } from '../selection.ts';
import { changeWords, numberWords, placeName, pointWords, standingWords, TAX_NAMES, TEXT } from '../words.ts';
import { CulturePage } from './CulturePage.tsx';
import { Pacts } from './Pacts.tsx';
import { FlagOf, Head, Panel, Tiles } from './parts.tsx';
import { TaxPage } from './TaxPage.tsx';
import { TyrannyBar } from './Tyranny.tsx';
import { WorksPage } from './WorksPage.tsx';

interface Props {
  game: Game;
  clock: RunningClock | null;
  page: Selection['country'];
  building: string | null;
  cancelling: number | null;
  isLocked: boolean;
  /** Carries out a command and leaves the page open. */
  onRun: (command: Command) => void;
  onPage: (page: Selection['country']) => void;
  onShow: (province: number) => void;
  onBuilding: (building: string | null) => void;
  onCancelling: (province: number | null) => void;
  onFaction: (faction: number) => void;
  onClose: () => void;
}

const { country: LABEL } = TEXT;

/** The country of the player: how it stands, and the way to its taxes and buildings. */
export function CountryPage({ game, clock, page, building, cancelling, isLocked, onRun, onPage, onShow, onBuilding, onCancelling, onFaction, onClose }: Props) {
  const { world, state, bundle } = game;
  const { player } = state;
  const country = state.factions[player];
  if (!country) return null;

  const onBack = () => onPage(null);
  if (page === 'tax') return <TaxPage game={game} isLocked={isLocked} onRun={onRun} onBack={onBack} onClose={onClose} />;
  if (page === 'build') return <WorksPage game={game} clock={clock} building={building} cancelling={cancelling} isLocked={isLocked} onRun={onRun} onBuilding={onBuilding} onCancelling={onCancelling} onBack={onBack} onClose={onClose} />;

  if (page === 'culture') return <CulturePage game={game} isLocked={isLocked} onRun={onRun} onShow={onShow} onBack={onBack} onClose={onClose} />;

  const { tyranny } = bundle.balance;
  const land = state.owner.flatMap((owner, province) => (owner === player + 1 ? [province] : []));
  const people = land.reduce((sum, province) => sum + (state.people[province] ?? 0), 0);
  const busy = state.works.filter((work, province) => work && holderOf(state, province) === player + 1).length;
  const strange = land.filter((province) => world.rules.stability.foreignShare(state, province) > bundle.balance.assimilation.minShare).length;
  const pages: { id: NonNullable<Selection['country']>; icon: IconName; name: string; note: string }[] = [
    { id: 'tax', icon: 'two-coins', name: LABEL.taxes, note: `${TAX_NAMES[country.taxLevel]}, ${changeWords(booksOf(world, state, player).change)}` },
    { id: 'build', icon: 'hammer', name: TEXT.works.name, note: TEXT.works.busy(busy) },
    ...(bundle.campaign.cultures.length > 0 ? [{ id: 'culture' as const, icon: 'three-friends' as const, name: TEXT.cultures.name, note: TEXT.cultures.foreign(strange) }] : []),
  ];

  return (
    <Panel place="details" name={LABEL.name} about={player}>
      <Head title={country.name} note={[...(country.king ? [TEXT.found.kingOf(country.king)] : []), LABEL.seat(placeName(bundle, country.capital))].join('. ')} flag={<FlagOf game={game} faction={player} />} banner={<Banner color={country.color} land={land} />} onClose={onClose} />
      <div className="body">
        <Tiles
          tiles={[
            { name: LABEL.standing, value: standingWords(standingOf(world, state, player)), title: LABEL.standingNote },
            { name: LABEL.provinces, value: land.length }, { name: TEXT.province.people, value: numberWords(people) },
          ]}
        />
        {tyranny && <><TyrannyBar game={game} faction={player} /><p className="muted">{TEXT.tyranny.aboutOwn(tyranny.punishedAt, pointWords(tyranny.calm))}</p></>}
        <Pacts game={game} faction={player} onFaction={onFaction} />
        <div className="orders pages">
          {pages.map(({ id, icon, name, note }) => (
            <button key={id} type="button" aria-label={name} aria-description={note} onClick={() => onPage(id)}>
              <span className="medal"><Icon name={icon} /></span>{name}<small>{note}</small>
            </button>
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={state.autoRepair} disabled={isLocked} onChange={() => onRun({ type: 'setAutoRepair', isOn: !state.autoRepair })} />
          <span>{LABEL.autoRepair}<small className="muted">{LABEL.autoRepairNote}</small></span>
        </label>
        {hasLife(bundle, state.story) && <section aria-label={TEXT.story.life}><h3>{TEXT.story.life}</h3><Life bundle={bundle} story={state.story} boons={state.boons} /></section>}
      </div>
    </Panel>
  );
}
