import { useCallback, useMemo, type ReactNode } from 'react';
import { freeAround, landProblem } from '../../core/founding.ts';
import type { World } from '../../core/rules.ts';
import { winsOf } from '../../core/starts.ts';
import { Flag } from '../art.tsx';
import { StartMark } from '../StartMark.tsx';
import { buildingName, numberWords, TEXT } from '../words.ts';
import { LandMap } from './LandMap.tsx';
import { pickLand, provincesOf, seatOf, type Land } from './pickLand.ts';
import { Steps } from './Steps.tsx';

const { found: LABEL } = TEXT;

function Facts({ rows }: { rows: [string, string][] }) {
  return <dl className="pairs">{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;
}

interface Props { world: World; land: Land; color: string; onLand: (land: Land) => void; onNext: () => void; onBack: () => void }

/** The first step: free land to found a country on, or a lord to replace. */
export function LandScreen({ world, land, color, onLand, onNext, onBack }: Props) {
  const { campaign, map, balance, style } = world.bundle;
  const { founding } = balance;
  const extra = founding?.extra ?? 0;
  const provinces = useMemo(() => new Map(map.provinces.map((province) => [province.id, province])), [map]);
  const onPick = useCallback((province: string) => onLand(pickLand(world, land, province)), [land, onLand, world]);

  const seat = provinces.get(seatOf(world, land) ?? '');
  const own = provincesOf(world, land);
  const lordIndex = campaign.factions.findIndex(({ id }) => id === land.replaces);
  const lord = campaign.factions[lordIndex];
  const peopleOf = (id: string) => campaign.population[id] ?? 0;
  const isFull = land.land.length > extra;
  const around = new Set([...land.land.slice(1), ...freeAround(world, land.land)]);
  // Always in the same order, so that nothing moves under the pointer.
  const near = map.provinces.filter(({ id }) => around.has(id));
  const canAdd = land.replaces === null && !isFull && near.length > land.land.length - 1;
  const people = own.reduce((sum, id) => sum + (id === land.land[0] ? Math.max(peopleOf(id), founding?.people ?? 0) : peopleOf(id)), 0);
  const buildings = [...new Set([...(campaign.buildings[seat?.id ?? ''] ?? []), ...(lord ? [] : (founding?.buildings ?? []))])];
  const factsWith = (landWords: string): [string, string][] => [
    [LABEL.capital, seat?.name ?? ''], [LABEL.land, landWords], [LABEL.people, numberWords(people)],
    [LABEL.has, buildings.map((id) => buildingName(world.bundle, id)).join(', ') || LABEL.nothing],
  ];
  const mark = <StartMark wins={winsOf(campaign.starts, land)} />;

  const renderSite = (): ReactNode => {
    if (!seat) return <><h2>{LABEL.choose}</h2><p>{LABEL.chooseNote}</p></>;
    if (lord) {
      return (
        <>
          <div className="who"><Flag id={lord.id} color={lord.color} index={lordIndex} /><h2>{LABEL.replace(lord.name)}</h2></div>
          {mark}
          <Facts rows={factsWith(LABEL.provinces(own.length, own.map((id) => provinces.get(id)?.name ?? '')))} />
          <p className="muted">{LABEL.takes(lord.name)}</p>
        </>
      );
    }
    return (
      <>
        <h2>{LABEL.at(seat.name)}</h2>
        {mark}
        <Facts rows={factsWith(LABEL.provinces(own.length))} />
        <div className="near">
          <h3>{LABEL.near(extra)}</h3>
          {near.length === 0 && <p className="muted">{LABEL.alone}</p>}
          {near.map(({ id, name }) => {
            const isAdded = land.land.includes(id);
            return (
              <label key={id} className="choice">
                <input type="checkbox" checked={isAdded} disabled={!isAdded && isFull} onChange={() => onPick(id)} />
                <strong>{name}</strong><small>{LABEL.peopleOf(peopleOf(id))}</small>
              </label>
            );
          })}
        </div>
        {campaign.chieftains && <p className="muted">{LABEL.others}</p>}
      </>
    );
  };

  return (
    <Steps now={0}>
      <div className="work">
        <div className="framed">
          <LandMap world={world} land={land} color={color} onPick={onPick} />
          <div className="legend">
            <span><i style={{ background: style.unowned }} />{LABEL.key.free}</span>
            <span><i style={{ background: campaign.factions[0]?.color }} />{LABEL.key.owned}</span>
            {canAdd && <span><i className="may" />{LABEL.key.may}</span>}
          </div>
        </div>
        <aside className="framed site">
          <div className="body" aria-live="polite">{renderSite()}</div>
          <div className="foot">
            <button type="button" className="primary" disabled={landProblem(world, land) !== null} onClick={onNext}>{LABEL.next}</button>
            <button type="button" onClick={onBack}>{TEXT.setup.back}</button>
          </div>
        </aside>
      </div>
    </Steps>
  );
}
