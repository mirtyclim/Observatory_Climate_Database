# Base de Datos Climática de Jujuy

Aplicación para integrar, normalizar, consultar y descargar observaciones meteorológicas de distintos organismos y proveedores.

## Componentes

- **Backend:** FastAPI, SQLAlchemy, Alembic y PostgreSQL/PostGIS. Consultá [backend/README.md](backend/README.md).
- **Frontend:** React, Vite y TypeScript, interfaz de consulta de solo lectura. Consultá [frontend/README.md](frontend/README.md).
- **Ingesta por organismo:** cada proveedor tiene su adaptador y documentación; ver [docs/organismos/README.md](docs/organismos/README.md) y [Ledesma (PDF)](docs/organismos/ledesma/README.md).

## Flujo general de trabajo

1. PostgreSQL/PostGIS almacena fuentes, documentos y observaciones versionadas.
2. La API ejecuta las migraciones al iniciar y recibe datos a través del adaptador correspondiente a cada organismo. Cada adaptador interpreta su formato y normaliza variables, unidades, períodos y faltantes al modelo común.
3. Las observaciones normalizadas se consultan desde la API. El frontend solo consulta y descarga; no carga ni reprocesa archivos.
4. Para integrar un nuevo organismo, primero revisá la [guía de integraciones](docs/organismos/README.md). El procedimiento específico de los PDF de Ledesma está en su [guía de ingesta](docs/organismos/ledesma/README.md); no se debe volver a ejecutar una carga ya procesada salvo que se quiera reintentarla.

Para una carga de Ledesma, el script `.\scripts\ingest-ledesma-pdfs.ps1` primero muestra una vista previa y solo envía archivos con `-Start`. Consultá la guía de ingesta antes de iniciar una carga o un reintento.

## Iniciar toda la aplicación

Requisitos: Docker Desktop con Docker Compose y Git. Desde la raíz, crear `.env` solo si todavía no existe:
```powershell
Copy-Item backend\.env.example .env
```

Editar `.env` y reemplazar las contraseñas de ejemplo. Para iniciar el sistema completo, ejecutá una sola vez:

```powershell
docker compose -f docker-compose.yml -f frontend/docker-compose.yml up --build -d
docker compose -f docker-compose.yml -f frontend/docker-compose.yml ps
```

Ese comando incluye **PostgreSQL, backend/API y frontend**. Compose espera que la base esté saludable antes de iniciar la API; la API aplica las migraciones y luego levanta FastAPI. El contenedor del frontend se inicia después del contenedor de la API. No hace falta iniciar cada parte por separado en este modo.

- Frontend: <http://127.0.0.1:5173>
- API y Swagger: <http://127.0.0.1:8000/docs>
- Salud de la API: <http://127.0.0.1:8000/health>

## Ejecutar componentes por separado

1. **Base de datos y backend/API:** desde la raíz, ejecutar `docker compose up --build -d db api`. Esperá a que la API responda en <http://127.0.0.1:8000/health>; las migraciones se aplican al iniciar.
2. **Frontend en desarrollo:** una vez iniciada la API, con Node.js 22+ ejecutar `Set-Location frontend`, `npm ci` y `npm run dev`. Ver los detalles en [frontend/README.md](frontend/README.md).
- **Pruebas del backend:** `docker compose exec api python -m pytest tests -q`. Para los comandos completos de pruebas, migraciones y conexión a la base, consultar [backend/README.md](backend/README.md).

Para detener la aplicación sin borrar la base de datos:

```powershell
docker compose -f docker-compose.yml -f frontend/docker-compose.yml down
```

El frontend/API actuales no implementan autenticación ni autorización. Ejecutarlos solo en desarrollo local; **no publicar ni exponer la aplicación o los datos privados** antes de restringirlos en el backend.

La base local persiste en un volumen Docker y los archivos en `storage/`, fuera de Git. Detener Compose con `down` conserva los datos; no usar `down -v` salvo que se quiera borrar el volumen. Alembic actualiza el esquema, no reemplaza un backup ni transfiere datos a producción. El procedimiento de respaldo, restauración y despliegue está en [backend/README.md](backend/README.md).
