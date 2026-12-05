// Respaldo y restauración de SQLite.
//   node scripts/respaldo.js            -> crea data/respaldos/carsystem-AAAAMMDD-HHMMSS.db
//   node scripts/respaldo.js restaurar <archivo>   (con la API detenida)
const fs = require('fs');
const path = require('path');
const { open, DB_FILE } = require('../src/db');

const DIR = path.join(path.dirname(DB_FILE), 'respaldos');

function respaldar() {
  fs.mkdirSync(DIR, { recursive: true });
  const f = path.join(DIR, 'carsystem-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14).replace(/(\d{8})(\d{6})/, '$1-$2') + '.db');
  open().exec(`VACUUM INTO '${f.replace(/'/g, "''")}'`); // copia consistente aunque la API esté en uso
  return f;
}

function restaurar(archivo) {
  const src = path.isAbsolute(archivo) ? archivo : path.join(DIR, archivo);
  if (!fs.existsSync(src)) throw new Error('No existe ' + src);
  for (const ext of ['', '-wal', '-shm']) fs.rmSync(DB_FILE + ext, { force: true });
  fs.copyFileSync(src, DB_FILE);
  return DB_FILE;
}

if (require.main === module) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'restaurar') console.log('Restaurada:', restaurar(arg));
  else console.log('Respaldo creado:', respaldar());
}
module.exports = { respaldar, restaurar };
