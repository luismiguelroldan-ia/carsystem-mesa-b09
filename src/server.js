// API Carsystem 360 · MVP. La interfaz (public/) solo habla con esta API; nadie más toca la base.
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { open, seed, audit, param } = require('./db');
const { calcularPrecio, vigencia } = require('./pricing');
const { sembrarUsuarios, login, logout, sesion, requiere, V, cabeceras } = require('./security');
const { analizarSolicitud, responderPregunta } = require('./ai');
const { enviarCorreo, webhook } = require('./notify');
const { indicadores, rfm, campanas, inventario } = require('./analytics');

seed();
sembrarUsuarios();
const db = open();
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(cabeceras);
app.use(express.json({ limit: '20kb' }));
app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html' }));

const ahora = () => new Date().toISOString();
const hoy = () => new Date().toISOString().slice(0, 10);
const min = (a, b) => (new Date(b) - new Date(a)) / 60000;
const fmt = n => '$' + Math.round(n).toLocaleString('es-CO');
// horas siempre en hora de Colombia (el servidor de Render corre en UTC)
const TZ = { timeZone: 'America/Bogota' };
const horaCo = iso => new Date(iso).toLocaleString('es-CO', { ...TZ, dateStyle: 'long', timeStyle: 'short' });
const duracion = (a, b) => { const s = (new Date(b) - new Date(a)) / 1000; return s < 1.5 ? '1 segundo' : s < 60 ? Math.round(s) + ' segundos' : s < 3600 ? Math.round(s / 60) + ' minutos' : (s / 3600).toFixed(1).replace('.', ',') + ' horas'; };
const err = (res, e, code = 400) => res.status(code).json({ error: e.message || String(e) });
const CANALES = ['WhatsApp', 'Instagram', 'Facebook', 'Teléfono', 'Correo', 'Mostrador', 'Web'];

function contextoPrecio() {
  return {
    reglas: Object.fromEntries(db.prepare('SELECT segmento, descuento_pct FROM reglas_segmento').all().map(r => [r.segmento, r.descuento_pct])),
    ofertas: db.prepare('SELECT * FROM ofertas').all(),
    margenMinPct: +param('margen_minimo_pct', 20), hoy: hoy()
  };
}
function segmentoRfm(clienteId) { return rfm().find(r => r.cliente_id === clienteId)?.segmento_rfm || null; }

// ---------- público: catálogo ----------
app.get('/api/catalogo/filtros', (req, res) => {
  const rows = db.prepare('SELECT DISTINCT marca, linea, anio_desde, anio_hasta FROM compatibilidades ORDER BY marca, linea').all();
  const marcas = {};
  for (const r of rows) { (marcas[r.marca] ||= {})[r.linea] = [Math.min(marcas[r.marca][r.linea]?.[0] ?? 9999, r.anio_desde), Math.max(marcas[r.marca][r.linea]?.[1] ?? 0, r.anio_hasta)]; }
  res.json({ marcas, canales: CANALES });
});
app.get('/api/catalogo', (req, res) => {
  try {
    const marca = V.texto(req.query.marca, 'Marca', 40, false), linea = V.texto(req.query.linea, 'Línea', 60, false);
    const anio = req.query.anio ? V.entero(req.query.anio, 'Año', 1980, 2030) : null;
    const rows = db.prepare(`SELECT DISTINCT p.sku, p.nombre, p.categoria, p.marca AS fabricante, p.especificacion, p.garantia_meses, p.precio, p.existencias, p.compatibilidad_texto
      FROM productos p JOIN compatibilidades c ON c.sku = p.sku
      WHERE (? IS NULL OR c.marca = ? OR c.marca = 'Varios') AND (? IS NULL OR c.linea = ? OR c.marca = 'Varios')
        AND (? IS NULL OR (? BETWEEN c.anio_desde AND c.anio_hasta)) ORDER BY p.categoria, p.nombre`).all(marca, marca, linea, linea, anio, anio);
    res.json(rows.map(r => ({ ...r, disponible: r.existencias > 0, confirmar_asesor: /confirmar/i.test(r.compatibilidad_texto) })));
  } catch (e) { err(res, e); }
});
app.get('/api/campana/:codigo', (req, res) => {
  const c = db.prepare('SELECT codigo, nombre FROM campanas WHERE codigo = ?').get(String(req.params.codigo).toUpperCase());
  c ? res.json(c) : res.status(404).json({ error: 'Código de campaña no reconocido.' });
});

// ---------- público: solicitud de cotización ----------
let consecutivo = () => {
  const n = db.prepare("SELECT COUNT(*) n FROM cotizaciones WHERE historica = 0").get().n + 1;
  return 'C-' + String(n).padStart(4, '0');
};
app.post('/api/solicitudes', async (req, res) => {
  const recibida = ahora();
  let b;
  try {
    const x = req.body || {};
    if (x.acepta_datos !== true) throw new Error('Para cotizar debe autorizar el tratamiento de datos (Ley 1581 de 2012).');
    b = {
      nombre: V.texto(x.nombre, 'Nombre', 80), email: V.email(x.email), telefono: V.texto(x.telefono, 'Teléfono', 20, false),
      segmento: V.uno(x.segmento, 'Tipo de cliente', ['Taller', 'Particular']), canal: V.uno(x.canal, 'Canal', CANALES),
      sku: V.texto(x.sku, 'Producto', 10), cantidad: V.entero(x.cantidad ?? 1, 'Cantidad', 1, 50),
      vehiculo: V.texto(x.vehiculo, 'Vehículo', 80, false), mensaje: V.texto(x.mensaje, 'Mensaje', 500, false),
      campana: x.campana ? V.texto(String(x.campana).toUpperCase(), 'Campaña', 20) : null, seguimiento: x.acepta_seguimiento === true
    };
    if (b.campana && !db.prepare('SELECT 1 FROM campanas WHERE codigo = ?').get(b.campana)) b.campana = null;
  } catch (e) { return err(res, e); }
  const p = db.prepare('SELECT * FROM productos WHERE sku = ?').get(b.sku);
  if (!p) return res.status(404).json({ error: 'El producto no existe.' });

  // cliente: se identifica por correo; las autorizaciones quedan separadas
  let c = db.prepare('SELECT * FROM clientes WHERE email = ?').get(b.email);
  const token = crypto.randomBytes(16).toString('hex');
  if (!c) {
    const r = db.prepare('INSERT INTO clientes (nombre,email,telefono,segmento,acepta_datos,acepta_seguimiento,token_baja) VALUES (?,?,?,?,1,?,?)')
      .run(b.nombre, b.email, b.telefono, b.segmento, b.seguimiento ? 1 : 0, token);
    c = db.prepare('SELECT * FROM clientes WHERE id = ?').get(r.lastInsertRowid);
  } else {
    db.prepare('UPDATE clientes SET nombre=?, telefono=COALESCE(?,telefono), acepta_datos=1, acepta_seguimiento=?, token_baja=COALESCE(token_baja,?), baja=CASE WHEN ? THEN 0 ELSE baja END WHERE id=?')
      .run(b.nombre, b.telefono, b.seguimiento ? 1 : 0, token, b.seguimiento ? 1 : 0, c.id);
    c = db.prepare('SELECT * FROM clientes WHERE id = ?').get(c.id);
  }
  const codigo = consecutivo();
  const ab = Math.random() < .5 ? 'A' : 'B';

  if (p.existencias >= b.cantidad) {
    // respuesta automática: la API calcula precio y vigencia, registra la hora y envía el correo
    const pr = calcularPrecio(p, { segmento: c.segmento, credito: c.credito, rfm: segmentoRfm(c.id) }, contextoPrecio());
    const total = pr.unit * b.cantidad, vig = vigencia(recibida, +param('vigencia_dias', 3));
    const sug = db.prepare(`SELECT p2.sku, p2.nombre FROM compatibilidades c1 JOIN compatibilidades c2 ON c2.marca=c1.marca AND c2.linea=c1.linea AND c2.sku<>c1.sku
      JOIN productos p2 ON p2.sku=c2.sku WHERE c1.sku=? AND p2.existencias>0 AND p2.categoria<>? LIMIT 1`).get(p.sku, p.categoria);
    const respondida = ahora();
    const r = db.prepare(`INSERT INTO cotizaciones (codigo,cliente_id,sku,cantidad,canal,campana,vehiculo,mensaje,precio_unit,total,regla,vigencia_hasta,estado,automatica,sugerencia_sku,ab_version,recibida_en,respondida_en,minutos_respuesta)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'enviada',1,?,?,?,?,?)`).run(codigo, c.id, p.sku, b.cantidad, b.canal, b.campana, b.vehiculo, b.mensaje, pr.unit, total, pr.aplicadas.join(' · ') || 'Precio de lista', vig, sug?.sku || null, ab, recibida, respondida, min(recibida, respondida));
    const texto = `Hola ${b.nombre.split(' ')[0]},\n\nGracias por escribir a Carsystem. Su cotización ${codigo}:\n\nSolicitud recibida: ${horaCo(recibida)}\nRespondida: ${horaCo(respondida)} (en ${duracion(recibida, respondida)})\n\n${b.cantidad} × ${p.nombre} (${p.sku})\nPrecio unitario: ${fmt(pr.unit)}${pr.aplicadas.length ? ` (${pr.aplicadas.join(', ')})` : ''}\nTotal: ${fmt(total)} (domicilio aparte; se informa antes de enviar)\nVigencia: hasta ${horaCo(vig)}\nGarantía: ${p.garantia_meses} meses\n${sug ? `\nPara su vehículo también tenemos: ${sug.nombre} (${sug.sku}).\n` : ''}\nResponda este correo o escríbanos por WhatsApp para confirmar.\n\nCarsystem · Repuestos automotrices · Medellín`;
    const estado = await enviarCorreo({ cotizacion_id: r.lastInsertRowid, para: b.email, asunto: `Cotización ${codigo} · ${p.nombre}`, texto });
    audit(null, 'cotizacion_automatica', codigo, { sku: p.sku, total, correo: estado });
    return res.json({ codigo, automatica: true, precio_unit: pr.unit, total, vigencia_hasta: vig, regla: pr.aplicadas, correo: estado, segundos: Math.round(min(recibida, ahora()) * 600) / 10, sugerencia: sug || null });
  }
  // sin existencias: a la bandeja del asesor con urgencia y borrador de la IA
  const ia = await analizarSolicitud({ nombre: b.nombre, segmento: c.segmento, canal: b.canal, producto: p.nombre, sku: p.sku, cantidad: b.cantidad, vehiculo: b.vehiculo, mensaje: b.mensaje, reposicion_dias: p.reposicion_dias });
  db.prepare(`INSERT INTO cotizaciones (codigo,cliente_id,sku,cantidad,canal,campana,vehiculo,mensaje,estado,urgencia,borrador_ia,ia_version,ab_version,recibida_en)
    VALUES (?,?,?,?,?,?,?,?,'pendiente_asesor',?,?,?,?,?)`).run(codigo, c.id, p.sku, b.cantidad, b.canal, b.campana, b.vehiculo, b.mensaje, ia.urgencia, ia.borrador, ia.version + ' · ' + ia.fuente, ab, recibida);
  audit(null, 'cotizacion_a_bandeja', codigo, { sku: p.sku, urgencia: ia.urgencia });
  res.json({ codigo, automatica: false, mensaje: 'No hay existencias suficientes. Un asesor revisa su caso y le responde por correo.', urgencia: ia.urgencia });
});

app.post('/api/preguntas', async (req, res) => {
  try { res.json(await responderPregunta(V.texto(req.body?.pregunta, 'Pregunta', 400))); } catch (e) { err(res, e); }
});
app.get('/api/baja/:token', (req, res) => {
  const t = String(req.params.token);
  if (!/^[a-f0-9]{32}$/.test(t)) return res.status(400).send('Enlace no válido.');
  const r = db.prepare('UPDATE clientes SET baja = 1, acepta_seguimiento = 0 WHERE token_baja = ?').run(t);
  audit(null, 'baja_seguimiento', 'clientes', { cambios: r.changes });
  res.send(r.changes ? 'Listo: no le enviaremos más mensajes de seguimiento.' : 'Enlace no válido.');
});

// ---------- sesión ----------
app.post('/api/login', login);
app.post('/api/logout', logout);
app.get('/api/yo', (req, res) => { const s = sesion(req); s ? res.json({ usuario: s.usuario, rol: s.rol, nombre: s.nombre }) : res.status(401).json({ error: 'Sin sesión' }); });

// ---------- asesor y gerencia ----------
const LISTA = `SELECT q.*, p.nombre AS producto, p.existencias, p.reposicion_dias, c.nombre AS cliente, c.email, c.segmento
  FROM cotizaciones q JOIN productos p ON p.sku=q.sku LEFT JOIN clientes c ON c.id=q.cliente_id`;
app.get('/api/bandeja', requiere('asesor', 'gerencia'), (req, res) => {
  res.json(db.prepare(`${LISTA} WHERE q.estado='pendiente_asesor' ORDER BY CASE q.urgencia WHEN 'alta' THEN 0 WHEN 'media' THEN 1 ELSE 2 END, q.recibida_en`).all());
});
app.get('/api/cotizaciones', requiere('asesor', 'gerencia'), (req, res) => {
  const hist = req.query.historicas === '1' ? 1 : 0;
  res.json(db.prepare(`${LISTA} WHERE q.historica = ? ORDER BY q.recibida_en DESC LIMIT 300`).all(hist));
});
app.post('/api/cotizaciones/:id/responder', requiere('asesor', 'gerencia'), async (req, res) => {
  try {
    const id = V.entero(req.params.id, 'Cotización', 1, 1e9);
    const texto = V.texto(req.body?.texto, 'Respuesta', 1500);
    const q = db.prepare(`${LISTA} WHERE q.id = ?`).get(id);
    if (!q || q.estado !== 'pendiente_asesor') throw new Error('La cotización no está pendiente.');
    const p = db.prepare('SELECT * FROM productos WHERE sku = ?').get(q.sku);
    const c = db.prepare('SELECT * FROM clientes WHERE id = ?').get(q.cliente_id);
    const pr = calcularPrecio(p, { segmento: c.segmento, credito: c.credito, rfm: segmentoRfm(c.id) }, contextoPrecio());
    const t = ahora(), vig = vigencia(t, +param('vigencia_dias', 3));
    const cuerpo = texto.replaceAll('{PRECIO}', fmt(pr.unit)) + `\n\nCotización ${q.codigo}: ${q.cantidad} × ${p.nombre}, ${fmt(pr.unit)} c/u, total ${fmt(pr.unit * q.cantidad)}.\nSolicitud recibida: ${horaCo(q.recibida_en)} · respondida: ${horaCo(t)} (en ${duracion(q.recibida_en, t)})\nVigencia: hasta ${horaCo(vig)}`;
    db.prepare(`UPDATE cotizaciones SET estado='enviada', precio_unit=?, total=?, regla=?, vigencia_hasta=?, respondida_en=?, minutos_respuesta=?, asesor=? WHERE id=?`)
      .run(pr.unit, pr.unit * q.cantidad, pr.aplicadas.join(' · ') || 'Precio de lista', vig, t, min(q.recibida_en, t), req.user.usuario, id);
    const estado = await enviarCorreo({ cotizacion_id: id, para: q.email, asunto: `Cotización ${q.codigo} · ${p.nombre}`, texto: cuerpo });
    audit(req.user, 'respuesta_asesor', q.codigo, { correo: estado, editado: texto !== q.borrador_ia });
    res.json({ ok: true, correo: estado });
  } catch (e) { err(res, e); }
});
app.post('/api/cotizaciones/:id/cerrar', requiere('asesor', 'gerencia'), (req, res) => {
  try {
    const id = V.entero(req.params.id, 'Cotización', 1, 1e9);
    const resultado = V.uno(req.body?.resultado, 'Resultado', ['ganada', 'perdida']);
    const motivo = resultado === 'perdida' ? V.uno(req.body?.motivo, 'Motivo de pérdida', ['Precio', 'Compró a competidor', 'Respuesta tardía', 'Sin seguimiento', 'Sin disponibilidad', 'Compatibilidad', 'Otro']) : null;
    const q = db.prepare('SELECT * FROM cotizaciones WHERE id = ? AND historica = 0').get(id);
    if (!q) throw new Error('Cotización no encontrada.');
    if (q.estado === 'ganada' || q.estado === 'perdida') throw new Error('La cotización ya está cerrada.');
    db.exec('BEGIN');
    try {
      if (resultado === 'ganada') {
        const p = db.prepare('SELECT existencias FROM productos WHERE sku = ?').get(q.sku);
        if (p.existencias < q.cantidad) throw new Error(`Solo hay ${p.existencias} unidades: no se puede cerrar como ganada.`);
        db.prepare('UPDATE productos SET existencias = existencias - ? WHERE sku = ?').run(q.cantidad, q.sku);
        db.prepare("INSERT INTO movimientos (sku,tipo,cantidad,referencia,usuario) VALUES (?,'venta',?,?,?)").run(q.sku, -q.cantidad, q.codigo, req.user.usuario);
      }
      db.prepare('UPDATE cotizaciones SET estado=?, motivo_perdida=?, venta_cruzada=?, recuperada=?, cerrada_en=?, asesor=COALESCE(asesor,?) WHERE id=?')
        .run(resultado, motivo, req.body?.venta_cruzada === true && resultado === 'ganada' ? 1 : 0, resultado === 'ganada' && q.recordatorios > 0 ? 1 : 0, ahora(), req.user.usuario, id);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    audit(req.user, 'cierre_' + resultado, q.codigo, { motivo });
    if (q.campana) revisarRoas(q.campana).catch(e => console.error('[roas]', e.message));
    res.json({ ok: true });
  } catch (e) { err(res, e); }
});
app.get('/api/mensajes', requiere('asesor', 'gerencia'), (req, res) => res.json(db.prepare('SELECT * FROM mensajes ORDER BY id DESC LIMIT 100').all()));
app.get('/api/indicadores', requiere('asesor', 'gerencia'), (req, res) => res.json(indicadores()));
app.get('/api/inventario', requiere('asesor', 'gerencia'), (req, res) => res.json(inventario()));

// ---------- solo gerencia ----------
app.put('/api/productos/:sku/precio', requiere('gerencia'), (req, res) => {
  try {
    const sku = V.texto(req.params.sku, 'SKU', 10), precio = V.entero(req.body?.precio, 'Precio', 1000, 20000000);
    const p = db.prepare('SELECT precio, costo FROM productos WHERE sku = ?').get(sku);
    if (!p) throw new Error('Producto no encontrado.');
    const piso = Math.ceil(p.costo * (1 + +param('margen_minimo_pct', 20) / 100));
    if (precio < piso) throw new Error(`El precio no puede quedar por debajo del margen mínimo (${fmt(piso)}).`);
    db.prepare('UPDATE productos SET precio = ? WHERE sku = ?').run(precio, sku);
    audit(req.user, 'cambio_precio', sku, { antes: p.precio, despues: precio });
    res.json({ ok: true });
  } catch (e) { err(res, e); }
});
app.get('/api/rfm', requiere('gerencia'), (req, res) => res.json(rfm()));
app.get('/api/campanas', requiere('gerencia'), (req, res) => res.json(campanas()));

// Alerta de Marketing: cuando el ROAS de una campaña cae bajo ROAS_UMBRAL se avisa al webhook (Make u otro),
// como máximo una vez cada 24 h por campaña.
async function revisarRoas(solo = null) {
  const avisadas = [];
  for (const c of campanas().filter(c => c.alerta && (!solo || c.codigo === solo))) {
    const reciente = db.prepare(`SELECT 1 FROM mensajes WHERE tipo='webhook' AND asunto='alerta_roas' AND cuerpo LIKE ? AND fecha > datetime('now','-1 day')`).get(`%"${c.codigo}"%`);
    if (reciente) continue;
    await webhook('alerta_roas', { campana: c.codigo, nombre: c.nombre, roas: c.roas, umbral: +(process.env.ROAS_UMBRAL || 3), inversion: c.inversion, ventas: c.ventas, costo_por_venta: c.costo_por_venta });
    audit(null, 'alerta_roas', c.codigo, { roas: c.roas });
    avisadas.push(c.codigo);
  }
  return avisadas;
}
app.post('/api/campanas/alertas', requiere('gerencia'), async (req, res) => {
  try { res.json({ avisadas: await revisarRoas() }); } catch (e) { err(res, e, 500); }
});
app.get('/api/auditoria', requiere('gerencia'), (req, res) => res.json(db.prepare('SELECT * FROM auditoria ORDER BY id DESC LIMIT 200').all()));
app.post('/api/respaldo', requiere('gerencia'), (req, res) => {
  const f = require('../scripts/respaldo').respaldar();
  audit(req.user, 'respaldo', 'base', { archivo: path.basename(f) });
  res.json({ ok: true, archivo: path.basename(f) });
});

// ---------- Power BI: solo lectura con token ----------
const BI = {
  cotizaciones: () => db.prepare(`SELECT q.codigo, q.recibida_en, q.respondida_en, q.minutos_respuesta, q.canal, q.campana, q.estado, q.motivo_perdida, q.automatica, q.total, q.ab_version, q.recordatorios, q.recuperada, q.venta_cruzada, q.historica, c.segmento, q.sku FROM cotizaciones q LEFT JOIN clientes c ON c.id=q.cliente_id`).all(),
  indicadores: () => indicadores().lista,
  campanas: () => campanas(),
  inventario: () => inventario()
};
app.get('/api/bi/:tabla', (req, res) => {
  const tok = process.env.BI_TOKEN;
  const dado = String(req.query.token || req.headers['x-bi-token'] || '');
  if (!tok || dado.length !== tok.length || !crypto.timingSafeEqual(Buffer.from(dado), Buffer.from(tok))) return res.status(401).json({ error: 'Token de lectura inválido.' });
  const f = BI[req.params.tabla];
  f ? res.json(f()) : res.status(404).json({ error: 'Tablas: ' + Object.keys(BI).join(', ') });
});

// ---------- seguimiento automático (relacionamiento) ----------
// Máximo 2 recordatorios, solo a quien autorizó el seguimiento aparte y no pidió la baja. Versión A/B.
const SEG_MIN = () => +(process.env.SEGUIMIENTO_MINUTOS || 120);
const AB = {
  A: (n, q) => `Hola ${n}, ¿pudo revisar la cotización ${q.codigo} de ${q.producto}? Todavía la tenemos disponible para usted. Responda este correo y se la separamos hoy.`,
  B: (n, q) => `Hola ${n}, su ${q.producto} sigue en bodega, pero las existencias son limitadas. Confirme la cotización ${q.codigo} antes de que venza y se lo despachamos en la próxima ruta.`
};
async function seguimiento() {
  const pend = db.prepare(`${LISTA} WHERE q.historica=0 AND q.estado='enviada' AND q.recordatorios < 2 AND c.acepta_seguimiento=1 AND c.baja=0`).all();
  for (const q of pend) {
    const espera = SEG_MIN() * (q.recordatorios + 1);
    if (min(q.respondida_en, ahora()) < espera) continue;
    const cl = db.prepare('SELECT token_baja FROM clientes WHERE id=?').get(q.cliente_id);
    // Render define RENDER_EXTERNAL_URL con la URL pública del servicio
    const base = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${process.env.PORT || 3000}`;
    const texto = AB[q.ab_version || 'A'](q.cliente.split(' ')[0], q) + `\n\nSi no quiere recibir más mensajes: ${base}/api/baja/${cl.token_baja}`;
    db.prepare('UPDATE cotizaciones SET recordatorios = recordatorios + 1 WHERE id = ?').run(q.id);
    await enviarCorreo({ cotizacion_id: q.id, para: q.email, asunto: `Recordatorio · cotización ${q.codigo}`, texto, tipo: 'recordatorio', version: q.ab_version });
    await webhook('recordatorio', { cotizacion: q.codigo, version: q.ab_version, numero: q.recordatorios + 1, segmento: q.segmento, canal: q.canal });
    audit(null, 'recordatorio', q.codigo, { version: q.ab_version, numero: q.recordatorios + 1 });
  }
}
setInterval(() => seguimiento().catch(e => console.error('[seguimiento]', e.message)), 20000);

app.use((e, req, res, next) => { console.error(e); res.status(500).json({ error: 'Error interno.' }); });

const PORT = +(process.env.PORT || 3000);
if (require.main === module) app.listen(PORT, () => console.log(`Carsystem MVP en http://localhost:${PORT}  (seguimiento cada ${SEG_MIN()} min)`));
module.exports = { app, seguimiento };
