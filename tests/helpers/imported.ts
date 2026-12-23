import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Imports the mockup into a new temporary folder and returns it. */
export function importMockup(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'campaign-imported-'));
  execFileSync(process.execPath, ['tools/importMockup.mjs', '--out', dir]);
  return dir;
}
