import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { PackSource } from '../src/core/packs/source.ts';

/** Turns a "/"-separated path into an absolute one, or null when it would leave `root`. */
export function resolveInside(root: string, rel: string): string | null {
  if (/[\\:\0]/.test(rel) || rel.startsWith('/')) return null;
  const full = path.resolve(root, ...rel.split('/'));
  if (full === path.resolve(root)) return full;
  return full.startsWith(path.resolve(root) + path.sep) ? full : null;
}

const orNull = async <T>(read: Promise<T>): Promise<T | null> => {
  try {
    return await read;
  } catch {
    return null;
  }
};

/** A PackSource that reads a folder on disk. */
export function fsSource(root: string): PackSource {
  const at = async <T>(rel: string, read: (full: string) => Promise<T>): Promise<T | null> => {
    const full = resolveInside(root, rel);
    return full === null ? null : orNull(read(full));
  };
  return {
    list: async (dir) => (await at(dir, (full) => readdir(full))) ?? [],
    readText: (rel) => at(rel, (full) => readFile(full, 'utf8')),
    readBytes: (rel) => at(rel, async (full) => new Uint8Array(await readFile(full))),
  };
}
