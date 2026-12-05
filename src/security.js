// Autenticación con hash (scrypt), sesiones en memoria, roles verificados en la API y validación.
const crypto = require('crypto');
const { open, audit } = require('./db');

function hashPassword(pw, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(pw, salt, 64).toString('hex') };
}
function verify(pw, salt, hash) {
  const h = crypto.scryptSync(pw, salt, 64);
  const ref = Buffer.from(hash, 'hex');
  return ref.length === h.length && crypto.timingSafeEqual(h, ref);
}

function crearUsuario(usuario, nombre, rol, pw) {
  if (!pw || pw.length < 10) throw new Error(`La contraseña de ${usuario} debe tener al menos 10 caracteres`);
  const { salt, hash } = hashPassword(pw);
  open().prepare(`INSERT INTO usuarios (usuario,nombre,rol,salt,hash) VALUES (?,?,?,?,?)
    ON CONFLICT(usuario) DO UPDATE SET salt=excluded.salt, hash=excluded.hash, rol=excluded.rol, nombre=excluded.nombre`).run(usuario, nombre, rol, salt, hash);
}

// usuarios de prueba: las contraseñas vienen de variables de entorno, nunca del código
function sembrarUsuarios() {
  const defs = [['gerencia', 'Hernán Castaño', 'gerencia', process.env.PASS_GERENCIA], ['asesor', 'Valentina Ríos', 'asesor', process.env.PASS_ASESOR]];
  for (const [u, n, r, pw] of defs) {
    if (!pw) { console.warn(`[seguridad] Falta PASS_${u.toUpperCase()} en .env: el usuario "${u}" no se crea.`); continue; }
    const ex = open().prepare('SELECT salt, hash FROM usuarios WHERE usuario = ?').get(u);
    if (!ex || !verify(pw, ex.salt, ex.hash)) crearUsuario(u, n, r, pw);
  }
}

const SESIONES = new Map(); // token -> { usuario, rol, nombre, expira }
const HORAS = 8;
const intentos = new Map(); // ip -> [timestamps]

function login(req, res) {
  const { usuario, clave } = req.body || {};
  if (typeof usuario !== 'string' || typeof clave !== 'string' || usuario.length > 40 || clave.length > 200)
    return res.status(400).json({ error: 'Usuario y contraseña son obligatorios.' });
  // el bloqueo cuenta por IP real del cliente y usuario: detrás del proxy de Render todos llegan con la misma IP del proxy
  const ip = String(req.headers['x-forwarded-for'] || req.ip).split(',')[0].trim();
  const clave_bloqueo = ip + '|' + usuario.trim().toLowerCase();
  const ahora = Date.now();
  const lista = (intentos.get(clave_bloqueo) || []).filter(t => ahora - t < 15 * 60e3);
  // segundo límite por usuario sin importar la IP: X-Forwarded-For lo puede falsear el cliente
  const porUsuario = (intentos.get('*|' + usuario.trim().toLowerCase()) || []).filter(t => ahora - t < 15 * 60e3);
  if (lista.length >= 8 || porUsuario.length >= 30) return res.status(429).json({ error: 'Demasiados intentos con este usuario. Espere 15 minutos.' });
  const u = open().prepare('SELECT * FROM usuarios WHERE usuario = ? AND activo = 1').get(usuario.trim().toLowerCase());
  if (!u || !verify(clave, u.salt, u.hash)) {
    lista.push(ahora); intentos.set(clave_bloqueo, lista);
    porUsuario.push(ahora); intentos.set('*|' + usuario.trim().toLowerCase(), porUsuario);
    audit({ usuario: usuario.slice(0, 40) }, 'login_fallido', 'usuarios', { ip });
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
  }
  intentos.delete(clave_bloqueo); intentos.delete('*|' + u.usuario);
  const token = crypto.randomBytes(32).toString('hex');
  SESIONES.set(token, { usuario: u.usuario, rol: u.rol, nombre: u.nombre, expira: ahora + HORAS * 3600e3 });
  audit(u, 'login', 'usuarios', null);
  res.cookie('sid', token, { httpOnly: true, sameSite: 'strict', secure: !!process.env.COOKIE_SECURE, maxAge: HORAS * 3600e3 });
  res.json({ usuario: u.usuario, rol: u.rol, nombre: u.nombre });
}

function sesion(req) {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)sid=([a-f0-9]{64})/);
  if (!m) return null;
  const s = SESIONES.get(m[1]);
  if (!s || s.expira < Date.now()) { SESIONES.delete(m[1]); return null; }
  return { ...s, token: m[1] };
}
function logout(req, res) { const s = sesion(req); if (s) { SESIONES.delete(s.token); audit(s, 'logout', 'usuarios'); } res.clearCookie('sid'); res.json({ ok: true }); }

// middleware: exige sesión y uno de los roles indicados
const requiere = (...roles) => (req, res, next) => {
  const s = sesion(req);
  if (!s) return res.status(401).json({ error: 'Inicie sesión.' });
  if (roles.length && !roles.includes(s.rol)) { audit(s, 'acceso_denegado', req.path); return res.status(403).json({ error: 'Su rol no tiene permiso para esta acción.' }); }
  req.user = s; next();
};

// validación sencilla de entrada
const V = {
  texto(v, campo, max = 120, req = true) {
    if (v == null || v === '') { if (req) throw new Error(`${campo} es obligatorio.`); return null; }
    if (typeof v !== 'string') throw new Error(`${campo} no es válido.`);
    v = v.trim(); if (v.length > max) throw new Error(`${campo} supera ${max} caracteres.`);
    return v.replace(/[<>]/g, '');
  },
  email(v) { v = V.texto(v, 'Correo', 120); if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) throw new Error('El correo no es válido.'); return v.toLowerCase(); },
  entero(v, campo, min, max) { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${campo} debe estar entre ${min} y ${max}.`); return n; },
  uno(v, campo, lista) { if (!lista.includes(v)) throw new Error(`${campo} no es válido.`); return v; }
};

function cabeceras(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self'; connect-src 'self'"
  });
  if (process.env.COOKIE_SECURE) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
}

module.exports = { hashPassword, verify, crearUsuario, sembrarUsuarios, login, logout, sesion, requiere, V, cabeceras };
