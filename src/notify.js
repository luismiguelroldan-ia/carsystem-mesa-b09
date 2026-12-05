// Correo (SMTP) y webhook de seguimiento (Make u otro). Sin credenciales, el envío queda "simulado"
// en la tabla mensajes y se ve en el Buzón: el flujo se puede probar completo sin cuentas externas.
const nodemailer = require('nodemailer');
const { open } = require('./db');

let transport;
function smtp() {
  if (!process.env.SMTP_HOST) return null;
  if (!transport) transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port: +(process.env.SMTP_PORT || 587), secure: process.env.SMTP_PORT === '465',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
  return transport;
}

function guardar(m) {
  return open().prepare('INSERT INTO mensajes (cotizacion_id,tipo,destino,asunto,cuerpo,version,estado,detalle) VALUES (?,?,?,?,?,?,?,?)')
    .run(m.cotizacion_id ?? null, m.tipo, m.destino ?? null, m.asunto ?? null, m.cuerpo ?? null, m.version ?? null, m.estado, m.detalle ?? null);
}

// Brevo por HTTPS: funciona en Render gratuito, que bloquea los puertos SMTP de salida.
async function brevo({ para, asunto, texto }) {
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST', headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: { email: process.env.MAIL_FROM, name: process.env.MAIL_FROM_NAME || 'Carsystem Repuestos' }, to: [{ email: para }], subject: asunto, textContent: texto }),
    signal: AbortSignal.timeout(15000)
  });
  if (!r.ok) throw new Error(`Brevo ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

async function enviarCorreo({ cotizacion_id, para, asunto, texto, tipo = 'correo', version = null }) {
  if (process.env.BREVO_API_KEY && process.env.MAIL_FROM) {
    try { await brevo({ para, asunto, texto }); guardar({ cotizacion_id, tipo, destino: para, asunto, cuerpo: texto, version, estado: 'enviado', detalle: 'Brevo' }); return 'enviado'; }
    catch (e) { guardar({ cotizacion_id, tipo, destino: para, asunto, cuerpo: texto, version, estado: 'error', detalle: e.message }); return 'error'; }
  }
  const t = smtp();
  if (!t) { guardar({ cotizacion_id, tipo, destino: para, asunto, cuerpo: texto, version, estado: 'simulado', detalle: 'Sin BREVO_API_KEY ni SMTP: se registra en el Buzón' }); return 'simulado'; }
  try {
    await t.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to: para, subject: asunto, text: texto });
    guardar({ cotizacion_id, tipo, destino: para, asunto, cuerpo: texto, version, estado: 'enviado' }); return 'enviado';
  } catch (e) {
    guardar({ cotizacion_id, tipo, destino: para, asunto, cuerpo: texto, version, estado: 'error', detalle: e.message }); return 'error';
  }
}

async function webhook(evento, datos) {
  const url = process.env.WEBHOOK_URL;
  if (!url) { guardar({ tipo: 'webhook', destino: '(sin WEBHOOK_URL)', asunto: evento, cuerpo: JSON.stringify(datos), estado: 'simulado' }); return 'simulado'; }
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ evento, ...datos }), signal: AbortSignal.timeout(10000) });
    guardar({ tipo: 'webhook', destino: new URL(url).host, asunto: evento, cuerpo: JSON.stringify(datos), estado: r.ok ? 'enviado' : 'error', detalle: 'HTTP ' + r.status });
    return r.ok ? 'enviado' : 'error';
  } catch (e) { guardar({ tipo: 'webhook', destino: 'webhook', asunto: evento, estado: 'error', detalle: e.message }); return 'error'; }
}

module.exports = { enviarCorreo, webhook };
