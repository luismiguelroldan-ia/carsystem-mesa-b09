# Despliegue

## Dónde quedó

| Opción | Estado | Cómo se entra |
|---|---|---|
| **Local (obligatorio)** | Listo | `iniciar.bat` (Windows) o `./iniciar.sh` → http://localhost:3000 |
| **Render (URL pública HTTPS)** | Publicado (plan gratuito, Blueprint) | https://carsystem-mesa-b09.onrender.com |

## Por qué

- **Local**: lo pide la guía como mínimo, no depende de cuentas ni pagos y se levanta con un comando desde una copia limpia.
- **Render (plan gratuito)**: da HTTPS sin configurar certificados, ejecuta Node sin contenedores escritos por nosotros
  y lee variables de entorno cifradas. No pide tarjeta para el plan gratuito.
  Límite conocido: el servicio gratuito se duerme tras 15 minutos sin uso (la primera visita tarda ~30 s) y el disco
  es temporal: al reiniciarse, la base se recrea desde los CSV. Para la calificación es suficiente; en producción
  se usaría un disco persistente o PostgreSQL.

## Pasos en Render (Blueprint)

La configuración está en `render.yaml`: Node 24, comandos de build y arranque, verificación de salud, cookies seguras
y contraseñas/token generados al azar por Render.

1. render.com → *Get Started* → entrar con GitHub y autorizar el repositorio `carsystem-mesa-b09`.
2. *New → Blueprint* → elegir el repositorio → *Apply*. Los campos opcionales (`GEMINI_API_KEY`, `BREVO_API_KEY`, `MAIL_FROM`, `WEBHOOK_URL`) pueden quedar vacíos y llenarse después en *Environment*.
3. Esperar el primer despliegue (3–5 min) y abrir la URL `https://carsystem-mesa-b09.onrender.com` (o la que asigne Render).
4. Contraseñas de prueba: servicio → *Environment* → `PASS_GERENCIA` y `PASS_ASESOR`.
5. Probar el guion del README. La URL pública para el enlace de baja se toma de `RENDER_EXTERNAL_URL`.

## Controles activados al publicar

- Solo HTTPS (Render redirige HTTP → HTTPS); `COOKIE_SECURE=1` activa cookies `Secure` y HSTS.
- La API, la base y las claves están en el servidor: la interfaz es servida por la API y no hay sitio estático con claves.
- Claves solo en *Environment* de Render, nunca en el repositorio.
- Usuarios de prueba con contraseñas aleatorias, entregadas en el formulario docente (nunca en el repositorio).
- Dos pasos en GitHub y Render.
- Activos en producción: Gemini (`gemini-3.5-flash-lite`) y correo por Brevo (API HTTPS, porque Render gratuito bloquea SMTP).
- Al terminar la calificación: suspender el servicio y revocar las claves de Gemini y Brevo y el token de BI.
