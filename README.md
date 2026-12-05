# Carsystem 360 · MVP · Mesa B-09

MVP para reducir el tiempo de respuesta en la venta de repuestos de Carsystem (Medellín).
Base relacional propia (SQLite), API propia (Node.js + Express) que concentra reglas y seguridad,
interfaz servida por la API, IA (Gemini) llamada solo desde la API y tablero de indicadores.

> Línea base (bootcamp 1): mediana de **4 h** para dar el precio, **52 de 96** cotizaciones perdidas
> (cierre 45,8 %, COT-01) e inventario registrado de **284** unidades frente a **127** físicas (INV-01).

## Arranque con un solo comando

Requisito: **Node.js 22.13 o superior** (https://nodejs.org, versión LTS).

| Sistema | Comando |
|---|---|
| Windows | doble clic en `iniciar.bat` (o `iniciar.bat` en una terminal) |
| macOS / Linux | `./iniciar.sh` |

El script instala dependencias, crea `.env` con contraseñas y token aleatorios (si no existe), crea la base
`data/carsystem.db`, carga los 9 CSV de `data/csv/` y levanta la API en **http://localhost:3000**.

Las contraseñas de los usuarios de prueba quedan en `.env` (`PASS_GERENCIA`, `PASS_ASESOR`). No están en el repositorio.

## Cómo probarlo (guion para el jurado)

1. **Catálogo** (sin sesión): elige *Renault → Sandero → 2016*. Se ven los repuestos compatibles con precio y existencias.
2. **Respuesta automática**: *Cotizar* en *Filtro de aire*, llena el formulario, marca la autorización (Ley 1581) y envía.
   Con existencias, la API calcula precio y vigencia, registra la hora y envía el correo en menos de 1 segundo.
3. **Bandeja del asesor**: cotiza *Radiador* con cantidad 10 y el mensaje "lo necesito hoy". Sin existencias, va a la bandeja
   con urgencia y borrador de Gemini. Entra como `asesor` (botón *Equipo*), revisa el borrador y *Confirmar y enviar*.
4. **Cierre con motivo**: en *Cotizaciones*, marca una como *Ganada* (descuenta existencias) y otra como *Perdida por…* (motivo obligatorio).
5. **Tablero**: los 9 indicadores frente a línea base y meta; el tiempo de respuesta cambia al actualizar.
6. **Seguimiento**: si el cliente autorizó recordatorios, a los `SEGUIMIENTO_MINUTOS` (2 para la prueba) sale el recordatorio
   versión A o B por correo y al webhook. Se ve en *Buzón*.
7. **Gerencia** (`gerencia`): cambia precios (la API exige margen mínimo), ve RFM, campañas con ROAS, auditoría y crea respaldos.
8. **Atribución**: abre `http://localhost:3000/?c=WA-CMP01` y cotiza: la cotización queda con su campaña.

## Configuración opcional (`.env`)

| Variable | Para qué | Sin ella |
|---|---|---|
| `GEMINI_API_KEY` | urgencia y borrador en la bandeja; preguntas frecuentes | regla local equivalente |
| `BREVO_API_KEY`, `MAIL_FROM` | envío real de correos por API (funciona en Render) | se registra como *simulado* en el Buzón |
| `SMTP_*` | correo por SMTP (solo local: Render gratuito bloquea SMTP) | — |
| `WEBHOOK_URL` | seguimiento en Make, n8n o webhook.site | *simulado* en el Buzón |
| `BI_TOKEN` | Power BI (`/api/bi/<tabla>?token=`) | se genera solo |

## Comandos

```
npm test               # 5 pruebas de precio con margen mínimo
npm run respaldo       # copia consistente de la base en data/respaldos/
node scripts/respaldo.js restaurar <archivo>   # con la API detenida
npm run evaluar-ia     # precisión sobre 10 PQR y 3 ataques -> docs/evidencias/evaluacion-ia.md
npm run evidencias-seguridad   # 21 pruebas de los controles (con la API en marcha) -> docs/evidencias/seguridad.md
```

## Estructura

```
src/server.js      API: rutas, flujo, seguimiento automático, endpoints de Power BI
src/db.js          esquema relacional, carga de CSV, auditoría
src/pricing.js     reglas de precio (segmento, RFM, oferta, margen mínimo)
src/security.js    hash scrypt, sesiones, roles, validación, cabeceras
src/ai.js          Gemini (solo servidor), instrucciones versionadas, filtro de precios
src/notify.js      correo (Brevo por API o SMTP) y webhook
src/analytics.js   9 indicadores, RFM, ROAS, punto de reorden
public/            interfaz (solo habla con /api)
docs/              despliegue, seguridad, negocio, Power BI, aportes, nota de IA, evidencias
```

## Documentación

- [docs/despliegue.md](docs/despliegue.md) · [docs/seguridad.md](docs/seguridad.md) · [docs/negocio.md](docs/negocio.md)
- [docs/powerbi.md](docs/powerbi.md) · [docs/aportes.md](docs/aportes.md) · [docs/nota-ia.md](docs/nota-ia.md)
