import type { CSSProperties } from 'react';
import { legendOf, MAP_MODES, type MapMode } from '../../render/tints.ts';
import { Icon } from '../art.tsx';
import type { IconName } from '../icons.ts';
import { useButtonKey } from '../keys.ts';
import type { ShortcutId } from '../shortcuts.ts';
import { TEXT } from '../words.ts';

const LOOKS: Record<MapMode, { icon: IconName; shortcut: ShortcutId }> = {
  countries: { icon: 'treasure-map', shortcut: 'mapCountries' },
  relations: { icon: 'shaking-hands', shortcut: 'mapRelations' },
  recruits: { icon: 'team-upgrade', shortcut: 'mapRecruits' },
  stability: { icon: 'dove', shortcut: 'mapStability' },
};

interface ModeProps { mode: MapMode; isPressed: boolean; onMode: (mode: MapMode) => void }
function Mode({ mode, isPressed, onMode }: ModeProps) {
  const { icon, shortcut } = LOOKS[mode];
  const onClick = () => onMode(mode);
  const key = useButtonKey(shortcut, false, onClick);
  const name = TEXT.map.modeNames[mode];
  return <button type="button" {...key} aria-label={name} aria-pressed={isPressed} data-tip={name} onClick={onClick}><Icon name={icon} /></button>;
}

interface Props { mode: MapMode; /** Whether the map goes by the country of the player. */ isOwn: boolean; onMode: (mode: MapMode) => void }

/** What the map shows, and what its colours mean. */
export function MapModes({ mode, isOwn, onMode }: Props) {
  const colors = legendOf(mode, isOwn);
  const words = mode === 'countries' ? null : TEXT.map.legend[mode];
  // What is known of others has steps, and looks like it.
  const isStepped = mode === 'relations' && !isOwn;
  const stops = isStepped ? colors.map((color, i) => `${color} ${(i / colors.length) * 100}% ${((i + 1) / colors.length) * 100}%`) : colors;
  return (
    <div className="modes">
      <div role="group" aria-label={TEXT.map.modes}>{MAP_MODES.map((one) => <Mode key={one} mode={one} isPressed={one === mode} onMode={onMode} />)}</div>
      {words && <p className="mode-strip"><span>{words[0]}</span><i style={{ background: `linear-gradient(90deg, ${stops.join(', ')})` } as CSSProperties} /><span>{words[1]}</span></p>}
    </div>
  );
}
