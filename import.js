// Lectura de los CSV de Hevy y openScale
function parseCSV(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split('\n')[0], d = first.split(';').length > first.split(',').length ? ';' : ',';
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i+1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === d) { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const head = (rows.shift() || []).map(h => h.trim());
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
}
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
const MESES = { ene:0, jan:0, feb:1, mar:2, abr:3, apr:3, may:4, jun:5, jul:6, ago:7, aug:7, sep:8, oct:9, nov:10, dic:11, dec:11 };
function hevyDate(s) {
  const m = /^(\d{1,2}) ([a-záéíóú]{3})[a-z.]* (\d{4}),? (\d{1,2}):(\d{2})/i.exec(s || '');
  if (m && m[2].toLowerCase() in MESES) return new Date(+m[3], MESES[m[2].toLowerCase()], +m[1], +m[4], +m[5]).getTime();
  const t = new Date(String(s).replace(' ', 'T')).getTime();
  return isFinite(t) ? t : null;
}
function hevyWorkouts(rows) {
  const map = new Map();
  for (const r of rows) {
    const start = hevyDate(r.start_time);
    if (!start || !r.exercise_title) continue;
    const id = 'w' + Math.floor(start / 60000);
    if (!map.has(id)) map.set(id, { id, title: r.title || 'Entreno', start, end: hevyDate(r.end_time) || start, notes: r.description || '', exercises: [], upd: start });
    const w = map.get(id);
    let e = w.exercises[w.exercises.length - 1];
    if (!e || e.name !== r.exercise_title || (num(r.set_index) === 0 && e.sets.length)) w.exercises.push(e = { name: r.exercise_title, notes: r.exercise_notes || '', sets: [] });
    e.sets.push({ type: r.set_type || 'normal', kg: num(r.weight_kg), reps: num(r.reps), km: num(r.distance_km), sec: num(r.duration_seconds), rpe: num(r.rpe), done: true });
  }
  return [...map.values()];
}
function scaleRows(rows) {
  return rows.map(r => {
    const t = new Date(r.DATE + 'T' + (r.TIME || '00:00').slice(0, 8)).getTime();
    if (!isFinite(t) || !num(r.WEIGHT)) return null;
    return { id: 'm' + Math.floor(t / 60000), t, peso: num(r.WEIGHT), z1: num(r.IMPEDANCE), z2: num(r.IMPEDANCE_LOW), grasa: num(r.BODY_FAT), agua: num(r.WATER), musculo: num(r.MUSCLE), hueso: num(r.BONE), visceral: num(r.VISCERAL_FAT), bmr: num(r.BMR) };
  }).filter(Boolean);
}
if (typeof module !== 'undefined') module.exports = { parseCSV, hevyWorkouts, scaleRows, hevyDate };
