// Stellt der Web-Oberfläche minimal bereit, dass sie in der Desktop-App läuft.
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('todoDesktop', {
  isDesktop: true,
  platform: process.platform,
});
