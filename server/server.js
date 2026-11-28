// Aufgaben – Sync-Server mit Benutzerkonten und Web-Oberfläche
// Keine externen Abhängigkeiten: nutzt nur Node.js-Bordmittel (http, crypto, sqlite).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import webpush from 'web-push';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/* ---------------------------------------------------------
   Konfiguration (über Umgebungsvariablen)
   --------------------------------------------------------- */
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const APP_DIR = path.resolve(process.env.APP_DIR || path.join(__dirname, '..', 'app'));
const ENV_REGISTRATION = (process.env.ALLOW_REGISTRATION ?? 'true').toLowerCase() !== 'false';
const SESSION_DAYS = Number(process.env.SESSION_DAYS || 90);
const MAX_BODY = 8 * 1024 * 1024;
const TOMBSTONE_DAYS = 120;

fs.mkdirSync(DATA_DIR, { recursive: true });

/* ---------------------------------------------------------
   Datenbank
   --------------------------------------------------------- */
const db = new DatabaseSync(path.join(DATA_DIR, 'aufgaben.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    pass_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    last_seen INTEGER NOT NULL,
    client TEXT
  );
  CREATE TABLE IF NOT EXISTS docs (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data TEXT NOT NULL,
    rev INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS push_subs (
    endpoint TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    client TEXT,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS reminders (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    task_id TEXT NOT NULL,
    at INTEGER NOT NULL,
    title TEXT NOT NULL,
    sent INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, task_id, at)
  );
  CREATE INDEX IF NOT EXISTS reminders_due ON reminders (sent, at);
  CREATE TABLE IF NOT EXISTS dead_subs (
    endpoint TEXT PRIMARY KEY,
    at INTEGER NOT NULL
  );
`);
// Spalten nachrüsten (ältere Datenbanken)
for (const [table, col, def] of [
  ['reminders', 'attempts', 'INTEGER NOT NULL DEFAULT 0'],
  ['reminders', 'next_try', 'INTEGER'],
  ['reminders', 'pending_subs', 'TEXT'],
  ['push_subs', 'last_ok', 'INTEGER'],
  ['push_subs', 'last_error', 'TEXT'],
  ['push_subs', 'fail_count', 'INTEGER NOT NULL DEFAULT 0'],
]) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}

const q = {
  userCount: db.prepare('SELECT COUNT(*) AS n FROM users'),
  userByName: db.prepare('SELECT * FROM users WHERE username = ?'),
  userById: db.prepare('SELECT * FROM users WHERE id = ?'),
  insertUser: db.prepare('INSERT INTO users (username, display_name, pass_hash, salt, is_admin, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
  updatePass: db.prepare('UPDATE users SET pass_hash = ?, salt = ? WHERE id = ?'),
  updateName: db.prepare('UPDATE users SET display_name = ? WHERE id = ?'),
  setAdmin: db.prepare('UPDATE users SET is_admin = ? WHERE id = ?'),
  deleteUser: db.prepare('DELETE FROM users WHERE id = ?'),
  listUsers: db.prepare(`SELECT u.id, u.username, u.display_name, u.is_admin, u.created_at,
      (SELECT MAX(last_seen) FROM sessions s WHERE s.user_id = u.id) AS last_seen,
      d.updated_at AS synced_at
    FROM users u LEFT JOIN docs d ON d.user_id = u.id ORDER BY u.created_at`),
  adminCount: db.prepare('SELECT COUNT(*) AS n FROM users WHERE is_admin = 1'),
  insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_seen, client) VALUES (?, ?, ?, ?, ?)'),
  sessionByHash: db.prepare('SELECT * FROM sessions WHERE token_hash = ?'),
  touchSession: db.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
  deleteUserSessions: db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?'),
  purgeSessions: db.prepare('DELETE FROM sessions WHERE last_seen < ?'),
  getDoc: db.prepare('SELECT * FROM docs WHERE user_id = ?'),
  upsertDoc: db.prepare(`INSERT INTO docs (user_id, data, rev, updated_at) VALUES (?, ?, 1, ?)
    ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, rev = docs.rev + 1, updated_at = excluded.updated_at`),
  upsertSub: db.prepare(`INSERT INTO push_subs (endpoint, user_id, p256dh, auth, client, created_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, client = excluded.client`),
  deleteSub: db.prepare('DELETE FROM push_subs WHERE endpoint = ?'),
  deleteUserSub: db.prepare('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?'),
  subsByUser: db.prepare('SELECT * FROM push_subs WHERE user_id = ?'),
  subCount: db.prepare('SELECT COUNT(*) AS n FROM push_subs WHERE user_id = ?'),
  insertReminder: db.prepare('INSERT OR IGNORE INTO reminders (user_id, task_id, at, title, sent) VALUES (?, ?, ?, ?, ?)'),
  updateReminderTitle: db.prepare('UPDATE reminders SET title = ? WHERE user_id = ? AND task_id = ? AND at = ?'),
  pendingByUser: db.prepare('SELECT task_id, at FROM reminders WHERE user_id = ? AND sent = 0'),
  deleteReminder: db.prepare('DELETE FROM reminders WHERE user_id = ? AND task_id = ? AND at = ?'),
  dueReminders: db.prepare('SELECT * FROM reminders WHERE sent = 0 AND at <= ? AND (next_try IS NULL OR next_try <= ?) ORDER BY at LIMIT 200'),
  markSent: db.prepare('UPDATE reminders SET sent = 1 WHERE user_id = ? AND task_id = ? AND at = ?'),
  purgeReminders: db.prepare('DELETE FROM reminders WHERE at < ?'),
  purgeDead: db.prepare('DELETE FROM dead_subs WHERE at < ?'),
  subsList: db.prepare('SELECT endpoint, client, created_at, last_ok, last_error, fail_count FROM push_subs WHERE user_id = ? ORDER BY created_at'),
  getSetting: db.prepare('SELECT value FROM settings WHERE key = ?'),
  setSetting: db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
};

const registrationOpen = () => {
  const row = q.getSetting.get('allow_registration');
  return row ? row.value === 'true' : ENV_REGISTRATION;
};

/* ---------------------------------------------------------
   Passwörter und Sitzungen
   --------------------------------------------------------- */
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return { hash, salt };
}
function verifyPassword(password, user) {
  const { hash } = hashPassword(password, user.salt);
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(user.pass_hash, 'hex'));
}
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');

function createSession(userId, client) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  q.insertSession.run(sha256(token), userId, now, now, String(client || '').slice(0, 200));
  return token;
}

function publicUser(u) {
  return { id: u.id, username: u.username, displayName: u.display_name, isAdmin: !!u.is_admin, createdAt: u.created_at };
}

// Einfache Bremse gegen Passwort-Raten
const attempts = new Map();
function tooManyAttempts(key) {
  const now = Date.now();
  const a = attempts.get(key) || { n: 0, t: now };
  if (now - a.t > 15 * 60 * 1000) { a.n = 0; a.t = now; }
  return a.n >= 10;
}
function noteFailure(key) {
  const now = Date.now();
  const a = attempts.get(key) || { n: 0, t: now };
  a.n++; attempts.set(key, a);
}

/* ---------------------------------------------------------
   Zusammenführen der Daten (Sync)
   Jede Liste/Aufgabe trägt "updatedAt"; die neuere Fassung gewinnt.
   Gelöschte Einträge werden als Grabstein (id -> Zeitpunkt) geführt.
   --------------------------------------------------------- */
const emptyDoc = () => ({ lists: [], tasks: [], tombstones: {}, themes: {}, themesUpdatedAt: 0 });

function sanitizeDoc(d) {
  const out = emptyDoc();
  if (!d || typeof d !== 'object') return out;
  const okItem = x => x && typeof x === 'object' && typeof x.id === 'string' && x.id.length <= 100;
  out.lists = Array.isArray(d.lists) ? d.lists.filter(okItem) : [];
  out.tasks = Array.isArray(d.tasks) ? d.tasks.filter(okItem) : [];
  if (d.tombstones && typeof d.tombstones === 'object') {
    for (const [k, v] of Object.entries(d.tombstones)) if (typeof v === 'number') out.tombstones[k] = v;
  }
  if (d.themes && typeof d.themes === 'object') out.themes = d.themes;
  out.themesUpdatedAt = Number(d.themesUpdatedAt) || 0;
  return out;
}

function mergeDocs(a, b) {
  const tomb = { ...a.tombstones };
  for (const [k, v] of Object.entries(b.tombstones)) tomb[k] = Math.max(tomb[k] || 0, v);
  const cutoff = Date.now() - TOMBSTONE_DAYS * 86400000;
  for (const [k, v] of Object.entries(tomb)) if (v < cutoff) delete tomb[k];

  const mergeItems = (x, y) => {
    const map = new Map();
    for (const it of [...x, ...y]) {
      const cur = map.get(it.id);
      if (!cur || (it.updatedAt || 0) > (cur.updatedAt || 0)) map.set(it.id, it);
    }
    return [...map.values()].filter(it => !(tomb[it.id] && tomb[it.id] >= (it.updatedAt || 0)));
  };

  const newerThemes = b.themesUpdatedAt > a.themesUpdatedAt;
  return {
    lists: mergeItems(a.lists, b.lists),
    tasks: mergeItems(a.tasks, b.tasks),
    tombstones: tomb,
    themes: newerThemes ? b.themes : a.themes,
    themesUpdatedAt: Math.max(a.themesUpdatedAt, b.themesUpdatedAt),
  };
}

/* ---------------------------------------------------------
   Web Push (Erinnerungen aufs Handy, auch bei geschlossener App)
   --------------------------------------------------------- */
// Schlüsselpaar einmalig erzeugen und speichern (oder per Umgebungsvariable vorgeben)
let vapid = {
  publicKey: process.env.VAPID_PUBLIC_KEY || q.getSetting.get('vapid_public')?.value,
  privateKey: process.env.VAPID_PRIVATE_KEY || q.getSetting.get('vapid_private')?.value,
};
if (!vapid.publicKey || !vapid.privateKey) {
  vapid = webpush.generateVAPIDKeys();
  q.setSetting.run('vapid_public', vapid.publicKey);
  q.setSetting.run('vapid_private', vapid.privateKey);
}
// Apple verlangt eine gültige Kontaktangabe (mailto: oder https:)
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'https://github.com/gottschalkfelix4-source/aufgaben';
webpush.setVapidDetails(VAPID_SUBJECT, vapid.publicKey, vapid.privateKey);

// Ergebnis pro Gerät festhalten, damit man sieht, ob Push wirklich ankommt
const markSubOk = db.prepare('UPDATE push_subs SET last_ok = ?, last_error = NULL, fail_count = 0 WHERE endpoint = ?');
const markSubErr = db.prepare('UPDATE push_subs SET last_error = ?, fail_count = fail_count + 1 WHERE endpoint = ?');
const addDead = db.prepare('INSERT OR REPLACE INTO dead_subs (endpoint, at) VALUES (?, ?)');
const isDead = db.prepare('SELECT 1 FROM dead_subs WHERE endpoint = ?');
const clearDead = db.prepare('DELETE FROM dead_subs WHERE endpoint = ?');

const svcName = ep => { try { const h = new URL(ep).hostname; return /apple/.test(h) ? 'Apple' : /google|fcm/.test(h) ? 'Google' : /mozilla/.test(h) ? 'Mozilla' : /windows|notify/.test(h) ? 'Microsoft' : h; } catch { return '?'; } };
const logPush = (...a) => console.log(new Date().toISOString(), '[Push]', ...a);

async function pushToUser(userId, payload, { ttl = 24 * 3600, only = null } = {}) {
  // only: nur diese Geräte (Endpunkte) erneut versuchen
  const subs = q.subsByUser.all(userId).filter(s => !only || only.includes(s.endpoint));
  let ok = 0, transient = 0;
  const failed = [];
  await Promise.all(subs.map(async s => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
        {
          TTL: ttl,          // so lange hält Apple/Google die Nachricht, falls das Handy offline ist
          urgency: 'high',   // sofort zustellen, auch im Stromsparmodus
          topic: payload.tag ? String(payload.tag).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) : undefined,
          timeout: 15000,
        },
      );
      ok++;
      markSubOk.run(Date.now(), s.endpoint);
      logPush(`zugestellt an ${s.client || 'Gerät'} über ${svcName(s.endpoint)} (Konto ${userId}, „${payload.tag || ''}“)`);
    } catch (e) {
      const code = e.statusCode || 0;
      if (code === 404 || code === 410) {
        // Abo ist abgelaufen: entfernen und merken, damit das Gerät sich neu anmeldet
        q.deleteSub.run(s.endpoint);
        addDead.run(s.endpoint, Date.now());
        logPush(`Abo abgelaufen (${code}) bei ${s.client || 'Gerät'} über ${svcName(s.endpoint)} – Gerät muss sich neu anmelden`);
      } else {
        // 429/5xx/Netzwerk: später erneut versuchen
        transient++;
        failed.push(s.endpoint);
        markSubErr.run(`${code || 'Netzwerk'} ${String(e.body || e.message || '').slice(0, 120)}`, s.endpoint);
        logPush(`FEHLER ${code || 'Netzwerk'} bei ${s.client || 'Gerät'} über ${svcName(s.endpoint)}: ${String(e.body || e.message || '').trim()}`);
      }
    }
  }));
  if (!subs.length) logPush(`Konto ${userId} hat kein Gerät für Benachrichtigungen angemeldet („${payload.tag || ''}“ nicht verschickt)`);
  return { sent: ok, total: subs.length, transient, failed };
}

// Erinnerungen aus dem Aufgabenstand eines Kontos übernehmen
function indexReminders(userId, doc) {
  const now = Date.now();
  const wanted = new Map();
  for (const t of doc.tasks) {
    const at = Number(t.reminderAt);
    if (!at || t.done || at < now - 3600000) continue;
    wanted.set(`${t.id}|${at}`, { id: t.id, at, title: String(t.title || 'Aufgabe').slice(0, 200), fired: !!t.reminderFired });
  }
  for (const r of q.pendingByUser.all(userId)) {
    if (!wanted.has(`${r.task_id}|${r.at}`)) q.deleteReminder.run(userId, r.task_id, r.at);
  }
  for (const w of wanted.values()) {
    // Immer pushen – auch wenn ein anderes, geöffnetes Gerät die Erinnerung schon gezeigt hat.
    // Nur sehr alte, bereits gezeigte Erinnerungen nicht nachträglich schicken.
    const stale = w.fired && w.at < now - 15 * 60000;
    const ins = q.insertReminder.run(userId, w.id, w.at, w.title, stale ? 1 : 0);
    if (ins.changes) logPush(`Erinnerung erfasst für Konto ${userId}: fällig ${new Date(w.at).toISOString()} (in ${Math.round((w.at - now) / 60000)} min)`);
    q.updateReminderTitle.run(w.title, userId, w.id, w.at);
  }
  scheduleNext();
}

// Wartezeiten zwischen erneuten Versuchen, wenn kein Gerät erreicht wurde
const RETRY = [30e3, 2 * 60e3, 5 * 60e3, 15 * 60e3, 30 * 60e3, 60 * 60e3];
const retryLater = db.prepare('UPDATE reminders SET attempts = attempts + 1, next_try = ?, pending_subs = ? WHERE user_id = ? AND task_id = ? AND at = ?');

let checking = false;
async function sendDueReminders() {
  if (checking) return;
  checking = true;
  try {
    const now = Date.now();
    for (const r of q.dueReminders.all(now, now)) {
      if (now - r.at > 12 * 3600000) { q.markSent.run(r.user_id, r.task_id, r.at); continue; } // zu alt
      // Beim ersten Versuch alle Geräte, danach nur die, die gestört waren
      const only = r.pending_subs ? JSON.parse(r.pending_subs) : null;
      const res = await pushToUser(r.user_id, {
        title: 'Erinnerung', body: r.title, tag: 'rem-' + r.task_id, taskId: r.task_id,
        url: '/?task=' + encodeURIComponent(r.task_id), at: r.at,
      }, { only });
      if (!res.failed.length || r.attempts >= RETRY.length) {
        q.markSent.run(r.user_id, r.task_id, r.at);
      } else {
        retryLater.run(now + RETRY[r.attempts], JSON.stringify(res.failed), r.user_id, r.task_id, r.at);
      }
    }
  } catch (e) {
    console.error('Erinnerungen:', e);
  } finally {
    checking = false;
    scheduleNext();
  }
}

// Genau zum nächsten fälligen Zeitpunkt aufwachen (statt nur alle paar Sekunden nachzusehen)
const nextDue = db.prepare('SELECT MIN(COALESCE(next_try, at)) AS t FROM reminders WHERE sent = 0');
let wakeTimer = null;
function scheduleNext() {
  clearTimeout(wakeTimer);
  const t = nextDue.get()?.t;
  if (!t) return;
  const delay = Math.max(0, Math.min(t - Date.now(), 60000));
  wakeTimer = setTimeout(sendDueReminders, delay);
  wakeTimer.unref();
}
setInterval(sendDueReminders, 30000).unref(); // Sicherheitsnetz
scheduleNext();
setInterval(() => { q.purgeReminders.run(Date.now() - 30 * 86400000); q.purgeDead.run(Date.now() - 90 * 86400000); }, 24 * 3600 * 1000).unref();

/* ---------------------------------------------------------
   Live-Benachrichtigungen (Server-Sent Events)
   --------------------------------------------------------- */
const streams = new Map(); // userId -> Set<res>
function notify(userId, rev) {
  const set = streams.get(userId);
  if (!set) return;
  const msg = `data: ${JSON.stringify({ rev })}\n\n`;
  for (const res of set) res.write(msg);
}

/* ---------------------------------------------------------
   HTTP-Hilfen
   --------------------------------------------------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};
// Der Service Worker darf nie aus einem Cache kommen, sonst kommen Updates nicht an
const NO_CACHE = new Set(['/sw.js', '/manifest.webmanifest', '/index.html']);

function send(res, status, body, headers = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': typeof body === 'object' && !Buffer.isBuffer(body) ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(data);
}
const fail = (res, status, message) => send(res, status, { error: message });

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('Anfrage zu groß'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('Ungültiges JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function authUser(req) {
  const h = req.headers.authorization || '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const th = sha256(m[1].trim());
  const s = q.sessionByHash.get(th);
  if (!s) return null;
  if (Date.now() - s.last_seen > SESSION_DAYS * 86400000) { q.deleteSession.run(th); return null; }
  if (Date.now() - s.last_seen > 60000) q.touchSession.run(Date.now(), th);
  const u = q.userById.get(s.user_id);
  return u ? { user: u, tokenHash: th } : null;
}

const clientIp = req => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';

function validCredentials(username, password) {
  if (typeof username !== 'string' || !/^[a-zA-Z0-9._-]{3,32}$/.test(username)) return 'Benutzername: 3–32 Zeichen, nur Buchstaben, Ziffern, Punkt, Binde- und Unterstrich.';
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) return 'Das Passwort muss mindestens 8 Zeichen lang sein.';
  return null;
}

/* ---------------------------------------------------------
   API
   --------------------------------------------------------- */
async function handleApi(req, res, url) {
  const p = url.pathname;
  const m = req.method;

  if (p === '/api/health') return send(res, 200, { ok: true });

  if (p === '/api/config' && m === 'GET') {
    return send(res, 200, { allowRegistration: registrationOpen() || q.userCount.get().n === 0, hasUsers: q.userCount.get().n > 0, name: 'Aufgaben' });
  }

  if (p === '/api/register' && m === 'POST') {
    const body = await readJson(req);
    const first = q.userCount.get().n === 0;
    if (!first && !registrationOpen()) return fail(res, 403, 'Die Registrierung ist auf diesem Server deaktiviert.');
    const err = validCredentials(body.username, body.password);
    if (err) return fail(res, 400, err);
    if (q.userByName.get(body.username)) return fail(res, 409, 'Dieser Benutzername ist bereits vergeben.');
    const displayName = String(body.displayName || body.username).trim().slice(0, 60) || body.username;
    const { hash, salt } = hashPassword(body.password);
    const info = q.insertUser.run(body.username, displayName, hash, salt, first ? 1 : 0, Date.now());
    const user = q.userById.get(Number(info.lastInsertRowid));
    const token = createSession(user.id, req.headers['user-agent']);
    return send(res, 201, { token, user: publicUser(user) });
  }

  if (p === '/api/login' && m === 'POST') {
    const body = await readJson(req);
    const key = clientIp(req) + '|' + String(body.username || '').toLowerCase();
    if (tooManyAttempts(key)) return fail(res, 429, 'Zu viele Versuche. Bitte in 15 Minuten erneut versuchen.');
    const user = typeof body.username === 'string' && q.userByName.get(body.username);
    if (!user || typeof body.password !== 'string' || !verifyPassword(body.password, user)) {
      noteFailure(key);
      return fail(res, 401, 'Benutzername oder Passwort ist falsch.');
    }
    attempts.delete(key);
    const token = createSession(user.id, req.headers['user-agent']);
    return send(res, 200, { token, user: publicUser(user) });
  }

  // Ab hier nur mit Anmeldung
  const auth = authUser(req);
  if (!auth) return fail(res, 401, 'Nicht angemeldet.');
  const { user, tokenHash } = auth;

  if (p === '/api/logout' && m === 'POST') { q.deleteSession.run(tokenHash); return send(res, 200, { ok: true }); }
  if (p === '/api/me' && m === 'GET') return send(res, 200, { user: publicUser(user) });

  if (p === '/api/me' && m === 'PATCH') {
    const body = await readJson(req);
    const name = String(body.displayName || '').trim().slice(0, 60);
    if (!name) return fail(res, 400, 'Bitte einen Namen angeben.');
    q.updateName.run(name, user.id);
    return send(res, 200, { user: publicUser(q.userById.get(user.id)) });
  }

  if (p === '/api/password' && m === 'POST') {
    const body = await readJson(req);
    if (typeof body.oldPassword !== 'string' || !verifyPassword(body.oldPassword, user)) return fail(res, 400, 'Das aktuelle Passwort stimmt nicht.');
    const err = validCredentials(user.username, body.newPassword);
    if (err) return fail(res, 400, err);
    const { hash, salt } = hashPassword(body.newPassword);
    q.updatePass.run(hash, salt, user.id);
    q.deleteUserSessions.run(user.id, tokenHash); // andere Geräte abmelden
    return send(res, 200, { ok: true });
  }

  if (p === '/api/sync' && m === 'POST') {
    const incoming = sanitizeDoc(await readJson(req));
    const row = q.getDoc.get(user.id);
    const stored = row ? sanitizeDoc(JSON.parse(row.data)) : emptyDoc();
    const merged = mergeDocs(stored, incoming);
    const json = JSON.stringify(merged);
    const changed = !row || json !== row.data;
    if (changed) q.upsertDoc.run(user.id, json, Date.now());
    const rev = q.getDoc.get(user.id).rev;
    if (changed) { notify(user.id, rev); indexReminders(user.id, merged); }
    return send(res, 200, { ...merged, rev, serverTime: Date.now() });
  }

  // Web Push
  if (p === '/api/push/key' && m === 'GET') {
    return send(res, 200, { publicKey: vapid.publicKey, subscriptions: q.subCount.get(user.id).n });
  }
  if (p === '/api/push/subscribe' && m === 'POST') {
    const body = await readJson(req);
    const s = body.subscription || {};
    if (typeof s.endpoint !== 'string' || !/^https:\/\//.test(s.endpoint) || s.endpoint.length > 1000
      || typeof s.keys?.p256dh !== 'string' || typeof s.keys?.auth !== 'string') return fail(res, 400, 'Ungültiges Push-Abo.');
    // Ist dieses Abo schon als abgelaufen bekannt, soll das Gerät ein neues anlegen
    if (isDead.get(s.endpoint)) { logPush(`abgelaufenes Abo erneut gemeldet von Konto ${user.id} – neues Abo angefordert`); return send(res, 200, { ok: false, renew: true }); }
    if (typeof body.oldEndpoint === 'string' && body.oldEndpoint !== s.endpoint) q.deleteUserSub.run(body.oldEndpoint, user.id);
    const known = q.subsByUser.all(user.id).some(x => x.endpoint === s.endpoint);
    q.upsertSub.run(s.endpoint, user.id, s.keys.p256dh, s.keys.auth, String(body.device || req.headers['user-agent'] || '').slice(0, 200), Date.now());
    clearDead.run(s.endpoint);
    if (!known) logPush(`Gerät angemeldet: ${body.device || 'unbekannt'} über ${svcName(s.endpoint)} (Konto ${user.id})`);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/push/unsubscribe' && m === 'POST') {
    const body = await readJson(req);
    if (typeof body.endpoint === 'string') q.deleteUserSub.run(body.endpoint, user.id);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/push/devices' && m === 'GET') {
    const mine = url.searchParams.get('endpoint') || '';
    return send(res, 200, {
      devices: q.subsList.all(user.id).map(d => ({
        id: sha256(d.endpoint).slice(0, 12), device: d.client, createdAt: d.created_at, lastOk: d.last_ok,
        lastError: d.last_error, failCount: d.fail_count, thisDevice: d.endpoint === mine,
        service: (() => { try { return new URL(d.endpoint).hostname; } catch { return ''; } })(),
      })),
    });
  }
  const dm = p.match(/^\/api\/push\/devices\/([a-f0-9]{12})$/);
  if (dm && m === 'DELETE') {
    const d = q.subsList.all(user.id).find(x => sha256(x.endpoint).slice(0, 12) === dm[1]);
    if (d) q.deleteUserSub.run(d.endpoint, user.id);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/push/test' && m === 'POST') {
    const r = await pushToUser(user.id, { title: 'Aufgaben', body: 'Benachrichtigungen funktionieren 🎉', tag: 'test' }, { ttl: 300 });
    if (!r.total) return fail(res, 400, 'Auf diesem Konto sind keine Geräte für Benachrichtigungen angemeldet.');
    return send(res, 200, r);
  }

  // Live-Kanal: meldet jede gespeicherte Änderung sofort an alle Geräte des Kontos
  if (p === '/api/events' && m === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no', // Reverse-Proxys sollen nicht puffern
    });
    const row = q.getDoc.get(user.id);
    res.write(`retry: 3000\ndata: ${JSON.stringify({ rev: row?.rev || 0 })}\n\n`);
    let set = streams.get(user.id);
    if (!set) streams.set(user.id, set = new Set());
    set.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => {
      clearInterval(ping);
      set.delete(res);
      if (!set.size) streams.delete(user.id);
    });
    return;
  }

  // Verwaltung (nur Admins)
  if (p.startsWith('/api/admin/')) {
    if (!user.is_admin) return fail(res, 403, 'Nur für Administratoren.');

    if (p === '/api/admin/users' && m === 'GET') {
      return send(res, 200, {
        users: q.listUsers.all().map(u => ({ id: u.id, username: u.username, displayName: u.display_name, isAdmin: !!u.is_admin, createdAt: u.created_at, lastSeen: u.last_seen, syncedAt: u.synced_at })),
        allowRegistration: registrationOpen(),
      });
    }
    if (p === '/api/admin/settings' && m === 'PATCH') {
      const body = await readJson(req);
      if (typeof body.allowRegistration === 'boolean') q.setSetting.run('allow_registration', String(body.allowRegistration));
      return send(res, 200, { allowRegistration: registrationOpen() });
    }
    const um = p.match(/^\/api\/admin\/users\/(\d+)$/);
    if (um) {
      const target = q.userById.get(Number(um[1]));
      if (!target) return fail(res, 404, 'Benutzer nicht gefunden.');
      if (m === 'DELETE') {
        if (target.id === user.id) return fail(res, 400, 'Du kannst dein eigenes Konto hier nicht löschen.');
        q.deleteUser.run(target.id);
        return send(res, 200, { ok: true });
      }
      if (m === 'PATCH') {
        const body = await readJson(req);
        if (typeof body.isAdmin === 'boolean') {
          if (!body.isAdmin && target.is_admin && q.adminCount.get().n <= 1) return fail(res, 400, 'Es muss mindestens einen Administrator geben.');
          q.setAdmin.run(body.isAdmin ? 1 : 0, target.id);
        }
        if (typeof body.password === 'string') {
          const err = validCredentials(target.username, body.password);
          if (err) return fail(res, 400, err);
          const { hash, salt } = hashPassword(body.password);
          q.updatePass.run(hash, salt, target.id);
        }
        return send(res, 200, { ok: true });
      }
    }
  }

  return fail(res, 404, 'Unbekannter Endpunkt.');
}

/* ---------------------------------------------------------
   Statische Dateien (Web-Oberfläche)
   --------------------------------------------------------- */
function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.resolve(APP_DIR, '.' + rel);
  if (!file.startsWith(APP_DIR + path.sep)) return fail(res, 403, 'Verboten');
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      // Unbekannte Pfade auf die App umleiten, fehlende Dateien mit Endung als 404
      if (path.extname(rel)) return send(res, 404, 'Nicht gefunden');
      return serveStatic(req, res, new URL('/', url));
    }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const headers = {
      'Content-Type': type,
      'Content-Length': st.size,
      // Code immer neu prüfen (Updates sofort), Bilder und Töne eine Stunde zwischenspeichern
      'Cache-Control': NO_CACHE.has(rel) || /\.(html|js|css|json|webmanifest)$/.test(file) ? 'no-cache' : 'public, max-age=3600',
      'Last-Modified': st.mtime.toUTCString(),
      ...(rel === '/sw.js' ? { 'Service-Worker-Allowed': '/' } : {}),
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    };
    const since = Date.parse(req.headers['if-modified-since'] || '');
    if (since && Math.floor(st.mtimeMs / 1000) * 1000 <= since) {
      delete headers['Content-Length'];
      res.writeHead(304, headers);
      return res.end();
    }
    if (req.method === 'HEAD') { res.writeHead(200, headers); return res.end(); }
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  });
}

/* ---------------------------------------------------------
   Server
   --------------------------------------------------------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  // CORS: Die Desktop-App spricht den Server von einer anderen Herkunft an.
  // Anmeldung läuft über Bearer-Tokens (keine Cookies), daher ist "*" unkritisch.
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  try {
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return fail(res, 405, 'Methode nicht erlaubt');
    return serveStatic(req, res, url);
  } catch (e) {
    if (e.status) return fail(res, e.status, e.message);
    console.error(e);
    return fail(res, 500, 'Interner Serverfehler');
  }
});

setInterval(() => q.purgeSessions.run(Date.now() - SESSION_DAYS * 86400000), 6 * 3600 * 1000).unref();

server.listen(PORT, HOST, () => {
  console.log(`Aufgaben-Server läuft auf http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  console.log(`Daten: ${DATA_DIR}`);
  console.log(`Web-Oberfläche: ${APP_DIR}`);
  console.log(`Registrierung: ${registrationOpen() ? 'offen' : 'geschlossen'}${q.userCount.get().n === 0 ? ' (erstes Konto wird Administrator)' : ''}`);
});

const shutdown = () => { server.close(() => { db.close(); process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
