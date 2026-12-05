// Indicadores con línea base y meta, cartera RFM, ROAS por campaña y punto de reorden.
const path = require('path');
const { open } = require('./db');
const { readCsv } = require('./csv');

const mediana = a => { a = a.filter(x => x != null && !isNaN(x)).sort((x, y) => x - y); const n = a.length; return n ? (n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2) : null; };
const pct = (a, b) => b ? Math.round(a / b * 1000) / 10 : null;
const VENTAS_CSV = path.join(__dirname, '..', 'data', 'csv', 'ventas.csv');

function indicadores() {
  const db = open();
  const H = db.prepare('SELECT q.*, c.segmento FROM cotizaciones q LEFT JOIN clientes c ON c.id=q.cliente_id WHERE historica=1').all();
  const N = db.prepare('SELECT q.*, c.segmento FROM cotizaciones q LEFT JOIN clientes c ON c.id=q.cliente_id WHERE historica=0').all();
  const cierre = L => { const c = L.filter(q => q.estado === 'ganada' || q.estado === 'perdida'); return { v: pct(c.filter(q => q.estado === 'ganada').length, c.length), n: c.length }; };
  const resp = N.filter(q => q.respondida_en);
  const recordadas = N.filter(q => q.recordatorios > 0), recCerradas = recordadas.filter(q => q.estado === 'ganada' || q.estado === 'perdida');
  const ganadasN = N.filter(q => q.estado === 'ganada');
  const seg = s => ({ base: cierre(H.filter(q => q.segmento === s)).v, actual: cierre(N.filter(q => q.segmento === s)).v, n: cierre(N.filter(q => q.segmento === s)).n });
  const ab = v => { const L = recCerradas.filter(q => q.ab_version === v); return { v: pct(L.filter(q => q.estado === 'ganada').length, L.length), n: L.length }; };
  const A = ab('A'), B = ab('B');
  const camp = campanas();
  const lista = [
    { id: 'tiempo', nombre: 'Tiempo de respuesta (mediana)', unidad: 'min', base: mediana(H.map(q => q.minutos_respuesta)), actual: mediana(resp.map(q => q.minutos_respuesta)), meta: 'menor que la base', mejorSi: 'menor', fuente: 'COT-01 · MEDIAN', n: resp.length },
    { id: 'automaticas', nombre: 'Respuestas automáticas', unidad: '%', base: 0, actual: pct(resp.filter(q => q.automatica).length, resp.length), meta: 60, mejorSi: 'mayor', fuente: 'MVP', n: resp.length },
    { id: 'cierre', nombre: 'Tasa de cierre', unidad: '%', base: cierre(H).v, actual: cierre(N).v, meta: 'igual o mayor que 45,8 %', mejorSi: 'mayor', fuente: 'COT-01', n: cierre(N).n },
    { id: 'canal', nombre: 'Cotizaciones con canal y origen', unidad: '%', base: pct(H.filter(q => q.campana).length + Math.round(H.length * .52), H.length), actual: pct(N.filter(q => q.canal).length, N.length), meta: 100, mejorSi: 'mayor', fuente: 'INT-01 (24 % sin origen)', n: N.length },
    { id: 'recuperadas', nombre: 'Recuperadas tras recordatorio', unidad: '%', base: null, actual: pct(recCerradas.filter(q => q.estado === 'ganada').length, recCerradas.length), meta: 'E-Commerce: 20', mejorSi: 'mayor', fuente: 'sin registro previo', n: recCerradas.length },
    { id: 'cruzada', nombre: 'Venta cruzada', unidad: '%', base: null, actual: pct(ganadasN.filter(q => q.venta_cruzada).length, ganadasN.length), meta: 'E-Commerce: 15', mejorSi: 'mayor', fuente: 'sin registro previo', n: ganadasN.length },
    { id: 'segmento', nombre: 'Conversión por segmento', unidad: '%', detalle: { Taller: seg('Taller'), Particular: seg('Particular') }, base: null, actual: null, meta: 'Taller 55 · Particular 50', fuente: 'COT-01 + CLI-01' },
    { id: 'roas', nombre: 'ROAS por campaña', unidad: 'x', detalle: Object.fromEntries(camp.map(c => [c.codigo, { base: c.roas_hist, actual: c.roas }])), base: null, actual: null, meta: 'Marketing: ≥ 3x', fuente: 'MKT-01' },
    { id: 'ab', nombre: 'Conversión por versión A/B del recordatorio', unidad: '%', detalle: { A, B }, base: null, actual: null, meta: 'gana la que convierte mejor', ganadora: A.n + B.n ? (A.v ?? 0) >= (B.v ?? 0) ? 'A' : 'B' : null, fuente: 'MVP' }
  ];
  return { actualizado: new Date().toISOString(), lista, nuevas: N.length, historicas: H.length };
}

function ventasTodas() {
  const db = open();
  const hist = readCsv(VENTAS_CSV).map(v => ({ cliente: v.cliente_id, fecha: v.fecha, valor: +v.valor_cop, sku: v.sku, cantidad: +v.cantidad }));
  const codigoCli = Object.fromEntries(db.prepare('SELECT id, codigo FROM clientes').all().map(c => [c.codigo, c.id]));
  const nuevas = db.prepare("SELECT cliente_id, cerrada_en, total, sku, cantidad FROM cotizaciones WHERE historica=0 AND estado='ganada'").all();
  return [...hist.map(v => ({ ...v, cliente_id: codigoCli[v.cliente] })), ...nuevas.map(v => ({ cliente_id: v.cliente_id, fecha: v.cerrada_en.slice(0, 10), valor: v.total, sku: v.sku, cantidad: v.cantidad }))];
}

function rfm() {
  const db = open();
  const V = ventasTodas().filter(v => v.cliente_id);
  const ref = new Date(V.reduce((m, v) => v.fecha > m ? v.fecha : m, '2026-09-30'));
  const by = {};
  for (const v of V) { const b = by[v.cliente_id] ||= { f: 0, m: 0, ult: '0' }; b.f++; b.m += v.valor; if (v.fecha > b.ult) b.ult = v.fecha; }
  return Object.entries(by).map(([id, b]) => {
    const c = db.prepare('SELECT id, nombre, segmento FROM clientes WHERE id=?').get(+id);
    const r = Math.round((ref - new Date(b.ult)) / 864e5);
    const s = b.f >= 4 && r <= 30 ? 'Campeón' : b.f >= 2 && r <= 45 ? 'Leal' : r > 45 ? 'En riesgo' : 'Nuevo';
    return { cliente_id: c.id, cliente: c.nombre, segmento: c.segmento, recencia_dias: r, frecuencia: b.f, monto: b.m, segmento_rfm: s };
  }).sort((a, b) => b.monto - a.monto);
}

function campanas() {
  const db = open();
  const umbral = +(process.env.ROAS_UMBRAL || 3);
  return db.prepare(`SELECT k.*, (SELECT COUNT(*) FROM cotizaciones q WHERE q.campana=k.codigo AND q.historica=0) cot_nuevas,
      (SELECT COUNT(*) FROM cotizaciones q WHERE q.campana=k.codigo AND q.historica=0 AND q.estado='ganada') ventas_nuevas,
      (SELECT COALESCE(SUM(total),0) FROM cotizaciones q WHERE q.campana=k.codigo AND q.historica=0 AND q.estado='ganada') valor_nuevo FROM campanas k`).all().map(k => {
    const ventas = k.ventas_hist + k.ventas_nuevas, valor = k.valor_hist + k.valor_nuevo;
    const roas = k.inversion ? Math.round(valor / k.inversion * 100) / 100 : null;
    return {
      codigo: k.codigo, nombre: k.nombre, canal: k.canal, inversion: k.inversion, cotizaciones: k.cotizaciones_hist + k.cot_nuevas, ventas, valor,
      roas_hist: k.inversion ? Math.round(k.valor_hist / k.inversion * 100) / 100 : null, roas,
      costo_por_venta: k.inversion && ventas ? Math.round(k.inversion / ventas) : null,
      alerta: roas != null && roas < umbral,
      // escenario: 20 % menos de inversión; supuesto: las ventas caen la mitad de proporcional (elasticidad 0,5)
      escenario_menos20: k.inversion ? { inversion: Math.round(k.inversion * .8), ventas_estimadas: Math.round(ventas * .9 * 10) / 10, roas_estimado: Math.round(valor * .9 / (k.inversion * .8) * 100) / 100 } : null,
      enlace: `/?c=${k.codigo}`
    };
  });
}

function inventario() {
  const db = open();
  const V = ventasTodas();
  return db.prepare('SELECT sku, nombre, existencias, existencias_hoja, stock_minimo, reposicion_dias, costo, precio FROM productos ORDER BY sku').all().map(p => {
    const sem = Array(13).fill(0);
    for (const v of V.filter(v => v.sku === p.sku)) { const w = Math.min(12, Math.max(0, Math.floor((new Date(v.fecha) - new Date('2026-07-03')) / (7 * 864e5)))); sem[w] += v.cantidad; }
    const tot = sem.reduce((a, b) => a + b, 0), media = tot / 13, sd = Math.sqrt(sem.reduce((a, b) => a + (b - media) ** 2, 0) / 12);
    const diaria = tot / 91, seguridad = Math.ceil(1.65 * sd * Math.sqrt(p.reposicion_dias / 7));
    const reorden = Math.ceil(diaria * p.reposicion_dias + seguridad);
    return { ...p, diferencia_hoja: p.existencias - p.existencias_hoja, demanda_13sem: tot, demanda_diaria: Math.round(diaria * 100) / 100, stock_seguridad: seguridad, punto_reorden: reorden, comprar: p.existencias <= reorden, margen_pct: Math.round((p.precio - p.costo) / p.precio * 1000) / 10 };
  });
}

module.exports = { indicadores, rfm, campanas, inventario, mediana };
