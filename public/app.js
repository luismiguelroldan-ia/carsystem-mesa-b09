// Interfaz: solo llama a la API (/api/...). No guarda claves ni toca la base.
const $ = s => document.querySelector(s);
const fmt = n => n == null ? '—' : '$' + Math.round(n).toLocaleString('es-CO');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fecha = s => s ? new Date(s.includes('T') ? s : s.replace(' ', 'T')).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : '—';
function toast(t) { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(toast.k); toast.k = setTimeout(() => e.hidden = true, 3000); }
async function api(url, opt = {}) {
  const r = await fetch(url, { ...opt, headers: { 'Content-Type': 'application/json' }, body: opt.body ? JSON.stringify(opt.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Error ' + r.status);
  return j;
}

let USER = null, FILTROS = null, PRODS = [], ACTUAL = null;
const CAMPANA = (new URLSearchParams(location.search).get('c') || '').toUpperCase();

const VISTAS = {
  asesor: [['bandeja', 'Bandeja'], ['cotizaciones', 'Cotizaciones'], ['tablero', 'Tablero'], ['inventario', 'Inventario'], ['buzon', 'Buzón']],
  gerencia: [['tablero', 'Tablero'], ['bandeja', 'Bandeja'], ['cotizaciones', 'Cotizaciones'], ['inventario', 'Inventario y precios'], ['campanas', 'Campañas'], ['rfm', 'RFM'], ['buzon', 'Buzón'], ['auditoria', 'Auditoría']]
};
function nav() {
  const items = [['publico', 'Catálogo'], ...(USER ? VISTAS[USER.rol] : [])];
  $('#nav').innerHTML = items.map(([k, l]) => `<button data-v="${k}">${l}</button>`).join('');
  $('#who').innerHTML = USER ? `${esc(USER.nombre)} · ${USER.rol} <button id="salir">Salir</button>` : '<button id="entrar">Equipo</button>';
}
let VISTA = 'publico', EDITANDO = false;
function ver(v) {
  VISTA = v; EDITANDO = false;
  document.querySelectorAll('.view').forEach(s => s.hidden = s.id !== 'v-' + v);
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  ({ bandeja: cargarBandeja, cotizaciones: cargarCotis, tablero: cargarTablero, inventario: cargarInv, campanas: cargarCamp, rfm: cargarRfm, buzon: cargarBuzon, auditoria: cargarAudit }[v] || (() => {}))();
}
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.v) ver(b.dataset.v);
  if (b.id === 'entrar') ver('login');
  if (b.id === 'salir') { await api('/api/logout', { method: 'POST' }); USER = null; nav(); ver('publico'); }
  if (b.dataset.cotizar) abrirCotizar(b.dataset.cotizar);
});

// ---------- catálogo ----------
async function initCatalogo() {
  FILTROS = await api('/api/catalogo/filtros');
  $('#fMarca').innerHTML += Object.keys(FILTROS.marcas).filter(m => m !== 'Varios').map(m => `<option>${esc(m)}</option>`).join('');
  $('#qCanal').innerHTML = FILTROS.canales.map(c => `<option>${c}</option>`).join('');
  if (CAMPANA) api('/api/campana/' + encodeURIComponent(CAMPANA)).then(c => { const bd = $('#campBadge'); bd.textContent = 'Llegaste por: ' + c.nombre; bd.hidden = false; }).catch(() => {});
  buscar();
}
$('#fMarca').addEventListener('change', () => {
  const m = $('#fMarca').value; const lin = m ? Object.keys(FILTROS.marcas[m]) : [];
  $('#fLinea').innerHTML = '<option value="">Todas</option>' + lin.map(l => `<option>${esc(l)}</option>`).join(''); buscar();
});
$('#fLinea').addEventListener('change', buscar);
$('#fAnio').addEventListener('input', () => { clearTimeout(buscar.k); buscar.k = setTimeout(buscar, 300); });
async function buscar() {
  const q = new URLSearchParams(); if ($('#fMarca').value) q.set('marca', $('#fMarca').value); if ($('#fLinea').value) q.set('linea', $('#fLinea').value);
  const a = $('#fAnio').value; if (a && a.length === 4) q.set('anio', a);
  PRODS = await api('/api/catalogo?' + q);
  $('#catalogo').innerHTML = PRODS.length ? PRODS.map(p => `<article class="card prod">
    <span class="cat">${esc(p.categoria)} · ${esc(p.sku)}</span><h3>${esc(p.nombre)}</h3>
    <span class="spec">${esc(p.compatibilidad_texto)}<br>${esc(p.especificacion)} · garantía ${p.garantia_meses} meses</span>
    <span class="price">${fmt(p.precio)}</span>
    <span>${p.disponible ? `<span class="pill p-ok">En bodega · ${p.existencias} und</span>` : '<span class="pill p-warn">Por pedido</span>'} ${p.confirmar_asesor ? '<span class="pill p-n">Un asesor confirma compatibilidad</span>' : ''}</span>
    <button class="btn" data-cotizar="${esc(p.sku)}">Cotizar</button></article>`).join('') : '<p class="muted">No encontramos repuestos para ese vehículo. Escríbenos y un asesor lo revisa.</p>';
}
function abrirCotizar(sku) {
  ACTUAL = PRODS.find(p => p.sku === sku);
  $('#qTitle').textContent = ACTUAL.nombre; $('#qSub').textContent = `${ACTUAL.sku} · precio de lista ${fmt(ACTUAL.precio)}`;
  const m = $('#fMarca').value, l = $('#fLinea').value, a = $('#fAnio').value; $('#qVeh').value = [m, l, a].filter(Boolean).join(' ');
  $('#qOut').innerHTML = ''; $('#qErr').textContent = ''; $('#qEnviar').hidden = false; $('#dlg').showModal();
}
$('#qCerrar').addEventListener('click', () => { $('#dlg').close(); buscar(); });
$('#qForm').addEventListener('submit', async e => {
  e.preventDefault(); $('#qErr').textContent = ''; $('#qEnviar').disabled = true;
  try {
    const r = await api('/api/solicitudes', { method: 'POST', body: {
      nombre: $('#qNombre').value, email: $('#qEmail').value, telefono: $('#qTel').value, segmento: $('#qSeg').value, canal: $('#qCanal').value,
      sku: ACTUAL.sku, cantidad: +$('#qCant').value, vehiculo: $('#qVeh').value, mensaje: $('#qMsg').value, campana: CAMPANA || null,
      acepta_datos: $('#qDatos').checked, acepta_seguimiento: $('#qSegui').checked } });
    $('#qOut').innerHTML = r.automatica
      ? `<div class="result ok">Cotización <strong>${r.codigo}</strong> enviada a tu correo en ${r.segundos} s.<br><b>${fmt(r.total)}</b> · ${fmt(r.precio_unit)} c/u ${r.regla.length ? '(' + esc(r.regla.join(', ')) + ')' : ''}<br>Vigente hasta ${new Date(r.vigencia_hasta).toLocaleDateString('es-CO')}${r.sugerencia ? `<br>También para tu carro: ${esc(r.sugerencia.nombre)}` : ''}</div>`
      : `<div class="result wait">Solicitud <strong>${r.codigo}</strong> recibida. ${esc(r.mensaje)}</div>`;
    $('#qEnviar').hidden = true;
  } catch (er) { $('#qErr').textContent = er.message; }
  $('#qEnviar').disabled = false;
});
$('#faqForm').addEventListener('submit', async e => {
  e.preventDefault(); const q = $('#faqQ').value.trim(); if (!q) return; $('#faqA').textContent = 'Buscando…';
  try { const r = await api('/api/preguntas', { method: 'POST', body: { pregunta: q } }); $('#faqA').textContent = r.respuesta; } catch (er) { $('#faqA').textContent = er.message; }
});

// ---------- login ----------
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault(); $('#lErr').textContent = '';
  try { USER = await api('/api/login', { method: 'POST', body: { usuario: $('#lU').value, clave: $('#lP').value } }); $('#lP').value = ''; nav(); ver(VISTAS[USER.rol][0][0]); }
  catch (er) { $('#lErr').textContent = er.message; }
});

// ---------- bandeja ----------
async function cargarBandeja() {
  const L = await api('/api/bandeja');
  const uc = { alta: 'p-bad', media: 'p-warn', baja: 'p-n' };
  $('#bandeja').innerHTML = L.length ? L.map(q => `<div class="card case"><header><div><strong>${q.codigo}</strong> · ${esc(q.cliente)} (${esc(q.segmento)}) · ${esc(q.canal)} · ${fecha(q.recibida_en)}</div><span class="pill ${uc[q.urgencia] || 'p-n'}">Urgencia ${esc(q.urgencia)}</span></header>
    <p>${q.cantidad} × ${esc(q.producto)} (${q.sku}) · existencias ${q.existencias} · reposición ${q.reposicion_dias} días${q.vehiculo ? ' · ' + esc(q.vehiculo) : ''}</p>
    ${q.mensaje ? `<p class="muted">«${esc(q.mensaje)}»</p>` : ''}
    <label>Borrador sugerido (${esc(q.ia_version)}). Edítalo antes de enviar.</label><textarea id="r${q.id}">${esc(q.borrador_ia)}</textarea>
    <div class="row end"><button class="btn" data-resp="${q.id}">Confirmar y enviar</button></div></div>`).join('') : '<p class="muted">No hay solicitudes pendientes.</p>';
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-resp]'); if (!b) return; b.disabled = true;
  try { const r = await api(`/api/cotizaciones/${b.dataset.resp}/responder`, { method: 'POST', body: { texto: $('#r' + b.dataset.resp).value } }); toast('Respuesta enviada (' + r.correo + ')'); EDITANDO = false; cargarBandeja(); }
  catch (er) { toast(er.message); b.disabled = false; }
});

// ---------- cotizaciones y cierre ----------
const MOTIVOS = ['Precio', 'Compró a competidor', 'Respuesta tardía', 'Sin seguimiento', 'Sin disponibilidad', 'Compatibilidad', 'Otro'];
async function cargarCotis() {
  const L = await api('/api/cotizaciones');
  const est = { enviada: 'p-n', pendiente_asesor: 'p-warn', ganada: 'p-ok', perdida: 'p-bad' };
  $('#cotis').innerHTML = `<table><tr><th>Código</th><th>Recibida</th><th>Cliente</th><th>Producto</th><th>Canal</th><th>Campaña</th><th class="n">Total</th><th class="n">Respuesta</th><th>Estado</th><th>Recordat.</th><th>Cerrar</th></tr>${L.map(q => `<tr>
    <td>${q.codigo}${q.automatica ? ' <span class="pill p-ok">auto</span>' : ''}</td><td>${fecha(q.recibida_en)}</td><td>${esc(q.cliente)}<br><span class="muted">${esc(q.segmento)}</span></td>
    <td>${q.cantidad} × ${esc(q.producto)}</td><td>${esc(q.canal)}</td><td>${esc(q.campana || '—')}</td><td class="n">${fmt(q.total)}</td>
    <td class="n">${q.minutos_respuesta == null ? '—' : q.minutos_respuesta < 1 ? Math.round(q.minutos_respuesta * 60) + ' s' : Math.round(q.minutos_respuesta) + ' min'}</td>
    <td><span class="pill ${est[q.estado]}">${q.estado.replace('_', ' ')}</span>${q.motivo_perdida ? '<br>' + esc(q.motivo_perdida) : ''}</td><td>${q.recordatorios} ${q.ab_version ? '(' + q.ab_version + ')' : ''}</td>
    <td>${q.estado === 'enviada' ? `<button class="btn" data-ganar="${q.id}">Ganada</button> <label class="chk"><input type="checkbox" id="vc${q.id}"> venta cruzada</label>
      <select data-perder="${q.id}"><option value="">Perdida por…</option>${MOTIVOS.map(m => `<option>${m}</option>`).join('')}</select>` : ''}</td></tr>`).join('')}</table>`;
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-ganar]'); if (!b) return;
  try { await api(`/api/cotizaciones/${b.dataset.ganar}/cerrar`, { method: 'POST', body: { resultado: 'ganada', venta_cruzada: $('#vc' + b.dataset.ganar).checked } }); toast('Venta registrada; existencias descontadas'); cargarCotis(); } catch (er) { toast(er.message); }
});
document.addEventListener('change', async e => {
  const s = e.target.closest('[data-perder]'); if (!s || !s.value) return;
  try { await api(`/api/cotizaciones/${s.dataset.perder}/cerrar`, { method: 'POST', body: { resultado: 'perdida', motivo: s.value } }); toast('Cerrada como perdida: ' + s.value); cargarCotis(); } catch (er) { toast(er.message); }
});

// ---------- tablero ----------
function val(v, u) { if (v == null) return 'Sin datos'; if (u === 'min') return v < 1 ? Math.round(v * 60) + ' s' : v >= 60 ? (v / 60).toFixed(1).replace('.', ',') + ' h' : Math.round(v) + ' min'; return String(v).replace('.', ',') + (u === '%' ? ' %' : u === 'x' ? 'x' : ''); }
async function cargarTablero() {
  const r = await api('/api/indicadores');
  $('#tabAct').textContent = `Actualizado ${fecha(r.actualizado)} · ${r.nuevas} cotizaciones en el MVP frente a ${r.historicas} históricas (jul–sep 2026).`;
  $('#tablero').innerHTML = r.lista.map(k => {
    let cls = '';
    if (k.actual != null && k.base != null) cls = (k.mejorSi === 'menor' ? k.actual < k.base : k.actual >= k.base) ? 'good' : 'bad';
    const det = k.detalle ? Object.entries(k.detalle).map(([n, d]) => `<div class="sub">${esc(n)}: <b>${val(d.actual ?? d.v, k.unidad)}</b>${d.base != null ? ' · base ' + val(d.base, k.unidad) : ''}${d.n != null ? ` <span class="muted">(n=${d.n})</span>` : ''}</div>`).join('') : '';
    return `<div class="kpi ${cls}"><div class="t">${esc(k.nombre)}</div>${k.detalle ? det : `<div class="v">${val(k.actual, k.unidad)}</div>`}
      <div class="m"><span>Base: <b>${k.base == null ? (k.detalle ? 'ver detalle' : 'sin registro') : val(k.base, k.unidad)}</b></span><span>Meta: <b>${esc(typeof k.meta === 'number' ? val(k.meta, k.unidad) : k.meta)}</b></span></div>
      <div class="m"><span>${esc(k.fuente)}</span>${k.n != null ? `<span>n = ${k.n}</span>` : ''}${k.ganadora ? `<span>Gana ${k.ganadora}</span>` : ''}</div></div>`;
  }).join('');
}

// ---------- inventario ----------
async function cargarInv() {
  const L = await api('/api/inventario'), ger = USER.rol === 'gerencia';
  $('#inv').innerHTML = `<table><tr><th>SKU</th><th>Producto</th><th class="n">Bodega</th><th class="n">Hoja anterior</th><th class="n">Dif.</th><th class="n">Demanda 13 sem</th><th class="n">Punto reorden</th><th>Estado</th><th class="n">Costo</th><th class="n">Precio</th><th class="n">Margen</th></tr>${L.map(p => `<tr>
    <td>${p.sku}</td><td>${esc(p.nombre)}</td><td class="n"><b>${p.existencias}</b></td><td class="n">${p.existencias_hoja}</td><td class="n">${p.diferencia_hoja}</td><td class="n">${p.demanda_13sem}</td><td class="n">${p.punto_reorden}</td>
    <td>${p.comprar ? '<span class="pill p-warn">Comprar</span>' : '<span class="pill p-ok">OK</span>'}</td><td class="n">${fmt(p.costo)}</td>
    <td class="n">${ger ? `<input type="number" value="${p.precio}" data-precio="${p.sku}" style="width:110px">` : fmt(p.precio)}</td><td class="n">${p.margen_pct} %</td></tr>`).join('')}</table>`;
}
document.addEventListener('change', async e => {
  const i = e.target.closest('[data-precio]'); if (!i) return;
  try { await api(`/api/productos/${i.dataset.precio}/precio`, { method: 'PUT', body: { precio: +i.value } }); toast('Precio actualizado y auditado'); EDITANDO = false; cargarInv(); } catch (er) { toast(er.message); EDITANDO = false; cargarInv(); }
});

async function cargarCamp() {
  const L = await api('/api/campanas');
  $('#camp').innerHTML = `<table><tr><th>Código</th><th>Campaña</th><th class="n">Inversión</th><th class="n">Cotiz.</th><th class="n">Ventas</th><th class="n">Valor</th><th class="n">ROAS</th><th class="n">Costo/venta</th><th>Escenario −20 %</th><th>Enlace</th></tr>${L.map(c => `<tr>
    <td>${c.codigo}</td><td>${esc(c.nombre)}</td><td class="n">${fmt(c.inversion)}</td><td class="n">${c.cotizaciones}</td><td class="n">${c.ventas}</td><td class="n">${fmt(c.valor)}</td>
    <td class="n">${c.roas == null ? 'orgánica' : c.roas + 'x'} ${c.alerta ? '<span class="pill p-bad">bajo umbral</span>' : ''}</td><td class="n">${fmt(c.costo_por_venta)}</td>
    <td>${c.escenario_menos20 ? `${fmt(c.escenario_menos20.inversion)} → ROAS ${c.escenario_menos20.roas_estimado}x` : '—'}</td><td><code>${esc(c.enlace)}</code></td></tr>`).join('')}</table>`;
}
async function cargarRfm() {
  const L = await api('/api/rfm');
  $('#rfm').innerHTML = `<table><tr><th>Cliente</th><th>Tipo</th><th class="n">Recencia (días)</th><th class="n">Frecuencia</th><th class="n">Monto</th><th>Segmento RFM</th></tr>${L.map(r => `<tr><td>${esc(r.cliente)}</td><td>${esc(r.segmento)}</td><td class="n">${r.recencia_dias}</td><td class="n">${r.frecuencia}</td><td class="n">${fmt(r.monto)}</td><td><span class="pill p-n">${r.segmento_rfm}</span></td></tr>`).join('')}</table>`;
}
async function cargarBuzon() {
  const L = await api('/api/mensajes');
  $('#buzon').innerHTML = `<table><tr><th>Fecha</th><th>Tipo</th><th>Destino</th><th>Asunto</th><th>Versión</th><th>Estado</th><th>Contenido</th></tr>${L.map(m => `<tr><td>${fecha(m.fecha)}</td><td>${m.tipo}</td><td>${esc(m.destino)}</td><td>${esc(m.asunto)}</td><td>${esc(m.version || '')}</td><td><span class="pill ${m.estado === 'enviado' ? 'p-ok' : m.estado === 'error' ? 'p-bad' : 'p-n'}">${m.estado}</span>${m.detalle ? `<div class="muted" style="font-size:12px;max-width:260px">${esc(m.detalle)}</div>` : ''}</td><td><details><summary>ver</summary><pre style="white-space:pre-wrap;font:12px var(--fb)">${esc(m.cuerpo)}</pre></details></td></tr>`).join('')}</table>`;
}
async function cargarAudit() {
  const L = await api('/api/auditoria');
  $('#audit').innerHTML = `<table><tr><th>Fecha</th><th>Usuario</th><th>Rol</th><th>Acción</th><th>Entidad</th><th>Detalle</th></tr>${L.map(a => `<tr><td>${fecha(a.fecha)}</td><td>${esc(a.usuario)}</td><td>${esc(a.rol || '')}</td><td>${esc(a.accion)}</td><td>${esc(a.entidad || '')}</td><td><code>${esc(a.detalle || '')}</code></td></tr>`).join('')}</table>`;
}
$('#btnRoas').addEventListener('click', async () => {
  try { const r = await api('/api/campanas/alertas', { method: 'POST' }); $('#roasMsg').textContent = r.avisadas.length ? 'Alerta enviada: ' + r.avisadas.join(', ') : 'Sin alertas nuevas (ya se avisó en las últimas 24 h o todas están sobre el umbral).'; }
  catch (er) { toast(er.message); }
});
$('#btnResp').addEventListener('click', async () => { try { const r = await api('/api/respaldo', { method: 'POST' }); $('#respMsg').textContent = 'Respaldo: ' + r.archivo; cargarAudit(); } catch (er) { toast(er.message); } });

// ---------- actualización en vivo ----------
// Cada 10 s se recarga la vista abierta (existencias, bandeja, tablero…) sin recargar la página.
// No interrumpe: se salta si hay un formulario abierto o el usuario está escribiendo en la vista.
document.addEventListener('input', e => { if (e.target.closest('main')) EDITANDO = true; });
const REFRESCAR = { publico: () => buscar(), bandeja: cargarBandeja, cotizaciones: cargarCotis, tablero: cargarTablero, inventario: cargarInv, campanas: cargarCamp, buzon: cargarBuzon, auditoria: cargarAudit };
setInterval(() => {
  if (document.hidden || $('#dlg').open || EDITANDO) return;
  const foco = document.activeElement;
  if (foco && /INPUT|TEXTAREA|SELECT/.test(foco.tagName) && foco.closest('main')) return;
  if (VISTA !== 'publico' && !USER) return;
  (REFRESCAR[VISTA] || (() => {}))()?.catch?.(() => {});
}, 10000);

(async () => { try { USER = await api('/api/yo'); } catch { USER = null; } nav(); ver('publico'); initCatalogo(); })();
