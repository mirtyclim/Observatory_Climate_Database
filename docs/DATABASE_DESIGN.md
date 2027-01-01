# Diseño de la base de datos

## 1. Introducción y objetivos

Este documento define el modelo relacional objetivo para las 17 tablas del Observatorio Climático, con PostgreSQL y PostGIS. El MVP ya implementa un subconjunto inicial con SQLAlchemy y Alembic: fuentes, documentos, lotes, variables, alias y observaciones versionadas. El MVP también conserva año y mes calendario como columnas generadas desde la fecha de cada observación. El resto del modelo sigue siendo una propuesta; las decisiones pendientes al final deben resolverse antes de ampliar esas tablas.

## 2. Alcance del MVP y visión futura

El MVP incorpora informes PDF diarios de Ledesma. La organización se registra como fuente; el formato PDF se resuelve en un adaptador; y las observaciones normalizadas comparten un esquema extensible a nuevos proveedores. No se crean tablas específicas para cada organización. El registro de estaciones y otros elementos del modelo relacional objetivo se ampliará cuando se confirme el significado de los identificadores de origen.

La estructura admite datos históricos y futuros, distintos períodos de observación y ubicación geográfica opcional. SMN, INTA, empresas, universidades, organismos provinciales, integraciones API, otros formatos documentales, interfaz web, funcionalidades GIS y procesamiento espacial quedan fuera de la implementación de esta etapa.

## 3. Principios de diseño

- Los identificadores internos son independientes de los códigos de estación que asigna cada fuente.
- Una organización que aporta datos se modela una sola vez en `data_sources`; el mecanismo de incorporación se registra aparte.
- La procedencia se conserva hasta cada versión de una observación, junto con el archivo y la incorporación que la originaron.
- Se retienen duplicados aparentes y observaciones de fuentes distintas. No se impone unicidad por estación, variable, fuente y período.
- La identidad lógica de una observación y las sucesivas versiones de sus valores son conceptos distintos. Las versiones previas no se sobrescriben.
- Los períodos se representan con inicio y fin; no se presupone que todas las mediciones sean instantáneas ni que compartan frecuencia.
- Las coordenadas y los datos administrativos de una estación son opcionales.
- Las entidades catálogo son extensibles mediante filas, no mediante cambios de esquema por cada organismo o variable.
- Los tipos, restricciones, claves e índices indicados son recomendaciones de diseño, pendientes de validación antes de migrar.

## 4. Modelo conceptual

Una **fuente** es la organización que proporciona los datos. Puede declarar identificadores propios para estaciones y nombres originales para variables. Una **estación** es una entidad interna; no se fusiona con otra por similitud de código, nombre o ubicación. Los grupos permiten representar fincas u otras agrupaciones sin confundirlas con estaciones.

Las observaciones conservan la fuente y el sujeto al que se refieren. Una observación lógica puede tener varias versiones inmutables, y cada versión puede señalar el documento, el lote, el período, el valor, la unidad, la estadística y la ubicación dentro del archivo de origen. Los indicadores de calidad se adjuntan a una versión concreta.

El modelo diferencia la organización proveedora (`data_sources`) del mecanismo y ejecución de incorporación (`ingestion_batches`). Un lote puede incluir varios documentos, y el mismo documento puede volver a procesarse en otro lote.

## 5. Modelo lógico y descripción de las 17 tablas

Los nombres de columnas y las restricciones que siguen son una propuesta de diseño, no una migración. Se recomiendan UUID internos; pueden generarse en la aplicación o con `gen_random_uuid()` en PostgreSQL. Las columnas de auditoría con marcas de tiempo deberían usar `timestamptz`.

### 5.1 Fuentes

#### `data_sources`

**Finalidad:** catálogo de organizaciones proveedoras de datos.

| Campo | Tipo PostgreSQL recomendado | Reglas |
|---|---|---|
| `id` | `uuid` | PK |
| `code` | `text` | NOT NULL, UNIQUE; código interno estable |
| `name` | `text` | NOT NULL |
| `organization_type` | `text` | Tipo de organización, ampliable |
| `description` | `text` | Opcional |
| `is_active` | `boolean` | NOT NULL, DEFAULT true |
| `metadata` | `jsonb` | Opcional, atributos complementarios no estructurales |
| `created_at` | `timestamptz` | NOT NULL |
| `updated_at` | `timestamptz` | NOT NULL |

**Claves y restricciones:** PK `id`; UNIQUE sobre `code`. La organización no se identifica por el método de recepción ni por el formato de archivo.

**Índices:** UNIQUE en `code`; índice opcional sobre `is_active`.

**Relaciones:** uno a muchos con `station_identifiers`, `variable_aliases`, `documents` y `observations`.

### 5.2 Estaciones y agrupaciones

#### `stations`

**Finalidad:** identidad interna de cada estación meteorológica.

| Campo | Tipo PostgreSQL recomendado | Reglas |
|---|---|---|
| `id` | `uuid` | PK |
| `name` | `text` | Nombre conocido, nullable si aún no se conoce |
| `station_type` | `text` | Tipo descriptivo, no confundir con grupo |
| `location` | `geography(Point, 4326)` | Nullable |
| `country_code` | `varchar(2)` | Nullable |
| `province_code`, `province_name` | `text` | Nullable |
| `department_code`, `department_name` | `text` | Nullable |
| `locality_name` | `text` | Nullable |
| `is_active` | `boolean` | NOT NULL, DEFAULT true |
| `created_at`, `updated_at` | `timestamptz` | NOT NULL |

**Claves y restricciones:** PK `id`. Los campos geográficos y administrativos pueden faltar. No se impone unicidad por nombre, coordenadas ni código externo.

**Índices:** índice GiST sobre `location` cuando se habiliten consultas espaciales; índices B-tree opcionales sobre códigos administrativos si se consultan con frecuencia.

**Relaciones:** uno a muchos con `station_identifiers`, `station_history`, `station_group_memberships`, `observations` y las referencias de estación de `station_match_reviews`.

#### `station_identifiers`

**Finalidad:** códigos de estación asignados por cada organización fuente.

| Campo | Tipo PostgreSQL recomendado | Reglas |
|---|---|---|
| `id` | `uuid` | PK |
| `station_id` | `uuid` | NOT NULL, FK a `stations.id` |
| `data_source_id` | `uuid` | NOT NULL, FK a `data_sources.id` |
| `external_code` | `text` | NOT NULL |
| `display_name` | `text` | Nombre original opcional |
| `valid_from`, `valid_to` | `timestamptz` | Opcionales; intervalo de vigencia si se conoce |
| `created_at` | `timestamptz` | NOT NULL |

**Claves y restricciones:** UNIQUE obligatorio en `(data_source_id, external_code)`. Comprobación `valid_to > valid_from` cuando ambos extremos estén informados. No hacer UNIQUE sobre `external_code` sin la fuente.

**Índices:** UNIQUE `(data_source_id, external_code)`; índice B-tree en `station_id`.

**Relaciones:** cada identificador pertenece a una estación interna y a una fuente.

#### `station_groups`

**Finalidad:** representar fincas u otros conjuntos organizativos de estaciones, con posibilidad de jerarquía.

| Campo | Tipo PostgreSQL recomendado | Reglas |
|---|---|---|
| `id` | `uuid` | PK |
| `parent_group_id` | `uuid` | Nullable, FK autorreferente a `station_groups.id` |
| `code` | `text` | Código opcional |
| `name` | `text` | NOT NULL |
| `group_type` | `text` | Por ejemplo, finca; vocabulario ampliable |
| `description` | `text` | Opcional |
| `created_at`, `updated_at` | `timestamptz` | NOT NULL |

**Claves y restricciones:** PK `id`; CHECK para impedir `parent_group_id = id`. La prevención de ciclos de varios niveles requiere validación adicional.

**Índices:** B-tree en `parent_group_id`; índice sobre `name`; la unicidad de `code` debe definirse con su ámbito después de confirmar si es global o por fuente.

**Relaciones:** una agrupación puede tener subgrupos y pertenecer a muchas membresías estación-grupo.

#### `station_group_memberships`

**Finalidad:** vincular estaciones con agrupaciones y conservar cambios de pertenencia a lo largo del tiempo.

| Campo | Tipo PostgreSQL recomendado | Reglas |
|---|---|---|
| `station_group_id` | `uuid` | PK compuesta, FK a `station_groups.id` |
| `station_id` | `uuid` | PK compuesta, FK a `stations.id` |
| `valid_from`, `valid_to` | `timestamptz` | Inicio y fin de vigencia |
| `created_at` | `timestamptz` | NOT NULL |

**Claves y restricciones:** PK `(station_group_id, station_id, valid_from)`; CHECK `valid_to > valid_from` cuando exista fin. La política de solapamiento temporal requiere confirmación.

**Índices:** B-tree en `(station_id, valid_from)` y `(station_group_id, valid_from)`.

**Relaciones:** muchos a muchos entre estaciones y grupos a través de esta tabla. El historial temporal evita tratar una asignación actual como permanente.

#### `station_history`

**Finalidad:** registrar cambios conocidos de atributos de una estación sin perder la situación previa.

| Campo | Tipo PostgreSQL recomendado | Reglas |
|---|---|---|
| `id` | `uuid` | PK |
| `station_id` | `uuid` | NOT NULL, FK a `stations.id` |
| `change_type` | `text` | Tipo de cambio |
| `valid_from`, `valid_to` | `timestamptz` | Vigencia efectiva opcional |
| `previous_values`, `new_values` | `jsonb` | Instantáneas parciales de atributos |
| `recorded_at` | `timestamptz` | NOT NULL |
| `changed_by` | `text` | Usuario o proceso, opcional |
| `change_reason` | `text` | Motivo opcional |

**Claves y restricciones:** PK `id`; CHECK de orden temporal cuando haya ambos extremos. Definir qué atributos se duplican en JSONB y cuáles se normalizan antes de implementar.

**Índices:** B-tree `(station_id, recorded_at DESC)`; GIN en JSONB solo si se justifican búsquedas por contenido.

**Relaciones:** muchos registros históricos pertenecen a una estación.

#### `station_match_reviews`

**Finalidad:** documentar la revisión humana de posibles coincidencias entre estaciones, sin fusionarlas automáticamente.

| Campo | Tipo PostgreSQL recomendado | Reglas |
|---|---|---|
| `id` | `uuid` | PK |
| `station_a_id`, `station_b_id` | `uuid` | NOT NULL, FKs a `stations.id` |
| `status` | `text` | Por ejemplo, pending, same, distinct |
| `match_score` | `numeric(6,5)` | Opcional; no equivale a una decisión |
| `reviewed_at` | `timestamptz` | Nullable hasta revisión |
| `reviewed_by` | `text` | Nullable hasta revisión |
| `decision_reason` | `text` | Opcional |
| `created_at` | `timestamptz` | NOT NULL |

**Claves y restricciones:** PK `id`; CHECK `station_a_id <> station_b_id`. Para evitar pares repetidos, ordenar los dos UUID y aplicar UNIQUE `(station_a_id, station_b_id)` o definir una clave canónica equivalente. Los estados permitidos necesitan un vocabulario acordado.

**Índices:** UNIQUE para el par canónico; B-tree `(status, created_at)`.

**Relaciones:** cada revisión compara dos estaciones; una decisión de “misma” no altera ni fusiona sus identidades.

### 5.3 Variables y unidades

#### `variables`

**Finalidad:** catálogo central de magnitudes observadas, independiente de los nombres usados por cada fuente.

| Campo | Tipo PostgreSQL recomendado | Reglas |
|---|---|---|
| `id` | `uuid` | PK |
| `code` | `text` | NOT NULL, UNIQUE |
| `name` | `text` | NOT NULL |
| `description` | `text` | Opcional |
| `physical_dimension` | `text` | Dimensión física normalizada |
| `canonical_unit_id` | `uuid` | FK nullable a `units.id` |
| `is_active` | `boolean` | NOT NULL, DEFAULT true |
| `created_at`, `updated_at` | `timestamptz` | NOT NULL |

**Claves y restricciones:** PK `id`; UNIQUE en `code`. La unidad canónica debe pertenecer a la misma dimensión física que la variable; esta regla necesita validación de aplicación o una restricción más elaborada.

**Índices:** UNIQUE en `code`; B-tree opcional en `physical_dimension`.

**Relaciones:** uno a muchos con alias y observaciones; referencia opcional a una unidad canónica.

#### `variable_aliases`

**Finalidad:** vincular las etiquetas originales de una fuente con el catálogo central y registrar su estado de revisión.

| Campo | Tipo PostgreSQL recomendado | Reglas |
|---|---|---|
| `id` | `uuid` | PK |
| `data_source_id` | `uuid` | NOT NULL, FK a `data_sources.id` |
| `variable_id` | `uuid` | Nullable, FK a `variables.id`; nullable mientras no haya resolución |
| `raw_name` | `text` | NOT NULL, conservar el texto original |
| `normalized_name` | `text` | Opcional para búsqueda |
| `status` | `text` | Por ejemplo, pending, approved, rejected |
| `reviewed_at` | `timestamptz` | Nullable |
| `reviewed_by` | `text` | Nullable |
| `created_at` | `timestamptz` | NOT NULL |

**Claves y restricciones:** PK `id`. No imponer UNIQUE que impida conservar alias ambiguos o pendientes. La combinación fuente-nombre puede indexarse sin ser única.

**Índices:** B-tree `(data_source_id, normalized_name)` y `(status, created_at)`; índice parcial para alias pendientes.

**Relaciones:** cada alias pertenece a una fuente y puede resolverse a una variable normalizada.

#### `units`

**Finalidad:** catálogo de unidades y datos necesarios para conversiones controladas dentro de una dimensión física.

| Campo | Tipo PostgreSQL recomendado | Reglas |
|---|---|---|
| `id` | `uuid` | PK |
| `code` | `text` | NOT NULL, UNIQUE |
| `name` | `text` | NOT NULL |
| `symbol` | `text` | Opcional |
| `physical_dimension` | `text` | NOT NULL |
| `base_unit_id` | `uuid` | Nullable, FK a `units.id` |
| `conversion_factor` | `numeric(24,12)` | Opcional |
| `conversion_offset` | `numeric(24,12)` | Opcional |
| `is_active` | `boolean` | NOT NULL, DEFAULT true |

**Claves y restricciones:** PK `id`; UNIQUE en `code`. La unidad base debe ser compatible dimensionalmente; factor y offset solo describen conversiones que puedan expresarse lineal o afínmente. La conversión no debe borrar el valor ni unidad de origen de una versión.

**Índices:** UNIQUE en `code`; B-tree en `physical_dimension`.

**Relaciones:** autocorrelación opcional con unidad base; referencias desde variables y versiones de observación.

#### `observation_statistics`

**Finalidad:** catálogo extensible del tipo de estadística asociado a un valor, sin codificar supuestos en columnas específicas.

| Campo | Tipo PostgreSQL recomendado | Reglas |
|---|---|---|
| `id` | `uuid` | PK |
| `code` | `text` | NOT NULL, UNIQUE |
| `name` | `text` | NOT NULL |
| `description` | `text` | Opcional |
| `statistic_kind` | `text` | Ej.: instant, minimum, maximum, mean, sum; vocabulario pendiente |
| `is_active` | `boolean` | NOT NULL, DEFAULT true |

**Claves y restricciones:** PK `id`; UNIQUE en `code`. No definir equivalencias entre estadísticas de proveedores sin validación.

**Índices:** UNIQUE en `code`; B-tree opcional en `statistic_kind`.

**Relaciones:** una estadística puede usarse en muchas versiones.

### 5.4 Documentos e importaciones

#### `documents`

**Finalidad:** inventariar archivos recibidos y mantener su procedencia y huella digital.

| Campo | Tipo PostgreSQL recomendado | Reglas |
|---|---|---|
| `id` | `uuid` | PK |
| `data_source_id` | `uuid` | NOT NULL, FK a `data_sources.id` |
| `original_filename` | `text` | NOT NULL |
| `storage_key` | `text` | NOT NULL; ruta lógica, no depender de una ruta local absoluta |
| `media_type` | `text` | Opcional |
| `file_size_bytes` | `bigint` | Opcional, no negativo |
| `sha256` | `char(64)` | Opcional, digest hexadecimal |
| `received_at` | `timestamptz` | NOT NULL |
| `document_status` | `text` | Estado de archivo/inventario |
| `metadata` | `jsonb` | Opcional |
| `created_at` | `timestamptz` | NOT NULL |

**Claves y restricciones:** PK `id`; no imponer UNIQUE sobre `sha256`, pues archivos repetidos deben poder registrarse y reprocesarse. CHECK `file_size_bytes >= 0` si no es NULL.

**Índices:** B-tree no único sobre `sha256`, `(data_source_id, received_at)` y sobre estado. El digest permite detectar coincidencias, no bloquearlas.

**Relaciones:** pertenece a una fuente, puede vincularse a muchos lotes a través de `ingestion_batch_documents` y puede ser citado por versiones.

#### `ingestion_batches`

**Finalidad:** registrar una ejecución de incorporación separada de la organización que proporcionó los datos.

| Campo | Tipo PostgreSQL recomendado | Reglas |
|---|---|---|
| `id` | `uuid` | PK |
| `mechanism` | `text` | NOT NULL; por ejemplo, pdf, csv, xlsx, api |
| `status` | `text` | Estado de ejecución |
| `started_at`, `finished_at` | `timestamptz` | Inicio requerido y fin opcional |
| `process_version` | `text` | Versión del proceso, opcional |
| `parameters` | `jsonb` | Opcional, sin secretos |
| `error_summary` | `text` | Resumen seguro opcional |
| `created_by` | `text` | Usuario o proceso, opcional |

**Claves y restricciones:** PK `id`; CHECK `finished_at >= started_at` cuando exista fin. No se fija una fuente única al lote: un lote puede contener documentos de más de una fuente salvo decisión futura distinta.

**Índices:** B-tree `(status, started_at DESC)`.

**Relaciones:** muchos a muchos con documentos, mediante `ingestion_batch_documents`.

#### `ingestion_batch_documents`

**Finalidad:** asociar documentos a ejecuciones y registrar el resultado individual de cada documento dentro de un lote.

| Campo | Tipo PostgreSQL recomendado | Reglas |
|---|---|---|
| `ingestion_batch_id` | `uuid` | PK compuesta, FK a `ingestion_batches.id` |
| `document_id` | `uuid` | PK compuesta, FK a `documents.id` |
| `status` | `text` | Estado de procesamiento de este documento |
| `attempt_number` | `integer` | NOT NULL, DEFAULT 1 |
| `started_at`, `finished_at` | `timestamptz` | Opcionales |
| `error_summary` | `text` | Opcional |
| `result_metadata` | `jsonb` | Opcional |

**Claves y restricciones:** PK `(ingestion_batch_id, document_id)`; CHECK `attempt_number > 0`. Esta clave permite repetir el procesamiento del documento en otro lote, pero no registra varios intentos del mismo documento dentro de un mismo lote; confirmar si se necesitan intentos separados.

**Índices:** PK en el par; índice B-tree `(document_id, ingestion_batch_id)` y `(status, started_at)`.

**Relaciones:** implementa el muchos a muchos entre lotes y documentos; permite que una versión de observación haga referencia al par exacto de incorporación.

### 5.5 Observaciones y calidad

#### `observations`

**Finalidad:** identidad lógica y procedencia semántica de una observación, separada de sus valores versionados.

| Campo | Tipo PostgreSQL recomendado | Reglas |
|---|---|---|
| `id` | `uuid` | PK |
| `station_id` | `uuid` | Nullable, FK a `stations.id` |
| `station_group_id` | `uuid` | Nullable, FK a `station_groups.id` |
| `data_source_id` | `uuid` | NOT NULL, FK a `data_sources.id` |
| `variable_id` | `uuid` | NOT NULL, FK a `variables.id` |
| `record_kind` | `text` | Propuesta: measurement, aggregate, total |
| `created_at` | `timestamptz` | NOT NULL |
| `created_by` | `text` | Usuario o proceso, opcional |

**Claves y restricciones:** PK `id`; como propuesta para diferenciar datos individuales de totales, CHECK que exija exactamente uno entre `station_id` y `station_group_id`. No imponer UNIQUE por sujeto, variable, fuente o período: una misma combinación puede corresponder a registros distintos o duplicados legítimos. `record_kind` no determina por sí solo un método de cálculo.

**Índices:** B-tree `(station_id, variable_id)` y `(station_group_id, variable_id)`; `(data_source_id, variable_id)`. Índices parciales para cada tipo de sujeto.

**Relaciones:** cada observación pertenece a una fuente y una variable; apunta a una estación o, si se aprueba el tratamiento de agregados, a un grupo; tiene varias versiones.

#### `observation_versions`

**Finalidad:** conservar cada representación original, validada o corregida sin sobrescribir versiones anteriores.

| Campo | Tipo PostgreSQL recomendado | Reglas |
|---|---|---|
| `id` | `uuid` | PK |
| `observation_id` | `uuid` | NOT NULL, FK a `observations.id` |
| `version_number` | `integer` | NOT NULL; comienza en 1 |
| `period_start`, `period_end` | `timestamptz` | NOT NULL; inicio y fin |
| `value` | `numeric(20,8)` | Nullable para representar dato ausente |
| `raw_value` | `text` | Texto extraído sin normalizar, opcional |
| `value_status` | `text` | Distingue measured de missing/not_reported |
| `unit_id` | `uuid` | Nullable, FK a `units.id` |
| `statistic_id` | `uuid` | Nullable, FK a `observation_statistics.id` |
| `version_type` | `text` | original, validated o corrected |
| `previous_version_id` | `uuid` | Nullable, referencia a versión anterior de la misma observación |
| `source_document_id` | `uuid` | Nullable, FK a `documents.id` |
| `ingestion_batch_id` | `uuid` | Nullable; parte de FK compuesta a `ingestion_batch_documents` |
| `ingestion_document_id` | `uuid` | Nullable; parte de FK compuesta a `ingestion_batch_documents.document_id` |
| `source_location` | `jsonb` | Página, tabla, fila, columna u otra ubicación del dato |
| `is_current` | `boolean` | NOT NULL; indica versión vigente |
| `created_at` | `timestamptz` | NOT NULL |
| `created_by` | `text` | Responsable o proceso, opcional |
| `change_reason` | `text` | Motivo de validación/corrección, opcional |

**Claves y restricciones:** PK `id`; UNIQUE `(observation_id, version_number)`. FK compuesta `(observation_id, previous_version_id)` a `(observation_id, id)` para que la versión anterior pertenezca a la misma observación. FK compuesta `(ingestion_batch_id, ingestion_document_id)` a `ingestion_batch_documents(ingestion_batch_id, document_id)` cuando se informa la incorporación. CHECK `period_end > period_start` es la recomendación inicial, pendiente de confirmar para períodos instantáneos. CHECK coherente entre `value` y `value_status`: cero es un valor medido y no equivale a NULL. UNIQUE parcial `(observation_id) WHERE is_current` garantiza como máximo una versión vigente por observación; se debe asegurar que haya exactamente una cuando la observación tenga versiones mediante transacción o lógica de dominio.

**Índices:** UNIQUE `(observation_id, version_number)`; índice parcial de versión vigente; B-tree `(period_start, period_end)`; índices para `source_document_id`, `(ingestion_batch_id, ingestion_document_id)` y `statistic_id`. Evaluar BRIN sobre períodos solo si el volumen y orden de carga lo justifican.

**Relaciones:** cada versión pertenece a una observación y puede referenciar su versión anterior, unidad, estadística, documento de origen y par lote-documento. Tiene muchos indicadores en `observation_quality_flags`.

#### `observation_quality_flags`

**Finalidad:** registrar hallazgos de calidad en una versión concreta, no únicamente en la observación lógica.

| Campo | Tipo PostgreSQL recomendado | Reglas |
|---|---|---|
| `id` | `uuid` | PK |
| `observation_version_id` | `uuid` | NOT NULL, FK a `observation_versions.id` |
| `flag_code` | `text` | NOT NULL |
| `severity` | `text` | Nivel, vocabulario pendiente |
| `status` | `text` | Estado de revisión, vocabulario pendiente |
| `message` | `text` | Detalle seguro, opcional |
| `details` | `jsonb` | Evidencia estructurada opcional |
| `rule_version` | `text` | Regla/proceso que generó el hallazgo |
| `created_at` | `timestamptz` | NOT NULL |
| `created_by` | `text` | Usuario o proceso, opcional |

**Claves y restricciones:** PK `id`; no imponer una unicidad de regla hasta decidir cómo se distinguen ejecuciones repetidas y revisiones manuales.

**Índices:** B-tree `(observation_version_id, created_at)` y `(flag_code, status)`.

**Relaciones:** muchos indicadores de calidad pueden referirse a una versión; no reemplazan ni borran sus valores.

## 6. Diagrama entidad-relación en Mermaid

<!-- mermaid-checked: every attribute is `<type> <name> [<key>] ["<description>"]` with at most one of PK/FK/UK, no \n in descriptions, no {} in descriptions, every relationship label is double-quoted -->
```mermaid
erDiagram
    data_sources ||--o{ station_identifiers : "defines"
    stations ||--o{ station_identifiers : "has"
    station_groups o|--o{ station_groups : "contains"
    station_groups ||--o{ station_group_memberships : "includes"
    stations ||--o{ station_group_memberships : "belongs"
    stations ||--o{ station_history : "changes"
    stations ||--o{ station_match_reviews : "candidate_a"
    stations ||--o{ station_match_reviews : "candidate_b"
    data_sources ||--o{ variable_aliases : "labels"
    variables o|--o{ variable_aliases : "resolves"
    units o|--o{ variables : "canonical_unit"
    units o|--o{ units : "converts_to_base"
    observation_statistics ||--o{ observation_versions : "describes"
    data_sources ||--o{ documents : "provides"
    ingestion_batches ||--o{ ingestion_batch_documents : "processes"
    documents ||--o{ ingestion_batch_documents : "included_in"
    stations o|--o{ observations : "measures"
    station_groups o|--o{ observations : "aggregates"
    data_sources ||--o{ observations : "originates"
    variables ||--o{ observations : "observes"
    observations ||--|{ observation_versions : "has_versions"
    observation_versions o|--o{ observation_versions : "supersedes"
    units o|--o{ observation_versions : "uses"
    documents o|--o{ observation_versions : "source_file"
    ingestion_batch_documents o|--o{ observation_versions : "ingestion"
    observation_versions ||--o{ observation_quality_flags : "has_quality"
    station_groups {
        uuid id PK
        uuid parent_group_id FK
        string name
        string group_type
    }
    data_sources {
        uuid id PK
        string code UK
        string name
        string organization_type
    }
    stations {
        uuid id PK
        string name
        string station_type
        geography location
    }
    station_identifiers {
        uuid id PK
        uuid station_id FK
        uuid data_source_id FK
        string external_code
    }
    station_group_memberships {
        uuid station_group_id PK "also FK to station_groups"
        uuid station_id PK "also FK to stations"
        timestamptz valid_from PK
        timestamptz valid_to
    }
    station_history {
        uuid id PK
        uuid station_id FK
        timestamptz recorded_at
        jsonb previous_values
        jsonb new_values
    }
    station_match_reviews {
        uuid id PK
        uuid station_a_id FK
        uuid station_b_id FK
        string status
    }
    variables {
        uuid id PK
        string code UK
        string name
        string physical_dimension
        uuid canonical_unit_id FK
    }
    variable_aliases {
        uuid id PK
        uuid data_source_id FK
        uuid variable_id FK
        string raw_name
        string status
    }
    units {
        uuid id PK
        string code UK
        string physical_dimension
        uuid base_unit_id FK
        decimal conversion_factor
    }
    observation_statistics {
        uuid id PK
        string code UK
        string statistic_kind
    }
    documents {
        uuid id PK
        uuid data_source_id FK
        string original_filename
        string sha256
    }
    ingestion_batches {
        uuid id PK
        string mechanism
        string status
        timestamptz started_at
    }
    ingestion_batch_documents {
        uuid ingestion_batch_id PK "also FK to ingestion_batches"
        uuid document_id PK "also FK to documents"
        string status
    }
    observations {
        uuid id PK
        uuid station_id FK
        uuid station_group_id FK
        uuid data_source_id FK
        uuid variable_id FK
        string record_kind
    }
    observation_versions {
        uuid id PK
        uuid observation_id FK
        int version_number
        timestamptz period_start
        timestamptz period_end
        decimal value
        uuid unit_id FK
        uuid statistic_id FK
        string version_type
        boolean is_current
    }
    observation_quality_flags {
        uuid id PK
        uuid observation_version_id FK
        string flag_code
        string severity
        string status
    }
```

## 7. Relaciones y cardinalidades

- Una fuente puede declarar muchos identificadores de estación, alias de variable, documentos y observaciones. Cada una de esas entidades refiere a la fuente que le corresponde.
- Una estación puede tener varios identificadores, historial, membresías y observaciones. El mismo código externo puede existir en fuentes distintas.
- Una agrupación puede tener grupos hijos mediante `parent_group_id`; la pertenencia de estaciones es temporal y se representa por `station_group_memberships`.
- Una variable puede tener alias de distintas fuentes y muchas observaciones. Una unidad puede ser la unidad canónica de variables y la unidad de muchas versiones.
- Un lote y un documento se relacionan muchos a muchos mediante `ingestion_batch_documents`. Cada par lote-documento aparece una vez según la propuesta actual.
- Una observación lógica tiene una o más versiones; una versión puede referir a una versión anterior de la misma observación. Como máximo una se marca vigente.
- Una versión puede tener cero o más indicadores de calidad.
- Una revisión de coincidencia compara dos estaciones; no crea una relación de identidad ni fusiona los registros.
- La asociación de observaciones a estaciones o grupos está sujeta a la decisión pendiente descrita en la sección 15.

## 8. Tipos de datos PostgreSQL recomendados

| Necesidad | Tipo recomendado | Criterio |
|---|---|---|
| Identificadores internos | `uuid` | Desacoplados de códigos externos y adecuados para referencias entre fuentes |
| Códigos, nombres y etiquetas | `text` | Longitud flexible; usar `varchar(n)` solo con límite real de dominio |
| Fecha/hora con zona | `timestamptz` | Instantes comparables entre fuentes y zonas horarias |
| Valores meteorológicos | `numeric(20,8)` | Conserva precisión decimal; escala final por confirmar según datos reales |
| Tamaño de archivo | `bigint` | Bytes no negativos |
| Hash SHA-256 | `char(64)` | Digest hexadecimal; índice no único |
| Metadatos estructurados variables | `jsonb` | Ubicación de extracción, detalles y atributos no centrales |
| Ubicación de estación | `geography(Point, 4326)` | Coordenadas terrestres en WGS 84, nullable |
| Activo/actual | `boolean` | Flags simples y explícitos |

Los catálogos extensibles (`organization_type`, `station_type`, `group_type`, `status`, `record_kind`, `version_type`, `severity` y tipos de estadística) pueden implementarse inicialmente como texto con CHECK o como catálogo relacionado. La elección de enums PostgreSQL fijaría más el esquema y debe evaluarse antes de migrar.

## 9. Restricciones e índices

1. PK UUID en cada identidad; claves compuestas en membresías y relación lote-documento.
2. UNIQUE `(data_source_id, external_code)` en `station_identifiers`; no exigir unicidad global de códigos externos.
3. UNIQUE `(observation_id, version_number)` y un índice único parcial `WHERE is_current` por `observation_id`.
4. No usar como clave única la combinación de estación, variable, fuente y período; preservar duplicados aparentes y múltiples registros legítimos.
5. Índice no único para `documents.sha256`, para detectar posibles archivos repetidos sin impedir su registro o reproceso.
6. Índices B-tree en FKs y campos habituales de filtro/orden; PostgreSQL no crea automáticamente índices para todas las columnas FK.
7. CHECK para rangos de fechas, tamaños y estados de valor; la validez de intervalos temporales depende de la política de inclusión de extremos por confirmar.
8. Índice GiST para la columna geográfica solo cuando las consultas espaciales estén en alcance.
9. Los índices JSONB GIN deben agregarse solo ante consultas concretas sobre esos documentos.
10. Evaluar particionamiento temporal de versiones u observaciones únicamente con evidencia de volumen y rendimiento; no se propone para el MVP.

## 10. Reglas de versionado y calidad

- Una observación identifica el contexto lógico (sujeto, fuente y variable), no un valor inmutable por período.
- Cada incorporación, validación o corrección crea una fila nueva en `observation_versions` con `version_number` creciente y `version_type` apropiado. Los valores históricos se conservan.
- `previous_version_id` identifica la versión de referencia previa dentro de la misma observación. La nueva versión no debe modificar la anterior.
- `is_current` señala la versión vigente. Un índice único parcial impide dos versiones vigentes; la creación de la nueva versión y el cambio de vigencia de la anterior deben ser atómicos.
- `value = 0` representa cero medido. Un valor no informado se representa con `value = NULL` y `value_status` que explique la ausencia; no se debe convertir ausencia a cero.
- `raw_value` conserva el texto de origen cuando exista. La conversión numérica y de unidades no debe destruirlo.
- Las banderas de calidad refieren a `observation_version_id`. Una corrección genera otra versión y no elimina los indicadores históricos de la versión precedente.
- La aplicación debe tratar las versiones anteriores como inmutables. Si también se requiere inmutabilidad impuesta por la base, definir permisos o triggers antes de implementar.
- Los detalles de tolerancias, límites físicos y flujos de aprobación no están definidos en este diseño.

## 11. Trazabilidad documental e importaciones

`data_sources` conserva quién proporcionó los datos; `ingestion_batches.mechanism` conserva cómo se procesaron. Esta separación permite procesar una fuente mediante mecanismos distintos y mantener lotes con varios documentos.

`documents.sha256` permite localizar archivos con el mismo contenido, pero el índice no es único: el mismo archivo puede recibirse más de una vez o procesarse en lotes diferentes. `ingestion_batch_documents` conserva estado y resultado por archivo y lote. La versión de observación apunta al documento original y, cuando se generó en una incorporación, al par exacto lote-documento.

`source_location` puede guardar coordenadas de extracción como página, tabla, fila, columna, encabezado o fragmento original. Su estructura es metadata de procedencia, no una tabla relacional por formato. `storage_key` identifica la ubicación lógica del archivo; su política de almacenamiento y retención debe definirse por separado.

## 12. Consideraciones geoespaciales PostGIS

- `stations.location` es opcional; una estación puede registrarse antes de conocer su ubicación.
- Se recomienda `geography(Point, 4326)` para coordenadas terrestres expresadas en longitud/latitud WGS 84. La decisión entre `geography` y `geometry` debe confirmarse con los casos de consulta y cálculo previstos.
- La columna geográfica debe tener índice GiST cuando se incorporen búsquedas espaciales; no se propone implementar esas operaciones ahora.
- No guardar coordenadas ficticias para datos faltantes. Si se conservan coordenadas originales además de la geometría normalizada, documentar su precisión y procedencia.
- Provincia, departamento y localidad se proponen inicialmente como atributos opcionales. Un catálogo administrativo normalizado y su fuente de referencia quedan pendientes.

## 13. Ejemplo de funcionamiento con los PDF de la empresa

1. La organización Ledesma se registra en `data_sources`; el PDF original se conserva en `storage/processed/` y se registra en `documents` con nombre, fecha, tamaño y SHA-256.
2. Cada procesamiento se registra en `ingestion_batches` con mecanismo PDF y estado.
3. Los valores de `Casilla`, `Finca`, `Sector` y `UE` se conservan como identificadores/contexto de origen. `Casilla` no se trata como identidad global de estación ni se fusiona con códigos de otras fuentes.
4. `Min`, `Max` y `Lluvia` del bloque diario se normalizan a temperatura mínima diaria, temperatura máxima diaria y precipitación diaria; las unidades acordadas son °C y mm.
5. En este MVP, según los encabezados del PDF, los valores de `Acum. Mes` se interpretan como temperatura mínima y máxima del mes hasta la fecha del informe (`degC`) y precipitación acumulada del mes hasta esa fecha (`mm`). Se normalizan como variables separadas de las diarias, se marcan `period_kind = reported_month`, usan la fecha del informe como referencia y conservan el mes informado en `period_label`. Esta interpretación puede ajustarse si el proveedor precisa otra semántica.
6. La ubicación de tabla, fila y columna se registra en `source_location`; el valor extraído se conserva en `raw_value`. Una celda vacía queda como `NULL` y no equivale a cero.
7. Las filas `Total` por finca y gerencia se excluyen de las observaciones; los totales originales permanecen en el PDF conservado.
8. Una corrección crea otra versión enlazada a la anterior, en vez de sobrescribir el valor histórico.

## 14. Decisiones aprobadas

- Conservar datos históricos y futuros, períodos con inicio y fin y frecuencias variables.
- Admitir coordenadas PostGIS y atributos administrativos opcionales.
- Conservar datos de origen y datos validados, junto con procedencia documental.
- Conservar todas las fuentes y códigos de estación específicos por fuente.
- Mantener registros que parezcan duplicados; no fusionar estaciones automáticamente.
- Mantener versiones de observaciones sin sobrescribir valores anteriores.
- Asociar calidad a una versión específica.
- Interpretar los campos mensuales según sus encabezados y usar la fecha del informe como fecha de referencia del agregado; conservar el mes informado en `period_label`.
- Separar organización proveedora de mecanismo de incorporación; un lote puede procesar varios documentos.
- Registrar huellas digitales para detectar archivos repetidos, sin bloquear necesariamente el reprocesamiento.
- No incluir `data_source_contacts` en esta etapa.
- No implementar integraciones reales con otros organismos ni APIs en esta etapa.

## 15. Cuestiones pendientes de confirmación

### Semántica de los PDF

- ¿Qué significan exactamente `UE`, `Casilla` y `Sector`, y cómo se relacionan con una estación, una agrupación o un código externo? Hasta confirmarlo, se conservan como contexto/código de origen sin vincularlos a estaciones globales.
- Se confirmó temperatura en °C, lluvia en mm y que la fecha del encabezado representa el día informado. La interpretación de `Acum. Mes` sigue los encabezados del proveedor en este MVP; `observation_date` es su fecha de referencia y `period_label` identifica el mes agregado, pero la semántica puede revisarse con el proveedor.
- ¿Cuál es la duración y convención de los intervalos: inicio/fin inclusivo o intervalos semiabiertos?
- Se confirmó que una celda vacía es un dato faltante (`NULL`), y cero es un valor medido.
- Los totales por finca y gerencia se excluyen del conjunto de observaciones; se conservan en el PDF original.

### Identidad y organización

- La primera fuente está identificada como Ledesma.
- ¿Toda observación debe referirse obligatoriamente a una estación, o se permiten sujetos agrupados como finca y total general? La propuesta de `observations` admite exactamente una estación o agrupación para representar ambas situaciones sin inventar estaciones sintéticas.
- ¿Los códigos externos pueden reutilizarse en el tiempo dentro de una misma fuente? La restricción aprobada `(data_source_id, external_code)` asume que no se reutilizan.
- ¿Cuál es el ámbito de unicidad de `station_groups.code` y cómo se identifican fincas entre fuentes?
- ¿Qué reglas impiden ciclos en la jerarquía de grupos y solapamientos temporales de membresías?
- ¿Qué estados y evidencia requiere la revisión de coincidencias de estaciones?

### Valores, conversión y versionado

- ¿Cuál será la unidad canónica y la dimensión para cada variable? ¿Se requieren conversiones no lineales o conversiones con historial/versionado?
- ¿Qué catálogo de tipos estadísticos y valores de `record_kind`/`version_type` se aprobará?
- ¿Puede una observación lógica tener versiones antes de que exista una versión vigente? Se propone exigir una vigente una vez creada la primera versión.
- ¿Qué política de inmutabilidad se impondrá en base de datos además de la regla de aplicación?
- ¿Qué precisión decimal y qué valores de escala son necesarios al inspeccionar los PDF reales?
- ¿Qué zona horaria y regla para períodos de duración cero se aplican si aparecen lecturas instantáneas?

### Trazabilidad, calidad y geografía

- ¿Se permiten varios intentos del mismo documento dentro de un mismo lote? La PK propuesta limita un documento a una fila por lote.
- ¿Cuál será el formato estable de `source_location`, la política de retención de archivos y el almacenamiento definitivo?
- ¿Qué reglas, severidades, estados y proceso de revisión se usarán para indicadores de calidad?
- ¿Se elige `geography` o `geometry`, qué precisión se conservará y cuál es la fuente de coordenadas?
- ¿Se requiere normalizar país, provincia, departamento y localidad en catálogos administrativos?
- ¿Qué niveles y mecanismos de acceso protegen credenciales, documentos y metadatos sensibles en cada entorno?

## 16. Consideraciones para futuras integraciones

- Una nueva organización se agrega como fila de `data_sources`, sin crear una tabla por organismo.
- Los códigos externos nuevos se almacenan en `station_identifiers`; la unicidad permanece acotada a su fuente.
- Los nombres originales de variables se conservan en `variable_aliases`. Un alias nuevo o ambiguo puede quedar pendiente sin asignación automática.
- Cada mecanismo de recepción se expresa en `ingestion_batches`; no hace falta cambiar el esquema por incorporar PDF, Excel, CSV o API.
- Los documentos y su hash se conservan aunque se reintenten o reprocesen.
- La normalización de unidades debe respetar dimensiones compatibles y mantener el valor y unidad originales en las versiones.
- No equiparar identificadores parecidos ni fusionar estaciones sin revisión explícita.
- Antes de crear modelos SQLAlchemy o migraciones, resolver las cuestiones pendientes que afectan claves, semántica temporal, valores agregados y restricciones de integridad.

