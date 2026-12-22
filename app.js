const KEY = 'trening-v1';
// Øvelser med tegninger. 'still' har bare én stilling.
const FIGURES = { squat: 'squat', 'pause-squat': 'squat', 'push-up': 'push-up', 'row-band': 'row-band', 'mountain-climber': 'mountain-climber',
  'glute-bridge': 'glute-bridge', plank: 'still:plank', 'hammer-curl': 'hammer-curl', 'tricep-extension': 'tricep-extension', 'dead-bug': 'dead-bug', 'cat-cow': 'cat-cow' };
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
const btn = (text, onclick, className = 'pill out', label) => {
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
    resistance: prev ? prev.resistance : null, rir: null, notes: '', side: 0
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

// ---------- Figur og nedtelling ----------
function figure(e, small) {
  let name = FIGURES[e.id];
  if (!name) return null;
  const still = name.startsWith('still:');
  name = name.replace('still:', '');
  const img = (pose, cls) => el('img', { src: 'img/' + name + '-' + pose + '.png', alt: '', className: cls });
  const box = div('figure' + (small ? ' small' : ''), ...(still ? [img('end', '')] : [img('start', 'from'), img('end', 'to')]));
  // Holder takten når skjermen tegnes på nytt
  box.style.setProperty('--phase', -(performance.now() % 3600) + 'ms');
  return box;
}
function breath(frac, big, small) {
  const box = div('breath', div('disc'), el('span', { className: 'big', textContent: big }), el('span', { className: 'unit', textContent: small }));
  setLeft(box, frac);
  return box;
}
function setLeft(box, frac) {
  box.style.setProperty('--left', Math.max(0, Math.min(1, frac)));
}
// Sirkelen og streken oppdateres for hver skjermoppdatering, så de beveger seg jevnt
function animate() {
  const a = act(), t = a && (a.rest || a.work);
  const box = t && document.querySelector('[data-timer]');
  if (box) setLeft(box, (t.end - Date.now()) / 1000 / t.total);
  requestAnimationFrame(animate);
}
function tick() {
  const a = act();
  const t = a && (a.rest || a.work);
  if (!t) return;
  const left = Math.ceil((t.end - Date.now()) / 1000);
  if (left <= 0) {
    beep();
    if (a.rest) endRest(); else endWork(true);
    return;
  }
  const big = document.querySelector('[data-timer] .big');
  if (big) big.textContent = clock(left);
}

// ---------- Skjermer ----------
// Tegningen som møter deg på forsiden, per økt
const COVER = { a: 'push-up', b: 'dead-bug', c: 'mountain-climber', m: 'cat-cow' };
const picture = name => el('img', { src: 'img/' + name + '.png', alt: '' });

function today() {
  const now = new Date(), key = dayKey(now);
  const week = weekDays(db, mondayOf(key), key, isFull);
  const day = week.find(d => d.key === key);
  const next = ROUTINES.find(r => r.id === (day.status === 'planned' ? day.routineId : nextRoutine(db)));
  const status = { done: 'Gjennomført i dag. Neste:', partial: 'Delvis gjennomført. Neste:', skipped: 'Hoppet over i dag. Neste:',
    optional: 'Mobilitetsdag. Neste hovedøkt:', rest: 'Hviledag. Neste økt:' }[day.status];
  const running = act() && act().session.routineSnapshot;
  const shown = running ? ROUTINES.find(r => r.id === act().session.routineId) : next;
  const name = running ? running.name : next.name;
  const date = fmtDate(now);
  const dots = div('dots', ...week.map(d => el('i', {
    className: d.status === 'done' || d.status === 'partial' ? 'done' : d.key === key ? 'now' : '' })));
  dots.ariaLabel = 'Denne uken: ' + week.filter(d => d.status === 'done' || d.status === 'partial').length + ' dager trent';
  dots.role = 'img';
  return [
    div('hero',
      div('muted', date[0].toUpperCase() + date.slice(1)),
      !running && status && div('muted status-line', status),
      el('h1', { textContent: name, className: 'giant' + (name.length > 7 ? ' long' : '') }),
      div('muted', shown.subtitle + ' · ' + shown.estimatedMinutes + ' min'),
      !running && btn('Bytt økt', chooseSheet, 'link')),
    div('middle', div('figure cover', picture(COVER[shown.id] + (shown.id === 'm' ? '-end' : '-start')))),
    dots,
    running ? btn('Fortsett', () => { view = 'session'; render(); }, 'go')
      : btn('Start', () => startSession(next.id), 'go', 'Start ' + next.name)
  ];
}

function chooseSheet() {
  const sheet = document.getElementById('sheet');
  const start = (id, short) => () => { sheet.close(); startSession(id, short); };
  sheet.replaceChildren(
    el('h3', { textContent: 'Velg økt', tabIndex: -1, autofocus: true }),
    div('three', ...ROUTINES.filter(r => !r.optional).map(r => btn(r.name, start(r.id)))),
    div('muted', 'Mobilitet. Velg den korte hvis du er sliten eller støl.'),
    div('two', btn('Komplett', start('m')), btn('Kun mobilitet', start('m', true))),
    btn('Lukk', () => sheet.close(), 'link'));
  sheet.showModal();
}

function head(title) {
  return div('top',
    btn('✕', () => { view = 'today'; render(); }, 'plain', 'Til forsiden'),
    div('muted', title),
    btn('⋯', openSheet, 'plain', 'Flere valg'));
}
function progress(done, total) {
  const bar = el('i');
  bar.style.width = done / total * 100 + '%';
  return div('progress', bar);
}
function adjust(less, more, lessText, moreText, what) {
  return div('adjust', btn(lessText, less, 'circle', 'Mindre ' + what), btn(moreText, more, 'circle', 'Mer ' + what));
}

function session() {
  const a = act();
  if (a.rest && a.rest.end <= Date.now()) a.rest = null;
  const all = steps(), step = all[a.pos], name = a.session.routineSnapshot.name;
  if (!step) return summary();
  const e = step.e, d = a.draft;

  if (a.rest) {
    const left = Math.ceil((a.rest.end - Date.now()) / 1000);
    const circle = breath((a.rest.end - Date.now()) / 1000 / a.rest.total, clock(left), 'av ' + a.rest.total + ' s');
    circle.dataset.timer = '';
    return [
      head('Pause'), progress(a.pos, all.length),
      div('title', el('h2', { textContent: 'Pust ut' }), div('muted', a.rest.after + ' lagret')),
      div('middle', circle),
      div('next', figure(e, true), div('', div('muted', 'Neste'), el('b', { textContent: e.displayName }), div('muted', targetText(e)))),
      adjust(() => addRest(-10), () => addRest(10), '−10', '+10', 'pause'),
      btn('Videre', endRest, 'go')
    ];
  }

  const where = step.circuit
    ? `${name} · runde ${step.roundIndex + 1} av ${step.rounds}`
    : `${name} · sett ${step.setIndex + 1} av ${e.sets}`;
  const prev = previous(e.id, step.setIndex);
  const last = !prev ? 'Første gang' : 'Sist ' + (e.trackingType === 'duration' ? prev.actualDurationSeconds + ' s' : prev.actualReps) + (prev.resistance ? ' · ' + prev.resistance : '');
  const parts = [
    head(where), progress(a.pos, all.length),
    div('title',
      el('h2', { textContent: e.displayName }),
      div('muted', last + ' · mål ' + targetText(e) + (e.targetOrigin === 'suggested' ? ' (forslag)' : '')),
      e.instructions && div('note', e.instructions))
  ];
  const art = figure(e);
  const isTime = e.trackingType === 'duration';
  const side = isTime && sideMode(e) === 'per_side' ? (d.side ? 'side 2 av 2' : 'side 1 av 2') : null;
  const left = a.work ? Math.max(0, Math.ceil((a.work.end - Date.now()) / 1000)) : e.durationSeconds;
  const count = div(isTime ? 'count time' : 'count', el('span', { className: 'big', textContent: isTime ? clock(left) : d.reps }),
    el('span', { className: 'unit', textContent: isTime ? side || 'tid' : 'repetisjoner' }));
  if (a.work) {
    count.dataset.timer = '';
    count.append(div('workbar', el('i')));
    setLeft(count, (a.work.end - Date.now()) / 1000 / a.work.total);
  }
  parts.push(div('middle', art, count));
  if (sideMode(e) === 'unclear') parts.push(btn('Per side eller totalt? Velg', openSheet, 'link'));
  if (e.equipment === 'band') parts.push(btn('Strikk: ' + (d.resistance || 'ikke valgt'), openSheet, 'link'));
  if (isTime) {
    parts.push(a.work ? btn('Ferdig nå', () => endWork(false), 'go') : btn('Start ' + e.durationSeconds + ' s', startWork, 'go'));
  } else {
    const change = n => () => { d.reps = Math.max(0, d.reps + n); save(); render(); };
    parts.push(adjust(change(-1), change(1), '−', '+', 'repetisjoner'),
      btn('Ferdig', () => { beepReady(); completeStep('done'); }, 'go'));
  }
  return parts;
}

function summary() {
  const s = act().session;
  if (!s.endTime) { s.endTime = Date.now(); save(); }
  const done = s.setLogs.filter(l => l.status === 'done').length;
  const total = steps().length;
  const name = s.routineSnapshot.name;
  const [title, sub] = !done ? ['Avsluttet', 'Ingen sett registrert']
    : done < total ? ['Bra jobbet', name + ' · ' + (total - done) + ' sett ikke gjort']
    : ['Sterkt jobba', name + ' er fullført'];
  return [
    div('hero', el('h2', { textContent: title }), div('muted', sub)),
    div('middle',
      done > 0 && div('figure victory', picture('seier')),
      div('count',
        el('span', { className: 'big', textContent: Math.max(1, Math.round((s.endTime - s.startTime) / 60000)) }),
        el('span', { className: 'unit', textContent: 'minutter · ' + (done < total ? done + ' av ' + total : done) + ' sett' }))),
    btn(done ? 'Lagre økten' : 'Lukk uten å lagre', saveSession, 'go'),
    s.setLogs.length > 0 && btn('Angre siste sett', () => { s.endTime = null; undo(); }, 'link')
  ];
}

// ---------- Flere valg ----------
function openSheet() {
  const a = act(), step = steps()[a.pos], sheet = document.getElementById('sheet');
  const close = () => { sheet.close(); render(); };
  const choice = (options, current, set) => div('three', ...options.map(([v, t]) =>
    btn(t, () => { set(current === v ? null : v); save(); close(); openSheet(); }, 'pill ' + (current === v ? 'go' : 'out'))));
  const parts = [];
  if (step) {
    const e = step.e, d = a.draft;
    parts.push(el('h3', { textContent: e.displayName }));
    if (e.equipment === 'band')
      parts.push(div('muted', 'Strikk'), choice([['Lett', 'Lett'], ['Middels', 'Middels'], ['Tung', 'Tung']], d.resistance, v => { d.resistance = v; }));
    if (e.sideMode === 'unclear')
      parts.push(div('muted', 'Målet gjelder (huskes for øvelsen)'), choice([['per_side', 'Per side'], ['total', 'Totalt']], db.settings.sideMode[e.id], v => { db.settings.sideMode[e.id] = v; }));
    parts.push(div('muted', 'Reps igjen i tanken (valgfritt)'), choice([[0, '0'], [1, '1–2'], [3, '3+']], d.rir, v => { d.rir = v; }));
    parts.push(el('textarea', { placeholder: 'Notat til settet', ariaLabel: 'Notat til settet', rows: 2, value: d.notes, oninput: ev => { d.notes = ev.target.value; save(); } }));
    parts.push(btn('Hopp over settet', () => { sheet.close(); completeStep('skipped'); }));
  }
  if (a.session.setLogs.length) parts.push(btn('Angre forrige sett', () => { sheet.close(); undo(); }));
  if (step) parts.push(btn('Avslutt økten nå', () => { sheet.close(); a.pos = steps().length; a.rest = a.work = null; save(); render(); }));
  parts.push(btn('Forkast økten', () => { sheet.close(); discard(); }, 'link danger'), btn('Lukk', close, 'pill go'));
  sheet.replaceChildren(...parts);
  if (!sheet.open) sheet.showModal();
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

function tabs() {
  const tab = (id, text) => btn(text, () => { view = id; weekOffset = 0; render(); window.scrollTo(0, 0); }, view === id ? 'on' : '');
  return el('nav', { className: 'tabs' }, tab('today', 'I dag'), tab('calendar', 'Kalender'), tab('history', 'Historikk'));
}

function render() {
  const inSession = view === 'session' && act();
  let parts = inSession ? session() : view === 'calendar' ? calendar() : view === 'history' ? historyView() : today();
  if (!inSession && view !== 'today' && act())
    parts.splice(1, 0, btn('Fortsett ' + act().session.routineSnapshot.name, () => { view = 'session'; render(); }, 'pill go'));
  if (!inSession) parts.push(tabs());
  document.getElementById('view').replaceChildren(...parts.filter(Boolean));
  const resting = !!(inSession && act() && act().rest);
  document.body.classList.toggle('rest', resting);
  document.querySelector('meta[name="theme-color"]').content = resting ? '#3a2d2c' : '#242a26';
  keepAwake(!!inSession);
}

ticker = setInterval(tick, 200);
requestAnimationFrame(animate);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { tick(); if (view === 'session') keepAwake(true); } });
render();
if (navigator.serviceWorker) navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
