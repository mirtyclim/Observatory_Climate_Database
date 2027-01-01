# Backend de la Base de Datos Climática

API de consulta e ingesta construida con FastAPI, SQLAlchemy, Pydantic y Alembic sobre PostgreSQL/PostGIS. El modelo común admite fuentes, estaciones, catálogos, documentos y observaciones versionadas; cada organismo conserva su adaptador de ingesta.

## Iniciar API y base con Docker

Desde la raíz del repositorio, crear `.env` si todavía no existe:

```powershell
Copy-Item backend\.env.example .env
```

Editar las contraseñas de ejemplo. Iniciar PostgreSQL y la API:

```powershell
docker compose up --build -d db api
docker compose ps
```

- API: <http://127.0.0.1:8000>
- Swagger: <http://127.0.0.1:8000/docs>
- Salud: <http://127.0.0.1:8000/health>
- Salud de PostgreSQL/PostGIS: <http://127.0.0.1:8000/health/db>

En Docker, la API se conecta al servicio `db` por la red interna. `POSTGRES_PORT` en `.env` solo configura el puerto de PostgreSQL publicado en el equipo; `API_PORT` permite cambiar el puerto local de la API.

Los logs se consultan con `docker compose logs -f api`. Para detener los servicios sin borrar datos, ejecutar `docker compose down`. No usar `docker compose down -v` salvo que se quiera eliminar permanentemente el volumen de PostgreSQL.

## Ejecutar FastAPI fuera de Docker

Requiere Python 3.12 y PostgreSQL/PostGIS en ejecución. Desde la raíz:

```powershell
docker compose up -d db
py -3.12 -m venv backend\.venv
.\backend\.venv\Scripts\Activate.ps1
python -m pip install -r backend\requirements.txt
Set-Location backend
python -m uvicorn app.main:app --reload
```

La API queda en <http://127.0.0.1:8000/docs>. El `.env` de la raíz debe usar los parámetros de conexión adecuados para el host local.

## Consulta y exportación

`GET /api/v1/observations` devuelve observaciones normalizadas vigentes y paginadas con `limit` y `offset`. Por defecto ordena por fecha descendente; `date_order=asc|desc` permite invertir el orden cronológico sin cambiar los filtros.

Filtros disponibles:

- `source`: código de fuente, por ejemplo `ledesma`.
- `site_code`: código de estación informado por el organismo, por ejemplo `1101`.
- `variable`: código canónico exacto disponible en el catálogo, por ejemplo `daily_air_temperature_minimum`.
- `date`: fecha exacta en ISO `AAAA-MM-DD`, excluyente con el rango.
- `start_date` y `end_date`: límites inclusivos en ISO `AAAA-MM-DD`.

No se filtra por `period_kind`: las observaciones diarias y las de otros períodos permanecen disponibles. La respuesta incluye `X-Total-Count`, que cuenta todos los registros coincidentes antes de paginar.

`GET /api/v1/observations/catalogs` ofrece fuentes, estaciones y variables con observaciones normalizadas disponibles. Cada variable incluye fuente, código canónico, nombre y unidad; estos datos alimentan los selectores del frontend, que no mantiene listas fijas.

Los endpoints `/api/v1/observations/export.csv`, `/export.xlsx` y `/export.json` aceptan los mismos filtros que la consulta y agregan `layout=long|wide` (predeterminado: `long`). La descarga incluye todos los registros coincidentes, no solo la página visible.

- **Largo:** una fila por observación, con variable, valor, unidad y estado.
- **Ancho:** una fila por fuente, estación, fecha y período; cada variable tiene una columna de valor y una columna `<código>__value_status`. La unidad aparece en el encabezado de valor como `<código> [unidad]`. En JSON, los mapas `values`, `units` y `value_status` se indexan por código de variable.

El formato ancho no combina ni promedia fuentes, estaciones o períodos distintos. Si una agrupación contiene dos observaciones del mismo código de variable y no se puede representar sin pérdida, la exportación responde con HTTP 422.

Por decisión de producto, las descargas no incluyen `id`, nombre de fuente, código de estación, `ue`, etiqueta de período ni documento fuente. La unidad, el período, el año y el mes de observación se conservan. En la consulta JSON sí se mantienen los campos completos de respuesta.

Ejemplos desde PowerShell:

```powershell
$filtros = "source=ledesma&variable=daily_precipitation&start_date=2026-05-01&end_date=2026-05-31"
curl.exe -L -OJ "http://localhost:8000/api/v1/observations/export.csv?$filtros&layout=long"
curl.exe -L -OJ "http://localhost:8000/api/v1/observations/export.xlsx?$filtros&layout=wide"
curl.exe -L -OJ "http://localhost:8000/api/v1/observations/export.json?$filtros&layout=wide"
```

Swagger documenta parámetros, formatos, ejemplos y respuestas en <http://localhost:8000/docs>.

## Arquitectura

- `app/api/v1/`: rutas HTTP, validación y respuestas.
- `app/schemas/`: contratos Pydantic.
- `app/services/`: casos de uso, filtros y exportaciones.
- `app/repositories/`: consultas SQLAlchemy.
- `app/ingestion/`: flujos y adaptadores particulares por organismo.
- `app/models/`: entidades relacionales.

Los nuevos proveedores deben normalizarse al modelo común, registrando alias, fuente, documento de origen y observaciones. La guía por organismo está en [docs/organismos/README.md](../docs/organismos/README.md); la lógica y el procesamiento de Ledesma están en [docs/organismos/ledesma/README.md](../docs/organismos/ledesma/README.md).

Las observaciones conservan versiones: una corrección crea una versión vigente nueva y mantiene la anterior para trazabilidad. No se exponen operaciones `PUT` o `DELETE` de consulta.

## Migraciones

El contenedor de API aplica `alembic upgrade head` al iniciar. Para revisar la versión:

```powershell
docker compose exec api alembic current
```

Las extensiones PostGIS se activan al inicializar un volumen vacío mediante `scripts/init-db/01-enable-postgis.sql`. Si hace falta verificar una instancia ya creada:

```powershell
docker compose exec db psql -U postgres -d observatorio_climatico -c "CREATE EXTENSION IF NOT EXISTS postgis;"
```

## Pruebas

Con la API en Docker:

```powershell
docker compose exec api python -m pytest tests -q
```

O desde `backend` con el entorno virtual activado:

```powershell
Set-Location backend
python -m pytest tests -q
```

## Acceso de desarrollo a PostgreSQL

```powershell
docker compose exec db psql -U postgres -d observatorio_climatico
```

Consultas útiles:

```sql
\dt
SELECT code, name FROM data_sources;
SELECT code, name, canonical_unit FROM variables ORDER BY code;
SELECT observation_date, source_site_code, source_variable_name, value, value_status
FROM observations
WHERE is_current = true
ORDER BY observation_date DESC, source_site_code
LIMIT 20;
\q
```

Para reiniciar solamente los datos del MVP (acción irreversible), se puede truncar de forma controlada dentro de `psql`:

```sql
BEGIN;
TRUNCATE TABLE observations, ingestion_batches, documents, variable_aliases, variables, data_sources
RESTART IDENTITY CASCADE;
COMMIT;
\q
```

Respaldar la base antes de hacerlo. Los archivos de `storage/processed/` y `storage/rejected/` no se borran con esta operación.

## Seguridad

El backend actual no implementa autenticación/autorización ni CORS. La API se publica localmente en el Compose de desarrollo. No exponer datos privados en redes compartidas ni publicar la aplicación hasta añadir controles de acceso en el servidor.

Volver a la [guía general](../README.md) o a la [guía del frontend](../frontend/README.md).
