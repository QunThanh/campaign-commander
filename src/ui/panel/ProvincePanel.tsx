import { useState } from 'react';
import { buildableAt, buildProblem, isHeld, type Command } from '../../core/commands.ts';
import { friendly } from '../../core/diplomacy.ts';
import type { Game } from '../../core/game.ts';
import type { Building } from '../../core/packs/types.ts';
import { corpsAt, holderOf, menOf } from '../../core/state.ts';
import { onDark } from '../../render/colors.ts';
import { Banner, Icon, PackSymbol } from '../art.tsx';
import type { Selection } from '../selection.ts';
import { buildingWords, buildRefusal, changeWords, cultureWords, hiddenWords, mainCultureWords, numberWords, TEXT, totalWords } from '../words.ts';
import { Act, Face, Head, Panel, sideOf, Tiles } from './parts.tsx';
import { RaisePage } from './RaisePage.tsx';

interface Props {
  game: Game;
  province: number;
  page: Selection['page'];
  isLocked: boolean;
  onCommand: (command: Command) => void;
  onCorps: (corps: number) => void;
  onFaction: (faction: number) => void;
  onPage: (page: Selection['page']) => void;
  onClose: () => void;
}

export function ProvincePanel(props: Props) {
  const { game, province: index, page, isLocked, onCommand, onCorps, onFaction, onPage, onClose } = props;
  const { world, state, bundle } = game;
  const { map, campaign, units, balance, style } = bundle;
  const province = map.provinces[index];
  if (!province) return null;

  const owner = (state.owner[index] ?? 0) - 1;
  const holder = holderOf(state, index) - 1;
  const faction = state.factions[owner];
  const color = faction?.color ?? style.unowned;
  const seatOf = state.factions.find((one) => one.alive && one.capital === index);
  const isMine = owner === state.player;
  const built = state.buildings[index] ?? [];
  const known = (id: string) => units.buildings.find((building) => building.id === id) ?? [];
  const buildings = built.flatMap(known);
  const buildable = buildableAt(world, state, state.player, index).filter((id) => !built.includes(id));
  const wall = built.includes(balance.buildings.wall) ? (state.wall[index] ?? 0) : null;
  const cultures = state.cultures[index] ?? {};
  // Occupied land gives its owner nothing and nobody is born there.
  const { tax, buildings: earned } = world.rules.economy.provinceIncome(world, state, index);
  const [income, growth] = holder === owner ? [tax + earned, world.rules.economy.growth(world, state, index)] : [0, 0];

  if (page === 'raise' && isMine) return <RaisePage key={index} game={game} province={index} isLocked={isLocked} onCommand={onCommand} onBack={() => onPage(null)} onClose={onClose} />;
  if (page === 'build' && buildable.length > 0) return <BuildPage {...props} name={province.name} color={onDark(color)} buildings={buildable.flatMap(known)} />;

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
        {isMine && <Tiles tiles={[{ name: TEXT.province.income, value: changeWords(income) }, { name: TEXT.province.growth, value: changeWords(growth) }]} />}
        {Object.keys(cultures).length > 1 && <p className="muted">{cultureWords(bundle, cultures)}</p>}
        {wall !== null && wall < 100 && isHeld(state, index) && (
          <Act name={state.repairing[index] ? TEXT.province.stopRepair : TEXT.province.repair} icon="round-shield" isOff={isLocked} onClick={() => onCommand({ type: 'toggleRepair', province: index })} />
        )}
        <div className="row">
          <h3>{TEXT.province.troops}</h3>
          <Troops game={game} province={index} onCorps={onCorps} />
        </div>
        <div className="row">
          <h3>{TEXT.province.buildings}</h3>
          <Buildings key={index} buildings={buildings} color={onDark(color)} onAdd={buildable.length > 0 ? () => onPage('build') : null} />
        </div>
        {isMine && <Act name={TEXT.province.raise} icon="team-upgrade" kind="main" isOff={isLocked} onClick={() => onPage('raise')} />}
        {!isMine && isHeld(state, index) && <p className="muted">{TEXT.province.noRaise}</p>}
        {!isMine && faction && <Act name={TEXT.province.showCountry(faction.name)} icon="shaking-hands" kind="main" onClick={() => onFaction(owner)} />}
      </div>
    </Panel>
  );
}

/** Pictures of what stands in a province. The line below tells about the one that is pointed at. */
function Buildings({ buildings, color, onAdd }: { buildings: Building[]; color: string; onAdd: (() => void) | null }) {
  const [shown, setShown] = useState<string | null>(null);
  const building = buildings.find(({ id }) => id === shown);
  const hint = buildings.length > 0 ? TEXT.province.buildingHint : TEXT.province.noBuildings;
  return (
    <>
      <div className="icons">
        {buildings.map(({ id, name }) => (
          <button key={id} type="button" className="medal" aria-label={name} onPointerEnter={() => setShown(id)} onFocus={() => setShown(id)}>
            <PackSymbol kind="buildings" id={id} cloth={color} field="#ffffff" />
          </button>
        ))}
        {onAdd && <button type="button" className="add" aria-label={TEXT.province.addBuilding} title={TEXT.province.addBuilding} onClick={onAdd}><Icon name="plus" /></button>}
      </div>
      <p className="muted">{building ? TEXT.province.aboutBuilding(building.name, building.note) : hint}</p>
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
          const price = numberWords(bundle.balance.construction[id]?.price ?? 0);
          const [effect, why] = [buildingWords(world, state, province, id), problem && buildRefusal(world, state, id, problem)];
          return (
            <li key={id}>
              <button type="button" aria-label={TEXT.province.build(building)} aria-description={[TEXT.province.price(price), why ?? effect].join('. ')} disabled={isLocked || problem !== null} onClick={() => onCommand({ type: 'build', province, building: id })}>
                <PackSymbol className="medal building" kind="buildings" id={id} cloth={color} field="#ffffff" />
                <span className="grow">{building}<small>{effect}</small>{why && <small className="problem">{why}</small>}</span>
                <b className={problem === 'noMoney' ? 'price short' : 'price'}>{price}<Icon name="two-coins" /></b>
              </button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function Troops({ game, province, onCorps }: { game: Game; province: number; onCorps: (corps: number) => void }) {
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
