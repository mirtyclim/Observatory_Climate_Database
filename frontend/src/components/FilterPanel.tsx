import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { ObservationCatalogs, VariableOption } from "../api/client";
import {
  decodeStationIdentity,
  encodeStationIdentity,
  type ObservationFilters,
} from "../api/filters";
import { MultiSelect, type MultiSelectOption } from "./MultiSelect";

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
  const [openSelect, setOpenSelect] = useState<
    "sources" | "stations" | "variables" | null
  >(null);

  useEffect(() => {
    setDraft(filters);
  }, [filters]);

  function setDateValue(
    key: "date" | "start_date" | "end_date",
    value: string,
  ) {
    setDraft((current) => {
      const next = { ...current };
      if (value) next[key] = value;
      else delete next[key];
      return next;
    });
  }

  function variableIsAvailable(
    variable: VariableOption,
    sources: string[],
    stations: string[],
  ): boolean {
    const selectedStations = new Set(stations);
    return variable.availability.some((availability) => {
      const sourceMatches =
        sources.length === 0 || sources.includes(availability.source_code);
      const stationMatches =
        stations.length === 0 ||
        (availability.site_code !== null &&
          selectedStations.has(
            encodeStationIdentity({
              source_code: availability.source_code,
              site_code: availability.site_code,
            }),
          ));
      return sourceMatches && stationMatches;
    });
  }

  const selectedSources = draft.sources ?? [];
  const selectedStations = draft.stations ?? [];
  const availableVariables = (catalogs?.variables ?? [])
    .filter((variable) =>
      variableIsAvailable(variable, selectedSources, selectedStations),
    )
    .sort((left, right) => left.name.localeCompare(right.name, "es"));
  const sourceOptions: MultiSelectOption[] = (catalogs?.sources ?? []).map(
    (source) => ({
      value: source.code,
      label: `${source.name} (${source.code})`,
    }),
  );
  const stationOptions: MultiSelectOption[] = (catalogs?.stations ?? [])
    .filter(
      (station) =>
        selectedSources.length === 0 ||
        selectedSources.includes(station.source_code),
    )
    .map((station) => ({
      value: encodeStationIdentity(station),
      label: `${
        station.site_name || station.site_code
      } (${station.site_code}) — ${
        catalogs?.sources.find((source) => source.code === station.source_code)
          ?.name ?? station.source_code
      }`,
    }));
  const variableOptions: MultiSelectOption[] = availableVariables.map(
    (variable) => ({
      value: variable.code,
      label: `${variable.name} (${variable.unit})`,
    }),
  );

  function updateSources(sources: string[]) {
    setDraft((current) => {
      const stations = (current.stations ?? []).filter((value) => {
        const station = decodeStationIdentity(value);
        return (
          station !== undefined &&
          (sources.length === 0 || sources.includes(station.source_code))
        );
      });
      const variables = (current.variables ?? []).filter((code) => {
        const variable = catalogs?.variables.find((item) => item.code === code);
        return (
          variable !== undefined &&
          variableIsAvailable(variable, sources, stations)
        );
      });
      const next = { ...current };
      if (sources.length) next.sources = sources;
      else delete next.sources;
      if (stations.length) next.stations = stations;
      else delete next.stations;
      if (variables.length) next.variables = variables;
      else delete next.variables;
      return next;
    });
  }

  function updateStations(stations: string[]) {
    setDraft((current) => {
      const variables = (current.variables ?? []).filter((code) => {
        const variable = catalogs?.variables.find((item) => item.code === code);
        return (
          variable !== undefined &&
          variableIsAvailable(variable, current.sources ?? [], stations)
        );
      });
      const next = { ...current };
      delete next.site_code;
      if (stations.length) next.stations = stations;
      else delete next.stations;
      if (variables.length) next.variables = variables;
      else delete next.variables;
      return next;
    });
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setOpenSelect(null);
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
    setOpenSelect(null);
    onClear();
  }

  function setSelectOpen(
    key: "sources" | "stations" | "variables",
    open: boolean,
  ) {
    setOpenSelect((current) =>
      open ? key : current === key ? null : current,
    );
  }

  return (
    <details className="filter-panel" open>
      <summary>Filtros de observaciones</summary>
      <form onSubmit={apply}>
        <div className="filter-grid">
          <MultiSelect
            label="Fuentes"
            placeholder="Todas las fuentes"
            options={sourceOptions}
            selected={selectedSources}
            open={openSelect === "sources"}
            disabled={catalogsLoading || Boolean(catalogsError)}
            onChange={updateSources}
            onOpenChange={(open) => setSelectOpen("sources", open)}
          />
          <MultiSelect
            label="Estaciones"
            placeholder="Todas las estaciones"
            options={stationOptions}
            selected={selectedStations}
            open={openSelect === "stations"}
            disabled={catalogsLoading || Boolean(catalogsError)}
            onChange={updateStations}
            onOpenChange={(open) => setSelectOpen("stations", open)}
          />
          <MultiSelect
            label="Variables"
            placeholder="Todas las variables"
            options={variableOptions}
            selected={draft.variables ?? []}
            open={openSelect === "variables"}
            disabled={
              catalogsLoading ||
              Boolean(catalogsError) ||
              availableVariables.length === 0
            }
            onChange={(variables) =>
              setDraft((current) => {
                const next = { ...current };
                if (variables.length) next.variables = variables;
                else delete next.variables;
                return next;
              })
            }
            onOpenChange={(open) => setSelectOpen("variables", open)}
          />
          <label>
            Desde
            <input
              type="date"
              value={draft.start_date ?? ""}
              onChange={(event) =>
                setDateValue("start_date", event.target.value)
              }
            />
          </label>
          <label>
            Hasta
            <input
              type="date"
              value={draft.end_date ?? ""}
              onChange={(event) => setDateValue("end_date", event.target.value)}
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
          Fuentes, estaciones y variables se pueden seleccionar en conjunto. Las
          estaciones se identifican junto con su fuente y las variables se
          limitan a las disponibles para la selección actual. Las fechas se
          envían como ISO (AAAA-MM-DD).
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
