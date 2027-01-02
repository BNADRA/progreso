'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = (v, d = 1) => v == null || !isFinite(v) ? '–' : v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });
const fecha = t => new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

let S = { perfil: { altura: 170, edad: 30, sexo: 'H', metodo: 'xiaomi', factor: .8641, descanso: 90, descansoEj: 150 },
  workouts: [], routines: [], scale: [], perim: [], custom: [], videos: {}, deleted: {}, active: null, sync: { url: '', last: 0, wifi: true } };
let CAT = [], tab = 'inicio', periodo = 'D', metrica = 'peso', metEntreno = 'vol', filtro = { q: '', m: '' };

/* ---------- almacenamiento en el propio teléfono ---------- */
const db = new Promise((ok, ko) => { const r = indexedDB.open('progreso', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
const leer = async () => { const d = await db; return new Promise(ok => { const r = d.transaction('kv').objectStore('kv').get('s'); r.onsuccess = () => ok(r.result); }); };
async function guardar() { const d = await db; d.transaction('kv', 'readwrite').objectStore('kv').put(S, 's'); }

/* ---------- fusión de datos (importaciones, copias y sincronización) ---------- */
function fusionar(col, items) {
  const m = new Map(S[col].map(x => [x.id, x])); let n = 0;
  for (const x of items || []) {
    if (S.deleted[x.id] >= (x.upd || 0)) continue;
    const a = m.get(x.id);
    if (!a) n++;
    if (!a || (x.upd || 0) >= (a.upd || 0)) m.set(x.id, x);
  }
  S[col] = [...m.values()].filter(x => !(S.deleted[x.id] >= (x.upd || 0)));
  return n;
}
function borrar(col, id) { S.deleted[id] = Date.now(); S[col] = S[col].filter(x => x.id !== id); guardar(); }
const ordenados = () => [...S.workouts].sort((a, b) => b.start - a.start);

// Las rutinas siguen al último entreno importado de Hevy con cada nombre (últimos 60 días de historial)
function rutinasDesdeHistorial() {
  const hevy = ordenados().filter(w => /^w\d+$/.test(w.id));
  if (!hevy.length) return;
  const limite = hevy[0].start - 60 * 864e5, vistas = new Set();
  for (const w of hevy) {
    if (vistas.has(w.title)) continue;
    vistas.add(w.title);
    const id = 'rh-' + w.title, r = S.routines.find(x => x.id === id);
    if (w.start < limite) { if (r && r.upd <= w.start) { S.deleted[id] = r.upd; S.routines = S.routines.filter(x => x !== r); } continue; }
    if (S.deleted[id] >= w.start || (r ? r.upd >= w.start : S.routines.some(x => x.name === w.title))) continue;
    const antes = new Map((r?.exercises || []).map(e => [e.name, e]));
    const nueva = { id, name: w.title, upd: w.start, exercises: w.exercises.map(e => ({ name: e.name, rest: antes.get(e.name)?.rest, restNext: antes.get(e.name)?.restNext, sets: e.sets.map((s, k) => ({ type: s.type, kg: s.kg, reps: s.reps, rest: antes.get(e.name)?.sets[k]?.rest })) })) };
    S.routines = S.routines.filter(x => x.id !== id).concat(nueva);
  }
}

/* ---------- ejercicios ---------- */
const NOMBRES = { abdominals: 'abdominales', hamstrings: 'isquiotibiales', adductors: 'aductores', quadriceps: 'cuádriceps', biceps: 'bíceps', shoulders: 'hombros', chest: 'pecho', 'middle back': 'espalda media', calves: 'gemelos', glutes: 'glúteos', 'lower back': 'lumbar', lats: 'dorsales', triceps: 'tríceps', traps: 'trapecio', forearms: 'antebrazos', neck: 'cuello', abductors: 'abductores', obliques: 'oblicuos' };
// Por el nombre (inglés de Hevy o español). El orden importa: lo específico va antes.
const REGLAS = [
  [/almeja|clam/, ['abductors', 'glutes']],
  [/(vuelo|apertura|elevaci[oó]n).*(invertid|invers|posterior)|invert.*fly|pajaro/, ['shoulders'], ['middle back']],
  [/skull|french|franc[eé]s|rompecr[aá]neos/, ['triceps'], ['forearms']],
  [/leg curl|curl femoral|nordic/, ['hamstrings']],
  [/wrist|mu[ñn]eca/, ['forearms']],
  [/tr[ií]ceps|push ?down|kick ?back|\bdips?\b|fondos/, ['triceps'], ['chest']],
  [/curl/, ['biceps'], ['forearms']],
  [/leg extension|extensi[oó]n de (cu[aá]driceps|piernas?)/, ['quadriceps']],
  [/hip thrust|glute|gl[uú]teo|bridge|puente/, ['glutes'], ['hamstrings']],
  [/romanian|rumano|stiff|good morning|buenos d[ií]as/, ['hamstrings', 'glutes'], ['lower back']],
  [/deadlift|peso muerto/, ['lower back', 'glutes', 'hamstrings'], ['quadriceps', 'traps']],
  [/abduc/, ['abductors']], [/aduc|adduc/, ['adductors']],
  [/calf|calves|gemelo|talones/, ['calves']],
  [/squat|sentadilla|lunge|zancada|step ?up|split|leg press|prensa/, ['quadriceps', 'glutes'], ['hamstrings']],
  [/upright row|remo al ment[oó]n/, ['shoulders', 'traps']],
  [/rear delt|reverse fly|face pull|p[aá]jaro/, ['shoulders'], ['middle back', 'traps']],
  [/pull ?up|chin ?up|pull ?down|jal[oó]n|dominada|pull ?over/, ['lats'], ['biceps', 'middle back']],
  [/\brow\b|\bremo\b/, ['middle back', 'lats'], ['biceps', 'shoulders']],
  [/shrug|encogimiento/, ['traps']],
  [/lateral raise|front raise|elevaci[oó]n(es)? (lateral|frontal)/, ['shoulders']],
  [/overhead press|shoulder press|military|arnold|militar|press de hombros?/, ['shoulders'], ['triceps']],
  [/leg raise|knee raise|crunch|sit ?up|plank|plancha|russian|ab wheel|elevaci[oó]n(es)? de (piernas|rodillas)|abdom|encogimientos/, ['abdominals'], ['obliques']],
  [/back extension|hyperextension|superman|lumbar/, ['lower back'], ['glutes']],
  [/neck|cuello/, ['neck']],
  [/bench|chest|\bfly\b|flye|push ?up|flexion|pecho|banca|apertura|press/, ['chest'], ['triceps', 'shoulders']]
];
function inferir(nombre) {
  const r = REGLAS.find(x => x[0].test(nombre.toLowerCase()));
  return r && { p: r[1], s: r[2] || [], muscle: NOMBRES[r[1][0]] };
}
// Índice de imágenes: sirve para encontrar la animación aunque el catálogo esté desfasado
let ANIM = {};
const slug = n => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// Nombre en español de cada animación (y otras formas de llamarla)
const ANIMADOS = {"Bench Press (Dumbbell)":"Press de banca (mancuerna)|Press de pecho (mancuerna)","Hex Press (Dumbbell)":"Press hexagonal (mancuerna)|Press hex","Floor Press (Dumbbell)":"Press en el suelo (mancuerna)|Press de suelo","Shoulder Press (Dumbbell)":"Press de hombros (mancuerna)|Press de hombro sentado (mancuerna)","Overhead Press (Dumbbell)":"Press militar (mancuerna)|Press por encima de la cabeza (mancuerna)","Lateral Raise (Dumbbell)":"Elevación lateral (mancuerna)|Elevaciones laterales","Upright Row (Barbell)":"Remo al mentón (barra)|Remo vertical (barra)","Bicep Curl (Barbell)":"Curl de bíceps (barra)","Hammer Curl (Dumbbell)":"Curl martillo (mancuerna)|Curl de martillo","Zottman Curl (Dumbbell)":"Curl Zottman (mancuerna)","Preacher Curl (Barbell)":"Curl predicador (barra)|Curl en banco Scott (barra)","Triceps Extension (Dumbbell)":"Extensión de tríceps (mancuerna)","Push Up":"Flexiones|Flexión|Lagartijas|Flexiones de brazos|Fondos en el suelo","Diamond Push Up":"Flexiones diamante|Flexión de diamante","Plank":"Plancha|Plancha abdominal","Pendlay Row (Barbell)":"Remo Pendlay (barra)","Rear Delt Reverse Fly (Dumbbell)":"Pájaros (mancuerna)|Aperturas invertidas (mancuerna)|Vuelos posteriores (mancuerna)|Elevación posterior (mancuerna)","Dumbbell Row":"Remo con mancuerna|Remo a una mano (mancuerna)","Romanian Deadlift (Barbell)":"Peso muerto rumano (barra)","Goblet Squat":"Sentadilla goblet|Sentadilla copa","Sumo Squat":"Sentadilla sumo","Zercher Squat":"Sentadilla Zercher","Cyclist Squat":"Sentadilla ciclista","Lunge (Dumbbell)":"Zancada (mancuerna)|Estocada (mancuerna)","Lateral Lunge":"Zancada lateral|Estocada lateral","Bulgarian Split Squat (Dumbbell)":"Sentadilla búlgara (mancuerna)|Sentadilla dividida búlgara","Dumbbell Step Up":"Subida al cajón (mancuerna)|Step up","Glute Bridge":"Puente de glúteos|Puente de glúteo","Standing Calf Raise (Dumbbell)":"Elevación de gemelos (mancuerna)|Elevación de talones de pie (mancuerna)","Single Leg Standing Calf Raise (Dumbbell)":"Elevación de gemelos a una pierna (mancuerna)","Skullcrusher (Barbell)":"Press francés (barra)|Rompecráneos (barra)","Skullcrusher (Dumbbell)":"Press francés (mancuerna)|Rompecráneos (mancuerna)","Bent Over Row (Barbell)":"Remo inclinado (barra)|Remo con barra","Bent Over Row (Dumbbell)":"Remo inclinado (mancuerna)","Incline Bench Press (Dumbbell)":"Press inclinado (mancuerna)|Press de banca inclinado (mancuerna)","Bench Press (Barbell)":"Press de banca (barra)|Press de banca","Chest Fly (Dumbbell)":"Aperturas (mancuerna)|Aperturas de pecho","Squat (Barbell)":"Sentadilla (barra)|Sentadilla|Sentadilla trasera","Deadlift (Barbell)":"Peso muerto (barra)|Peso muerto","Overhead Press (Barbell)":"Press militar (barra)|Press por encima de la cabeza (barra)","Hip Thrust (Barbell)":"Empuje de cadera (barra)|Hip thrust (barra)","Crunch":"Crunch|Encogimientos abdominales","Smith Machine Bench Press":"Press de banca (multipower)|Press de banca en máquina Smith","Chest Press (Machine)":"Press de pecho (máquina)","Incline Bench Press (Barbell)":"Press inclinado (barra)|Press de banca inclinado (barra)","Incline Bench Press (Smith Machine)":"Press inclinado (multipower)","Decline Bench Press (Barbell)":"Press declinado (barra)|Press de banca declinado (barra)","Decline Bench Press (Dumbbell)":"Press declinado (mancuerna)","Incline Chest Fly (Dumbbell)":"Aperturas inclinadas (mancuerna)","Butterfly (Pec Deck)":"Pec deck|Contractora|Mariposa|Aperturas (máquina)","Cable Fly Crossovers":"Cruce de poleas|Cruces en polea","Low Cable Fly Crossovers":"Cruce de poleas bajas|Aperturas en polea baja","Pullover (Dumbbell)":"Pullover (mancuerna)","Wide Push Up":"Flexiones abiertas","Close Grip Push Up":"Flexiones cerradas|Flexiones agarre cerrado","Incline Push Up":"Flexiones inclinadas","Decline Push Up":"Flexiones declinadas","Knee Push Up":"Flexiones de rodillas|Flexiones con rodillas","Pike Push Up":"Flexiones pica","Chest Dip":"Fondos de pecho|Fondos en paralelas|Fondos","Triceps Dip":"Fondos de tríceps","Bench Dip":"Fondos en banco","Pull Up":"Dominadas|Dominada","Wide Pull Up":"Dominadas abiertas|Dominadas agarre ancho","Chin Up":"Dominadas supinas|Dominadas agarre supino","Lat Pulldown (Cable)":"Jalón al pecho (polea)|Jalón al pecho|Jalón dorsal","Lat Pulldown - Close Grip (Cable)":"Jalón al pecho agarre cerrado (polea)","Reverse Grip Lat Pulldown (Cable)":"Jalón al pecho agarre supino (polea)|Jalón agarre inverso","Straight Arm Lat Pulldown (Cable)":"Jalón con brazos rectos (polea)|Jalón brazos estirados","Inverted Row":"Remo invertido","Seated Cable Row - Bar Grip":"Remo sentado en polea agarre barra|Remo en polea baja","Seated Cable Row - V Grip (Cable)":"Remo sentado en polea agarre en V|Remo sentado (polea)|Remo Gironda","Single Arm Cable Row":"Remo a una mano en polea","Seated Row (Machine)":"Remo sentado (máquina)|Remo (máquina)","T Bar Row":"Remo en T|Remo en barra T","Chest Supported Incline Row (Dumbbell)":"Remo inclinado con apoyo en pecho (mancuerna)","Single Arm Row (Machine)":"Remo a una mano (máquina)","Back Extension (Hyperextension)":"Extensión de espalda|Hiperextensiones|Extensiones lumbares","Superman":"Superman","Arnold Press (Dumbbell)":"Press Arnold (mancuerna)","Shoulder Press (Machine Plates)":"Press de hombros (máquina)","Seated Overhead Press (Barbell)":"Press militar sentado (barra)","Shoulder Press (Smith Machine)":"Press de hombros (multipower)","Push Press":"Push press","Front Raise (Dumbbell)":"Elevación frontal (mancuerna)|Elevaciones frontales","Front Raise (Barbell)":"Elevación frontal (barra)","Front Raise (Cable)":"Elevación frontal (polea)","Plate Front Raise":"Elevación frontal (disco)","Lateral Raise (Cable)":"Elevación lateral (polea)","Lateral Raise (Machine)":"Elevación lateral (máquina)","Rear Delt Reverse Fly (Machine)":"Pájaros (máquina)|Aperturas invertidas (máquina)","Face Pull (Cable)":"Face pull (polea)|Jalón a la cara","Upright Row (Dumbbell)":"Remo al mentón (mancuerna)","Shrug (Barbell)":"Encogimiento de hombros (barra)","Shrug (Dumbbell)":"Encogimiento de hombros (mancuerna)|Encogimiento de hombros","Shrug (Smith Machine)":"Encogimiento de hombros (multipower)","Shrug (Cable)":"Encogimiento de hombros (polea)","Bicep Curl (Dumbbell)":"Curl de bíceps (mancuerna)|Curl de bíceps","EZ Bar Biceps Curl":"Curl barra Z|Curl de bíceps barra Z","Reverse Curl (Barbell)":"Curl inverso (barra)","Bicep Curl (Cable)":"Curl de bíceps (polea)","Rope Cable Curl":"Curl con cuerda (polea)","Seated Incline Curl (Dumbbell)":"Curl inclinado (mancuerna)","Concentration Curl":"Curl concentrado","Spider Curl (Dumbbell)":"Curl araña (mancuerna)","Preacher Curl (Dumbbell)":"Curl predicador (mancuerna)","Preacher Curl (Machine)":"Curl predicador (máquina)","Seated Wrist Curl (Barbell)":"Curl de muñeca (barra)","Seated Wrist Extension (Barbell)":"Extensión de muñeca (barra)","Triceps Pushdown":"Extensión de tríceps (polea)|Jalón de tríceps|Empuje de tríceps","Triceps Rope Pushdown":"Extensión de tríceps con cuerda|Jalón de tríceps con cuerda","Single Arm Triceps Pushdown (Cable)":"Extensión de tríceps a una mano (polea)","Overhead Triceps Extension (Cable)":"Extensión de tríceps por encima de la cabeza (polea)","Overhead Triceps Extension (Barbell)":"Extensión de tríceps por encima de la cabeza (barra)","Triceps Kickback (Dumbbell)":"Patada de tríceps (mancuerna)","Close Grip Bench Press (Barbell)":"Press de banca agarre cerrado (barra)|Press cerrado","Skullcrusher (EZ Bar)":"Press francés (barra z)|Rompecráneos (barra z)","Seated Dip Machine":"Fondos (máquina)","Front Squat":"Sentadilla frontal","Squat (Smith Machine)":"Sentadilla (multipower)","Hack Squat (Machine)":"Sentadilla hack (máquina)","Bodyweight Squat":"Sentadilla sin peso|Sentadilla con peso corporal","Jump Squat":"Sentadilla con salto","Box Squat (Barbell)":"Sentadilla al cajón (barra)","Overhead Squat":"Sentadilla sobre la cabeza","Goblet Squat (Kettlebell)":"Sentadilla goblet (pesa rusa)","Leg Press (Machine)":"Prensa de piernas|Prensa","Single Leg Press (Machine)":"Prensa a una pierna","Leg Extension (Machine)":"Extensión de piernas (máquina)|Extensión de cuádriceps","Seated Leg Curl (Machine)":"Curl femoral sentado (máquina)","Lying Leg Curl (Machine)":"Curl femoral tumbado (máquina)|Curl femoral","Standing Leg Curl (Machine)":"Curl femoral de pie (máquina)","Romanian Deadlift (Dumbbell)":"Peso muerto rumano (mancuerna)","Stiff Leg Deadlift (Barbell)":"Peso muerto piernas rígidas (barra)","Single Leg Romanian Deadlift (Dumbbell)":"Peso muerto rumano a una pierna (mancuerna)","Sumo Deadlift":"Peso muerto sumo","Trap Bar Deadlift":"Peso muerto con barra hexagonal","Good Morning (Barbell)":"Buenos días (barra)","Cable Pull Through":"Pull through (polea)","Kettlebell Swing":"Swing con pesa rusa|Balanceo con pesa rusa","Hip Thrust (Dumbbell)":"Empuje de cadera (mancuerna)|Hip thrust (mancuerna)","Hip Thrust (Machine)":"Empuje de cadera (máquina)|Hip thrust (máquina)","Single Leg Glute Bridge":"Puente de glúteos a una pierna","Glute Kickback (Cable)":"Patada de glúteo (polea)","Donkey Kick":"Patada de burro","Hip Abduction (Machine)":"Abducción de cadera (máquina)|Abductores","Hip Adduction (Machine)":"Aducción de cadera (máquina)|Aductores","Walking Lunge (Barbell)":"Zancada caminando (barra)","Reverse Lunge (Dumbbell)":"Zancada inversa (mancuerna)|Estocada hacia atrás","Curtsy Lunge":"Zancada cruzada|Zancada de reverencia","Standing Calf Raise (Machine)":"Elevación de gemelos (máquina)","Calf Raise (Bodyweight)":"Elevación de gemelos|Elevación de talones","Standing Calf Raise (Smith Machine)":"Elevación de gemelos (multipower)","Standing Calf Raise (Barbell)":"Elevación de gemelos (barra)","Seated Calf Raise":"Elevación de gemelos sentado","Sit Up":"Abdominales|Sit up","Decline Crunch":"Crunch declinado","Cable Crunch":"Crunch en polea","Lying Leg Raise":"Elevación de piernas tumbado|Elevación de piernas","Flutter Kicks":"Patadas de tijera|Tijeras","Hanging Leg Raise":"Elevación de piernas colgado","Hanging Knee Raise":"Elevación de rodillas colgado","V Up":"V up|Abdominales en V","Russian Twist":"Giro ruso","Bicycle Crunch":"Crunch bicicleta|Abdominales bicicleta","Mountain Climber":"Escaladores","Side Plank":"Plancha lateral","Ab Wheel":"Rueda abdominal","Dead Bug":"Bicho muerto|Dead bug","Cable Woodchop":"Leñador en polea","Toe Touch":"Toque de puntas|Tocar puntas","Clamshell":"Almeja|Almejas|Clamshell|Concha","Side Lying Hip Abduction":"Abducción de cadera tumbado de lado|Elevación lateral de pierna","Side Lying Hip Adduction":"Aducción de cadera tumbado de lado","Cable Hip Abduction":"Abducción de cadera en polea","Cable Hip Adduction":"Aducción de cadera en polea|Aductor en polea","Fire Hydrant":"Hidrante|Boca de incendios","Bird Dog":"Bird dog|Perro pájaro","Band Lateral Walk":"Caminata lateral con banda|Monster walk","Step Up":"Step up sin peso|Subida al cajón","Wall Sit":"Sentadilla en la pared|Sentadilla isométrica en pared","Nordic Hamstring Curl":"Curl nórdico","Pistol Squat":"Sentadilla a una pierna|Sentadilla pistol","Farmers Walk":"Paseo del granjero|Caminata del granjero","Hollow Hold":"Hollow hold|Posición hueca","Jumping Jack":"Jumping jacks|Saltos de tijera","High Knees":"Rodillas al pecho|Skipping"};
const EQUIPO = { barra: 'barra', barbell: 'barra', mancuerna: 'mancuerna', dumbbell: 'mancuerna', maquina: 'maquina', machine: 'maquina', polea: 'polea', cable: 'polea', multipower: 'multipower', smith: 'multipower', disco: 'disco', kettlebell: 'pesarusa', z: 'barraz', ez: 'barraz', corporal: 'cuerpo', bodyweight: 'cuerpo' };
const VACIAS = new Set('de del con en la el los las a al un para por y'.split(' '));
// «Flexiones de Diamante (Peso corporal)» y «Flexión diamante» deben dar lo mismo
function claves(nombre) {
  const t = nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/pesas? rusas?/g, 'kettlebell').replace(/peso corporal/g, 'corporal').replace(/maquina smith|smith machine/g, 'multipower').replace(/barra z/g, 'ez')
    .split(/[^a-z0-9]+/).filter(w => w && !VACIAS.has(w));
  const eq = [], mov = [];
  for (const w of t) { const s = w.length > 3 ? w.replace(/(es|s)$/, '') : w, k = EQUIPO[w] || EQUIPO[w.replace(/s$/, '')] || EQUIPO[s]; if (k) eq.push(k); else mov.push(s.replace(/e$/, '')); }
  return { mov: mov.sort().join(' '), eq: eq.sort().join(' ') };
}
// Respaldo por palabras clave: [patrón, animación, variantes según el material]. Lo específico va antes.
const PISTAS = [
  [/almeja|clam|concha/, 'Clamshell'],
  [/hidrante|hydrant|boca de incendio/, 'Fire Hydrant'], [/bird ?dog|perro.?pajaro/, 'Bird Dog'],
  [/caminata lateral|paso lateral|monster|lateral walk|crab walk/, 'Band Lateral Walk'],
  [/(aduc|adduc).*(tumbad|lado|lying)/, 'Side Lying Hip Adduction'], [/(abduc).*(tumbad|lado|lying)/, 'Side Lying Hip Abduction'],
  [/aduc|adduc|aproximador/, 'Hip Adduction (Machine)', { polea: 'Cable Hip Adduction' }],
  [/abduc|separacion de cadera/, 'Hip Abduction (Machine)', { polea: 'Cable Hip Abduction' }],
  [/step ?up|\bstep\b|subida|al cajon/, 'Step Up', { mancuerna: 'Dumbbell Step Up' }],
  [/(vuelo|apertura|pajaro|elevacion|fly).*(invertid|invers|posterior|trasero)|invert.*(fly|vuelo)|reverse (pec|fly)|rear delt|deltoides? posterior|pajaro/, 'Rear Delt Reverse Fly (Dumbbell)', { maquina: 'Rear Delt Reverse Fly (Machine)', polea: 'Rear Delt Reverse Fly (Machine)' }],
  [/face ?pull|a la cara/, 'Face Pull (Cable)'],
  [/frances|rompecraneo|skull/, 'Skullcrusher (Dumbbell)', { barra: 'Skullcrusher (Barbell)', barraz: 'Skullcrusher (EZ Bar)' }],
  [/patada.*(tricep)|kickback.*tricep|tricep.*kickback/, 'Triceps Kickback (Dumbbell)'],
  [/patada.*(burro)|donkey/, 'Donkey Kick'], [/patada|kickback/, 'Glute Kickback (Cable)'],
  [/femoral|isquio|leg curl/, 'Lying Leg Curl (Machine)'], [/extension.*(pierna|cuadricep|rodilla)|leg extension/, 'Leg Extension (Machine)'],
  [/nordic/, 'Nordic Hamstring Curl'],
  [/prensa|leg press/, 'Leg Press (Machine)'], [/hack/, 'Hack Squat (Machine)'],
  [/bulgar/, 'Bulgarian Split Squat (Dumbbell)'], [/pistol/, 'Pistol Squat'],
  [/(zancada|estocada|lunge).*(lateral)/, 'Lateral Lunge'], [/(zancada|estocada|lunge).*(inversa|atras|reverse)/, 'Reverse Lunge (Dumbbell)'],
  [/zancada|estocada|lunge|tijera.*pierna/, 'Lunge (Dumbbell)', { barra: 'Walking Lunge (Barbell)' }],
  [/sentadilla|squat/, 'Bodyweight Squat', { barra: 'Squat (Barbell)', mancuerna: 'Goblet Squat', multipower: 'Squat (Smith Machine)', pesarusa: 'Goblet Squat (Kettlebell)' }],
  [/rumano|romanian/, 'Romanian Deadlift (Barbell)', { mancuerna: 'Romanian Deadlift (Dumbbell)' }],
  [/peso muerto|deadlift/, 'Deadlift (Barbell)'],
  [/hip thrust|empuje de cadera/, 'Hip Thrust (Barbell)', { mancuerna: 'Hip Thrust (Dumbbell)', maquina: 'Hip Thrust (Machine)' }],
  [/puente|bridge/, 'Glute Bridge'],
  [/gemelo|talon|calf|pantorrilla/, 'Calf Raise (Bodyweight)', { mancuerna: 'Standing Calf Raise (Dumbbell)', maquina: 'Standing Calf Raise (Machine)', barra: 'Standing Calf Raise (Barbell)', multipower: 'Standing Calf Raise (Smith Machine)' }],
  [/martillo|hammer/, 'Hammer Curl (Dumbbell)'], [/predicador|scott|preacher/, 'Preacher Curl (Barbell)', { mancuerna: 'Preacher Curl (Dumbbell)', maquina: 'Preacher Curl (Machine)' }],
  [/concentrad/, 'Concentration Curl'], [/muneca|wrist/, 'Seated Wrist Curl (Barbell)'],
  [/curl|bicep/, 'Bicep Curl (Dumbbell)', { barra: 'Bicep Curl (Barbell)', barraz: 'EZ Bar Biceps Curl', polea: 'Bicep Curl (Cable)', maquina: 'Preacher Curl (Machine)' }],
  [/jalon.*tricep|tricep.*(polea|jalon|pushdown)|push ?down/, 'Triceps Pushdown'],
  [/fondo|\bdips?\b/, 'Triceps Dip', { maquina: 'Seated Dip Machine' }],
  [/tricep/, 'Triceps Extension (Dumbbell)', { polea: 'Triceps Pushdown', barra: 'Overhead Triceps Extension (Barbell)' }],
  [/jalon|pull ?down/, 'Lat Pulldown (Cable)'], [/dominada|pull ?up|chin ?up/, 'Pull Up'], [/pull ?over/, 'Pullover (Dumbbell)'],
  [/remo.*menton|upright/, 'Upright Row (Barbell)', { mancuerna: 'Upright Row (Dumbbell)' }],
  [/remo|\brow\b/, 'Dumbbell Row', { barra: 'Bent Over Row (Barbell)', polea: 'Seated Cable Row - V Grip (Cable)', maquina: 'Seated Row (Machine)' }],
  [/encogimiento.*hombro|shrug/, 'Shrug (Dumbbell)', { barra: 'Shrug (Barbell)', polea: 'Shrug (Cable)', multipower: 'Shrug (Smith Machine)' }],
  [/(elevacion|vuelo|raise).*lateral|lateral raise/, 'Lateral Raise (Dumbbell)', { polea: 'Lateral Raise (Cable)', maquina: 'Lateral Raise (Machine)' }],
  [/(elevacion|raise).*frontal|front raise/, 'Front Raise (Dumbbell)', { barra: 'Front Raise (Barbell)', polea: 'Front Raise (Cable)', disco: 'Plate Front Raise' }],
  [/press (de )?hombro|militar|shoulder press|overhead press|arnold/, 'Shoulder Press (Dumbbell)', { barra: 'Overhead Press (Barbell)', maquina: 'Shoulder Press (Machine Plates)', multipower: 'Shoulder Press (Smith Machine)' }],
  [/(press|apertura|fly).*inclinad|inclinad.*press/, 'Incline Bench Press (Dumbbell)', { barra: 'Incline Bench Press (Barbell)' }],
  [/(cruce|crossover)/, 'Cable Fly Crossovers'], [/apertura|vuelo|\bfly\b|flye|contractor|pec deck|mariposa/, 'Chest Fly (Dumbbell)', { maquina: 'Butterfly (Pec Deck)', polea: 'Cable Fly Crossovers' }],
  [/flexion|push ?up|lagartija/, 'Push Up'],
  [/press.*(banca|pecho)|bench|chest press/, 'Bench Press (Dumbbell)', { barra: 'Bench Press (Barbell)', maquina: 'Chest Press (Machine)', multipower: 'Smith Machine Bench Press' }],
  [/plancha.*lateral|side plank/, 'Side Plank'], [/plancha|plank/, 'Plank'],
  [/(elevacion|raise).*(pierna|rodilla).*(colgad|barra)|hanging/, 'Hanging Leg Raise'], [/(elevacion|raise).*pierna/, 'Lying Leg Raise'],
  [/bicicleta|bicycle/, 'Bicycle Crunch'], [/ruso|russian/, 'Russian Twist'], [/rueda|wheel/, 'Ab Wheel'],
  [/crunch|abdominal|encogimiento/, 'Crunch', { polea: 'Cable Crunch' }],
  [/lumbar|hiperextension|back extension/, 'Back Extension (Hyperextension)']
];
function porPista(nombre, eq, soloMaterial) {
  const t = nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), r = PISTAS.find(x => x[0].test(t));
  return r && ((r[2] && eq.split(' ').map(e => r[2][e]).find(Boolean)) || (soloMaterial ? null : r[1]));
}
let indiceEs;
function animacionDe(nombre) {
  if (ANIMADOS[nombre]) return nombre;
  indiceEs ||= Object.entries(ANIMADOS).flatMap(([en, es]) => [en, ...es.split('|')].map(a => ({ en, ...claves(a) })));
  const k = claves(nombre), c = indiceEs.filter(x => x.mov && x.mov === k.mov);
  // con material indicado tiene que coincidir; sin él, vale el primero de la lista
  return (k.eq && (c.find(x => x.eq === k.eq)?.en || porPista(nombre, k.eq, true))) || (c.find(x => !x.eq) || (!k.eq && c[0]) || null)?.en || porPista(nombre, k.eq);
}
const nombreEs = n => ANIMADOS[n]?.split('|')[0] || n;
function catalogo() {
  const propios = new Map();
  for (const e of CAT) propios.set(e.name, e);
  for (const e of S.custom) propios.set(e.name, { ...propios.get(e.name), ...e });
  for (const lista of [S.workouts, S.routines, S.active ? [S.active] : []]) for (const w of lista) for (const e of w.exercises) if (!propios.has(e.name)) propios.set(e.name, { name: e.name, muscle: 'otros' });
  for (const [k, e] of propios) if (!e.p?.length) { const i = inferir(k); if (i) propios.set(k, { ...e, ...i }); }
  for (const [k, e] of propios) {
    const elegida = S.anim?.[k];
    if (elegida === '') { propios.set(k, { ...e, pose: undefined }); continue; }
    const destino = elegida || (e.pose ? null : animacionDe(k)), d = destino && CAT.find(x => x.name === destino);
    if (d) propios.set(k, { ...e, pose: slug(destino), p: d.p, s: d.s, es: d.es, muscle: d.muscle });
    else if (!e.pose && ANIM['a-' + slug(k) + '.webp']) propios.set(k, { ...e, pose: slug(k) });
  }
  return propios;
}
const usos = () => { const u = {}; for (const w of S.workouts) for (const e of w.exercises) u[e.name] = (u[e.name] || 0) + 1; return u; };
function listaEjercicios(q, m) {
  const u = usos(), t = q.toLowerCase().split(' ').filter(Boolean);
  return [...catalogo().values()].filter(e => (!m || e.muscle === m) && t.every(x => (e.name + ' ' + e.muscle + ' ' + (ANIMADOS[e.name] || '')).toLowerCase().includes(x)))
    .sort((a, b) => (u[b.name] || 0) - (u[a.name] || 0) || nombreEs(a.name).localeCompare(nombreEs(b.name), 'es'));
}
// Capas del mapa muscular: vista (f = delante, b = detrás) y músculo
const CAPAS = new Set(['b_abductors', 'b_adductors', 'b_calves', 'b_forearms', 'b_glutes', 'b_hamstrings', 'b_lats', 'b_lower-back', 'b_middle-back', 'b_neck', 'b_obliques', 'b_quadriceps', 'b_rear-delts', 'b_side-delts', 'b_traps', 'b_triceps', 'f_abdominals', 'f_abductors', 'f_adductors', 'f_biceps', 'f_calves', 'f_chest', 'f_forearms', 'f_front-delts', 'f_hamstrings', 'f_lats', 'f_neck', 'f_obliques', 'f_quadriceps', 'f_side-delts', 'f_traps', 'f_triceps']);
const zonas = l => (l || []).flatMap(m => m === 'shoulders' ? ['front-delts', 'side-delts', 'rear-delts'] : [m.replaceAll(' ', '-')]);
function figura(e, lado) {
  const p = zonas(e.p), s = zonas(e.s).filter(m => !p.includes(m));
  const capa = (v, m, c) => CAPAS.has(v + '_' + m) ? `<img class="${c}" src="m/m_${v}_${m}.webp" alt="" loading="lazy">` : '';
  const dibuja = v => `<span class="mapa" role="img" aria-label="${v === 'f' ? 'Vista frontal' : 'Vista posterior'}"><img src="m/base_${v}.webp" alt="" loading="lazy">${s.map(m => capa(v, m, 'sec')).join('')}${p.map(m => capa(v, m, '')).join('')}</span>`;
  if (lado !== 'mini') return `<div class="figs">${dibuja('f')}${dibuja('b')}</div>`;
  const n = v => p.filter(m => CAPAS.has(v + '_' + m)).length;
  // La miniatura amplía la zona trabajada para que se vea el color
  const z = /quadriceps|hamstrings|adductors|abductors|calves/.test(e.p?.[0]) ? 'piernas' : e.p?.[0] === 'glutes' ? 'cadera' : 'torso';
  const atras = /triceps|glutes|hamstrings|lats|middle|lower|traps|calves/.test(e.p?.[0]) || n('b') > n('f');
  return `<span class="mini ${z}">${dibuja(atras ? 'b' : 'f')}</span>`;
}
const filaMini = n => { const e = catalogo().get(n); return e?.p?.length ? `<span data-ver>${figura(e, 'mini')}</span>` : ''; };
const movimiento = e => e.pose ? `<img class="anim" src="m/a-${e.pose}.webp" alt="Movimiento de ${esc(nombreEs(e.name))}" width="420" height="420"><div class="mov" title="Toca para ampliar">${['Inicio', 'Final'].map((t, k) => `<figure><span class="foto" role="img" aria-label="${t}" style="background-image:url(m/p-${e.pose}.webp);background-position:${k * 100}% 0"></span><figcaption>${t}</figcaption></figure>`).join('')}</div>` : '';
const instrucciones = e => e.es ? `<h3>Cómo se hace</h3><ol>${e.es.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : '';
const filaEj = (e, extra = '') => `<div class="item" data-ej="${esc(e.name)}">${figura(e, 'mini')}<div><b>${esc(nombreEs(e.name))}</b><div class="mut">${esc(e.muscle)}${extra}</div></div></div>`;
function selectorMusculo(id, v) {
  const ms = [...new Set([...catalogo().values()].map(e => e.muscle))].sort();
  return `<select id="${id}"><option value="">Todos los músculos</option>${ms.map(m => `<option ${m === v ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select>`;
}
function elegirEjercicio(cb) {
  const d = $('#dlg');
  d.innerHTML = `<div class="row"><input id="bq" class="grow" placeholder="Buscar ejercicio">${selectorMusculo('bm', '')}<button id="bx">Cerrar</button></div><div id="bl"></div><button id="bn" class="wide">Crear ejercicio nuevo</button>`;
  const pinta = () => $('#bl').innerHTML = listaEjercicios($('#bq').value, $('#bm').value).slice(0, 60).map(e => filaEj(e)).join('');
  pinta(); $('#bq').oninput = pinta; $('#bm').onchange = pinta; $('#bx').onclick = () => d.close();
  $('#bl').onclick = ev => { const x = ev.target.closest('[data-ej]'); if (x) { d.close(); cb(x.dataset.ej); } };
  $('#bn').onclick = () => { const n = prompt('Nombre del ejercicio')?.trim(); if (!n) return; S.custom.push({ id: uid('c'), name: n, muscle: 'otros', img: [], upd: Date.now() }); guardar(); d.close(); cb(n); };
  d.showModal();
}
function anterior(name) {
  for (const w of ordenados()) { const s = w.exercises.filter(e => e.name === name).flatMap(e => e.sets); if (s.length) return s; }
  return [];
}
function detalleEjercicio(name) {
  const e = catalogo().get(name) || { name, muscle: 'otros' };
  const ses = ordenados().reverse().map(w => ({ t: w.start, s: w.exercises.filter(x => x.name === name).flatMap(x => x.sets).filter(s => s.type !== 'warmup') })).filter(x => x.s.length);
  const serie = f => ses.map(x => ({ t: x.t, v: f(x.s) }));
  const lastre = ses.some(x => x.s.some(s => s.kg > 0));
  const d = $('#dlg'), url = S.videos[name];
  const vid = url && /^https?:\/\//i.test(url) ? url : 'https://www.youtube.com/results?search_query=' + encodeURIComponent(nombreEs(name) + ' técnica correcta');
  d.innerHTML = `<div class="row"><h2 class="grow">${esc(nombreEs(name))}</h2><button id="bx">Cerrar</button></div>
  ${movimiento(e)}
  ${CAT.some(x => x.name === name && x.pose) ? '' : `<p><label>${e.pose ? 'Animación' : 'Este ejercicio no tiene animación asignada. Elígela'}<br><select id="an" style="width:100%"><option value="">Sin animación</option>${Object.keys(ANIMADOS).sort((a, b) => nombreEs(a).localeCompare(nombreEs(b))).map(k => `<option value="${esc(k)}" ${e.pose === slug(k) ? 'selected' : ''}>${esc(nombreEs(k))}</option>`).join('')}</select></label></p>`}${figura(e)}<p class="mut"><span class="punto m1"></span>Músculo principal <span class="punto m2"></span>Secundario</p>
  ${CAT.some(x => x.name === name && x.p?.length) ? '' : `<p><label>Músculo principal<br><select id="mu"><option value="">Sin asignar</option>${Object.entries(NOMBRES).map(([k, n]) => `<option value="${k}" ${e.p?.[0] === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label></p>`}
  <div class="row"><a class="btn pri" target="_blank" rel="noopener" href="${esc(vid)}">Ver vídeo</a><button id="bv">Elegir mi vídeo</button></div>
  <p class="mut">${esc(e.muscle)} · ${ses.length} sesiones. El vídeo necesita conexión.</p>
  ${instrucciones(e)}
  <div id="g1"></div><div id="g2"></div>`;
  $('#bx').onclick = () => d.close();
  if ($('#an')) $('#an').onchange = ev => { (S.anim ||= {})[name] = ev.target.value; guardar(); detalleEjercicio(name); render(); };
  if ($('#mu')) $('#mu').onchange = ev => { const m = ev.target.value; if (!m) return; const a = S.custom.find(x => x.name === name); fusionar('custom', [{ id: a?.id || uid('c'), name, muscle: NOMBRES[m], p: [m], s: [], upd: Date.now() }]); guardar(); detalleEjercicio(name); render(); };
  $('#bv').onclick = () => { const u = prompt('Pega el enlace del vídeo (vacío para quitarlo)', url || ''); if (u === null) return; if (u.trim()) S.videos[name] = u.trim(); else delete S.videos[name]; guardar(); detalleEjercicio(name); };
  const mov = d.querySelector('.mov'); if (mov) mov.onclick = () => mov.classList.toggle('grande');
  if (!d.open) d.showModal();
  d.scrollTop = 0;
  if (ses.length) {
    grafica($('#g1'), lastre ? 'Carga máxima (kg)' : 'Repeticiones máximas', serie(s => Math.max(...s.map(x => lastre ? x.kg : x.reps))));
    grafica($('#g2'), lastre ? '1RM estimado, Epley (kg)' : 'Repeticiones totales', serie(s => lastre ? Math.max(...s.map(x => x.kg * (1 + x.reps / 30))) : s.reduce((a, x) => a + x.reps, 0)));
  }
}

/* ---------- gráficas ---------- */
function clave(t, p) {
  const d = new Date(t); d.setHours(12, 0, 0, 0);
  if (p === 'S') d.setDate(d.getDate() - (d.getDay() + 6) % 7);
  if (p === 'M') d.setDate(1);
  if (p === 'A') d.setMonth(0, 1);
  return d.getTime();
}
const etiqueta = (t, p) => p === 'A' ? String(new Date(t).getFullYear()) : p === 'M' ? new Date(t).toLocaleDateString('es-ES', { month: 'short', year: '2-digit' }) : (p === 'S' ? 'sem. ' : '') + new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
function agrupar(puntos, p, suma) {
  const m = new Map();
  for (const x of puntos) { if (x.v == null || !isFinite(x.v)) continue; const k = clave(x.t, p); if (!m.has(k)) m.set(k, []); m.get(k).push(x.v); }
  return [...m].sort((a, b) => a[0] - b[0]).map(([t, v]) => ({ t, v: v.reduce((a, b) => a + b, 0) / (suma ? 1 : v.length) }));
}
function grafica(el, titulo, datos, p = 'D', barras = false, dec = 1) {
  if (!datos.length) { el.innerHTML = `<div class="card"><h2>${titulo}</h2><p class="mut">Aún no hay datos.</p></div>`; return; }
  const W = 360, H = 180, L = 46, R = 10, T = 10, B = 22;
  let min = Math.min(...datos.map(d => d.v)), max = Math.max(...datos.map(d => d.v));
  if (barras) min = 0; else { const pad = (max - min) * .15 || Math.max(1, max * .02); min -= pad; max += pad; }
  if (max === min) max = min + 1;
  const n = datos.length, paso = (W - L - R) / n;
  const t0 = datos[0].t, t1 = datos[n - 1].t;
  const x = i => barras ? L + paso * (i + .5) : n === 1 ? (L + W - R) / 2 : L + 6 + (datos[i].t - t0) / (t1 - t0) * (W - L - R - 12);
  const y = v => T + (max - v) / (max - min) * (H - T - B);
  const dy = max - min < 4 ? 1 : 0;
  let s = [0, .5, 1].map(f => { const v = min + (max - min) * f; return `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 5}" y="${y(v) + 4}" text-anchor="end">${fmt(v, max > 100 ? 0 : dy)}</text>`; }).join('');
  if (barras) { const bw = Math.min(24, Math.max(1, paso - 2)); s += datos.map((d, i) => { const h = H - B - y(d.v), r = Math.min(4, bw / 2, h); return `<path fill="var(--acc)" d="M${x(i) - bw / 2} ${H - B}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>`; }).join(''); }
  else s += `<polyline fill="none" stroke="var(--acc)" stroke-width="2" stroke-linejoin="round" points="${datos.map((d, i) => x(i) + ',' + y(d.v)).join(' ')}"/>` + (n < 40 ? datos.map((d, i) => `<circle cx="${x(i)}" cy="${y(d.v)}" r="4" fill="var(--acc)" stroke="var(--card)" stroke-width="2"/>`).join('') : '');
  s += `<text x="${L}" y="${H - 5}">${etiqueta(t0, p)}</text>` + (n > 1 ? `<text x="${W - R}" y="${H - 5}" text-anchor="end">${etiqueta(t1, p)}</text>` : '');
  s += `<line class="cur" y1="${T}" y2="${H - B}" stroke="var(--mut)" visibility="hidden"/>`;
  const txt = d => `${etiqueta(d.t, p)}: ${fmt(d.v, dec)}`;
  el.innerHTML = `<div class="card"><h2>${titulo}</h2><div class="lectura">Último · ${txt(datos[n - 1])}</div><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${titulo}">${s}</svg>
  <details><summary class="mut">Ver tabla</summary><table class="datos">${[...datos].reverse().slice(0, 100).map(d => `<tr><td>${etiqueta(d.t, p)}</td><td>${fmt(d.v, dec)}</td></tr>`).join('')}</table></details></div>`;
  const svg = el.querySelector('svg'), cur = el.querySelector('.cur'), out = el.querySelector('.lectura');
  const mover = ev => { const r = svg.getBoundingClientRect(), px = (ev.clientX - r.left) / r.width * W; let b = 0; datos.forEach((_, i) => { if (Math.abs(x(i) - px) < Math.abs(x(b) - px)) b = i; }); cur.setAttribute('x1', x(b)); cur.setAttribute('x2', x(b)); cur.setAttribute('visibility', 'visible'); out.textContent = txt(datos[b]); };
  svg.onpointermove = mover; svg.onpointerdown = mover;
}

/* ---------- entreno en curso ---------- */
function empezar(rutina) {
  if (S.active && !confirm('Ya hay un entreno en curso. ¿Descartarlo?')) return;
  S.active = { id: uid('w'), routine: rutina?.id, title: rutina?.name || 'Entreno', start: Date.now(), notes: '', exercises: (rutina?.exercises || []).map(e => ({ name: e.name, notes: '', rest: e.rest, restNext: e.restNext, sets: e.sets.map(s => ({ type: s.type || 'normal', kg: s.kg, reps: s.reps, rest: s.rest, done: false })) })) };
  guardar(); ir('entrenar');
}
function terminar() {
  const a = S.active;
  const ex = a.exercises.map(e => ({ ...e, sets: e.sets.filter(s => s.done) })).filter(e => e.sets.length);
  if (!ex.length) return alert('Marca al menos una serie como hecha.');
  S.workouts.push({ ...a, exercises: ex, end: Date.now(), upd: Date.now() });
  S.active = null; pararDescanso(); guardar(); render(); sincronizar(true);
}
let reloj, audio, tonos = [], despierto;
const AVISOS = {
  serie: { notas: [[880, 0, .15], [880, .25, .15]], vibra: [250, 120, 250] },
  ejercicio: { notas: [[523, 0, .2], [659, .22, .2], [784, .44, .2], [1047, .66, .6]], vibra: [700, 150, 700, 150, 700] }
};
function activarAudio() {
  const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
  audio ||= new C(); if (audio.state !== 'running') audio.resume();
}
// Se programa en el reloj de audio: suena a su hora aunque el navegador ralentice los temporizadores
function programarSonido(tipo, en) {
  cancelarSonido(); if (!audio) return;
  tonos = AVISOS[tipo].notas.map(([f, t, dur]) => {
    const o = audio.createOscillator(), g = audio.createGain(), ini = audio.currentTime + en + t;
    o.type = tipo === 'serie' ? 'square' : 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0, ini); g.gain.linearRampToValueAtTime(tipo === 'serie' ? .35 : .8, ini + .02); g.gain.setValueAtTime(tipo === 'serie' ? .35 : .8, ini + dur - .03); g.gain.linearRampToValueAtTime(0, ini + dur);
    o.connect(g).connect(audio.destination); o.start(ini); o.stop(ini + dur); return o;
  });
}
function cancelarSonido() { for (const o of tonos) { o.onended = null; try { o.stop(); o.disconnect(); } catch {} } tonos = []; }
async function pantallaEncendida() { try { despierto = await navigator.wakeLock?.request('screen'); if ($('#descanso').hidden) soltarPantalla(); } catch {} }
function soltarPantalla() { despierto?.release().catch(() => {}); despierto = null; }
function probarAviso(tipo) { activarAudio(); programarSonido(tipo, .05); navigator.vibrate?.(AVISOS[tipo].vibra); }
function descansar(segundos, texto, tipo) {
  pararDescanso(); if (!segundos) return;
  let fin = Date.now() + segundos * 1000; const el = $('#descanso');
  activarAudio(); programarSonido(tipo, segundos);
  el.hidden = false; pantallaEncendida();
  el.innerHTML = '<b></b><span class="row"><button id="mas">+15 s</button><button id="salta">Saltar</button></span>';
  const tic = () => { const s = Math.ceil((fin - Date.now()) / 1000); if (s <= 0) { terminarDescanso(); navigator.vibrate?.(AVISOS[tipo].vibra); return; } el.querySelector('b').textContent = `${texto} ${reloj_(s)}`; };
  el.querySelector('#mas').onclick = () => { fin += 15000; programarSonido(tipo, (fin - Date.now()) / 1000); tic(); }; el.querySelector('#salta').onclick = pararDescanso;
  tic(); reloj = setInterval(tic, 250);
}
const reloj_ = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function terminarDescanso() { clearInterval(reloj); $('#descanso').hidden = true; soltarPantalla(); }
function pararDescanso() { cancelarSonido(); terminarDescanso(); }
const dSerie = e => e.rest ?? S.perfil.descanso;
const dCambio = e => e.restNext ?? S.perfil.descansoEj;
// Los descansos ajustados durante el entreno se recuerdan en la rutina
function recordarDescanso(e) {
  const r = S.routines.find(x => x.id === S.active?.routine), x = r?.exercises.find(x => x.name === e.name);
  if (x) { x.restNext = e.restNext; x.sets.forEach((s, k) => s.rest = e.sets[k]?.rest ?? s.rest); r.upd = Date.now(); }
}

const CABECERA = '<div class="fila cab"><span>Serie</span><span>Reps</span><span>Peso (kg)</span><span>Descanso (s)</span><span></span></div>';
// Tras la última serie manda el descanso de cambio de ejercicio, por eso no lleva uno propio
const celdas = (e, s, j) => `<input inputmode="numeric" data-f="reps" aria-label="Repeticiones" value="${s.reps ?? ''}"><input inputmode="decimal" data-f="kg" aria-label="Peso" value="${s.kg ?? ''}">${j < e.sets.length - 1 ? `<input inputmode="numeric" data-f="rest" aria-label="Descanso" value="${s.rest ?? dSerie(e)}">` : '<span class="mut" title="Usa el descanso al cambiar de ejercicio">↓</span>'}`;

function vistaActiva(v) {
  const a = S.active;
  v.innerHTML = `<div class="card"><input id="at" class="wide" value="${esc(a.title)}" aria-label="Nombre del entreno"><p class="mut">Empezado a las ${new Date(a.start).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</p></div>` +
    a.exercises.map((e, i) => { const prev = anterior(e.name); return `<div class="card" data-i="${i}"><div class="row">${filaMini(e.name)}<h2 class="grow" data-ej="${esc(e.name)}">${esc(nombreEs(e.name))}</h2><button data-a="quitar" aria-label="Quitar ejercicio">✕</button></div>
    ${CABECERA}${e.sets.map((s, j) => `<div class="fila ${s.done ? 'done' : ''}" data-j="${j}"><button data-a="tipo" title="Tocar para marcar calentamiento">${s.type === 'warmup' ? 'C' : j + 1}<small>${prev[j] ? prev[j].reps + '×' + fmt(prev[j].kg, prev[j].kg % 1 ? 1 : 0) : ''}</small></button>${celdas(e, s, j)}<button data-a="ok" aria-label="Serie hecha">✓</button></div>`).join('')}
    <div class="row pie"><button data-a="mas" class="grow">+ Serie</button><button data-a="menos">− Serie</button></div>
    <label class="cambio">Descanso al cambiar de ejercicio (s)<input inputmode="numeric" data-r="restNext" value="${dCambio(e)}"></label></div>`; }).join('') +
    `<button class="wide" id="add">Añadir ejercicio</button><button class="wide pri" id="fin">Terminar entreno</button><button class="wide" id="no">Descartar</button>`;
  $('#at').oninput = ev => { a.title = ev.target.value; guardar(); };
  $('#add').onclick = () => elegirEjercicio(n => { const p = anterior(n); a.exercises.push({ name: n, notes: '', sets: (p.length ? p : [{ kg: 0, reps: 10 }]).map(s => ({ type: s.type || 'normal', kg: s.kg, reps: s.reps, done: false })) }); guardar(); render(); });
  $('#fin').onclick = terminar;
  $('#no').onclick = () => { if (confirm('¿Descartar este entreno?')) { S.active = null; pararDescanso(); guardar(); render(); } };
  v.querySelectorAll('.card[data-i]').forEach(c => {
    const e = a.exercises[c.dataset.i];
    c.oninput = ev => { const d = ev.target.dataset.r, f = ev.target.dataset.f; if (d) e[d] = num(ev.target.value); else e.sets[ev.target.closest('[data-j]').dataset.j][f] = num(ev.target.value); if (d || f === 'rest') recordarDescanso(e); guardar(); };
    c.onclick = ev => {
      const b = ev.target.closest('[data-a]'); if (!b) { const h = ev.target.closest('h2, [data-ver]'); if (h) detalleEjercicio(e.name); return; }
      const s = e.sets[b.closest('[data-j]')?.dataset.j];
      if (b.dataset.a === 'ok') { s.done = !s.done; if (!s.done) pararDescanso();
        else if (e.sets.some(x => !x.done)) descansar(s.rest ?? dSerie(e), 'Descanso entre series', 'serie');
        else if (a.exercises.some(x => x.sets.some(y => !y.done))) descansar(dCambio(e), 'Cambio de ejercicio', 'ejercicio');
        else pararDescanso(); }
      if (b.dataset.a === 'tipo') s.type = s.type === 'warmup' ? 'normal' : 'warmup';
      if (b.dataset.a === 'mas') { const u = e.sets.at(-1); e.sets.push({ type: 'normal', kg: u?.kg || 0, reps: u?.reps || 10, rest: u?.rest, done: false }); }
      if (b.dataset.a === 'menos') e.sets.pop();
      if (b.dataset.a === 'quitar') { if (!confirm('¿Quitar ' + nombreEs(e.name) + '?')) return; a.exercises.splice(c.dataset.i, 1); }
      guardar(); const y = scrollY; render(); scrollTo(0, y);
    };
  });
}

function editarRutina(r) {
  const d = $('#dlg'), c = structuredClone(r || { id: uid('r'), name: 'Nueva rutina', exercises: [] });
  const pinta = () => {
    d.innerHTML = `<div class="row"><input id="rn" class="grow" value="${esc(c.name)}" aria-label="Nombre"><button id="bx">Cerrar</button></div>
    ${c.exercises.map((e, i) => `<div class="ej" data-i="${i}"><div class="row"><b class="grow">${esc(nombreEs(e.name))}</b><button data-a="up" aria-label="Subir">↑</button><button data-a="rm" aria-label="Quitar">✕</button></div>
    ${CABECERA}${e.sets.map((s, j) => `<div class="fila" data-j="${j}"><span>${j + 1}</span>${celdas(e, s, j)}<button data-a="fuera" aria-label="Quitar serie">−</button></div>`).join('')}
    <button class="wide" data-a="mas">+ Serie</button>
    <label class="cambio">Descanso al cambiar de ejercicio (s)<input inputmode="numeric" data-f="restNext" value="${dCambio(e)}"></label></div>`).join('')}
    <button class="wide" id="ra">Añadir ejercicio</button><button class="wide pri" id="rg">Guardar</button>${r ? '<button class="wide" id="rb">Borrar rutina</button>' : ''}`;
    $('#bx').onclick = () => d.close(); $('#rn').oninput = ev => c.name = ev.target.value;
    d.querySelectorAll('.ej').forEach(it => {
      const e = c.exercises[it.dataset.i];
      it.onchange = ev => { const f = ev.target.dataset.f; if (!f) return; const val = num(ev.target.value); if (f === 'restNext') e[f] = val; else e.sets[ev.target.closest('[data-j]').dataset.j][f] = val; };
      it.onclick = ev => {
        const a = ev.target.dataset.a, i = +it.dataset.i; if (!a) return;
        if (a === 'rm') c.exercises.splice(i, 1);
        if (a === 'up' && i) [c.exercises[i - 1], c.exercises[i]] = [c.exercises[i], c.exercises[i - 1]];
        if (a === 'mas') e.sets.push({ ...(e.sets.at(-1) || { type: 'normal', kg: 0, reps: 10 }) });
        if (a === 'fuera' && e.sets.length > 1) e.sets.splice(ev.target.closest('[data-j]').dataset.j, 1);
        const y = d.scrollTop; pinta(); d.scrollTop = y;
      };
    });
    $('#ra').onclick = () => { d.close(); elegirEjercicio(n => { c.exercises.push({ name: n, sets: [1, 2, 3, 4].map(() => ({ type: 'normal', kg: anterior(n)[0]?.kg || 0, reps: anterior(n)[0]?.reps || 10 })) }); pinta(); d.showModal(); }); };
    $('#rg').onclick = () => { c.upd = Date.now(); delete S.deleted[c.id]; fusionar('routines', [c]); guardar(); d.close(); render(); };
    if (r) $('#rb').onclick = () => { if (confirm('¿Borrar la rutina?')) { borrar('routines', r.id); d.close(); render(); } };
  };
  pinta(); d.showModal();
}

/* ---------- vistas ---------- */
const METRICAS = { peso: 'Peso (kg)', grasa: 'Grasa corporal (%)', musculo: 'Masa muscular (kg)', agua: 'Agua corporal (%)', hueso: 'Masa ósea (kg)', visceral: 'Grasa visceral (nivel)', bmr: 'Metabolismo basal (kcal)', imc: 'IMC', marina: 'Grasa por perímetros (%)', cintura: 'Cintura (cm)' };
const chips = (obj, sel, attr) => `<div class="chips">${Object.entries(obj).map(([k, n]) => `<button class="${k === sel ? 'on' : ''}" data-${attr}="${k}">${n}</button>`).join('')}</div>`;
const PERIODOS = { D: 'Diario', S: 'Semanal', M: 'Mensual', A: 'Anual' };
const volumen = w => w.exercises.flatMap(e => e.sets).filter(s => s.type !== 'warmup').reduce((a, s) => a + s.kg * s.reps, 0);
const nSeries = w => w.exercises.reduce((a, e) => a + e.sets.filter(s => s.type !== 'warmup').length, 0);
const ultimoPesaje = () => [...S.scale].sort((a, b) => b.t - a.t);

const VISTAS = {
  inicio(v) {
    const p = ultimoPesaje(), u = p[0] && compose(p[0], S.perfil), semana = clave(Date.now(), 'S'), ws = ordenados();
    const hace7 = p.filter(x => x.t > (p[0]?.t || 0) - 7 * 864e5).map(x => compose(x, S.perfil));
    const media = k => { const a = hace7.map(x => x[k]).filter(x => x != null); return a.reduce((s, x) => s + x, 0) / a.length; };
    const card = (t, val, sub) => `<div class="card"><div class="mut">${t}</div><div class="big">${val}</div><div class="mut">${sub}</div></div>`;
    v.innerHTML = (!S.scale.length && !S.workouts.length ? '<div class="card"><h2>Empieza cargando tus datos</h2><p>En Ajustes, usa «Restaurar o añadir copia» y elige <b>mis-datos.json</b>.</p></div>' : '') +
      (S.active ? '<button class="pri wide" data-ir="entrenar">Continuar entreno en curso</button>' : '') +
      `<div class="grid">${card('Peso', u ? fmt(u.peso) + ' kg' : '–', p[0] ? 'media 7 días ' + fmt(media('peso')) : '')}${card('Grasa corporal', u ? fmt(u.grasa) + ' %' : '–', p[0] ? 'media 7 días ' + fmt(media('grasa')) : '')}${card('Masa muscular', u ? fmt(u.musculo) + ' kg' : '–', p[0] ? fecha(p[0].t) : '')}${card('Entrenos esta semana', ws.filter(w => w.start >= semana).length, ws.length + ' en total')}</div>
      <div class="card"><h2>Últimos entrenos</h2>${ws.slice(0, 5).map(itemEntreno).join('') || '<p class="mut">Ninguno todavía.</p>'}</div>`;
  },
  entrenar(v) {
    if (S.active) return vistaActiva(v);
    v.innerHTML = `<button class="pri wide" id="vacio">Empezar entreno vacío</button>
    <div class="card" style="margin-top:12px"><h2>Rutinas</h2>${[...S.routines].sort((a, b) => a.name.localeCompare(b.name)).map(r => `<div class="item" data-r="${esc(r.id)}"><div><b>${esc(r.name)}</b><div class="mut">${r.exercises.map(e => esc(nombreEs(e.name))).join(', ')}</div></div><button data-a="ed">Editar</button><button class="pri" data-a="go">Empezar</button></div>`).join('')}<button class="wide" id="nr">Nueva rutina</button></div>
    <div class="card"><h2>Descansos por defecto</h2><div class="campos dos"><label>Entre series (s)<input inputmode="numeric" data-d="descanso" value="${S.perfil.descanso}"></label><label>Entre ejercicios (s)<input inputmode="numeric" data-d="descansoEj" value="${S.perfil.descansoEj}"></label></div><p class="mut">Cada serie y cada ejercicio puede tener los suyos desde la rutina o durante el entreno.</p><div class="row"><button data-son="serie" class="grow">🔔 Aviso entre series</button><button data-son="ejercicio" class="grow">🔔 Aviso entre ejercicios</button></div></div>
    <div class="card"><h2>Actualizar desde Hevy</h2><label class="btn wide">Importar CSV de Hevy<input type="file" accept=".csv,text/csv" id="hv" hidden></label></div>
    ${chips(PERIODOS, periodo, 'p')}${chips({ vol: 'Volumen', series: 'Series', ses: 'Entrenos' }, metEntreno, 'e')}<div id="ge"></div>
    <div class="card"><h2>Historial</h2>${ordenados().slice(0, 40).map(itemEntreno).join('')}</div>`;
    const f = { vol: volumen, series: nSeries, ses: () => 1 }[metEntreno];
    grafica($('#ge'), { vol: 'Volumen total (kg)', series: 'Series efectivas', ses: 'Entrenos' }[metEntreno], agrupar(S.workouts.map(w => ({ t: w.start, v: f(w) })), periodo, true), periodo, true, 0);
    $('#vacio').onclick = () => empezar();
    v.querySelectorAll('[data-son]').forEach(b => b.onclick = () => probarAviso(b.dataset.son));
    $('#hv').onchange = ev => importar('hevy', ev.target.files[0]);
    v.querySelectorAll('[data-d]').forEach(i => i.onchange = () => { S.perfil[i.dataset.d] = num(i.value); guardar(); }); $('#nr').onclick = () => editarRutina();
    v.querySelectorAll('.item[data-r]').forEach(el => el.onclick = ev => { const r = S.routines.find(x => x.id === el.dataset.r); if (ev.target.dataset.a === 'go') empezar(r); else editarRutina(r); });
  },
  ejercicios(v) {
    v.innerHTML = `<div class="row"><input id="q" class="grow" placeholder="Buscar ejercicio" value="${esc(filtro.q)}">${selectorMusculo('m', filtro.m)}</div><div class="card" style="margin-top:10px" id="le"></div>`;
    const u = usos(), pinta = () => $('#le').innerHTML = listaEjercicios(filtro.q, filtro.m).slice(0, 250).map(e => filaEj(e, u[e.name] ? ` · ${u[e.name]} sesiones` : '')).join('') || '<p class="mut">Sin resultados.</p>';
    pinta(); $('#q').oninput = ev => { filtro.q = ev.target.value; pinta(); }; $('#m').onchange = ev => { filtro.m = ev.target.value; pinta(); };
    $('#le').onclick = ev => { const x = ev.target.closest('[data-ej]'); if (x) detalleEjercicio(x.dataset.ej); };
  },
  cuerpo(v) {
    const per = [...S.perim].sort((a, b) => a.t - b.t);
    const puntos = metrica === 'marina' ? per.map(x => ({ t: x.t, v: marina(S.perfil, x) })) : metrica === 'cintura' ? per.map(x => ({ t: x.t, v: x.cintura || null })) : S.scale.map(m => ({ t: m.t, v: compose(m, S.perfil)[metrica] }));
    const ult = per.at(-1) || {};
    v.innerHTML = chips(PERIODOS, periodo, 'p') + chips(METRICAS, metrica, 'm') + `<div id="gc"></div>
    <div class="card"><h2>Perímetros</h2><p class="mut">${per.length ? 'Última medición: ' + fecha(ult.t) + (Date.now() - ult.t > 7 * 864e5 ? ' · toca medir' : '') : 'Sin mediciones.'}</p>
    <div class="row">${['cuello', 'cintura', 'cadera'].map(k => `<label class="grow">${k} (cm)<br><input style="width:100%" inputmode="decimal" id="p-${k}" value="${ult[k] || ''}"></label>`).join('')}</div><button class="wide" id="gp">Guardar medidas de hoy</button></div>`;
    grafica($('#gc'), METRICAS[metrica], agrupar(puntos, periodo), periodo, false, metrica === 'bmr' || metrica === 'visceral' ? 0 : 1);
    $('#gp').onclick = () => { const t = clave(Date.now(), 'D'); fusionar('perim', [{ id: 'p' + t, t, cuello: num($('#p-cuello').value), cintura: num($('#p-cintura').value), cadera: num($('#p-cadera').value), upd: Date.now() }]); guardar(); render(); };
  },
  ajustes(v) {
    const p = S.perfil, o = (val, txt) => `<option value="${val}" ${p.metodo === val ? 'selected' : ''}>${txt}</option>`;
    v.innerHTML = `<div class="card"><h2>Perfil</h2><p class="mut">Versión 9 · Catálogo: ${CAT.length} ejercicios (${CAT.filter(e => e.pose).length} animados) · Animaciones descargadas: ${Object.keys(ANIM).filter(k => k.startsWith('a-')).length}</p><div class="row"><label class="grow">Altura (cm)<br><input data-k="altura" inputmode="numeric" value="${p.altura}" style="width:100%"></label><label class="grow">Edad<br><input data-k="edad" inputmode="numeric" value="${p.edad}" style="width:100%"></label><label class="grow">Sexo<br><select data-k="sexo"><option ${p.sexo === 'H' ? 'selected' : ''}>H</option><option ${p.sexo === 'M' ? 'selected' : ''}>M</option></select></label></div>
    <p><label>Cálculo de composición<br><select data-k="metodo" style="width:100%">${o('xiaomi', 'Xiaomi (dos impedancias)')}${o('factor', 'openScale × factor')}${o('raw', 'openScale sin corregir')}</select></label></p>
    <div class="row"><label class="grow">Factor<br><input data-k="factor" inputmode="decimal" value="${p.factor}" style="width:100%"></label></div></div>
    <div class="card"><h2>Importar</h2><p class="mut">Puedes repetir la importación: no duplica.</p>
    <label class="btn wide">CSV de Hevy<input type="file" accept=".csv,text/csv" data-imp="hevy" hidden></label>
    <label class="btn wide">CSV de openScale<input type="file" accept=".csv,text/csv" data-imp="scale" hidden></label></div>
    <div class="card"><h2>Sincronización con Google</h2><p class="mut">Pega la dirección de tu script (termina en ?k=tu-clave).</p><input id="url" style="width:100%" value="${esc(S.sync.url)}" placeholder="https://script.google.com/macros/s/…/exec?k=…"><label class="row" style="margin-top:8px"><input type="checkbox" id="wf" ${S.sync.wifi !== false ? 'checked' : ''}> Sincronización automática solo con wifi</label><button class="wide pri" id="sy">Sincronizar ahora</button><p class="mut">${S.sync.last ? 'Última: ' + new Date(S.sync.last).toLocaleString('es-ES') : 'Nunca sincronizado.'}</p></div>
    <div class="card"><h2>Copia de seguridad</h2><button class="wide" id="ex">Descargar copia</button><label class="btn wide">Restaurar o añadir copia<input type="file" accept=".json" data-imp="json" hidden></label></div>`;
    v.querySelectorAll('[data-k]').forEach(i => i.onchange = () => { const k = i.dataset.k; S.perfil[k] = k === 'sexo' || k === 'metodo' ? i.value : num(i.value) || S.perfil[k]; guardar(); });
    v.querySelectorAll('[data-imp]').forEach(i => i.onchange = () => importar(i.dataset.imp, i.files[0]));
    $('#url').onchange = ev => { S.sync.url = ev.target.value.trim(); guardar(); };
    $('#wf').onchange = ev => { S.sync.wifi = ev.target.checked; guardar(); };
    $('#sy').onclick = () => sincronizar(false);
    $('#ex').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ ...S, sync: { url: '', last: 0 }, active: null })], { type: 'application/json' })); a.download = 'copia-progreso-' + new Date().toISOString().slice(0, 10) + '.json'; a.click(); };
  }
};
const itemEntreno = w => `<div class="item" data-w="${esc(w.id)}"><div><b>${esc(w.title)}</b><div class="mut">${fecha(w.start)} · ${nSeries(w)} series · ${fmt(volumen(w), 0)} kg</div></div></div>`;
function detalleEntreno(id) {
  const w = S.workouts.find(x => x.id === id), d = $('#dlg'); if (!w) return;
  d.innerHTML = `<div class="row"><h2 class="grow">${esc(w.title)}</h2><button id="bx">Cerrar</button></div><p class="mut">${fecha(w.start)} · ${Math.round((w.end - w.start) / 60000)} min</p>${w.exercises.map(e => `<p><b>${esc(nombreEs(e.name))}</b><br><span class="mut">${e.sets.map(s => `${s.kg ? fmt(s.kg, s.kg % 1 ? 1 : 0) + ' kg × ' : ''}${s.reps || (s.sec ? s.sec + ' s' : 0)}`).join(' · ')}</span></p>`).join('')}<button class="wide pri" id="rep">Repetir este entreno</button><button class="wide" id="del">Borrar</button>`;
  $('#bx').onclick = () => d.close();
  $('#rep').onclick = () => { d.close(); empezar({ name: w.title, exercises: w.exercises }); };
  $('#del').onclick = () => { if (confirm('¿Borrar este entreno?')) { borrar('workouts', id); d.close(); render(); } };
  d.showModal();
}

async function importar(tipo, file) {
  if (!file) return;
  try {
    const txt = await file.text(); let msg;
    if (tipo === 'json') {
      const j = JSON.parse(txt);
      Object.assign(S.deleted, j.deleted || {});
      const n = ['workouts', 'routines', 'scale', 'perim', 'custom'].map(c => fusionar(c, j[c]));
      Object.assign(S.videos, j.videos || {}); S.anim = { ...S.anim, ...j.anim }; if (j.perfil) Object.assign(S.perfil, j.perfil);
      msg = `Añadidos: ${n[0]} entrenos, ${n[2]} pesajes.`;
    } else {
      const rows = parseCSV(txt);
      const items = tipo === 'hevy' ? hevyWorkouts(rows) : scaleRows(rows);
      if (!items.length) throw new Error('El archivo no tiene datos reconocibles.');
      msg = `Leídos ${items.length}, nuevos ${fusionar(tipo === 'hevy' ? 'workouts' : 'scale', items)}.`;
    }
    rutinasDesdeHistorial(); await guardar(); render(); alert(msg);
  } catch (e) { alert('No se pudo importar: ' + e.message); }
}

/* ---------- sincronización (solo cuando hay conexión) ---------- */
let sincronizando = false;
async function sincronizar(callada) {
  const red = navigator.connection?.type;
  if (callada && S.sync.wifi !== false && red && red !== 'wifi') return;
  if (!S.sync.url || !navigator.onLine || sincronizando) { if (!callada) alert(!S.sync.url ? 'Falta la dirección del script.' : 'No hay conexión.'); return; }
  sincronizando = true; $('#estado').textContent = 'Sincronizando…';
  try {
    const { workouts, routines, scale, perim, custom, deleted, videos } = S;
    const res = await fetch(S.sync.url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ app: 'sync', workouts, routines, scale, perim, custom, deleted, videos }) });
    const j = await res.json(); if (!j.ok) throw new Error(j.error || 'respuesta no válida');
    Object.assign(S.deleted, j.data.deleted);
    for (const c of ['workouts', 'routines', 'scale', 'perim', 'custom']) fusionar(c, j.data[c]);
    S.videos = { ...j.data.videos, ...S.videos };
    rutinasDesdeHistorial(); S.sync.last = Date.now(); await guardar();
    $('#estado').textContent = 'Sincronizado';
    if (!S.active && !$('#dlg').open && !document.activeElement?.matches('input,select')) render();
  } catch (e) { $('#estado').textContent = 'Sin sincronizar'; if (!callada) alert('Error al sincronizar: ' + e.message); }
  sincronizando = false;
}

/* ---------- arranque ---------- */
const TABS = { inicio: 'Inicio', entrenar: 'Entrenar', ejercicios: 'Ejercicios', cuerpo: 'Cuerpo', ajustes: 'Ajustes' };
function render() {
  $('#titulo').textContent = TABS[tab];
  $('#nav').innerHTML = Object.entries(TABS).map(([k, n]) => `<button class="${k === tab ? 'on' : ''}" data-ir="${k}">${n}</button>`).join('');
  VISTAS[tab]($('#vista'));
}
function ir(t) { tab = t; render(); scrollTo(0, 0); }
document.addEventListener('click', ev => {
  const i = ev.target.closest('[data-ir]'); if (i) return ir(i.dataset.ir);
  const p = ev.target.closest('[data-p]'); if (p) { periodo = p.dataset.p; return render(); }
  const m = ev.target.closest('[data-m]'); if (m) { metrica = m.dataset.m; return render(); }
  const e = ev.target.closest('[data-e]'); if (e) { metEntreno = e.dataset.e; return render(); }
  const w = ev.target.closest('[data-w]'); if (w) detalleEntreno(w.dataset.w);
});
(async () => {
  const g = await leer(); if (g) S = { ...S, ...g, perfil: { ...S.perfil, ...g.perfil } };
  try { CAT = await (await fetch('exercises.json')).json(); } catch { CAT = []; }
  try { ANIM = await (await fetch('media.json')).json(); } catch { ANIM = {}; }
  render();
  if (location.search.includes('compartido')) {
    history.replaceState(null, '', './');
    const c = await caches.open('compartido'), r = await c.match('archivo');
    if (r) { const txt = await r.text(); await c.delete('archivo'); const head = txt.slice(0, 500); await importar(head.includes('exercise_title') ? 'hevy' : head.includes('WEIGHT') ? 'scale' : 'json', new File([txt], 'compartido')); }
  }
  navigator.storage?.persist?.();
  if ('serviceWorker' in navigator) { if (!navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', () => render(), { once: true }); navigator.serviceWorker.register('sw.js'); }
  sincronizar(true);
  addEventListener('online', () => sincronizar(true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(true); });
})();
