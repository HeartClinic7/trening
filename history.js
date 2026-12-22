let historyMode = 'sessions';
const exercisesOf = snapshot => snapshot.blocks.flatMap(b => b.exercises);
const unit = e => e.trackingType === 'duration' ? 's' : 'reps';
const amount = l => l.actualReps !== null ? l.actualReps : l.actualDurationSeconds;
const shortDate = d => new Date(d).toLocaleDateString('nb-NO', { day: 'numeric', month: 'short' });

// Gjennomførte sett per økt for én øvelse, nyeste først. Målet hentes fra økten slik den var.
function exerciseRuns(history, id) {
  return history.map(s => {
    const logs = s.setLogs.filter(l => l.exerciseId === id && l.status === 'done');
    const e = exercisesOf(s.routineSnapshot).find(x => x.id === id);
    return logs.length && e ? { date: s.date, e, logs, total: logs.reduce((n, l) => n + amount(l), 0) } : null;
  }).filter(Boolean);
}
// Forslag bare når alle planlagte sett nådde øvre grense i et intervall, med noe å gå på
function readyToProgress(run) {
  const { e, logs } = run;
  return e.trackingType === 'reps' && e.repMax > e.repMin && logs.length >= e.sets && logs.every(l => l.actualReps >= e.repMax && l.rir !== 0);
}
function weeklyTotals(runs) {
  const weeks = new Map();
  for (const r of runs) {
    const k = mondayOf(dayKey(r.date));
    weeks.set(k, (weeks.get(k) || 0) + r.total);
  }
  return [...weeks].sort().slice(-8);
}
function validBackup(d) {
  const okSession = s => s && typeof s.routineId === 'string' && typeof s.date === 'string' && typeof s.startTime === 'number' &&
    s.routineSnapshot && typeof s.routineSnapshot.name === 'string' && Array.isArray(s.setLogs) && s.setLogs.every(l => l && typeof l.exerciseId === 'string') &&
    Array.isArray(s.routineSnapshot.blocks) && s.routineSnapshot.blocks.every(b => b && Array.isArray(b.exercises));
  return !!d && Array.isArray(d.history) && d.history.every(okSession) && (!d.active || okSession(d.active.session)) &&
    (d.skips === undefined || Array.isArray(d.skips));
}

function openDialog(parts) {
  const sheet = document.getElementById('sheet');
  parts.push(btn('Lukk', () => sheet.close(), 'link'));
  sheet.replaceChildren(...parts);
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
const setText = (e, l) => amount(l) + ' ' + unit(e) + (l.side === 'both' ? ' per side' : '') +
  (l.resistance ? ' · ' + l.resistance : '') + (l.rir !== null ? ' · ' + ['0', '1–2', '', '3+'][l.rir] + ' i reserve' : '');

function sessionSheet(s) {
  const all = exercisesOf(s.routineSnapshot);
  const parts = [
    el('h3', { textContent: s.routineSnapshot.name + ' · ' + fmtDate(s.date) }),
    div('muted', clock(Math.round((s.endTime - s.startTime) / 1000)) + ' · ' + s.setLogs.filter(l => l.status === 'done').length + ' av ' + buildSteps(s.routineSnapshot).length + ' sett')
  ];
  for (const e of all) {
    const logs = s.setLogs.filter(l => l.exerciseId === e.id);
    if (!logs.length) continue;
    parts.push(div('entry', el('b', { textContent: e.displayName }), div('muted', 'Mål: ' + targetText(e)),
      ...logs.map((l, i) => div('', (i + 1) + '. ' + (l.status === 'done' ? setText(e, l) : 'hoppet over') + (l.notes ? ' – ' + l.notes : '')))));
  }
  parts.push(btn('Slett økten', () => {
    if (!confirm('Slette denne økten permanent?')) return;
    db.history = db.history.filter(x => x !== s);
    save(); document.getElementById('sheet').close(); render();
  }, 'link danger'));
  openDialog(parts);
}

function bars(points, label) {
  const max = Math.max(...points.map(p => p[1]), 1);
  return div('bars in', ...points.map(([date, value]) => {
    const bar = el('i');
    bar.style.height = Math.max(4, value / max * 90) + 'px';
    return div('bar-col', el('span', { textContent: value }), bar, el('small', { textContent: shortDate(label(date)) }));
  }));
}
function exerciseSheet(id) {
  const runs = exerciseRuns(db.history, id), e = runs[0].e;
  openDialog([
    el('h3', { textContent: e.displayName }),
    readyToProgress(runs[0]) && div('note', 'Du nådde ' + e.repMax + ' reps i alle sett sist. Vurder mer motstand eller en vanskeligere variant.'),
    div('muted', 'Per økt, totalt antall ' + unit(e)),
    bars(runs.slice(0, 8).reverse().map(r => [r.date, r.total]), d => d),
    div('muted', 'Per uke (merket med mandagen)'),
    bars(weeklyTotals(runs), fromKey),
    ...runs.slice(0, 10).map(r => div('entry', el('b', { textContent: shortDate(r.date) }),
      div('muted', 'Mål: ' + r.e.sets + ' × ' + targetText(r.e)), div('', r.logs.map(l => setText(r.e, l)).join(', '))))
  ].filter(Boolean));
}

function listRow(title, sub, onclick) {
  return el('button', { type: 'button', className: 'day', onclick }, div('grow', el('b', { textContent: title }), div('muted', sub)), div('status', '›'));
}
function restore(event) {
  const file = event.target.files[0];
  if (!file) return;
  file.text().then(text => {
    const d = JSON.parse(text);
    if (!validBackup(d)) throw new Error('ugyldig');
    if (!confirm('Erstatte alt på denne enheten med ' + d.history.length + ' økter fra filen?')) return;
    db = prepare(d, dayKey(new Date()));
    save(); render();
  }).catch(() => alert('Filen er ikke en gyldig sikkerhetskopi.'));
}

function historyView() {
  const thisWeek = mondayOf(dayKey(new Date()));
  const week = db.history.filter(s => mondayOf(dayKey(s.date)) === thisWeek);
  const sets = week.reduce((n, s) => n + s.setLogs.filter(l => l.status === 'done').length, 0);
  const mode = (id, text) => btn(text, () => { historyMode = id; render(); }, 'pill ' + (historyMode === id ? 'go small-go' : 'out'));
  let list;
  if (historyMode === 'sessions') {
    list = db.history.map(s => listRow(s.routineSnapshot.name, fmtDate(s.date) + ' · ' + s.setLogs.filter(l => l.status === 'done').length + ' sett', () => sessionSheet(s)));
  } else {
    const ids = [...new Set(db.history.flatMap(s => s.setLogs.filter(l => l.status === 'done').map(l => l.exerciseId)))];
    list = ids.map(id => {
      const runs = exerciseRuns(db.history, id);
      return runs.length && listRow(runs[0].e.displayName, 'Sist ' + shortDate(runs[0].date) + ': ' + runs[0].total + ' ' + unit(runs[0].e) + (readyToProgress(runs[0]) ? ' · klar for mer' : ''), () => exerciseSheet(id));
    }).filter(Boolean);
  }
  const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: restore });
  return [
    div('center', el('h2', { textContent: 'Historikk' }), div('muted', 'Denne uken: ' + week.length + (week.length === 1 ? ' økt, ' : ' økter, ') + sets + ' sett')),
    div('two', mode('sessions', 'Økter'), mode('exercises', 'Øvelser')),
    ...(list.length ? list : [div('muted center empty-note', 'Ingen lagrede økter ennå.')]),
    div('muted center', 'Alt lagres kun på denne enheten.'),
    db.history.length > 0 && btn('Eksporter sikkerhetskopi', exportData),
    el('label', { className: 'pill out file' }, 'Gjenopprett fra fil', file)
  ];
}

if (typeof module !== 'undefined') module.exports = { exerciseRuns, readyToProgress, weeklyTotals, validBackup };
