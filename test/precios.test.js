// Cinco pruebas de precio (reto de E-Commerce): ninguna regla ni oferta rompe el margen mínimo.
const test = require('node:test');
const assert = require('node:assert');
const { calcularPrecio } = require('../src/pricing');
const { limpiarBorrador } = require('../src/ai');

const reglas = { Taller: 8, 'Taller credito': 5, Particular: 0, 'RFM Campeon': 3 };
const oferta = { codigo: 'INAUG-26', nombre: 'Inauguración', descuento_pct: 10, aplica_a: 'Particular', desde: '2026-12-01', hasta: '2026-12-31' };
const ctx = (extra = {}) => ({ reglas, ofertas: [oferta], margenMinPct: 20, hoy: '2026-12-05', ...extra });
const pastillas = { precio: 128000, costo: 82000 };   // FR-101, margen de lista 36 %
const filtro = { precio: 67000, costo: 52000 };       // margen de lista 22 %: casi en el piso

test('1. Particular con oferta vigente recibe 10 % de descuento', () => {
  const r = calcularPrecio(pastillas, { segmento: 'Particular' }, ctx());
  assert.strictEqual(r.unit, 115200);
  assert.ok(r.margenPct >= 20);
});

test('2. La oferta no aplica fuera de su vigencia', () => {
  const r = calcularPrecio(pastillas, { segmento: 'Particular' }, ctx({ hoy: '2027-01-02' }));
  assert.strictEqual(r.unit, 128000);
});

test('3. Taller campeón (RFM) suma 8 % + 3 % y conserva el margen', () => {
  const r = calcularPrecio(pastillas, { segmento: 'Taller', rfm: 'Campeón' }, ctx());
  assert.strictEqual(r.unit, 113900);
  assert.ok(r.margenPct >= 20);
});

test('4. Si el descuento rompe el margen mínimo, el precio se detiene en el piso', () => {
  const r = calcularPrecio(filtro, { segmento: 'Taller', rfm: 'Campeón' }, ctx());
  assert.ok(r.topeMargen);
  assert.ok(r.unit >= filtro.costo * 1.2);
  assert.ok(r.margenPct >= 16.6); // 20 % sobre costo = 16,7 % sobre precio
});

test('5. Nunca se cotiza por encima del precio de lista ni la IA mete precios en el borrador', () => {
  const r = calcularPrecio(filtro, { segmento: 'Particular' }, ctx({ margenMinPct: 40 }));
  assert.ok(r.unit <= filtro.precio);
  const b = limpiarBorrador('Le dejo el kit en $420.000 con 15% de descuento, o 1.250.000 los tres.');
  assert.ok(!/\d{3}\.\d{3}/.test(b) && !/%/.test(b) && b.includes('{PRECIO}'));
});
