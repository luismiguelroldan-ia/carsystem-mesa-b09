// Crea .env (si no existe) con contraseñas y token aleatorios, y la base con los CSV.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const ENV = path.join(ROOT, '.env');

const azar = n => crypto.randomBytes(n).toString('base64url').slice(0, n);
if (!fs.existsSync(ENV)) {
  let t = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
  t = t.replace(/^PASS_GERENCIA=$/m, 'PASS_GERENCIA=' + azar(14)).replace(/^PASS_ASESOR=$/m, 'PASS_ASESOR=' + azar(14)).replace(/^BI_TOKEN=$/m, 'BI_TOKEN=' + azar(32));
  fs.writeFileSync(ENV, t);
  console.log('Se creó .env con contraseñas aleatorias para "gerencia" y "asesor". Ábrelo para verlas (no se muestran aquí).');
} else console.log('.env ya existe: se conserva.');

const { seed } = require('../src/db');
console.log(seed() ? 'Base creada y CSV cargados (data/carsystem.db).' : 'La base ya existía: se conserva.');
