let weekOffset = 0;
const STATUS = { planned: 'Planlagt', done: 'Gjennomført', partial: 'Delvis', postponed: 'Utsatt', skipped: 'Hoppet over', rest: '', optional: 'Valgfri', empty: '' };
const DAYS = ['man', 'tir', 'ons', 'tor', 'fre', 'lør', 'søn'];
const routineName = id => ROUTINES.find(r => r.id === id).name;
const isFull = s => s.setLogs.filter(l => l.status === 'done').length >= buildSteps(s.routineSnapshot).length;

function dayTitle(d) {
  if (d.routineId) return routineName(d.routineId) + (d.mobility ? ' + mobilitet' : '');
  return { postponed: 'Hovedøkt', rest: 'Hvile', optional: 'Mobilitet', empty: '–' }[d.status];
}
function isoWeek(k) {
  const thursday = fromKey(addDays(mondayOf(k), 3));
  return 1 + Math.floor((thursday - new Date(thursday.getFullYear(), 0, 1)) / 864e5 / 7);
}

function calendar() {
  const todayKey = dayKey(new Date());
  const monday = addDays(mondayOf(todayKey), weekOffset * 7);
  const days = weekDays(db, monday, todayKey, isFull);
  const fmt = k => fromKey(k).toLocaleDateString('nb-NO', { day: 'numeric', month: 'short' });
  const move = n => { weekOffset = n; render(); };
  return [
    div('top',
      btn('‹', () => move(weekOffset - 1), 'round out', 'Forrige uke'),
      div('center', el('h2', { textContent: 'Uke ' + isoWeek(monday) }), div('muted', fmt(monday) + ' – ' + fmt(addDays(monday, 6)))),
      btn('›', () => move(weekOffset + 1), 'round out', 'Neste uke')),
    ...days.map((d, i) => {
      const row = el('button', { type: 'button', className: 'day ' + (d.key === todayKey ? 'today ' : '') + d.status, onclick: () => daySheet(d, todayKey) },
        div('date ' + (d.key === todayKey ? 'go-dot' : 'in'), el('b', { textContent: fromKey(d.key).getDate() }), el('span', { textContent: DAYS[i] })),
        div('grow', el('b', { textContent: dayTitle(d) })),
        div('status', STATUS[d.status]));
      if (d.status !== 'rest' && d.status !== 'empty') row.classList.add('out');
      return row;
    }),
    weekOffset !== 0 && btn('Til denne uken', () => move(0), 'link')
  ];
}

function daySheet(d, todayKey) {
  const sheet = document.getElementById('sheet');
  const close = () => { sheet.close(); render(); };
  const title = fromKey(d.key).toLocaleDateString('nb-NO', { weekday: 'long', day: 'numeric', month: 'long' });
  const parts = [el('h3', { textContent: title[0].toUpperCase() + title.slice(1) })];
  const done = sessionsOn(db, d.key);
  done.forEach(s => parts.push(div('muted', s.routineSnapshot.name + ': ' + s.setLogs.filter(l => l.status === 'done').length + ' av ' + buildSteps(s.routineSnapshot).length + ' sett')));

  if (d.key < todayKey) {
    if (!done.length) parts.push(div('muted', d.status === 'postponed' ? 'Økten ble ikke tatt. Den står fortsatt for tur.' : d.status === 'skipped' ? 'Hoppet over.' : 'Ingen registrert trening.'));
  } else {
    const type = typeOf(db, d.key), index = weekday(d.key);
    const options = [['main', 'Hovedøkt'], ['m', 'Mobilitet'], ['rest', 'Hvile']];
    const pick = set => div('three', ...options.map(([v, t]) =>
      btn(t, () => { set(v); save(); close(); }, 'pill ' + (type === v ? 'go' : 'out'))));
    parts.push(div('muted', 'Bare denne dagen'), pick(v => {
      db.settings.overrides[d.key] = v;
      if (v === 'main' && crowded(db, d.key)) alert('Dette gir hovedøkter to dager på rad. Du bestemmer.');
    }));
    parts.push(div('muted', 'Hver ' + ['mandag', 'tirsdag', 'onsdag', 'torsdag', 'fredag', 'lørdag', 'søndag'][index]), pick(v => {
      delete db.settings.overrides[d.key];
      setWeekday(db, index, v, todayKey);
    }));
    if (d.status === 'planned')
      parts.push(btn('Hopp over ' + routineName(d.routineId), () => {
        db.skips.push({ date: d.key, routineId: d.routineId, time: Date.now() });
        save(); close();
      }));
    const skip = db.skips.findIndex(s => s.date === d.key);
    if (skip >= 0) parts.push(btn('Angre «hoppet over»', () => { db.skips.splice(skip, 1); save(); close(); }));
    if (d.key === todayKey && d.status === 'planned')
      parts.push(btn('Start ' + routineName(d.routineId), () => { sheet.close(); startSession(d.routineId); }, 'pill go'));
  }
  parts.push(btn('Lukk', close, 'link'));
  sheet.replaceChildren(...parts);
  if (!sheet.open) sheet.showModal();
}
