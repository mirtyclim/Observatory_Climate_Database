import { ApiError } from "./client";

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

export type LayerGroup = "estaciones" | "limites" | "ambiente";

export interface ViewerLayerStyle {
  color: string;
  fill_color?: string | null;
  fill_opacity?: number | null;
  line_width?: number | null;
  label_field?: string | null;
}

export interface ViewerLayerDefinition {
  id: string;
  name: string;
  group: LayerGroup;
  kind: "geojson_polygon" | "geojson_point_source";
  source: string;
  source_url?: string | null;
  source_date?: string | null;
  description: string;
  default_visible: boolean;
  order: number;
  style: ViewerLayerStyle;
  bbox?: [number, number, number, number] | null;
  feature_count?: number | null;
  data_url?: string | null;
  source_code?: string | null;
  is_provisional: boolean;
}

export interface ViewerVariableOption {
  code: string;
  name: string;
  unit: string;
  physical_dimension: string;
}

export interface ViewerLayersResponse {
  layers: ViewerLayerDefinition[];
  variables: ViewerVariableOption[];
  default_bbox: [number, number, number, number];
  is_development_mode: boolean;
  publication_notice?: string | null;
}

export interface StationFeatureProperties {
  id: string;
  source_code: string;
  source_name: string;
  external_code: string;
  name: string;
  department?: string | null;
  municipality?: string | null;
  finca?: string | null;
  sector?: string | null;
  ue?: string | null;
  location_status?: string | null;
  location_source?: string | null;
  publication_level: string;
  has_data: boolean;
  source_color: string;
  observation_count: number;
  overall_latest_date?: string | null;
  latest_date?: string | null;
  latest_value?: number | null;
  latest_unit?: string | null;
  latest_value_status?: string | null;
  latest_variable_code?: string | null;
  latest_variable_name?: string | null;
}

export interface GeoJSONFeature<G = GeoJSON.Geometry, P = Record<string, unknown>> {
  type: "Feature";
  geometry: G;
  properties: P;
}

export interface GeoJSONFeatureCollection<G = GeoJSON.Geometry, P = Record<string, unknown>> {
  type: "FeatureCollection";
  features: GeoJSONFeature<G, P>[];
  metadata?: Record<string, unknown>;
}

export interface StationLatestValue {
  variable_code: string;
  variable_name: string;
  physical_dimension: string;
  period_kind: string;
  value: number | null;
  unit: string;
  value_status: string;
  observation_date: string;
}

export interface StationSummaryResponse {
  source_code: string;
  source_name: string;
  external_code: string;
  name: string;
  department?: string | null;
  municipality?: string | null;
  finca?: string | null;
  sector?: string | null;
  ue?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  elevation_m?: number | null;
  installed_at?: string | null;
  location_status?: string | null;
  location_source?: string | null;
  publication_level: string;
  latest_date?: string | null;
  first_date?: string | null;
  observation_count: number;
  distinct_days: number;
  coverage_pct?: number | null;
  latest_values: StationLatestValue[];
  available_years: number[];
  has_climogram: boolean;
  climogram_missing_reason?: string | null;
}

export type MetricStatus = "complete" | "partial" | "insufficient_data";

export interface ClimogramMonth {
  month: number;
  days_in_month: number;
  is_current_month: boolean;
  precipitation_mm: number | null;
  precipitation_valid_days: number;
  precipitation_coverage_pct: number;
  precipitation_status: MetricStatus;
  tmax_mean_c: number | null;
  tmax_valid_days: number;
  tmax_coverage_pct: number;
  tmax_status: MetricStatus;
  tmin_mean_c: number | null;
  tmin_valid_days: number;
  tmin_coverage_pct: number;
  tmin_status: MetricStatus;
  excluded_dubious_count: number;
  excluded_bad_count: number;
  missing_count: number;
}

export interface ClimogramResponse {
  source_code: string;
  external_code: string;
  station_name: string;
  year: number | null;
  available_years: number[];
  available: boolean;
  missing_requirements: string[];
  min_coverage_pct: number;
  include_dubious: boolean;
  last_observation_date?: string | null;
  months: ClimogramMonth[];
  annual_precipitation_mm: number | null;
  annual_precipitation_is_partial: boolean;
  rainiest_month: number | null;
  annual_coverage_pct: number | null;
  note: string;
}

export interface ViewerSourceInfo {
  code: string;
  name: string;
  publication_level: string;
  station_count: number;
  stations_with_location: number;
  provisional_location_count: number;
  observation_count: number;
  first_date?: string | null;
  last_observation_date?: string | null;
  variables: string[];
}

export interface ViewerSourcesResponse {
  sources: ViewerSourceInfo[];
  is_development_mode: boolean;
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    let detail = `Error HTTP ${response.status}.`;
    try {
      const body: unknown = await response.json();
      if (typeof body === "object" && body !== null && "detail" in body && typeof body.detail === "string") {
        detail = body.detail;
      }
    } catch {
      // keep default message
    }
    throw new ApiError(detail, response.status);
  }
  return (await response.json()) as T;
}

export function fetchViewerLayers(signal?: AbortSignal): Promise<ViewerLayersResponse> {
  return getJson<ViewerLayersResponse>("/api/v1/viewer/layers", signal);
}

export function fetchLayerGeoJSON(
  layerId: string,
  signal?: AbortSignal,
): Promise<GeoJSONFeatureCollection> {
  return getJson<GeoJSONFeatureCollection>(
    `/api/v1/viewer/layers/${encodeURIComponent(layerId)}.geojson`,
    signal,
  );
}

export function fetchStationsGeoJSON(
  variableCode?: string,
  signal?: AbortSignal,
): Promise<GeoJSONFeatureCollection<GeoJSON.Point, StationFeatureProperties>> {
  const params = new URLSearchParams();
  if (variableCode) params.set("variable", variableCode);
  const qs = params.toString();
  return getJson<GeoJSONFeatureCollection<GeoJSON.Point, StationFeatureProperties>>(
    `/api/v1/viewer/stations.geojson${qs ? `?${qs}` : ""}`,
    signal,
  );
}

export function fetchStationSummary(
  sourceCode: string,
  externalCode: string,
  signal?: AbortSignal,
): Promise<StationSummaryResponse> {
  return getJson<StationSummaryResponse>(
    `/api/v1/viewer/stations/${encodeURIComponent(sourceCode)}/${encodeURIComponent(externalCode)}/summary`,
    signal,
  );
}

export function fetchStationClimogram(
  sourceCode: string,
  externalCode: string,
  options: { year?: number; minCoveragePct?: number; includeDubious?: boolean } = {},
  signal?: AbortSignal,
): Promise<ClimogramResponse> {
  const params = new URLSearchParams();
  if (options.year !== undefined) params.set("year", String(options.year));
  if (options.minCoveragePct !== undefined) params.set("min_coverage_pct", String(options.minCoveragePct));
  if (options.includeDubious) params.set("include_dubious", "true");
  const qs = params.toString();
  return getJson<ClimogramResponse>(
    `/api/v1/viewer/stations/${encodeURIComponent(sourceCode)}/${encodeURIComponent(externalCode)}/climogram${qs ? `?${qs}` : ""}`,
    signal,
  );
}

export function fetchViewerSources(signal?: AbortSignal): Promise<ViewerSourcesResponse> {
  return getJson<ViewerSourcesResponse>("/api/v1/viewer/sources", signal);
}
