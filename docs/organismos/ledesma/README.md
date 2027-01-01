# Integración de Ledesma (PDF)

Guía del adaptador que procesa informes meteorológicos diarios de Ledesma. La API recibe cada informe en `POST /api/v1/ingestions/ledesma-pdf`; el parser y la lógica de normalización están en `backend/app/ingestion/ledesma_pdf.py` y `backend/app/ingestion/service.py`.

## Entrada y archivo fuente

- Los PDF disponibles para esta carga están en `backend/notebook/name_norm/files/`.
- La carpeta está excluida de Git y del contexto de build de Docker.
- El documento original se conserva localmente en `storage/processed/`; un PDF válido que no se pueda interpretar queda en `storage/rejected/`. `storage/` también está excluida de Git.
- La API calcula SHA-256 por fuente y evita insertar dos veces el mismo contenido. Las observaciones y el lote de cada PDF se confirman individualmente.

## Datos extraídos

El adaptador interpreta temperatura mínima y máxima (`degC`) y precipitación (`mm`) para dos tipos de período:

| Bloque del informe | Variables canónicas |
|---|---|
| Diario | `daily_air_temperature_minimum`, `daily_air_temperature_maximum`, `daily_precipitation` |
| `Acum. Mes` | `month_to_date_air_temperature_minimum`, `month_to_date_air_temperature_maximum`, `month_to_date_precipitation_accumulation` |

Los valores de `Acum. Mes` se interpretan como extremos o acumulados desde el inicio del mes hasta la fecha del informe. Se guardan como `period_kind = reported_month`, con la fecha del informe en `observation_date` y el mes informado en `period_label`; no son observaciones diarias.

Las celdas vacías se guardan con `value = NULL` y `value_status = missing`; el cero es una medición válida. No se calculan acumulados para sustituir datos ausentes ni se mezclan datos calculados con valores reportados. Los datos originales del proveedor permanecen sin alterar.

Los códigos de `Casilla` y los textos de finca, sector y UE son contexto de origen, no identificadores globales de estaciones. Las filas totalizadas se excluyen como observaciones.

`observations.observation_year` y `observations.observation_month` se generan en PostgreSQL desde `observation_date`. Para los valores mensuales representan el año y mes de referencia del informe.

## Carga secuencial de los 138 PDF

El script [`scripts/ingest-ledesma-pdfs.ps1`](../../../scripts/ingest-ledesma-pdfs.ps1) usa por defecto la carpeta de entrada anterior, espera 138 archivos y no carga nada sin el parámetro `-Start`. Procesa un archivo por vez, solicita confirmación y muestra el estado de cada respuesta.

Antes de una carga masiva, respalde la base y reinicie el API para aplicar migraciones pendientes:

```powershell
docker compose up --build -d api
docker compose ps
Invoke-RestMethod http://localhost:8000/health/db
```

Desde la raíz del proyecto, ejecute:

```powershell
.\scripts\ingest-ledesma-pdfs.ps1
```

La ejecución anterior es solo una vista previa. Si la lista y el total son correctos, inicie el procesamiento:

```powershell
.\scripts\ingest-ledesma-pdfs.ps1 -Start
```

El script verifica la cantidad configurada, el estado del API y la disponibilidad de `curl.exe` con soporte para `--fail-with-body`. Si se agregan o quitan archivos, revise la selección y ajuste explícitamente `-ExpectedFileCount`; no se cambia silenciosamente el lote esperado.

Si Windows bloquea el `.ps1` por la política de ejecución, siga el procedimiento aprobado para scripts confiables en ese equipo; no desactive ni eluda la política.

## Verificación y errores

La respuesta informa fecha del reporte, filas, valores diarios y mensuales, faltantes, totales ignorados y duplicados. Para consultar documentos y observaciones de Ledesma:

```sql
SELECT d.document_status, count(*) AS documentos
FROM documents d
JOIN data_sources s ON s.id = d.data_source_id
WHERE s.code = 'ledesma'
GROUP BY d.document_status
ORDER BY d.document_status;

SELECT count(*) AS observaciones_vigentes
FROM observations o
JOIN data_sources s ON s.id = o.data_source_id
WHERE s.code = 'ledesma'
  AND o.is_current = true;
```

Si el parser rechaza un PDF, la API devuelve un error y conserva el original en `storage/rejected/`. El hash del documento rechazado queda registrado: volver a enviar los mismos bytes responde como ya recibido y no vuelve a analizarlos. Revisar el mensaje y los logs antes de decidir cómo corregir un rechazo; no borrar registros de documentos para forzar una repetición.

Una ejecución interrumpida puede continuarse volviendo a correr el script: los PDF ya procesados serán reconocidos por su hash y los restantes se intentarán. Revise el resumen y verifique los documentos con estado `processed` antes de considerar completa la carga.
