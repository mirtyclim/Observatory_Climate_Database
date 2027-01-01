# Frontend

Interfaz React + Vite + TypeScript de solo lectura para consultar y descargar observaciones de la API FastAPI. No incluye carga de archivos, reprocesamiento ni datos simulados.

## Requisitos y desarrollo local

- Node.js 22 o superior y npm.
- La API disponible en `http://127.0.0.1:8000`.

Desde la raíz del repositorio, iniciar la base y la API:

```powershell
docker compose up --build -d db api
```

En otra terminal:

```powershell
Set-Location frontend
npm ci
npm run generate:api
npm run dev
```

Abrir <http://127.0.0.1:5173>. Vite reenvía `/api` y `/openapi.json` a la API local. `VITE_API_BASE_URL` puede configurarse en `frontend/.env.local`; si se usa otro origen, el backend debe permitirlo mediante CORS.

## Tipos, pruebas y compilación

La API de FastAPI es la fuente de verdad de los contratos. Con la API ejecutándose en el puerto 8000, regenerar los tipos después de un cambio de esquema:

```powershell
npm run generate:api
```

Validar y compilar:

```powershell
npm test
npm run build
```

## Aplicación completa con Docker

Desde la raíz del repositorio, crear `.env` desde `backend\.env.example` y configurar contraseñas seguras. Luego iniciar los tres servicios:

```powershell
docker compose -f docker-compose.yml -f frontend/docker-compose.yml up --build -d
```

La interfaz queda en <http://127.0.0.1:5173> y la API en <http://127.0.0.1:8000/docs>. Para detenerlos sin borrar la base:

```powershell
docker compose -f docker-compose.yml -f frontend/docker-compose.yml down
```

## Funciones disponibles

- Fuentes, estaciones y variables con nombre canónico, código, unidad y disponibilidad por fuente/estación se obtienen de `GET /api/v1/observations/catalogs`; las opciones se limitan según la selección actual.
- Fuentes, estaciones y variables admiten selección múltiple mediante menús buscables. La estación se identifica por el par fuente+código para no confundir códigos coincidentes. Los filtros y el orden por fecha se conservan en la URL mediante parámetros repetidos; orden, paginación y total usan la consulta del servidor.
- Descarga CSV, Excel o JSON con los filtros activos, sin limitarse a la página visible. Se puede elegir formato **largo** (una fila por medición) o **ancho** (una columna por variable; unidades en encabezados y estado por variable).
- El modo claro/oscuro se puede cambiar desde la barra superior. La preferencia queda guardada en este navegador; al primer ingreso se considera la preferencia del sistema.
- Las fechas se muestran como `dd/mm/aaaa` sin convertirlas por zona horaria; los valores faltantes se muestran como “—”.
- La consulta muestra los documentos de origen como texto, porque la API no expone enlaces a los archivos.

No se simulan cobertura diaria, historial de versiones, filtros por estado/contexto ni páginas de estaciones y variables: esos endpoints aún no están disponibles en el backend. Tampoco hay todavía un flujo de autenticación.

## Seguridad

El backend actual no tiene autenticación/autorización y no debe exponerse a redes compartidas ni publicarse con datos privados. Los permisos deben validarse en la API; ocultar controles en esta interfaz no brinda seguridad. El contenedor del frontend publica el puerto en `127.0.0.1` para desarrollo local.

Volver a la [guía general](../README.md) o a la [guía del backend](../backend/README.md).
