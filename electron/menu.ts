import { Menu, type MenuItemConstructorOptions } from 'electron';

/**
 * The default menu without what reloads the page or changes its size: holding Cmd shows the keys of the game, and
 * whoever presses one of them then would lose the game on the screen.
 */
export function gameMenu(isDev: boolean): Menu {
  const dev: MenuItemConstructorOptions[] = isDev ? [{ type: 'separator' }, { role: 'reload' }, { role: 'toggleDevTools' }] : [];
  return Menu.buildFromTemplate([
    { role: process.platform === 'darwin' ? 'appMenu' : 'fileMenu' },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }, ...dev] },
    { role: 'windowMenu' },
  ]);
}
