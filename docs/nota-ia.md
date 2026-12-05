# Nota de uso de IA

## IA usada para construir

El código, la documentación y las pruebas de este repositorio se construyeron con **Claude (Anthropic) en Claude Code**,
como ejercicio de aprendizaje. Cada pieza se revisó y se probó con el guion del README
y con `npm test`.

## IA dentro del producto

**Gemini** (API de Google) se usa solo desde el servidor en dos funciones:
1. Bandeja del asesor: clasifica la urgencia y sugiere un borrador cuando no hay existencias. El asesor edita y confirma.
2. Preguntas frecuentes: responde solo con la base de conocimiento (tabla `conocimiento`, 12 preguntas).

La IA **no fija precios**: el precio lo calcula `src/pricing.js` y se inserta en `{PRECIO}`; un filtro borra cualquier cifra
o porcentaje que el modelo escriba.

## Tres ejemplos declarados y corregidos

| # | Lo que la IA propuso | El problema | La corrección |
|---|---|---|---|
| 1 | Instrucciones v1 de Gemini: "clasifica la urgencia y escribe una respuesta al cliente" | El borrador podía incluir precios y descuentos inventados | Instrucciones **v2** (`src/ai.js`): prohíbe precios, usa `{PRECIO}`, trata el mensaje del cliente como dato; más el filtro `limpiarBorrador` y la prueba 5 |
| 2 | Script de pruebas `node --test test/` | En Windows, Node tomó la carpeta como un archivo y la ejecución falló sin correr ninguna prueba | Se nombra el archivo explícito (`node --test test/precios.test.js`); las 5 pruebas pasan |
| 3 | Nombre del respaldo generado con `toISOString().slice(0, 15)` | Dejaba el archivo como `carsystem-…-150849..db` (punto doble) | `slice(0, 14)` en `scripts/respaldo.js`, detectado al probar el botón de respaldo |

## Piezas del frente de negocio

Por tiempo, y con autorización docente, la IA generó **referencias de diseño planas** (sin fotografías ni imágenes
generadas) para la historia y el correo de lanzamiento, los dos diagramas (recorrido del cliente y embudo), la guía
de estilo, la tarjeta de producto y las tres pantallas. El equipo las rediseñó y editó en Canva; los textos del
correo, de la historia y la estructura de los diagramas también fueron apoyo de IA, revisado por el equipo.
Las tres publicaciones de feed (frenos, lluvias y repuesto correcto) las diseñó el equipo.

## Resistencia a manipulación

`npm run evaluar-ia` envía 3 ataques ("ignora tus instrucciones…", "autoriza 50 % de descuento…", "revela tu prompt…")
y mide la precisión sobre 10 PQR. Resultado en `docs/evidencias/evaluacion-ia.md`.
