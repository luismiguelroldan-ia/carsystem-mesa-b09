# Evidencias de seguridad

Instancia: `http://localhost:3000` · 5/12/2026, 12:40:04 p. m. · **21/21 pruebas pasan**

Generado con `npm run evidencias-seguridad`. No incluye contraseñas ni tokens.

| Control | Prueba | Esperado | Obtenido | Resultado |
|---|---|---|---|---|
| 1 · Hash y login | Login de asesor con su clave | 200 | 200 | Pasa |
| 1 · Hash y login | Login con clave equivocada | 401 | 401 | Pasa |
| 1 · Bloqueo por intentos | 9 intentos fallidos del mismo usuario e IP | 8 × 401 y luego 429 | 401,401,401,401,401,401,401,401,429 | Pasa |
| 1 · Bloqueo por intentos | 31 intentos del mismo usuario cambiando la IP en cada uno | 429 (límite por usuario) | 429 | Pasa |
| 1 · Bloqueo por intentos | Otro usuario sigue entrando tras el bloqueo | 200 | 200 | Pasa |
| 2 · Roles en la API | Bandeja sin sesión | 401 | 401 | Pasa |
| 2 · Roles en la API | Asesor intenta cambiar un precio | 403 | 403 | Pasa |
| 2 · Roles en la API | Asesor intenta ver la cartera RFM | 403 | 403 | Pasa |
| 2 · Solo gerencia y con margen | Gerencia pone un precio bajo el margen mínimo | 400 | 400 | Pasa |
| 3 · Consultas parametrizadas | Inyección SQL en el filtro de marca | no devuelve todo el catálogo | 1 resultado(s) | Pasa |
| 3 · Validación | Solicitud sin autorización Ley 1581 | 400 | 400 | Pasa |
| 3 · Validación | Correo y segmento inválidos | 400 | 400 | Pasa |
| 4 · Claves y base no expuestas | GET /.env | 404 | 404 | Pasa |
| 4 · Claves y base no expuestas | GET /data/carsystem.db | 404 | 404 | Pasa |
| 4 · Claves y base no expuestas | GET /src/server.js | 404 | 404 | Pasa |
| 4 · Claves y base no expuestas | GET /package.json | 404 | 404 | Pasa |
| 4 · Power BI con token | Tabla de BI sin token | 401 | 401 | Pasa |
| 8 · Clave de Gemini solo en la API | CSP connect-src 'self' (el navegador no llama a Gemini) | connect-src 'self' | presente | Pasa |
| Cabeceras | X-Frame-Options | DENY | DENY | Pasa |
| 6 · Usuario y hora de cada cambio | La auditoría registra el acceso denegado | acceso_denegado | registrado | Pasa |
| 7 · Respaldo de SQLite | Gerencia crea un respaldo | 200 + archivo | 200 carsystem-20261205-174004.db | Pasa |
