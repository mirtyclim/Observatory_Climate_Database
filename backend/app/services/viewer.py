from datetime import date
from functools import lru_cache
import json
from pathlib import Path
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.observations import (
    DataSource,
    Observation,
    Station,
    StationIdentifier,
    Variable,
)
from app.schemas.viewer import (
    ClimogramResponse,
    GeoJSONFeatureCollection,
    StationLatestValue,
    StationSummaryResponse,
    ViewerLayerDefinition,
    ViewerLayersResponse,
    ViewerLayerStyle,
    ViewerSourceInfo,
    ViewerSourcesResponse,
    ViewerVariableOption,
)
from app.services.climogram import DailyObservationSample, compute_climogram

GEO_DATA_DIR = Path(__file__).resolve().parents[1] / "data" / "geo"

# Bounding box of Jujuy province (WGS 84: [minLon, minLat, maxLon, maxLat])
JUJUY_DEFAULT_BBOX = [-67.22, -24.62, -64.15, -21.78]

# Accessible distinct colors assigned deterministically per source_code
SOURCE_PALETTE = [
    "#1F8A70",
    "#0E5566",
    "#2764B0",
    "#8A4F9E",
    "#B4611A",
    "#3B7A57",
]

OFFICIAL_LAYERS: list[dict[str, Any]] = [
    {
        "id": "provincia",
        "filename": "jujuy_provincia.geojson",
        "name": "Provincia de Jujuy",
        "group": "limites",
        "kind": "geojson_polygon",
        "source": "IDEJuy / DIPEC / INDEC (unión de departamentos oficiales)",
        "source_url": "https://geo.idejuy.jujuy.gob.ar/geoserver/wfs",
        "source_date": "2027-01-01",
        "description": "Límite provincial de Jujuy derivado de la unión topológica de los 16 departamentos oficiales de IDEJuy.",
        "default_visible": True,
        "order": 10,
        "style": {
            "color": "#0C3440",
            "fill_color": "#0C3440",
            "fill_opacity": 0.03,
            "line_width": 2.2,
            "label_field": "nam",
        },
    },
    {
        "id": "departamentos",
        "filename": "jujuy_departamentos.geojson",
        "name": "Departamentos (16)",
        "group": "limites",
        "kind": "geojson_polygon",
        "source": "DIPEC Jujuy / INDEC vía IDEJuy (geonode:_38_jujuy_departamentos)",
        "source_url": "https://geo.idejuy.jujuy.gob.ar/geoserver/wfs",
        "source_date": "2027-01-01",
        "description": "División departamental oficial de la Provincia de Jujuy en WGS 84.",
        "default_visible": True,
        "order": 20,
        "style": {
            "color": "#5B7780",
            "fill_color": "#E6EFE4",
            "fill_opacity": 0.0,
            "line_width": 1.1,
            "label_field": "nam",
        },
    },
    {
        "id": "municipios",
        "filename": "jujuy_municipios.geojson",
        "name": "Municipios y Comisiones Municipales",
        "group": "limites",
        "kind": "geojson_polygon",
        "source": "DPI - DIPEC - IDEJuy / AECID-UPM-FI-UNJU (geonode:municipios_v1)",
        "source_url": "https://geo.idejuy.jujuy.gob.ar/geoserver/wfs",
        "source_date": "2027-01-01",
        "description": "28 Municipios y 36 Comisiones Municipales de la Provincia de Jujuy.",
        "default_visible": False,
        "order": 30,
        "style": {
            "color": "#4E6E78",
            "fill_color": "#9AC0C8",
            "fill_opacity": 0.08,
            "line_width": 0.9,
            "label_field": "fna",
        },
    },
    {
        "id": "subcuencas",
        "filename": "jujuy_subcuencas.geojson",
        "name": "Subcuencas hidrográficas",
        "group": "ambiente",
        "kind": "geojson_polygon",
        "source": "Dirección Provincial de Recursos Hídricos - Jujuy vía IDEJuy (geonode:subcuencas_prov_jujuy)",
        "source_url": "https://geo.idejuy.jujuy.gob.ar/geoserver/wfs",
        "source_date": "2027-01-01",
        "description": "Delimitación de 145 subcuencas hidrográficas oficiales de la Provincia de Jujuy.",
        "default_visible": False,
        "order": 40,
        "style": {
            "color": "#2764B0",
            "fill_color": "#7FAAD8",
            "fill_opacity": 0.14,
            "line_width": 1.0,
            "label_field": "fna",
        },
    },
    {
        "id": "areas_protegidas",
        "filename": "jujuy_areas_protegidas.geojson",
        "name": "Áreas protegidas provinciales",
        "group": "ambiente",
        "kind": "geojson_polygon",
        "source": "Ministerio de Ambiente - Jujuy vía IDEJuy (geonode:areas_protegidas_provinciales)",
        "source_url": "https://geo.idejuy.jujuy.gob.ar/geoserver/wfs",
        "source_date": "2027-01-01",
        "description": "8 áreas protegidas provinciales de Jujuy.",
        "default_visible": False,
        "order": 50,
        "style": {
            "color": "#2D7A4D",
            "fill_color": "#58A677",
            "fill_opacity": 0.22,
            "line_width": 1.3,
            "label_field": "nam",
        },
    },
]


def _allowed_publication_levels() -> tuple[str, ...]:
    if settings.allow_internal_publication:
        return ("public", "internal")
    return ("public",)


def _source_color(source_code: str, index: int) -> str:
    return SOURCE_PALETTE[index % len(SOURCE_PALETTE)]


def _compute_geojson_bbox(features: list[dict[str, Any]]) -> list[float] | None:
    xs: list[float] = []
    ys: list[float] = []

    def walk(obj: Any) -> None:
        if isinstance(obj, list):
            if len(obj) >= 2 and isinstance(obj[0], (int, float)) and isinstance(obj[1], (int, float)):
                xs.append(float(obj[0]))
                ys.append(float(obj[1]))
            else:
                for item in obj:
                    walk(item)

    for feature in features:
        geom = feature.get("geometry")
        if geom and geom.get("coordinates") is not None:
            walk(geom["coordinates"])
    if not xs:
        return None
    return [round(min(xs), 5), round(min(ys), 5), round(max(xs), 5), round(max(ys), 5)]


@lru_cache(maxsize=8)
def _load_static_geojson(filename: str) -> dict[str, Any] | None:
    path = GEO_DATA_DIR / filename
    if not path.is_file():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


def get_layer_geojson(layer_id: str) -> GeoJSONFeatureCollection | None:
    meta = next((item for item in OFFICIAL_LAYERS if item["id"] == layer_id), None)
    if meta is None:
        return None
    data = _load_static_geojson(meta["filename"])
    if data is None:
        return None
    features = data.get("features", [])
    return GeoJSONFeatureCollection(
        features=features,
        metadata={
            "id": meta["id"],
            "name": meta["name"],
            "source": meta["source"],
            "source_url": meta["source_url"],
            "source_date": meta["source_date"],
            "description": meta["description"],
        },
    )


def _spatial_admin_lookup(session: Session, station_ids: list[str]) -> dict[str, tuple[str | None, str | None]]:
    """Resolve official department and municipality for each station using PostGIS ST_Covers."""
    if not station_ids:
        return {}
    dep_fc = _load_static_geojson("jujuy_departamentos.geojson") or {"features": []}
    mun_fc = _load_static_geojson("jujuy_municipios.geojson") or {"features": []}

    dep_payload = [
        {"nam": f["properties"].get("nam"), "geom": json.dumps(f["geometry"])}
        for f in dep_fc.get("features", [])
        if f.get("geometry")
    ]
    mun_payload = [
        {"fna": f["properties"].get("fna") or f["properties"].get("nam"), "geom": json.dumps(f["geometry"])}
        for f in mun_fc.get("features", [])
        if f.get("geometry")
    ]
    if not dep_payload and not mun_payload:
        return {}

    rows = session.execute(
        text(
            """
            WITH deps AS (
                SELECT d.nam, ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(d.geom), 4326)) AS geom
                FROM json_to_recordset(CAST(:deps AS json)) AS d(nam text, geom text)
            ),
            muns AS (
                SELECT m.fna, ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(m.geom), 4326)) AS geom
                FROM json_to_recordset(CAST(:muns AS json)) AS m(fna text, geom text)
            )
            SELECT
                st.id::text AS station_id,
                (SELECT d.nam FROM deps d WHERE ST_Covers(d.geom, st.location::geometry) LIMIT 1) AS department,
                (SELECT m.fna FROM muns m WHERE ST_Covers(m.geom, st.location::geometry) LIMIT 1) AS municipality
            FROM stations st
            WHERE st.id::text = ANY(:ids)
              AND st.location IS NOT NULL
            """
        ),
        {
            "deps": json.dumps(dep_payload),
            "muns": json.dumps(mun_payload),
            "ids": station_ids,
        },
    ).all()
    return {row.station_id: (row.department, row.municipality) for row in rows}


def _list_available_variables(session: Session, allowed_levels: tuple[str, ...]) -> list[ViewerVariableOption]:
    stmt = (
        select(
            Variable.code,
            Variable.name,
            Variable.canonical_unit,
            Variable.physical_dimension,
        )
        .join(Observation, Observation.variable_id == Variable.id)
        .join(DataSource, Observation.data_source_id == DataSource.id)
        .where(
            Observation.is_current.is_(True),
            Observation.normalization_status == "normalized",
            Observation.observation_date.is_not(None),
            DataSource.publication_level.in_(allowed_levels),
        )
        .distinct()
        .order_by(Variable.name, Variable.code)
    )
    return [
        ViewerVariableOption(
            code=code,
            name=name,
            unit=unit,
            physical_dimension=dim,
        )
        for code, name, unit, dim in session.execute(stmt).all()
    ]


def get_viewer_layers(session: Session) -> ViewerLayersResponse:
    allowed = _allowed_publication_levels()
    layers: list[ViewerLayerDefinition] = []

    # Dynamic station layers per registered authorized source
    source_rows = session.execute(
        select(
            DataSource.code,
            DataSource.name,
            DataSource.publication_level,
            func.count(StationIdentifier.id).label("station_count"),
            func.count(Station.id)
            .filter(Station.location_status == "provisional")
            .label("provisional_count"),
        )
        .join(StationIdentifier, StationIdentifier.data_source_id == DataSource.id)
        .join(Station, StationIdentifier.station_id == Station.id)
        .where(
            DataSource.publication_level.in_(allowed),
            Station.publication_level.in_(allowed),
            Station.is_active.is_(True),
        )
        .group_by(DataSource.code, DataSource.name, DataSource.publication_level)
        .order_by(DataSource.code)
    ).all()

    has_provisional = False
    for idx, (code, name, _pub, count, prov_count) in enumerate(source_rows):
        color = _source_color(code, idx)
        if prov_count > 0:
            has_provisional = True
        layers.append(
            ViewerLayerDefinition(
                id=f"stations:{code}",
                name=name,
                group="estaciones",
                kind="geojson_point_source",
                source=name,
                source_date=None,
                description=(
                    f"Estaciones meteorológicas de {name}"
                    + (" (ubicaciones provisorias)." if prov_count > 0 else ".")
                ),
                default_visible=True,
                order=idx,
                style=ViewerLayerStyle(color=color),
                bbox=JUJUY_DEFAULT_BBOX,
                feature_count=int(count),
                data_url=f"/api/v1/viewer/stations.geojson?source={code}",
                source_code=code,
                is_provisional=prov_count > 0,
            )
        )

    # Real official reference layers present on disk
    for meta in OFFICIAL_LAYERS:
        data = _load_static_geojson(meta["filename"])
        if data is None:
            continue
        features = data.get("features", [])
        layers.append(
            ViewerLayerDefinition(
                id=meta["id"],
                name=meta["name"],
                group=meta["group"],
                kind=meta["kind"],
                source=meta["source"],
                source_url=meta["source_url"],
                source_date=meta["source_date"],
                description=meta["description"],
                default_visible=meta["default_visible"],
                order=meta["order"],
                style=ViewerLayerStyle(**meta["style"]),
                bbox=_compute_geojson_bbox(features),
                feature_count=len(features),
                data_url=f"/api/v1/viewer/layers/{meta['id']}.geojson",
            )
        )

    notice = None
    if has_provisional and settings.allow_internal_publication:
        notice = (
            "Entorno de desarrollo: se muestran ubicaciones provisorias "
            "pendientes de confirmación y autorización de publicación."
        )

    return ViewerLayersResponse(
        layers=layers,
        variables=_list_available_variables(session, allowed),
        default_bbox=JUJUY_DEFAULT_BBOX,
        is_development_mode=settings.allow_internal_publication,
        publication_notice=notice,
    )


def get_stations_geojson(
    session: Session,
    *,
    variable_code: str | None = None,
    source_code: str | None = None,
) -> GeoJSONFeatureCollection:
    allowed = _allowed_publication_levels()

    # Build source color map consistently with layers catalog
    all_sources = [
        code
        for (code,) in session.execute(
            select(DataSource.code)
            .where(DataSource.publication_level.in_(allowed))
            .order_by(DataSource.code)
        ).all()
    ]
    color_by_source = {code: _source_color(code, idx) for idx, code in enumerate(all_sources)}

    stmt = (
        select(
            Station.id,
            Station.name,
            Station.location_status,
            Station.location_source,
            Station.publication_level,
            DataSource.code.label("source_code"),
            DataSource.name.label("source_name"),
            StationIdentifier.external_code,
            StationIdentifier.source_metadata,
            func.ST_X(text("stations.location::geometry")).label("lon"),
            func.ST_Y(text("stations.location::geometry")).label("lat"),
        )
        .join(StationIdentifier, StationIdentifier.station_id == Station.id)
        .join(DataSource, StationIdentifier.data_source_id == DataSource.id)
        .where(
            Station.is_active.is_(True),
            Station.location.is_not(None),
            DataSource.publication_level.in_(allowed),
            Station.publication_level.in_(allowed),
        )
        .order_by(DataSource.code, StationIdentifier.external_code)
    )
    if source_code:
        stmt = stmt.where(DataSource.code == source_code)

    stations = session.execute(stmt).all()
    station_ids = [str(row.id) for row in stations]
    admin_map = _spatial_admin_lookup(session, station_ids)

    # Fetch overall observation counts and latest dates per (source_code, external_code)
    stats_rows = session.execute(
        select(
            DataSource.code,
            Observation.source_site_code,
            func.count(Observation.id),
            func.max(Observation.observation_date),
        )
        .join(DataSource, Observation.data_source_id == DataSource.id)
        .where(
            Observation.is_current.is_(True),
            Observation.normalization_status == "normalized",
            Observation.observation_date.is_not(None),
            Observation.source_site_code.is_not(None),
            DataSource.publication_level.in_(allowed),
        )
        .group_by(DataSource.code, Observation.source_site_code)
    ).all()
    stats_map = {(src, code): (int(cnt), max_dt) for src, code, cnt, max_dt in stats_rows}

    # Fetch latest measured value for the chosen variable (or default to first daily variable)
    chosen_var = variable_code
    if chosen_var is None:
        avail = _list_available_variables(session, allowed)
        preferred = next(
            (v.code for v in avail if v.code == "daily_air_temperature_maximum"),
            avail[0].code if avail else None,
        )
        chosen_var = preferred

    latest_var_map: dict[tuple[str, str], tuple[date, float | None, str, str, str, str]] = {}
    if chosen_var:
        latest_rows = session.execute(
            text(
                """
                SELECT DISTINCT ON (ds.code, o.source_site_code)
                    ds.code AS source_code,
                    o.source_site_code AS external_code,
                    o.observation_date,
                    o.value,
                    v.canonical_unit,
                    o.value_status,
                    v.code AS variable_code,
                    v.name AS variable_name
                FROM observations o
                JOIN data_sources ds ON ds.id = o.data_source_id
                JOIN variables v ON v.id = o.variable_id
                WHERE o.is_current = true
                  AND o.normalization_status = 'normalized'
                  AND o.observation_date IS NOT NULL
                  AND o.source_site_code IS NOT NULL
                  AND o.value IS NOT NULL
                  AND o.value_status NOT IN ('missing', 'bad', 'invalid', 'error', 'dubious', 'suspect')
                  AND v.code = :var_code
                  AND ds.publication_level = ANY(:allowed)
                ORDER BY ds.code, o.source_site_code, o.observation_date DESC
                """
            ),
            {"var_code": chosen_var, "allowed": list(allowed)},
        ).all()
        for r in latest_rows:
            latest_var_map[(r.source_code, r.external_code)] = (
                r.observation_date,
                float(r.value) if r.value is not None else None,
                r.canonical_unit,
                r.value_status,
                r.variable_code,
                r.variable_name,
            )

    features: list[dict[str, Any]] = []
    for row in stations:
        key = (row.source_code, row.external_code)
        obs_count, overall_latest_date = stats_map.get(key, (0, None))
        lv = latest_var_map.get(key)
        dept, muni = admin_map.get(str(row.id), (None, None))
        meta = row.source_metadata or {}
        has_data = obs_count > 0

        features.append(
            {
                "type": "Feature",
                "geometry": {
                    "type": "Point",
                    "coordinates": [float(row.lon), float(row.lat)],
                },
                "properties": {
                    "id": str(row.id),
                    "source_code": row.source_code,
                    "source_name": row.source_name,
                    "external_code": row.external_code,
                    "name": row.name or row.external_code,
                    "department": dept,
                    "municipality": muni,
                    "finca": meta.get("finca"),
                    "sector": meta.get("sector"),
                    "ue": meta.get("ue"),
                    "location_status": row.location_status,
                    "location_source": row.location_source,
                    "publication_level": row.publication_level,
                    "has_data": has_data,
                    "source_color": color_by_source.get(row.source_code, "#0E5566")
                    if has_data
                    else "#93A4AB",
                    "observation_count": obs_count,
                    "overall_latest_date": overall_latest_date.isoformat()
                    if overall_latest_date
                    else None,
                    "latest_date": lv[0].isoformat() if lv else None,
                    "latest_value": lv[1] if lv else None,
                    "latest_unit": lv[2] if lv else None,
                    "latest_value_status": lv[3] if lv else None,
                    "latest_variable_code": lv[4] if lv else chosen_var,
                    "latest_variable_name": lv[5] if lv else None,
                },
            }
        )

    return GeoJSONFeatureCollection(
        features=features,
        metadata={
            "variable_code": chosen_var,
            "count": len(features),
            "is_development_mode": settings.allow_internal_publication,
        },
    )


def get_station_summary(
    session: Session,
    *,
    source_code: str,
    external_code: str,
) -> StationSummaryResponse | None:
    allowed = _allowed_publication_levels()
    row = session.execute(
        select(
            Station.id,
            Station.name,
            Station.location_status,
            Station.location_source,
            Station.publication_level,
            DataSource.code.label("source_code"),
            DataSource.name.label("source_name"),
            StationIdentifier.external_code,
            StationIdentifier.source_metadata,
            func.ST_X(text("stations.location::geometry")).label("lon"),
            func.ST_Y(text("stations.location::geometry")).label("lat"),
        )
        .join(StationIdentifier, StationIdentifier.station_id == Station.id)
        .join(DataSource, StationIdentifier.data_source_id == DataSource.id)
        .where(
            DataSource.code == source_code,
            StationIdentifier.external_code == external_code,
            DataSource.publication_level.in_(allowed),
            Station.publication_level.in_(allowed),
            Station.is_active.is_(True),
        )
    ).first()
    if row is None:
        return None

    admin_map = _spatial_admin_lookup(session, [str(row.id)])
    dept, muni = admin_map.get(str(row.id), (None, None))
    meta = row.source_metadata or {}

    stats = session.execute(
        select(
            func.count(Observation.id),
            func.count(func.distinct(Observation.observation_date)),
            func.min(Observation.observation_date),
            func.max(Observation.observation_date),
        )
        .join(DataSource, Observation.data_source_id == DataSource.id)
        .where(
            DataSource.code == source_code,
            Observation.source_site_code == external_code,
            Observation.is_current.is_(True),
            Observation.normalization_status == "normalized",
            Observation.observation_date.is_not(None),
        )
    ).one()
    obs_count, distinct_days, first_date, latest_date = (
        int(stats[0] or 0),
        int(stats[1] or 0),
        stats[2],
        stats[3],
    )
    coverage_pct: float | None = None
    if first_date and latest_date and distinct_days > 0:
        span_days = (latest_date - first_date).days + 1
        coverage_pct = round((distinct_days / max(span_days, 1)) * 100.0, 1)

    latest_rows = session.execute(
        text(
            """
            SELECT DISTINCT ON (v.code)
                v.code AS variable_code,
                v.name AS variable_name,
                v.physical_dimension,
                o.period_kind,
                o.value,
                v.canonical_unit,
                o.value_status,
                o.observation_date
            FROM observations o
            JOIN data_sources ds ON ds.id = o.data_source_id
            JOIN variables v ON v.id = o.variable_id
            WHERE ds.code = :src
              AND o.source_site_code = :code
              AND o.is_current = true
              AND o.normalization_status = 'normalized'
              AND o.observation_date IS NOT NULL
              AND o.value IS NOT NULL
              AND o.value_status NOT IN ('missing', 'bad', 'invalid', 'error')
            ORDER BY v.code, o.observation_date DESC
            """
        ),
        {"src": source_code, "code": external_code},
    ).all()

    latest_values = [
        StationLatestValue(
            variable_code=r.variable_code,
            variable_name=r.variable_name,
            physical_dimension=r.physical_dimension,
            period_kind=r.period_kind,
            value=float(r.value) if r.value is not None else None,
            unit=r.canonical_unit,
            value_status=r.value_status,
            observation_date=r.observation_date,
        )
        for r in latest_rows
    ]

    years = [
        int(y)
        for (y,) in session.execute(
            select(Observation.observation_year)
            .join(DataSource, Observation.data_source_id == DataSource.id)
            .where(
                DataSource.code == source_code,
                Observation.source_site_code == external_code,
                Observation.is_current.is_(True),
                Observation.normalization_status == "normalized",
                Observation.period_kind == "daily",
                Observation.observation_year.is_not(None),
            )
            .distinct()
            .order_by(Observation.observation_year.desc())
        ).all()
    ]

    daily_dims = {
        lv.variable_code for lv in latest_values if lv.period_kind == "daily"
    }
    missing_req: list[str] = []
    if "daily_precipitation" not in daily_dims:
        missing_req.append("precipitación diaria")
    if (
        "daily_air_temperature_maximum" not in daily_dims
        and "daily_air_temperature_minimum" not in daily_dims
    ):
        missing_req.append("temperatura diaria (máxima/mínima)")

    return StationSummaryResponse(
        source_code=row.source_code,
        source_name=row.source_name,
        external_code=row.external_code,
        name=row.name or row.external_code,
        department=dept,
        municipality=muni,
        finca=meta.get("finca"),
        sector=meta.get("sector"),
        ue=meta.get("ue"),
        latitude=float(row.lat) if row.lat is not None else None,
        longitude=float(row.lon) if row.lon is not None else None,
        elevation_m=None,
        installed_at=None,
        location_status=row.location_status,
        location_source=row.location_source,
        publication_level=row.publication_level,
        latest_date=latest_date,
        first_date=first_date,
        observation_count=obs_count,
        distinct_days=distinct_days,
        coverage_pct=coverage_pct,
        latest_values=latest_values,
        available_years=years,
        has_climogram=len(missing_req) == 0 and len(years) > 0,
        climogram_missing_reason=(
            f"Faltan datos de {', '.join(missing_req)} para calcular el climograma."
            if missing_req
            else ("No hay años con datos diarios disponibles." if not years else None)
        ),
    )


def get_station_climogram(
    session: Session,
    *,
    source_code: str,
    external_code: str,
    year: int | None = None,
    min_coverage_pct: float | None = None,
    include_dubious: bool = False,
) -> ClimogramResponse | None:
    allowed = _allowed_publication_levels()
    station = session.execute(
        select(Station.name, DataSource.code)
        .join(StationIdentifier, StationIdentifier.station_id == Station.id)
        .join(DataSource, StationIdentifier.data_source_id == DataSource.id)
        .where(
            DataSource.code == source_code,
            StationIdentifier.external_code == external_code,
            DataSource.publication_level.in_(allowed),
            Station.publication_level.in_(allowed),
            Station.is_active.is_(True),
        )
    ).first()
    if station is None:
        return None

    rows = session.execute(
        select(
            Observation.observation_date,
            Variable.code,
            Observation.value,
            Observation.value_status,
        )
        .join(DataSource, Observation.data_source_id == DataSource.id)
        .join(Variable, Observation.variable_id == Variable.id)
        .where(
            DataSource.code == source_code,
            Observation.source_site_code == external_code,
            Observation.is_current.is_(True),
            Observation.normalization_status == "normalized",
            Observation.period_kind == "daily",
            Observation.observation_date.is_not(None),
            Variable.code.in_(
                (
                    "daily_precipitation",
                    "daily_air_temperature_maximum",
                    "daily_air_temperature_minimum",
                )
            ),
        )
        .order_by(Observation.observation_date.asc(), Variable.code.asc())
    ).all()

    samples = [
        DailyObservationSample(
            observation_date=obs_date,
            variable_code=var_code,
            value=float(val) if val is not None else None,
            value_status=status,
        )
        for obs_date, var_code, val, status in rows
    ]
    threshold = (
        min_coverage_pct
        if min_coverage_pct is not None
        else settings.climogram_min_coverage_pct
    )
    return compute_climogram(
        source_code=source_code,
        external_code=external_code,
        station_name=station.name or external_code,
        samples=samples,
        year=year,
        min_coverage_pct=threshold,
        include_dubious=include_dubious,
    )


def get_viewer_sources(session: Session) -> ViewerSourcesResponse:
    allowed = _allowed_publication_levels()
    rows = session.execute(
        select(
            DataSource.id,
            DataSource.code,
            DataSource.name,
            DataSource.publication_level,
        )
        .where(DataSource.publication_level.in_(allowed))
        .order_by(DataSource.code)
    ).all()

    sources: list[ViewerSourceInfo] = []
    for ds_id, code, name, pub_level in rows:
        st_stats = session.execute(
            select(
                func.count(StationIdentifier.id),
                func.count(Station.id).filter(Station.location.is_not(None)),
                func.count(Station.id).filter(Station.location_status == "provisional"),
            )
            .join(Station, StationIdentifier.station_id == Station.id)
            .where(
                StationIdentifier.data_source_id == ds_id,
                Station.publication_level.in_(allowed),
                Station.is_active.is_(True),
            )
        ).one()
        obs_stats = session.execute(
            select(
                func.count(Observation.id),
                func.min(Observation.observation_date),
                func.max(Observation.observation_date),
            ).where(
                Observation.data_source_id == ds_id,
                Observation.is_current.is_(True),
                Observation.normalization_status == "normalized",
                Observation.observation_date.is_not(None),
            )
        ).one()
        var_names = [
            v_name
            for (v_name,) in session.execute(
                select(Variable.name)
                .join(Observation, Observation.variable_id == Variable.id)
                .where(
                    Observation.data_source_id == ds_id,
                    Observation.is_current.is_(True),
                    Observation.normalization_status == "normalized",
                )
                .distinct()
                .order_by(Variable.name)
            ).all()
        ]
        sources.append(
            ViewerSourceInfo(
                code=code,
                name=name,
                publication_level=pub_level,
                station_count=int(st_stats[0] or 0),
                stations_with_location=int(st_stats[1] or 0),
                provisional_location_count=int(st_stats[2] or 0),
                observation_count=int(obs_stats[0] or 0),
                first_date=obs_stats[1],
                last_observation_date=obs_stats[2],
                variables=var_names,
            )
        )

    return ViewerSourcesResponse(
        sources=sources,
        is_development_mode=settings.allow_internal_publication,
    )
