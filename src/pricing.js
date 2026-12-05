// Reglas de precio de la API. Funciones puras: las pruebas de test/precios.test.js las ejercitan.
// La IA nunca fija precios: este módulo es la única fuente del precio.

/**
 * @param {object} p   producto { precio, costo }
 * @param {object} c   cliente { segmento, credito, rfm }
 * @param {object} ctx { reglas: {segmento: pct}, ofertas: [{codigo, descuento_pct, aplica_a, desde, hasta}], margenMinPct, hoy: 'YYYY-MM-DD' }
 */
function calcularPrecio(p, c, ctx) {
  const aplicadas = [];
  let pct = 0;
  const seg = c.segmento === 'Taller' ? (c.credito ? 'Taller credito' : 'Taller') : 'Particular';
  const base = ctx.reglas[seg] || 0;
  if (base) { pct += base; aplicadas.push(`${seg} -${base}%`); }
  if (c.rfm === 'Campeón' && ctx.reglas['RFM Campeon']) { pct += ctx.reglas['RFM Campeon']; aplicadas.push(`RFM Campeón -${ctx.reglas['RFM Campeon']}%`); }
  for (const o of ctx.ofertas || []) {
    if ((o.aplica_a === seg || o.aplica_a === c.segmento || o.aplica_a === 'Todos') && ctx.hoy >= o.desde && ctx.hoy <= o.hasta) {
      pct += o.descuento_pct; aplicadas.push(`${o.nombre || o.codigo} -${o.descuento_pct}%`);
    }
  }
  let unit = Math.round(p.precio * (1 - pct / 100) / 100) * 100;
  // margen mínimo sobre el costo: ninguna regla ni oferta lo rompe
  const piso = Math.ceil(p.costo * (1 + ctx.margenMinPct / 100) / 100) * 100;
  let topeMargen = false;
  if (unit < piso) { unit = piso; topeMargen = true; aplicadas.push(`tope de margen mínimo ${ctx.margenMinPct}%`); }
  if (unit > p.precio) unit = p.precio; // nunca por encima de la lista
  const margen = Math.round((unit - p.costo) / unit * 1000) / 10;
  return { unit, pctAplicado: pct, aplicadas, topeMargen, margenPct: margen };
}

function vigencia(desde, dias) {
  const d = new Date(desde); d.setDate(d.getDate() + dias); return d.toISOString();
}

module.exports = { calcularPrecio, vigencia };
