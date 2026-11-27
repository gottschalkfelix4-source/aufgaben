// Erzeugt Screenshots der App für die README.
// Aufruf: desktop/node_modules/.bin/electron scripts/screenshot.cjs
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'docs');

// Eigenes, leeres Profil, damit vorhandene Daten unberührt bleiben
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'aufgaben-shot-')));
app.commandLine.appendSwitch('force-device-scale-factor', '2');

const wait = ms => new Promise(r => setTimeout(r, ms));

const shots = [
  {
    file: 'screenshot.png',
    // „Mein Tag“ mit geöffneter Detailansicht
    script: `document.querySelector('[data-nav="myday"]').click();
      document.querySelector('.task .task-body').click();`,
  },
  {
    file: 'screenshot-liste.png',
    // Eigene Liste mit Design und erledigten Aufgaben
    script: `document.querySelector('[data-nav="welcome-list"]').click();
      document.querySelector('.completed-header')?.click();`,
  },
];

app.whenReady().then(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const win = new BrowserWindow({ width: 1280, height: 780, show: false, webPreferences: { contextIsolation: true, backgroundThrottling: false } });
  await win.loadFile(path.join(root, 'app', 'index.html'));
  // Animationen aus, damit nichts mitten im Übergang aufgenommen wird
  await win.webContents.insertCSS('*,*::before,*::after{transition:none!important;animation:none!important}');
  await wait(800);
  for (const s of shots) {
    await win.webContents.executeJavaScript(s.script);
    await wait(700);
    // Ein verstecktes Fenster liefert beim ersten Aufnehmen oft noch das alte Bild
    win.webContents.invalidate();
    await win.webContents.capturePage();
    await wait(400);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(outDir, s.file), img.toPNG());
    console.log('Screenshot:', path.join('docs', s.file), img.getSize());
  }
  app.quit();
});
