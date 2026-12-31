import { useContext, useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { relationOf } from '../../core/diplomacy.ts';
import type { Game } from '../../core/game.ts';
import type { Corps, Unit } from '../../core/state.ts';
import { cardColors } from '../../render/colors.ts';
import { imageOf } from '../../render/scene.ts';
import { Banner, BundleContext, Flag, Icon, PackSymbol } from '../art.tsx';
import type { IconName } from '../icons.ts';
import { useButtonKey } from '../keys.ts';
import type { ShortcutId } from '../shortcuts.ts';
import { TEXT } from '../words.ts';

interface PanelProps {
  /** Where it stands on the screen. */
  place: 'details' | 'list' | 'talk';
  name: string;
  /** What the panel is about: something else starts at the top again. */
  about?: unknown;
  /** Stays in sight below everything that scrolls. */
  foot?: ReactNode;
  children: ReactNode;
}

export function Panel({ place, name, about, foot, children }: PanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Not returned: scrollTo() gives a promise, which React would take for a clean-up function.
    void scrollRef.current?.scrollTo(0, 0);
  }, [about]);
  return (
    <section className={`panel ${place}`} aria-label={name}>
      <div className="scroll" ref={scrollRef}>{children}</div>
      {foot && <div className="foot">{foot}</div>}
      <Corners />
    </section>
  );
}

export const Corners = () => <><i className="corner left" /><i className="corner right" /></>;

interface HeadProps {
  title: string;
  note?: ReactNode;
  above?: ReactNode;
  /** Colour, land or soldiers behind the words. */
  banner?: ReactNode;
  flag?: ReactNode;
  onBack?: () => void;
  onClose: () => void;
}

export function Head({ title, note, above, banner, flag, onBack, onClose }: HeadProps) {
  return (
    <header className={banner ? 'head scenic' : 'head'}>
      {banner}
      {onBack && <button type="button" className="plain" aria-label={TEXT.back} onClick={onBack}><Icon name="back" /></button>}
      {flag}
      <div className="words">
        {above && <p className="above">{above}</p>}
        <h2>{title}</h2>
        {note && <p>{note}</p>}
      </div>
      <button type="button" className="plain close" aria-label={TEXT.close} onClick={onClose}><Icon name="close" /></button>
    </header>
  );
}

export interface Tile { name: string; value: ReactNode; title?: string }
export const Tiles = ({ tiles }: { tiles: Tile[] }) => (
  <dl className="tiles">{tiles.map(({ name, value, title }) => <div key={name} title={title}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
);

interface ActProps {
  name: string;
  /** What it does, or why it cannot be done. */
  note?: string | undefined;
  icon?: IconName;
  kind?: 'main' | 'danger';
  isOff?: boolean;
  /** The key that does the same. */
  shortcut?: ShortcutId;
  onClick: () => void;
}
export function Act({ name, note, icon, kind, isOff = false, shortcut, onClick }: ActProps) {
  const key = useButtonKey(shortcut, isOff, onClick);
  return (
    <button type="button" {...key} className={kind ? `act ${kind}` : 'act'} aria-label={name} aria-description={note} disabled={isOff} onClick={onClick}>
      {icon && <Icon name={icon} />}
      <span>{name}{note && <small>{note}</small>}</span>
    </button>
  );
}

/** The flag of a country in a running game. */
export function FlagOf({ game, faction: index }: { game: Game; faction: number }) {
  const faction = game.state.factions[index];
  return faction ? <Flag id={faction.id} color={faction.color} index={index} own={faction.flag} /> : null;
}

/** The colours a corps has on the map, for its picture here. */
export function sideOf({ state, bundle }: Game, faction: number): { cloth: string; field: string; style: CSSProperties } {
  const { text, frame } = cardColors(bundle.style, relationOf(state, faction));
  return { cloth: text, field: frame, style: { '--side': frame, '--on-side': text } as CSSProperties };
}

interface FaceProps { units: readonly Unit[]; hasEngines?: boolean; cloth: string; field: string; className?: string }
/** The soldiers who stand for a corps, as on its card on the map. */
export function Face({ units, hasEngines = false, ...look }: FaceProps) {
  const bundle = useContext(BundleContext);
  const image = bundle && imageOf(bundle, units, hasEngines);
  return image ? <PackSymbol kind="units" id={image} {...look} /> : null;
}

export function CorpsBanner({ game, corps }: { game: Game; corps: Corps }) {
  const color = game.state.factions[corps.faction]?.color ?? game.bundle.style.unowned;
  return <Banner color={color}><Face units={corps.units} hasEngines={corps.engines > 0} cloth="#f0f2f1" field="#2a2d2c" /></Banner>;
}

interface AskProps { icon: IconName; title: string; text: string; warning?: string | null; name: string; role?: 'alertdialog' | 'region' | 'status'; /** Below the words and above the buttons, as wide as both. */ more?: ReactNode; children: ReactNode }
/** Something the player has to know or answer, in the middle of the screen. */
export const Ask = ({ icon, title, text, warning, name, role = 'alertdialog', more, children }: AskProps) => (
  <section className="notice ask" role={role} aria-label={name}>
    <Icon name={icon} />
    <div><h2>{title}</h2><p>{text}</p>{warning && <p className="problem">{warning}</p>}</div>
    {more && <div className="more">{more}</div>}
    <div className="buttons">{children}</div>
    <Corners />
  </section>
);
