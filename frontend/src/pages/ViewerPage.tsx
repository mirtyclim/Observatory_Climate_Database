import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import {
  fetchLayerGeoJSON,
  fetchStationsGeoJSON,
  fetchViewerLayers,
  type GeoJSONFeatureCollection,
  type ViewerLayerDefinition,
} from "../api/viewer";
import { LayerSidebar } from "../components/viewer/LayerSidebar";
import { StationPanel } from "../components/viewer/StationPanel";
import { WeatherMap } from "../components/viewer/WeatherMap";
import { computeFeatureBbox } from "../components/viewer/geo";
import type { BasemapId, SelectedStationKey } from "../components/viewer/types";

function useIsDarkTheme(): boolean {
  const [dark, setDark] = useState(
    () => document.documentElement.dataset.theme === "dark",
  );
  useEffect(() => {
    const observer = new MutationObserver(() => {
      setDark(document.documentElement.dataset.theme === "dark");
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);
  return dark;
}

export function ViewerPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const isDarkTheme = useIsDarkTheme();
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth > 900);
  const [selectedVariable, setSelectedVariable] = useState<string>(
    () => searchParams.get("var") ?? "",
  );
  const [basemap, setBasemap] = useState<BasemapId>(() => {
    const bm = searchParams.get("bm");
    return bm === "satellite" || bm === "relief" ? bm : "light";
  });
  const [layerOpacity, setLayerOpacity] = useState(0.9);
  const [visibleLayerIds, setVisibleLayerIds] = useState<Set<string>>(new Set());
  const [layerOrder, setLayerOrder] = useState<string[]>([]);
  const [initializedLayers, setInitializedLayers] = useState(false);
  const [layerGeoJSON, setLayerGeoJSON] = useState<Record<string, GeoJSONFeatureCollection>>({});
  const [selectedStation, setSelectedStation] = useState<SelectedStationKey | null>(() => {
    const st = searchParams.get("station");
    if (!st) return null;
    const [source_code, external_code] = st.split(":");
    return source_code && external_code ? { source_code, external_code } : null;
  });
  const [fitBboxRequest, setFitBboxRequest] = useState<{
    bbox: [number, number, number, number];
    nonce: number;
  } | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const viewRef = useRef<{ lng: number; lat: number; zoom: number } | null>(null);

  const initialView = useMemo(() => {
    const lat = Number(searchParams.get("lat"));
    const lng = Number(searchParams.get("lng"));
    const zoom = Number(searchParams.get("z"));
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      Number.isFinite(zoom) &&
      zoom > 0
    ) {
      return { lat, lng, zoom };
    }
    return null;
  }, []);

  const layersQuery = useQuery({
    queryKey: ["viewer-layers"],
    queryFn: ({ signal }) => fetchViewerLayers(signal),
    staleTime: 60_000,
  });

  const layersData = layersQuery.data;
  const layers = layersData?.layers ?? [];
  const variables = layersData?.variables ?? [];
  const defaultBbox: [number, number, number, number] =
    layersData?.default_bbox ?? [-67.22, -24.62, -64.15, -21.78];

  // Initialize visible layers, order, and default variable once from API catalog
  useEffect(() => {
    if (!layersData || initializedLayers) return;
    const paramLayers = searchParams.get("layers");
    if (paramLayers) {
      setVisibleLayerIds(new Set(paramLayers.split(",").filter(Boolean)));
    } else {
      setVisibleLayerIds(
        new Set(layersData.layers.filter((l) => l.default_visible).map((l) => l.id)),
      );
    }
    setLayerOrder(layersData.layers.map((l) => l.id));
    if (!selectedVariable && layersData.variables.length > 0) {
      const preferred =
        layersData.variables.find((v) => v.code === "daily_air_temperature_maximum") ??
        layersData.variables[0];
      setSelectedVariable(preferred.code);
    }
    setInitializedLayers(true);
  }, [layersData, initializedLayers, searchParams, selectedVariable]);

  // Fetch polygon GeoJSON layers lazily when visible (and always load departments/municipios for search)
  useEffect(() => {
    const toFetch = layers.filter(
      (l) =>
        l.kind === "geojson_polygon" &&
        !layerGeoJSON[l.id] &&
        (visibleLayerIds.has(l.id) || l.id === "departamentos" || l.id === "municipios"),
    );
    if (toFetch.length === 0) return;

    let cancelled = false;
    for (const layer of toFetch) {
      void fetchLayerGeoJSON(layer.id)
        .then((fc) => {
          if (!cancelled) {
            setLayerGeoJSON((prev) => (prev[layer.id] ? prev : { ...prev, [layer.id]: fc }));
          }
        })
        .catch(() => {
          // silently retry on next toggle if transient
        });
    }
    return () => {
      cancelled = true;
    };
  }, [layers, visibleLayerIds, layerGeoJSON]);

  const stationsQuery = useQuery({
    queryKey: ["viewer-stations-geojson", selectedVariable],
    queryFn: ({ signal }) => fetchStationsGeoJSON(selectedVariable || undefined, signal),
    enabled: Boolean(layersData),
    refetchInterval: 120_000,
  });

  const stationsList = useMemo(
    () => (stationsQuery.data?.features ?? []).map((f) => f.properties),
    [stationsQuery.data],
  );

  const places = useMemo(() => {
    const out: Array<{
      name: string;
      label: string;
      kind: "Departamento" | "Municipio";
      bbox: [number, number, number, number];
    }> = [];
    for (const [id, kind] of [
      ["departamentos", "Departamento"],
      ["municipios", "Municipio"],
    ] as const) {
      const fc = layerGeoJSON[id];
      if (!fc) continue;
      for (const f of fc.features) {
        const name = String(f.properties?.nam ?? f.properties?.fna ?? "");
        const label = String(f.properties?.fna ?? name);
        const bbox = f.geometry ? computeFeatureBbox(f.geometry) : null;
        if (name && bbox) out.push({ name, label, kind, bbox });
      }
    }
    return out;
  }, [layerGeoJSON]);

  // Keep viewer shareable state in URL (scoped strictly to /visor)
  const syncUrl = useCallback(
    (overrideView?: { lng: number; lat: number; zoom: number } | null) => {
      if (!initializedLayers) return;
      const next = new URLSearchParams();
      if (selectedVariable) next.set("var", selectedVariable);
      if (basemap !== "light") next.set("bm", basemap);
      if (visibleLayerIds.size > 0) {
        next.set("layers", [...visibleLayerIds].join(","));
      }
      if (selectedStation) {
        next.set("station", `${selectedStation.source_code}:${selectedStation.external_code}`);
      }
      const v = overrideView ?? viewRef.current;
      if (v) {
        next.set("lat", String(v.lat));
        next.set("lng", String(v.lng));
        next.set("z", String(v.zoom));
      }
      setSearchParams(next, { replace: true });
    },
    [initializedLayers, selectedVariable, basemap, visibleLayerIds, selectedStation, setSearchParams],
  );

  useEffect(() => {
    syncUrl();
  }, [syncUrl]);

  const handleToggleLayer = useCallback((layerId: string) => {
    setVisibleLayerIds((prev) => {
      const next = new Set(prev);
      if (next.has(layerId)) next.delete(layerId);
      else next.add(layerId);
      return next;
    });
  }, []);

  const handleMoveLayer = useCallback(
    (layerId: string, direction: "up" | "down") => {
      setLayerOrder((prev) => {
        const layer = layers.find((l) => l.id === layerId);
        if (!layer) return prev;
        const groupIds = prev.filter(
          (id) => layers.find((l) => l.id === id)?.group === layer.group,
        );
        const gi = groupIds.indexOf(layerId);
        const target = direction === "up" ? gi - 1 : gi + 1;
        if (gi < 0 || target < 0 || target >= groupIds.length) return prev;
        const swapId = groupIds[target];
        const next = [...prev];
        const a = next.indexOf(layerId);
        const b = next.indexOf(swapId);
        next[a] = swapId;
        next[b] = layerId;
        return next;
      });
    },
    [layers],
  );

  const handleZoomToLayer = useCallback((layer: ViewerLayerDefinition) => {
    if (layer.bbox) {
      setFitBboxRequest({ bbox: layer.bbox, nonce: Date.now() });
    }
  }, []);

  const handleSelectStation = useCallback(
    (station: SelectedStationKey, focusMap = false) => {
      setSelectedStation(station);
      if (window.innerWidth <= 900) {
        setSidebarOpen(false);
      }
      if (focusMap) {
        const feat = stationsQuery.data?.features.find(
          (f) =>
            f.properties.source_code === station.source_code &&
            f.properties.external_code === station.external_code,
        );
        if (feat) {
          const [lon, lat] = feat.geometry.coordinates;
          setFitBboxRequest({
            bbox: [lon - 0.04, lat - 0.04, lon + 0.04, lat + 0.04],
            nonce: Date.now(),
          });
        }
      }
    },
    [stationsQuery.data],
  );

  async function handleShare() {
    syncUrl();
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      window.prompt("Copiá el enlace del visor:", url);
    }
  }

  const selectedVarMeta = variables.find((v) => v.code === selectedVariable);
  const selectedVarLabel = selectedVarMeta
    ? `${selectedVarMeta.name} (${selectedVarMeta.unit === "degC" ? "°C" : selectedVarMeta.unit})`
    : "";

  if (layersQuery.isError) {
    return (
      <main className="viewer-error-screen" role="alert">
        <h1>No se pudo cargar el visor</h1>
        <p>{layersQuery.error.message || "Verificá la conexión con la API e intentá nuevamente."}</p>
        <button
          type="button"
          className="button button-primary"
          onClick={() => void layersQuery.refetch()}
        >
          Reintentar
        </button>
      </main>
    );
  }

  return (
    <main
      className={`viewer-shell${sidebarOpen ? " has-sidebar" : ""}${selectedStation ? " has-station" : ""}`}
    >
      {layersData?.publication_notice && (
        <div className="viewer-notice-bar" role="status">
          {layersData.publication_notice}
        </div>
      )}

      <div className="viewer-grid">
        {!sidebarOpen && (
          <button
            type="button"
            className="viewer-sidebar-fab"
            onClick={() => setSidebarOpen(true)}
            aria-label="Abrir panel de capas"
          >
            Capas
          </button>
        )}

        <LayerSidebar
          layers={layers}
          visibleLayerIds={visibleLayerIds}
          layerOrder={layerOrder}
          layerOpacity={layerOpacity}
          variables={variables}
          selectedVariable={selectedVariable}
          basemap={basemap}
          stations={stationsList}
          selectedStation={selectedStation}
          places={places}
          isOpen={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          onToggleLayer={handleToggleLayer}
          onMoveLayer={handleMoveLayer}
          onZoomToLayer={handleZoomToLayer}
          onOpacityChange={setLayerOpacity}
          onVariableChange={setSelectedVariable}
          onBasemapChange={setBasemap}
          onSelectStation={handleSelectStation}
          onSelectPlace={(bbox) => setFitBboxRequest({ bbox, nonce: Date.now() })}
        />

        <section className="viewer-map-section" aria-label="Mapa de Jujuy">
          <WeatherMap
            defaultBbox={defaultBbox}
            layers={layers}
            visibleLayerIds={visibleLayerIds}
            layerOrder={layerOrder}
            layerOpacity={layerOpacity}
            layerGeoJSON={layerGeoJSON}
            stationsGeoJSON={stationsQuery.data}
            selectedStation={selectedStation}
            selectedVariableLabel={selectedVarLabel}
            basemap={basemap}
            isDarkTheme={isDarkTheme}
            initialView={initialView}
            fitBboxRequest={fitBboxRequest}
            onSelectStation={(st) => handleSelectStation(st, false)}
            onViewChange={(view) => {
              viewRef.current = view;
            }}
          />
          {stationsQuery.isError && (
            <div className="viewer-map-toast" role="alert">
              No se pudieron cargar las estaciones.{" "}
              <button type="button" onClick={() => void stationsQuery.refetch()}>
                Reintentar
              </button>
            </div>
          )}
        </section>

        {selectedStation && (
          <StationPanel
            station={selectedStation}
            variables={variables}
            onClose={() => setSelectedStation(null)}
            onShare={() => void handleShare()}
            shareCopied={shareCopied}
          />
        )}
      </div>
    </main>
  );
}
