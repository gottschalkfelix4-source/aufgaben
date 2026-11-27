// Kopiert die Web-Oberfläche (app/) in die Desktop-App (desktop/app/).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'app');
const dst = path.join(root, 'desktop', 'app');

fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true });
console.log('Web-Oberfläche nach desktop/app kopiert.');
