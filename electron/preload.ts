import { contextBridge, ipcRenderer } from 'electron';
import type { PackSource } from '../src/core/packs/source.ts';
import type { SaveStore } from './saves.ts';

const packs: PackSource = {
  list: (dir) => ipcRenderer.invoke('packs:list', dir),
  readText: (path) => ipcRenderer.invoke('packs:readText', path),
  readBytes: (path) => ipcRenderer.invoke('packs:readBytes', path),
};

const saves: SaveStore = {
  read: (id) => ipcRenderer.invoke('saves:read', id),
  write: (id, text) => ipcRenderer.invoke('saves:write', id, text),
};

contextBridge.exposeInMainWorld('packs', packs);
contextBridge.exposeInMainWorld('saves', saves);
contextBridge.exposeInMainWorld('isScrollNatural', (): Promise<boolean> => ipcRenderer.invoke('input:isScrollNatural'));
contextBridge.exposeInMainWorld('isE2E', process.env.E2E === '1');
