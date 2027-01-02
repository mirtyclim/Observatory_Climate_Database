from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, Field


class ViewerLayerStyle(BaseModel):
    color: str
    fill_color: str | None = None
    fill_opacity: float | None = None
    line_width: float | None = None
    label_field: str | None = None


class ViewerLayerDefinition(BaseModel):
    id: str
    name: str
    group: Literal["estaciones", "limites", "ambiente"]
    kind: Literal["geojson_polygon", "geojson_point_source"]
    source: str
    source_url: str | None = None
    source_date: str | None = None
    description: str
    default_visible: bool
    order: int
    style: ViewerLayerStyle
    bbox: list[float] | None = None
    feature_count: int | None = None
    data_url: str | None = None
    source_code: str | None = None
    is_provisional: bool = False


class ViewerVariableOption(BaseModel):
    code: str
    name: str
    unit: str
    physical_dimension: str


class ViewerLayersResponse(BaseModel):
    layers: list[ViewerLayerDefinition]
    variables: list[ViewerVariableOption]
    default_bbox: list[float]
    is_development_mode: bool
    publication_notice: str | None = None


class StationLatestValue(BaseModel):
    variable_code: str
    variable_name: str
    physical_dimension: str
    period_kind: str
    value: float | None
    unit: str
    value_status: str
    observation_date: date


class StationSummaryResponse(BaseModel):
    source_code: str
    source_name: str
    external_code: str
    name: str
    department: str | None = None
    municipality: str | None = None
    finca: str | None = None
    sector: str | None = None
    ue: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    elevation_m: float | None = None
    installed_at: date | None = None
    location_status: str | None = None
    location_source: str | None = None
    publication_level: str
    latest_date: date | None = None
    first_date: date | None = None
    observation_count: int = 0
    distinct_days: int = 0
    coverage_pct: float | None = None
    latest_values: list[StationLatestValue] = Field(default_factory=list)
    available_years: list[int] = Field(default_factory=list)
    has_climogram: bool = False
    climogram_missing_reason: str | None = None


class ClimogramMonth(BaseModel):
    month: int
    days_in_month: int
    is_current_month: bool
    precipitation_mm: float | None
    precipitation_valid_days: int
    precipitation_coverage_pct: float
    precipitation_status: Literal["complete", "partial", "insufficient_data"]
    tmax_mean_c: float | None
    tmax_valid_days: int
    tmax_coverage_pct: float
    tmax_status: Literal["complete", "partial", "insufficient_data"]
    tmin_mean_c: float | None
    tmin_valid_days: int
    tmin_coverage_pct: float
    tmin_status: Literal["complete", "partial", "insufficient_data"]
    excluded_dubious_count: int = 0
    excluded_bad_count: int = 0
    missing_count: int = 0


class ClimogramResponse(BaseModel):
    source_code: str
    external_code: str
    station_name: str
    year: int | None
    available_years: list[int]
    available: bool
    missing_requirements: list[str] = Field(default_factory=list)
    min_coverage_pct: float
    include_dubious: bool
    last_observation_date: date | None = None
    months: list[ClimogramMonth] = Field(default_factory=list)
    annual_precipitation_mm: float | None = None
    annual_precipitation_is_partial: bool = True
    rainiest_month: int | None = None
    annual_coverage_pct: float | None = None
    note: str


class ViewerSourceInfo(BaseModel):
    code: str
    name: str
    publication_level: str
    station_count: int
    stations_with_location: int
    provisional_location_count: int
    observation_count: int
    first_date: date | None = None
    last_observation_date: date | None = None
    variables: list[str] = Field(default_factory=list)


class ViewerSourcesResponse(BaseModel):
    sources: list[ViewerSourceInfo]
    is_development_mode: bool


class GeoJSONFeatureCollection(BaseModel):
    type: Literal["FeatureCollection"] = "FeatureCollection"
    features: list[dict[str, Any]]
    metadata: dict[str, Any] = Field(default_factory=dict)
