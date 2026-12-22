// Planlogikk uten skjermkode, så den kan testes for seg.
// En dag er 'main' (hovedøkt), 'm' (mobilitet) eller 'rest'. Hvilken hovedøkt det blir,
// følger rekkefølgen A → B → C, så en uteblitt økt flyttes til neste hovedøktdag.
const DEFAULT_WEEK = ['main', 'm', 'main', 'rest', 'main', 'm', 'rest']; // mandag først
const ORDER = ['a', 'b', 'c'];
const pad = n => String(n).padStart(2, '0');
const dayKey = d => { d = new Date(d); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return dayKey(d); };
const weekday = k => (fromKey(k).getDay() + 6) % 7;
const mondayOf = k => addDays(k, -weekday(k));

function prepare(db, todayKey) {
  const s = db.settings = db.settings || {};
  s.sideMode = s.sideMode || {};
  s.week = s.week || [...DEFAULT_WEEK];
  s.overrides = s.overrides || {};
  s.since = s.since || todayKey;
  db.skips = db.skips || [];
  return db;
}
const typeOf = (db, k) => db.settings.overrides[k] || db.settings.week[weekday(k)];

// Siste gjennomførte eller bevisst hoppede hovedøkt bestemmer hva som står for tur
function nextRoutine(db) {
  const events = [
    ...db.history.filter(s => s.routineId !== 'm').map(s => ({ time: s.startTime, id: s.routineId })),
    ...db.skips.map(s => ({ time: s.time, id: s.routineId }))
  ].sort((a, b) => b.time - a.time);
  return events.length ? ORDER[(ORDER.indexOf(events[0].id) + 1) % 3] : 'a';
}

function sessionsOn(db, k) { return db.history.filter(s => dayKey(s.date) === k); }

// Status for hver dag fra «from» til og med «from + 6»
function weekDays(db, from, todayKey, isFull) {
  let next = nextRoutine(db);
  const end = addDays(from, 6);
  const out = [];
  for (let k = from < todayKey ? from : todayKey; k <= end; k = addDays(k, 1)) {
    const type = typeOf(db, k);
    const done = sessionsOn(db, k);
    const main = done.find(s => s.routineId !== 'm');
    const skip = db.skips.find(s => s.date === k);
    let day;
    if (main) day = { status: isFull(main) ? 'done' : 'partial', routineId: main.routineId };
    else if (skip) day = { status: 'skipped', routineId: skip.routineId };
    else if (k < todayKey) {
      if (done.length) day = { status: isFull(done[0]) ? 'done' : 'partial', routineId: 'm' };
      else if (type === 'main' && k >= db.settings.since) day = { status: 'postponed' };
      else day = { status: type === 'm' ? 'optional' : type === 'rest' ? 'rest' : 'empty' };
    } else if (type === 'main') {
      day = { status: 'planned', routineId: next };
      next = ORDER[(ORDER.indexOf(next) + 1) % 3];
    } else if (done.length) day = { status: isFull(done[0]) ? 'done' : 'partial', routineId: 'm' };
    else day = { status: type === 'm' ? 'optional' : 'rest' };
    if (k >= from) out.push({ key: k, type, mobility: !!main && done.some(s => s.routineId === 'm'), ...day });
  }
  return out;
}

// Endring av fast uke skal ikke omskrive dager som har vært
function setWeekday(db, index, type, todayKey) {
  for (let k = db.settings.since; k < todayKey; k = addDays(k, 1))
    if (weekday(k) === index && !db.settings.overrides[k]) db.settings.overrides[k] = db.settings.week[index];
  db.settings.week[index] = type;
}
const crowded = (db, k) => [-1, 1].some(n => typeOf(db, addDays(k, n)) === 'main');

if (typeof module !== 'undefined')
  module.exports = { prepare, typeOf, nextRoutine, weekDays, setWeekday, crowded, dayKey, addDays, mondayOf, weekday };
