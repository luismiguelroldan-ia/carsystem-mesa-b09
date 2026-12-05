# Despliegue

## Dónde quedó

| Opción | Estado | Cómo se entra |
|---|---|---|
| **Local (obligatorio)** | Listo | `iniciar.bat` (Windows) o `./iniciar.sh` → http://localhost:3000 |
| **Render (URL pública HTTPS)** | Pendiente de crear el servicio con la cuenta del equipo | `https://<servicio>.onrender.com` (anotar en `integrantes.txt`) |

## Por qué

- **Local**: lo pide la guía como mínimo, no depende de cuentas ni pagos y se levanta con un comando desde una copia limpia.
- **Render (plan gratuito)**: da HTTPS sin configurar certificados, ejecuta Node sin contenedores escritos por nosotros
  y lee variables de entorno cifradas. No pide tarjeta para el plan gratuito.
  Límite conocido: el servicio gratuito se duerme tras 15 minutos sin uso (la primera visita tarda ~30 s) y el disco
  es temporal: al reiniciarse, la base se recrea desde los CSV. Para la calificación es suficiente; en producción
  se usaría un disco persistente o PostgreSQL.

## Pasos en Render

1. Subir el repositorio a GitHub (sin `.env`, sin `data/*.db`).
2. Render → *New → Web Service* → conectar el repositorio.
3. Build command: `npm install --omit=dev && node scripts/preparar.js` · Start command: `node src/server.js`.
4. *Environment*: `PASS_GERENCIA`, `PASS_ASESOR` (mínimo 10 caracteres), `BI_TOKEN`, `GEMINI_API_KEY`,
   `PUBLIC_URL=https://<servicio>.onrender.com`, `COOKIE_SECURE=1`, `SEGUIMIENTO_MINUTOS=2` y, si los hay, `SMTP_*` y `WEBHOOK_URL`.
5. Abrir la URL y probar el guion del README.

## Controles activados al publicar

- Solo HTTPS (Render redirige HTTP → HTTPS); `COOKIE_SECURE=1` activa cookies `Secure` y HSTS.
- La API, la base y las claves están en el servidor: la interfaz es servida por la API y no hay sitio estático con claves.
- Claves solo en *Environment* de Render, nunca en el repositorio.
- Usuarios de prueba con contraseñas aleatorias, entregadas en el formulario docente (nunca en el repositorio).
- Dos pasos en GitHub y Render.
- Al terminar la calificación: suspender el servicio y revocar la clave de Gemini y el token de BI.
