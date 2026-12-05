// Base relacional SQLite (módulo nativo de Node 22+): esquema, carga de los CSV y utilidades.
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const { readCsv } = require('./csv');

const ROOT = path.join(__dirname, '..');
const DB_FILE = process.env.DB_FILE || path.join(ROOT, 'data', 'carsystem.db');
const CSV_DIR = path.join(ROOT, 'data', 'csv');

let db;
function open() {
  if (db) return db;
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  db = new DatabaseSync(DB_FILE);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  return db;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY, usuario TEXT UNIQUE NOT NULL, nombre TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('gerencia','asesor')), salt TEXT NOT NULL, hash TEXT NOT NULL,
  activo INTEGER NOT NULL DEFAULT 1, creado TEXT NOT NULL DEFAULT (datetime('now')));

CREATE TABLE IF NOT EXISTS productos (
  sku TEXT PRIMARY KEY, nombre TEXT NOT NULL, categoria TEXT NOT NULL, marca TEXT, referencia TEXT,
  especificacion TEXT, garantia_meses INTEGER, proveedor TEXT,
  precio INTEGER NOT NULL CHECK (precio > 0), costo INTEGER NOT NULL CHECK (costo > 0),
  existencias INTEGER NOT NULL CHECK (existencias >= 0), existencias_hoja INTEGER,
  stock_minimo INTEGER NOT NULL, reposicion_dias INTEGER NOT NULL, compatibilidad_texto TEXT);

CREATE TABLE IF NOT EXISTS compatibilidades (
  id INTEGER PRIMARY KEY, sku TEXT NOT NULL REFERENCES productos(sku),
  marca TEXT NOT NULL, linea TEXT NOT NULL, anio_desde INTEGER NOT NULL, anio_hasta INTEGER NOT NULL, nota TEXT);

CREATE TABLE IF NOT EXISTS campanas (
  codigo TEXT PRIMARY KEY, campana_id TEXT, nombre TEXT NOT NULL, canal TEXT, inversion INTEGER NOT NULL DEFAULT 0,
  ventas_hist INTEGER NOT NULL DEFAULT 0, valor_hist INTEGER NOT NULL DEFAULT 0, cotizaciones_hist INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS clientes (
  id INTEGER PRIMARY KEY, codigo TEXT UNIQUE, nombre TEXT NOT NULL, email TEXT, telefono TEXT,
  segmento TEXT NOT NULL CHECK (segmento IN ('Taller','Particular')), credito INTEGER NOT NULL DEFAULT 0,
  acepta_datos INTEGER NOT NULL DEFAULT 0, acepta_seguimiento INTEGER NOT NULL DEFAULT 0, baja INTEGER NOT NULL DEFAULT 0,
  token_baja TEXT, creado TEXT NOT NULL DEFAULT (datetime('now')));

CREATE TABLE IF NOT EXISTS cotizaciones (
  id INTEGER PRIMARY KEY, codigo TEXT UNIQUE NOT NULL, cliente_id INTEGER REFERENCES clientes(id),
  sku TEXT NOT NULL REFERENCES productos(sku), cantidad INTEGER NOT NULL CHECK (cantidad > 0),
  canal TEXT NOT NULL, campana TEXT REFERENCES campanas(codigo), vehiculo TEXT, mensaje TEXT,
  precio_unit INTEGER, total INTEGER, regla TEXT, vigencia_hasta TEXT,
  estado TEXT NOT NULL CHECK (estado IN ('pendiente_asesor','enviada','ganada','perdida')),
  motivo_perdida TEXT, automatica INTEGER NOT NULL DEFAULT 0, urgencia TEXT, borrador_ia TEXT, ia_version TEXT,
  sugerencia_sku TEXT, venta_cruzada INTEGER NOT NULL DEFAULT 0, ab_version TEXT, recordatorios INTEGER NOT NULL DEFAULT 0,
  recuperada INTEGER NOT NULL DEFAULT 0, recibida_en TEXT NOT NULL, respondida_en TEXT, minutos_respuesta REAL,
  cerrada_en TEXT, asesor TEXT, historica INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS movimientos (
  id INTEGER PRIMARY KEY, sku TEXT NOT NULL REFERENCES productos(sku), tipo TEXT NOT NULL,
  cantidad INTEGER NOT NULL, referencia TEXT, usuario TEXT, fecha TEXT NOT NULL DEFAULT (datetime('now')));

CREATE TABLE IF NOT EXISTS mensajes (
  id INTEGER PRIMARY KEY, cotizacion_id INTEGER REFERENCES cotizaciones(id), tipo TEXT NOT NULL,
  destino TEXT, asunto TEXT, cuerpo TEXT, version TEXT, estado TEXT NOT NULL, detalle TEXT,
  fecha TEXT NOT NULL DEFAULT (datetime('now')));

CREATE TABLE IF NOT EXISTS auditoria (
  id INTEGER PRIMARY KEY, usuario TEXT, rol TEXT, accion TEXT NOT NULL, entidad TEXT, detalle TEXT,
  fecha TEXT NOT NULL DEFAULT (datetime('now')));

CREATE TABLE IF NOT EXISTS conocimiento (id INTEGER PRIMARY KEY, tema TEXT, pregunta TEXT NOT NULL, respuesta TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS reglas_segmento (
  segmento TEXT PRIMARY KEY, descuento_pct REAL NOT NULL, descripcion TEXT);

CREATE TABLE IF NOT EXISTS ofertas (
  codigo TEXT PRIMARY KEY, nombre TEXT NOT NULL, descuento_pct REAL NOT NULL, aplica_a TEXT NOT NULL,
  desde TEXT NOT NULL, hasta TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS parametros (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);
`;

// "Mazda 3 (2014–2019); Mazda 2 (2015–2020)" -> filas estructuradas de compatibilidad
const MARCAS = ['Chevrolet', 'Renault', 'Mazda', 'Toyota', 'Kia', 'Nissan'];
function parseCompat(sku, txt) {
  const out = [];
  let marcaPrev = null;
  for (let part of txt.split(';')) {
    part = part.trim(); if (!part) continue;
    const years = part.match(/\((\d{4})\s*[–-]\s*(\d{4})\)/) || part.match(/(\d{4})\s*[–-]\s*(\d{4})/);
    const desde = years ? +years[1] : 2008, hasta = years ? +years[2] : 2024;
    let marca = MARCAS.find(m => part.startsWith(m)) || (/^(CX-|Mazda)/.test(part) ? 'Mazda' : marcaPrev);
    if (/^Renault motor K4M/.test(part)) marca = 'Renault';
    if (!marca) continue;
    marcaPrev = marca;
    let resto = part.replace(marca, '').replace(/\(.*?\)/g, '').replace(/·.*$/, '').trim();
    if (/motor K4M/.test(part)) resto = 'Logan, Sandero, Duster (motor K4M)';
    const lineas = resto.split(/,| y /).map(s => s.replace(/\b(\d\.\d)(\/\d\.\d)?\b/g, '').replace(/4x2|GT|delantero.*$/g, m => m === 'GT' ? 'GT' : '').trim()).filter(Boolean);
    for (const l of lineas.length ? lineas : ['Varios']) out.push({ sku, marca, linea: l.replace(/\s+/g, ' '), desde, hasta, nota: part });
  }
  if (!out.length) out.push({ sku, marca: 'Varios', linea: 'Confirmar con asesor', desde: 2005, hasta: 2026, nota: txt });
  return out;
}

const CONOCIMIENTO = [
  ['Horario', '¿Cuál es el horario de atención?', 'Lunes a viernes de 7:30 a. m. a 6:00 p. m. y sábados de 7:30 a. m. a 1:00 p. m. Las solicitudes fuera de horario reciben respuesta automática si hay existencias.'],
  ['Domicilios', '¿Cuánto vale el domicilio?', 'El valor del domicilio se informa antes de enviar el pedido. Hay rutas a las 10:00 a. m. y a las 3:00 p. m. en el Valle de Aburrá.'],
  ['Garantía', '¿Qué garantía tienen los repuestos?', 'Cada repuesto tiene su garantía de fábrica (entre 3 y 12 meses según la referencia). Se tramita con la factura y el repuesto.'],
  ['Garantía', '¿Cómo hago efectiva una garantía?', 'Escriba con el número de factura o cotización y una foto del repuesto. Un asesor revisa el caso y el proveedor valida la falla.'],
  ['Compatibilidad', '¿Cómo sé si el repuesto le sirve a mi carro?', 'Busque por marca, línea y año en el catálogo. Si el repuesto tiene variantes (batería, alternador) un asesor confirma polaridad o conector antes de vender.'],
  ['Baterías', '¿La batería de 60 Ah sirve para mi carro?', 'Depende de la polaridad y el borne del vehículo. Un asesor lo confirma con la placa o el modelo antes de despachar.'],
  ['Pagos', '¿Qué medios de pago reciben?', 'Efectivo, transferencia y tarjeta en mostrador. Los talleres con convenio pueden pagar a crédito de 30 días.'],
  ['Crédito', '¿Cómo obtengo crédito como taller?', 'Los talleres recurrentes pueden solicitar crédito a 30 días. Gerencia aprueba el cupo.'],
  ['Cotización', '¿Cuánto dura una cotización?', 'La cotización automática tiene una vigencia de 3 días. Después se revisa el precio y las existencias.'],
  ['Devoluciones', '¿Puedo devolver un repuesto?', 'Sí, si está sin instalar, en su empaque y con factura, dentro de los 5 días siguientes a la compra.'],
  ['Datos', '¿Qué hacen con mis datos personales?', 'Se usan solo para cotizar, vender y, si usted lo autoriza aparte, hacer seguimiento. Puede pedir la baja en cualquier momento (Ley 1581 de 2012).'],
  ['Factura', '¿Pueden reexpedir la factura con otro documento?', 'Sí. Escriba con el número de factura y los datos correctos; administración la reexpide en un día hábil.']
];

function seed() {
  const d = open();
  d.exec(SCHEMA);
  const ya = d.prepare('SELECT COUNT(*) n FROM productos').get().n;
  if (ya) return false;
  const P = readCsv(path.join(CSV_DIR, 'productos.csv'));
  const I = Object.fromEntries(readCsv(path.join(CSV_DIR, 'inventario.csv')).map(r => [r.sku, r]));
  d.exec('BEGIN');
  const insP = d.prepare(`INSERT INTO productos (sku,nombre,categoria,marca,referencia,especificacion,garantia_meses,proveedor,precio,costo,existencias,existencias_hoja,stock_minimo,reposicion_dias,compatibilidad_texto)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insC = d.prepare('INSERT INTO compatibilidades (sku,marca,linea,anio_desde,anio_hasta,nota) VALUES (?,?,?,?,?,?)');
  for (const p of P) {
    const i = I[p.sku];
    // existencias reales = conteo físico del 30-sep (la hoja tenía sobreconteo, INV-01)
    insP.run(p.sku, p.producto, p.categoria, p.marca, p.referencia_fabricante, p.especificacion, +p.garantia_meses, p.proveedor,
      +p.precio_cop, +i.costo_promedio_cop, +i.stock_fisico, +i.stock_registrado, +i.stock_minimo, +i.tiempo_reposicion_dias, p.compatibilidad);
    for (const c of parseCompat(p.sku, p.compatibilidad)) insC.run(c.sku, c.marca, c.linea, c.desde, c.hasta, c.nota);
  }
  const insCamp = d.prepare('INSERT INTO campanas (codigo,campana_id,nombre,canal,inversion,ventas_hist,valor_hist,cotizaciones_hist) VALUES (?,?,?,?,?,?,?,?)');
  for (const c of readCsv(path.join(CSV_DIR, 'campanas.csv')))
    insCamp.run('WA-' + c.campana_id.replace('-', ''), c.campana_id, c.nombre, c.canal, +c.inversion_cop || 0, +c.ventas_con_origen || 0, +c.valor_ventas_con_origen_cop || 0, +c.cotizaciones_con_origen || 0);
  insCamp.run('WA-LANZ26', 'LANZ-26', 'Lanzamiento nueva imagen Carsystem', 'WhatsApp e Instagram', 400000, 0, 0, 0);

  const insCl = d.prepare('INSERT INTO clientes (codigo,nombre,segmento,credito,acepta_datos,acepta_seguimiento) VALUES (?,?,?,?,?,0)');
  const clId = {};
  for (const c of readCsv(path.join(CSV_DIR, 'clientes.csv'))) {
    const r = insCl.run(c.cliente_id, c.nombre, c.segmento, /Crédito/.test(c.condicion_pago) ? 1 : 0, c.autoriza_tratamiento_datos === 'Sí' ? 1 : 0);
    clId[c.cliente_id] = Number(r.lastInsertRowid);
  }
  // historial COT-01 con su origen (INT-01) para la línea base
  const origen = {};
  for (const i of readCsv(path.join(CSV_DIR, 'interacciones.csv'))) if (i.cotizacion_id) origen[i.cotizacion_id] = i;
  const ventas = {}; for (const v of readCsv(path.join(CSV_DIR, 'ventas.csv'))) ventas[v.cotizacion_id] = v;
  const insQ = d.prepare(`INSERT INTO cotizaciones (codigo,cliente_id,sku,cantidad,canal,campana,precio_unit,total,estado,motivo_perdida,automatica,recibida_en,respondida_en,minutos_respuesta,cerrada_en,asesor,historica)
    VALUES (?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,?,1)`);
  const precio = Object.fromEntries(P.map(p => [p.sku, +p.precio_cop]));
  for (const q of readCsv(path.join(CSV_DIR, 'cotizaciones.csv'))) {
    const o = origen[q.cotizacion_id] || {};
    const camp = o.campana_id ? 'WA-' + o.campana_id.replace('-', '') : null;
    const min = +q.horas_respuesta * 60;
    const rec = q.fecha + ' ' + (o.hora_entrada || '09:00') + ':00';
    const total = ventas[q.cotizacion_id] ? +ventas[q.cotizacion_id].valor_cop : precio[q.sku] * +q.cantidad;
    insQ.run(q.cotizacion_id, clId[q.cliente_id] || null, q.sku, +q.cantidad, q.canal, camp, precio[q.sku], total,
      q.estado === 'Ganada' ? 'ganada' : 'perdida', q.estado === 'Perdida' ? (q.motivo_perdida || 'No registrado') : null,
      rec, rec, min, q.fecha, o.asesor_id || null);
  }
  const insK = d.prepare('INSERT INTO conocimiento (tema,pregunta,respuesta) VALUES (?,?,?)');
  for (const k of CONOCIMIENTO) insK.run(...k);
  const insR = d.prepare('INSERT INTO reglas_segmento VALUES (?,?,?)');
  insR.run('Taller', 8, 'Talleres: 8 % por volumen y recurrencia');
  insR.run('Taller credito', 5, 'Talleres a crédito 30 días: 5 % (el crédito ya tiene costo financiero)');
  insR.run('Particular', 0, 'Particulares: precio de lista');
  insR.run('RFM Campeon', 3, 'Clientes campeones (RFM): 3 % adicional');
  d.prepare('INSERT INTO ofertas VALUES (?,?,?,?,?,?)').run('INAUG-26', 'Inauguración nueva imagen', 10, 'Particular', '2026-12-01', '2026-12-31');
  const insPar = d.prepare('INSERT INTO parametros VALUES (?,?)');
  insPar.run('margen_minimo_pct', '20');
  insPar.run('vigencia_dias', '3');
  insPar.run('ia_version', 'v2');
  d.exec('COMMIT');
  return true;
}

function audit(user, accion, entidad, detalle) {
  open().prepare('INSERT INTO auditoria (usuario,rol,accion,entidad,detalle) VALUES (?,?,?,?,?)')
    .run(user?.usuario || 'sistema', user?.rol || null, accion, entidad || null, typeof detalle === 'string' ? detalle : JSON.stringify(detalle ?? null));
}
const param = (k, def) => { const r = open().prepare('SELECT valor FROM parametros WHERE clave = ?').get(k); return r ? r.valor : def; };

module.exports = { open, seed, audit, param, parseCompat, DB_FILE };
