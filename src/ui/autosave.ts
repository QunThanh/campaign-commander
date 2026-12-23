/**
 * Writes the newest state of a game. Changes that arrive during a write wait, and only the last of them is
 * written. A state that could not be written is kept for flush(), which says whether everything is on disk.
 * `save` takes a function because turning a state into text costs time that skipped states can spare.
 */
export function createAutosave(write: (text: string) => Promise<boolean>, onFailed: () => void): { save(text: () => string): void; flush(): Promise<boolean> } {
  let next: (() => string) | null = null;
  let failed: (() => string) | null = null;
  let running: Promise<void> | null = null;

  const isWritten = async (text: () => string): Promise<boolean> => {
    try {
      return await write(text());
    } catch {
      return false;
    }
  };
  const work = async () => {
    while (next) {
      const text = next;
      next = null;
      failed = (await isWritten(text)) ? null : text;
      if (failed) onFailed();
    }
    running = null;
  };

  return {
    save(text) {
      next = text;
      running ??= work();
    },
    async flush() {
      await running;
      if (!failed) return true;
      next ??= failed;
      running ??= work();
      await running;
      return failed === null;
    },
  };
}
