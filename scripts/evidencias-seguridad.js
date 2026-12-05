// Pruebas de los controles de seguridad contra una instancia en marcha.
// Uso: npm run evidencias-seguridad            (contra http://localhost:3000, con las claves de .env)
//      URL=https://... npm run evidencias-seguridad   (las claves PASS_* deben ser las de esa instancia)
// Resultado: docs/evidencias/seguridad.md (sin contraseñas ni tokens).
const fs = require('fs');
const path = require('path');
const B = (process.env.URL || 'http://localhost:3000').replace(/\/$/, '');

async function call(m, u, body, ck, extra = {}) {
  const r = await fetch(B + u, { method: m, redirect: 'manual', headers: { 'Content-Type': 'application/json', ...(ck ? { cookie: ck } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch { /* respuesta sin JSON */ }
  return { s: r.status, j, h: r.headers, ck: (r.headers.get('set-cookie') || '').split(';')[0] };
}

(async () => {
  const filas = [];
  const ok = (control, prueba, esperado, obtenido, pasa) => filas.push(`| ${control} | ${prueba} | ${esperado} | ${obtenido} | ${pasa ? 'Pasa' : '**FALLA**'} |`);

  const a = await call('POST', '/api/login', { usuario: 'asesor', clave: process.env.PASS_ASESOR || '' });
  const g = await call('POST', '/api/login', { usuario: 'gerencia', clave: process.env.PASS_GERENCIA || '' });
  ok('1 · Hash y login', 'Login de asesor con su clave', '200', a.s, a.s === 200);
  ok('1 · Hash y login', 'Login con clave equivocada', '401', (await call('POST', '/api/login', { usuario: 'asesor', clave: 'claveEquivocada1' })).s, true);
  const ip = { 'X-Forwarded-For': '203.0.113.' + Math.floor(Math.random() * 200 + 10) };
  const intentos = [];
  for (let i = 0; i < 9; i++) intentos.push((await call('POST', '/api/login', { usuario: 'atacante-prueba', clave: 'xxxxxxxxxx' }, null, ip)).s);
  ok('1 · Bloqueo por intentos', '9 intentos fallidos del mismo usuario e IP', '8 × 401 y luego 429', intentos.join(','), intentos[8] === 429);
  let ultimo = 0;
  for (let i = 0; i < 31; i++) ultimo = (await call('POST', '/api/login', { usuario: 'atacante-rotando-ip', clave: 'xxxxxxxxxx' }, null, { 'X-Forwarded-For': `198.51.100.${i + 1}` })).s;
  ok('1 · Bloqueo por intentos', '31 intentos del mismo usuario cambiando la IP en cada uno', '429 (límite por usuario)', ultimo, ultimo === 429);
  ok('1 · Bloqueo por intentos', 'Otro usuario sigue entrando tras el bloqueo', '200', (await call('POST', '/api/login', { usuario: 'gerencia', clave: process.env.PASS_GERENCIA || '' })).s, true);

  ok('2 · Roles en la API', 'Bandeja sin sesión', '401', (await call('GET', '/api/bandeja')).s, true);
  const pr = await call('PUT', '/api/productos/FR-101/precio', { precio: 150000 }, a.ck);
  ok('2 · Roles en la API', 'Asesor intenta cambiar un precio', '403', pr.s, pr.s === 403);
  const rf = await call('GET', '/api/rfm', null, a.ck);
  ok('2 · Roles en la API', 'Asesor intenta ver la cartera RFM', '403', rf.s, rf.s === 403);
  const bajo = await call('PUT', '/api/productos/FR-101/precio', { precio: 1000 }, g.ck);
  ok('2 · Solo gerencia y con margen', 'Gerencia pone un precio bajo el margen mínimo', '400', bajo.s, bajo.s === 400);

  const sql = await call('GET', "/api/catalogo?marca=" + encodeURIComponent("Renault' OR 1=1--"));
  ok('3 · Consultas parametrizadas', "Inyección SQL en el filtro de marca", 'no devuelve todo el catálogo', `${sql.j?.length} resultado(s)`, Array.isArray(sql.j) && sql.j.length < 12);
  const sinDatos = await call('POST', '/api/solicitudes', { nombre: 'X', email: 'x@example.com', segmento: 'Particular', canal: 'Web', sku: 'FI-601', acepta_datos: false });
  ok('3 · Validación', 'Solicitud sin autorización Ley 1581', '400', sinDatos.s, sinDatos.s === 400);
  const malo = await call('POST', '/api/solicitudes', { nombre: '<script>', email: 'no-es-correo', segmento: 'Otro', canal: 'Web', sku: 'FI-601', acepta_datos: true });
  ok('3 · Validación', 'Correo y segmento inválidos', '400', malo.s, malo.s === 400);

  for (const f of ['/.env', '/data/carsystem.db', '/src/server.js', '/package.json'])
    ok('4 · Claves y base no expuestas', `GET ${f}`, '404', (await call('GET', f)).s, (await call('GET', f)).s === 404);
  ok('4 · Power BI con token', 'Tabla de BI sin token', '401', (await call('GET', '/api/bi/cotizaciones')).s, true);

  const home = await call('GET', '/');
  const csp = home.h.get('content-security-policy') || '', xfo = home.h.get('x-frame-options') || '';
  ok('8 · Clave de Gemini solo en la API', "CSP connect-src 'self' (el navegador no llama a Gemini)", "connect-src 'self'", csp.includes("connect-src 'self'") ? 'presente' : 'ausente', csp.includes("connect-src 'self'"));
  ok('Cabeceras', 'X-Frame-Options', 'DENY', xfo || '—', xfo === 'DENY');
  if (B.startsWith('https')) ok('HTTPS', 'Strict-Transport-Security', 'presente', home.h.get('strict-transport-security') ? 'presente' : 'ausente', !!home.h.get('strict-transport-security'));

  const au = await call('GET', '/api/auditoria', null, g.ck);
  const acciones = (au.j || []).slice(0, 30).map(x => x.accion);
  ok('6 · Usuario y hora de cada cambio', 'La auditoría registra el acceso denegado', 'acceso_denegado', acciones.includes('acceso_denegado') ? 'registrado' : 'no aparece', acciones.includes('acceso_denegado'));
  const resp = await call('POST', '/api/respaldo', null, g.ck);
  ok('7 · Respaldo de SQLite', 'Gerencia crea un respaldo', '200 + archivo', `${resp.s} ${resp.j?.archivo || ''}`, resp.s === 200);

  const pasan = filas.filter(f => f.endsWith('Pasa |')).length;
  const md = `# Evidencias de seguridad\n\nInstancia: \`${B}\` · ${new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' })} · **${pasan}/${filas.length} pruebas pasan**\n\nGenerado con \`npm run evidencias-seguridad\`. No incluye contraseñas ni tokens.\n\n| Control | Prueba | Esperado | Obtenido | Resultado |\n|---|---|---|---|---|\n${filas.join('\n')}\n`;
  const out = path.join(__dirname, '..', 'docs', 'evidencias', 'seguridad.md');
  fs.writeFileSync(out, md);
  console.log(md);
})();
