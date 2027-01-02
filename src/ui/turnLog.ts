import type { Game } from '../core/game.ts';
import type { TurnEvent } from '../core/state.ts';
import type { IconName } from './icons.ts';
import { eventWords, placeOf } from './words.ts';

const EVENT_ICONS: Record<TurnEvent['type'], IconName> = {
  marched: 'walking-boot', clash: 'crossed-swords', assault: 'crossed-swords', bombarded: 'catapult', captured: 'flying-flag', occupied: 'flying-flag', liberated: 'flying-flag',
  chieftainJoined: 'rally-the-troops', merged: 'backup', attrition: 'flame', deserted: 'walking-boot', indebted: 'two-coins', bankrupt: 'two-coins', retreated: 'walking-boot', destroyed: 'cancel', wallRepaired: 'round-shield', built: 'hammer', assimilated: 'three-friends', riot: 'flame', seceded: 'flying-flag', calmed: 'dove', unrest: 'flame', orderCancelled: 'cancel',
  warDeclared: 'sword-clash', joinedWar: 'sword-clash', callRefused: 'cancel', called: 'rally-the-troops', council: 'scroll-quill', splitOff: 'sword-clash', tyranny: 'flame', tyrannyWarning: 'flame', punished: 'sword-clash', leads: 'sword-clash', leftWar: 'shaking-hands', allianceEnded: 'cancel', effortEnded: 'shaking-hands', allied: 'shaking-hands', renewed: 'shaking-hands', sworn: 'crown', vassalRefused: 'cancel', vassalRestless: 'flame', vassalLeft: 'walking-boot', becameEnemy: 'sword-clash', annexStarted: 'scroll-quill', annexRefused: 'cancel', voted: 'scroll-quill', persuaded: 'scroll-quill', pledgeKept: 'shaking-hands', pledgeBroken: 'flame', pledgeDue: 'hourglass', annexStopped: 'cancel', annexed: 'rally-the-troops', ceasefireOffered: 'dove', ceasefire: 'dove', settled: 'dove', peace: 'peace-dove', eliminated: 'cancel', gameOver: 'crown',
};

/** How many turns the log goes back, the last one included. */
export const LOG_TURNS = 5;

export interface LogLine { words: string; place: number | null; icon: IconName }
/** What was heard when `turn` began, and what the player's own commands have caused in it. */
export interface LogGroup { turn: number; lines: readonly LogLine[] }

/** Puts events into words as they happen, so that old news keeps its meaning when a corps or a country is gone. */
export class TurnLog {
  private readonly game: Game;
  private readonly leave: () => void;
  private all: readonly LogGroup[];
  /** How many of the events of the game have been written down. */
  private written = 0;

  constructor(game: Game) {
    this.game = game;
    this.all = [{ turn: game.state.turn, lines: [] }];
    this.leave = game.subscribe(() => this.update());
    this.update();
  }

  /** The newest first, those without any news included. */
  get groups(): readonly LogGroup[] { return this.all; }

  dispose(): void { this.leave(); }

  private update(): void {
    const { events, state: { turn } } = this.game;
    if (turn !== this.all[0]?.turn) {
      this.all = [{ turn, lines: [] }, ...this.all].slice(0, LOG_TURNS);
      this.written = 0;
    }
    const lines = events.slice(this.written).flatMap((event) => this.lineOf(event) ?? []);
    // Another state may have been put in place, which starts the events anew.
    this.written = events.length;
    const [newest, ...older] = this.all;
    if (!newest || lines.length === 0) return;
    this.all = [{ ...newest, lines: [...newest.lines, ...lines] }, ...older];
  }

  private lineOf(event: TurnEvent): LogLine | null {
    const words = eventWords(this.game, event);
    return words === null ? null : { words, place: placeOf(this.game.state, event), icon: EVENT_ICONS[event.type] };
  }
}
