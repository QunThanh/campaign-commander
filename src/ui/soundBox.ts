import { createContext } from 'react';
import type { PackSource } from '../core/packs/source.ts';
import type { Cue, SoundId } from './soundOf.ts';

/** The part of an audio element that is needed here. */
export interface Voice { volume: number; loop: boolean; onended: ((event: Event) => unknown) | null; play(): Promise<void>; pause(): void }

/** ms in which a sound dies away when another one takes its place. */
const FADE = 400;
const FADE_STEP = 40;
/** They go on under the sound of a pop-up. */
const LASTING: ReadonlySet<SoundId> = new Set(['battle', 'battle-guns']);

function audioOf(bytes: Uint8Array): Voice {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'audio/mpeg' }));
  const audio = new Audio(url);
  const release = () => URL.revokeObjectURL(url);
  // The end of a sound counts as a pause as well.
  audio.addEventListener('pause', release, { once: true });
  audio.addEventListener('error', release, { once: true });
  return audio;
}

/** Plays the sounds of a symbols pack, one at a time. What a pack does not have, or what is broken, stays silent. */
export class SoundBox {
  private readonly source: PackSource;
  private readonly makeVoice: (bytes: Uint8Array) => Voice;
  private readonly onStart: (id: SoundId) => void;
  private readonly files = new Map<SoundId, Promise<Uint8Array | null>>();
  /** What can be heard now, those that die away included. */
  private readonly voices = new Map<Voice, SoundId>();
  private readonly fading = new Set<Voice>();
  private dirs: readonly string[] = [];
  private isOn = true;
  /** Counts what was asked for: whatever is still being read or waits for its time then knows that it is no longer wanted. */
  private request = 0;

  constructor(source: PackSource, makeVoice: (bytes: Uint8Array) => Voice = audioOf, onStart: (id: SoundId) => void = () => {}) {
    this.source = source;
    this.makeVoice = makeVoice;
    this.onStart = onStart;
  }

  /** Folders of the symbols pack of a campaign: the first one that has a sound wins. */
  use(dirs: readonly string[]): void {
    if (dirs.join('\n') === this.dirs.join('\n')) return;
    this.silence();
    this.files.clear();
    this.dirs = dirs;
  }

  /** Reads ahead, so that a sound starts together with its picture. */
  prepare(ids: readonly SoundId[]): void {
    for (const id of ids) void this.read(id);
  }

  /** Turned off, it is silent at once. */
  setOn(isOn: boolean): void {
    this.isOn = isOn;
    if (!isOn) this.silence();
  }

  /** Whatever else can be heard dies away, except a battle. */
  play(id: SoundId, { isLoop = false }: { isLoop?: boolean } = {}): void {
    this.fade((other) => !LASTING.has(other));
    void this.start({ id, after: 0 }, ++this.request, isLoop);
  }

  /** Sounds that go together with a picture. Everything from before dies away. */
  playScene(cues: readonly Cue[]): void {
    this.fade(() => true);
    const request = ++this.request;
    for (const cue of cues) void this.start(cue, request, false);
  }

  hush(): void {
    this.request++;
    this.fade(() => true);
  }

  private silence(): void {
    this.request++;
    for (const voice of [...this.voices.keys()]) this.stop(voice);
  }

  private stop(voice: Voice): void {
    voice.pause();
    this.voices.delete(voice);
    this.fading.delete(voice);
  }

  private fade(isMeant: (id: SoundId) => boolean): void {
    for (const [voice, id] of this.voices) {
      if (!isMeant(id) || this.fading.has(voice)) continue;
      this.fading.add(voice);
      const step = (voice.volume * FADE_STEP) / FADE;
      const timer = setInterval(() => {
        const left = voice.volume - step;
        if (left > step / 2 && this.voices.has(voice)) {
          voice.volume = left;
          return;
        }
        clearInterval(timer);
        this.stop(voice);
      }, FADE_STEP);
    }
  }

  private async start({ id, after }: Cue, request: number, isLoop: boolean): Promise<void> {
    if (!this.isOn) return;
    const asked = performance.now();
    const bytes = await this.read(id);
    const left = after - (performance.now() - asked);
    if (left > 0) await new Promise((done) => setTimeout(done, left));
    if (!bytes || request !== this.request) return;
    const voice = this.makeVoice(bytes);
    voice.loop = isLoop;
    voice.onended = () => this.stop(voice);
    this.voices.set(voice, id);
    try {
      await voice.play();
      this.onStart(id);
    } catch {
      this.voices.delete(voice);
    }
  }

  private read(id: SoundId): Promise<Uint8Array | null> {
    const known = this.files.get(id);
    if (known) return known;
    const file = this.find(id, this.dirs);
    this.files.set(id, file);
    return file;
  }

  private async find(id: SoundId, dirs: readonly string[]): Promise<Uint8Array | null> {
    for (const dir of dirs) {
      const bytes = await this.source.readBytes(`${dir}/sounds/${id}.mp3`);
      if (bytes) return bytes;
    }
    return null;
  }
}

/** The one player of the app. Null where nothing can be heard. */
export const SoundContext = createContext<SoundBox | null>(null);
