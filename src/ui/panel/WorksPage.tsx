import type { Command } from '../../core/commands.ts';
import type { Game } from '../../core/game.ts';
import { buildEverywhere, buildPrice, buildProblem, hasCoast, lacking } from '../../core/works.ts';
import { onDark } from '../../render/colors.ts';
import { Icon, PackSymbol } from '../art.tsx';
import type { RunningClock } from '../runningClock.ts';
import { buildAllWords, buildRefusal, gainWords, leftWords, lengthWords, numberWords, priceWords, placeName, TEXT, workWords } from '../words.ts';
import { Act, Head, Panel } from './parts.tsx';
import { WorkQuestion } from './WorkQuestion.tsx';
import { useDay } from './TimeBar.tsx';

interface Props {
  game: Game;
  /** What is being built has fewer days left as they go by. */
  clock: RunningClock | null;
  /** The building whose provinces are shown; null for the list of buildings. */
  building: string | null;
  /** The province where it is asked if the building should be given up. */
  cancelling: number | null;
  isLocked: boolean;
  onRun: (command: Command) => void;
  onBuilding: (building: string | null) => void;
  onCancelling: (province: number | null) => void;
  onBack: () => void;
  onClose: () => void;
}

/** Everything the country may build, and how many of its provinces do without. */
export function WorksPage(props: Props) {
  const { game, building, isLocked, onBuilding, onBack, onClose } = props;
  const { world, state, bundle } = game;
  const { buildable, buildableOccupied } = bundle.balance;
  const player = state.factions[state.player];
  if (building !== null) return <SitesPage key={building} {...props} building={building} />;
  const ids = [...new Set([...buildable, ...buildableOccupied])];
  return (
    <Panel place="details" name={TEXT.works.name} about="works">
      <Head title={TEXT.works.name} note={TEXT.works.note(numberWords(player?.money ?? 0))} onBack={onBack} onClose={onClose} />
      <ul className="lines">
        {ids.flatMap((id) => {
          const found = bundle.units.buildings.find((one) => one.id === id);
          const plan = bundle.balance.construction[id];
          if (!found || !plan) return [];
          const sites = lacking(world, state, state.player, id);
          const busy = sites.filter((province) => state.works[province]?.building === id).length;
          const isInland = plan.coast && !hasCoast(world, state, state.player);
          const note = isInland ? TEXT.works.noCoast : TEXT.works.missing(sites.length - busy, busy);
          return [
            <li key={id}>
              <button type="button" aria-label={found.name} aria-description={note} disabled={isLocked || isInland} onClick={() => onBuilding(id)}>
                <PackSymbol className="medal building" kind="buildings" id={id} cloth={onDark(player?.color ?? bundle.style.unowned)} field="#ffffff" />
                <span className="grow">{found.name}<small>{note}</small></span>
                <b className="price"><span>{numberWords(buildPrice(world, state, state.player, id))}<small>{lengthWords(bundle.campaign.calendar, plan.turns)}</small></span><Icon name="two-coins" /></b>
              </button>
            </li>,
          ];
        })}
      </ul>
    </Panel>
  );
}

/** The provinces without one building. A click builds it there, another one gives it up. */
function SitesPage({ game, clock, building, cancelling, isLocked, onRun, onBuilding, onCancelling, onClose }: Props & { building: string }) {
  const day = useDay(clock);
  const { world, state, bundle } = game;
  const found = bundle.units.buildings.find(({ id }) => id === building);
  const plan = bundle.balance.construction[building];
  const sites = lacking(world, state, state.player, building);
  const everywhere = buildEverywhere(world, state, state.player, building);
  /** Provinces where only the money is missing. */
  const isShort = everywhere.provinces.length === 0 && sites.some((province) => buildProblem(world, state, state.player, province, building) === 'noMoney');
  const cancel = (province: number) => { onCancelling(null); onRun({ type: 'cancelBuild', province }); };
  const onSite = (province: number) => {
    const work = state.works[province];
    if (work?.building !== building) return onRun({ type: 'build', province, building });
    if (work.left < work.turns) return onCancelling(province);
    cancel(province);
  };

  return (
    <Panel place="details" name={TEXT.works.name} about={building}>
      <Head title={found?.name ?? building} note={priceWords(bundle.campaign.calendar, buildPrice(world, state, state.player, building), plan?.turns ?? 0)} onBack={() => onBuilding(null)} onClose={onClose} />
      <div className="body">
        <p className="muted">{found?.note}</p>
        {sites.length === 0 && <p>{TEXT.works.everywhere}</p>}
        {sites.length > 0 && (
          <Act
            name={everywhere.provinces.length > 0 ? buildAllWords(everywhere) : TEXT.works.all} kind="main" icon="hammer" isOff={isLocked || everywhere.provinces.length === 0}
            note={everywhere.provinces.length > 0 ? undefined : isShort ? buildRefusal(world, state, building, 'noMoney') : TEXT.works.nowhere} onClick={() => onRun({ type: 'buildAll', building })}
          />
        )}
        {cancelling !== null && state.works[cancelling]?.building === building && <WorkQuestion game={game} province={cancelling} isLocked={isLocked} onYes={() => cancel(cancelling)} onNo={() => onCancelling(null)} />}
      </div>
      <ul className="lines">
        {sites.map((province) => {
          const work = state.works[province];
          const isBuilding = work?.building === building;
          const problem = isBuilding ? null : buildProblem(world, state, state.player, province, building);
          const why = problem && (problem === 'busyBuilding' && work ? workWords(bundle, work, day) : buildRefusal(world, state, building, problem));
          const name = placeName(bundle, province);
          const notes = [TEXT.works.people(numberWords(state.people[province] ?? 0)), ...(isBuilding ? [TEXT.works.building(leftWords(bundle.campaign.calendar, work.left, day))] : [gainWords(world, state, province, building)].filter(Boolean))];
          return (
            <li key={province}>
              <button type="button" aria-label={name} aria-pressed={isBuilding} aria-description={[...notes, ...(why ? [why] : [])].join('. ')} disabled={isLocked || problem !== null} onClick={() => onSite(province)}>
                <span className="tick">{isBuilding && <Icon name="check" />}</span>
                <span className="grow">{name}{notes.map((note) => <small key={note}>{note}</small>)}{why && <small className="problem">{why}</small>}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
