export interface ObservationFilters {
  source?: string;
  site_code?: string;
  variable?: string;
  date?: string;
  start_date?: string;
  end_date?: string;
}

export type DateOrder = "asc" | "desc";

export interface ObservationQuery extends ObservationFilters {
  limit: number;
  offset: number;
  date_order: DateOrder;
}

const FILTER_KEYS = [
  "source",
  "site_code",
  "variable",
  "date",
  "start_date",
  "end_date",
] as const;

export function readFilters(search: string): ObservationFilters {
  const params = new URLSearchParams(search);
  const filters: ObservationFilters = {};
  for (const key of FILTER_KEYS) {
    const value = params.get(key)?.trim();
    if (value) filters[key] = value;
  }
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
