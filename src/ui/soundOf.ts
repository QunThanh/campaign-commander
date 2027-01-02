import type { BattleKind } from '../core/packs/types.ts';
import type { TurnEvent } from '../core/state.ts';
import { battleStart } from '../render/battle/timing.ts';
import type { Fight } from '../render/fights.ts';
import type { SceneId, Stop } from './stops.ts';

/** Files in `sounds/` of a symbols pack. Those of a battle have another one for eras with guns. */
export const SOUNDS = ['stop', 'war', 'declare', 'battle', 'siege', 'breach', 'battle-guns', 'siege-guns', 'breach-guns', 'peace', 'ally', 'vassal', 'opening', 'victory', 'defeat'] as const;
export type SoundId = (typeof SOUNDS)[number];
/** Everything but the long pieces of music, which nobody minds waiting for. */
export const EFFECTS: readonly SoundId[] = SOUNDS.filter((id) => !['opening', 'victory', 'defeat'].includes(id));
/** A sound that goes with a picture, `after` ms from its beginning. */
export interface Cue { id: SoundId; after: number }

const SCENE_SOUNDS: Partial<Record<SceneId, SoundId>> = { war: 'war', punished: 'war', truce: 'peace', allied: 'ally', sworn: 'vassal', call: 'war', called: 'declare' };

/** The sound of a pop-up. `hasRung`: whether the small gong was heard this turn already. */
export function stopSound({ scene }: Stop, hasRung: boolean): SoundId | null {
  const own = SCENE_SOUNDS[scene];
  if (own) return own;
  return hasRung ? null : 'stop';
}

/** The one sound for good news that have no pop-up, and for a war the player declares. A ceasefire has a pop-up. */
export function newsSound(me: number, events: readonly TurnEvent[]): SoundId | null {
  const has = (isMeant: (event: TurnEvent) => boolean) => events.some(isMeant);
  if (has((event) => event.type === 'warDeclared' && event.by === me)) return 'declare';
  if (has((event) => event.type === 'sworn' && event.lord === me)) return 'vassal';
  if (has((event) => (event.type === 'allied' || event.type === 'renewed') && event.accepted && [event.by, event.with].includes(me))) return 'ally';
  return has((event) => event.type === 'peace' && event.winner === me) ? 'peace' : null;
}

/** The sounds of all scenes of a turn, which begin together: at most one of a siege and one of a battle. */
export function sceneCues(fights: readonly Fight[], kind: BattleKind): Cue[] {
  const idOf = (id: 'battle' | 'siege' | 'breach'): SoundId => (kind === 'guns' ? `${id}-guns` : id);
  const sieges = fights.flatMap(({ siege }) => siege ?? []);
  const battles = fights.filter(({ attacker }) => attacker !== null).map(battleStart);
  return [
    ...(sieges.length > 0 ? [{ id: idOf(sieges.some(({ breaks }) => breaks) ? 'breach' : 'siege'), after: 0 }] : []),
    ...(battles.length > 0 ? [{ id: idOf('battle'), after: Math.min(...battles) }] : []),
  ];
}
