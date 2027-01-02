# Despliegue, migraciones e ingesta continua: desarrollo y producción

Este documento describe cómo se trabaja hoy en el proyecto y cómo pasar a un esquema operativo con **dos ambientes aislados** (desarrollo y producción) sobre la infraestructura habilitada por el Data Center de Jujuy. Está pensado para el estado actual del repositorio: una API FastAPI + PostgreSQL/PostGIS, frontend React servido por Nginx, migraciones Alembic e ingesta de PDF por organismo.

---

## 1. Estado actual del proyecto (punto de partida)

Verificado sobre el repositorio y la base local:

| Aspecto | Situación actual |
|---|---|
| Motor | PostgreSQL 16 + PostGIS 16.3 (`postgis/postgis:16-3.5`), con `scripts/init-db/01-enable-postgis.sql` |
| Migraciones | 5 revisiones lineales, `head = 20270101_05`: `01_initial_observations`, `02_unique_source_document_hash`, `03_observation_calendar_fields`, `04_stations_postgis`, `05_publication_flags` |
| Arranque de la API | `backend/Dockerfile` ejecuta `alembic upgrade head && uvicorn ... --reload` (migración automática al iniciar el contenedor) |
| Esquema implementado | 8 tablas propias: `data_sources`, `documents`, `ingestion_batches`, `variables`, `variable_aliases`, `observations`, `stations`, `station_identifiers` (+ `alembic_version`, `spatial_ref_sys` y extensiones PostGIS). El diseño objetivo de 17 tablas está en `docs/DATABASE_DESIGN.md` |
| Datos en la base local de desarrollo | 1 fuente (`ledesma`), 45 estaciones con coordenadas PostGIS, 36.612 observaciones vigentes, 138 PDFs procesados |
| Ingesta | `POST /api/v1/ingestions/ledesma-pdf`, con deduplicación por SHA-256 y versionado de observaciones (`identity_key` + `is_current`) |
| Consulta en "tiempo real" | El frontend consulta la API con React Query: `staleTime: 30 s`, panel de estación cada `60 s`, visor cada `120 s` (polling, no WebSockets) |
| Publicación | `publication_level` en `data_sources` y `stations` (`internal` por defecto), usado por `/api/v1/viewer` |
| CI/CD | **No existe** `.github/workflows` ni pipeline automatizado: el deploy hoy es **manual** |
| Seguridad | **Sin autenticación ni autorización** en la API. Los puertos del Compose están enlazados a `127.0.0.1` |

> **Conclusión clave:** hoy no hay "migración de datos" entre ambientes como un paso automático. Hay (a) migraciones de **esquema** con Alembic y (b) **carga de datos** mediante la API de ingesta. Mantener esos dos conceptos separados es la base del procedimiento que sigue.

---

## 2. Infraestructura objetivo

| Servidor | Rol | Recursos | Red / exposición |
|---|---|---|---|
| `145-dpcclimatico-1` | Nginx Proxy Manager (NPM) | VPS con IP pública `45.186.124.186`, puertos 80/443 | Único punto expuesto a Internet; termina TLS |
| `145-dpcclimatico-2` | **Desarrollo** | 2 vCPU, 8 GB RAM, 30 GB SSD, Ubuntu 24.04 LTS | Acceso SSH; red privada/VPN hacia NPM |
| `145-dpcclimatico-3` | **Producción** | 2 vCPU, 8 GB RAM, 30 GB SSD, Ubuntu 24.04 LTS | Acceso SSH; red privada/VPN hacia NPM |

Claves SSH ya habilitadas.

### Diagrama de infraestructura

```mermaid
flowchart LR
    subgraph Internet["Internet"]
        USR["Usuarios / navegador"]
        PROV["Proveedor de PDFs"]
    end

    subgraph VPS1["145-dpcclimatico-1 · NPM"]
        NPM["Nginx Proxy Manager<br/>45.186.124.186 :80/:443<br/>TLS Let's Encrypt + Access List"]
    end

    subgraph VPN["Red privada / WireGuard entre VPS"]
        LINK["Enlace privado<br/>sin exposición pública de BD ni API"]
    end

    subgraph VPS2["145-dpcclimatico-2 · Desarrollo"]
        DEVFE["nginx frontend :5173"]
        DEVAPI["FastAPI :8000<br/>alembic upgrade head"]
        DEVDB[("PostgreSQL + PostGIS<br/>datos de prueba")]
        DEVST[("storage/ PDFs de prueba")]
        DEVDIR["incoming/ PDFs de prueba"]
        DEVFE --> DEVAPI --> DEVDB
        DEVAPI --> DEVST
        DEVDIR --> DEVAPI
    end

    subgraph VPS3["145-dpcclimatico-3 · Producción"]
        PRODFE["nginx frontend :5173"]
        PRODAPI["FastAPI :8000<br/>alembic upgrade head"]
        PRODDB[("PostgreSQL + PostGIS<br/>datos reales")]
        PRODST[("storage/ PDFs originales")]
        PRODDIR["incoming/ PDFs diarios"]
        PRODFE --> PRODAPI --> PRODDB
        PRODAPI --> PRODST
        PRODDIR --> PRODAPI
    end

    USR -->|"HTTPS dominio dev / prod"| NPM
    NPM -->|"Proxy Host → IP privada dev"| LINK
    NPM -->|"Proxy Host → IP privada prod"| LINK
    LINK --> DEVFE
    LINK --> PRODFE
    PROV -.->|"SFTP / correo / descarga<br/>al servidor de producción"| PRODDIR
```

### Ajuste de red necesario (importante)

Los `docker-compose.yml` actuales publican los puertos **solo en `127.0.0.1`** (`127.0.0.1:${FRONTEND_PORT:-5173}:80`, `127.0.0.1:${API_PORT:-8000}:8000`, `127.0.0.1:${POSTGRES_PORT:-5432}:5432`). Con esa configuración, **NPM en otra VPS no puede alcanzar el frontend** porque `127.0.0.1` se refiere a cada máquina por separado.

Antes de configurar NPM:

1. Crear una red privada entre las 3 VPS (WireGuard, Tailscale o la VPN del Data Center).
2. Permitir un host de enlace configurable en `docker-compose.yml` y `frontend/docker-compose.yml`:
   ```yaml
   ports:
     - "${FRONTEND_BIND_HOST:-127.0.0.1}:${FRONTEND_PORT:-5173}:80"
   ```
3. En cada servidor, `.env` define `FRONTEND_BIND_HOST=<IP privada de esa VPS>`; la API y PostgreSQL **siguen en `127.0.0.1`** y nunca se exponen a la red privada ni a Internet.
4. `ufw` en cada VPS: permitir SSH solo desde tu IP administrativa y el puerto del frontend **solo desde la IP privada de NPM**.

**Configuración en NPM (`145-dpcclimatico-1`):**

| Proxy Host | Destination | SSL | Notas |
|---|---|---|---|
| `dev.<dominio>` | `http://<IP privada dev>:5173` | Let's Encrypt | Activar *Access List* (Basic Auth) para desarrollo |
| `observatorio.<dominio>` | `http://<IP privada prod>:5173` | Let's Encrypt, Force SSL | Sin exponer `:8000` ni `:5432` |

El `frontend/nginx.conf` ya redirige `/api/` y `/openapi.json` al contenedor `api:8000` dentro de la red interna de Docker, así que NPM solo necesita apuntar al frontend. Se recomienda además bloquear `/docs`, `/redoc`, `/openapi.json` y `/api/v1/ingestions/*` en producción hasta que exista autenticación.

---

## 3. Migraciones: esquema vs. datos

### 3.1 Migraciones de esquema (Alembic)

Alembic mantiene el historial de DDL en `backend/alembic/versions/` y la versión aplicada en `alembic_version`. Cada revisión tiene `down_revision`, formando una cadena lineal única:

```mermaid
flowchart LR
    R01["20261126_01<br/>tablas base MVP"] --> R02["20261126_02<br/>UNIQUE fuente + sha256"]
    R02 --> R03["20261231_03<br/>observation_year / month"]
    R03 --> R04["20270101_04<br/>stations + PostGIS<br/>station_identifiers"]
    R04 --> R05["20270101_05<br/>publication_level"]
    R05 -.->|"próxima revisión"| R06["20270xxx_06 ..."]
```

**Reglas obligatorias:**

1. **Una sola `head`**: verificar con `docker compose exec -T api alembic heads` antes de desplegar.
2. **Nunca editar una migración ya aplicada** en dev o prod. Si hay un error, crear una nueva revisión que lo corrija.
3. **Nunca mezclar DDL con cargas masivas de datos** en la misma migración si el volumen es grande; para datos usar scripts explícitos e idempotentes.
4. **Expand → migrate → contract**: para cambios en columnas usadas por la API, primero agregar la columna compatible (expand), desplegar código que la tolera, migrar datos y recién después eliminar lo viejo (contract). Así un deploy no rompe la versión anterior.
5. **Probar siempre en desarrollo** contra una copia de datos representativa antes de tocar producción.
6. **Respaldo previo en producción**, y verificación de `alembic current` después del arranque.

**Cómo crear una migración nueva (en tu máquina de desarrollo):**

```powershell
# 1. Asegurarte de que la base local está en head
docker compose exec -T api alembic current
docker compose exec -T api alembic heads

# 2. Editar backend/app/models/*.py y generar revisión
docker compose exec -T api alembic revision --autogenerate -m "descripcion_del_cambio"

# 3. Revisar manualmente el archivo generado (autogenerate no infiere todo:
#    índices parciales, columnas generadas, Geografía, datos, constraints con nombre)
# 4. Probar upgrade y downgrade en desarrollo
docker compose exec -T api alembic upgrade head
docker compose exec -T api python -m pytest tests -q

# 5. Confirmar que hay una sola head
docker compose exec -T api alembic heads
```

**Aplicación en cada ambiente:** el contenedor `api` ya ejecuta `alembic upgrade head` al arrancar, por lo que **al hacer deploy de una nueva imagen con una migración, el esquema se actualiza automáticamente**. En producción, la secuencia segura es:

```bash
# En 145-dpcclimatico-3 (antes de levantar la nueva versión)
cd /opt/observatorio
./scripts/backup-db.sh                       # respaldo obligatorio
git pull origin main
docker compose -f docker-compose.yml -f frontend/docker-compose.yml up --build -d
docker compose exec -T api alembic current   # debe coincidir con alembic heads
curl -fsS http://127.0.0.1:8000/health
curl -fsS http://127.0.0.1:8000/health/db
```

**Política de rollback:** no se recomienda `alembic downgrade` en producción si la migración ya fue usada por datos nuevos (puede destruir columnas/índices). Ante un fallo: (1) volver al tag/imagen anterior del código, (2) si el DDL es incompatible, restaurar el respaldo lógico (`pg_restore`), o (3) escribir una migración *forward* que revierta el efecto sin perder datos.

### 3.2 Migración de datos (carga inicial y diaria)

**No existe un "dump de producción" que se empuje desde desarrollo.** El flujo correcto es:

```mermaid
flowchart TD
    A["Código + migraciones<br/>versionados en Git"] --> B["Deploy en DESARROLLO"]
    A --> C["Deploy en PRODUCCIÓN"]
    B --> D["Cargar PDFs de prueba<br/>vía API de ingesta"]
    C --> E["Cargar PDFs reales<br/>vía API de ingesta"]
    D --> F["Validar parser, consultas,<br/>viewer y performance"]
    F -->|"si hay cambios"| A
    E --> G["Backups + monitoreo"]
```

Puntos concretos para tu caso:

- **Los 138 PDFs y las 45 estaciones con coordenadas que cargaste en tu PC son datos de desarrollo.** No los copies directamente a la base de producción: en producción se vuelven a ingestar los PDFs oficiales desde cero, con el mismo código y las mismas migraciones. La API ya evita duplicados por SHA-256, así que reenviar no genera observaciones repetidas.
- **Catálogos y configuración** (`data_sources`, `variables`, `variable_aliases`, `stations` con `location`, `location_status`, `location_source` y `publication_level`) deben poder reconstruirse de forma reproducible. Llevalos en un **script de sembrado versionado** (por ejemplo `backend/scripts/seed_stations.py` o SQL por entorno) ejecutado manualmente, **nunca automáticamente en el arranque de la API**. Así producción arranca limpia y recibe solo los datos autorizados.
- Si en algún momento decidís promover un dataset validado de desarrollo a producción, hacelo mediante `pg_dump`/`pg_restore` **explícito y auditado**, verificando antes `publication_level`, orígenes (`location_source`), fechas y que no queden datos de prueba. No es el camino habitual.

---

## 4. Flujo de ingesta diaria y visualización

### Diagrama de secuencia

```mermaid
sequenceDiagram
    autonumber
    participant PROV as Proveedor (PDF diario)
    participant DIR as incoming/ en VPS prod
    participant CRON as Tarea programada / worker
    participant API as FastAPI :8000
    participant PARSER as Adaptador por organismo
    participant ST as storage/processed o rejected
    participant DB as PostgreSQL + PostGIS
    participant FE as Frontend (React Query)

    PROV->>DIR: Entrega PDF (SFTP / correo / descarga)
    CRON->>DIR: Detecta archivo nuevo
    CRON->>API: POST /api/v1/ingestions/<organismo> (multipart)
    API->>DB: Busca (data_source_id, sha256)
    alt Hash ya registrado
        DB-->>API: Documento existente
        API-->>CRON: 200 already_processed / already_received
    else Documento nuevo
        API->>PARSER: parse_ledesma_pdf / adaptador correspondiente
        alt Parse OK
            PARSER-->>API: report_date + valores normalizados
            API->>ST: Copia original a processed/<uuid>.pdf
            API->>DB: INSERT documents + ingestion_batches
            API->>DB: UPSERT observations versionadas (is_current)
            API-->>CRON: 201 processed + métricas
        else Parse falla
            PARSER-->>API: PDFParseError
            API->>ST: Copia original a rejected/<uuid>.pdf
            API->>DB: document_status='rejected' + batch='failed'
            API-->>CRON: 422 + mensaje de error
        end
    end
    CRON->>CRON: Log + alerta si hay rechazos
    FE->>API: GET /api/v1/observations (cada 30-60 s)
    API->>DB: SELECT observaciones vigentes
    API-->>FE: JSON + X-Total-Count
    FE->>API: GET /api/v1/viewer/stations.geojson (cada 120 s)
    API-->>FE: GeoJSON con estaciones PostGIS
```

### Qué significa "tiempo real" hoy

- La ingesta es **por entrega de archivo** (push del proveedor o descarga programada), no un stream continuo.
- Una vez que la API confirma el PDF, los datos quedan **inmediatamente disponibles** en PostgreSQL.
- El frontend **no usa WebSockets**: hace polling (30 s de `staleTime`, 60 s en ficha de estación, 120 s en el visor). En la práctica los nuevos datos se ven en **≈ 1 a 2 minutos** sin recargar la página.
- Si más adelante se requiere actualización instantánea (< 1 s), se agrega SSE/WebSocket sobre los mismos endpoints; no hace falta cambiar el modelo de datos.

### Programación de la ingesta diaria

Hoy **no hay scheduler en el repositorio**. En producción se recomienda un `systemd timer` o `cron` en `145-dpcclimatico-3` que:

1. Descarga/lee los PDFs nuevos desde la ubicación acordada con la empresa a `incoming/`.
2. Los envía uno por uno a `http://127.0.0.1:8000/api/v1/ingestions/<organismo>` (sin salir de la máquina).
3. Registra resultado por archivo en un log rotado y alerta si `status != processed` o si `already_received`.
4. Mueve cada PDF a `incoming/processed/` o `incoming/failed/` para no reenviarlo innecesariamente (la deduplicación por hash de todos modos protege).

Con esto, reintentar tras una interrupción es seguro: los ya procesados devuelven `already_processed` y no crean versiones duplicadas.

---

## 5. Desarrollo vs. Producción

| Dimensión | Desarrollo (`145-dpcclimatico-2`) | Producción (`145-dpcclimatico-3`) |
|---|---|---|
| Objetivo | Desarrollar adaptadores, probar migraciones y viewer | Servir datos reales a usuarios |
| Datos | Muestras reales autorizadas o anonimizadas; `publication_level='internal'` | Solo datos oficiales validados; `publication_level` revisado por fuente/estación |
| Base | Base propia, reiniciable desde respaldo/seed | Base persistente en volumen Docker, **nunca** `down -v` sin restaurar |
| `.env` | Contraseñas de desarrollo, `APP_ENV=development`, `DEBUG=true` | Secretos únicos y fuertes, `APP_ENV=production`, `DEBUG=false` |
| Migraciones | Se prueban primero; `alembic upgrade head` al arrancar | Solo revisiones ya probadas en dev; backup previo; `alembic upgrade head` |
| Exposición | NPM con Access List/Basic Auth | NPM con TLS; sin `/docs` ni endpoints de ingesta públicos |
| Ingesta | Manual o carga de fixtures | Programada diaria + reintentos + alertas |
| Backups | Opcionales | Diarios (BD + `storage/`), probados con restore |
| Cambios | Rama `develop` | Rama `main` o tags `vX.Y.Z` |

**Modelo de ramas recomendado (Git Flow simplificado):**

- `develop`: integración. Cada push despliega en `145-dpcclimatico-2`.
- `main`: código estable. Solo se actualiza por merge desde `develop` tras validar en desarrollo; despliega en `145-dpcclimatico-3`.
- Tags `v1.0.0`, `v1.1.0`: puntos de rollback conocidos.

```mermaid
flowchart LR
    LOCAL["Commit local"] --> DEVBR["rama develop"]
    DEVBR -->|"push / CI"| VPS2["Deploy automático<br/>145-dpcclimatico-2<br/>pytest + npm test + build"]
    VPS2 -->|"validación funcional<br/>+ migraciones probadas"| MAINBR["rama main / tag"]
    MAINBR -->|"aprobación manual"| VPS3["Deploy en<br/>145-dpcclimatico-3<br/>backup → upgrade → verify"]
```

---

## 6. Deploy: manual hoy, automatizable mañana

### 6.1 Cómo se hace hoy (manual)

**Preparación única en cada servidor Ubuntu 24.04:**

```bash
# Docker Engine + compose plugin (según documentación oficial de Docker)
sudo apt-get update
sudo apt-get install -y ca-certificates curl git
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
sudo usermod -aG docker $USER   # cerrar sesión y volver a entrar
```

**Clonar y configurar (en `-2` y `-3`):**

```bash
sudo mkdir -p /opt/observatorio && sudo chown $USER:$USER /opt/observatorio
git clone <URL_DEL_REPO> /opt/observatorio
cd /opt/observatorio
cp backend/.env.example .env
# Editar .env: contraseñas fuertes y únicas por ambiente, APP_ENV, DEBUG,
# FRONTEND_BIND_HOST=<IP privada de esta VPS>, API_PORT, POSTGRES_PORT
chmod 600 .env
mkdir -p storage/processed storage/rejected incoming
```

**Levantar servicios:**

```bash
cd /opt/observatorio
docker compose -f docker-compose.yml -f frontend/docker-compose.yml up --build -d
docker compose ps
docker compose exec -T api alembic current
docker compose exec -T api alembic heads
curl -fsS http://127.0.0.1:8000/health
curl -fsS http://127.0.0.1:8000/health/db
```

**Actualizar a una nueva versión (manual):**

```bash
cd /opt/observatorio
./scripts/backup-db.sh                 # solo en producción
git pull origin <rama>
docker compose -f docker-compose.yml -f frontend/docker-compose.yml up --build -d
docker compose exec -T api alembic current
curl -fsS http://127.0.0.1:8000/health/db
docker compose logs --tail=100 api
```

**Rollback de código (si la nueva versión falla):** volver al commit/tag anterior (`git checkout <tag>`) y repetir `up --build -d`. Si la migración ya se aplicó, no hacer `downgrade` sin evaluar pérdida de datos (ver §3.1).

### 6.2 Automatización recomendada (GitHub Actions)

No está implementada todavía. Propuesta mínima:

1. **CI (en cada push/PR):** `python -m pytest tests -q` en `backend` y `npm ci && npm test && npm run build` en `frontend` (el `frontend/Dockerfile` ya corre `npm test && npm run build`).
2. **CD a desarrollo:** al mergear en `develop`, job con `appleboy/ssh-action` que se conecta por SSH a `145-dpcclimatico-2` y ejecuta `git pull`, `up --build -d` y `curl /health`.
3. **CD a producción:** al mergear en `main` o publicar un tag, **con `environment: production` y aprobación manual** en GitHub, mismo procedimiento en `145-dpcclimatico-3` precedido de `backup-db.sh`.

Los secretos (`SSH_KEY`, `HOST`, `USER`, contraseñas de `.env`) se guardan en GitHub Secrets / Variables, nunca en el repositorio (`.gitignore` ya excluye `.env`).

---

## 7. Incorporación de un nuevo organismo

El modelo común ya está preparado para no crear tablas por proveedor (`docs/organismos/README.md` y `docs/DATABASE_DESIGN.md` §16). El proceso reproducible es:

1. **Documentar el proveedor:** `docs/organismos/<codigo>/README.md` (formato, frecuencia, variables, unidades, períodos, faltantes, rechazos, idempotencia).
2. **Implementar el adaptador:** `backend/app/ingestion/<codigo>_<formato>.py` y su servicio en `backend/app/ingestion/service.py`, reutilizando `documents`, `ingestion_batches`, `variable_aliases`, `variables` y `observations` versionadas.
3. **Exponer el endpoint de ingesta:** `POST /api/v1/ingestions/<codigo>` en `backend/app/api/v1/ingestions.py` (o un endpoint genérico despachador por `source_code`).
4. **Registrar los metadatos del organismo** con un script de seed versionado: fila en `data_sources` (`code`, `name`, `publication_level`), alias en `variable_aliases`, códigos externos en `station_identifiers` y coordenadas en `stations` (`location`, `location_status`, `location_source`). **No fusionar estaciones automáticamente entre fuentes.**
5. **Solo si el modelo común no alcanza**, crear una nueva migración Alembic (expand → deploy → contract).
6. **Probar en desarrollo** con fixtures reales anonimizados (`backend/tests/unit/` e `integration/`), validar consultas y `/api/v1/viewer`, y recién entonces promover a producción.
7. **Programar su ingesta diaria** con el mismo patrón de `incoming/<codigo>/` + reintentos + alertas.

---

## 8. Backups y operación

**Antes de cualquier deploy en producción o migración de esquema:**

```bash
# En el servidor de producción
cd /opt/observatorio
mkdir -p backups
docker compose exec -T db pg_dump -U postgres -Fc -d observatorio_climatico \
  > backups/observatorio_$(date +%F_%H%M).dump
# Copiar fuera del servidor (por ejemplo a storage externo o equipo administrativo)
```

Se recomienda un `scripts/backup-db.sh` con retención (por ejemplo 7 diarios + 4 semanales) que además empaquete `storage/processed/` y `storage/rejected/` (los PDFs originales son la fuente de verdad para reprocesar). Probar el restore al menos una vez por mes en el servidor de desarrollo:

```bash
docker compose exec -T db pg_restore -U postgres -d observatorio_climatico_restore --clean --if-exists backups/<archivo>.dump
```

**Comandos de operación diaria:**

```bash
docker compose ps                                   # estado de los 3 contenedores
docker compose logs -f api                          # logs de la API
docker compose exec -T api alembic current          # versión de esquema
curl -fsS http://127.0.0.1:8000/health/db           # BD + PostGIS vivos
```

**Nunca** ejecutar `docker compose down -v` en producción: elimina el volumen `observatorio_postgres_data`. Para reiniciar sin borrar datos: `docker compose down` y luego `up -d`.

---

## 9. Seguridad: bloqueo antes de exponer

Hoy la API **no tiene autenticación ni autorización** y el endpoint de ingesta acepta archivos sin credenciales. Antes de publicar con NPM:

1. **Autenticación en la API**: al menos un token/API key para `POST /api/v1/ingestions/*` y una política clara de lectura para `GET /api/v1/observations` y `/api/v1/viewer` (por ejemplo `publication_level` ya disponible para filtrar visibilidad).
2. **Nunca** crear un Proxy Host hacia `:8000` ni `:5432`; solo hacia el frontend `:5173`, que a su vez hace proxy interno de `/api/`.
3. **Bloquear documentación y ingesta en producción** en NPM: `/docs`, `/redoc`, `/openapi.json` y `/api/v1/ingestions/*`.
4. **Access List (Basic Auth)** en el Proxy Host de desarrollo.
5. **UFW** en las 3 VPS: solo SSH desde IP administrativa; frontend solo desde la IP privada de NPM; NPM solo 80/443.
6. **Rotar contraseñas** de `.env` respecto de las usadas localmente; `chmod 600 .env`; no commitear nunca `.env`, PDFs ni `storage/` (ya excluidos en `.gitignore`).

---

## 10. Checklist de puesta en marcha

**Una vez (infraestructura):**

- [ ] Red privada/VPN entre `145-dpcclimatico-1`, `-2` y `-3`.
- [ ] Docker + compose plugin instalados en `-2` y `-3`.
- [ ] Repo clonado en `/opt/observatorio` en ambos servidores; `.env` propio por ambiente.
- [ ] Parámetro `FRONTEND_BIND_HOST` agregado a los compose y configurado con la IP privada de cada VPS.
- [ ] UFW configurado; Proxy Hosts y SSL en NPM; Access List en dev.
- [ ] `scripts/backup-db.sh` creado y probado.

**Cada cambio de código / migración:**

- [ ] Crear migración Alembic si cambia el modelo; verificar una sola `head`.
- [ ] `pytest` y `npm test` en verde; probar en `145-dpcclimatico-2`.
- [ ] Confirmar que el nuevo esquema y los datos de prueba funcionan en dev.
- [ ] En prod: backup → deploy → `alembic current == alembic heads` → `/health` y `/health/db`.

**Cada ingesta diaria:**

- [ ] PDF recibido en `incoming/<organismo>/`.
- [ ] Respuesta `201 processed` (o `200 already_processed` legítimo).
- [ ] `documents.document_status = 'processed'`, sin archivos en `storage/rejected/`.
- [ ] Dashboard/visor refleja las nuevas fechas en ≤ 2 minutos.
- [ ] Backup del día y log sin errores.

---

## 11. Documentación relacionada

- `README.md` — inicio rápido y composición de servicios.
- `backend/README.md` — API, migraciones, pruebas y consultas SQL.
- `docs/DATABASE_DESIGN.md` — modelo relacional objetivo (17 tablas) y decisiones pendientes.
- `docs/organismos/README.md` y `docs/organismos/ledesma/README.md` — guía de adaptadores y carga de Ledesma.
