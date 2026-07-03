const { app, BrowserWindow, Menu, globalShortcut, ipcMain, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_STATE = {
  bounds: { width: 700, height: 80 },
  mode: 'black',
  locked: false
};

let win;
let state = { ...DEFAULT_STATE, bounds: { ...DEFAULT_STATE.bounds } };
let lastMenuAt = 0;

function getStatePath() {
  return path.join(app.getPath('userData'), 'window-state.json');
}

function loadState() {
  try {
    const saved = JSON.parse(fs.readFileSync(getStatePath(), 'utf8'));
    state = {
      ...DEFAULT_STATE,
      ...saved,
      bounds: { ...DEFAULT_STATE.bounds, ...(saved.bounds || {}) }
    };
  } catch {
    state = { ...DEFAULT_STATE, bounds: { ...DEFAULT_STATE.bounds } };
  }
}

function saveState() {
  if (!win || win.isDestroyed()) return;

  state.bounds = win.getBounds();
  fs.writeFileSync(getStatePath(), JSON.stringify(state, null, 2));
}

function keepAboveFullscreen() {
  if (!win || win.isDestroyed()) return;

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.moveTop();
}

function applyMode(mode) {
  if (!win || win.isDestroyed()) return;

  state.mode = mode;

  if (mode === 'blur' && process.platform === 'darwin') {
    win.setVibrancy('under-window');
    win.setBackgroundColor('#00000000');
  } else {
    win.setVibrancy(null);
    win.setBackgroundColor(mode === 'white' ? '#ffffff' : '#000000');
  }

  win.webContents.send('state-changed', state);
  saveState();
}

function applyLock(locked) {
  if (!win || win.isDestroyed()) return;

  state.locked = locked;
  win.setMovable(!locked);
  win.setResizable(!locked);
  win.webContents.send('state-changed', state);
  saveState();
}

function toggleLock() {
  applyLock(!state.locked);
}

function showCover({ focus = false } = {}) {
  if (!win || win.isDestroyed()) {
    createWindow();
    return;
  }

  keepAboveFullscreen();

  if (focus) {
    win.show();
    app.focus({ steal: true });
  } else {
    win.showInactive();
  }

  keepAboveFullscreen();
}

function toggleCover() {
  if (!win || win.isDestroyed()) {
    createWindow();
    return;
  }

  if (win.isVisible()) {
    win.hide();
    return;
  }

  showCover();
}

function showHelpOverlay() {
  showCover({ focus: true });
  win?.webContents.send('show-help');
}

function getInitialBounds() {
  const display = screen.getPrimaryDisplay().workArea;
  const width = state.bounds.width || DEFAULT_STATE.bounds.width;
  const height = state.bounds.height || DEFAULT_STATE.bounds.height;
  const x = Number.isFinite(state.bounds.x) ? state.bounds.x : Math.round(display.x + (display.width - width) / 2);
  const y = Number.isFinite(state.bounds.y) ? state.bounds.y : Math.round(display.y + display.height * 0.72);

  return clampBounds({ x, y, width, height });
}

function buildColorMenu() {
  return Menu.buildFromTemplate([
    {
      label: 'Black',
      type: 'radio',
      checked: state.mode === 'black',
      click: () => applyMode('black')
    },
    {
      label: 'White',
      type: 'radio',
      checked: state.mode === 'white',
      click: () => applyMode('white')
    },
    {
      label: 'Blur',
      type: 'radio',
      checked: state.mode === 'blur',
      click: () => applyMode('blur')
    },
    { type: 'separator' },
    {
      label: 'Help / Shortcuts',
      click: showHelpOverlay
    }
  ]);
}

function showColorMenu(event) {
  event?.preventDefault?.();

  const now = Date.now();
  if (now - lastMenuAt < 160) return;
  lastMenuAt = now;

  showCover({ focus: true });
  buildColorMenu().popup({ window: win });
}

function clampBounds(bounds) {
  const area = screen.getDisplayMatching(bounds).workArea;
  const width = Math.max(160, Math.round(bounds.width));
  const height = Math.max(36, Math.round(bounds.height));
  const x = Math.round(Math.min(Math.max(bounds.x, area.x - width + 48), area.x + area.width - 48));
  const y = Math.round(Math.min(Math.max(bounds.y, area.y), area.y + area.height - 36));

  return { x, y, width, height };
}

function createWindow() {
  loadState();

  win = new BrowserWindow({
    ...getInitialBounds(),
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: true,
    movable: true,
    hasShadow: false,
    skipTaskbar: true,
    fullscreenable: false,
    visualEffectState: 'active',
    type: process.platform === 'darwin' ? 'panel' : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  keepAboveFullscreen();
  win.loadFile('index.html');
  applyMode(state.mode);
  applyLock(state.locked);

  win.webContents.on('context-menu', showColorMenu);
  win.on('move', saveState);
  win.on('resize', saveState);
  win.on('close', saveState);
  win.on('closed', () => {
    win = null;
  });
}

app.whenReady().then(() => {
  createWindow();

  if (!globalShortcut.register('Command+Shift+C', toggleCover)) {
    console.warn('Failed to register global shortcut: Command+Shift+C');
  }
  if (!globalShortcut.register('Alt+K', () => showColorMenu())) {
    console.warn('Failed to register global shortcut: Alt+K');
  }

  const appMenu = Menu.buildFromTemplate([
    {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Hide / Show Cover', accelerator: 'Command+H', click: toggleCover },
        { label: 'Show / Hide Cover', accelerator: 'Command+Shift+C', click: toggleCover },
        { label: 'Color Menu', accelerator: 'Alt+K', click: () => showColorMenu() },
        { label: 'Help / Shortcuts', click: showHelpOverlay },
        { label: 'Lock / Unlock', accelerator: 'Command+L', click: toggleLock },
        { type: 'separator' },
        { role: 'quit' }
      ]
    }
  ]);

  Menu.setApplicationMenu(appMenu);
});

app.on('before-quit', () => {
  if (win && !win.isDestroyed()) {
    saveState();
  }

  BrowserWindow.getAllWindows().forEach((browserWindow) => {
    if (!browserWindow.isDestroyed()) {
      browserWindow.destroy();
    }
  });

  win = null;
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  app.quit();
});

ipcMain.handle('get-state', () => state);
ipcMain.on('show-color-menu', showColorMenu);
ipcMain.on('toggle-lock', toggleLock);

ipcMain.on('move-window', (_event, delta) => {
  if (state.locked || !win || win.isDestroyed()) return;

  const bounds = win.getBounds();
  win.setBounds(clampBounds({
    ...bounds,
    x: bounds.x + delta.dx,
    y: bounds.y + delta.dy
  }));
  saveState();
});

ipcMain.on('resize-window', (_event, payload) => {
  if (state.locked || !win || win.isDestroyed()) return;

  const { edge, dx, dy } = payload;
  const current = win.getBounds();
  let next = { ...current };

  if (edge.includes('e')) next.width = current.width + dx;
  if (edge.includes('s')) next.height = current.height + dy;
  if (edge.includes('w')) {
    next.x = current.x + dx;
    next.width = current.width - dx;
  }
  if (edge.includes('n')) {
    next.y = current.y + dy;
    next.height = current.height - dy;
  }

  win.setBounds(clampBounds(next));
  saveState();
});
