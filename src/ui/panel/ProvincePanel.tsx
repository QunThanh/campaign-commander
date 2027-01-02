import { useState } from 'react';
import { isHeld, type Command } from '../../core/commands.ts';
import { friendly } from '../../core/diplomacy.ts';
import type { Game } from '../../core/game.ts';
import type { Building } from '../../core/packs/types.ts';
import { sightOf } from '../../core/sight.ts';
import { forecast } from '../../core/stability.ts';
import { corpsAt, holderOf, menOf } from '../../core/state.ts';
import { buildableAt, buildPrice, buildProblem, repairStep } from '../../core/works.ts';
import { onDark } from '../../render/colors.ts';
import { Banner, Icon, PackSymbol } from '../art.tsx';
import { useButtonKey } from '../keys.ts';
import type { RunningClock } from '../runningClock.ts';
import type { Selection } from '../selection.ts';
import { buildingWords, buildRefusal, changeWords, cultureWords, forecastWords, hiddenWords, lengthWords, mainCultureWords, numberWords, pledgeWords, priceWords, stabilityWords, stepWords, TERRAIN_NAMES, TEXT, totalWords, turnsWords, workWords } from '../words.ts';
import { Act, Face, Head, Panel, sideOf, Tiles } from './parts.tsx';
import { CalmPage } from './CalmPage.tsx';
import { RaisePage } from './RaisePage.tsx';
import { WorkQuestion } from './WorkQuestion.tsx';
import { useDay } from './TimeBar.tsx';

interface Props {
  game: Game;
  /** What is being built has fewer days left as they go by. */
  clock: RunningClock | null;
  province: number;
  page: Selection['page'];
  /** Whether it is asked if the building here should be given up. */
  isCancelling: boolean;
  isLocked: boolean;
  onCommand: (command: Command) => void;
  /** Carries out a command and leaves the page open. */
  onRun: (command: Command) => void;
  onTax: () => void;
  onCancelling: (province: number | null) => void;
  onCorps: (corps: number) => void;
  onFaction: (faction: number) => void;
  onPage: (page: Selection['page']) => void;
  onClose: () => void;
}

export function ProvincePanel(props: Props) {
  const { game, clock, province: index, page, isCancelling, isLocked, onCommand, onRun, onTax, onCancelling, onCorps, onFaction, onPage, onClose } = props;
  const { world, state, bundle } = game;
  const day = useDay(clock);
  const { map, campaign, units, balance, style } = bundle;
  const province = map.provinces[index];
  if (!province) return null;

  const owner = (state.owner[index] ?? 0) - 1;
  const holder = holderOf(state, index) - 1;
  const faction = state.factions[owner];
  const color = faction?.color ?? style.unowned;
  const seatOf = state.factions.find((one) => one.alive && one.capital === index);
  const isMine = owner === state.player;
  const sight = sightOf(world, state, state.player);
  const built = sight.knownBuildings(index);
  const isHidden = !sight.knowsTown(index);
  const known = (id: string) => units.buildings.find((building) => building.id === id) ?? [];
  const buildings = built.flatMap(known);
  const buildable = buildableAt(world, state, state.player, index).filter((id) => !built.includes(id));
  // What others are building is not shown.
  const work = isHeld(state, index) ? (state.works[index] ?? null) : null;
  const onCancel = () => { onCancelling(null); onCommand({ type: 'cancelBuild', province: index }); };
  const wall = built.includes(balance.buildings.wall) ? (state.wall[index] ?? 0) : null;
  const [isRepairing, repair] = [isHeld(state, index) && (state.repairing[index] ?? false), repairStep(world, state, index)];
  const pledge = pledgeWords(world, state, index);
  const cultures = state.cultures[index] ?? {};
  // Occupied land gives its owner nothing and nobody is born there.
  const { tax, buildings: earned, ports } = world.rules.economy.provinceIncome(world, state, index);
  const [income, growth] = holder === owner ? [tax + earned + ports, world.rules.economy.growth(world, state, index)] : [0, 0];

  if (page === 'raise' && isMine) return <RaisePage key={index} game={game} province={index} isLocked={isLocked} onCommand={onCommand} onBack={() => onPage(null)} onClose={onClose} />;
  if (page === 'calm' && isMine) return <CalmPage game={game} province={index} isLocked={isLocked} onRun={onRun} onTax={onTax} onBack={() => onPage(null)} onClose={onClose} />;
  if (page === 'build' && !work && buildable.length > 0) return <BuildPage {...props} name={province.name} color={onDark(color)} buildings={buildable.flatMap(known)} />;

  return (
    <Panel place="details" name={TEXT.province.name} about={index}>
      <Head
        title={province.name} above={province.modern && <>{TEXT.province.modern} <span>{province.modern}</span></>} note={seatOf ? TEXT.province.seatOf(seatOf.name) : (faction?.name ?? campaign.unownedName)}
        banner={<Banner color={color} land={[index]} />} onClose={onClose}
      />
      <div className="body">
        {holder !== owner && <p className="problem">{TEXT.province.heldBy(state.factions[holder]?.name ?? '?')}</p>}
        <Tiles
          tiles={[
            { name: TEXT.province.people, value: numberWords(state.people[index] ?? 0) },
            ...(isMine ? [{ name: TEXT.province.recruits, value: numberWords(world.rules.recruit.available(world, state, index)) }] : []),
            ...(wall === null ? [] : [{ name: TEXT.province.wall, value: `${numberWords(wall)}/100` }]),
            ...(campaign.cultures.length > 0 ? [{ name: TEXT.province.cultures, value: mainCultureWords(bundle, cultures), title: cultureWords(bundle, cultures) }] : []),
          ]}
        />
        <Tiles
          tiles={[
            ...(isMine ? [{ name: TEXT.province.income, value: changeWords(income) }, { name: TEXT.province.growth, value: changeWords(growth) }] : []),
            ...(isMine ? [{ name: TEXT.province.stability, value: stabilityWords(state.stability[index] ?? 100) }] : []),
            { name: TEXT.province.terrain, value: TERRAIN_NAMES[province.terrain] },
          ]}
        />
        {isMine && pledge && <p className={pledge.isUrgent ? 'problem' : 'muted'}>{pledge.text}</p>}
        {isMine && <Mood game={game} province={index} />}
        {Object.keys(cultures).length > 1 && <p className="muted">{cultureWords(bundle, cultures)}</p>}
        {wall !== null && wall < 100 && isHeld(state, index) && (
          <Act name={isRepairing ? TEXT.province.stopRepair : TEXT.province.repair} note={TEXT.province.repairNote(repair)} icon="round-shield" isOff={isLocked} onClick={() => onCommand({ type: 'toggleRepair', province: index })} />
        )}
        {isRepairing && repair.cost > (state.factions[state.player]?.money ?? 0) && <p className="problem">{TEXT.province.repairPaused(repair.cost)}</p>}
        <div className="row">
          <h3>{TEXT.province.troops}</h3>
          <Troops game={game} province={index} onCorps={onCorps} />
        </div>
        <div className="row">
          <h3>{TEXT.province.buildings}</h3>
          <Buildings key={index} buildings={buildings} isHidden={isHidden} color={onDark(color)} onAdd={!work && buildable.length > 0 ? () => onPage('build') : null} />
          {work && !isCancelling && <Act name={TEXT.works.cancel} note={`${workWords(bundle, work, day)}. ${TEXT.works.cancelNote}`} icon="hammer" isOff={isLocked} onClick={() => (work.left < work.turns ? onCancelling(index) : onCancel())} />}
          {work && isCancelling && <WorkQuestion game={game} province={index} isLocked={isLocked} onYes={onCancel} onNo={() => onCancelling(null)} />}
        </div>
        {isMine && <Act shortcut="men" name={TEXT.province.raise} icon="team-upgrade" kind="main" isOff={isLocked} onClick={() => onPage('raise')} />}
        {!isMine && isHeld(state, index) && <p className="muted">{TEXT.province.noRaise}</p>}
        {!isMine && faction && <Act name={TEXT.province.showCountry(faction.name)} icon="shaking-hands" kind="main" onClick={() => onFaction(owner)} />}
      </div>
    </Panel>
  );
}

/** Why the people of an own province are content or not, and where that leads. */
function Mood({ game: { world, state }, province }: { game: Game; province: number }) {
  const { change, isRioting } = world.rules.stability;
  const [steps, next, left] = [stepWords(change(world, state, province)), forecastWords(forecast(world, state, province)), state.assimilation[province]?.left];
  return (
    <>
      {isRioting(world, state, province) && <p className="problem">{TEXT.province.rioting}</p>}
      {(steps || next) && <p className="muted">{steps} {next}</p>}
      {left !== undefined && <p className="muted">{TEXT.cultures.going(turnsWords(left))}</p>}
    </>
  );
}

/** Pictures of what stands in a province. The line below tells about the one that is pointed at. */
function Buildings({ buildings, isHidden, color, onAdd }: { buildings: Building[]; isHidden: boolean; color: string; onAdd: (() => void) | null }) {
  const [shown, setShown] = useState<string | null>(null);
  const key = useButtonKey('build', onAdd === null, () => onAdd?.());
  const building = buildings.find(({ id }) => id === shown);
  // Where not everything is known, nobody can say that there is nothing.
  const hint = buildings.length > 0 ? TEXT.province.buildingHint : isHidden ? null : TEXT.province.noBuildings;
  const line = building ? TEXT.province.aboutBuilding(building.name, building.note) : hint;
  return (
    <>
      <div className="icons">
        {buildings.map(({ id, name }) => (
          <button key={id} type="button" className="medal" aria-label={name} onPointerEnter={() => setShown(id)} onFocus={() => setShown(id)}>
            <PackSymbol kind="buildings" id={id} cloth={color} field="#ffffff" />
          </button>
        ))}
        {onAdd && <button type="button" {...key} className="add" aria-label={TEXT.province.addBuilding} title={TEXT.province.addBuilding} onClick={onAdd}><Icon name="plus" /></button>}
      </div>
      {line !== null && <p className="muted">{line}</p>}
      {isHidden && <p className="muted">{TEXT.province.hiddenTown}</p>}
    </>
  );
}

interface BuildProps extends Props { name: string; color: string; buildings: Building[] }
function BuildPage({ game, province, name, color, buildings, isLocked, onCommand, onPage, onClose }: BuildProps) {
  const { world, state, bundle } = game;
  const money = numberWords(state.factions[state.player]?.money ?? 0);
  return (
    <Panel place="details" name={TEXT.province.addBuilding} about={province}>
      <Head title={TEXT.province.addBuilding} note={TEXT.province.buildNote(name, money)} onBack={() => onPage(null)} onClose={onClose} />
      <ul className="lines">
        {buildings.map(({ id, name: building }) => {
          const problem = buildProblem(world, state, state.player, province, id);
          const plan = bundle.balance.construction[id];
          const price = buildPrice(world, state, state.player, id);
          const [effect, why] = [buildingWords(world, state, province, id), problem && buildRefusal(world, state, id, problem)];
          return (
            <li key={id}>
              <button type="button" aria-label={TEXT.province.build(building)} aria-description={[priceWords(bundle.campaign.calendar, price, plan?.turns ?? 0), why ?? effect].join('. ')} disabled={isLocked || problem !== null} onClick={() => onCommand({ type: 'build', province, building: id })}>
                <PackSymbol className="medal building" kind="buildings" id={id} cloth={color} field="#ffffff" />
                <span className="grow">{building}<small>{effect}</small>{why && <small className="problem">{why}</small>}</span>
                <b className={problem === 'noMoney' ? 'price short' : 'price'}><span>{numberWords(price)}<small>{lengthWords(bundle.campaign.calendar, plan?.turns ?? 0)}</small></span><Icon name="two-coins" /></b>
              </button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

/** Who stands in a province or a sea zone, as far as the player can tell. */
export function Troops({ game, province, onCorps }: { game: Game; province: number; onCorps: (corps: number) => void }) {
  const { world, state, bundle } = game;
  const here = corpsAt(state, province);
  const ours = here.filter((corps) => friendly(state, corps.faction, state.player));
  const others = here.filter((corps) => !ours.includes(corps));
  const seen = world.rules.vision.sees(world, state, state.player, province);
  const strangers = seen === 'nothing' ? [] : [...new Set(others.map((corps) => corps.faction))];
  const garrison = holderOf(state, province) === 0 ? (state.garrison[province] ?? 0) : 0;

  return (
    <>
      {ours.length > 0 && (
        <div className="chips">
          {ours.map((corps) => {
            const { cloth, field, style } = sideOf(game, corps.faction);
            const men = numberWords(menOf(corps));
            const country = corps.faction === state.player ? undefined : TEXT.corps.of(corps.number, state.factions[corps.faction]?.name ?? '?');
            return (
              <button key={corps.id} type="button" className="corps" style={style} aria-label={TEXT.corps.cardOf(corps.number, men)} title={country} onClick={() => onCorps(corps.id)}>
                <Face units={corps.units} hasEngines={corps.engines > 0} cloth={cloth} field={field} /><span>{TEXT.corps.card(corps.number)}</span><span>{men}</span>
              </button>
            );
          })}
        </div>
      )}
      {strangers.map((faction) => <p key={faction}>{state.factions[faction]?.name}: {totalWords(bundle, others.filter((corps) => corps.faction === faction))}</p>)}
      {garrison > 0 && <p>{TEXT.province.garrison(numberWords(garrison))}</p>}
      {seen === 'nothing' && <p className="muted">{hiddenWords(world, state, province)}</p>}
      {seen !== 'nothing' && here.length === 0 && garrison === 0 && <p className="muted">{TEXT.province.noCorps}</p>}
    </>
  );
}
