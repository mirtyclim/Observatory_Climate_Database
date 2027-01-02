import { useMemo, useState } from "react";
import type {
  LayerGroup,
  StationFeatureProperties,
  ViewerLayerDefinition,
  ViewerVariableOption,
} from "../../api/viewer";
import { BASEMAPS, type BasemapId, type SelectedStationKey } from "./types";
import { formatDateAr, formatNumberAr, formatUnitDisplay } from "./geo";

interface LayerSidebarProps {
  layers: ViewerLayerDefinition[];
  visibleLayerIds: Set<string>;
  layerOrder: string[];
  layerOpacity: number;
  variables: ViewerVariableOption[];
  selectedVariable: string;
  basemap: BasemapId;
  stations: StationFeatureProperties[];
  selectedStation: SelectedStationKey | null;
  places: Array<{ name: string; label: string; kind: "Departamento" | "Municipio"; bbox: [number, number, number, number] }>;
  isOpen: boolean;
  onClose: () => void;
  onToggleLayer: (layerId: string) => void;
  onMoveLayer: (layerId: string, direction: "up" | "down") => void;
  onZoomToLayer: (layer: ViewerLayerDefinition) => void;
  onOpacityChange: (opacity: number) => void;
  onVariableChange: (code: string) => void;
  onBasemapChange: (basemap: BasemapId) => void;
  onSelectStation: (station: SelectedStationKey, focusMap?: boolean) => void;
  onSelectPlace: (bbox: [number, number, number, number]) => void;
}

const GROUP_LABELS: Record<LayerGroup, string> = {
  estaciones: "Estaciones",
  limites: "Límites",
  ambiente: "Ambiente",
};

export function LayerSidebar({
  layers,
  visibleLayerIds,
  layerOrder,
  layerOpacity,
  variables,
  selectedVariable,
  basemap,
  stations,
  selectedStation,
  places,
  isOpen,
  onClose,
  onToggleLayer,
  onMoveLayer,
  onZoomToLayer,
  onOpacityChange,
  onVariableChange,
  onBasemapChange,
  onSelectStation,
  onSelectPlace,
}: LayerSidebarProps) {
  const [search, setSearch] = useState("");
  const [openGroups, setOpenGroups] = useState<Record<LayerGroup, boolean>>({
    estaciones: true,
    limites: true,
    ambiente: false,
  });
  const [metaLayerId, setMetaLayerId] = useState<string | null>(null);
  const [showStationList, setShowStationList] = useState(false);

  const orderedLayers = useMemo(() => {
    const rank = new Map(layerOrder.map((id, i) => [id, i]));
    return [...layers].sort(
      (a, b) => (rank.get(a.id) ?? a.order) - (rank.get(b.id) ?? b.order),
    );
  }, [layers, layerOrder]);

  const layersByGroup = useMemo(() => {
    const grouped: Record<LayerGroup, ViewerLayerDefinition[]> = {
      estaciones: [],
      limites: [],
      ambiente: [],
    };
    for (const layer of orderedLayers) {
      grouped[layer.group].push(layer);
    }
    return grouped;
  }, [orderedLayers]);

  const normalizedSearch = search.trim().toLocaleLowerCase("es-AR");
  const matchedStations = useMemo(() => {
    if (!normalizedSearch) return stations;
    return stations.filter((s) =>
      `${s.name} ${s.external_code} ${s.source_name} ${s.department ?? ""} ${s.finca ?? ""}`
        .toLocaleLowerCase("es-AR")
        .includes(normalizedSearch),
    );
  }, [stations, normalizedSearch]);

  const matchedPlaces = useMemo(() => {
    if (!normalizedSearch) return [];
    return places
      .filter((p) => p.label.toLocaleLowerCase("es-AR").includes(normalizedSearch))
      .slice(0, 6);
  }, [places, normalizedSearch]);

  const showSearchResults = normalizedSearch.length >= 2;

  return (
    <aside
      className={`viewer-sidebar${isOpen ? " is-open" : ""}`}
      aria-label="Menú de capas y estaciones"
    >
      <div className="viewer-sidebar-head">
        <h2>Capas</h2>
        <button
          type="button"
          className="viewer-icon-btn"
          onClick={onClose}
          aria-label="Contraer panel de capas"
          title="Contraer panel de capas"
        >
          «
        </button>
      </div>

      <div className="viewer-search-box">
        <label htmlFor="viewer-search" className="sr-only">
          Buscar estación o lugar
        </label>
        <input
          id="viewer-search"
          type="search"
          placeholder="Buscar estación o lugar"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {showSearchResults && (
          <div className="viewer-search-results" role="listbox" aria-label="Resultados de búsqueda">
            {matchedStations.slice(0, 6).map((s) => (
              <button
                key={`${s.source_code}:${s.external_code}`}
                type="button"
                className="viewer-search-item"
                onClick={() => {
                  onSelectStation(
                    { source_code: s.source_code, external_code: s.external_code },
                    true,
                  );
                  setSearch("");
                }}
              >
                <span className="viewer-swatch" style={{ background: s.source_color }} aria-hidden="true" />
                <span>
                  <strong>{s.name}</strong>
                  <small>
                    {s.external_code} · {s.source_name}
                    {s.department ? ` · Dpto. ${s.department}` : ""}
                  </small>
                </span>
              </button>
            ))}
            {matchedPlaces.map((p) => (
              <button
                key={`${p.kind}:${p.name}`}
                type="button"
                className="viewer-search-item"
                onClick={() => {
                  onSelectPlace(p.bbox);
                  setSearch("");
                }}
              >
                <span className="viewer-place-badge" aria-hidden="true">
                  ⌖
                </span>
                <span>
                  <strong>{p.label}</strong>
                  <small>{p.kind}</small>
                </span>
              </button>
            ))}
            {matchedStations.length === 0 && matchedPlaces.length === 0 && (
              <p className="viewer-muted-note">Sin coincidencias.</p>
            )}
          </div>
        )}
      </div>

      <div className="viewer-sidebar-scroll">
        {(["estaciones", "limites", "ambiente"] as LayerGroup[]).map((group) => {
          const items = layersByGroup[group];
          if (items.length === 0) return null;
          const expanded = openGroups[group];
          return (
            <section className="viewer-layer-group" key={group}>
              <button
                type="button"
                className="viewer-group-toggle"
                aria-expanded={expanded}
                onClick={() =>
                  setOpenGroups((prev) => ({ ...prev, [group]: !prev[group] }))
                }
              >
                <span>{GROUP_LABELS[group]}</span>
                <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>
              </button>

              {expanded && (
                <ul className="viewer-layer-list">
                  {items.map((layer) => {
                    const checked = visibleLayerIds.has(layer.id);
                    const isMetaOpen = metaLayerId === layer.id;
                    const groupIndex = items.findIndex((x) => x.id === layer.id);
                    return (
                      <li key={layer.id} className="viewer-layer-item">
                        <div className="viewer-layer-row">
                          <label className="viewer-layer-check">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => onToggleLayer(layer.id)}
                            />
                            <span
                              className={
                                layer.group === "estaciones"
                                  ? "viewer-swatch"
                                  : "viewer-swatch-rect"
                              }
                              style={{
                                background:
                                  layer.group === "estaciones"
                                    ? layer.style.color
                                    : layer.style.fill_color ?? "transparent",
                                borderColor: layer.style.color,
                              }}
                              aria-hidden="true"
                            />
                            <span className="viewer-layer-name">
                              {layer.name}
                              {layer.is_provisional && (
                                <span className="viewer-tag-prov">Provisoria</span>
                              )}
                            </span>
                          </label>
                          {layer.feature_count !== null && layer.feature_count !== undefined && (
                            <span className="viewer-layer-count">{layer.feature_count}</span>
                          )}
                        </div>
                        <div className="viewer-layer-actions">
                          <button
                            type="button"
                            onClick={() => setMetaLayerId(isMetaOpen ? null : layer.id)}
                            aria-expanded={isMetaOpen}
                            title="Ver metadatos de la capa"
                          >
                            Info
                          </button>
                          <button
                            type="button"
                            onClick={() => onZoomToLayer(layer)}
                            title="Zoom a la capa"
                          >
                            Zoom
                          </button>
                          {layer.group !== "estaciones" && (
                            <>
                              <button
                                type="button"
                                disabled={groupIndex === 0}
                                onClick={() => onMoveLayer(layer.id, "up")}
                                aria-label={`Subir capa ${layer.name}`}
                                title="Traer adelante"
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                disabled={groupIndex === items.length - 1}
                                onClick={() => onMoveLayer(layer.id, "down")}
                                aria-label={`Bajar capa ${layer.name}`}
                                title="Enviar atrás"
                              >
                                ↓
                              </button>
                            </>
                          )}
                        </div>
                        {isMetaOpen && (
                          <div className="viewer-layer-meta">
                            <p>{layer.description}</p>
                            <p>
                              <strong>Fuente:</strong> {layer.source}
                            </p>
                            {layer.source_date && (
                              <p>
                                <strong>Fecha:</strong> {formatDateAr(layer.source_date)}
                              </p>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}

        <section className="viewer-layer-group">
          <label className="viewer-field-label" htmlFor="viewer-variable-select">
            Variable en el mapa
          </label>
          <select
            id="viewer-variable-select"
            className="viewer-select"
            value={selectedVariable}
            onChange={(e) => onVariableChange(e.target.value)}
            disabled={variables.length === 0}
          >
            {variables.length === 0 && <option value="">Sin variables</option>}
            {variables.map((v) => (
              <option key={v.code} value={v.code}>
                {v.name} ({formatUnitDisplay(v.unit)})
              </option>
            ))}
          </select>
        </section>

        <section className="viewer-layer-group">
          <label className="viewer-field-label" htmlFor="viewer-opacity-range">
            Opacidad de capas ({Math.round(layerOpacity * 100)} %)
          </label>
          <input
            id="viewer-opacity-range"
            type="range"
            className="viewer-range"
            min={0.1}
            max={1}
            step={0.05}
            value={layerOpacity}
            onChange={(e) => onOpacityChange(Number(e.target.value))}
          />
        </section>

        <section className="viewer-layer-group">
          <span className="viewer-field-label">Mapa base</span>
          <div className="viewer-segmented" role="group" aria-label="Mapa base">
            {BASEMAPS.map((b) => (
              <button
                key={b.id}
                type="button"
                className={basemap === b.id ? "is-active" : undefined}
                aria-pressed={basemap === b.id}
                onClick={() => onBasemapChange(b.id)}
              >
                {b.label}
              </button>
            ))}
          </div>
          <p className="viewer-basemap-note">
            {BASEMAPS.find((b) => b.id === basemap)?.licenseNote}
          </p>
        </section>

        <section className="viewer-layer-group">
          <button
            type="button"
            className="viewer-group-toggle"
            aria-expanded={showStationList}
            onClick={() => setShowStationList((prev) => !prev)}
          >
            <span>Lista accesible de estaciones ({matchedStations.length})</span>
            <span aria-hidden="true">{showStationList ? "▾" : "▸"}</span>
          </button>
          {showStationList && (
            <ul className="viewer-station-list" aria-label="Lista de estaciones">
              {matchedStations.map((s) => {
                const isSelected =
                  selectedStation?.source_code === s.source_code &&
                  selectedStation?.external_code === s.external_code;
                return (
                  <li key={`${s.source_code}:${s.external_code}`}>
                    <button
                      type="button"
                      className={`viewer-station-list-btn${isSelected ? " is-selected" : ""}`}
                      onClick={() =>
                        onSelectStation(
                          { source_code: s.source_code, external_code: s.external_code },
                          true,
                        )
                      }
                    >
                      <span
                        className="viewer-swatch"
                        style={{ background: s.source_color }}
                        aria-hidden="true"
                      />
                      <span className="viewer-station-list-text">
                        <strong>
                          {s.name} ({s.external_code})
                        </strong>
                        <small>
                          {s.has_data && s.latest_value !== null && s.latest_value !== undefined
                            ? `${formatNumberAr(s.latest_value)} ${formatUnitDisplay(s.latest_unit ?? "")} · ${formatDateAr(s.latest_date)}`
                            : s.overall_latest_date
                              ? `Último dato: ${formatDateAr(s.overall_latest_date)}`
                              : "Sin datos cargados"}
                        </small>
                      </span>
                    </button>
                  </li>
                );
              })}
              {matchedStations.length === 0 && (
                <li className="viewer-muted-note">No hay estaciones para mostrar.</li>
              )}
            </ul>
          )}
        </section>
      </div>
    </aside>
  );
}
