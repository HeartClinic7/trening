const KEY = 'trening-v1';
const R = 102, C = 2 * Math.PI * R;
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

// ---------- Ring ----------
function ring(frac, big, small) {
  const box = div('ring out');
  const ticks = [0, 90, 180, 270].map(a => `<line class="tick" x1="${116 + 80}" y1="116" x2="${116 + 87}" y2="116" transform="rotate(${a} 116 116)"/>`).join('');
  box.innerHTML = `<div class="well in"></div><svg viewBox="0 0 232 232" aria-hidden="true"><defs><linearGradient id="glow" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff9a6a"/><stop offset="1" stop-color="#ff5f2e"/></linearGradient></defs>
  ${ticks}<circle cx="116" cy="116" r="${R}" class="track"/><circle cx="116" cy="116" r="${R}" class="bar"/><circle cx="${116 + R}" cy="116" r="7" class="head"/></svg>
  <div class="dome out"><span class="big"></span><span class="small"></span></div>`;
  box.querySelector('.big').textContent = big;
  box.querySelector('.small').textContent = small;
  setRing(box, frac);
  return box;
}
function setRing(box, frac) {
  const f = Math.max(0, Math.min(1, frac));
  const bar = box.querySelector('.bar'), dot = box.querySelector('.head');
  bar.style.strokeDasharray = f * C + ' ' + C;
  bar.style.opacity = dot.style.opacity = f ? 1 : 0;
  dot.setAttribute('transform', 'rotate(' + f * 360 + ' 116 116)');
}
// Buen tegnes for hver skjermoppdatering, så nedtellingen glir jevnt
function animate() {
  const a = act(), t = a && (a.rest || a.work);
  const box = t && document.querySelector('.ring');
  if (box) setRing(box, (t.end - Date.now()) / 1000 / t.total);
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
  const big = document.querySelector('.ring .big');
  if (big) big.textContent = clock(left);
}

// ---------- Skjermer ----------
function today() {
  const now = new Date(), key = dayKey(now);
  const day = weekDays(db, key, key, isFull)[0];
  const next = ROUTINES.find(r => r.id === (day.status === 'planned' ? day.routineId : nextRoutine(db)));
  const status = { planned: 'Planlagt i dag', done: 'Gjennomført i dag. Neste hovedøkt', partial: 'Delvis gjennomført i dag. Neste hovedøkt',
    skipped: 'Hoppet over i dag. Neste hovedøkt', optional: 'I dag: mobilitet, hvis du vil. Neste hovedøkt', rest: 'I dag: hvile. Neste hovedøkt' }[day.status];
  const last = db.history[0];
  return [
    div('', el('h1', { textContent: 'I dag' }), div('muted', fmtDate(now))),
    div('card out',
      div('muted', status),
      el('h2', { textContent: next.name }),
      div('muted', next.subtitle + ' · ca. ' + next.estimatedMinutes + ' min'),
      btn('Start ' + next.name, () => startSession(next.id), 'pill go')),
    div('card out',
      el('h3', { textContent: 'Mobilitet' }),
      div('muted', 'Valgfri. Velg den korte hvis du er sliten eller støl.'),
      div('two', btn('Komplett', () => startSession('m')), btn('Kun mobilitet', () => startSession('m', true)))),
    div('card in',
      div('muted', 'Velg en annen økt'),
      div('three', ...ROUTINES.filter(r => !r.optional).map(r => btn(r.name, () => startSession(r.id))))),
    last && div('muted center', 'Sist: ' + last.routineSnapshot.name + ', ' + fmtDate(last.date))
  ];
}

function head(title, sub) {
  return div('top',
    btn('‹', () => { view = 'today'; render(); }, 'round out', 'Til forsiden'),
    div('center', div('', title), div('muted', sub)),
    btn('⋯', openSheet, 'round out', 'Flere valg'));
}
function dots(done, total) {
  return div('dots', ...Array.from({ length: total }, (_, i) => el('i', { className: i < done ? 'on' : '' })));
}
function nextCard(step) {
  return div('card in row', div('', div('muted', 'Neste'), step ? step.e.displayName : 'Ferdig'), div('muted', step ? targetText(step.e) : ''));
}
function stepper(label, value, change) {
  return div('step in', btn('−', () => change(-1), 'round out', 'Mindre ' + label), el('b', { textContent: value }), btn('+', () => change(1), 'round out', 'Mer ' + label));
}

function session() {
  const a = act();
  if (a.rest && a.rest.end <= Date.now()) a.rest = null;
  const all = steps(), step = all[a.pos], name = a.session.routineSnapshot.name;
  if (!step) return summary();
  const e = step.e, d = a.draft;
  const where = step.circuit
    ? `Runde ${step.roundIndex + 1} av ${step.rounds} · øvelse ${step.pos + 1} av ${step.count}`
    : `Øvelse ${step.pos + 1} av ${step.count} · sett ${step.setIndex + 1} av ${e.sets}`;

  if (a.rest) {
    const left = Math.ceil((a.rest.end - Date.now()) / 1000);
    return [
      head(name, 'Pause'), dots(a.pos, all.length),
      div('panel out',
        div('center', el('h2', { textContent: 'Pust ut' }), div('muted', a.rest.after + ' lagret')),
        ring((a.rest.end - Date.now()) / 1000 / a.rest.total, clock(left), 'av ' + a.rest.total + ' s'),
        div('two', btn('−10 s', () => addRest(-10)), btn('+10 s', () => addRest(10)))),
      div('spring'), nextCard(step),
      btn('Hopp over pausen', endRest, 'pill go')
    ];
  }

  const prev = previous(e.id, step.setIndex);
  const prevText = !prev ? 'Første gang' : 'Sist: ' + (e.trackingType === 'duration' ? prev.actualDurationSeconds + ' s' : prev.actualReps + ' reps') + (prev.resistance ? ' · ' + prev.resistance : '');
  const parts = [
    head(name, where), dots(a.pos, all.length),
    div('center',
      el('h2', { textContent: e.displayName }),
      div('muted', prevText),
      e.instructions && div('note', e.instructions))
  ];
  if (e.trackingType === 'duration') {
    const side = sideMode(e) === 'per_side' ? (d.side ? ' · side 2 av 2' : ' · side 1 av 2') : '';
    const left = a.work ? Math.max(0, Math.ceil((a.work.end - Date.now()) / 1000)) : e.durationSeconds;
    const f = a.work ? (a.work.end - Date.now()) / 1000 / a.work.total : 1;
    parts.push(ring(f, clock(left), 'mål ' + e.durationSeconds + ' s' + side));
  } else {
    const f = d.reps / e.repMax;
    parts.push(ring(f, d.reps, 'mål ' + targetText(e)),
      stepper('repetisjoner', d.reps + ' reps', n => { d.reps = Math.max(0, d.reps + n); save(); render(); }));
  }
  if (e.targetOrigin === 'suggested') parts.push(div('muted center', 'Målet er et forslag'));
  if (sideMode(e) === 'unclear') parts.push(btn('Per side eller totalt? Velg', openSheet, 'link'));
  if (e.equipment === 'band') parts.push(btn('Strikk: ' + (d.resistance || 'ikke valgt'), openSheet, 'link'));
  parts.push(div('panel out', ...parts.splice(2).filter(Boolean)));
  parts.push(div('spring'), nextCard(all[a.pos + 1]));
  if (e.trackingType === 'duration')
    parts.push(a.work ? btn('Ferdig nå', () => endWork(false), 'pill go') : btn('Start ' + e.durationSeconds + ' s', startWork, 'pill go'));
  else
    parts.push(btn('Ferdig med settet', () => { beepReady(); completeStep('done'); }, 'pill go'));
  return parts;
}

function summary() {
  const s = act().session;
  if (!s.endTime) { s.endTime = Date.now(); save(); }
  const done = s.setLogs.filter(l => l.status === 'done').length;
  const total = steps().length;
  return [
    div('center', el('h1', { textContent: 'Ferdig!' }), div('muted', s.routineSnapshot.name)),
    div('two',
      div('card out center', div('stat', clock(Math.round((s.endTime - s.startTime) / 1000))), div('muted', 'varighet')),
      div('card out center', div('stat', done + '/' + total), div('muted', 'sett fullført'))),
    total > done && div('muted center', (total - done) + ' sett hoppet over eller ikke gjort'),
    div('spring'),
    btn(done ? 'Lagre økten' : 'Lukk uten å lagre', saveSession, 'pill go'),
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
  const tab = (id, text) => btn(text, () => { view = id; weekOffset = 0; render(); window.scrollTo(0, 0); }, view === id ? 'out' : '');
  return el('nav', { className: 'tabs in' }, tab('today', 'I dag'), tab('calendar', 'Kalender'), tab('history', 'Historikk'));
}

function render() {
  const inSession = view === 'session' && act();
  let parts = inSession ? session() : view === 'calendar' ? calendar() : view === 'history' ? historyView() : today();
  if (!inSession && act())
    parts.splice(1, 0, btn('Fortsett ' + act().session.routineSnapshot.name, () => { view = 'session'; render(); }, 'pill go'));
  if (!inSession) parts.push(tabs());
  document.getElementById('view').replaceChildren(...parts.filter(Boolean));
  keepAwake(!!inSession);
}

ticker = setInterval(tick, 200);
requestAnimationFrame(animate);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { tick(); if (view === 'session') keepAwake(true); } });
render();
if (navigator.serviceWorker) navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
