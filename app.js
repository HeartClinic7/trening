const KEY = 'trening-v1';
let db = prepare(load(), dayKey(new Date()));
let view = db.active ? 'session' : 'today';
let ticker = null, audio = null, wake = null;

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.history)) return d;
  } catch (e) { /* starter tomt */ }
  return { active: null, history: [], settings: { sideMode: {} } };
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { alert('Kunne ikke lagre på denne enheten.'); }
}

function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids.filter(k => k !== null && k !== undefined && k !== false));
  return n;
}
const div = (className, ...kids) => el('div', { className }, ...kids);
const btn = (text, onclick, className = '', label) => {
  const b = el('button', { type: 'button', textContent: text, className, onclick });
  if (label) b.ariaLabel = label;
  return b;
};
const clock = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
const fmtDate = d => new Date(d).toLocaleDateString('nb-NO', { weekday: 'long', day: 'numeric', month: 'long' });

// ---------- Øktmotor ----------
const act = () => db.active;
const steps = () => buildSteps(act().session.routineSnapshot);
const sideMode = e => e.sideMode === 'unclear' ? db.settings.sideMode[e.id] || 'unclear' : e.sideMode;
const sideText = e => ({ per_side: ' per side', total: ' totalt', unclear: '' }[sideMode(e)] || '');
function targetText(e) {
  if (e.trackingType === 'duration') return e.durationSeconds + ' s' + sideText(e);
  return (e.repMin === e.repMax ? e.repMin : e.repMin + '–' + e.repMax) + ' reps' + sideText(e);
}
function previous(id, setIndex) {
  for (const s of db.history) {
    const logs = s.setLogs.filter(l => l.exerciseId === id && l.status === 'done');
    if (logs.length) return logs.find(l => l.setIndex === setIndex) || logs[logs.length - 1];
  }
  return null;
}
function newDraft() {
  const a = act(), step = steps()[a.pos];
  if (!step) return;
  const e = step.e;
  const earlier = [...a.session.setLogs].reverse().find(l => l.exerciseId === e.id && l.status === 'done');
  const prev = earlier || previous(e.id, step.setIndex);
  a.draft = {
    reps: prev && prev.actualReps !== null ? prev.actualReps : e.repMin,
    resistance: null, rir: null, notes: '', side: 0
  };
  a.work = null;
}

function startSession(routineId, short) {
  const routine = structuredClone(ROUTINES.find(r => r.id === routineId));
  if (short) {
    routine.blocks = routine.blocks.filter(b => b.id !== 'm1');
    routine.name = 'Kun mobilitet';
  }
  db.active = {
    session: { id: String(Date.now()), routineId, date: new Date().toISOString(), startTime: Date.now(), endTime: null,
      routineSnapshot: routine, setLogs: [], notes: '', perceivedIntensity: null },
    pos: 0, rest: null, work: null, draft: null
  };
  newDraft(); view = 'session'; save(); render();
}

function completeStep(status, seconds) {
  const a = act(), all = steps(), step = all[a.pos], e = step.e, d = a.draft, done = status === 'done';
  a.session.setLogs.push({
    exerciseId: e.id, blockId: step.blockId, roundIndex: step.roundIndex, setIndex: step.setIndex,
    actualReps: done && e.trackingType === 'reps' ? d.reps : null,
    actualDurationSeconds: done && e.trackingType === 'duration' ? seconds : null,
    resistance: done ? d.resistance : null, rir: done ? d.rir : null,
    side: sideMode(e) === 'per_side' ? 'both' : null, status, notes: d.notes
  });
  a.pos++;
  a.work = null;
  // Ingen pause etter siste sett, etter hoppet sett eller når programmet ikke har pause
  const pause = done && a.pos < all.length ? e.restSeconds : null;
  a.rest = pause ? { end: Date.now() + pause * 1000, total: pause, after: e.displayName } : null;
  newDraft(); save(); render();
}

function undo() {
  const a = act();
  if (!a.session.setLogs.length) return;
  a.session.setLogs.pop();
  a.pos--; a.rest = null;
  newDraft(); save(); render();
}

function startWork() {
  const a = act(), total = steps()[a.pos].e.durationSeconds;
  a.work = { end: Date.now() + total * 1000, total };
  beepReady(); save(); render();
}
// Ensidige holdeøvelser tas i to omganger før settet telles
function endWork(full) {
  const a = act(), e = steps()[a.pos].e, w = a.work;
  const held = full ? w.total : Math.max(0, w.total - Math.ceil((w.end - Date.now()) / 1000));
  if (sideMode(e) === 'per_side' && a.draft.side === 0) {
    a.draft.side = 1; a.draft.firstSide = held; a.work = null; save(); render();
  } else {
    completeStep('done', sideMode(e) === 'per_side' ? Math.min(held, a.draft.firstSide) : held);
  }
}

function addRest(s) {
  const r = act().rest;
  r.end += s * 1000; r.total = Math.max(1, r.total + s);
  save(); tick();
}
function endRest() { act().rest = null; save(); render(); }

function saveSession() {
  const s = act().session;
  s.endTime = s.endTime || Date.now();
  if (s.setLogs.some(l => l.status === 'done')) db.history.unshift(s);
  db.active = null; view = 'today'; save(); render();
}
function discard() {
  if (!confirm('Forkaste hele økten? Registrerte sett slettes.')) return;
  db.active = null; view = 'today'; save(); render();
}

// ---------- Lyd og skjerm ----------
function beepReady() {
  try { audio = audio || new AudioContext(); audio.resume(); } catch (e) { /* uten lyd */ }
}
function beep() {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.frequency.value = 880; g.gain.value = 0.15;
  o.connect(g).connect(audio.destination);
  o.start(); o.stop(audio.currentTime + 0.25);
}
async function keepAwake(on) {
  try {
    if (on && !wake && navigator.wakeLock) {
      wake = await navigator.wakeLock.request('screen');
      wake.addEventListener('release', () => { wake = null; });
    } else if (!on && wake) await wake.release();
  } catch (e) { wake = null; }
}

// ---------- Byggeklosser ----------
// Knapper med iPhones bryter inni, så et ekte trykk gir et lite dunk der det støttes
function tap(text, fn, className = 'btn', label) {
  const input = el('input', { type: 'checkbox', onchange: fn });
  input.setAttribute('switch', '');
  if (label) input.ariaLabel = label;
  return el('label', { className }, text, input);
}
const icon = (text, onclick, label) => btn(text, onclick, 'icon', label);
const bar = (left, title, right) => div('bar', left || el('span', { className: 'icon' }), title, right || el('span', { className: 'icon' }));
const info = (l1, v1, l2, v2) => div('info',
  div('', el('small', { textContent: l1 }), el('b', { textContent: v1 })),
  div('', el('small', { textContent: l2 || '' }), el('b', { textContent: v2 || '' })));
const segments = (done, total) => div('seg', ...Array.from({ length: total }, (_, i) => el('i', { className: i < done ? 'done' : '' })));
const svgNode = (tag, attrs = {}) => {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};
// Stort loddrett navn og stort tall som deler topp og bunn
function hero(name, value) {
  const svg = svgNode('svg', { viewBox: '0 0 334 344', preserveAspectRatio: 'xMidYMax meet', role: 'img', class: 'hero' });
  svg.setAttribute('aria-label', name + ' ' + value);
  const nameGroup = svgNode('g', { class: 'nm' }), title = svgNode('text', { class: 'name', 'font-size': 88 });
  title.textContent = name.toUpperCase();
  const roll = svgNode('g', { class: 'roll' }), num = svgNode('text', { class: 'num', y: 344, 'font-size': 480 });
  nameGroup.append(title); roll.append(num); svg.append(nameGroup, roll);
  setNumber(svg, value);
  return svg;
}
function setNumber(svg, value) {
  const t = svg.querySelector('.num'), text = String(value);
  t.textContent = text;
  if (text.length > 1) {
    t.setAttribute('x', 82); t.setAttribute('textLength', 252);
    t.setAttribute('lengthAdjust', 'spacingAndGlyphs'); t.setAttribute('text-anchor', 'start');
  } else {
    t.setAttribute('x', 208); t.removeAttribute('textLength'); t.setAttribute('text-anchor', 'middle');
  }
}
// Må kjøres når teksten står på skjermen. Lange navn får mindre skrift.
function fit(screen) {
  const t = screen.querySelector('.hero .name');
  if (!t) return;
  const length = t.getComputedTextLength() || 300;
  if (length > 342) t.setAttribute('font-size', 88 * 342 / length);
  t.setAttribute('textLength', 342);
  t.setAttribute('lengthAdjust', 'spacingAndGlyphs');
  t.setAttribute('transform', 'translate(58 344) rotate(-90)');
}
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function rollIn(node, direction) {
  if (!node.animate || still()) return;
  node.animate([{ transform: `translateY(${22 * direction}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
    { duration: 240, easing: 'cubic-bezier(.2,.8,.3,1)' });
}
const seconds = n => n < 60 ? n : clock(n);

// ---------- Nedtelling ----------
let current = null;
// Streken oppdateres for hver skjermoppdatering, så den beveger seg jevnt
function animate() {
  const a = act(), t = a && (a.rest || a.work);
  const line = t && current && current.node.querySelector('.line i');
  if (line) line.style.transform = `scaleX(${Math.max(0, Math.min(1, (t.end - Date.now()) / 1000 / t.total))})`;
  requestAnimationFrame(animate);
}
function tick() {
  const a = act(), t = a && (a.rest || a.work);
  if (!t) return;
  const left = Math.ceil((t.end - Date.now()) / 1000);
  if (left <= 0) {
    beep();
    if (a.rest) endRest(); else endWork(true);
    return;
  }
  const svg = current && current.node.querySelector('[data-timer]');
  if (svg && svg.querySelector('.num').textContent !== String(seconds(left))) {
    setNumber(svg, seconds(left));
    rollIn(svg.querySelector('.roll'), 1);
  }
}

// ---------- Forsiden ----------
function today() {
  const now = new Date(), key = dayKey(now);
  const week = weekDays(db, mondayOf(key), key, isFull);
  const day = week.find(d => d.key === key);
  const next = ROUTINES.find(r => r.id === (day.status === 'planned' ? day.routineId : nextRoutine(db)));
  const running = act() && act().session.routineSnapshot;
  const shown = running ? ROUTINES.find(r => r.id === act().session.routineId) : next;
  const status = { done: 'GJENNOMFØRT · NESTE', partial: 'DELVIS · NESTE', skipped: 'HOPPET OVER · NESTE',
    optional: 'MOBILITETSDAG · NESTE', rest: 'HVILEDAG · NESTE' }[day.status];
  const date = fmtDate(now).toUpperCase();
  const trained = d => d.status === 'done' || d.status === 'partial';
  const strip = el('button', { type: 'button', className: 'week', onclick: () => show('calendar') },
    ...week.map((d, i) => el('span', { textContent: 'MTOTFLS'[i], className: (trained(d) ? 'done ' : '') + (d.key === key ? 'now' : '') })));
  strip.ariaLabel = 'Denne uken: ' + week.filter(trained).length + ' dager trent. Åpne kalenderen';
  return { tone: 'work', parts: [
    div('bar', el('span', { textContent: date })),
    hero((running || next).name, shown.estimatedMinutes),
    div('line'),
    info(running ? 'PÅGÅR' : status || 'TYPE', shown.subtitle, 'VARIGHET', 'minutter'),
    strip,
    !running && div('keys', btn('BYTT ØKT', chooseSheet, 'btn text')),
    running ? tap('FORTSETT', () => show('session'), 'btn go') : tap('START', () => startSession(next.id), 'btn go', 'Start ' + next.name)
  ] };
}
function chooseSheet() {
  const pick = (title, sub, id, short) => listRow(title, sub, () => { closeSheet(); startSession(id, short); });
  openSheetWith([
    ...ROUTINES.filter(r => !r.optional).map(r => pick(r.name, r.subtitle + ' · ' + r.estimatedMinutes + ' min', r.id)),
    pick('Mobilitet', 'Komplett', 'm'),
    pick('Kun mobilitet', 'Kort, når du er sliten eller støl', 'm', true)
  ]);
}

// ---------- Økten ----------
function head(name) {
  return bar(icon('✕', () => show('today'), 'Til forsiden'), el('span', { textContent: name.toUpperCase() }), icon('⋯', openSheet, 'Flere valg'));
}
function session() {
  const a = act();
  if (a.rest && a.rest.end <= Date.now()) a.rest = null;
  const all = steps(), step = all[a.pos], name = a.session.routineSnapshot.name;
  if (!step) return summary();
  const e = step.e, d = a.draft;

  if (a.rest) {
    const svg = hero('Pust ut', seconds(Math.ceil((a.rest.end - Date.now()) / 1000)));
    svg.dataset.timer = '';
    return { tone: 'light', key: 'rest' + a.pos, parts: [
      head(name), segments(a.pos, all.length), svg,
      div('line timer', el('i')),
      info('NESTE', e.displayName, 'MÅL', targetText(e)),
      div('keys', tap('−10', () => addRest(-10), 'btn', 'Kortere pause'), tap('+10', () => addRest(10), 'btn', 'Lengre pause')),
      tap('VIDERE', endRest, 'btn go')
    ] };
  }

  const isTime = e.trackingType === 'duration';
  const prev = previous(e.id, step.setIndex);
  const last = !prev ? 'Første gang' : isTime ? prev.actualDurationSeconds + ' s' : prev.actualReps + ' reps';
  const perSide = isTime && sideMode(e) === 'per_side';
  const value = isTime ? seconds(a.work ? Math.max(0, Math.ceil((a.work.end - Date.now()) / 1000)) : e.durationSeconds) : d.reps;
  const svg = hero(e.displayName.replace(/\s*\(.*\)$/, ''), value);
  if (a.work) svg.dataset.timer = '';
  const change = n => () => { d.reps = Math.max(0, d.reps + n); save(); render(); };
  return { tone: 'work', key: 'work' + a.pos + '-' + d.side, parts: [
    head(name), segments(a.pos, all.length), svg,
    div('line' + (a.work ? ' timer' : ''), a.work && el('i')),
    info(perSide ? 'SIDE ' + (d.side + 1) + ' AV 2' : 'SIST', last, e.targetOrigin === 'suggested' ? 'MÅL (FORSLAG)' : 'MÅL', targetText(e)),
    e.instructions && div('note', e.instructions),
    !isTime && div('keys', tap('−', change(-1), 'btn', 'Færre repetisjoner'), tap('+', change(1), 'btn', 'Flere repetisjoner')),
    !isTime ? tap('FERDIG', () => { beepReady(); completeStep('done'); }, 'btn go')
      : a.work ? tap('FERDIG NÅ', () => endWork(false), 'btn go') : tap('START', startWork, 'btn go', 'Start ' + e.durationSeconds + ' sekunder')
  ] };
}
function summary() {
  const s = act().session;
  if (!s.endTime) { s.endTime = Date.now(); save(); }
  const done = s.setLogs.filter(l => l.status === 'done').length;
  const total = steps().length;
  return { tone: 'light', key: 'summary', parts: [
    div('bar', el('span', { textContent: s.routineSnapshot.name.toUpperCase() }), el('span', { textContent: !done ? 'AVSLUTTET' : done < total ? 'DELVIS' : 'FULLFØRT' })),
    segments(done, total),
    hero('Ferdig', Math.max(1, Math.round((s.endTime - s.startTime) / 60000))),
    div('line'),
    info(!done ? 'VARIGHET' : done < total ? 'BRA JOBBET' : 'STERKT JOBBA', 'minutter', 'SETT', done + ' av ' + total),
    tap(done ? 'LAGRE ØKTEN' : 'LUKK UTEN Å LAGRE', saveSession, 'btn go'),
    s.setLogs.length > 0 && btn('ANGRE SISTE SETT', () => { s.endTime = null; undo(); }, 'quiet')
  ] };
}

// ---------- Ark ----------
function listRow(title, sub, onclick, mark = '') {
  return el('button', { type: 'button', className: 'row', onclick },
    el('span', {}, el('b', { textContent: title }), el('small', { textContent: sub })), el('i', { textContent: mark }));
}
const sheetNode = () => document.getElementById('sheet');
const closeSheet = () => sheetNode().close();
function openSheetWith(parts) {
  const sheet = sheetNode();
  sheet.replaceChildren(...parts.filter(Boolean), btn('LUKK', closeSheet, 'quiet'));
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
  sheet.tabIndex = -1;
  sheet.focus();
}
// Flere valg under økten
function openSheet() {
  const a = act(), step = steps()[a.pos];
  const parts = [];
  if (step) {
    const e = step.e;
    parts.push(el('h3', { textContent: e.displayName }));
    if (e.sideMode === 'unclear') {
      const chosen = db.settings.sideMode[e.id];
      parts.push(div('muted', 'Målet gjelder (huskes for øvelsen)'), div('choice', ...[['per_side', 'PER SIDE'], ['total', 'TOTALT']].map(([v, t]) =>
        btn(t, () => { db.settings.sideMode[e.id] = chosen === v ? null : v; save(); render(); openSheet(); }, chosen === v ? 'sel' : ''))));
    }
    parts.push(listRow('Hopp over settet', 'Går videre uten å registrere', () => { closeSheet(); completeStep('skipped'); }));
  }
  if (a.session.setLogs.length) parts.push(listRow('Angre forrige sett', 'Ett steg tilbake', () => { closeSheet(); undo(); }));
  if (step) parts.push(listRow('Avslutt økten nå', 'Det du har gjort kan lagres', () => { closeSheet(); a.pos = steps().length; a.rest = a.work = null; save(); render(); }));
  parts.push(listRow('Forkast økten', 'Sletter settene fra denne økten', () => { closeSheet(); discard(); }));
  openSheetWith(parts);
}

// ---------- Mer og ukeplan ----------
function menu() {
  const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: restore });
  const pick = listRow('Gjenopprett', 'Hent fra fil', () => file.click(), '›');
  return { tone: 'light', parts: [
    bar(null, el('h1', { textContent: 'MER' })),
    div('rows slide',
      listRow('Historikk', 'Økter og fremgang', () => show('history'), '›'),
      listRow('Ukeplan', 'Faste treningsdager', () => show('plan'), '›'),
      listRow('Sikkerhetskopi', 'Eksporter til fil', exportData, '›'),
      pick, file),
    div('muted center', 'Alt lagres kun på denne enheten.')
  ] };
}
const TYPES = { main: 'Hovedøkt', m: 'Mobilitet', rest: 'Hvile' };
const DAY_NAMES = ['Mandag', 'Tirsdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lørdag', 'Søndag'];
function plan() {
  return { tone: 'light', parts: [
    bar(icon('‹', () => show('menu'), 'Tilbake'), el('h1', { textContent: 'UKEPLAN' })),
    div('muted center', 'Trykk på en dag for å bytte'),
    div('rows slide', ...DAY_NAMES.map((name, i) => listRow(name, TYPES[db.settings.week[i]], () => {
      const order = Object.keys(TYPES);
      setWeekday(db, i, order[(order.indexOf(db.settings.week[i]) + 1) % 3], dayKey(new Date()));
      save(); render();
    }, '↻')))
  ] };
}

async function exportData() {
  const name = 'trening-' + new Date().toISOString().slice(0, 10) + '.json';
  const file = new File([JSON.stringify(db, null, 1)], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  el('a', { href: URL.createObjectURL(file), download: name }).click();
}

// ---------- Visning og overganger ----------
const SCREENS = { today, session, calendar, history: historyView, menu, plan };
const TABS = { today: 'today', calendar: 'calendar', menu: 'menu', history: 'menu', plan: 'menu' };
let moves = [];
function show(id) {
  if (id === 'calendar' && view !== 'calendar') { monthOffset = 0; selectedDay = null; }
  view = id; render();
}
function render() {
  const inSession = view === 'session' && act();
  if (!inSession && view === 'session') view = 'today';
  const built = SCREENS[view]();
  const key = view + (built.key || '');
  const tabbed = !inSession;
  const node = div('screen ' + built.tone + (tabbed ? ' tabbed' : ''), ...built.parts.filter(Boolean));
  const root = document.getElementById('view'), old = current;
  moves.forEach(m => m.cancel()); moves = [];
  if (old && old.key === key) {
    // Samme skjerm: bytt innholdet stille, men la et endret tall rulle
    old.node.replaceWith(node); current = { key, node }; fit(node);
    const before = old.node.querySelector('.hero .num'), after = node.querySelector('.hero .num');
    if (before && after && before.textContent !== after.textContent)
      rollIn(node.querySelector('.roll'), parseFloat(after.textContent) > parseFloat(before.textContent) ? 1 : -1);
  } else {
    root.replaceChildren(...(old ? [old.node, node] : [node]));
    current = { key, node }; fit(node);
    if (old) transition(old.node, node);
  }
  paint(built.tone, tabbed);
  keepAwake(!!inSession);
}
// Flaten blir liggende: gammelt innhold glir opp og ut, fargen skifter, nytt glir inn nedenfra
function transition(prev, next) {
  if (!next.animate || still()) return prev.remove();
  prev.classList.add('under');
  const move = (n, frames, delay, duration, easing) => moves.push(n.animate(frames, { delay, duration, easing, fill: 'both' }));
  const parts = screen => ['.nm', '.roll', '.slide', '.info'].map(q => screen.querySelector(q)).filter(Boolean);
  const shift = (n, y) => n.classList.contains('info') ? 'none' : `translateY(${y}px)`;
  parts(prev).forEach((n, i) => move(n, [{ transform: 'none', opacity: 1 }, { transform: shift(n, -34), opacity: 0 }], i * 30, 180, 'cubic-bezier(.4,0,1,1)'));
  move(next, [{ opacity: 0 }, { opacity: 1 }], 150, 280, 'ease-in-out');
  parts(next).forEach((n, i) => move(n, [{ transform: shift(n, 44), opacity: 0 }, { transform: 'none', opacity: 1 }], 260 + i * 70, 480, 'cubic-bezier(.2,.8,.2,1)'));
  const mine = moves;
  setTimeout(() => { prev.remove(); if (mine === moves) { moves.forEach(m => m.cancel()); moves = []; } }, 950);
}
function paint(tone, tabbed) {
  const nav = document.getElementById('nav'), color = tone === 'work' ? '#4a1f2a' : '#fff1d6';
  nav.hidden = !tabbed;
  nav.className = tone;
  nav.querySelectorAll('button').forEach(b => b.classList.toggle('sel', b.dataset.go === TABS[view]));
  document.documentElement.style.background = color;
  document.querySelector('meta[name="theme-color"]').content = color;
}

document.querySelectorAll('#nav button').forEach(b => b.onclick = () => show(b.dataset.go));
ticker = setInterval(tick, 200);
requestAnimationFrame(animate);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { tick(); if (view === 'session') keepAwake(true); } });
render();
if (navigator.serviceWorker) navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
