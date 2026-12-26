import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { PackSource } from '../../src/core/packs/source.ts';
import { SoundBox, type Voice } from '../../src/ui/soundBox.ts';
import type { SoundId } from '../../src/ui/soundOf.ts';
import { SOUNDS } from '../../src/ui/soundOf.ts';

/** A voice that says what was asked of it. `name` is what stands in its file. */
interface FakeVoice extends Voice { name: string; state: 'new' | 'on' | 'off' }
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
/** Every file holds "folder/id"; `readTime` is how long reading takes, in ms. */
const open = ({ readTime = 0, missing = [] as string[], fails = false } = {}) => {
  const voices: FakeVoice[] = [];
  const source: PackSource = {
    list: async () => [], readText: async () => null,
    readBytes: async (path) => {
      if (readTime > 0) await new Promise((done) => setTimeout(done, readTime));
      const name = path.replace('/sounds/', '/').replace('.mp3', '');
      return missing.includes(name) ? null : new TextEncoder().encode(name);
    },
  };
  const box = new SoundBox(source, (bytes) => {
    const voice: FakeVoice = {
      name: text(bytes), state: 'new', volume: 1, loop: false, onended: null,
      play: async () => { if (fails) throw new Error('not a sound'); voice.state = 'on'; }, pause: () => { voice.state = 'off'; },
    };
    voices.push(voice);
    return voice;
  });
  box.use(['own', 'base']);
  const on = () => voices.filter(({ state }) => state === 'on').map(({ name }) => name.split('/')[1]);
  const started = () => voices.filter(({ state }) => state !== 'new').map(({ name }) => name);
  return { box, on, voices, started };
};
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

test('a new sound lets the one before die away', async () => {
  const { box, on, voices } = open();
  box.play('war');
  await wait(0);
  expect(on()).toEqual(['war']);
  box.play('peace');
  await wait(200);
  expect(on()).toEqual(['war', 'peace']);
  expect(voices[0]!.volume).toBeLessThan(0.8);
  expect(voices[1]!.volume).toBe(1);
  await wait(250);
  expect(on()).toEqual(['peace']);
});

test.each<SoundId>(['battle', 'battle-guns'])('a %s goes on under the next sound, but not under the next scene', async (battle) => {
  const { box, on } = open();
  box.playScene([{ id: battle, after: 0 }]);
  await wait(0);
  box.play('stop');
  await wait(1000);
  expect(on()).toEqual([battle, 'stop']);
  box.playScene([{ id: 'siege', after: 0 }]);
  await wait(1000);
  expect(on()).toEqual(['siege']);
});

test('the sounds of a scene come at their times and leave each other alone', async () => {
  const { box, on } = open();
  box.playScene([{ id: 'breach', after: 0 }, { id: 'battle', after: 700 }]);
  await wait(650);
  expect(on()).toEqual(['breach']);
  await wait(100);
  expect(on()).toEqual(['breach', 'battle']);
});

test('turned off, everything is silent at once, what is still to come as well', async () => {
  const { box, on } = open();
  box.playScene([{ id: 'breach', after: 0 }, { id: 'battle', after: 700 }]);
  await wait(10);
  box.setOn(false);
  expect(on()).toEqual([]);
  box.play('war');
  await wait(2000);
  expect(on()).toEqual([]);
  box.setOn(true);
  await wait(2000);
  expect(on()).toEqual([]);
});

test.each<[string, (box: SoundBox) => void]>([['turned off', (box) => box.setOn(false)], ['hushed', (box) => box.hush()], ['moved to another campaign', (box) => box.use(['third'])]])('%s while the file is being read, it stays silent', async (_, act) => {
  const { box, started } = open({ readTime: 300 });
  box.play('opening', { isLoop: true });
  await wait(100);
  act(box);
  await wait(2000);
  expect(started()).toEqual([]);
});

test('of two that are asked for while both are being read only the last one plays', async () => {
  const { box, started } = open({ readTime: 300 });
  box.play('war');
  await wait(100);
  box.play('peace');
  await wait(2000);
  expect(started()).toEqual(['own/peace']);
});

test('a missing sound is silent, and still ends the one before it', async () => {
  const { box, on } = open({ missing: ['own/peace', 'base/peace'] });
  box.play('war');
  await wait(0);
  box.play('peace');
  await wait(1000);
  expect(on()).toEqual([]);
});

test('a broken file disturbs nobody', async () => {
  const { box, on } = open({ fails: true });
  box.play('war');
  await wait(1000);
  expect(on()).toEqual([]);
});

test('the folder of the pack itself goes before the one it extends', async () => {
  const { box, started } = open({ missing: ['own/war'] });
  box.play('war');
  await wait(0);
  box.play('peace');
  await wait(0);
  expect(started()).toEqual(['base/war', 'own/peace']);
});

test('what goes round goes on until it is hushed', async () => {
  const { box, on, voices } = open();
  box.play('opening', { isLoop: true });
  await wait(0);
  expect(voices[0]!.loop).toBe(true);
  box.hush();
  await wait(450);
  expect(on()).toEqual([]);
});

test('what was read ahead starts at once', async () => {
  const { box, on } = open({ readTime: 300 });
  box.prepare(SOUNDS);
  await wait(400);
  box.play('battle');
  await wait(0);
  expect(on()).toEqual(['battle']);
});
