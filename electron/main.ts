import path from 'node:path';
import { app, BrowserWindow, ipcMain, Menu, systemPreferences } from 'electron';
import { gameMenu } from './menu.ts';
import { fsSource } from './packFiles.ts';
import { saveStore } from './saves.ts';
import { isNatural } from './scrollDirection.ts';

function packsDir(): string {
  if (app.isPackaged) return path.join(process.resourcesPath, 'packs');
  return process.env.PACKS_DIR ?? path.join(app.getAppPath(), 'packs');
}

function servePacks(): void {
  const source = fsSource(packsDir());
  ipcMain.handle('packs:list', (_event, dir: unknown) => source.list(String(dir)));
  ipcMain.handle('packs:readText', (_event, file: unknown) => source.readText(String(file)));
  ipcMain.handle('packs:readBytes', (_event, file: unknown) => source.readBytes(String(file)));
}

/** Whether the system scrolls a page along with the fingers. Only a Mac can be asked; elsewhere that is how touchpads come. */
function isScrollNatural(): boolean {
  if (process.platform !== 'darwin') return true;
  return isNatural(systemPreferences.getUserDefault('com.apple.swipescrolldirection', 'string'));
}

const writes = new Set<Promise<boolean>>();

function serveSaves(): void {
  const store = saveStore(path.join(app.getPath('userData'), 'saves'));
  ipcMain.handle('saves:read', (_event, id: unknown) => store.read(String(id)));
  ipcMain.handle('saves:write', async (_event, id: unknown, text: unknown) => {
    const write = store.write(String(id), String(text));
    writes.add(write);
    const isWritten = await write;
    writes.delete(write);
    return isWritten;
  });
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#0f1318',
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  // The game is a single local page: nothing may navigate away or open new windows.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());

  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl && !app.isPackaged) {
    void window.loadURL(devUrl);
    return;
  }
  void window.loadFile(path.join(import.meta.dirname, '../renderer/index.html'));
}

void app.whenReady().then(() => {
  Menu.setApplicationMenu(gameMenu(!app.isPackaged && process.env.ELECTRON_RENDERER_URL !== undefined));
  servePacks();
  serveSaves();
  ipcMain.handle('input:isScrollNatural', isScrollNatural);
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// A game that is being saved is finished first.
app.on('will-quit', (event) => {
  if (writes.size === 0) return;
  event.preventDefault();
  void Promise.allSettled(writes).then(() => app.quit());
});
