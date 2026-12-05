# Power BI · conector Web sobre endpoints de solo lectura

> **Decisión del equipo:** para la entrega no se construyó un `.pbix`. El MVP tiene su propio tablero en tiempo real
> con los 9 indicadores, línea base y meta (ver la justificación en `docs/negocio.md`). Esta guía queda para conectar
> Power BI si Carsystem lo necesita después; los endpoints ya están activos.

La API expone 4 tablas de solo lectura, protegidas con `BI_TOKEN` (en `.env`):

| Tabla | URL |
|---|---|
| Cotizaciones (históricas y del MVP) | `http://localhost:3000/api/bi/cotizaciones?token=<BI_TOKEN>` |
| Indicadores con línea base y meta | `http://localhost:3000/api/bi/indicadores?token=<BI_TOKEN>` |
| Campañas (ROAS, costo por venta) | `http://localhost:3000/api/bi/campanas?token=<BI_TOKEN>` |
| Inventario y punto de reorden | `http://localhost:3000/api/bi/inventario?token=<BI_TOKEN>` |

## Pasos

1. Power BI Desktop → *Obtener datos → Web* → pegar la URL de `cotizaciones`.
2. En Power Query: *A tabla* → expandir columnas → tipos (fechas en `recibida_en`, número en `minutos_respuesta`).
3. Medidas DAX sugeridas:

```DAX
Tiempo mediano (min) = MEDIAN ( cotizaciones[minutos_respuesta] )
Tiempo mediano MVP = CALCULATE ( [Tiempo mediano (min)], cotizaciones[historica] = 0 )
Línea base = CALCULATE ( [Tiempo mediano (min)], cotizaciones[historica] = 1 )   -- 240 min
Tasa de cierre = DIVIDE ( CALCULATE ( COUNTROWS ( cotizaciones ), cotizaciones[estado] = "ganada" ),
                          CALCULATE ( COUNTROWS ( cotizaciones ), cotizaciones[estado] IN { "ganada", "perdida" } ) )
% automáticas = DIVIDE ( CALCULATE ( COUNTROWS ( cotizaciones ), cotizaciones[automatica] = 1, cotizaciones[historica] = 0 ),
                        CALCULATE ( COUNTROWS ( cotizaciones ), cotizaciones[historica] = 0 ) )
```

4. *Actualizar*: el tiempo de respuesta cambia con cada cotización nueva del MVP.
5. Guardar como `docs/tablero.pbix`.

Sin Power BI, el mismo tablero está en la pestaña **Tablero** de la aplicación (`GET /api/indicadores`).
