let monthOffset = 0, selectedDay = null;
const STATUS = { planned: 'Planlagt', done: 'Gjennomført', partial: 'Delvis', postponed: 'Utsatt', skipped: 'Hoppet over', rest: '', optional: 'Valgfri', empty: '' };
const routineName = id => ROUTINES.find(r => r.id === id).name;
const isFull = s => s.setLogs.filter(l => l.status === 'done').length >= buildSteps(s.routineSnapshot).length;

function dayTitle(d) {
  if (d.routineId) return routineName(d.routineId) + (d.mobility ? ' + mobilitet' : '');
  return { postponed: 'Hovedøkt', rest: 'Hvile', optional: 'Mobilitet', empty: '–' }[d.status];
}
// Hele måneden, hentet uke for uke fra planlogikken
function monthDays(first, todayKey) {
  const month = first.slice(0, 7), days = [];
  for (let monday = mondayOf(first); monday.slice(0, 7) <= month; monday = addDays(monday, 7))
    days.push(...weekDays(db, monday, todayKey, isFull).filter(d => d.key.startsWith(month)));
  return days;
}
function calendar() {
  const todayKey = dayKey(new Date()), now = fromKey(todayKey);
  const first = dayKey(new Date(now.getFullYear(), now.getMonth() + monthOffset, 1, 12));
  const days = monthDays(first, todayKey);
  if (!selectedDay || !selectedDay.startsWith(first.slice(0, 7))) selectedDay = monthOffset === 0 ? todayKey : first;
  const move = n => () => { monthOffset += n; selectedDay = null; render(); };
  const cells = [...'MTOTFLS'].map(x => el('small', { textContent: x }));
  for (let i = 0; i < weekday(first); i++) cells.push(el('span'));
  for (const d of days) {
    const done = d.status === 'done' || d.status === 'partial';
    const mark = done || d.status === 'planned' ? (d.routineId === 'm' ? 'M' : d.routineId.toUpperCase())
      : { optional: d.key >= todayKey ? '•' : '', skipped: '×', postponed: '–' }[d.status] || '';
    const cell = el('button', { type: 'button', onclick: () => { selectedDay = d.key; render(); },
      className: ['day', done && 'done', d.status === 'partial' && 'partial', !mark && 'off', d.key === todayKey && 'now', d.key === selectedDay && 'sel'].filter(Boolean).join(' ') },
      el('span', { textContent: fromKey(d.key).getDate() }), el('b', { textContent: mark }));
    cell.ariaLabel = fromKey(d.key).toLocaleDateString('nb-NO', { day: 'numeric', month: 'long' }) + ': ' + (STATUS[d.status] || dayTitle(d));
    cells.push(cell);
  }
  const month = fromKey(first);
  return { tone: 'work', parts: [
    bar(icon('‹', move(-1), 'Forrige måned'), el('h1', { textContent: month.toLocaleDateString('nb-NO', { month: 'long' }).toUpperCase() }), icon('›', move(1), 'Neste måned')),
    div('muted center', String(month.getFullYear())),
    div('month slide', ...cells),
    dayDetail(days.find(d => d.key === selectedDay), todayKey)
  ] };
}
function dayDetail(d, todayKey) {
  const date = fromKey(d.key).toLocaleDateString('nb-NO', { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase();
  const done = sessionsOn(db, d.key);
  const links = done.map(s => btn('SE ' + s.routineSnapshot.name.toUpperCase(), () => sessionSheet(s), 'quiet'));
  let choice = null;
  if (d.key >= todayKey) {
    const type = typeOf(db, d.key);
    if (!done.length) choice = div('choice', ...Object.entries(TYPES).map(([v, t]) => btn(t.toUpperCase(), () => {
      db.settings.overrides[d.key] = v;
      if (v === 'main' && crowded(db, d.key)) alert('Dette gir hovedøkter to dager på rad. Du bestemmer.');
      save(); render();
    }, v === type ? 'sel' : '')));
    if (d.status === 'planned')
      links.push(btn('HOPP OVER', () => { db.skips.push({ date: d.key, routineId: d.routineId, time: Date.now() }); save(); render(); }, 'quiet'));
    const skip = db.skips.findIndex(s => s.date === d.key);
    if (skip >= 0) links.push(btn('ANGRE HOPPET OVER', () => { db.skips.splice(skip, 1); save(); render(); }, 'quiet'));
  }
  const status = STATUS[d.status];
  return div('detail info',
    div('', el('h2', { textContent: dayTitle(d) }), el('p', { textContent: date + (status ? ' · ' + status.toUpperCase() : '') })),
    choice, links.length > 0 && div('links', ...links));
}
