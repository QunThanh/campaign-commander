import { expect, test, vi } from 'vitest';
import { createAutosave } from '../../src/ui/autosave.ts';

/** A disk that finishes each write when told to. */
const slowDisk = () => {
  const written: string[] = [];
  const waiting: ((ok: boolean) => void)[] = [];
  const write = (text: string) => { written.push(text); return new Promise<boolean>((done) => waiting.push(done)); };
  return { write, written, finish: async (ok = true) => { waiting.shift()?.(ok); await new Promise((done) => setTimeout(done)); } };
};

test('many changes during a write lead to one more write, with the newest state', async () => {
  const { write, written, finish } = slowDisk();
  const auto = createAutosave(write, vi.fn());
  const texts = ['1', '2', '3', '4'].map((text) => vi.fn(() => text));
  for (const text of texts) auto.save(text);
  expect(written).toEqual(['1']);
  await finish();
  expect(written).toEqual(['1', '4']);
  await finish();
  expect(written).toEqual(['1', '4']);
  // Turning a state into text takes time, so states that are skipped are never turned into text.
  expect(texts.map((text) => text.mock.calls.length)).toEqual([1, 0, 0, 1]);
});

test('flush waits for everything that is still to be written', async () => {
  const { write, written, finish } = slowDisk();
  const auto = createAutosave(write, vi.fn());
  await auto.flush();
  auto.save(() => '1');
  auto.save(() => '2');
  const done = vi.fn();
  void auto.flush().then(done);
  await finish();
  expect(done).not.toHaveBeenCalled();
  await finish();
  expect(done).toHaveBeenCalled();
  expect(written).toEqual(['1', '2']);
});

test('a failed write is reported, and the next change is written again', async () => {
  const onFailed = vi.fn();
  const write = vi.fn<(text: string) => Promise<boolean>>().mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('disk')).mockResolvedValue(true);
  const auto = createAutosave(write, onFailed);
  for (const text of ['1', '2', '3']) {
    auto.save(() => text);
    await new Promise((done) => setTimeout(done));
  }
  expect(write.mock.calls).toEqual([['1'], ['2'], ['3']]);
  expect(onFailed).toHaveBeenCalledTimes(2);
});

test('flush tries a failed write again and says whether everything is on disk', async () => {
  let hasRoom = false;
  const written: string[] = [];
  const auto = createAutosave(async (text) => { if (hasRoom) written.push(text); return hasRoom; }, vi.fn());
  auto.save(() => '1');
  expect(await auto.flush()).toBe(false);
  expect(await auto.flush()).toBe(false);
  hasRoom = true;
  expect(await auto.flush()).toBe(true);
  expect(await auto.flush()).toBe(true);
  expect(written).toEqual(['1']);
});

test('a newer state takes the place of the one that failed', async () => {
  const write = vi.fn<(text: string) => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValue(true);
  const auto = createAutosave(write, vi.fn());
  auto.save(() => '1');
  auto.save(() => '2');
  expect(await auto.flush()).toBe(true);
  expect(write.mock.calls).toEqual([['1'], ['2']]);
});
