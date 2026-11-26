'use strict';
/* Habit Tracker – alle Daten bleiben lokal auf dem Gerät (localStorage). Keine Server, kein Tracking. */

const APP_VERSION = '1.1.0';
const KEY = 'habittracker.data';          // Hauptdaten
const KEY_BAK = 'habittracker.data.bak';  // automatische Tageskopie (Schutz vor Programmfehlern)
const KEY_BAK_DAY = 'habittracker.data.bakDay';
const KEY_INSTALL_HINT = 'habittracker.hideInstallHint';
const SCHEMA = 1;
const DAY = 864e5;
const COLORS = ['#007aff', '#ff9500', '#34c759', '#af52de', '#ff2d55', '#30b0c7', '#ffcc00', '#a2845e', '#5856d6', '#ff3b30', '#00c7be', '#8e8e93'];

/* ================= Hilfsfunktionen ================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad = (n) => String(n).padStart(2, '0');
const fmtNum = (v, d = 2) => Number(v).toLocaleString('de-DE', { maximumFractionDigits: d });
const fmtInput = (v) => String(v).replace('.', ',');
const dayKey = (d) => { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const keyToDate = (k) => new Date(k + 'T00:00:00');
const startOfDay = (d) => { d = new Date(d); d.setHours(0, 0, 0, 0); return d; };
const addDays = (d, n) => { d = new Date(d); d.setDate(d.getDate() + n); return d; };
const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / DAY);
const toLocalInput = (d) => { d = new Date(d); return `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const sum = (a) => a.reduce((s, v) => s + v, 0);
const fmtTime = (d) => new Date(d).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const fmtDate = (d, o = { day: '2-digit', month: '2-digit', year: 'numeric' }) => new Date(d).toLocaleDateString('de-DE', o);

function relTime(ts) {
  const d = daysBetween(ts, new Date());
  if (d === 0) return 'heute ' + fmtTime(ts);
  if (d === 1) return 'gestern ' + fmtTime(ts);
  if (d < 7) return `vor ${d} Tagen`;
  return fmtDate(ts);
}
function relDays(ts) {
  const d = daysBetween(ts, new Date());
  return d === 0 ? 'heute' : d === 1 ? 'gestern' : `vor ${d} Tagen`;
}
function isoWeek(d) {
  d = startOfDay(d);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const w1 = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d - w1) / DAY - 3 + ((w1.getDay() + 6) % 7)) / 7);
}

/* Zahl aus deutscher oder englischer Schreibweise lesen: "80,10 kg", "80.1", "10.000 Schritte", "1.234,5" */
function parseNumber(str) {
  const m = String(str).trim().match(/^([+-]?(?:\d+(?:[.,]\d+)*|[.,]\d+))\s*(.*)$/s);
  if (!m) return null;
  let n = m[1];
  const sign = n[0] === '-' || n[0] === '+' ? n[0] : '';
  if (sign) n = n.slice(1);
  const commas = (n.match(/,/g) || []).length, dots = (n.match(/\./g) || []).length;
  if (commas && dots) {
    n = n.lastIndexOf(',') > n.lastIndexOf('.') ? n.replace(/\./g, '').replace(',', '.') : n.replace(/,/g, '');
  } else if (commas) {
    n = commas > 1 ? n.replace(/,/g, '') : n.replace(',', '.');
  } else if (dots) {
    // "10.000" oder "1.234.567" = Tausenderpunkte (deutsch); "80.5" = Dezimalpunkt
    if (/^\d{1,3}(\.\d{3})+$/.test(n)) n = n.replace(/\./g, '');
  }
  const v = parseFloat(sign + n);
  if (!isFinite(v)) return null;
  return { value: v, rest: m[2].trim() };
}

const YES = /^(ja|j|yes|y|x|ok|true|erledigt|gemacht|done|genommen|geschafft|✓|✔|✔️|✅|👍)$/i;
const NO = /^(nein|n|no|false|nicht|ne|nö|✗|✘|❌|👎)$/i;

/* Erkennt beim ersten Eintrag einer neuen Kategorie den Typ */
function detectType(raw) {
  const s = String(raw).trim();
  if (!s) return null;
  if (YES.test(s)) return { type: 'bool', value: true };
  if (NO.test(s)) return { type: 'bool', value: false };
  const n = parseNumber(s);
  if (n && !/^[\d:/.,]/.test(n.rest)) return { type: 'number', value: n.value, unit: n.rest };
  return { type: 'text', value: s };
}

/* ================= Speicher ================= */
let startupNotice = null;

function emptyState() {
  return { schemaVersion: SCHEMA, habits: [], entries: [], meta: { created: new Date().toISOString(), lastBackup: null } };
}
function migrate(s) {
  if (!s || typeof s !== 'object' || !Array.isArray(s.habits) || !Array.isArray(s.entries)) return null;
  s.schemaVersion = s.schemaVersion || 1;
  s.meta = s.meta || {};
  // Zukünftige Datenformat-Änderungen hier migrieren: if (s.schemaVersion < 2) { ... }
  for (const h of s.habits) { h.unit = h.unit || ''; h.agg = h.agg || 'avg'; }
  return s;
}
function load() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch (e) { startupNotice = 'Speicher nicht verfügbar: ' + e.message; }
  if (raw) {
    try { const s = migrate(JSON.parse(raw)); if (s) return s; } catch (e) { console.error(e); }
    // Beschädigte Daten niemals stillschweigend überschreiben: Kopie ablegen
    try { localStorage.setItem('habittracker.corrupt.' + raw.length, raw); } catch (e) { /* ignore */ }
    try {
      const s = migrate(JSON.parse(localStorage.getItem(KEY_BAK)));
      if (s) {
        startupNotice = 'Gespeicherte Daten waren beschädigt – letzte Tageskopie wurde wiederhergestellt.';
        try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* ignore */ }
        return s;
      }
    } catch (e) { /* ignore */ }
    startupNotice = 'Gespeicherte Daten waren beschädigt und konnten nicht gelesen werden. Bitte Backup importieren.';
  }
  return emptyState();
}
function save() {
  state.meta.updated = new Date().toISOString();
  try {
    const today = dayKey(new Date());
    if (localStorage.getItem(KEY_BAK_DAY) !== today) {
      const prev = localStorage.getItem(KEY);
      if (prev) localStorage.setItem(KEY_BAK, prev);
      localStorage.setItem(KEY_BAK_DAY, today);
    }
    localStorage.setItem(KEY, JSON.stringify(state));
    return true;
  } catch (e) {
    alert('Speichern fehlgeschlagen: ' + e.message + '\n\nBitte sofort unter „Mehr“ ein Backup exportieren.');
    return false;
  }
}

let state = load();

/* ================= Daten-Abfragen ================= */
const habitById = (id) => state.habits.find((h) => h.id === id);
const habitByName = (name) => {
  const n = String(name).trim().toLowerCase();
  return state.habits.find((h) => h.name.trim().toLowerCase() === n);
};
const entriesOf = (id) => state.entries.filter((e) => e.habitId === id).sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
const sortedHabits = () => [...state.habits].sort((a, b) => (a.created < b.created ? -1 : 1));

function formatValue(h, v) {
  if (h.type === 'bool') return v ? 'Ja' : 'Nein';
  if (h.type === 'number') return fmtNum(v) + (h.unit ? ' ' + h.unit : '');
  return String(v);
}
function nextColor() {
  const used = new Set(state.habits.map((h) => h.color));
  return COLORS.find((c) => !used.has(c)) || COLORS[state.habits.length % COLORS.length];
}
function doneDays(h) {
  const set = new Set();
  for (const e of state.entries) if (e.habitId === h.id && (h.type !== 'bool' || e.value === true)) set.add(dayKey(e.ts));
  return set;
}
function streaks(h) {
  const set = doneDays(h);
  let cur = 0;
  let d = startOfDay(new Date());
  if (!set.has(dayKey(d))) d = addDays(d, -1);
  while (set.has(dayKey(d))) { cur++; d = addDays(d, -1); }
  let best = 0, run = 0, prev = null;
  for (const k of [...set].sort()) {
    const dt = keyToDate(k);
    run = prev && daysBetween(prev, dt) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = dt;
  }
  return { cur, best };
}
function dailyValue(values, agg) {
  return agg === 'sum' ? sum(values) : mean(values);
}

/* ================= UI-Grundlagen ================= */
const ui = {
  tab: 'today',
  histFilter: null,
  histLimit: 150,
  stats: { selected: null, range: '30', norm: false },
  persisted: null,
};

const ICON = {
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" fill="none"/></svg>',
};

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

function ask(title, text, buttons) {
  return new Promise((resolve) => {
    const root = $('#dialog-root');
    root.innerHTML = `<div class="dlg-backdrop"><div class="dlg" role="alertdialog"><h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}
      <div class="dlg-btns">${buttons.map((b, i) => `<button data-i="${i}" class="${b.cls || ''}">${esc(b.label)}</button>`).join('')}</div></div></div>`;
    $$('button', root).forEach((btn) => (btn.onclick = () => { root.innerHTML = ''; resolve(buttons[+btn.dataset.i].value); }));
  });
}
const confirmAsk = (title, text, okLabel = 'OK', danger = false) =>
  ask(title, text, [{ label: okLabel, value: true, cls: danger ? 'danger' : 'strong' }, { label: 'Abbrechen', value: false }]);

let sheetCloseTimer;
function openSheet(html, onMount) {
  clearTimeout(sheetCloseTimer);
  const root = $('#sheet-root');
  root.innerHTML = `<div class="backdrop"></div><div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  $('.backdrop', root).onclick = closeSheet;
  $$('[data-close]', root).forEach((b) => (b.onclick = closeSheet));
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('open')));
  onMount && onMount($('.sheet', root));
}
function closeSheet() {
  const root = $('#sheet-root');
  root.classList.remove('open');
  document.activeElement && document.activeElement.blur && document.activeElement.blur();
  sheetCloseTimer = setTimeout(() => { root.innerHTML = ''; }, 300);
}

/* ================= Rendering ================= */
const TITLES = { today: 'Heute', history: 'Verlauf', stats: 'Statistik', more: 'Mehr' };

function render() {
  $('#title').textContent = TITLES[ui.tab];
  $('#subtitle').textContent = ui.tab === 'today' ? new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
  $$('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
  $('#fab').hidden = !(ui.tab === 'today' || ui.tab === 'history');
  const v = $('#view');
  v.innerHTML = VIEWS[ui.tab]();
  if (ui.tab === 'stats') drawStats();
}

/* ---------- Heute ---------- */
function isIOS() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
function isStandalone() { return navigator.standalone === true || matchMedia('(display-mode: standalone)').matches; }
function needsBackup() {
  if (!state.entries.length) return false;
  const lb = state.meta.lastBackup;
  if (!lb) return state.entries.length >= 5;
  return daysBetween(lb, new Date()) >= 7;
}

function viewToday() {
  let html = '';
  if (isIOS() && !isStandalone() && !localStorage.getItem(KEY_INSTALL_HINT)) {
    html += `<div class="banner info"><div><b>Als App installieren</b><br>Safari → Teilen → „Zum Home-Bildschirm“. Wichtig: Am besten <b>vorher</b> installieren – die installierte App hat einen eigenen Datenspeicher, getrennt von Safari.</div>
      <button class="btn small" data-action="hide-install">OK</button></div>`;
  }
  if (needsBackup()) {
    const lb = state.meta.lastBackup;
    html += `<div class="banner warn"><div><b>Backup empfohlen</b><br>${lb ? 'Letztes Backup ' + relDays(lb) + '.' : 'Noch kein Backup erstellt.'}</div>
      <button class="btn small" data-action="export-json">Sichern</button></div>`;
  }
  if (!state.habits.length) return html + emptyHtml();
  return html + '<div class="list">' + sortedHabits().map(habitCard).join('') + '</div>';
}

const EXAMPLES = [['Gewicht', '80,10 kg'], ['Tablette genommen', 'ja'], ['Wasser', '2 Gläser'], ['Laufen', '5,2 km'], ['Stimmung', 'gut']];
function emptyHtml() {
  return `<div class="empty"><div class="big">🌱</div><h2>Noch nichts getrackt</h2>
    <p>Tippe auf <b>+</b>, gib eine beliebige Kategorie und einen Wert ein. Ab dem ersten Eintrag merkt sich die App Kategorie, Typ und Einheit.</p>
    <div class="examples">${EXAMPLES.map(([n, v]) => `<button data-action="example" data-name="${esc(n)}" data-raw="${esc(v)}"><span>${esc(n)}</span><span>${esc(v)}</span></button>`).join('')}</div></div>`;
}

function habitCard(h) {
  const es = entriesOf(h.id);
  const last = es[es.length - 1];
  const todayK = dayKey(new Date());
  let value, sub, side, body = '';
  if (h.type === 'bool') {
    const done = es.some((e) => e.value === true && dayKey(e.ts) === todayK);
    const { cur } = streaks(h);
    value = done ? 'Heute erledigt' : 'Heute offen';
    sub = cur ? `🔥 ${cur} ${cur === 1 ? 'Tag' : 'Tage'} in Folge` : last ? 'Zuletzt ' + relTime(last.ts) : 'Noch kein Eintrag';
    side = `<button class="check ${done ? 'done' : ''}" style="--c:${h.color}" data-action="quick-bool" data-id="${h.id}" aria-label="Heute erledigt">${ICON.check}</button>`;
    body = weekDots(h);
  } else {
    value = last ? esc(formatValue(h, last.value)) : '–';
    sub = last ? relTime(last.ts) : 'Noch kein Eintrag';
    if (h.type === 'number' && es.length >= 2) {
      const d = last.value - es[es.length - 2].value;
      if (d !== 0) sub += ` · ${d > 0 ? '▲ +' : '▼ −'}${fmtNum(Math.abs(d))}${h.unit ? ' ' + esc(h.unit) : ''}`;
    }
    if (h.type === 'text') sub += ` · ${es.length} Einträge`;
    side = `<button class="plus" data-action="add-for" data-id="${h.id}" aria-label="Eintrag hinzufügen">${ICON.plus}</button>`;
    if (h.type === 'number') body = sparkline(h);
  }
  return `<div class="card habit" data-action="add-for" data-id="${h.id}">
    <div><div class="habit-title"><span class="dot" style="background:${h.color}"></span>${esc(h.name)}</div>
      <div class="habit-value">${value}</div><div class="habit-sub">${sub}</div></div>
    <div class="habit-side">${side}</div>
    ${body ? `<div class="habit-body">${body}</div>` : ''}</div>`;
}

function weekDots(h) {
  const byDay = {};
  for (const e of state.entries) if (e.habitId === h.id) {
    const k = dayKey(e.ts);
    byDay[k] = byDay[k] === true || e.value === true ? true : false;
  }
  let out = `<div class="weekdots" style="--c:${h.color}">`;
  for (let i = 6; i >= 0; i--) {
    const d = addDays(new Date(), -i);
    const k = dayKey(d);
    const cls = byDay[k] === true ? 'yes' : byDay[k] === false ? 'no' : '';
    const label = i === 0 ? 'heute' : fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' });
    out += `<button class="${i === 0 ? 'today' : ''}" data-action="toggle-day" data-id="${h.id}" data-day="${k}" aria-label="${esc(h.name)} ${label}"><i class="${cls}"></i>${d.toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2)}</button>`;
  }
  return out + '</div>';
}

function sparkline(h) {
  const start = addDays(startOfDay(new Date()), -29);
  const byDay = {};
  for (const e of state.entries) if (e.habitId === h.id && new Date(e.ts) >= start) (byDay[dayKey(e.ts)] ||= []).push(e.value);
  const pts = [];
  for (let i = 0; i < 30; i++) { const k = dayKey(addDays(start, i)); if (byDay[k]) pts.push([i, dailyValue(byDay[k], h.agg)]); }
  if (pts.length < 2) return '';
  const vals = pts.map((p) => p[1]);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi) { lo -= 1; hi += 1; }
  const xy = pts.map(([i, v]) => [(i / 29) * 100, 36 - ((v - lo) / (hi - lo)) * 32]);
  const d = xy.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(2) + ' ' + p[1].toFixed(2)).join(' ');
  const area = `${d} L ${xy[xy.length - 1][0].toFixed(2)} 40 L ${xy[0][0].toFixed(2)} 40 Z`;
  return `<svg class="spark" viewBox="0 0 100 40" preserveAspectRatio="none">
    <path d="${area}" fill="${h.color}" fill-opacity="0.12"/>
    <path d="${d}" fill="none" stroke="${h.color}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

/* ---------- Eintrag-Formular ---------- */
function openEntrySheet(opts = {}) {
  const editing = opts.entryId ? state.entries.find((e) => e.id === opts.entryId) : null;
  const preset = editing ? habitById(editing.habitId) : opts.habitId ? habitById(opts.habitId) : null;
  const s = { mode: null, boolVal: editing ? editing.value === true : true, newType: null, typeLocked: false, unitLocked: false, agg: 'avg' };

  openSheet(`
    <div class="sheet-head"><button class="link" data-close>Abbrechen</button><h2>${editing ? 'Eintrag bearbeiten' : 'Neuer Eintrag'}</h2><button class="link strong" id="es-save">Sichern</button></div>
    <div class="sheet-body">
      <div class="group"><label class="field"><span>Kategorie</span>
        <input id="es-name" placeholder="z. B. Gewicht, Tablette …" autocomplete="off" autocapitalize="sentences" enterkeyhint="next"
          value="${esc(preset ? preset.name : opts.name || '')}" ${editing ? 'readonly' : ''}></label></div>
      ${editing ? '' : '<div class="chips scroll" id="es-chips"></div>'}
      <div id="es-value"></div>
      <div class="group">
        <div class="daypick" id="es-days">${[0, 1, 2, 3, 4, 5, 6].map((i) => {
          const d = addDays(new Date(), -i);
          const top = i === 0 ? 'Heute' : i === 1 ? 'Gestern' : d.toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2);
          return `<button type="button" data-day="${dayKey(d)}"><small>${top}</small><b>${d.getDate()}.</b></button>`;
        }).reverse().join('')}</div>
        <label class="field"><span>Zeitpunkt</span><input type="datetime-local" id="es-ts" value="${toLocalInput(editing ? editing.ts : new Date())}"></label>
        <label class="field"><span>Notiz</span><input id="es-note" placeholder="optional" autocomplete="off" value="${esc(editing ? editing.note || '' : '')}"></label>
      </div>
      <p class="err" id="es-err"></p>
      ${editing ? '<button class="btn danger block" id="es-del">Eintrag löschen</button>' : ''}
    </div>`, (sheet) => {
    const nameEl = $('#es-name', sheet), valEl = $('#es-value', sheet), chipsEl = $('#es-chips', sheet);
    const err = (m) => { $('#es-err', sheet).textContent = m || ''; };

    function renderChips() {
      if (!chipsEl) return;
      const q = nameEl.value.trim().toLowerCase();
      const exact = habitByName(nameEl.value);
      const list = sortedHabits().filter((h) => !q || exact || h.name.toLowerCase().includes(q));
      chipsEl.innerHTML = list.map((h) => `<button class="chip ${exact && exact.id === h.id ? 'on' : ''}" style="--c:${h.color}" data-name="${esc(h.name)}"><span class="dot" style="background:${h.color}"></span>${esc(h.name)}</button>`).join('');
      chipsEl.hidden = !list.length;
    }

    function segHtml(id, opts2, cur) {
      return `<div class="seg" id="${id}">${opts2.map(([v, l]) => `<button type="button" data-v="${v}" class="${String(cur) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    }
    function wireSeg(el, onPick) {
      el && $$('button', el).forEach((b) => (b.onclick = () => { $$('button', el).forEach((x) => x.classList.toggle('on', x === b)); onPick(b.dataset.v); }));
    }

    function renderDetect() {
      const box = $('#es-detect', sheet);
      const t = s.newType;
      if (!t) { box.innerHTML = '<div class="detect-head">Neue Kategorie – gib einen Wert ein, z. B. „80,10 kg“, „ja“ oder „gut“. Die App erkennt den Typ.</div>'; return; }
      box.innerHTML = `<div class="detect-head">Neue Kategorie – erkannt als (bei Bedarf ändern):</div>
        ${segHtml('es-type', [['number', 'Zahl'], ['bool', 'Ja / Nein'], ['text', 'Text']], t)}
        ${t === 'number' ? `<label class="field"><span>Einheit</span><input id="es-unit" placeholder="z. B. kg, km, Gläser" autocomplete="off" value="${esc(s.unit || '')}"></label>
          <label class="field"><span>Pro Tag</span><select id="es-agg"><option value="avg">Durchschnitt bilden</option><option value="sum" ${s.agg === 'sum' ? 'selected' : ''}>Summe bilden</option></select></label>` : ''}
        ${t === 'bool' ? `<div class="field"><span>Wert</span>${segHtml('es-bool', [['1', 'Ja'], ['0', 'Nein']], s.boolVal ? '1' : '0')}</div>` : ''}`;
      wireSeg($('#es-type', box), (v) => { s.newType = v; s.typeLocked = true; renderDetect(); });
      wireSeg($('#es-bool', box), (v) => { s.boolVal = v === '1'; });
      const u = $('#es-unit', box);
      if (u) u.oninput = () => { s.unit = u.value; s.unitLocked = true; };
      const a = $('#es-agg', box);
      if (a) a.onchange = () => { s.agg = a.value; };
    }

    function onRaw(raw) {
      const det = detectType(raw);
      if (!s.typeLocked) s.newType = det ? det.type : null;
      if (det && det.type === 'bool') s.boolVal = det.value;
      if (det && det.type === 'number' && !s.unitLocked) s.unit = det.unit;
      const prevType = $('#es-type .on', sheet)?.dataset.v || null;
      if (prevType !== s.newType || !$('#es-type', sheet)) renderDetect();
      else {
        const u = $('#es-unit', sheet);
        if (u && !s.unitLocked) u.value = s.unit || '';
        const b = $('#es-bool', sheet);
        if (b) $$('button', b).forEach((x) => x.classList.toggle('on', (x.dataset.v === '1') === s.boolVal));
      }
    }

    function renderValue(h, mode) {
      if (mode === 'empty') {
        valEl.innerHTML = state.habits.length ? '<p class="hint">Wähle eine Kategorie oder tippe eine neue ein.</p>' : '<p class="hint">Tippe eine beliebige Kategorie ein, z. B. „Gewicht“.</p>';
        return;
      }
      if (mode === 'new') {
        valEl.innerHTML = `<div class="group"><label class="field"><span>Wert</span><input id="es-raw" placeholder="z. B. 80,10 kg · ja · gut" autocomplete="off" enterkeyhint="done" value="${esc(opts.raw || '')}"></label></div><div class="detect" id="es-detect"></div>`;
        const raw = $('#es-raw', sheet);
        raw.oninput = () => onRaw(raw.value);
        onRaw(raw.value);
        return;
      }
      const es = entriesOf(h.id);
      const last = es[es.length - 1];
      const lastTxt = last && !editing ? `<p class="hint">Zuletzt: ${esc(formatValue(h, last.value))} · ${relTime(last.ts)}</p>` : '';
      if (h.type === 'bool') {
        valEl.innerHTML = `<div class="group"><div class="field"><span>Wert</span>${segHtml('es-bool', [['1', 'Ja'], ['0', 'Nein']], s.boolVal ? '1' : '0')}</div></div>${lastTxt}`;
        wireSeg($('#es-bool', sheet), (v) => { s.boolVal = v === '1'; });
      } else if (h.type === 'number') {
        valEl.innerHTML = `<div class="group"><label class="field"><span>Wert</span><div class="numwrap"><input id="es-num" inputmode="decimal" autocomplete="off" enterkeyhint="done"
          placeholder="${last ? fmtInput(last.value) : '0'}" value="${editing ? fmtInput(editing.value) : ''}"><em>${esc(h.unit)}</em></div></label></div>${lastTxt}`;
      } else {
        valEl.innerHTML = `<div class="group"><label class="field"><span>Wert</span><input id="es-text" autocomplete="off" enterkeyhint="done" value="${esc(editing ? editing.value : '')}"></label></div>${lastTxt}`;
      }
    }

    function update(focus) {
      const name = nameEl.value.trim();
      const h = name ? habitByName(name) : null;
      const mode = !name ? 'empty' : h ? 'h:' + h.id : 'new';
      renderChips();
      if (mode === s.mode) return;
      s.mode = mode;
      renderValue(h, h ? 'habit' : mode);
      if (focus) { const f = $('#es-num, #es-text, #es-raw', sheet); f && f.focus(); }
    }

    nameEl.oninput = () => update(false);
    nameEl.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); update(true); const f = $('#es-num, #es-text, #es-raw', sheet); f && f.focus(); } };
    if (chipsEl) chipsEl.onclick = (e) => {
      const c = e.target.closest('.chip');
      if (!c) return;
      nameEl.value = c.dataset.name;
      update(true);
    };
    sheet.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('#es-num, #es-text, #es-raw')) { e.preventDefault(); doSave(); } });

    function doSave() {
      err('');
      const name = nameEl.value.trim();
      if (!name) return err('Bitte eine Kategorie eingeben.');
      const tsRaw = $('#es-ts', sheet).value;
      const ts = tsRaw ? new Date(tsRaw) : new Date();
      if (isNaN(ts)) return err('Ungültiger Zeitpunkt.');
      let h = editing ? habitById(editing.habitId) : habitByName(name);
      let value, created = false;
      if (h) {
        if (h.type === 'bool') value = s.boolVal;
        else if (h.type === 'number') {
          const p = parseNumber($('#es-num', sheet).value);
          if (!p || /^[\d:/.,]/.test(p.rest)) return err('Bitte eine einzelne Zahl eingeben (z. B. 80,5).');
          value = p.value;
        } else {
          value = $('#es-text', sheet).value.trim();
          if (!value) return err('Bitte einen Wert eingeben.');
        }
      } else {
        const raw = $('#es-raw', sheet).value.trim();
        const type = s.newType;
        if (!type) return err('Bitte einen Wert eingeben.');
        let unit = '';
        if (type === 'number') {
          const p = parseNumber(raw);
          if (!p || /^[\d:/.,]/.test(p.rest)) return err('„' + raw + '“ ist keine Zahl. Wähle oben „Text“ oder gib eine Zahl ein.');
          value = p.value;
          unit = ($('#es-unit', sheet)?.value || '').trim();
        } else if (type === 'bool') value = s.boolVal;
        else {
          if (!raw) return err('Bitte einen Wert eingeben.');
          value = raw;
        }
        h = { id: uid(), name, type, unit, agg: type === 'number' ? s.agg : 'avg', color: nextColor(), created: new Date().toISOString() };
        state.habits.push(h);
        created = true;
      }
      const note = $('#es-note', sheet).value.trim();
      if (editing) {
        editing.ts = ts.toISOString();
        editing.value = value;
        if (note) editing.note = note; else delete editing.note;
      } else {
        const e = { id: uid(), habitId: h.id, ts: ts.toISOString(), value };
        if (note) e.note = note;
        state.entries.push(e);
      }
      if (!save()) return;
      closeSheet();
      render();
      toast(created ? `„${h.name}“ angelegt – Typ${h.unit ? ' & Einheit' : ''} gemerkt` : `${h.name}: ${formatValue(h, value)} gespeichert`);
    }

    // Schnellauswahl der letzten 7 Tage: setzt das Datum, die Uhrzeit bleibt
    const tsEl = $('#es-ts', sheet), daysEl = $('#es-days', sheet);
    const markDay = () => $$('button', daysEl).forEach((b) => b.classList.toggle('on', tsEl.value.slice(0, 10) === b.dataset.day));
    $$('button', daysEl).forEach((b) => (b.onclick = () => {
      const time = tsEl.value.slice(11, 16) || toLocalInput(new Date()).slice(11, 16);
      tsEl.value = `${b.dataset.day}T${time}`;
      markDay();
    }));
    tsEl.addEventListener('input', markDay);
    tsEl.addEventListener('change', markDay);
    markDay();

    $('#es-save', sheet).onclick = doSave;
    const del = $('#es-del', sheet);
    if (del) del.onclick = async () => {
      if (!(await confirmAsk('Eintrag löschen?', `${preset.name}: ${formatValue(preset, editing.value)} vom ${fmtDate(editing.ts)}`, 'Löschen', true))) return;
      state.entries = state.entries.filter((e) => e !== editing);
      save();
      closeSheet();
      render();
      toast('Eintrag gelöscht');
    };

    update(false);
    if (!preset && !opts.name) setTimeout(() => nameEl.focus(), 320);
    else if (!editing) setTimeout(() => { const f = $('#es-num, #es-text, #es-raw', sheet); f && f.focus(); }, 320);
  });
}

/* ---------- Verlauf ---------- */
function viewHistory() {
  if (!state.entries.length) return '<div class="empty"><div class="big">🗒️</div><h2>Noch keine Einträge</h2><p>Hier erscheinen alle Einträge – zum Ansehen, Bearbeiten und Löschen.</p></div>';
  if (ui.histFilter && !habitById(ui.histFilter)) ui.histFilter = null;
  let html = `<div class="chips scroll"><button class="chip ${!ui.histFilter ? 'on' : ''}" data-action="hist-filter" data-id="">Alle</button>${sortedHabits().map((h) =>
    `<button class="chip ${ui.histFilter === h.id ? 'on' : ''}" style="--c:${h.color}" data-action="hist-filter" data-id="${h.id}"><span class="dot" style="background:${h.color}"></span>${esc(h.name)}</button>`).join('')}</div>`;
  const list = state.entries.filter((e) => !ui.histFilter || e.habitId === ui.histFilter).sort((a, b) => (a.ts < b.ts ? 1 : -1));
  const todayK = dayKey(new Date()), yK = dayKey(addDays(new Date(), -1));
  let curDay = null, open = false;
  for (const e of list.slice(0, ui.histLimit)) {
    const h = habitById(e.habitId);
    if (!h) continue;
    const k = dayKey(e.ts);
    if (k !== curDay) {
      if (open) html += '</div>';
      const label = k === todayK ? 'Heute' : k === yK ? 'Gestern' : fmtDate(e.ts, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
      html += `<div class="dayhead">${label}</div><div class="group">`;
      curDay = k; open = true;
    }
    html += `<button class="row entry" data-action="edit-entry" data-id="${e.id}"><span class="time">${fmtTime(e.ts)}</span><span class="dot" style="background:${h.color}"></span>
      <span class="grow"><span class="name">${esc(h.name)}</span>${e.note ? `<small>${esc(e.note)}</small>` : ''}</span><span class="val">${esc(formatValue(h, e.value))}</span></button>`;
  }
  if (open) html += '</div>';
  if (list.length > ui.histLimit) html += `<button class="btn block" data-action="hist-more">Ältere Einträge anzeigen (${list.length - ui.histLimit})</button>`;
  return html;
}

/* ---------- Statistik ---------- */
const RANGES = [['7', '7 T'], ['30', '30 T'], ['90', '90 T'], ['365', '1 J'], ['all', 'Alles']];

function viewStats() {
  if (!state.habits.length) return '<div class="empty"><div class="big">📈</div><h2>Noch keine Daten</h2><p>Sobald du etwas trackst, siehst du hier Diagramme und Auswertungen.</p></div>';
  let sel = (ui.stats.selected || []).filter((id) => habitById(id));
  if (!sel.length) {
    const first = sortedHabits().find((h) => h.type === 'number') || sortedHabits()[0];
    sel = [first.id];
  }
  ui.stats.selected = sel;
  return `
    <p class="hint" style="margin-top:0">Tippe mehrere Kategorien an, um sie zu überlagern.</p>
    <div class="chips">${sortedHabits().map((h) => `<button class="chip ${sel.includes(h.id) ? 'on' : ''}" style="--c:${h.color}" data-action="stat-toggle" data-id="${h.id}"><span class="dot" style="background:${h.color}"></span>${esc(h.name)}</button>`).join('')}</div>
    <div class="seg" style="margin-bottom:12px">${RANGES.map(([v, l]) => `<button data-action="stat-range" data-v="${v}" class="${ui.stats.range === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="card"><div class="chart-wrap" id="chart"></div><div id="chart-extra"></div></div>
    <div id="stat-cards"></div>`;
}

function buildBuckets(range, habits) {
  const today = startOfDay(new Date());
  let start;
  if (range === 'all') {
    const ids = new Set(habits.map((h) => h.id));
    let first = null;
    for (const e of state.entries) if (ids.has(e.habitId) && (!first || e.ts < first)) first = e.ts;
    start = first ? startOfDay(first) : addDays(today, -29);
    if (daysBetween(start, today) < 6) start = addDays(today, -6);
  } else start = addDays(today, -(Number(range) - 1));
  const spanDays = daysBetween(start, today) + 1;
  const unit = spanDays > 120 ? 'week' : 'day';
  const buckets = [];
  if (unit === 'day') {
    for (let d = new Date(start); d <= today; d = addDays(d, 1)) buckets.push({ s: new Date(d), keys: [dayKey(d)] });
  } else {
    for (let d = addDays(start, -((start.getDay() + 6) % 7)); d <= today; d = addDays(d, 7)) {
      const keys = [];
      for (let i = 0; i < 7; i++) { const x = addDays(d, i); if (x >= start && x <= today) keys.push(dayKey(x)); }
      buckets.push({ s: new Date(d), keys });
    }
  }
  return { buckets, unit, start, today, firstKey: dayKey(start), lastKey: dayKey(today), spanDays };
}

/* Werte einer Kategorie pro Zeitabschnitt (Tag oder Woche) */
function bucketize(h, B) {
  const days = {};
  let firstKey = null;
  for (const e of state.entries) {
    if (e.habitId !== h.id) continue;
    const k = dayKey(e.ts);
    if (!firstKey || k < firstKey) firstKey = k;
    if (k < B.firstKey || k > B.lastKey) continue;
    (days[k] ||= []).push(e.value);
  }
  return B.buckets.map((b) => {
    if (h.type === 'number') {
      const dv = b.keys.filter((k) => days[k]).map((k) => dailyValue(days[k], h.agg));
      return dv.length ? { v: mean(dv), n: dv.length } : null;
    }
    const tracked = b.keys.filter((k) => firstKey && k >= firstKey);
    if (!tracked.length) return null;
    const done = b.keys.filter((k) => days[k] && (h.type !== 'bool' || days[k].some((v) => v === true))).length;
    const no = h.type === 'bool' ? b.keys.filter((k) => days[k] && !days[k].some((v) => v === true)).length : 0;
    return { rate: done / tracked.length, done, no, tracked: tracked.length, texts: h.type === 'text' ? b.keys.flatMap((k) => days[k] || []) : null };
  });
}

function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
}
function niceDomain(vals) {
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (lo === hi) { const d = Math.abs(lo) * 0.05 || 1; lo -= d; hi += d; }
  const padv = (hi - lo) * 0.08;
  lo -= padv; hi += padv;
  const step = niceStep((hi - lo) / 4);
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(10));
  const digits = step >= 1 ? 0 : Math.ceil(-Math.log10(step));
  return { lo, hi, ticks, digits };
}

function drawStats() {
  const sel = ui.stats.selected.map(habitById).filter(Boolean);
  const wrap = $('#chart');
  if (!wrap) return;
  const B = buildBuckets(ui.stats.range, sel);
  drawChart(wrap, sel, B);
  $('#stat-cards').innerHTML = sel.map((h) => statCard(h, B)).join('');
}

function drawChart(wrap, habits, B) {
  const W = Math.max(280, wrap.clientWidth);
  const n = B.buckets.length;
  const data = habits.map((h) => bucketize(h, B));
  const numeric = habits.map((h, i) => ({ h, d: data[i] })).filter((x) => x.h.type === 'number');
  const strips = habits.map((h, i) => ({ h, d: data[i] })).filter((x) => x.h.type !== 'number');
  const units = [...new Set(numeric.map((x) => x.h.unit || ''))];

  let mode = 'none';
  if (numeric.length) mode = (ui.stats.norm && numeric.length > 1) || units.length > 2 ? 'norm' : units.length === 2 ? 'dual' : 'single';

  const PL = mode === 'none' ? 8 : 42, PR = mode === 'dual' ? 42 : 10, PT = numeric.length ? 16 : 4;
  const plotW = W - PL - PR;
  const plotH = numeric.length ? 190 : 0;
  const ROW = 32;
  const stripTop = PT + plotH + (numeric.length ? 12 : 0);
  const H = stripTop + strips.length * ROW + 22;
  const x = (i) => PL + ((i + 0.5) / n) * plotW;

  // Achsen bestimmen
  const doms = new Map();
  const axisL = [], axisR = [];
  if (mode === 'single' || mode === 'dual') {
    units.forEach((u, ui2) => {
      const vals = numeric.filter((x2) => (x2.h.unit || '') === u).flatMap((x2) => x2.d.filter(Boolean).map((p) => p.v));
      const dom = vals.length ? niceDomain(vals) : niceDomain([0, 1]);
      dom.unit = u; dom.side = ui2 === 0 ? 'L' : 'R';
      numeric.filter((x2) => (x2.h.unit || '') === u).forEach((x2) => doms.set(x2.h.id, dom));
      (ui2 === 0 ? axisL : axisR).push(dom);
    });
  } else if (mode === 'norm') {
    numeric.forEach((x2) => {
      const vals = x2.d.filter(Boolean).map((p) => p.v);
      let lo = vals.length ? Math.min(...vals) : 0, hi = vals.length ? Math.max(...vals) : 1;
      if (lo === hi) { lo -= 1; hi += 1; }
      doms.set(x2.h.id, { lo, hi, norm: true });
    });
  }
  const y = (v, dom) => PT + plotH - ((v - dom.lo) / (dom.hi - dom.lo)) * plotH;

  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`;
  // Raster + Achsenbeschriftung
  if (mode === 'norm') {
    [0, 0.25, 0.5, 0.75, 1].forEach((f) => {
      const yy = PT + plotH - f * plotH;
      svg += `<line class="grid" x1="${PL}" x2="${W - PR}" y1="${yy}" y2="${yy}"/><text x="${PL - 6}" y="${yy + 3.5}" text-anchor="end">${f * 100}%</text>`;
    });
  } else if (axisL.length) {
    const L = axisL[0];
    L.ticks.forEach((t) => {
      const yy = y(t, L);
      svg += `<line class="grid" x1="${PL}" x2="${W - PR}" y1="${yy}" y2="${yy}"/><text x="${PL - 6}" y="${yy + 3.5}" text-anchor="end">${fmtNum(t, L.digits)}</text>`;
    });
    if (L.unit) svg += `<text x="2" y="${PT - 6}">${esc(L.unit.slice(0, 10))}</text>`;
    if (axisR.length) {
      const R = axisR[0];
      R.ticks.forEach((t) => { svg += `<text x="${W - PR + 6}" y="${y(t, R) + 3.5}">${fmtNum(t, R.digits)}</text>`; });
      svg += `<text x="${W - 2}" y="${PT - 6}" text-anchor="end">${esc((R.unit || '–').slice(0, 10))}</text>`;
    }
  }
  // Linien
  numeric.forEach(({ h, d }) => {
    const dom = doms.get(h.id);
    const pts = d.map((p, i) => (p ? [x(i), y(p.v, dom)] : null)).filter(Boolean);
    if (!pts.length) return;
    const dashed = mode === 'dual' && dom.side === 'R' ? ' stroke-dasharray="6 4"' : '';
    if (pts.length > 1) svg += `<path d="${pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ')}" fill="none" stroke="${h.color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"${dashed}/>`;
    if (pts.length <= 60) pts.forEach((p) => { svg += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${pts.length > 30 ? 2 : 3}" fill="${h.color}"/>`; });
  });
  if (numeric.length && numeric.every((x2) => !x2.d.some(Boolean))) {
    svg += `<text x="${PL + plotW / 2}" y="${PT + plotH / 2}" text-anchor="middle">Keine Werte im Zeitraum</text>`;
  }
  // Streifen für Ja/Nein- und Text-Kategorien
  const bw = plotW / n;
  strips.forEach(({ h, d }, r) => {
    const top = stripTop + r * ROW;
    svg += `<text x="${PL}" y="${top + 9}" style="fill:var(--text);font-weight:600">${esc(h.name)}</text>`;
    d.forEach((p, i) => {
      const op = p && p.done ? 0.25 + 0.75 * p.rate : 0;
      svg += `<rect x="${(PL + i * bw + (bw > 4 ? 0.75 : 0)).toFixed(2)}" y="${top + 13}" width="${Math.max(0.8, bw - (bw > 4 ? 1.5 : 0)).toFixed(2)}" height="14" rx="${bw > 8 ? 3 : 1}" fill="${op ? h.color : 'var(--fill)'}" ${op ? `fill-opacity="${op.toFixed(2)}"` : ''}/>`;
    });
  });
  // X-Achse
  const xTicks = Math.max(2, Math.min(n, Math.floor(plotW / 62)));
  const multiYear = B.spanDays > 330;
  const seen = new Set();
  for (let k = 0; k < xTicks; k++) {
    const i = Math.round((k * (n - 1)) / Math.max(1, xTicks - 1));
    if (seen.has(i)) continue;
    seen.add(i);
    const lbl = multiYear ? fmtDate(B.buckets[i].s, { month: 'short', year: '2-digit' }) : fmtDate(B.buckets[i].s, { day: '2-digit', month: '2-digit' });
    const anchor = k === 0 ? 'start' : k === xTicks - 1 ? 'end' : 'middle';
    const xx = k === 0 ? PL : k === xTicks - 1 ? W - PR : x(i);
    svg += `<text x="${xx}" y="${H - 6}" text-anchor="${anchor}">${lbl}</text>`;
  }
  svg += `<line class="cursor" id="cursor" x1="0" x2="0" y1="${PT}" y2="${H - 20}" visibility="hidden"/>`;
  svg += `<rect id="hit" x="${PL}" y="0" width="${plotW}" height="${H}" fill="transparent"/></svg><div class="tip" id="tip" hidden></div>`;
  wrap.innerHTML = svg;

  // Legende + Normalisieren-Schalter
  const legend = habits.map((h) => {
    const dom = doms.get(h.id);
    const side = mode === 'dual' && dom ? (dom.side === 'L' ? ' (links)' : ' (rechts, gestrichelt)') : '';
    const unit = h.type === 'number' && h.unit ? ` · ${esc(h.unit)}` : h.type === 'bool' ? ' · Ja/Nein' : h.type === 'text' ? ' · Text' : '';
    return `<span><span class="dot" style="background:${h.color}"></span>${esc(h.name)}${unit}${side}</span>`;
  }).join('');
  const aggInfo = B.unit === 'week' ? '<div class="hint" style="margin:6px 0 0">Wochenwerte (Ø pro Tag bzw. Anteil der Tage)</div>' : '';
  const canNorm = numeric.length > 1 && units.length <= 2;
  $('#chart-extra').innerHTML = `<div class="legend">${legend}</div>${aggInfo}
    ${canNorm ? `<div class="toggle-row"><span>Normalisieren (0–100 %) – Verläufe direkt vergleichen</span><button class="switch ${ui.stats.norm ? 'on' : ''}" data-action="stat-norm" aria-label="Normalisieren"></button></div>` : ''}
    ${numeric.length > 1 && units.length > 2 ? '<div class="hint" style="margin:8px 0 0">Mehr als zwei Einheiten → automatisch normalisiert (0–100 %).</div>' : ''}`;

  // Interaktion: Finger/Maus über dem Diagramm zeigt Werte
  const svgEl = $('svg', wrap), cursor = $('#cursor', wrap), tip = $('#tip', wrap);
  function show(ev) {
    const r = svgEl.getBoundingClientRect();
    const px = ((ev.clientX - r.left) * W) / r.width;
    const i = Math.max(0, Math.min(n - 1, Math.floor(((px - PL) / plotW) * n)));
    const xx = x(i);
    cursor.setAttribute('x1', xx); cursor.setAttribute('x2', xx); cursor.setAttribute('visibility', 'visible');
    const b = B.buckets[i];
    const title = B.unit === 'week'
      ? `KW ${isoWeek(b.s)} · ${fmtDate(b.s, { day: '2-digit', month: '2-digit' })}–${fmtDate(addDays(b.s, 6), { day: '2-digit', month: '2-digit', year: '2-digit' })}`
      : fmtDate(b.s, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const rows = habits.map((h, hi) => {
      const p = data[hi][i];
      let v = '–';
      if (p && h.type === 'number') v = formatValue(h, Math.round(p.v * 100) / 100);
      else if (p && h.type === 'bool') v = B.unit === 'day' ? (p.done ? 'Ja' : p.no ? 'Nein' : '–') : `${p.done}/${p.tracked} Tage`;
      else if (p && h.type === 'text') v = B.unit === 'day' ? (p.texts.length ? p.texts.join(', ') : '–') : `${p.done} Tage`;
      return `<div><span class="dot" style="background:${h.color}"></span><span>${esc(h.name)}</span><span>${esc(v)}</span></div>`;
    }).join('');
    tip.innerHTML = `<b>${title}</b>${rows}`;
    tip.hidden = false;
    const xPx = (xx * r.width) / W;
    const tw = tip.offsetWidth;
    tip.style.left = (xPx > r.width / 2 ? Math.max(0, xPx - tw - 10) : Math.min(r.width - tw, xPx + 10)) + 'px';
  }
  function hide() { cursor.setAttribute('visibility', 'hidden'); tip.hidden = true; }
  svgEl.addEventListener('pointerdown', show);
  svgEl.addEventListener('pointermove', show);
  svgEl.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
  svgEl.addEventListener('pointercancel', hide);
}

function statCard(h, B) {
  const from = B.start, to = addDays(B.today, 1);
  const es = entriesOf(h.id).filter((e) => { const t = new Date(e.ts); return t >= from && t < to; });
  const all = entriesOf(h.id);
  let grid = '', extra = '';
  if (h.type === 'number') {
    const byDay = {};
    es.forEach((e) => (byDay[dayKey(e.ts)] ||= []).push(e.value));
    const dv = Object.keys(byDay).sort().map((k) => dailyValue(byDay[k], h.agg));
    const u = h.unit ? ' ' + esc(h.unit) : '';
    const f = (v) => (v == null || !isFinite(v) ? '–' : fmtNum(v) + u);
    const last = all[all.length - 1];
    const delta = dv.length >= 2 ? dv[dv.length - 1] - dv[0] : null;
    grid = [
      ['Aktuell', last ? f(last.value) : '–'],
      [h.agg === 'sum' ? 'Ø pro Tag' : 'Durchschnitt', dv.length ? f(mean(dv)) : '–'],
      ['Veränderung', delta == null ? '–' : (delta > 0 ? '+' : delta < 0 ? '−' : '±') + fmtNum(Math.abs(delta)) + u],
      ['Minimum', dv.length ? f(Math.min(...dv)) : '–'],
      ['Maximum', dv.length ? f(Math.max(...dv)) : '–'],
      [h.agg === 'sum' ? 'Summe' : 'Einträge', h.agg === 'sum' ? f(sum(dv)) : String(es.length)],
    ];
  } else if (h.type === 'bool') {
    const { cur, best } = streaks(h);
    const set = doneDays(h);
    const firstK = all.length ? dayKey(all[0].ts) : null;
    let tracked = 0, done = 0;
    for (let d = new Date(B.start); d <= B.today; d = addDays(d, 1)) {
      const k = dayKey(d);
      if (!firstK || k < firstK) continue;
      tracked++;
      if (set.has(k)) done++;
    }
    grid = [
      ['Quote', tracked ? Math.round((done / tracked) * 100) + ' %' : '–'],
      ['Erledigt', `${done} / ${tracked} Tage`],
      ['Einträge', String(es.length)],
      ['Serie aktuell', `${cur} ${cur === 1 ? 'Tag' : 'Tage'}`],
      ['Längste Serie', `${best} ${best === 1 ? 'Tag' : 'Tage'}`],
      ['Seit', firstK ? fmtDate(keyToDate(firstK), { day: '2-digit', month: '2-digit', year: '2-digit' }) : '–'],
    ];
  } else {
    const counts = {};
    es.forEach((e) => { const k = String(e.value).trim(); counts[k] = (counts[k] || 0) + 1; });
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
    grid = [['Einträge', String(es.length)], ['Verschiedene', String(Object.keys(counts).length)], ['Tage', String(new Set(es.map((e) => dayKey(e.ts))).size)]];
    if (top.length) extra = `<ul class="toplist">${top.map(([k, c]) => `<li><span>${esc(k)}</span><span class="muted">${c}×</span></li>`).join('')}</ul>`;
  }
  return `<div class="card stat-card"><h3><span class="dot" style="background:${h.color}"></span>${esc(h.name)}</h3>
    <div class="statgrid">${grid.map(([l, v]) => `<div><small>${l}</small><b>${v}</b></div>`).join('')}</div>${extra}${heatmap(h)}</div>`;
}

/* Kalender-Heatmap der letzten 20 Wochen */
function heatmap(h) {
  const WEEKS = 20, C = 12, G = 3, LX = 18, TY = 14;
  const today = startOfDay(new Date());
  const startMon = addDays(today, -((today.getDay() + 6) % 7) - (WEEKS - 1) * 7);
  const byDay = {};
  for (const e of state.entries) if (e.habitId === h.id) (byDay[dayKey(e.ts)] ||= []).push(e.value);
  let lo = Infinity, hi = -Infinity;
  if (h.type === 'number') {
    for (let i = 0; i < WEEKS * 7; i++) {
      const k = dayKey(addDays(startMon, i));
      if (byDay[k]) { const v = dailyValue(byDay[k], h.agg); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    }
  }
  const W = LX + WEEKS * (C + G), H = TY + 7 * (C + G);
  let svg = `<svg class="heat" viewBox="0 0 ${W} ${H}">`;
  ['Mo', '', 'Mi', '', 'Fr', '', 'So'].forEach((l, r) => { if (l) svg += `<text x="0" y="${TY + r * (C + G) + 9}">${l}</text>`; });
  let lastMonth = -1;
  for (let w = 0; w < WEEKS; w++) {
    const colStart = addDays(startMon, w * 7);
    if (colStart.getMonth() !== lastMonth) {
      if (w < WEEKS - 2) svg += `<text x="${LX + w * (C + G)}" y="9">${colStart.toLocaleDateString('de-DE', { month: 'short' })}</text>`;
      lastMonth = colStart.getMonth();
    }
    for (let r = 0; r < 7; r++) {
      const d = addDays(colStart, r);
      if (d > today) continue;
      const vals = byDay[dayKey(d)];
      let fill = 'var(--fill)', op = 1;
      if (vals) {
        if (h.type === 'bool') { if (vals.some((v) => v === true)) fill = h.color; else { fill = h.color; op = 0.18; } }
        else if (h.type === 'number') { fill = h.color; op = hi > lo ? 0.3 + 0.7 * ((dailyValue(vals, h.agg) - lo) / (hi - lo)) : 0.8; }
        else fill = h.color;
      }
      const isToday = d.getTime() === today.getTime();
      svg += `<rect x="${LX + w * (C + G)}" y="${TY + r * (C + G)}" width="${C}" height="${C}" rx="3" fill="${fill}" fill-opacity="${op.toFixed(2)}"${isToday ? ' stroke="var(--text)" stroke-width="1.2"' : ''}/>`;
    }
  }
  return svg + '</svg>';
}

/* ---------- Mehr / Einstellungen ---------- */
function viewMore() {
  const lb = state.meta.lastBackup;
  const bytes = new Blob([localStorage.getItem(KEY) || '']).size;
  const persist = ui.persisted === true ? 'Ja' : ui.persisted === false ? 'Nein (vom Browser nicht gewährt)' : 'Unbekannt';
  return `
    <div class="section-title">Datensicherung</div>
    <div class="group">
      <div class="row"><span class="grow">Letztes Backup<small>${lb ? fmtDate(lb) + ' (' + relDays(lb) + ')' : 'Noch keins'}</small></span></div>
      <button class="row btnrow" data-action="export-json"><span class="grow">Backup exportieren</span><span class="chev">JSON ›</span></button>
      <button class="row btnrow" data-action="export-csv"><span class="grow">Als Tabelle exportieren</span><span class="chev">CSV ›</span></button>
      <button class="row btnrow" data-action="import"><span class="grow">Backup importieren …</span></button>
    </div>
    <p class="foot">Alle Daten liegen nur auf diesem Gerät. Sichere regelmäßig ein Backup, z. B. in der Dateien-App / iCloud Drive. Das Backup lässt sich jederzeit wieder importieren.</p>

    <div class="section-title">Kategorien</div>
    <div class="group">${state.habits.length ? sortedHabits().map((h) => {
      const cnt = state.entries.filter((e) => e.habitId === h.id).length;
      const t = h.type === 'number' ? 'Zahl' + (h.unit ? ' · ' + esc(h.unit) : '') : h.type === 'bool' ? 'Ja / Nein' : 'Text';
      return `<button class="row" data-action="edit-habit" data-id="${h.id}"><span class="dot" style="background:${h.color}"></span><span class="grow">${esc(h.name)}<small>${t} · ${cnt} Einträge</small></span><span class="chev">›</span></button>`;
    }).join('') : '<div class="row muted">Noch keine Kategorien</div>'}</div>

    <div class="section-title">Speicher</div>
    <div class="group">
      <div class="row"><span class="grow">Einträge</span><span class="muted">${state.entries.length}</span></div>
      <div class="row"><span class="grow">Datengröße</span><span class="muted">${fmtNum(bytes / 1024, 1)} KB</span></div>
      <div class="row"><span class="grow">Dauerhafter Speicher</span><span class="muted">${persist}</span></div>
      <div class="row"><span class="grow">Als App installiert</span><span class="muted">${isStandalone() ? 'Ja' : 'Nein'}</span></div>
    </div>
    <p class="foot">Achtung iPhone: Die vom Home-Bildschirm gestartete App hat einen eigenen Speicher, getrennt von Safari. Wird die App vom Home-Bildschirm gelöscht, sind auch die Daten weg – vorher Backup exportieren!</p>

    <div class="section-title">Gefahrenzone</div>
    <div class="group"><button class="row danger" data-action="wipe">Alle Daten löschen</button></div>
    <p class="foot">Habit Tracker ${APP_VERSION} · Daten verlassen nie dein Gerät.</p>`;
}

function openHabitSheet(id) {
  const h = habitById(id);
  if (!h) return;
  const cnt = state.entries.filter((e) => e.habitId === h.id).length;
  let color = h.color;
  openSheet(`
    <div class="sheet-head"><button class="link" data-close>Abbrechen</button><h2>Kategorie</h2><button class="link strong" id="hs-save">Sichern</button></div>
    <div class="sheet-body">
      <div class="group">
        <label class="field"><span>Name</span><input id="hs-name" value="${esc(h.name)}" autocomplete="off"></label>
        ${h.type === 'number' ? `<label class="field"><span>Einheit</span><input id="hs-unit" value="${esc(h.unit)}" autocomplete="off" placeholder="keine"></label>
        <label class="field"><span>Pro Tag</span><select id="hs-agg"><option value="avg">Durchschnitt bilden</option><option value="sum" ${h.agg === 'sum' ? 'selected' : ''}>Summe bilden</option></select></label>` : ''}
        <div class="field"><span>Typ</span><span class="muted">${h.type === 'number' ? 'Zahl' : h.type === 'bool' ? 'Ja / Nein' : 'Text'} · ${cnt} Einträge</span></div>
      </div>
      <div class="section-title" style="margin-top:0">Farbe</div>
      <div class="group"><div class="swatches">${COLORS.map((c) => `<button style="background:${c}" data-c="${c}" class="${c === color ? 'on' : ''}" aria-label="Farbe"></button>`).join('')}</div></div>
      <p class="err" id="hs-err"></p>
      <button class="btn block" id="hs-history">Einträge im Verlauf ansehen</button>
      <div style="height:10px"></div>
      <button class="btn danger block" id="hs-del">Kategorie löschen</button>
    </div>`, (sheet) => {
    $$('.swatches button', sheet).forEach((b) => (b.onclick = () => {
      color = b.dataset.c;
      $$('.swatches button', sheet).forEach((x) => x.classList.toggle('on', x === b));
    }));
    $('#hs-save', sheet).onclick = () => {
      const name = $('#hs-name', sheet).value.trim();
      if (!name) { $('#hs-err', sheet).textContent = 'Name darf nicht leer sein.'; return; }
      const other = habitByName(name);
      if (other && other.id !== h.id) { $('#hs-err', sheet).textContent = 'Es gibt bereits eine Kategorie mit diesem Namen.'; return; }
      h.name = name;
      h.color = color;
      if (h.type === 'number') { h.unit = $('#hs-unit', sheet).value.trim(); h.agg = $('#hs-agg', sheet).value; }
      save();
      closeSheet();
      render();
      toast('Kategorie gespeichert');
    };
    $('#hs-history', sheet).onclick = () => { ui.histFilter = h.id; ui.tab = 'history'; closeSheet(); render(); };
    $('#hs-del', sheet).onclick = async () => {
      const ok = await confirmAsk(`„${h.name}“ löschen?`, `Die Kategorie und alle ${cnt} Einträge werden gelöscht. Das kann nicht rückgängig gemacht werden – exportiere vorher ggf. ein Backup.`, 'Endgültig löschen', true);
      if (!ok) return;
      state.habits = state.habits.filter((x) => x.id !== h.id);
      state.entries = state.entries.filter((e) => e.habitId !== h.id);
      save();
      closeSheet();
      render();
      toast('Kategorie gelöscht');
    };
  });
}

/* ================= Export / Import ================= */
function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
async function shareOrDownload(file, title) {
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return true; } catch (e) {
      if (e.name === 'AbortError') return false;
    }
  }
  downloadFile(file);
  return true;
}
async function exportJSON() {
  const payload = { app: 'habit-tracker', appVersion: APP_VERSION, exportedAt: new Date().toISOString(), ...state };
  const file = new File([JSON.stringify(payload, null, 2)], `habits-backup-${dayKey(new Date())}.json`, { type: 'application/json' });
  if (await shareOrDownload(file, 'Habit-Tracker Backup')) {
    state.meta.lastBackup = new Date().toISOString();
    save();
    render();
    toast('Backup erstellt');
  }
}
async function exportCSV() {
  const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const rows = [['Datum', 'Uhrzeit', 'Kategorie', 'Wert', 'Einheit', 'Typ', 'Notiz'].join(';')];
  [...state.entries].sort((a, b) => (a.ts < b.ts ? -1 : 1)).forEach((e) => {
    const h = habitById(e.habitId);
    if (!h) return;
    const v = h.type === 'number' ? fmtInput(e.value) : h.type === 'bool' ? (e.value ? 'ja' : 'nein') : e.value;
    rows.push([fmtDate(e.ts), fmtTime(e.ts), q(h.name), q(v), q(h.unit), h.type === 'number' ? 'Zahl' : h.type === 'bool' ? 'Ja/Nein' : 'Text', q(e.note || '')].join(';'));
  });
  const file = new File(['﻿' + rows.join('\r\n')], `habits-${dayKey(new Date())}.csv`, { type: 'text/csv' });
  await shareOrDownload(file, 'Habit-Tracker CSV');
}

function validImport(d) {
  if (!d || !Array.isArray(d.habits) || !Array.isArray(d.entries)) return false;
  const ids = new Set();
  for (const h of d.habits) {
    if (!h || typeof h.id !== 'string' || typeof h.name !== 'string' || !['number', 'bool', 'text'].includes(h.type)) return false;
    ids.add(h.id);
  }
  for (const e of d.entries) {
    if (!e || typeof e.id !== 'string' || !ids.has(e.habitId) || isNaN(new Date(e.ts))) return false;
  }
  return true;
}
async function importFile(file) {
  let d;
  try { d = JSON.parse(await file.text()); } catch (e) { await ask('Import fehlgeschlagen', 'Die Datei ist keine gültige JSON-Datei.', [{ label: 'OK', value: 1 }]); return; }
  if (!validImport(d)) { await ask('Import fehlgeschlagen', 'Die Datei ist kein gültiges Habit-Tracker-Backup.', [{ label: 'OK', value: 1 }]); return; }
  const when = d.exportedAt ? ' vom ' + fmtDate(d.exportedAt) : '';
  const choice = await ask('Backup importieren', `Backup${when}: ${d.habits.length} Kategorien, ${d.entries.length} Einträge.\n\n„Zusammenführen“ ergänzt fehlende Einträge.\n„Ersetzen“ verwirft die aktuellen Daten.`, [
    { label: 'Zusammenführen', value: 'merge', cls: 'strong' },
    { label: 'Ersetzen', value: 'replace', cls: 'danger' },
    { label: 'Abbrechen', value: null },
  ]);
  if (!choice) return;
  // Sicherheitskopie des aktuellen Stands vor dem Import
  try { localStorage.setItem('habittracker.data.beforeImport', JSON.stringify(state)); } catch (e) { /* ignore */ }
  if (choice === 'replace') {
    if (state.entries.length && !(await confirmAsk('Wirklich ersetzen?', `Deine aktuellen ${state.entries.length} Einträge werden durch das Backup ersetzt.`, 'Ersetzen', true))) return;
    const { app, appVersion, exportedAt, ...rest } = d;
    state = migrate(rest);
    save();
    render();
    toast(`Import: ${state.entries.length} Einträge`);
    return;
  }
  const idMap = {};
  for (const h of d.habits) {
    const ex = habitById(h.id) || habitByName(h.name);
    if (ex) idMap[h.id] = ex.id;
    else { state.habits.push({ unit: '', agg: 'avg', color: nextColor(), ...h }); idMap[h.id] = h.id; }
  }
  const ids = new Set(state.entries.map((e) => e.id));
  const sigs = new Set(state.entries.map((e) => e.habitId + '|' + e.ts + '|' + JSON.stringify(e.value)));
  let added = 0;
  for (const e of d.entries) {
    const hid = idMap[e.habitId];
    const sig = hid + '|' + e.ts + '|' + JSON.stringify(e.value);
    if (!hid || ids.has(e.id) || sigs.has(sig)) continue;
    state.entries.push({ ...e, habitId: hid });
    ids.add(e.id); sigs.add(sig);
    added++;
  }
  save();
  render();
  toast(`${added} Einträge hinzugefügt`);
}

/* ================= Aktionen ================= */
const VIEWS = { today: viewToday, history: viewHistory, stats: viewStats, more: viewMore };

const ACTIONS = {
  'add-for': (el) => openEntrySheet({ habitId: el.dataset.id }),
  example: (el) => openEntrySheet({ name: el.dataset.name, raw: el.dataset.raw }),
  'edit-entry': (el) => openEntrySheet({ entryId: el.dataset.id }),
  'edit-habit': (el) => openHabitSheet(el.dataset.id),
  'hide-install': () => { localStorage.setItem(KEY_INSTALL_HINT, '1'); render(); },
  'quick-bool': async (el) => {
    const h = habitById(el.dataset.id);
    const todayK = dayKey(new Date());
    const todays = state.entries.filter((e) => e.habitId === h.id && e.value === true && dayKey(e.ts) === todayK);
    if (todays.length) {
      if (!(await confirmAsk('Heute nicht erledigt?', `Den heutigen Eintrag für „${h.name}“ entfernen?`, 'Entfernen', true))) return;
      state.entries = state.entries.filter((e) => !todays.includes(e));
      save(); render();
      return;
    }
    state.entries.push({ id: uid(), habitId: h.id, ts: new Date().toISOString(), value: true });
    save();
    render();
    if (navigator.vibrate) navigator.vibrate(15);
    const { cur } = streaks(h);
    toast(cur > 1 ? `✓ ${h.name} – ${cur} Tage in Folge 🔥` : `✓ ${h.name}`);
  },
  'toggle-day': async (el) => {
    const h = habitById(el.dataset.id);
    const k = el.dataset.day;
    const isToday = k === dayKey(new Date());
    const label = isToday ? 'heute' : 'am ' + fmtDate(keyToDate(k), { weekday: 'long', day: 'numeric', month: 'long' });
    const done = state.entries.filter((e) => e.habitId === h.id && e.value === true && dayKey(e.ts) === k);
    if (done.length) {
      if (!(await confirmAsk('Nicht erledigt?', `„${h.name}“ ${label} wieder entfernen?`, 'Entfernen', true))) return;
      state.entries = state.entries.filter((e) => !done.includes(e));
      save(); render();
      toast('Eintrag entfernt');
      return;
    }
    const ts = isToday ? new Date() : keyToDate(k);
    if (!isToday) ts.setHours(12, 0, 0, 0);
    state.entries.push({ id: uid(), habitId: h.id, ts: ts.toISOString(), value: true });
    save(); render();
    if (navigator.vibrate) navigator.vibrate(15);
    toast(isToday ? `✓ ${h.name}` : `✓ ${h.name} ${label} nachgetragen`);
  },
  'hist-filter': (el) => { ui.histFilter = el.dataset.id || null; ui.histLimit = 150; render(); },
  'hist-more': () => { ui.histLimit += 300; render(); },
  'stat-toggle': (el) => {
    const id = el.dataset.id;
    const s = ui.stats.selected;
    ui.stats.selected = s.includes(id) ? (s.length > 1 ? s.filter((x) => x !== id) : s) : [...s, id];
    render();
  },
  'stat-range': (el) => { ui.stats.range = el.dataset.v; render(); },
  'stat-norm': () => { ui.stats.norm = !ui.stats.norm; drawStats(); },
  'export-json': exportJSON,
  'export-csv': exportCSV,
  import: () => { const f = $('#import-file'); f.value = ''; f.click(); },
  wipe: async () => {
    if (!(await confirmAsk('Alle Daten löschen?', `${state.habits.length} Kategorien und ${state.entries.length} Einträge werden gelöscht.`, 'Weiter', true))) return;
    if (!(await confirmAsk('Wirklich sicher?', 'Das kann nicht rückgängig gemacht werden. Hast du ein Backup?', 'Alles löschen', true))) return;
    state = emptyState();
    save();
    try { localStorage.removeItem(KEY_BAK); } catch (e) { /* ignore */ }
    ui.stats.selected = null;
    render();
    toast('Alle Daten gelöscht');
  },
};

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el || el.closest('#sheet-root')) return;
  ev.stopPropagation();
  const fn = ACTIONS[el.dataset.action];
  if (fn) fn(el, ev);
});
$$('.tabbar button').forEach((b) => (b.onclick = () => { ui.tab = b.dataset.tab; render(); window.scrollTo(0, 0); }));
$('#fab').onclick = () => openEntrySheet(ui.tab === 'history' && ui.histFilter ? { habitId: ui.histFilter } : {});
$('#import-file').onchange = (e) => { const f = e.target.files[0]; if (f) importFile(f); };

let resizeT;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (ui.tab === 'stats') drawStats(); }, 150); });
// Andere Tabs/Fenster haben Daten geändert → neu laden
window.addEventListener('storage', (e) => { if (e.key === KEY) { state = load(); render(); } });
// Beim Zurückkehren in die App (z. B. am nächsten Tag) "Heute" aktualisieren
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#sheet-root').classList.contains('open')) render(); });

/* ================= Start ================= */
render();
if (startupNotice) ask('Hinweis', startupNotice, [{ label: 'OK', value: 1 }]);

if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persisted()
    .then((p) => p || navigator.storage.persist())
    .then((p) => { ui.persisted = p; if (ui.tab === 'more') render(); })
    .catch(() => {});
}
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW', e)));
}
