import { useState, type ReactNode } from 'react';
import { buildableAt, buildProblem, isHeld, type Command } from '../../core/commands.ts';
import { friendly } from '../../core/diplomacy.ts';
import type { Game } from '../../core/game.ts';
import { raiseProblem } from '../../core/recruit.ts';
import { corpsAt, holderOf, menOf, type CorpsKind } from '../../core/state.ts';
import { cultureWords, hiddenWords, kindName, numberWords, PROBLEM_WORDS, TEXT, totalWords, unitsWords } from '../words.ts';

interface Props {
  game: Game;
  province: number;
  isLocked: boolean;
  onCommand: (command: Command) => void;
  onCorps: (corps: number) => void;
  onFaction: (faction: number) => void;
}

const KINDS: CorpsKind[] = ['infantry', 'cavalry', 'siege'];

/** A button with a line that says what it gives, or why it cannot be used. */
function Choice({ name, note, isOff, onClick }: { name: string; note: string; isOff: boolean; onClick: () => void }) {
  return (
    <li>
      <button type="button" disabled={isOff} onClick={onClick}>{name}</button>
      <span className="muted">{note}</span>
    </li>
  );
}

export function ProvincePanel({ game, province: index, isLocked, onCommand, onCorps, onFaction }: Props) {
  const { world, state, bundle } = game;
  const { map, campaign, units, balance, style } = bundle;
  const province = map.provinces[index];
  if (!province) return null;

  const owner = (state.owner[index] ?? 0) - 1;
  const holder = holderOf(state, index) - 1;
  const faction = state.factions[owner];
  const seatOf = state.factions.find((one) => one.alive && one.capital === index);
  const isMine = owner === state.player;
  const buildable = buildableAt(world, state, index);
  const buildings = (state.buildings[index] ?? []).flatMap((id) => units.buildings.find((building) => building.id === id) ?? []);
  const wall = state.buildings[index]?.includes(balance.buildings.wall) ? (state.wall[index] ?? 0) : null;

  return (
    <section className="province" aria-label={TEXT.province.name}>
      <div>
        <h2>{province.name}</h2>
        {province.modern && <p className="muted">{TEXT.province.modern} <span>{province.modern}</span></p>}
      </div>
      <div>
        <p className="owner"><i style={{ background: faction?.color ?? style.unowned }} /><span>{faction?.name ?? campaign.unownedName}</span></p>
        {seatOf && <p className="muted">{TEXT.province.seatOf(seatOf.name)}</p>}
        {holder !== owner && <p className="problem">{TEXT.province.heldBy(state.factions[holder]?.name ?? '?')}</p>}
      </div>
      {owner >= 0 && !isMine && <div className="buttons"><button type="button" onClick={() => onFaction(owner)}>{TEXT.province.showCountry}</button></div>}
      <dl className="facts">
        <dt>{TEXT.province.people}</dt><dd>{numberWords(state.people[index] ?? 0)}</dd>
        {campaign.cultures.length > 0 && [<dt key="cultures">{TEXT.province.cultures}</dt>, <dd key="cultures/shares">{cultureWords(bundle, state.cultures[index] ?? {})}</dd>]}
        {isMine && [<dt key="recruits">{TEXT.province.recruits}</dt>, <dd key="recruits/men">{numberWords(world.rules.recruit.available(world, state, index))}</dd>]}
        {wall !== null && [<dt key="wall">{TEXT.province.wall}</dt>, <dd key="wall/left">{numberWords(wall)}/100</dd>]}
      </dl>
      {wall !== null && wall < 100 && isHeld(state, index) && (
        <div className="buttons">
          <button type="button" disabled={isLocked} onClick={() => onCommand({ type: 'toggleRepair', province: index })}>{state.repairing[index] ? TEXT.province.stopRepair : TEXT.province.repair}</button>
        </div>
      )}
      <div>
        <h3>{TEXT.province.troops}</h3>
        <Troops game={game} province={index} onCorps={onCorps} />
      </div>
      {isMine && <Raise key={index} game={game} province={index} isLocked={isLocked} onCommand={onCommand} />}
      {!isMine && isHeld(state, index) && <p className="muted">{TEXT.province.noRaise}</p>}
      <div>
        <h3>{TEXT.province.buildings}</h3>
        {buildings.length === 0 && <p className="muted">{TEXT.province.noBuildings}</p>}
        <ul className="buildings">
          {buildings.map((building) => <li key={building.id}><strong>{building.name}</strong><span>{building.note}</span></li>)}
        </ul>
        {buildable.length > 0 && (
          <ul className="choices">
            {buildable.map((id) => {
              const building = units.buildings.find((one) => one.id === id);
              const problem = buildProblem(world, state, index, id);
              return <Choice key={id} name={TEXT.province.build(building?.name ?? id)} note={problem ? PROBLEM_WORDS[problem] : (building?.note ?? '')} isOff={isLocked || problem !== null} onClick={() => onCommand({ type: 'build', province: index, building: id })} />;
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

/** How many men to call up, all of them unless the player says otherwise, and into what kind of corps. */
function Raise({ game, province, isLocked, onCommand }: Pick<Props, 'game' | 'province' | 'isLocked' | 'onCommand'>) {
  const { world, state, bundle } = game;
  const { available, units, engines } = world.rules.recruit;
  const most = available(world, state, province);
  /** Null stands for everybody there is. */
  const [wanted, setWanted] = useState<number | null>(null);
  const men = wanted ?? most;

  const noteOf = (kind: CorpsKind): string => {
    const problem = raiseProblem(world, state, state.player, province, kind, men);
    if (problem === 'tooFewPeople' && kind === 'siege' && men <= most) return TEXT.province.perEngine(numberWords(bundle.balance.combat.menPerEngine));
    if (problem) return PROBLEM_WORDS[problem];
    const words = unitsWords(bundle, units(world, state, province, kind, men));
    return kind === 'siege' ? TEXT.province.withEngines(words, engines(world, kind, men), kindName(bundle, kind)) : words;
  };
  const raise = (kind: CorpsKind) => {
    onCommand({ type: 'raise', province, kind, men });
    setWanted(null);
  };

  return (
    <div>
      <h3>{TEXT.province.raise}</h3>
      <label className="men">
        <span>{TEXT.province.men}<small>{TEXT.province.raiseNote}</small></span>
        <input type="number" min={1} max={most} value={men} disabled={isLocked || most === 0} onChange={(event) => setWanted(Math.floor(Number(event.target.value) || 0))} />
      </label>
      <ul className="choices">
        {KINDS.map((kind) => (
          <Choice key={kind} name={kindName(bundle, kind)} note={noteOf(kind)} isOff={isLocked || raiseProblem(world, state, state.player, province, kind, men) !== null} onClick={() => raise(kind)} />
        ))}
      </ul>
    </div>
  );
}

function Troops({ game, province, onCorps }: { game: Game; province: number; onCorps: (corps: number) => void }): ReactNode {
  const { world, state, bundle } = game;
  const here = corpsAt(state, province);
  const ours = here.filter((corps) => friendly(state, corps.faction, state.player));
  const others = here.filter((corps) => !ours.includes(corps));
  const seen = world.rules.vision.sees(world, state, state.player, province);
  const strangers = seen === 'nothing' ? [] : [...new Set(others.map((corps) => corps.faction))];
  const garrison = holderOf(state, province) === 0 ? (state.garrison[province] ?? 0) : 0;

  return (
    <ul className="troops">
      {ours.map((corps) => (
        <li key={corps.id}>
          <button type="button" onClick={() => onCorps(corps.id)}>
            <i style={{ background: state.factions[corps.faction]?.color }} />
            <span>{corps.faction === state.player ? TEXT.corps.number(corps.number) : TEXT.corps.of(corps.number, state.factions[corps.faction]?.name ?? '?')}</span>
            <strong>{numberWords(menOf(corps))}</strong>
          </button>
        </li>
      ))}
      {strangers.map((faction) => (
        <li key={`f${faction}`} className="muted">{state.factions[faction]?.name}: {totalWords(bundle, others.filter((corps) => corps.faction === faction))}</li>
      ))}
      {garrison > 0 && <li className="muted">{TEXT.province.garrison(numberWords(garrison))}</li>}
      {seen === 'nothing' && <li className="muted">{hiddenWords(world, state, province)}</li>}
      {seen !== 'nothing' && here.length === 0 && garrison === 0 && <li className="muted">{TEXT.province.noCorps}</li>}
    </ul>
  );
}
