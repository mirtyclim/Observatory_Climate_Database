export interface ObservationFilters {
  sources?: string[];
  stations?: string[];
  variables?: string[];
  site_code?: string;
  date?: string;
  start_date?: string;
  end_date?: string;
}

export interface StationIdentity {
  source_code: string;
  site_code: string;
}

export type DateOrder = "asc" | "desc";

export interface ObservationQuery extends ObservationFilters {
  limit: number;
  offset: number;
  date_order: DateOrder;
}

const FILTER_KEYS = [
  "site_code",
  "date",
  "start_date",
  "end_date",
] as const;

export function encodeStationIdentity(station: StationIdentity): string {
  return JSON.stringify([station.source_code, station.site_code]);
}

export function decodeStationIdentity(value: string): StationIdentity | undefined {
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === "string" &&
      parsed[0].trim() &&
      typeof parsed[1] === "string" &&
      parsed[1].trim()
    ) {
      return {
        source_code: parsed[0].trim(),
        site_code: parsed[1].trim(),
      };
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function readRepeatedValues(params: URLSearchParams, key: string): string[] {
  return [...new Set(params.getAll(key).map((value) => value.trim()).filter(Boolean))];
}

export function readFilters(search: string): ObservationFilters {
  const params = new URLSearchParams(search);
  const filters: ObservationFilters = {};
  for (const key of FILTER_KEYS) {
    const value = params.get(key)?.trim();
    if (value) filters[key] = value;
  }
  const sources = readRepeatedValues(params, "source");
  if (sources.length) filters.sources = sources;

  const stations = readRepeatedValues(params, "station").filter((value) =>
    decodeStationIdentity(value),
  );
  if (stations.length) {
    filters.stations = stations;
  } else if (filters.site_code && sources.length === 1) {
    filters.stations = [
      encodeStationIdentity({
        source_code: sources[0],
        site_code: filters.site_code,
      }),
    ];
    delete filters.site_code;
  }

  const variables = readRepeatedValues(params, "variable");
  if (variables.length) filters.variables = variables;
  return filters;
}

export function readDateOrder(search: string): DateOrder {
  return new URLSearchParams(search).get("date_order") === "asc" ? "asc" : "desc";
}

export function filtersToSearchParams(
  filters: ObservationFilters,
  pagination?: Pick<ObservationQuery, "limit" | "offset">,
  dateOrder: DateOrder = "desc",
): URLSearchParams {
  const params = new URLSearchParams();
  for (const source of filters.sources ?? []) {
    const code = source.trim();
    if (code) params.append("source", code);
  }
  for (const station of filters.stations ?? []) {
    const identity = decodeStationIdentity(station);
    if (identity) params.append("station", encodeStationIdentity(identity));
  }
  for (const variable of filters.variables ?? []) {
    const code = variable.trim();
    if (code) params.append("variable", code);
  }
  for (const key of FILTER_KEYS) {
    const value = filters[key]?.trim();
    if (value) params.set(key, value);
  }
  if (pagination) {
    params.set("limit", String(pagination.limit));
    params.set("offset", String(pagination.offset));
  }
  if (dateOrder === "asc") params.set("date_order", dateOrder);
  return params;
}

export function getExportParams(filters: ObservationFilters): URLSearchParams {
  return filtersToSearchParams(filters);
}
