'use strict';

/* =========================================================
   Hilfsfunktionen
   ========================================================= */
const $ = (s, r = document) => r.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const pad = n => String(n).padStart(2, '0');
const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const todayKey = () => dateKey(new Date());
const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return dateKey(d); };
const diffDays = (a, b) => Math.round((parseKey(a) - parseKey(b)) / 86400000);
const localDT = d => `${dateKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

const fmtWeekday = new Intl.DateTimeFormat('de-DE', { weekday: 'short' });
const fmtShort = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtShortY = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const fmtLong = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtTime = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });

function relDay(k) {
  const d = diffDays(k, todayKey());
  if (d === 0) return 'Heute';
  if (d === 1) return 'Morgen';
  if (d === -1) return 'Gestern';
  const date = parseKey(k);
  return (date.getFullYear() === new Date().getFullYear() ? fmtShort : fmtShortY).format(date);
}
function nextMonday() {
  const d = new Date(); const add = ((8 - d.getDay()) % 7) || 7;
  d.setDate(d.getDate() + add); return dateKey(d);
}

/* =========================================================
   Designs (Farben / Verläufe)
   ========================================================= */
const THEMES = {
  blue:   { fg: '#2564cf', bg: '#eef3fb' },
  purple: { fg: '#7b5ab6', bg: '#f3eff9' },
  rose:   { fg: '#c1306b', bg: '#fbeff4' },
  red:    { fg: '#c43e3e', bg: '#fbefee' },
  orange: { fg: '#bd5a14', bg: '#fbf1ea' },
  green:  { fg: '#2f7a4f', bg: '#eef6f0' },
  teal:   { fg: '#0f7684', bg: '#ebf5f6' },
  grey:   { fg: '#55616d', bg: '#f1f2f4' },
  dawn:   { fg: '#ffffff', photo: 'linear-gradient(160deg, #f7b267 0%, #f4845f 35%, #b5507c 70%, #4f3c86 100%)' },
  ocean:  { fg: '#ffffff', photo: 'linear-gradient(160deg, #3fa7d6 0%, #2a6fb3 45%, #1d3f7a 100%)' },
  forest: { fg: '#ffffff', photo: 'linear-gradient(160deg, #7fb77e 0%, #3f8a5a 45%, #1f4d3a 100%)' },
  dusk:   { fg: '#ffffff', photo: 'linear-gradient(160deg, #8e7cc3 0%, #5b4a9e 50%, #2c2560 100%)' },
};
const SWATCH_ORDER = ['blue', 'purple', 'rose', 'red', 'orange', 'green', 'teal', 'grey', 'dawn', 'ocean', 'forest', 'dusk'];

/* =========================================================
   Zustand
   ========================================================= */
const SMART = [
  { id: 'myday',     name: 'Mein Tag', icon: 'sun',      theme: 'dawn',  filter: t => t.myDay === todayKey() },
  { id: 'important', name: 'Wichtig',  icon: 'star',     theme: 'rose',  filter: t => t.important },
  { id: 'planned',   name: 'Geplant',  icon: 'calendar', theme: 'teal',  filter: t => !!t.due && !t.done },
  { id: 'inbox',     name: 'Aufgaben', icon: 'home',     theme: 'blue',  filter: t => t.listId === 'inbox' },
];
const SMART_BY_ID = Object.fromEntries(SMART.map(s => [s.id, s]));

const STORE_KEY = Sync.storageKey();

// Willkommens-Einträge haben feste IDs, damit sie sich beim Sync
// mehrerer Geräte zusammenführen statt doppelt aufzutauchen.
function seed() {
  const t = todayKey();
  const shop = 'welcome-list';
  const base = Date.UTC(2024, 0, 1);
  const mk = (n, title, extra = {}) => ({
    id: 'welcome-' + n, title, listId: 'inbox', done: false, important: false, myDay: null, due: null,
    reminder: null, reminderFired: false, repeat: null, note: '', steps: [],
    created: Date.now() - n * 1000, completedAt: null, order: base - n, updatedAt: base, ...extra,
  });
  return {
    lists: [{ id: shop, name: 'Einkaufen', theme: 'green', updatedAt: base }],
    themes: {},
    themesUpdatedAt: 0,
    tombstones: {},
    sort: {},
    showCompleted: {},
    selected: 'myday',
    tasks: [
      mk(1, 'Tippe hier, um Details zu öffnen', { myDay: t, note: 'Hier kannst du Notizen, Schritte, Erinnerungen und Fälligkeitsdaten hinzufügen.', steps: [{ id: 'welcome-step', title: 'Einen Schritt abhaken', done: false }] }),
      mk(2, 'Kreis anklicken, um eine Aufgabe zu erledigen', { myDay: t }),
      mk(3, 'Mit dem Stern als wichtig markieren', { myDay: t, important: true }),
      mk(4, 'Rechtsklick für weitere Optionen', { due: addDays(t, 1) }),
      mk(5, 'Milch', { listId: shop }),
      mk(6, 'Brot', { listId: shop }),
      mk(7, 'Äpfel', { listId: shop, done: true, completedAt: base }),
    ],
  };
}

function normalizeTask(t) {
  return {
    listId: 'inbox', done: false, important: false, myDay: null, due: null, reminder: null,
    reminderFired: false, repeat: null, note: '', created: Date.now(), completedAt: null, order: Date.now(),
    ...t, title: String(t.title ?? ''), steps: Array.isArray(t.steps) ? t.steps : [],
  };
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && Array.isArray(s.tasks)) {
      const st = { themes: {}, sort: {}, showCompleted: {}, tombstones: {}, themesUpdatedAt: 0, ...s };
      st.tasks = st.tasks.map(normalizeTask);
      [...st.tasks, ...st.lists].forEach(x => { if (!x.updatedAt) x.updatedAt = x.created || 1; });
      return st;
    }
  } catch (e) { /* ignorieren */ }
  return seed();
}

let state = load();

/* Änderungen erkennen: Jede geänderte Liste/Aufgabe bekommt einen neuen
   Zeitstempel, gelöschte werden als Grabstein vermerkt. Daraus führt der
   Server die Stände aller Geräte zusammen. */
let snap = new Map();
const itemSig = x => { const { updatedAt, ...rest } = x; return JSON.stringify(rest); };
function snapshot() {
  snap = new Map();
  for (const x of [...state.lists, ...state.tasks]) snap.set(x.id, itemSig(x));
}
function stampChanges() {
  const now = Date.now();
  const seen = new Set();
  let changed = false;
  for (const x of [...state.lists, ...state.tasks]) {
    seen.add(x.id);
    // Erinnerung als absoluter Zeitpunkt, damit der Server pünktlich pushen kann
    if ('reminder' in x) {
      const at = x.reminder ? new Date(x.reminder).getTime() || null : null;
      if (x.reminderAt !== at) x.reminderAt = at;
    }
    const sig = itemSig(x);
    if (snap.get(x.id) !== sig) { x.updatedAt = now; snap.set(x.id, sig); changed = true; }
  }
  for (const id of [...snap.keys()]) {
    if (!seen.has(id)) { state.tombstones[id] = now; snap.delete(id); changed = true; }
  }
  return changed;
}
snapshot();

let saveTimer;
function writeLocal() {
  if (Sync.needsLogin) return;
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
}
function save() {
  if (stampChanges()) Sync.schedule();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeLocal, 120);
}

/* Server-Stand übernehmen und mit lokalen, noch nicht gesendeten
   Änderungen zusammenführen (die neuere Fassung gewinnt). */
function mergeItems(a, b, tomb) {
  const map = new Map();
  for (const it of [...a, ...b]) {
    const cur = map.get(it.id);
    if (!cur || (it.updatedAt || 0) > (cur.updatedAt || 0)) map.set(it.id, it);
  }
  return [...map.values()].filter(it => !(tomb[it.id] && tomb[it.id] >= (it.updatedAt || 0)));
}

function applyRemote(doc) {
  stampChanges();
  const before = JSON.stringify([state.lists, state.tasks, state.themes]);
  const tomb = { ...doc.tombstones };
  for (const [k, v] of Object.entries(state.tombstones)) tomb[k] = Math.max(tomb[k] || 0, v);
  const localNewer = JSON.stringify(mergeItems(doc.tasks, state.tasks, tomb)) !== JSON.stringify(mergeItems(doc.tasks, [], tomb))
    || JSON.stringify(mergeItems(doc.lists, state.lists, tomb)) !== JSON.stringify(mergeItems(doc.lists, [], tomb));

  state.tasks = mergeItems(doc.tasks, state.tasks, tomb).map(normalizeTask);
  state.lists = mergeItems(doc.lists, state.lists, tomb);
  state.tombstones = tomb;
  if ((doc.themesUpdatedAt || 0) > (state.themesUpdatedAt || 0)) {
    state.themes = doc.themes || {};
    state.themesUpdatedAt = doc.themesUpdatedAt;
  }
  snapshot();
  writeLocal();
  if (localNewer) Sync.schedule(300);

  if (before === JSON.stringify([state.lists, state.tasks, state.themes])) return;
  if (!SMART_BY_ID[state.selected] && !state.lists.some(l => l.id === state.selected)) state.selected = 'myday';
  if (openTaskId && !taskById(openTaskId)) openTaskId = null;
  renderSidebar();
  renderMain();
  if (!$('#detail').contains(document.activeElement)) renderDetail();
}

let openTaskId = null;
let justAdded = null;
let searchQuery = '';
let pendingNew = { due: null, reminder: null, repeat: null };

const taskById = id => state.tasks.find(t => t.id === id);
const listById = id => id === 'inbox' ? { id: 'inbox', name: 'Aufgaben' } : state.lists.find(l => l.id === id);
const themeOf = id => THEMES[state.themes[id] || (SMART_BY_ID[id]?.theme) || state.lists.find(l => l.id === id)?.theme || 'blue'] || THEMES.blue;
const isUserList = id => state.lists.some(l => l.id === id);

/* =========================================================
   Ansicht berechnen
   ========================================================= */
const SORTS = {
  importance: { label: 'Wichtigkeit', fn: (a, b) => (b.important - a.important) },
  due:        { label: 'Fälligkeitsdatum', fn: (a, b) => (a.due || '9999').localeCompare(b.due || '9999') },
  myday:      { label: 'Zu „Mein Tag“ hinzugefügt', fn: (a, b) => (b.myDay === todayKey()) - (a.myDay === todayKey()) },
  alpha:      { label: 'Alphabetisch', fn: (a, b) => a.title.localeCompare(b.title, 'de') },
  created:    { label: 'Erstellungsdatum', fn: (a, b) => b.created - a.created },
};

function sortTasks(list, viewId) {
  const s = state.sort[viewId];
  const base = [...list].sort((a, b) => b.order - a.order);
  if (!s) return base;
  const fn = SORTS[s.by].fn;
  base.sort((a, b) => fn(a, b) || b.order - a.order);
  if (s.dir === 'desc') base.reverse();
  return base;
}

function getView() {
  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    const hits = state.tasks.filter(t => t.title.toLowerCase().includes(q) || t.note.toLowerCase().includes(q) || t.steps.some(s => s.title.toLowerCase().includes(q)));
    return { id: 'search', title: `Suche nach „${searchQuery}“`, theme: THEMES.blue, open: sortTasks(hits.filter(t => !t.done), 'search'), done: hits.filter(t => t.done).sort((a, b) => b.completedAt - a.completedAt), search: true };
  }
  const id = state.selected;
  const smart = SMART_BY_ID[id];
  const all = smart ? state.tasks.filter(smart.filter) : state.tasks.filter(t => t.listId === id);
  const v = {
    id,
    title: smart ? smart.name : (listById(id)?.name || 'Liste'),
    icon: smart ? smart.icon : null,
    theme: themeOf(id),
    open: sortTasks(all.filter(t => !t.done), id),
    done: all.filter(t => t.done).sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0)),
  };
  if (id === 'planned') v.groups = groupPlanned(v.open);
  return v;
}

function groupPlanned(tasks) {
  const t = todayKey();
  const groups = [
    { key: 'earlier', label: 'Früher', items: [] },
    { key: 'today', label: 'Heute', items: [] },
    { key: 'tomorrow', label: 'Morgen', items: [] },
    { key: 'week', label: 'Diese Woche', items: [] },
    { key: 'later', label: 'Später', items: [] },
  ];
  [...tasks].sort((a, b) => a.due.localeCompare(b.due)).forEach(task => {
    const d = diffDays(task.due, t);
    const g = d < 0 ? 0 : d === 0 ? 1 : d === 1 ? 2 : d <= 7 ? 3 : 4;
    groups[g].items.push(task);
  });
  return groups.filter(g => g.items.length);
}

/* =========================================================
   Rendering: Seitenleiste
   ========================================================= */
function countOpen(filter) { return state.tasks.filter(t => !t.done && filter(t)).length; }

function navItemHTML({ id, name, iconName, color, count }) {
  const active = !searchQuery && state.selected === id;
  return `<div class="nav-item ${active ? 'active' : ''}" data-nav="${id}" style="--item-color:${color}">
    <span class="nav-icon">${icon(iconName)}</span>
    <span class="nav-label">${esc(name)}</span>
    <span class="nav-count">${count || ''}</span>
  </div>`;
}

function renderSidebar() {
  $('#smartLists').innerHTML = SMART.map(s => {
    const th = themeOf(s.id);
    const color = s.id === 'myday' ? '#605e5c' : s.id === 'important' ? '#c1306b' : s.id === 'planned' ? '#0f7684' : '#2564cf';
    const filter = s.id === 'planned' ? (t => !!t.due) : s.filter;
    return navItemHTML({ id: s.id, name: s.name, iconName: s.icon, color: th.photo ? color : th.fg, count: countOpen(filter) });
  }).join('');
  $('#userLists').innerHTML = state.lists.map(l => {
    const th = themeOf(l.id);
    return navItemHTML({ id: l.id, name: l.name, iconName: 'list', color: th.photo ? '#2564cf' : th.fg, count: countOpen(t => t.listId === l.id) });
  }).join('');
  renderProfile();
  $('#soundBtn').innerHTML = icon(Sound.enabled ? 'volume' : 'mute');
  $('#soundBtn').title = Sound.enabled ? 'Sounds ausschalten' : 'Sounds einschalten';
}

/* =========================================================
   Rendering: Hauptbereich
   ========================================================= */
function metaHTML(t, viewId) {
  const parts = [];
  if (t.myDay === todayKey() && viewId !== 'myday') parts.push(`<span class="myday">${icon('sun')}Mein Tag</span>`);
  if (viewId !== t.listId || searchQuery) {
    const showList = !(viewId === t.listId);
    if (showList) parts.push(`<span>${esc(listById(t.listId)?.name || 'Aufgaben')}</span>`);
  }
  if (t.steps.length) parts.push(`<span>${t.steps.filter(s => s.done).length} von ${t.steps.length}</span>`);
  if (t.due) {
    const d = diffDays(t.due, todayKey());
    const cls = t.done ? '' : d < 0 ? 'overdue' : d === 0 ? 'today' : '';
    const txt = d < 0 && !t.done ? `Überfällig, ${relDay(t.due)}` : relDay(t.due);
    parts.push(`<span class="${cls}">${icon('calendar')}${txt}${t.repeat ? icon('repeat') : ''}</span>`);
  } else if (t.repeat) parts.push(`<span>${icon('repeat')}</span>`);
  if (t.reminder && !t.done) parts.push(`<span>${icon('bell')}${relDay(t.reminder.slice(0, 10))}</span>`);
  if (t.note.trim()) parts.push(`<span>${icon('note')}Notiz</span>`);
  return parts.length ? `<div class="task-meta">${parts.join('')}</div>` : '';
}

function taskHTML(t, viewId) {
  const isNew = justAdded === t.id;
  return `<div class="task ${isNew ? 'new' : ''} ${t.done ? 'done' : ''} ${openTaskId === t.id ? 'selected' : ''}" data-task="${t.id}" draggable="true">
    <button class="check" data-act="toggle" title="${t.done ? 'Als nicht erledigt markieren' : 'Als erledigt markieren'}">
      <span class="circle ${t.done ? 'done' : ''}">${icon('check')}</span>
    </button>
    <div class="task-body">
      <div class="task-title">${esc(t.title)}</div>
      ${metaHTML(t, viewId)}
    </div>
    <button class="star-btn ${t.important ? 'on' : ''}" data-act="star" title="${t.important ? 'Wichtigkeit entfernen' : 'Als wichtig markieren'}">${icon(t.important ? 'starFill' : 'star')}</button>
  </div>`;
}

const EMPTY = {
  myday: { h: 'Dein Tag startet hier', p: 'Sammle hier, was du heute schaffen willst. Die Liste beginnt jeden Tag neu.', art: 'sun' },
  important: { h: 'Nichts Wichtiges offen', p: 'Markiere Aufgaben mit dem Stern, damit sie hier erscheinen.', art: 'star' },
  planned: { h: 'Keine geplanten Aufgaben', p: 'Aufgaben mit Fälligkeitsdatum oder Erinnerung tauchen hier auf.', art: 'calendar' },
  search: { h: 'Keine Treffer', p: 'Versuche es mit einem anderen Suchbegriff.', art: 'search' },
};

function emptyArt(name) {
  return `<svg class="art" viewBox="0 0 150 150" fill="none">
    <circle cx="75" cy="75" r="62" fill="currentColor" opacity=".08"/>
    <circle cx="75" cy="75" r="44" fill="currentColor" opacity=".08"/>
    <g transform="translate(45 45) scale(2.5)" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ICONS.check}</g>
  </svg>`;
}

function renderMain() {
  const v = getView();
  const main = $('#main');
  const th = v.theme;
  main.style.setProperty('--list-fg', th.fg);
  main.style.setProperty('--list-bg', th.bg || '#fff');
  if (th.photo) { main.classList.add('photo'); main.style.setProperty('--list-photo', th.photo); }
  else main.classList.remove('photo');

  // Kopfzeile
  const h1 = $('#listTitle');
  if (document.activeElement !== h1) h1.textContent = v.title;
  h1.contentEditable = isUserList(v.id) && !v.search ? 'true' : 'false';
  const ti = $('#titleIcon');
  ti.innerHTML = v.icon ? icon(v.icon) : '';
  ti.classList.toggle('show', !!v.icon && v.id !== 'myday');
  $('#listSubtitle').textContent = v.id === 'myday' ? fmtLong.format(new Date()) : '';
  $('#listMenuBtn').classList.toggle('hidden', !!v.search);
  $('#sortBtn').classList.toggle('hidden', !!v.search || v.id === 'planned');
  $('#addBar').classList.toggle('hidden', !!v.search);

  // Sortier-Hinweis
  const s = state.sort[v.id];
  const chip = $('#sortChip');
  if (s && !v.search) {
    chip.classList.remove('hidden');
    chip.innerHTML = `<button data-sort="dir" title="Reihenfolge umkehren">${icon(s.dir === 'desc' ? 'chevronDown' : 'chevronDown')}</button>
      <span>Sortiert nach ${SORTS[s.by].label}</span>
      <button data-sort="clear" title="Sortierung entfernen">${icon('close')}</button>`;
    chip.firstElementChild.style.transform = s.dir === 'desc' ? 'rotate(180deg)' : '';
  } else chip.classList.add('hidden');

  // Aufgaben
  let html = '';
  if (v.groups) {
    v.groups.forEach(g => {
      const open = state.showCompleted['g_' + g.key] !== false;
      html += `<button class="completed-header ${open ? 'open' : ''}" data-group="g_${g.key}">${icon('chevron')}<span>${g.label}</span><span style="font-weight:400">${g.items.length}</span></button>`;
      if (open) html += g.items.map(t => taskHTML(t, v.id)).join('');
    });
  } else {
    html += v.open.map(t => taskHTML(t, v.id)).join('');
  }
  if (v.done.length && v.id !== 'planned') {
    const key = v.id;
    const open = state.showCompleted[key] ?? (v.search ? true : false);
    html += `<button class="completed-header ${open ? 'open' : ''}" data-group="${key}">${icon('chevron')}<span>Erledigt</span><span style="font-weight:400">${v.done.length}</span></button>`;
    if (open) html += v.done.map(t => taskHTML(t, v.id)).join('');
  }
  $('#tasks').innerHTML = html;
  justAdded = null;

  const empty = $('#emptyState');
  const hasAny = v.open.length || (v.done.length && v.id !== 'planned');
  const e = EMPTY[v.search ? 'search' : v.id];
  if (!hasAny && e) {
    empty.classList.remove('hidden');
    empty.innerHTML = `${emptyArt(e.art)}<h3>${e.h}</h3><p>${e.p}</p>`;
  } else empty.classList.add('hidden');

  document.title = v.search ? 'Suche – Aufgaben' : `${v.title} – Aufgaben`;
}

/* =========================================================
   Rendering: Detailbereich
   ========================================================= */
const REPEAT_LABEL = { daily: 'Täglich', weekdays: 'Werktage', weekly: 'Wöchentlich', monthly: 'Monatlich', yearly: 'Jährlich' };

function renderDetail() {
  const d = $('#detail');
  const t = openTaskId && taskById(openTaskId);
  if (!t) { d.classList.remove('open'); d.innerHTML = ''; openTaskId = null; updateStatusBar(); return; }
  d.classList.add('open');
  updateStatusBar();
  const inMyDay = t.myDay === todayKey();
  const dueDiff = t.due ? diffDays(t.due, todayKey()) : 0;
  const created = new Date(t.created);
  const rem = t.reminder ? new Date(t.reminder) : null;

  d.innerHTML = `<div class="detail-inner">
    <div class="detail-scroll">
      <div class="d-card">
        <div class="d-title ${t.done ? 'done' : ''}">
          <button class="check" data-dact="toggle"><span class="circle ${t.done ? 'done' : ''}">${icon('check')}</span></button>
          <textarea id="dTitle" rows="1" maxlength="255" spellcheck="false">${esc(t.title)}</textarea>
          <button class="star-btn ${t.important ? 'on' : ''}" data-dact="star">${icon(t.important ? 'starFill' : 'star')}</button>
        </div>
        <div id="dSteps">${t.steps.map(s => `
          <div class="step ${s.done ? 'done' : ''}" data-step="${s.id}">
            <button class="check" data-dact="stepToggle"><span class="circle ${s.done ? 'done' : ''}">${icon('check')}</span></button>
            <input value="${esc(s.title)}" data-dact="stepEdit" maxlength="255" />
            <button class="icon-btn" data-dact="stepDelete" title="Schritt löschen">${icon('close')}</button>
          </div>`).join('')}
        </div>
        <label class="add-step"><span>${icon('plus')}</span><input id="dAddStep" placeholder="${t.steps.length ? 'Nächster Schritt' : 'Schritt hinzufügen'}" maxlength="255" /></label>
      </div>

      <div class="d-card">
        <div class="d-row ${inMyDay ? 'set' : ''}" data-dact="myday">
          ${icon('sun')}<span class="label">${inMyDay ? 'Zu „Mein Tag“ hinzugefügt' : 'Zu „Mein Tag“ hinzufügen'}</span>
          ${inMyDay ? `<button class="clear" data-dact="mydayOff" title="Aus „Mein Tag“ entfernen">${icon('close')}</button>` : ''}
        </div>
      </div>

      <div class="d-card">
        <div class="d-row ${rem ? 'set' : ''}" data-dact="reminder">
          ${icon('bell')}<span class="label">${rem ? `Erinnerung um ${fmtTime.format(rem)}<span class="sub">${relDay(t.reminder.slice(0, 10))}</span>` : 'Erinnerung'}</span>
          ${rem ? `<button class="clear" data-dact="reminderOff" title="Erinnerung entfernen">${icon('close')}</button>` : ''}
        </div>
        <div class="d-row ${t.due ? 'set' : ''} ${t.due && dueDiff < 0 && !t.done ? 'overdue' : ''}" data-dact="due">
          ${icon('calendar')}<span class="label">${t.due ? (dueDiff < 0 && !t.done ? `Überfällig, ${relDay(t.due)}` : `Fällig: ${relDay(t.due)}`) : 'Fälligkeitsdatum hinzufügen'}</span>
          ${t.due ? `<button class="clear" data-dact="dueOff" title="Fälligkeitsdatum entfernen">${icon('close')}</button>` : ''}
        </div>
        <div class="d-row ${t.repeat ? 'set' : ''}" data-dact="repeat">
          ${icon('repeat')}<span class="label">${t.repeat ? REPEAT_LABEL[t.repeat] : 'Wiederholen'}</span>
          ${t.repeat ? `<button class="clear" data-dact="repeatOff" title="Wiederholung entfernen">${icon('close')}</button>` : ''}
        </div>
      </div>

      <div class="d-card">
        <div class="d-row" data-dact="moveList">${icon('list')}<span class="label">Liste: ${esc(listById(t.listId)?.name || 'Aufgaben')}</span>${icon('chevronDown')}</div>
      </div>

      <div class="d-card d-note">
        <textarea id="dNote" placeholder="Notiz hinzufügen">${esc(t.note)}</textarea>
        ${t.noteUpdated ? `<div class="note-meta">Aktualisiert: ${relDay(dateKey(new Date(t.noteUpdated)))}</div>` : ''}
      </div>
    </div>
    <div class="detail-footer">
      <button class="icon-btn" data-dact="close" title="Detailansicht ausblenden">${icon('arrowRight')}</button>
      <span class="footer-text">${t.done && t.completedAt ? `Erledigt: ${relDay(dateKey(new Date(t.completedAt)))}` : `Erstellt: ${relDay(dateKey(created))}`}</span>
      <button class="icon-btn" data-dact="delete" title="Aufgabe löschen">${icon('trash')}</button>
    </div>
  </div>`;
  autoGrow($('#dTitle'));
}

function autoGrow(el) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 'px'; }

function render() { renderSidebar(); renderMain(); renderDetail(); save(); updateStatusBar(); }
function renderLists() { renderSidebar(); renderMain(); save(); }

/* =========================================================
   Aktionen
   ========================================================= */
function addTask(title) {
  title = title.trim();
  if (!title) return;
  const v = state.selected;
  const task = {
    id: uid(), title, listId: isUserList(v) ? v : 'inbox', done: false,
    important: v === 'important', myDay: v === 'myday' ? todayKey() : null,
    due: pendingNew.due || (v === 'planned' ? todayKey() : null),
    reminder: pendingNew.reminder, reminderFired: false,
    repeat: pendingNew.repeat, note: '', steps: [],
    created: Date.now(), completedAt: null, order: Date.now(),
  };
  if (task.repeat && !task.due) task.due = todayKey();
  state.tasks.push(task);
  justAdded = task.id;
  pendingNew = { due: null, reminder: null, repeat: null };
  updateAddTools();
  Sound.play('add');
  renderLists();
}

function nextDue(k, rep) {
  const d = parseKey(k);
  if (rep === 'daily') d.setDate(d.getDate() + 1);
  else if (rep === 'weekdays') { do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6); }
  else if (rep === 'weekly') d.setDate(d.getDate() + 7);
  else if (rep === 'monthly') d.setMonth(d.getMonth() + 1);
  else if (rep === 'yearly') d.setFullYear(d.getFullYear() + 1);
  return dateKey(d);
}

function setDone(t, done) {
  t.done = done;
  t.completedAt = done ? Date.now() : null;
  if (done && t.repeat && t.due) {
    // Nächste Wiederholung anlegen
    const due = nextDue(t.due, t.repeat);
    // Erinnerung um denselben Abstand verschieben wie das Fälligkeitsdatum
    let reminder = null;
    if (t.reminder) {
      const shift = diffDays(due, t.due);
      const r = parseKey(t.reminder.slice(0, 10));
      r.setDate(r.getDate() + shift);
      reminder = `${dateKey(r)}${t.reminder.slice(10)}`;
    }
    state.tasks.push({
      ...t, id: uid(), done: false, completedAt: null, due,
      steps: t.steps.map(s => ({ ...s, id: uid(), done: false })),
      reminder, reminderAt: null, reminderFired: false, myDay: null, created: Date.now(), order: Date.now(),
    });
    t.repeat = null;
  }
}

function toggleDone(id, rowEl, anchorEl) {
  const t = taskById(id);
  if (!t) return;
  if (!t.done) {
    Sound.play('complete');
    Confetti.burst(anchorEl || rowEl?.querySelector('.circle'));
    if (rowEl) {
      const c = rowEl.querySelector('.circle');
      c.classList.add('done', 'pop');
      rowEl.classList.add('done');
      setDone(t, true);
      setTimeout(() => {
        rowEl.classList.add('leaving');
        setTimeout(render, 220);
      }, 260);
      save();
      return;
    }
    setDone(t, true);
  } else {
    Sound.play('uncomplete');
    setDone(t, false);
  }
  render();
}

function toggleImportant(id) {
  const t = taskById(id);
  t.important = !t.important;
  if (t.important) Sound.play('star');
  render();
}

function toggleMyDay(id, force) {
  const t = taskById(id);
  const on = force ?? t.myDay !== todayKey();
  t.myDay = on ? todayKey() : null;
  render();
}

function deleteTask(id, skipConfirm = false) {
  const t = taskById(id);
  if (!t) return;
  const doIt = () => {
    state.tasks = state.tasks.filter(x => x.id !== id);
    if (openTaskId === id) openTaskId = null;
    Sound.play('remove');
    render();
  };
  if (skipConfirm) return doIt();
  confirmDialog({
    title: 'Aufgabe löschen?',
    text: `„${esc(t.title)}“ wird endgültig gelöscht. Dieser Vorgang lässt sich nicht rückgängig machen.`,
    ok: 'Aufgabe löschen',
    onOk: doIt,
  });
}

function createList() {
  let name = 'Unbenannte Liste', n = 1;
  while (state.lists.some(l => l.name === name)) name = `Unbenannte Liste (${n++})`;
  const l = { id: uid(), name, theme: 'blue' };
  state.lists.push(l);
  selectList(l.id);
  const h1 = $('#listTitle');
  h1.focus();
  const r = document.createRange(); r.selectNodeContents(h1);
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
}

function renameList(id, name) {
  const l = state.lists.find(x => x.id === id);
  name = name.trim();
  if (l && name) l.name = name;
  renderLists();
}

function deleteList(id) {
  const l = state.lists.find(x => x.id === id);
  if (!l) return;
  confirmDialog({
    title: 'Liste löschen?',
    text: `„${esc(l.name)}“ und alle Aufgaben darin werden endgültig gelöscht.`,
    ok: 'Liste löschen',
    onOk: () => {
      state.lists = state.lists.filter(x => x.id !== id);
      state.tasks = state.tasks.filter(t => t.listId !== id);
      if (state.selected === id) state.selected = 'inbox';
      if (openTaskId && !taskById(openTaskId)) openTaskId = null;
      Sound.play('remove');
      render();
    },
  });
}

function selectList(id) {
  state.selected = id;
  searchQuery = '';
  $('#searchInput').value = '';
  openTaskId = null;
  setMobileView('tasks');
  render();
}

/* Handy-Ansicht: Listen → Aufgaben → Details, jeweils bildschirmfüllend */
const mobileMQ = window.matchMedia('(max-width: 700px)');
const isTouch = window.matchMedia('(pointer: coarse)').matches;
function setMobileView(v) { document.body.dataset.mview = v; updateStatusBar(); }

// Farbe hinter der iPhone-Statusleiste passend zur sichtbaren Ansicht
const themeMeta = document.querySelector('meta[name="theme-color"]');
function updateStatusBar() {
  let color = '#2564cf';
  if (document.body.dataset.mview === 'tasks' || $('#detail')?.classList.contains('open')) {
    const th = searchQuery ? THEMES.blue : themeOf(state.selected);
    if (th.photo && !$('#detail')?.classList.contains('open')) color = 'rgba(0,0,0,.12)';
    else color = th.photo ? '#2564cf' : th.fg;
  }
  document.documentElement.style.setProperty('--sb', color);
  if (themeMeta) themeMeta.content = color.startsWith('rgba') ? '#4f3c86' : color;
}
setMobileView('lists');

function openTask(id) {
  openTaskId = openTaskId === id ? null : id;
  renderMain();
  renderDetail();
}

/* =========================================================
   Menüs, Datumsauswahl, Dialoge
   ========================================================= */
const ctxEl = $('#ctx');
let ctxActions = [];

function showMenu(x, y, items) {
  ctxActions = [];
  ctxEl.innerHTML = items.map(it => {
    if (it === 'sep') return '<div class="ctx-sep"></div>';
    if (it.title) return `<div class="ctx-title">${esc(it.title)}</div>`;
    if (it.html) return it.html;
    const i = ctxActions.push(it.action) - 1;
    return `<button class="ctx-item ${it.danger ? 'danger' : ''} ${it.checked ? 'checked' : ''}" data-ctx="${i}">${it.icon ? icon(it.icon) : '<span style="width:16px"></span>'}<span>${esc(it.label)}</span>${it.hint ? `<span style="margin-left:auto;color:var(--text-3);font-size:12px">${esc(it.hint)}</span>` : ''}</button>`;
  }).join('');
  ctxEl.classList.remove('hidden');
  const r = ctxEl.getBoundingClientRect();
  ctxEl.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
  ctxEl.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
}
function hideMenu() { ctxEl.classList.add('hidden'); }

ctxEl.addEventListener('click', e => {
  const b = e.target.closest('[data-ctx]');
  if (b) { hideMenu(); ctxActions[+b.dataset.ctx]?.(); return; }
  const sw = e.target.closest('[data-swatch]');
  if (sw) { setTheme(sw.dataset.for, sw.dataset.swatch); hideMenu(); }
});
document.addEventListener('mousedown', e => { if (!ctxEl.contains(e.target)) hideMenu(); });

function pickNative(type, initial, x, y, cb) {
  if (isTouch) {
    // Auf Touch-Geräten ein sichtbares Feld im Dialog – das öffnet die System-Auswahl zuverlässig
    modalEl.innerHTML = `<form class="modal"><h2>${type === 'date' ? 'Datum auswählen' : 'Datum und Uhrzeit'}</h2>
      <label class="field"><input type="${type}" name="v" value="${esc(initial || '')}" required /></label>
      <div class="modal-actions"><button type="button" class="btn" data-m="cancel">Abbrechen</button><button type="submit" class="btn accent">Speichern</button></div></form>`;
    modalEl.classList.remove('hidden');
    const form = $('form', modalEl);
    modalEl.onclick = e => { if (e.target === modalEl || e.target.dataset.m === 'cancel') modalEl.classList.add('hidden'); };
    form.onsubmit = e => { e.preventDefault(); const v = form.v.value; modalEl.classList.add('hidden'); if (v) cb(v); };
    return;
  }
  const inp = document.createElement('input');
  inp.type = type;
  if (initial) inp.value = initial;
  Object.assign(inp.style, { position: 'fixed', left: x + 'px', top: y + 'px', opacity: 0, width: '1px', height: '1px', border: 0, padding: 0 });
  document.body.appendChild(inp);
  const done = () => setTimeout(() => inp.remove(), 50);
  inp.addEventListener('change', () => { if (inp.value) cb(inp.value); done(); });
  inp.addEventListener('cancel', done);
  inp.addEventListener('blur', () => setTimeout(() => inp.remove(), 400));
  try { inp.focus(); inp.showPicker(); } catch (err) { inp.click(); }
}

function dueMenu(x, y, current, set) {
  const t = todayKey();
  const items = [
    { title: 'Fällig' },
    { label: 'Heute', icon: 'calendar', hint: fmtWeekday.format(new Date()), action: () => set(t) },
    { label: 'Morgen', icon: 'calendar', hint: fmtWeekday.format(parseKey(addDays(t, 1))), action: () => set(addDays(t, 1)) },
    { label: 'Nächste Woche', icon: 'calendar', hint: fmtWeekday.format(parseKey(nextMonday())), action: () => set(nextMonday()) },
    'sep',
    { label: 'Datum auswählen', icon: 'calendar', action: () => pickNative('date', current, x, y, v => set(v)) },
  ];
  if (current) items.push('sep', { label: 'Fälligkeitsdatum entfernen', icon: 'trash', danger: true, action: () => set(null) });
  showMenu(x, y, items);
}

function reminderMenu(x, y, current, set) {
  const now = new Date();
  const later = new Date(now); later.setHours(now.getHours() + 3, 0, 0, 0);
  const tom = new Date(now); tom.setDate(now.getDate() + 1); tom.setHours(9, 0, 0, 0);
  const nw = parseKey(nextMonday()); nw.setHours(9, 0, 0, 0);
  const items = [{ title: 'Erinnerung' }];
  if (later.getDate() === now.getDate()) items.push({ label: 'Später heute', icon: 'bell', hint: fmtTime.format(later), action: () => set(localDT(later)) });
  items.push(
    { label: 'Morgen', icon: 'bell', hint: `${fmtWeekday.format(tom)}, ${fmtTime.format(tom)}`, action: () => set(localDT(tom)) },
    { label: 'Nächste Woche', icon: 'bell', hint: `${fmtWeekday.format(nw)}, ${fmtTime.format(nw)}`, action: () => set(localDT(nw)) },
    'sep',
    { label: 'Datum und Uhrzeit auswählen', icon: 'calendar', action: () => pickNative('datetime-local', current || localDT(later), x, y, v => set(v)) },
  );
  if (current) items.push('sep', { label: 'Erinnerung entfernen', icon: 'trash', danger: true, action: () => set(null) });
  showMenu(x, y, items);
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
}

function repeatMenu(x, y, current, set) {
  const items = [{ title: 'Wiederholen' }, ...Object.entries(REPEAT_LABEL).map(([k, label]) => ({ label, icon: 'repeat', checked: current === k, action: () => set(k) }))];
  if (current) items.push('sep', { label: 'Wiederholung entfernen', icon: 'trash', danger: true, action: () => set(null) });
  showMenu(x, y, items);
}

function moveMenu(x, y, task) {
  const all = [{ id: 'inbox', name: 'Aufgaben' }, ...state.lists];
  showMenu(x, y, [{ title: 'Aufgabe verschieben nach …' }, ...all.map(l => ({
    label: l.name, icon: l.id === 'inbox' ? 'home' : 'list', checked: task.listId === l.id,
    action: () => { task.listId = l.id; render(); },
  }))]);
}

function swatchesHTML(forId) {
  const cur = state.themes[forId] || SMART_BY_ID[forId]?.theme || state.lists.find(l => l.id === forId)?.theme || 'blue';
  return `<div class="ctx-title">Design</div><div class="swatches">${SWATCH_ORDER.map(k => {
    const th = THEMES[k];
    return `<button class="swatch ${cur === k ? 'active' : ''}" data-swatch="${k}" data-for="${forId}" style="background:${th.photo || th.fg}" title="${k}"></button>`;
  }).join('')}</div>`;
}

function setTheme(id, key) {
  const l = state.lists.find(x => x.id === id);
  if (l) l.theme = key; else { state.themes[id] = key; state.themesUpdatedAt = Date.now(); Sync.schedule(); }
  renderLists();
}

function taskMenu(x, y, t) {
  const inMyDay = t.myDay === todayKey();
  showMenu(x, y, [
    { label: inMyDay ? 'Aus „Mein Tag“ entfernen' : 'Zu „Mein Tag“ hinzufügen', icon: inMyDay ? 'sunOff' : 'sun', action: () => toggleMyDay(t.id) },
    { label: t.important ? 'Wichtigkeit entfernen' : 'Als wichtig markieren', icon: 'star', action: () => toggleImportant(t.id) },
    { label: t.done ? 'Als nicht erledigt markieren' : 'Als erledigt markieren', icon: 'check', action: () => toggleDone(t.id) },
    'sep',
    { label: 'Heute fällig', icon: 'calendar', action: () => { t.due = todayKey(); render(); } },
    { label: 'Morgen fällig', icon: 'calendar', action: () => { t.due = addDays(todayKey(), 1); render(); } },
    { label: 'Datum auswählen', icon: 'calendar', action: () => pickNative('date', t.due, x, y, v => { t.due = v; render(); }) },
    ...(t.due ? [{ label: 'Fälligkeitsdatum entfernen', icon: 'close', action: () => { t.due = null; render(); } }] : []),
    'sep',
    { label: 'Aufgabe verschieben nach …', icon: 'arrowRight', action: () => moveMenu(x, y, t) },
    'sep',
    { label: 'Aufgabe löschen', icon: 'trash', danger: true, hint: 'Entf', action: () => deleteTask(t.id) },
  ]);
}

function listMenu(x, y, id) {
  const user = isUserList(id);
  const key = id;
  const showDone = state.showCompleted[key];
  const items = [];
  if (user) items.push({ label: 'Liste umbenennen', icon: 'edit', action: () => { selectList(id); const h = $('#listTitle'); h.focus(); const r = document.createRange(); r.selectNodeContents(h); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } });
  items.push({ label: showDone ? 'Erledigte Aufgaben ausblenden' : 'Erledigte Aufgaben anzeigen', icon: 'check', action: () => { state.showCompleted[key] = !showDone; renderLists(); } });
  items.push({ label: 'Liste drucken', icon: 'print', action: () => window.print() });
  items.push('sep', { html: swatchesHTML(id) });
  if (user) items.push('sep', { label: 'Liste löschen', icon: 'trash', danger: true, action: () => deleteList(id) });
  showMenu(x, y, items);
}

function sortMenu(x, y) {
  const id = state.selected;
  const cur = state.sort[id];
  showMenu(x, y, [{ title: 'Sortieren nach' }, ...Object.entries(SORTS)
    .filter(([k]) => !(k === 'myday' && id === 'myday') && !(k === 'importance' && id === 'important'))
    .map(([k, s]) => ({
      label: s.label, checked: cur?.by === k,
      icon: { importance: 'star', due: 'calendar', myday: 'sun', alpha: 'sort', created: 'plus' }[k],
      action: () => { state.sort[id] = { by: k, dir: 'asc' }; renderLists(); },
    }))]);
}

const modalEl = $('#modal');
function confirmDialog({ title, text, ok, onOk }) {
  modalEl.innerHTML = `<div class="modal" role="dialog"><h2>${title}</h2><p>${text}</p>
    <div class="modal-actions"><button class="btn" data-m="cancel">Abbrechen</button><button class="btn primary" data-m="ok">${ok}</button></div></div>`;
  modalEl.classList.remove('hidden');
  const close = () => { modalEl.classList.add('hidden'); document.removeEventListener('keydown', onKey, true); };
  const onKey = e => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); close(); onOk(); }
  };
  document.addEventListener('keydown', onKey, true);
  modalEl.onclick = e => {
    if (e.target === modalEl || e.target.dataset.m === 'cancel') close();
    if (e.target.dataset.m === 'ok') { close(); onOk(); }
  };
  $('[data-m="ok"]', modalEl).focus();
}

let toastTimer;
function toast(msg, actionLabel, action) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${actionLabel ? `<button>${esc(actionLabel)}</button>` : ''}`;
  el.classList.remove('hidden');
  if (actionLabel) el.querySelector('button').onclick = () => { el.classList.add('hidden'); action(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 6000);
}

/* =========================================================
   Ereignisse: Seitenleiste
   ========================================================= */
document.addEventListener('click', e => {
  const nav = e.target.closest('[data-nav]');
  if (nav && !nav.querySelector('input')) selectList(nav.dataset.nav);
});
$('#sidebar').addEventListener('contextmenu', e => {
  const nav = e.target.closest('[data-nav]');
  if (!nav) return;
  e.preventDefault();
  listMenu(e.clientX, e.clientY, nav.dataset.nav);
});
$('#sidebar').addEventListener('dblclick', e => {
  const nav = e.target.closest('[data-nav]');
  if (!nav || !isUserList(nav.dataset.nav)) return;
  const id = nav.dataset.nav;
  const label = nav.querySelector('.nav-label');
  const inp = document.createElement('input');
  inp.value = listById(id).name;
  label.replaceWith(inp);
  inp.focus(); inp.select();
  const finish = () => renameList(id, inp.value);
  inp.addEventListener('blur', finish, { once: true });
  inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') inp.blur(); if (ev.key === 'Escape') { inp.value = ''; inp.blur(); } });
});
$('#newListBtn').addEventListener('click', createList);
$('#soundBtn').addEventListener('click', () => { Sound.toggle(); renderSidebar(); });

$('#searchInput').addEventListener('input', e => {
  searchQuery = e.target.value.trim();
  openTaskId = null;
  renderSidebar(); renderMain(); renderDetail();
});
$('#searchInput').addEventListener('keydown', e => { if (e.key === 'Escape') { e.target.value = ''; searchQuery = ''; render(); } });

/* =========================================================
   Ereignisse: Hauptbereich
   ========================================================= */
const h1 = $('#listTitle');
h1.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); h1.blur(); }
  if (e.key === 'Escape') { h1.textContent = listById(state.selected)?.name || ''; h1.blur(); }
});
h1.addEventListener('blur', () => {
  if (isUserList(state.selected)) {
    const name = h1.textContent.trim();
    if (name) renameList(state.selected, name); else h1.textContent = listById(state.selected).name;
    $('#addInput').focus();
  }
});

$('#listMenuBtn').addEventListener('click', e => { const r = e.currentTarget.getBoundingClientRect(); listMenu(r.left, r.bottom + 4, state.selected); });
$('#sortBtn').addEventListener('click', e => { const r = e.currentTarget.getBoundingClientRect(); sortMenu(r.right - 240, r.bottom + 4); });
$('#sortChip').addEventListener('click', e => {
  const b = e.target.closest('[data-sort]'); if (!b) return;
  const s = state.sort[state.selected];
  if (b.dataset.sort === 'clear') delete state.sort[state.selected];
  else s.dir = s.dir === 'asc' ? 'desc' : 'asc';
  renderLists();
});

const tasksEl = $('#tasks');
tasksEl.addEventListener('click', e => {
  if (Date.now() < suppressClickUntil) return; // gerade gewischt, kein Tippen
  const g = e.target.closest('[data-group]');
  if (g) {
    const k = g.dataset.group;
    const cur = k.startsWith('g_') ? state.showCompleted[k] !== false : !!(state.showCompleted[k] ?? (searchQuery ? true : false));
    state.showCompleted[k] = !cur;
    renderMain(); save();
    return;
  }
  const row = e.target.closest('[data-task]');
  if (!row) return;
  const id = row.dataset.task;
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'toggle') toggleDone(id, row);
  else if (act === 'star') toggleImportant(id);
  else openTask(id);
});
tasksEl.addEventListener('contextmenu', e => {
  const row = e.target.closest('[data-task]');
  if (!row) return;
  e.preventDefault();
  taskMenu(e.clientX, e.clientY, taskById(row.dataset.task));
});

/* Drag & Drop: Reihenfolge ändern und auf Listen in der Seitenleiste ziehen */
let dragId = null;
tasksEl.addEventListener('dragstart', e => {
  const row = e.target.closest('[data-task]'); if (!row) return;
  dragId = row.dataset.task; row.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', dragId);
});
tasksEl.addEventListener('dragend', () => { dragId = null; document.querySelectorAll('.dragging,.drop-target').forEach(x => x.classList.remove('dragging', 'drop-target')); });
tasksEl.addEventListener('dragover', e => {
  if (!dragId || state.sort[state.selected] || state.selected === 'planned') return;
  const row = e.target.closest('[data-task]');
  if (!row || row.dataset.task === dragId) return;
  e.preventDefault();
  const dragEl = tasksEl.querySelector(`[data-task="${dragId}"]`);
  const r = row.getBoundingClientRect();
  const after = e.clientY > r.top + r.height / 2;
  row.parentNode.insertBefore(dragEl, after ? row.nextSibling : row);
});
tasksEl.addEventListener('drop', e => {
  e.preventDefault();
  if (!dragId) return;
  // Neue Reihenfolge aus dem DOM übernehmen
  const ids = [...tasksEl.querySelectorAll('.task:not(.done)')].map(x => x.dataset.task);
  const base = Date.now();
  ids.forEach((id, i) => { const t = taskById(id); if (t) t.order = base - i; });
  save();
});
$('#sidebar').addEventListener('dragover', e => {
  const nav = e.target.closest('[data-nav]');
  document.querySelectorAll('.drop-target').forEach(x => x.classList.remove('drop-target'));
  if (!nav || !dragId || nav.dataset.nav === 'planned') return;
  e.preventDefault();
  nav.classList.add('drop-target');
});
$('#sidebar').addEventListener('drop', e => {
  const nav = e.target.closest('[data-nav]');
  if (!nav || !dragId) return;
  e.preventDefault();
  const t = taskById(dragId);
  const id = nav.dataset.nav;
  if (id === 'myday') t.myDay = todayKey();
  else if (id === 'important') t.important = true;
  else t.listId = id;
  Sound.play('add');
  render();
});

/* Eingabeleiste */
const addBar = $('#addBar');
const addInput = $('#addInput');
addInput.addEventListener('focus', () => addBar.classList.add('focused'));
addInput.addEventListener('blur', () => setTimeout(() => {
  if (!addBar.contains(document.activeElement) && ctxEl.classList.contains('hidden')) addBar.classList.remove('focused');
}, 150));
addInput.addEventListener('input', () => addBar.classList.toggle('has-text', !!addInput.value.trim()));
addInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') { addTask(addInput.value); addInput.value = ''; addBar.classList.remove('has-text'); }
  if (e.key === 'Escape') { addInput.value = ''; addInput.blur(); addBar.classList.remove('has-text', 'focused'); }
});
$('#addSubmit').addEventListener('click', () => { addTask(addInput.value); addInput.value = ''; addBar.classList.remove('has-text'); addInput.focus(); });

function updateAddTools() {
  document.querySelectorAll('[data-add]').forEach(b => b.classList.toggle('set', !!pendingNew[b.dataset.add]));
  const parts = [];
  if (pendingNew.due) parts.push(`Fällig: ${relDay(pendingNew.due)}`);
  if (pendingNew.reminder) parts.push(`Erinnerung: ${relDay(pendingNew.reminder.slice(0, 10))}, ${pendingNew.reminder.slice(11)}`);
  if (pendingNew.repeat) parts.push(REPEAT_LABEL[pendingNew.repeat]);
  const badge = $('#addBadge');
  badge.textContent = parts.join(' · ');
  badge.classList.toggle('hidden', !parts.length);
}
$('#addTools').addEventListener('mousedown', e => { if (e.target.closest('[data-add]')) e.preventDefault(); });
$('#addTools').addEventListener('click', e => {
  const b = e.target.closest('[data-add]'); if (!b) return;
  const r = b.getBoundingClientRect();
  const x = r.left, y = r.top - 8;
  const k = b.dataset.add;
  const set = v => { pendingNew[k] = v; updateAddTools(); addInput.focus(); };
  const show = fn => { fn(x, y, pendingNew[k], set); const m = ctxEl.getBoundingClientRect(); ctxEl.style.top = Math.max(8, r.top - m.height - 6) + 'px'; };
  if (k === 'due') show(dueMenu);
  if (k === 'reminder') show(reminderMenu);
  if (k === 'repeat') show(repeatMenu);
});

/* =========================================================
   Ereignisse: Detailbereich
   ========================================================= */
const detailEl = $('#detail');
detailEl.addEventListener('click', e => {
  const t = taskById(openTaskId); if (!t) return;
  const el = e.target.closest('[data-dact]'); if (!el) return;
  const a = el.dataset.dact;
  const r = el.getBoundingClientRect();
  const stepEl = e.target.closest('[data-step]');
  const step = stepEl && t.steps.find(s => s.id === stepEl.dataset.step);
  switch (a) {
    case 'toggle': toggleDone(t.id, null, el.querySelector('.circle')); break;
    case 'star': toggleImportant(t.id); break;
    case 'myday': toggleMyDay(t.id, true); break;
    case 'mydayOff': e.stopPropagation(); toggleMyDay(t.id, false); break;
    case 'due': dueMenu(r.left + 16, r.bottom, t.due, v => { t.due = v; if (!v) t.repeat = null; render(); }); break;
    case 'dueOff': e.stopPropagation(); t.due = null; t.repeat = null; render(); break;
    case 'reminder': reminderMenu(r.left + 16, r.bottom, t.reminder, v => { t.reminder = v; t.reminderFired = false; render(); }); break;
    case 'reminderOff': e.stopPropagation(); t.reminder = null; render(); break;
    case 'repeat': repeatMenu(r.left + 16, r.bottom, t.repeat, v => { t.repeat = v; if (v && !t.due) t.due = todayKey(); render(); }); break;
    case 'repeatOff': e.stopPropagation(); t.repeat = null; render(); break;
    case 'moveList': moveMenu(r.left + 16, r.bottom, t); break;
    case 'close': openTaskId = null; renderMain(); renderDetail(); break;
    case 'delete': deleteTask(t.id); break;
    case 'stepToggle':
      step.done = !step.done;
      if (step.done) Sound.play('step');
      render(); break;
    case 'stepDelete':
      t.steps = t.steps.filter(s => s !== step);
      render(); break;
  }
});
detailEl.addEventListener('input', e => {
  const t = taskById(openTaskId); if (!t) return;
  if (e.target.id === 'dTitle') { t.title = e.target.value.replace(/\n/g, ' '); autoGrow(e.target); renderMain(); save(); }
  if (e.target.id === 'dNote') { t.note = e.target.value; t.noteUpdated = Date.now(); renderMain(); save(); }
  if (e.target.dataset.dact === 'stepEdit') {
    const s = t.steps.find(x => x.id === e.target.closest('[data-step]').dataset.step);
    s.title = e.target.value; save();
  }
});
detailEl.addEventListener('keydown', e => {
  const t = taskById(openTaskId); if (!t) return;
  if (e.target.id === 'dTitle' && e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
  if (e.target.id === 'dAddStep' && e.key === 'Enter') {
    const v = e.target.value.trim(); if (!v) return;
    t.steps.push({ id: uid(), title: v, done: false });
    Sound.play('add');
    render();
    $('#dAddStep').focus();
  }
  if (e.target.dataset.dact === 'stepEdit' && e.key === 'Enter') e.target.blur();
});
detailEl.addEventListener('focusout', e => {
  const t = taskById(openTaskId); if (!t) return;
  if (e.target.id === 'dTitle' && !t.title.trim()) { t.title = 'Unbenannte Aufgabe'; e.target.value = t.title; renderMain(); save(); }
  if (e.target.dataset.dact === 'stepEdit' && !e.target.value.trim()) {
    t.steps = t.steps.filter(s => s.id !== e.target.closest('[data-step]').dataset.step);
    render();
  }
});

/* =========================================================
   Tastatur
   ========================================================= */
document.addEventListener('keydown', e => {
  const typing = /INPUT|TEXTAREA/.test(document.activeElement.tagName) || document.activeElement.isContentEditable;
  if (e.key === 'Escape') {
    if (!ctxEl.classList.contains('hidden')) return hideMenu();
    if (openTaskId && !typing) { openTaskId = null; renderMain(); renderDetail(); }
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); addInput.focus(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); $('#searchInput').focus(); }
  if (e.key === 'Delete' && !typing && openTaskId) deleteTask(openTaskId);
});

/* =========================================================
   Erinnerungen
   ========================================================= */
function checkReminders() {
  const now = Date.now();
  let changed = false;
  state.tasks.forEach(t => {
    if (t.reminder && !t.reminderFired && !t.done && new Date(t.reminder).getTime() <= now) {
      t.reminderFired = true; changed = true;
      Sound.play('reminder');
      toast(`Erinnerung: ${t.title}`, 'Öffnen', () => { openTaskId = t.id; renderMain(); renderDetail(); });
      Push.notify('Erinnerung', t.title, 'rem-' + t.id);
    }
  });
  if (changed) render();
}
setInterval(checkReminders, 20000);

// Tageswechsel: „Mein Tag“ beginnt neu
let lastDay = todayKey();
setInterval(() => { if (todayKey() !== lastDay) { lastDay = todayKey(); render(); } }, 60000);

/* =========================================================
   Konto: Profil, Anmeldung, Verwaltung
   ========================================================= */
const STATUS_TEXT = {
  local: () => Sync.isDesktop ? 'Nur auf diesem Gerät' : '',
  idle: () => 'Verbunden',
  syncing: () => 'Synchronisiere …',
  ok: () => `Synchronisiert · ${fmtTime.format(new Date(Sync.lastSync))}`,
  offline: () => 'Offline – Änderungen werden später übertragen',
  error: () => 'Sync-Fehler',
  auth: () => 'Bitte erneut anmelden',
};

function renderProfile() {
  const u = Sync.user;
  const name = u ? u.displayName : 'Lokales Konto';
  $('#profileName').textContent = name;
  $('#avatar').textContent = (name.trim()[0] || '?').toUpperCase();
  const sub = $('#profileSub');
  sub.textContent = STATUS_TEXT[Sync.status]?.() || '';
  sub.className = 'profile-sub ' + (['offline', 'error', 'auth'].includes(Sync.status) ? 'warn' : '');
  sub.title = Sync.lastError || '';
}

async function accountMenu(x, y) {
  const u = Sync.user;
  const items = [];
  const push = await Push.state();
  if (u) {
    items.push({ title: `${u.displayName} (@${u.username})` });
    items.push({ label: 'Jetzt synchronisieren', icon: 'repeat', action: () => Sync.syncNow() });
    if (push !== 'on' && push !== 'needs-install' && push !== 'unsupported') {
      // Auch ohne Push auf diesem Gerät: Übersicht der anderen Geräte
      items.push({ label: 'Geräte für Benachrichtigungen', icon: 'bell', action: pushDevicesDialog });
    }
    if (push === 'on') {
      items.push({ label: 'Test-Benachrichtigung senden', icon: 'bell', action: sendTestPush });
      items.push({ label: 'Geräte für Benachrichtigungen', icon: 'bell', action: pushDevicesDialog });
      items.push({ label: 'Benachrichtigungen ausschalten', icon: 'bell', action: () => Push.disable().then(() => toast('Benachrichtigungen ausgeschaltet')) });
    } else if (push === 'off') {
      items.push({ label: 'Benachrichtigungen einschalten', icon: 'bell', action: enablePush });
    } else if (push === 'needs-install') {
      items.push({ label: 'Benachrichtigungen einschalten', icon: 'bell', action: installHint });
    } else if (push === 'denied') {
      items.push({ label: 'Benachrichtigungen blockiert', icon: 'bell', action: pushCheckDialog });
    } else if (push === 'insecure') {
      items.push({ label: 'Benachrichtigungen einschalten', icon: 'bell', action: pushCheckDialog });
    }
    if (!Sync.isDesktop) items.push({ label: 'Benachrichtigungen prüfen', icon: 'check', action: pushCheckDialog });
    items.push({ label: 'Namen ändern', icon: 'edit', action: changeNameDialog });
    items.push({ label: 'Passwort ändern', icon: 'edit', action: changePasswordDialog });
    if (u.isAdmin) items.push({ label: 'Benutzerverwaltung', icon: 'person', action: adminDialog });
    items.push('sep');
    if (Sync.isDesktop) items.push({ html: `<div class="ctx-title" style="font-weight:400">Server: ${esc(Sync.server)}</div>` });
    items.push({ label: 'Abmelden', icon: 'arrowRight', danger: true, action: logoutFlow });
  } else {
    items.push({ title: 'Lokales Konto' });
    items.push({ label: 'Mit Sync-Server verbinden …', icon: 'repeat', action: () => showAuthScreen() });
  }
  showMenu(x, y, items);
}

function logoutFlow() {
  confirmDialog({
    title: 'Abmelden?',
    text: Sync.isDesktop
      ? 'Die Aufgaben bleiben auf diesem Gerät gespeichert, werden aber nicht mehr synchronisiert.'
      : 'Du wirst in diesem Browser abgemeldet. Deine Aufgaben bleiben auf dem Server gespeichert.',
    ok: 'Abmelden',
    onOk: async () => { await Push.beforeLogout(); await Sync.logout(); location.reload(); },
  });
}

function enablePush() {
  // Direkt im Tippen ausführen – iOS fragt nur dann nach der Erlaubnis
  Push.enable()
    .then(() => { toast('Benachrichtigungen sind eingeschaltet'); return sendTestPush(); })
    .catch(e => toast(e.message));
}

async function sendTestPush() {
  try {
    const r = await Push.test();
    toast(r.sent === r.total
      ? `Test-Benachrichtigung an ${r.total === 1 ? '1 Gerät' : r.total + ' Geräte'} verschickt`
      : `Nur ${r.sent} von ${r.total} Geräten erreicht – Details unter „Geräte für Benachrichtigungen“`);
  } catch (e) { toast(e.message); }
}

async function pushCheckDialog() {
  modalEl.innerHTML = '<div class="modal"><h2>Benachrichtigungen prüfen</h2><p>Prüfe …</p></div>';
  modalEl.classList.remove('hidden');
  const checks = await Push.diagnose();
  const allOk = checks.every(c => c.ok);
  const firstBad = checks.find(c => !c.ok);
  const canEnable = Push.canPush && Sync.loggedIn && (!Push.isIOS || Push.isStandalone) && Notification.permission !== 'denied';
  modalEl.innerHTML = `<div class="modal"><h2>Benachrichtigungen prüfen</h2>
    <ul class="check-list">${checks.map(c => `<li class="${c.ok ? 'ok' : 'bad'}">
      <span class="ck">${c.ok ? '✓' : '✗'}</span>
      <span><b>${esc(c.label)}</b>${c.hint ? `<small>${esc(c.hint)}</small>` : ''}</span></li>`).join('')}</ul>
    <p class="hint-small">${allOk ? 'Alles bereit – Erinnerungen kommen auch bei gesperrtem iPhone an.' : `Als Nächstes: ${esc(firstBad.label)}.`}</p>
    <div class="modal-actions">
      ${canEnable && !allOk ? '<button class="btn accent" data-pc="enable">Einschalten</button>' : ''}
      ${allOk ? '<button class="btn" data-pc="test">Test senden</button>' : ''}
      <button class="btn${canEnable && !allOk ? '' : ' accent'}" data-m="cancel">Schließen</button>
    </div></div>`;
  modalEl.onchange = null;
  modalEl.onclick = e => {
    if (e.target === modalEl || e.target.dataset.m === 'cancel') return modalEl.classList.add('hidden');
    const a = e.target.closest('[data-pc]')?.dataset.pc;
    if (a === 'enable') {
      // Muss direkt im Tippen passieren (Safari)
      Push.enable().then(() => sendTestPush()).catch(err => toast(err.message)).finally(() => setTimeout(pushCheckDialog, 1200));
    }
    if (a === 'test') sendTestPush().finally(() => setTimeout(pushCheckDialog, 1500));
  };
}

async function pushDevicesDialog() {
  let data;
  try { data = await Push.devices(); } catch (e) { return toast(e.message); }
  const when = ts => ts ? new Date(ts).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : 'noch nie';
  const svc = s => /apple/.test(s) ? 'Apple' : /google|fcm/.test(s) ? 'Google' : /mozilla/.test(s) ? 'Mozilla' : /windows|notify/.test(s) ? 'Microsoft' : s;
  modalEl.innerHTML = `<div class="modal wide"><h2>Geräte für Benachrichtigungen</h2>
    ${data.devices.length ? `<div class="user-table">${data.devices.map(d => `
      <div class="ut-row dev-row" data-dev="${d.id}">
        <span><b>${esc(d.device || 'Gerät')}${d.thisDevice ? ' · dieses Gerät' : ''}</b><small>über ${esc(svc(d.service))} · seit ${when(d.createdAt)}</small></span>
        <span class="${d.lastError ? 'dev-bad' : 'dev-ok'}">${d.lastError ? `Fehler: ${esc(d.lastError)}` : `Zuletzt zugestellt: ${when(d.lastOk)}`}</span>
        <span class="ut-actions"><button class="icon-btn" data-devdel="${d.id}" title="Gerät entfernen">${icon('trash')}</button></span>
      </div>`).join('')}</div>`
    : '<p>Noch kein Gerät angemeldet. Öffne Aufgaben auf dem Handy und schalte im Profil die Benachrichtigungen ein.</p>'}
    <div class="modal-actions">
      ${data.devices.length ? '<button class="btn" data-devtest="1">Test senden</button>' : ''}
      <button class="btn accent" data-m="cancel">Schließen</button>
    </div></div>`;
  modalEl.classList.remove('hidden');
  modalEl.onchange = null;
  modalEl.onclick = async e => {
    if (e.target === modalEl || e.target.dataset.m === 'cancel') return modalEl.classList.add('hidden');
    const del = e.target.closest('[data-devdel]');
    if (del) { await Push.removeDevice(del.dataset.devdel).catch(() => {}); return pushDevicesDialog(); }
    if (e.target.closest('[data-devtest]')) { await sendTestPush(); setTimeout(pushDevicesDialog, 1500); }
  };
}

function installHint() {
  modalEl.innerHTML = `<div class="modal"><h2>Zum Home-Bildschirm hinzufügen</h2>
    <p>Auf dem iPhone kommen Erinnerungen nur an, wenn Aufgaben als App auf dem Home-Bildschirm liegt:</p>
    <ol class="install-steps">
      <li>Unten auf <b>Teilen</b> <span class="share-ic">${icon('share')}</span> tippen</li>
      <li><b>Zum Home-Bildschirm</b> wählen und <b>Hinzufügen</b> tippen</li>
      <li>Aufgaben vom Home-Bildschirm öffnen, anmelden und hier <b>Benachrichtigungen einschalten</b></li>
    </ol>
    <p class="hint-small">Benötigt iOS 16.4 oder neuer und eine HTTPS-Adresse.</p>
    <div class="modal-actions"><button class="btn accent" data-m="cancel">Verstanden</button></div></div>`;
  modalEl.classList.remove('hidden');
  modalEl.onclick = e => { if (e.target === modalEl || e.target.dataset.m === 'cancel') modalEl.classList.add('hidden'); };
}

function showAuthScreen() {
  const canCancel = Sync.isDesktop;
  let mode = 'login';
  let allowRegistration = true;
  const el = document.createElement('div');
  el.className = 'auth-screen';
  el.innerHTML = `
    <form class="auth-card" novalidate>
      <div class="auth-logo">${icon('check')}</div>
      <h2 class="auth-title">Aufgaben</h2>
      <p class="auth-lead">Melde dich an, um deine Aufgaben auf allen Geräten zu synchronisieren.</p>
      <div class="auth-tabs">
        <button type="button" data-mode="login" class="on">Anmelden</button>
        <button type="button" data-mode="register">Konto erstellen</button>
      </div>
      ${Sync.isDesktop ? `<label class="field"><span>Server-Adresse</span><input name="server" placeholder="z. B. http://192.168.1.10:3000" value="${esc(Sync.lastServer)}" autocomplete="url" /></label>` : ''}
      <label class="field reg-only"><span>Anzeigename</span><input name="displayName" autocomplete="name" maxlength="60" /></label>
      <label class="field"><span>Benutzername</span><input name="username" autocomplete="username" maxlength="32" /></label>
      <label class="field"><span>Passwort</span><input name="password" type="password" autocomplete="current-password" /></label>
      <label class="field reg-only"><span>Passwort wiederholen</span><input name="password2" type="password" autocomplete="new-password" /></label>
      <div class="auth-error hidden"></div>
      <button class="auth-submit" type="submit">Anmelden</button>
      ${canCancel ? '<button class="auth-cancel" type="button">Ohne Konto weiter nutzen</button>' : ''}
      <p class="auth-hint"></p>
    </form>`;
  document.body.appendChild(el);
  const form = $('form', el);
  const err = $('.auth-error', el);
  const showErr = m => { err.textContent = m; err.classList.toggle('hidden', !m); };

  const setMode = m => {
    mode = m;
    el.classList.toggle('register', m === 'register');
    el.querySelectorAll('[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
    $('.auth-submit', el).textContent = m === 'register' ? 'Konto erstellen' : 'Anmelden';
    form.password.autocomplete = m === 'register' ? 'new-password' : 'current-password';
    showErr('');
  };
  el.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));

  async function loadConfig() {
    const hint = $('.auth-hint', el);
    try {
      const cfg = await Sync.config(form.server?.value);
      allowRegistration = cfg.allowRegistration;
      $('[data-mode="register"]', el).classList.toggle('hidden', !allowRegistration);
      if (!allowRegistration && mode === 'register') setMode('login');
      if (!cfg.hasUsers) { setMode('register'); hint.textContent = 'Noch kein Konto auf diesem Server – das erste Konto wird Administrator.'; }
      else hint.textContent = '';
    } catch { hint.textContent = Sync.isDesktop ? '' : 'Server nicht erreichbar.'; }
  }
  if (!Sync.isDesktop || form.server.value) loadConfig();
  form.server?.addEventListener('change', loadConfig);

  $('.auth-cancel', el)?.addEventListener('click', () => el.remove());
  form.addEventListener('submit', async e => {
    e.preventDefault();
    showErr('');
    const f = form.elements;
    if (mode === 'register' && f.password.value !== f.password2.value) return showErr('Die Passwörter stimmen nicht überein.');
    const btn = $('.auth-submit', el);
    btn.disabled = true;
    try {
      await Sync.login({
        server: f.server?.value, username: f.username.value.trim(), password: f.password.value,
        register: mode === 'register', displayName: f.displayName.value.trim(),
      });
      location.reload();
    } catch (ex) {
      showErr(ex.message);
      btn.disabled = false;
    }
  });
  setTimeout(() => (form.server && !form.server.value ? form.server : form.username).focus(), 50);
}

function formDialog({ title, fields, ok, onOk }) {
  modalEl.innerHTML = `<form class="modal" novalidate><h2>${title}</h2>
    ${fields.map(f => `<label class="field"><span>${f.label}</span><input name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value || '')}" autocomplete="${f.autocomplete || 'off'}" /></label>`).join('')}
    <div class="auth-error hidden"></div>
    <div class="modal-actions"><button type="button" class="btn" data-m="cancel">Abbrechen</button><button type="submit" class="btn accent">${ok}</button></div></form>`;
  modalEl.classList.remove('hidden');
  const form = $('form', modalEl);
  const close = () => modalEl.classList.add('hidden');
  modalEl.onclick = e => { if (e.target === modalEl || e.target.dataset.m === 'cancel') close(); };
  form.onkeydown = e => { if (e.key === 'Escape') close(); };
  form.onsubmit = async e => {
    e.preventDefault();
    const err = $('.auth-error', form);
    try { await onOk(Object.fromEntries(new FormData(form))); close(); }
    catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
  };
  form.querySelector('input').focus();
}

function changeNameDialog() {
  formDialog({
    title: 'Namen ändern', ok: 'Speichern',
    fields: [{ name: 'displayName', label: 'Anzeigename', value: Sync.user.displayName }],
    onOk: async v => { const r = await Sync.api('/api/me', { method: 'PATCH', body: v }); Sync.updateUser(r.user); toast('Name gespeichert'); },
  });
}

function changePasswordDialog() {
  formDialog({
    title: 'Passwort ändern', ok: 'Ändern',
    fields: [
      { name: 'oldPassword', label: 'Aktuelles Passwort', type: 'password', autocomplete: 'current-password' },
      { name: 'newPassword', label: 'Neues Passwort', type: 'password', autocomplete: 'new-password' },
      { name: 'newPassword2', label: 'Neues Passwort wiederholen', type: 'password', autocomplete: 'new-password' },
    ],
    onOk: async v => {
      if (v.newPassword !== v.newPassword2) throw new Error('Die neuen Passwörter stimmen nicht überein.');
      await Sync.api('/api/password', { method: 'POST', body: v });
      toast('Passwort geändert. Andere Geräte wurden abgemeldet.');
    },
  });
}

async function adminDialog() {
  let data;
  try { data = await Sync.api('/api/admin/users'); } catch (e) { return toast(e.message); }
  const fmtDT = ts => ts ? new Date(ts).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '–';
  modalEl.innerHTML = `<div class="modal wide"><h2>Benutzerverwaltung</h2>
    <label class="switch-row"><input type="checkbox" id="regToggle" ${data.allowRegistration ? 'checked' : ''}/> Neue Konten dürfen sich selbst registrieren</label>
    <div class="user-table">
      <div class="ut-head"><span>Benutzer</span><span>Zuletzt aktiv</span><span>Admin</span><span></span></div>
      ${data.users.map(u => `<div class="ut-row" data-uid="${u.id}">
        <span><b>${esc(u.displayName)}</b><small>@${esc(u.username)}</small></span>
        <span>${fmtDT(u.lastSeen)}</span>
        <span><input type="checkbox" data-u="admin" ${u.isAdmin ? 'checked' : ''} ${u.id === Sync.user.id ? 'disabled' : ''}/></span>
        <span class="ut-actions">
          <button class="icon-btn" data-u="pw" title="Passwort zurücksetzen">${icon('edit')}</button>
          ${u.id === Sync.user.id ? '' : `<button class="icon-btn" data-u="del" title="Benutzer löschen">${icon('trash')}</button>`}
        </span>
      </div>`).join('')}
    </div>
    <div class="modal-actions"><button class="btn" data-m="cancel">Schließen</button></div></div>`;
  modalEl.classList.remove('hidden');
  modalEl.onclick = async e => {
    if (e.target === modalEl || e.target.dataset.m === 'cancel') return modalEl.classList.add('hidden');
    const b = e.target.closest('[data-u]');
    if (!b || b.type === 'checkbox') return;
    const row = b.closest('[data-uid]');
    const id = row.dataset.uid;
    const name = row.querySelector('b').textContent;
    if (b.dataset.u === 'del') {
      confirmDialog({
        title: 'Benutzer löschen?', ok: 'Benutzer löschen',
        text: `„${esc(name)}“ und alle Aufgaben dieses Kontos werden endgültig vom Server gelöscht.`,
        onOk: async () => { try { await Sync.api(`/api/admin/users/${id}`, { method: 'DELETE' }); } catch (ex) { toast(ex.message); } adminDialog(); },
      });
    }
    if (b.dataset.u === 'pw') {
      formDialog({
        title: `Neues Passwort für ${esc(name)}`, ok: 'Setzen',
        fields: [{ name: 'password', label: 'Neues Passwort', type: 'password', autocomplete: 'new-password' }],
        onOk: async v => { await Sync.api(`/api/admin/users/${id}`, { method: 'PATCH', body: v }); toast('Passwort gesetzt'); },
      });
    }
  };
  modalEl.onchange = async e => {
    try {
      if (e.target.id === 'regToggle') await Sync.api('/api/admin/settings', { method: 'PATCH', body: { allowRegistration: e.target.checked } });
      if (e.target.dataset.u === 'admin') await Sync.api(`/api/admin/users/${e.target.closest('[data-uid]').dataset.uid}`, { method: 'PATCH', body: { isAdmin: e.target.checked } });
    } catch (ex) { toast(ex.message); adminDialog(); }
  };
}

$('#backBtn').addEventListener('click', () => {
  openTaskId = null;
  renderDetail();
  setMobileView('lists');
  renderSidebar();
});
// Suche auf dem Handy: Treffer in der Aufgaben-Ansicht zeigen
$('#searchInput').addEventListener('input', () => { if (searchQuery) setMobileView('tasks'); });

/* Langes Drücken öffnet auf Touch-Geräten das Kontextmenü */
function longPress(container, selector, handler) {
  let timer = null, fired = false, sx = 0, sy = 0;
  container.addEventListener('touchstart', e => {
    const el = e.target.closest(selector);
    if (!el || e.touches.length !== 1) return;
    fired = false;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    timer = setTimeout(() => {
      fired = true;
      if (navigator.vibrate) navigator.vibrate(10);
      handler(el, sx, sy);
    }, 480);
  }, { passive: true });
  const cancel = () => clearTimeout(timer);
  container.addEventListener('touchmove', e => {
    const t = e.touches[0];
    if (Math.abs(t.clientX - sx) > 8 || Math.abs(t.clientY - sy) > 8) cancel();
  }, { passive: true });
  container.addEventListener('touchend', e => { cancel(); if (fired) { e.preventDefault(); fired = false; } });
  container.addEventListener('touchcancel', cancel);
}
longPress(tasksEl, '[data-task]', (el, x, y) => taskMenu(x, y, taskById(el.dataset.task)));
longPress($('#sidebar'), '[data-nav]', (el, x, y) => listMenu(x, y, el.dataset.nav));
// iOS liefert beim langen Drücken zusätzlich ein contextmenu-Ereignis – das eigene Menü reicht
if (isTouch) document.addEventListener('contextmenu', e => { if (e.target.closest('[data-task],[data-nav]')) e.preventDefault(); }, true);

/* =========================================================
   Wischgesten (Touch)
   - vom linken Rand nach rechts: zurück (Details → Aufgaben → Listen)
   - Aufgabe nach rechts: erledigen, nach links: löschen
   ========================================================= */
let suppressClickUntil = 0;
if (isTouch) {
  const W = () => window.innerWidth;
  const EDGE = 28;
  let g = null;

  const reset = el => { if (!el) return; el.style.transition = ''; el.style.transform = ''; el.style.visibility = ''; };

  document.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || !ctxEl.classList.contains('hidden') || !modalEl.classList.contains('hidden')) return;
    const t = e.touches[0];
    const detailOpen = $('#detail').classList.contains('open');
    const view = document.body.dataset.mview;
    if (mobileMQ.matches && t.clientX <= EDGE && (detailOpen || view === 'tasks')) {
      g = { type: 'page', x: t.clientX, y: t.clientY, dx: 0, lock: null,
        el: detailOpen ? $('#detail') : $('#main'), under: detailOpen ? $('#main') : $('#sidebar'), detail: detailOpen };
      return;
    }
    const row = e.target.closest('.task');
    if (row && !e.target.closest('.check,.star-btn') && tasksEl.contains(row)) {
      g = { type: 'row', x: t.clientX, y: t.clientY, dx: 0, lock: null, row, bg: null };
    }
  }, { passive: true });

  document.addEventListener('touchmove', e => {
    if (!g) return;
    const t = e.touches[0];
    const dx = t.clientX - g.x, dy = t.clientY - g.y;
    if (!g.lock) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) g.lock = 'x';
      else if (Math.abs(dy) > 10) { g = null; return; }
      else return;
    }
    e.preventDefault();
    g.dx = dx;
    if (g.type === 'page') {
      const x = Math.max(0, dx);
      g.el.style.transition = 'none';
      g.el.style.transform = `translateX(${x}px)`;
      g.under.style.transition = 'none';
      g.under.style.visibility = 'visible';
      g.under.style.transform = g.detail ? 'none' : `translateX(${-25 + 25 * Math.min(1, x / W())}%)`;
    } else {
      const row = g.row;
      if (!g.bg) {
        row.classList.add('swiping');
        g.bg = document.createElement('div');
        g.bg.className = 'swipe-bg';
        const scroll = $('#tasksScroll');
        const rr = row.getBoundingClientRect(), sr = scroll.getBoundingClientRect();
        Object.assign(g.bg.style, { left: rr.left - sr.left + 'px', top: rr.top - sr.top + scroll.scrollTop + 'px', width: rr.width + 'px', height: rr.height + 'px' });
        scroll.appendChild(g.bg);
      }
      const done = row.classList.contains('done');
      const right = dx > 0;
      g.bg.className = 'swipe-bg ' + (right ? 'done' : 'del') + (Math.abs(dx) > 90 ? ' armed' : '');
      g.bg.innerHTML = right ? `${icon(done ? 'repeat' : 'check')}<span>${done ? 'Wieder öffnen' : 'Erledigt'}</span>` : `<span>Löschen</span>${icon('trash')}`;
      row.style.transform = `translateX(${dx * (Math.abs(dx) > 120 ? 0.6 : 1) + (Math.abs(dx) > 120 ? Math.sign(dx) * 48 : 0)}px)`;
    }
  }, { passive: false });

  const end = () => {
    if (!g) return;
    const s = g; g = null;
    if (!s.lock) return;
    suppressClickUntil = Date.now() + 400;
    if (s.type === 'page') {
      const go = s.dx > W() * 0.3;
      s.el.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1)';
      s.under.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1)';
      s.el.style.transform = go ? 'translateX(100%)' : 'translateX(0)';
      s.under.style.transform = go || s.detail ? 'none' : 'translateX(-25%)';
      setTimeout(() => {
        if (go) {
          if (s.detail) { openTaskId = null; renderMain(); renderDetail(); updateStatusBar(); }
          else { setMobileView('lists'); renderSidebar(); }
        }
        reset(s.el); reset(s.under);
      }, 230);
      return;
    }
    // Aufgabe
    const row = s.row, id = row.dataset.task;
    row.classList.add('snap');
    row.style.transform = '';
    setTimeout(() => { row.classList.remove('swiping', 'snap'); s.bg?.remove(); }, 230);
    if (s.dx > 90) setTimeout(() => toggleDone(id, row.isConnected ? row : null), 120);
    else if (s.dx < -90) setTimeout(() => deleteTask(id), 150);
  };
  document.addEventListener('touchend', end);
  document.addEventListener('touchcancel', end);
}

/* Benachrichtigung angetippt → Aufgabe öffnen */
function openTaskFromLink(id) {
  const t = id && taskById(id);
  if (!t) return;
  state.selected = t.myDay === todayKey() ? 'myday' : t.listId;
  searchQuery = '';
  openTaskId = t.id;
  setMobileView('tasks');
  render();
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', e => {
    if (e.data?.type === 'open-task') openTaskFromLink(e.data.taskId);
  });
}

$('#profile').addEventListener('click', e => {
  const r = e.currentTarget.getBoundingClientRect();
  accountMenu(r.left + 12, r.bottom);
});

Sync.bind({
  getDoc: () => {
    stampChanges();
    return { lists: state.lists, tasks: state.tasks, tombstones: state.tombstones, themes: state.themes, themesUpdatedAt: state.themesUpdatedAt || 0 };
  },
  applyDoc: applyRemote,
  onStatus: renderProfile,
});

/* Start */
hydrateIcons();
if (Sync.needsLogin) {
  document.body.classList.add('locked');
  showAuthScreen();
} else {
  render();
  checkReminders();
  Sync.syncNow().then(() => {
    const linked = new URLSearchParams(location.search).get('task');
    if (linked) { openTaskFromLink(linked); history.replaceState(null, '', location.pathname); }
  });
  Push.refresh();
}
