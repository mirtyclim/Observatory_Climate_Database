from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.schemas.viewer import (
    ClimogramResponse,
    GeoJSONFeatureCollection,
    StationSummaryResponse,
    ViewerLayersResponse,
    ViewerSourcesResponse,
)
from app.services.viewer import (
    get_layer_geojson,
    get_station_climogram,
    get_station_summary,
    get_stations_geojson,
    get_viewer_layers,
    get_viewer_sources,
)

router = APIRouter()


@router.get("/layers", response_model=ViewerLayersResponse)
def list_viewer_layers(
    session: Session = Depends(get_db),
) -> ViewerLayersResponse:
    return get_viewer_layers(session)


@router.get("/layers/{layer_id}.geojson", response_model=GeoJSONFeatureCollection)
def fetch_viewer_layer_geojson(layer_id: str) -> GeoJSONFeatureCollection:
    data = get_layer_geojson(layer_id)
    if data is None:
        raise HTTPException(status_code=404, detail="Capa geográfica no encontrada.")
    return data


@router.get("/stations.geojson", response_model=GeoJSONFeatureCollection)
def fetch_viewer_stations_geojson(
    variable: Annotated[str | None, Query(description="Código canónico de variable.")] = None,
    source: Annotated[str | None, Query(description="Filtrar por código de fuente.")] = None,
    session: Session = Depends(get_db),
) -> GeoJSONFeatureCollection:
    return get_stations_geojson(
        session,
        variable_code=variable.strip() if variable and variable.strip() else None,
        source_code=source.strip() if source and source.strip() else None,
    )


@router.get(
    "/stations/{source_code}/{external_code}/summary",
    response_model=StationSummaryResponse,
)
def fetch_station_summary(
    source_code: str,
    external_code: str,
    session: Session = Depends(get_db),
) -> StationSummaryResponse:
    summary = get_station_summary(
        session,
        source_code=source_code.strip(),
        external_code=external_code.strip(),
    )
    if summary is None:
        raise HTTPException(
            status_code=404,
            detail="Estación no encontrada o no habilitada para publicación.",
        )
    return summary


@router.get(
    "/stations/{source_code}/{external_code}/climogram",
    response_model=ClimogramResponse,
)
def fetch_station_climogram(
    source_code: str,
    external_code: str,
    year: Annotated[int | None, Query(ge=1900, le=2100)] = None,
    min_coverage_pct: Annotated[float | None, Query(ge=0.0, le=100.0)] = None,
    include_dubious: Annotated[bool, Query()] = False,
    session: Session = Depends(get_db),
) -> ClimogramResponse:
    result = get_station_climogram(
        session,
        source_code=source_code.strip(),
        external_code=external_code.strip(),
        year=year,
        min_coverage_pct=min_coverage_pct,
        include_dubious=include_dubious,
    )
    if result is None:
        raise HTTPException(
            status_code=404,
            detail="Estación no encontrada o no habilitada para publicación.",
        )
    return result


@router.get("/sources", response_model=ViewerSourcesResponse)
def fetch_viewer_sources(
    session: Session = Depends(get_db),
) -> ViewerSourcesResponse:
    return get_viewer_sources(session)
