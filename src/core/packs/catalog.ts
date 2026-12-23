import { Checker } from './checker.ts';
import type { PackSource } from './source.ts';
import { PACK_TYPES, type Catalog, type PackEntry, type PackIssue, type PackManifest, type PackType } from './types.ts';

async function readManifest(source: PackSource, type: PackType, dir: string, issues: PackIssue[]): Promise<PackEntry | null> {
  const path = `${dir}/pack.json`;
  const found: PackIssue[] = [];
  const check = new Checker(dir, path, found);
  const json = check.parse(await source.readText(path));
  if (!json) {
    issues.push(...found);
    return null;
  }
  const manifest: PackManifest = { id: check.id(json.id, 'id'), type, name: check.text(json.name, 'name'), format: 1 };
  if (json.type !== type) check.error('type', `Gói nằm trong "packs/${type}" nên type phải là "${type}".`);
  if (json.format !== 1) check.error('format', 'Bản game này chỉ đọc được gói có format là 1.');
  if (json.extends !== undefined) manifest.extends = check.id(json.extends, 'extends');
  if (json.order !== undefined) manifest.order = check.number(json.order, 'order');
  issues.push(...found);
  return found.length > 0 ? null : { dir, manifest };
}

/** Names inside packs/<type> that are pack folders. Loose files such as README.md are not packs. */
async function packFolders(source: PackSource, type: PackType): Promise<string[]> {
  const names = (await source.list(type)).filter((name) => !name.startsWith('.')).sort();
  const isFolder = await Promise.all(names.map(async (name) => !name.includes('.') || (await source.list(`${type}/${name}`)).length > 0));
  return names.filter((_, i) => isFolder[i]);
}

/** Finds every pack. A bad pack is reported and left out; the others stay usable. */
export async function loadCatalog(source: PackSource): Promise<Catalog> {
  const issues: PackIssue[] = [];
  const packs = Object.fromEntries(PACK_TYPES.map((type) => [type, new Map<string, PackEntry>()])) as Catalog['packs'];

  for (const type of PACK_TYPES) {
    const folders = await packFolders(source, type);
    const read = await Promise.all(folders.map((name) => readManifest(source, type, `${type}/${name}`, issues)));
    const entries = read.filter((entry) => entry !== null);
    entries.sort((a, b) => (a.manifest.order ?? Infinity) - (b.manifest.order ?? Infinity) || a.manifest.name.localeCompare(b.manifest.name, 'vi') || 0);

    for (const entry of entries) {
      const { id } = entry.manifest;
      const same = entries.filter((other) => other.manifest.id === id);
      if (same.length === 1) {
        packs[type].set(id, entry);
        continue;
      }
      // Report a clash once, from its first folder.
      if (same[0] !== entry) continue;
      const dirs = same.map((other) => other.dir).sort();
      new Checker(entry.dir, `${entry.dir}/pack.json`, issues).error('id', `Mã "${id}" bị trùng ở các thư mục: ${dirs.join(', ')}. Hãy đổi id của bản sao.`);
    }
  }
  return { packs, issues };
}
