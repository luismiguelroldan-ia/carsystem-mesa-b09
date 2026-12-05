# Seguridad y gobierno de datos · 8 controles con evidencia

| # | Control | Cómo se cumple | Evidencia (cómo verificarlo) |
|---|---|---|---|
| 1 | Autenticación con hash | Contraseñas con `scrypt` + sal aleatoria; comparación en tiempo constante; 8 intentos fallidos bloquean la IP 15 min | `src/security.js` (`hashPassword`, `verify`, `login`). En la base, `usuarios.hash` nunca guarda la contraseña |
| 2 | Rol verificado en la API; solo gerencia cambia precios | Middleware `requiere(...roles)` en cada ruta; `PUT /api/productos/:sku/precio` exige `gerencia` y margen mínimo | Con sesión de asesor, cambiar un precio responde **403** y queda `acceso_denegado` en Auditoría |
| 3 | Validación y consultas parametrizadas | Toda consulta usa `prepare(...).run(?)`; validador `V` (longitud, tipo, listas cerradas, correo) | `GET /api/catalogo?marca=Renault' OR 1=1--` devuelve 1 resultado (el filtro "Varios"), no todo el catálogo |
| 4 | Claves en variables de entorno | `.env` (en `.gitignore`); `iniciar.bat` genera contraseñas y token aleatorios | `git grep -i "AIza\|PASS_GERENCIA="` en el repo no encuentra valores |
| 5 | Solo datos del caso | La base solo tiene los 9 CSV del expediente y lo que registra el MVP; correo y teléfono no van a Gemini | `src/ai.js`: el expediente enviado a Gemini lista solo producto, vehículo, canal y mensaje |
| 6 | Usuario y hora de cada cambio | Tabla `auditoria` (login, cierres, precios, respaldos, accesos denegados) | Pestaña *Auditoría* (gerencia) |
| 7 | Respaldo y restauración de SQLite | `VACUUM INTO` (copia consistente en caliente) y restauración con la API detenida | `npm run respaldo`; botón *Crear respaldo* en Auditoría; `node scripts/respaldo.js restaurar <archivo>` |
| 8 | Clave de Gemini solo en la API; el asesor confirma | La clave solo se lee en el servidor; la interfaz no la conoce; el borrador se edita y confirma en la bandeja; un filtro elimina cifras y porcentajes del borrador | CSP `connect-src 'self'` en las cabeceras; prueba 5 de `npm test` |

## Además

- Cookies de sesión `HttpOnly`, `SameSite=Strict` y `Secure` con `COOKIE_SECURE=1` (HTTPS). Sesión de 8 h.
- Cabeceras: `Content-Security-Policy`, `X-Frame-Options: DENY`, `X-Content-Type-Options`, `HSTS` en HTTPS.
- Power BI solo lee, con token (`BI_TOKEN`) comparado en tiempo constante.
- Ley 1581: autorización obligatoria para cotizar; autorización **separada** y opcional para seguimiento;
  máximo 2 recordatorios; enlace de baja en cada recordatorio (`/api/baja/<token>`).
- La cartera RFM solo la ve gerencia (`GET /api/rfm` → 403 para asesor).
- Usuarios de prueba sin contraseñas por defecto: si falta `PASS_*`, el usuario no se crea.

## Al publicar y al terminar

- Solo HTTPS (Render lo da por defecto); la base vive en el disco del servicio, nunca en un sitio estático.
- Activar verificación en dos pasos en GitHub y Render, y alerta de presupuesto si la plataforma la ofrece.
- Tras la calificación: suspender el servicio, borrar la base publicada y **revocar** la clave de Gemini y el token de BI.
