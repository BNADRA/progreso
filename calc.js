// Fórmulas de la S400 (Xiaomi Home). Portado a JS de dckiller51/bodymiscale
// (metrics/xiaomi_home.py), licencia Apache-2.0, ingeniería inversa de RX14. Ver NOTICE.txt.
const r01 = x => (x >= 0 ? Math.floor(x * 10 + .5) : Math.ceil(x * 10 - .5)) / 10;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const reg = (k, h, w, a, b) => (k[0]*h + k[1]*w + k[2]*a + k[3]*b + k[4]*Math.sqrt(h) + k[5]*Math.sqrt(w) + k[6]*Math.sqrt(a) + k[7]*Math.sqrt(b) + k[8]) / 1e6;
const WATER=[2935892,149065,-468183,589094,-63286091,-778045,23941529,-29784715,424044966];
const BONE=[118543,26106,-45544,48749,-2271994,-155662,2151182,-2248649,12272558];
const SOLIDS=[160696,28769,-60093,65412,-3163648,-169504,2860478,-3043837,18045896];
const VISC=[-1849883,424124,366784,-455322,39648934,-359012,-20035428,24213934,-265509571];
function xiaomi(p, w, z1, z2) {
  const h = +p.altura, age = +p.edad, z50 = Math.max(z1, z2), z250 = Math.min(z1, z2);
  const c = p.sexo === 'M' ? [-0.3332,0.7509,0.0196,0.0072,22.7193] : [-0.3315,0.6216,0.0183,0.0085,22.554];
  const fat = clamp(100 * (c[0]*h + c[1]*w + c[2]*age + c[3]*z50 + c[4]) / w, 3, 55);
  const lbm = r01(w - r01(r01(fat) / 100 * w));
  const solids = r01(reg(SOLIDS,h,w,z50,z250));
  let water = r01(r01(reg(WATER,h,w,z50,z250)) + 3*w/100);
  water = r01(clamp(r01(water / w * 100), 20, 85) * w / 100);
  const prot = r01(clamp(r01((lbm - solids - water) / w * 100), 5, 32) * w / 100);
  const boneRaw = reg(BONE,h,w,z50,z250);
  const bone = r01(boneRaw) < .3 ? 0 : clamp(boneRaw, 0, 5);
  return {
    grasa: fat,
    agua: r01(lbm - solids - prot) / w * 100,
    hueso: bone,
    musculo: clamp(lbm - r01(bone), 7, 141.5),
    visceral: clamp(Math.floor(reg(VISC,h,w,z50,z250) + .5), 1, 59),
    bmr: Math.round(clamp(21.6 * lbm + 370, 400, 3500))
  };
}
// Valores que se muestran para un pesaje según el método elegido. Los datos brutos no se modifican.
function compose(m, p) {
  const imc = m.peso / Math.pow(p.altura / 100, 2);
  if (p.metodo === 'xiaomi' && m.z1 > 0 && m.z2 > 0) return { peso: m.peso, imc, ...xiaomi(p, m.peso, m.z1, m.z2) };
  const f = p.metodo === 'factor' ? +p.factor : 1;
  const grasa = m.grasa > 0 ? m.grasa * f : null;
  const hueso = m.hueso > 0 ? m.hueso : null;
  return { peso: m.peso, imc, grasa, agua: m.agua || null, hueso,
    musculo: p.metodo === 'factor' && grasa && hueso ? m.peso * (1 - grasa / 100) - hueso - 1.85 : (m.musculo ? m.peso * m.musculo / 100 : null),
    visceral: m.visceral || null, bmr: m.bmr || null };
}
function marina(p, per) {
  if (!per || !(per.cuello > 0) || !(per.cintura > 0)) return null;
  const L = Math.log10, h = +p.altura;
  if (p.sexo === 'M') return per.cadera > 0 ? 495 / (1.29579 - .35004*L(per.cintura + per.cadera - per.cuello) + .221*L(h)) - 450 : null;
  return 495 / (1.0324 - .19077*L(per.cintura - per.cuello) + .15456*L(h)) - 450;
}
if (typeof module !== 'undefined') module.exports = { xiaomi, compose, marina };
