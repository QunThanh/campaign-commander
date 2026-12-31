import { useMemo } from 'react';
import { FOUNDED, nameProblem, tidyName } from '../../core/founding.ts';
import type { FlagKit, Point } from '../../core/packs/types.ts';
import type { World } from '../../core/rules.ts';
import type { OwnFlag } from '../../core/state.ts';
import { boxOf, grow } from '../../core/view.ts';
import { Flag } from '../art.tsx';
import { NAME_PROBLEM_WORDS, TEXT } from '../words.ts';
import type { Draft } from './FoundScreen.tsx';
import { LandMap } from './LandMap.tsx';
import { provincesOf } from './pickLand.ts';
import { Steps } from './Steps.tsx';

const { found: LABEL } = TEXT;
/** How much of the map lies around the land in the little picture, as a share of its size. */
const AROUND = 0.8;

interface PaintsProps { name: string; colors: readonly string[]; picked: string; onPick: (color: string) => void }
const Paints = ({ name, colors, picked, onPick }: PaintsProps) => (
  <section>
    <h3>{name}</h3>
    <div className="swatches">
      {colors.map((color) => <button key={color} type="button" style={{ background: color }} aria-label={LABEL.paint(name, color)} aria-pressed={picked === color} onClick={() => onPick(color)} />)}
    </div>
  </section>
);

interface NameProps { world: World; name: string; note: string; value: string; replaces: string | null; onName: (name: string) => void }
function NameField({ world, name, note, value, replaces, onName }: NameProps) {
  const problem = nameProblem(world, value, replaces);
  return (
    <label>
      <span>{name}</span>
      <input value={value} aria-invalid={problem !== null} autoComplete="off" spellCheck={false} onChange={({ target }) => onName(target.value)} />
      <small className={problem ? 'problem' : ''}>{problem ? NAME_PROBLEM_WORDS[problem] : note}</small>
    </label>
  );
}

interface Props { world: World; kit: FlagKit; draft: Draft; onDraft: (change: Partial<Draft>) => void; onNext: () => void; onBack: () => void }

/** The second step: names, colours and the flag. */
export function MakeScreen({ world, kit, draft, onDraft, onNext, onBack }: Props) {
  const { land, name, king, color, flag } = draft;
  const { replaces } = land;
  const onFlag = (change: Partial<OwnFlag>) => onDraft({ flag: { ...flag, ...change } });
  const isUsable = nameProblem(world, name, replaces) === null && nameProblem(world, king, replaces) === null;
  const hasSecond = (kit.designs.find(({ id }) => id === flag.design)?.d ?? '') !== '';
  const box = useMemo(() => {
    const { outlines, map } = world.bundle;
    const points = provincesOf(world, land).flatMap((id): Point[] => (outlines[id] ?? []).flat());
    return grow(boxOf(points) ?? map.home, AROUND);
  }, [land, world]);

  return (
    <Steps now={1}>
      <div className="work make">
        <div className="framed tools">
          <div className="names">
            <NameField world={world} name={LABEL.country} note={LABEL.countryNote} value={name} replaces={replaces} onName={(value) => onDraft({ name: value })} />
            <NameField world={world} name={LABEL.king} note={LABEL.kingNote} value={king} replaces={replaces} onName={(value) => onDraft({ king: value })} />
          </div>
          <Paints name={LABEL.color} colors={kit.paints} picked={color} onPick={(paint) => onDraft({ color: paint })} />
          <section>
            <h3>{LABEL.design}</h3>
            <div className="designs">
              {kit.designs.map(({ id, name: design }) => (
                <button key={id} type="button" aria-label={design} title={design} aria-pressed={flag.design === id} onClick={() => onFlag({ design: id })}>
                  <Flag id={FOUNDED} color={color} index={0} own={{ ...flag, design: id, emblem: null }} />
                </button>
              ))}
            </div>
          </section>
          {hasSecond && <Paints name={LABEL.second} colors={kit.inks} picked={flag.second} onPick={(second) => onFlag({ second })} />}
          <section>
            <h3>{LABEL.emblem}</h3>
            <div className="designs">
              <button type="button" aria-pressed={flag.emblem === null} onClick={() => onFlag({ emblem: null })}>{LABEL.none}</button>
              {kit.emblems.map(({ id, name: emblem, d }) => (
                <button key={id} type="button" aria-label={emblem} title={emblem} aria-pressed={flag.emblem === id} onClick={() => onFlag({ emblem: id })}>
                  <svg className="icon" viewBox="0 0 512 512" aria-hidden="true"><path fillRule="evenodd" d={d} /></svg>
                </button>
              ))}
            </div>
          </section>
          {flag.emblem !== null && <Paints name={LABEL.ink} colors={kit.inks} picked={flag.ink} onPick={(ink) => onFlag({ ink })} />}
        </div>
        <aside className="framed show">
          <div className="big">
            <Flag id={FOUNDED} color={color} index={0} own={flag} />
            <div><h2>{tidyName(name) || LABEL.unnamed}</h2><p>{LABEL.kingOf(tidyName(king) || LABEL.unnamed)}</p></div>
          </div>
          <div className="preview"><LandMap world={world} land={land} color={color} name={tidyName(name) || LABEL.unnamed} box={box} /></div>
          <div className="foot">
            <button type="button" className="primary" disabled={!isUsable} onClick={onNext}>{LABEL.next}</button>
            <button type="button" onClick={onBack}>{TEXT.back}</button>
          </div>
        </aside>
      </div>
    </Steps>
  );
}
