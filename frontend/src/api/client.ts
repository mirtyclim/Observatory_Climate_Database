import type { components } from "./schema";
import type { ObservationFilters, ObservationQuery } from "./filters";
import { filtersToSearchParams, getExportParams } from "./filters";

export type Observation = components["schemas"]["ObservationResponse"];
export type ObservationCatalogs = components["schemas"]["ObservationCatalogsResponse"];
export type VariableOption = components["schemas"]["VariableOption"];

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface ObservationPage {
  items: Observation[];
  total: number;
}

function isObservation(value: unknown): value is Observation {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  const context = item.source_context;
  return (
    typeof item.id === "string" &&
    typeof item.source_code === "string" &&
    typeof item.source_name === "string" &&
    (typeof item.source_site_code === "string" || item.source_site_code === null) &&
    (typeof item.source_site_name === "string" || item.source_site_name === null) &&
    typeof context === "object" &&
    context !== null &&
    Object.values(context).every(
      (entry) => typeof entry === "string" || entry === null,
    ) &&
    (item.period_kind === "daily" || item.period_kind === "reported_month") &&
    (typeof item.period_label === "string" || item.period_label === null) &&
    typeof item.variable_code === "string" &&
    typeof item.variable_name === "string" &&
    typeof item.observation_date === "string" &&
    Number.isInteger(item.observation_year) &&
    Number.isInteger(item.observation_month) &&
    (typeof item.value === "number" || item.value === null) &&
    typeof item.value_status === "string" &&
    typeof item.unit === "string" &&
    typeof item.source_document === "string"
  );
}

function isObservationCatalogs(value: unknown): value is ObservationCatalogs {
  if (typeof value !== "object" || value === null) return false;
  const catalogs = value as Record<string, unknown>;
  return (
    Array.isArray(catalogs.sources) &&
    catalogs.sources.every(
      (source) =>
        typeof source === "object" &&
        source !== null &&
        "code" in source &&
        typeof source.code === "string" &&
        "name" in source &&
        typeof source.name === "string",
    ) &&
    Array.isArray(catalogs.stations) &&
    catalogs.stations.every(
      (station) =>
        typeof station === "object" &&
        station !== null &&
        "source_code" in station &&
        typeof station.source_code === "string" &&
        "site_code" in station &&
        typeof station.site_code === "string" &&
        "site_name" in station &&
        (typeof station.site_name === "string" || station.site_name === null),
    ) &&
    Array.isArray(catalogs.variables) &&
    catalogs.variables.every(
      (variable) =>
        typeof variable === "object" &&
        variable !== null &&
        "code" in variable &&
        typeof variable.code === "string" &&
        "name" in variable &&
        typeof variable.name === "string" &&
        "unit" in variable &&
        typeof variable.unit === "string" &&
        "availability" in variable &&
        Array.isArray(variable.availability) &&
        variable.availability.every((item: unknown) =>
            typeof item === "object" &&
            item !== null &&
            "source_code" in item &&
            typeof item.source_code === "string" &&
            "site_code" in item &&
            (typeof item.site_code === "string" || item.site_code === null),
        ),
    )
  );
}

async function responseError(response: Response): Promise<ApiError> {
  let detail = "";
  try {
    const body: unknown = await response.json();
    if (
      typeof body === "object" &&
      body !== null &&
      "detail" in body &&
      typeof body.detail === "string"
    ) {
      detail = body.detail;
    }
  } catch {
    detail = "";
  }
  return new ApiError(
    detail || `La API respondió con estado ${response.status}.`,
    response.status,
  );
}

export async function fetchObservations(
  query: ObservationQuery,
  signal?: AbortSignal,
): Promise<ObservationPage> {
  const params = filtersToSearchParams(query, query, query.date_order);
  const response = await fetch(
    `${API_BASE_URL}/api/v1/observations?${params.toString()}`,
    { signal, headers: { Accept: "application/json" } },
  );
  if (!response.ok) throw await responseError(response);
  const body: unknown = await response.json();
  if (!Array.isArray(body) || !body.every(isObservation)) {
    throw new ApiError("La API devolvió observaciones con un formato inesperado.");
  }
  const items = body;
  const count = response.headers.get("X-Total-Count");
  const total = count === null ? items.length : Number(count);
  if (!Number.isSafeInteger(total) || total < 0) {
    throw new ApiError("La API devolvió un X-Total-Count inválido.");
  }
  return { items, total };
}

export async function fetchObservationCatalogs(
  signal?: AbortSignal,
): Promise<ObservationCatalogs> {
  const response = await fetch(
    `${API_BASE_URL}/api/v1/observations/catalogs`,
    { signal, headers: { Accept: "application/json" } },
  );
  if (!response.ok) throw await responseError(response);
  const body: unknown = await response.json();
  if (!isObservationCatalogs(body)) {
    throw new ApiError("La API devolvió catálogos con un formato inesperado.");
  }
  return body;
}

export type ExportFormat = "csv" | "xlsx" | "json";
export type ExportLayout = "long" | "wide";

export interface DownloadedFile {
  blob: Blob;
  filename: string;
}

export async function downloadObservations(
  filters: ObservationFilters,
  format: ExportFormat,
  layout: ExportLayout = "long",
): Promise<DownloadedFile> {
  const params = getExportParams(filters);
  params.set("layout", layout);
  const response = await fetch(
    `${API_BASE_URL}/api/v1/observations/export.${format}?${params.toString()}`,
    { headers: { Accept: "*/*" } },
  );
  if (!response.ok) throw await responseError(response);
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const filename =
    disposition.match(/filename="?([^";]+)"?/i)?.[1] ??
    `observaciones.${format}`;
  return { blob: await response.blob(), filename };
}
