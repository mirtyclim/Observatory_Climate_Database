import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { ObservationCatalogs, VariableOption } from "../api/client";
import type { ObservationFilters } from "../api/filters";

interface FilterPanelProps {
  filters: ObservationFilters;
  catalogs?: ObservationCatalogs;
  catalogsLoading: boolean;
  catalogsError?: string;
  onRetryCatalogs: () => void;
  onApply: (filters: ObservationFilters) => void;
  onClear: () => void;
}

function localDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function emptyFilters(): ObservationFilters {
  return {};
}

export function FilterPanel({
  filters,
  catalogs,
  catalogsLoading,
  catalogsError,
  onRetryCatalogs,
  onApply,
  onClear,
}: FilterPanelProps) {
  const [draft, setDraft] = useState(filters);

  useEffect(() => {
    setDraft(filters);
  }, [filters]);

  function setValue(key: keyof ObservationFilters, value: string) {
    setDraft((current) => {
      const next = { ...current };
      if (value) next[key] = value;
      else delete next[key];
      return next;
    });
  }

  const variablesByCode = new Map<string, VariableOption>();
  for (const variable of catalogs?.variables ?? []) {
    if (!draft.source || variable.source_code === draft.source) {
      variablesByCode.set(variable.code, variable);
    }
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = { ...draft };
    if (normalized.date) {
      delete normalized.start_date;
      delete normalized.end_date;
    } else if (normalized.start_date || normalized.end_date) {
      delete normalized.date;
    }
    onApply(normalized);
  }

  function setRange(start: Date, end = new Date()) {
    setDraft((current) => ({
      ...current,
      date: undefined,
      start_date: localDateString(start),
      end_date: localDateString(end),
    }));
  }

  function setAllTime() {
    setDraft((current) => ({
      ...current,
      date: undefined,
      start_date: undefined,
      end_date: undefined,
    }));
  }

  function clear() {
    setDraft(emptyFilters());
    onClear();
  }

  return (
    <details className="filter-panel" open>
      <summary>Filtros de observaciones</summary>
      <form onSubmit={apply}>
        <div className="filter-grid">
          <label>
            Fuente (código)
            <select
              value={draft.source ?? ""}
              disabled={catalogsLoading || Boolean(catalogsError)}
              onChange={(event) => {
                const source = event.target.value;
                setDraft((current) => {
                  const next = { ...current };
                  if (source) next.source = source;
                  else delete next.source;
                  delete next.site_code;
                  if (
                    next.variable &&
                    !catalogs?.variables.some(
                      (variable) =>
                        variable.code === next.variable &&
                        (!source || variable.source_code === source),
                    )
                  ) {
                    delete next.variable;
                  }
                  return next;
                });
              }}
            >
              <option value="">Todas las fuentes</option>
              {catalogs?.sources.map((source) => (
                <option key={source.code} value={source.code}>
                  {source.name} ({source.code})
                </option>
              ))}
            </select>
          </label>
          <label>
            Estación
            <select
              value={
                draft.source && draft.site_code
                  ? JSON.stringify([draft.source, draft.site_code])
                  : ""
              }
              disabled={catalogsLoading || Boolean(catalogsError)}
              onChange={(event) => {
                const station = catalogs?.stations.find(
                  (item) =>
                    JSON.stringify([item.source_code, item.site_code]) ===
                    event.target.value,
                );
                setDraft((current) => {
                  const next = { ...current };
                  if (station) {
                    next.source = station.source_code;
                    next.site_code = station.site_code;
                  } else {
                    delete next.site_code;
                  }
                  if (
                    next.variable &&
                    !catalogs?.variables.some(
                      (variable) =>
                        variable.code === next.variable &&
                        (!next.source || variable.source_code === next.source),
                    )
                  ) {
                    delete next.variable;
                  }
                  return next;
                });
              }}
            >
              <option value="">Todas las estaciones</option>
              {catalogs?.stations
                .filter(
                  (station) =>
                    !draft.source || station.source_code === draft.source,
                )
                .map((station) => (
                  <option
                    key={`${station.source_code}:${station.site_code}`}
                    value={JSON.stringify([station.source_code, station.site_code])}
                  >
                    {station.site_name || station.site_code} ({station.site_code})
                    {!draft.source &&
                      ` — ${
                        catalogs?.sources.find(
                          (source) => source.code === station.source_code,
                        )?.name ?? station.source_code
                      }`}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Variable
            <select
              value={draft.variable ?? ""}
              disabled={
                catalogsLoading ||
                Boolean(catalogsError) ||
                variablesByCode.size === 0
              }
              onChange={(event) => setValue("variable", event.target.value)}
            >
              <option value="">Todas las variables</option>
              {[...variablesByCode.values()]
                .sort((left, right) =>
                  left.name.localeCompare(right.name, "es"),
                )
                .map((variable) => (
                  <option key={variable.code} value={variable.code}>
                    {variable.name} ({variable.unit})
                  </option>
                ))}
            </select>
          </label>
          <label>
            Desde
            <input
              type="date"
              value={draft.start_date ?? ""}
              onChange={(event) => setValue("start_date", event.target.value)}
            />
          </label>
          <label>
            Hasta
            <input
              type="date"
              value={draft.end_date ?? ""}
              onChange={(event) => setValue("end_date", event.target.value)}
            />
          </label>
          <div className="date-shortcuts" aria-label="Atajos de fechas">
            <span>Atajos</span>
            <button
              type="button"
              onClick={() => {
                const start = new Date();
                start.setDate(start.getDate() - 6);
                setRange(start);
              }}
            >
              7 días
            </button>
            <button
              type="button"
              onClick={() => {
                const start = new Date();
                start.setDate(start.getDate() - 29);
                setRange(start);
              }}
            >
              30 días
            </button>
            <button
              type="button"
              onClick={() => setRange(new Date(new Date().getFullYear(), 0, 1))}
            >
              Este año
            </button>
            <button type="button" onClick={setAllTime}>
              Todo
            </button>
          </div>
        </div>
        <p className="filter-note">
          Las variables se obtienen del catálogo disponible y se envían por su
          código canónico. Las fechas se envían como ISO (AAAA-MM-DD).
        </p>
        {catalogsLoading && (
          <p className="filter-note" role="status">
            Cargando fuentes, estaciones y variables…
          </p>
        )}
        {catalogsError && (
          <div className="error-message catalog-error" role="alert">
            <p>No se pudieron cargar los catálogos disponibles.</p>
            <button className="button button-quiet" type="button" onClick={onRetryCatalogs}>
              Reintentar
            </button>
          </div>
        )}
        <div className="filter-actions">
          <button className="button button-primary" type="submit">
            Aplicar filtros
          </button>
          <button className="button button-quiet" type="button" onClick={clear}>
            Limpiar
          </button>
        </div>
      </form>
    </details>
  );
}
