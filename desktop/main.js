// Aufgaben – Desktop-Hülle (Electron)
const { app, BrowserWindow, shell, Menu, nativeTheme } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

// Nur eine Instanz zulassen
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

app.setAppUserModelId('io.github.aufgaben.desktop');
nativeTheme.themeSource = 'light';

const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');
function loadBounds() {
  try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { return { width: 1200, height: 800 }; }
}
function saveBounds(win) {
  try {
    const b = win.getNormalBounds();
    fs.writeFileSync(stateFile(), JSON.stringify({ ...b, maximized: win.isMaximized() }));
  } catch { /* egal */ }
}

let win;
function createWindow() {
  const b = loadBounds();
  win = new BrowserWindow({
    x: b.x, y: b.y, width: b.width || 1200, height: b.height || 800,
    minWidth: 720, minHeight: 500,
    title: 'Aufgaben',
    backgroundColor: '#fafafa',
    icon: path.join(__dirname, 'build', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });
  if (b.maximized) win.maximize();
  Menu.setApplicationMenu(null);

  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  win.once('ready-to-show', () => win.show());

  // Externe Links im Standardbrowser öffnen, keine Navigation weg von der App
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) e.preventDefault();
  });

  // Entwicklerwerkzeuge mit F12 / Strg+Umschalt+I, Neu laden mit F5
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) win.webContents.toggleDevTools();
    if (input.key === 'F5') win.webContents.reload();
  });

  win.on('close', () => saveBounds(win));
}

app.on('second-instance', () => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
