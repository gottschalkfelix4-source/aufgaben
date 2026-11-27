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

  function schedule(delay = 800) {
    if (!auth) return;
    clearTimeout(timer);
    timer = setTimeout(syncNow, delay);
  }

  // Regelmäßig abgleichen, damit Änderungen anderer Geräte ankommen
  setInterval(() => { if (auth && document.visibilityState === 'visible') syncNow(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(100); });
  window.addEventListener('online', () => schedule(100));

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
