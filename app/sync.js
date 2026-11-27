// Konto und Synchronisierung mit dem Aufgaben-Server
// Web-Version: Server = eigene Herkunft, Anmeldung ist Pflicht.
// Desktop-Version: funktioniert offline, Server-Verbindung ist optional.
const Sync = (() => {
  const isDesktop = !!window.todoDesktop || location.protocol === 'file:';
  const AUTH_KEY = 'todo.auth';
  const LAST_SERVER_KEY = 'todo.lastServer';

  let auth = null;
  try { auth = JSON.parse(localStorage.getItem(AUTH_KEY)); } catch { auth = null; }
  if (auth && (!auth.token || !auth.user)) auth = null;
  // Im Browser gehört eine gespeicherte Anmeldung immer zum aktuellen Server
  if (auth && !isDesktop && auth.server !== location.origin) auth = null;

  let status = auth ? 'idle' : 'local';
  let lastSync = 0;
  let lastError = '';
  let timer = null;
  let running = false;
  let again = false;
  let hooks = { getDoc: () => null, applyDoc: () => {}, onStatus: () => {} };

  const normServer = s => {
    s = String(s || '').trim().replace(/\/+$/, '');
    if (s && !/^https?:\/\//i.test(s)) s = 'http://' + s;
    return s;
  };
  const base = () => isDesktop ? (auth?.server || '') : location.origin;

  function setStatus(s, err = '') {
    status = s; lastError = err;
    hooks.onStatus();
  }

  async function request(server, path, { method = 'GET', body, token } = {}) {
    let res;
    try {
      res = await fetch(server + path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw Object.assign(new Error('Server nicht erreichbar.'), { offline: true });
    }
    let data = {};
    try { data = await res.json(); } catch { /* leer */ }
    if (!res.ok) throw Object.assign(new Error(data.error || `Fehler ${res.status}`), { status: res.status });
    return data;
  }

  const api = (path, opts = {}) => request(base(), path, { ...opts, token: auth?.token });

  function saveAuth() {
    if (auth) localStorage.setItem(AUTH_KEY, JSON.stringify(auth));
    else localStorage.removeItem(AUTH_KEY);
  }

  async function syncNow() {
    if (!auth) return;
    if (running) { again = true; return; }
    running = true;
    setStatus('syncing');
    try {
      const doc = hooks.getDoc();
      const merged = await api('/api/sync', { method: 'POST', body: doc });
      lastRev = Math.max(lastRev, merged.rev || 0);
      hooks.applyDoc(merged);
      lastSync = Date.now();
      setStatus('ok');
    } catch (e) {
      if (e.status === 401) {
        setStatus('auth', 'Anmeldung abgelaufen. Bitte erneut anmelden.');
        if (!isDesktop) { auth = null; saveAuth(); location.reload(); }
      } else setStatus(e.offline ? 'offline' : 'error', e.message);
    } finally {
      running = false;
      if (again) { again = false; schedule(300); }
    }
  }

  // Jede Änderung (erstellen, ändern, abhaken, löschen) wird kurz gesammelt
  // und dann sofort hochgeladen.
  function schedule(delay = 400) {
    if (!auth) return;
    clearTimeout(timer);
    timer = setTimeout(syncNow, delay);
  }

  // Live-Kanal: Der Server meldet Änderungen anderer Geräte sofort,
  // dann wird direkt nachgeladen. Bricht die Verbindung ab, wird neu verbunden.
  let lastRev = 0;
  let listening = false;
  async function listen() {
    if (listening) return;
    listening = true;
    while (auth) {
      try {
        const res = await fetch(base() + '/api/events', { headers: { Authorization: 'Bearer ' + auth.token }, cache: 'no-store' });
        if (res.status === 401) { schedule(0); break; }
        if (!res.ok || !res.body) throw new Error('kein Live-Kanal');
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i); buf = buf.slice(i + 2);
            const line = block.split('\n').find(l => l.startsWith('data:'));
            if (!line) continue;
            try {
              const { rev } = JSON.parse(line.slice(5));
              if (rev > lastRev) schedule(50);
            } catch { /* ungültige Nachricht ignorieren */ }
          }
        }
      } catch { /* offline – gleich neu versuchen */ }
      if (status !== 'syncing' && auth) setStatus(navigator.onLine ? status : 'offline');
      await new Promise(r => setTimeout(r, 3000));
    }
    listening = false;
  }

  // Sicherheitsnetz, falls der Live-Kanal hängt (z. B. hinter einem Proxy)
  setInterval(() => { if (auth && document.visibilityState === 'visible') syncNow(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(100); });
  window.addEventListener('online', () => schedule(100));
  if (auth) setTimeout(listen, 500);

  return {
    isDesktop,
    get auth() { return auth; },
    get user() { return auth?.user || null; },
    get loggedIn() { return !!auth; },
    get needsLogin() { return !isDesktop && !auth; },
    get status() { return status; },
    get lastSync() { return lastSync; },
    get lastError() { return lastError; },
    get server() { return base(); },
    get lastServer() { return localStorage.getItem(LAST_SERVER_KEY) || ''; },
    storageKey() {
      if (!isDesktop && auth) return 'todo.state.v1:' + auth.user.username.toLowerCase();
      return 'todo.state.v1';
    },
    bind(h) { hooks = { ...hooks, ...h }; },
    schedule,
    syncNow,
    api,

    async config(server) {
      return request(isDesktop ? normServer(server) : location.origin, '/api/config');
    },

    async login({ server, username, password, register = false, displayName = '' }) {
      const srv = isDesktop ? normServer(server) : location.origin;
      if (!srv) throw new Error('Bitte die Adresse des Servers angeben.');
      const data = await request(srv, register ? '/api/register' : '/api/login', {
        method: 'POST', body: { username, password, displayName },
      });
      auth = { server: srv, token: data.token, user: data.user };
      saveAuth();
      if (isDesktop) localStorage.setItem(LAST_SERVER_KEY, srv);
      return data.user;
    },

    async logout() {
      if (!auth) return;
      try { await api('/api/logout', { method: 'POST' }); } catch { /* egal */ }
      if (!isDesktop) localStorage.removeItem(this.storageKey());
      auth = null;
      saveAuth();
    },

    updateUser(user) { if (auth) { auth.user = user; saveAuth(); hooks.onStatus(); } },
  };
})();
