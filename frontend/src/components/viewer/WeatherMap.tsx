import { useEffect, useMemo, useRef, useState } from "react";
import {
  Map as MapLibreMap,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type GeoJSONSource,
  type MapLayerMouseEvent,
  type MapMouseEvent,
  type RasterTileSource,
  type StyleSpecification,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";

// MapLibre 6 no resuelve el worker dentro del grafo de Vite; sin esta URL el mapa queda en blanco.
setWorkerUrl(maplibreWorkerUrl);
import type {
  GeoJSONFeatureCollection,
  StationFeatureProperties,
  ViewerLayerDefinition,
} from "../../api/viewer";
import { BASEMAPS, type BasemapId, type MeasureMode, type SelectedStationKey } from "./types";
import {
  formatArea,
  formatCoordAr,
  formatDateAr,
  formatDistance,
  formatNumberAr,
  formatShortDateAr,
  formatUnitDisplay,
  polygonAreaSquareMeters,
  polylineLengthMeters,
} from "./geo";

interface WeatherMapProps {
  defaultBbox: [number, number, number, number];
  layers: ViewerLayerDefinition[];
  visibleLayerIds: Set<string>;
  layerOrder: string[];
  layerOpacity: number;
  layerGeoJSON: Record<string, GeoJSONFeatureCollection>;
  stationsGeoJSON?: GeoJSONFeatureCollection<GeoJSON.Point, StationFeatureProperties>;
  selectedStation: SelectedStationKey | null;
  selectedVariableLabel: string;
  basemap: BasemapId;
  isDarkTheme: boolean;
  initialView?: { lng: number; lat: number; zoom: number } | null;
  fitBboxRequest?: { bbox: [number, number, number, number]; nonce: number } | null;
  onSelectStation: (station: SelectedStationKey) => void;
  onViewChange?: (view: { lng: number; lat: number; zoom: number }) => void;
}

const STATIONS_SOURCE_ID = "stations-source";
const MEASURE_SOURCE_ID = "measure-source";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildBasemapStyle(basemapId: BasemapId, isDarkTheme: boolean): StyleSpecification {
  const def = BASEMAPS.find((b) => b.id === basemapId) ?? BASEMAPS[0];
  const tiles = basemapId === "light" && isDarkTheme && def.darkTiles ? def.darkTiles : def.tiles;
  return {
    version: 8,
    sources: {
      basemap: {
        type: "raster",
        tiles,
        tileSize: def.tileSize,
        maxzoom: def.maxzoom,
        attribution: def.attribution,
      },
    },
    layers: [
      {
        id: "basemap-layer",
        type: "raster",
        source: "basemap",
        minzoom: 0,
        maxzoom: 22,
      },
    ],
  };
}

export function WeatherMap({
  defaultBbox,
  layers,
  visibleLayerIds,
  layerOrder,
  layerOpacity,
  layerGeoJSON,
  stationsGeoJSON,
  selectedStation,
  selectedVariableLabel,
  basemap,
  isDarkTheme,
  initialView,
  fitBboxRequest,
  onSelectStation,
  onViewChange,
}: WeatherMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const popupRef = useRef<Popup | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [cursorCoord, setCursorCoord] = useState<{ lat: number; lon: number } | null>(null);
  const [bearing, setBearing] = useState(0);
  const [measureMode, setMeasureMode] = useState<MeasureMode>("none");
  const [measurePoints, setMeasurePoints] = useState<[number, number][]>([]);
  const measureModeRef = useRef<MeasureMode>("none");
  const onSelectStationRef = useRef(onSelectStation);
  const onViewChangeRef = useRef(onViewChange);

  useEffect(() => {
    measureModeRef.current = measureMode;
  }, [measureMode]);
  useEffect(() => {
    onSelectStationRef.current = onSelectStation;
  }, [onSelectStation]);
  useEffect(() => {
    onViewChangeRef.current = onViewChange;
  }, [onViewChange]);

  const basemapDef = useMemo(
    () => BASEMAPS.find((b) => b.id === basemap) ?? BASEMAPS[0],
    [basemap],
  );

  const visibleSources = useMemo(
    () =>
      layers.filter(
        (l) => l.group === "estaciones" && visibleLayerIds.has(l.id) && l.source_code,
      ),
    [layers, visibleLayerIds],
  );

  const filteredStationsFC = useMemo<GeoJSONFeatureCollection<GeoJSON.Point, StationFeatureProperties>>(() => {
    const allowedCodes = new Set(visibleSources.map((l) => l.source_code!));
    const features = (stationsGeoJSON?.features ?? []).filter((f) =>
      allowedCodes.has(f.properties.source_code),
    );
    return { type: "FeatureCollection", features };
  }, [stationsGeoJSON, visibleSources]);

  const activeMeasureText = useMemo(() => {
    if (measureMode === "distance" && measurePoints.length >= 2) {
      return `Distancia: ${formatDistance(polylineLengthMeters(measurePoints))}`;
    }
    if (measureMode === "area" && measurePoints.length >= 3) {
      return `Área: ${formatArea(polygonAreaSquareMeters(measurePoints))}`;
    }
    if (measureMode === "distance") return "Hacé clic en el mapa para marcar puntos (mín. 2).";
    if (measureMode === "area") return "Hacé clic en el mapa para cerrar un polígono (mín. 3).";
    return null;
  }, [measureMode, measurePoints]);

  // Initialize MapLibre once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new MapLibreMap({
      container: containerRef.current,
      style: buildBasemapStyle(basemap, isDarkTheme),
      bounds: initialView
        ? undefined
        : [
            [defaultBbox[0], defaultBbox[1]],
            [defaultBbox[2], defaultBbox[3]],
          ],
      fitBoundsOptions: { padding: 36 },
      center: initialView ? [initialView.lng, initialView.lat] : undefined,
      zoom: initialView ? initialView.zoom : undefined,
      attributionControl: false,
      canvasContextAttributes: { preserveDrawingBuffer: true },
    });

    map.addControl(new ScaleControl({ maxWidth: 120, unit: "metric" }), "bottom-left");
    const popup = new Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 14,
      className: "viewer-map-popup",
    });

    map.on("load", () => {
      map.resize();
      setMapReady(true);
    });
    map.on("mousemove", (event: MapMouseEvent) => {
      setCursorCoord({ lat: event.lngLat.lat, lon: event.lngLat.lng });
    });
    map.on("rotate", () => {
      setBearing(map.getBearing());
    });
    map.on("moveend", () => {
      const c = map.getCenter();
      onViewChangeRef.current?.({
        lng: Number(c.lng.toFixed(4)),
        lat: Number(c.lat.toFixed(4)),
        zoom: Number(map.getZoom().toFixed(2)),
      });
    });
    map.on("click", (event: MapMouseEvent) => {
      if (measureModeRef.current !== "none") {
        setMeasurePoints((prev) => [...prev, [event.lngLat.lng, event.lngLat.lat]]);
      }
    });

    mapRef.current = map;
    popupRef.current = popup;

    return () => {
      popup.remove();
      map.remove();
      mapRef.current = null;
      popupRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Update basemap tile URLs when basemap or dark theme changes without recreating the map
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource("basemap") as RasterTileSource | undefined;
    const tiles =
      basemap === "light" && isDarkTheme && basemapDef.darkTiles
        ? basemapDef.darkTiles
        : basemapDef.tiles;
    if (src && typeof src.setTiles === "function") {
      src.setTiles(tiles);
    }
  }, [basemap, basemapDef, isDarkTheme, mapReady]);

  // Sync vector polygon layers (province, departments, municipalities, subcuencas, areas protegidas)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const polyLayers = layers.filter((l) => l.kind === "geojson_polygon");
    const rank = new Map(layerOrder.map((id, idx) => [id, idx]));
    const sorted = [...polyLayers].sort(
      (a, b) => (rank.get(b.id) ?? b.order) - (rank.get(a.id) ?? a.order),
    );

    const beforeStationLayer = map.getLayer("stations-clusters") ? "stations-clusters" : undefined;

    for (const def of sorted) {
      const fc = layerGeoJSON[def.id];
      if (!fc) continue;
      const srcId = `ref-src-${def.id}`;
      const fillId = `ref-fill-${def.id}`;
      const lineId = `ref-line-${def.id}`;
      const labelId = `ref-label-${def.id}`;
      const isVisible = visibleLayerIds.has(def.id);
      const visibility = isVisible ? "visible" : "none";
      const lineColor =
        isDarkTheme && (def.id === "provincia" || def.id === "departamentos")
          ? def.id === "provincia"
            ? "#83C7D2"
            : "#6F949F"
          : def.style.color;

      const existingSrc = map.getSource(srcId) as GeoJSONSource | undefined;
      if (!existingSrc) {
        map.addSource(srcId, { type: "geojson", data: fc as GeoJSON.FeatureCollection });
      } else {
        existingSrc.setData(fc as GeoJSON.FeatureCollection);
      }

      if (!map.getLayer(fillId)) {
        map.addLayer(
          {
            id: fillId,
            type: "fill",
            source: srcId,
            layout: { visibility },
            paint: {
              "fill-color": def.style.fill_color ?? def.style.color,
              "fill-opacity": (def.style.fill_opacity ?? 0) * layerOpacity,
            },
          },
          beforeStationLayer,
        );
      } else {
        map.setLayoutProperty(fillId, "visibility", visibility);
        map.setPaintProperty(fillId, "fill-opacity", (def.style.fill_opacity ?? 0) * layerOpacity);
      }

      if (!map.getLayer(lineId)) {
        map.addLayer(
          {
            id: lineId,
            type: "line",
            source: srcId,
            layout: { visibility },
            paint: {
              "line-color": lineColor,
              "line-width": def.style.line_width ?? 1.2,
              "line-opacity": layerOpacity,
            },
          },
          beforeStationLayer,
        );
      } else {
        map.setLayoutProperty(lineId, "visibility", visibility);
        map.setPaintProperty(lineId, "line-color", lineColor);
        map.setPaintProperty(lineId, "line-opacity", layerOpacity);
      }

      if (def.id === "departamentos") {
        if (!map.getLayer(labelId)) {
          map.addLayer(
            {
              id: labelId,
              type: "symbol",
              source: srcId,
              layout: {
                visibility,
                "text-field": ["get", "nam"],
                "text-size": 11,
                "text-font": ["Open Sans Regular", "Arial Unicode MS Regular"],
                "text-max-width": 8,
              },
              paint: {
                "text-color": isDarkTheme ? "#CFE2E7" : "#445D66",
                "text-halo-color": isDarkTheme ? "#101A1E" : "#FFFFFF",
                "text-halo-width": 1.2,
                "text-opacity": layerOpacity,
              },
            },
            beforeStationLayer,
          );
        } else {
          map.setLayoutProperty(labelId, "visibility", visibility);
          map.setPaintProperty(labelId, "text-color", isDarkTheme ? "#CFE2E7" : "#445D66");
          map.setPaintProperty(labelId, "text-halo-color", isDarkTheme ? "#101A1E" : "#FFFFFF");
          map.setPaintProperty(labelId, "text-opacity", layerOpacity);
        }
      }
    }
  }, [layerGeoJSON, layerOpacity, layerOrder, layers, mapReady, visibleLayerIds, isDarkTheme]);

  // Sync clustered stations layer
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const existing = map.getSource(STATIONS_SOURCE_ID) as GeoJSONSource | undefined;
    if (!existing) {
      map.addSource(STATIONS_SOURCE_ID, {
        type: "geojson",
        data: filteredStationsFC as GeoJSON.FeatureCollection,
        cluster: true,
        clusterMaxZoom: 11,
        clusterRadius: 38,
      });

      map.addLayer({
        id: "stations-clusters",
        type: "circle",
        source: STATIONS_SOURCE_ID,
        filter: ["has", "point_count"],
        paint: {
          "circle-color": "#0E5566",
          "circle-radius": ["step", ["get", "point_count"], 16, 10, 20, 30, 24],
          "circle-stroke-width": 2.5,
          "circle-stroke-color": "#FFFFFF",
        },
      });

      map.addLayer({
        id: "stations-cluster-count",
        type: "symbol",
        source: STATIONS_SOURCE_ID,
        filter: ["has", "point_count"],
        layout: {
          "text-field": ["get", "point_count_abbreviated"],
          "text-size": 12,
        },
        paint: {
          "text-color": "#FFFFFF",
        },
      });

      map.addLayer({
        id: "stations-selected-ring",
        type: "circle",
        source: STATIONS_SOURCE_ID,
        filter: ["==", ["get", "external_code"], ""],
        paint: {
          "circle-radius": 13,
          "circle-color": "transparent",
          "circle-stroke-width": 3,
          "circle-stroke-color": isDarkTheme ? "#83D5FF" : "#0E5566",
        },
      });

      map.addLayer({
        id: "stations-points",
        type: "circle",
        source: STATIONS_SOURCE_ID,
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-radius": 7.5,
          "circle-color": ["get", "source_color"],
          "circle-stroke-width": 2.2,
          "circle-stroke-color": "#FFFFFF",
        },
      });

      map.on("click", "stations-clusters", async (e: MapLayerMouseEvent) => {
        if (measureModeRef.current !== "none") return;
        const feature = e.features?.[0];
        if (!feature || !feature.geometry || feature.geometry.type !== "Point") return;
        const clusterId = feature.properties?.cluster_id as number;
        const src = map.getSource(STATIONS_SOURCE_ID) as GeoJSONSource;
        const zoom = await src.getClusterExpansionZoom(clusterId);
        map.easeTo({
          center: feature.geometry.coordinates as [number, number],
          zoom,
        });
      });

      map.on("click", "stations-points", (e: MapLayerMouseEvent) => {
        if (measureModeRef.current !== "none") return;
        const feature = e.features?.[0];
        const props = feature?.properties as StationFeatureProperties | undefined;
        if (!props) return;
        onSelectStationRef.current({
          source_code: props.source_code,
          external_code: props.external_code,
        });
      });

      map.on("mouseenter", "stations-clusters", () => {
        map.getCanvas().style.cursor = measureModeRef.current === "none" ? "pointer" : "crosshair";
      });
      map.on("mouseleave", "stations-clusters", () => {
        map.getCanvas().style.cursor = measureModeRef.current === "none" ? "" : "crosshair";
      });

      map.on("mouseenter", "stations-points", (e: MapLayerMouseEvent) => {
        map.getCanvas().style.cursor = measureModeRef.current === "none" ? "pointer" : "crosshair";
        const feature = e.features?.[0];
        if (!feature || feature.geometry.type !== "Point") return;
        const props = feature.properties as unknown as Record<string, unknown>;
        const name = String(props.name ?? "");
        const code = String(props.external_code ?? "");
        const latestVal = props.latest_value;
        const unit = formatUnitDisplay(String(props.latest_unit ?? ""));
        const latestDate = props.latest_date ? String(props.latest_date) : null;
        const overallDate = props.overall_latest_date ? String(props.overall_latest_date) : null;
        const detail =
          latestVal !== null && latestVal !== undefined && latestVal !== "null"
            ? `${formatNumberAr(Number(latestVal))} ${unit} · ${formatShortDateAr(latestDate)}`
            : overallDate
              ? `Último dato: ${formatDateAr(overallDate)}`
              : "Sin datos cargados";
        popupRef.current
          ?.setLngLat(feature.geometry.coordinates as [number, number])
          .setHTML(
            `<div class="vmp-title">${escapeHtml(name)} · ${escapeHtml(code)}</div><div class="vmp-sub">${escapeHtml(detail)}</div>`,
          )
          .addTo(map);
      });

      map.on("mouseleave", "stations-points", () => {
        map.getCanvas().style.cursor = measureModeRef.current === "none" ? "" : "crosshair";
        popupRef.current?.remove();
      });
    } else {
      existing.setData(filteredStationsFC as GeoJSON.FeatureCollection);
    }
  }, [filteredStationsFC, mapReady, isDarkTheme]);

  // Highlight selected station ring
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.getLayer("stations-selected-ring")) return;
    if (selectedStation) {
      map.setFilter("stations-selected-ring", [
        "all",
        ["!", ["has", "point_count"]],
        ["==", ["get", "source_code"], selectedStation.source_code],
        ["==", ["get", "external_code"], selectedStation.external_code],
      ]);
      map.setPaintProperty(
        "stations-selected-ring",
        "circle-stroke-color",
        isDarkTheme ? "#83D5FF" : "#0E5566",
      );
    } else {
      map.setFilter("stations-selected-ring", ["==", ["get", "external_code"], ""]);
    }
  }, [selectedStation, mapReady, isDarkTheme]);

  // Handle fitBboxRequest (zoom to layer / search result / reset view)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !fitBboxRequest) return;
    const [minX, minY, maxX, maxY] = fitBboxRequest.bbox;
    map.fitBounds(
      [
        [minX, minY],
        [maxX, maxY],
      ],
      { padding: 44, duration: 550, maxZoom: 14 },
    );
  }, [fitBboxRequest, mapReady]);

  // Render measurement geometry
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.getCanvas().style.cursor = measureMode === "none" ? "" : "crosshair";

    const features: GeoJSON.Feature[] = measurePoints.map((coord) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: coord },
      properties: {},
    }));
    if (measureMode === "distance" && measurePoints.length >= 2) {
      features.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: measurePoints },
        properties: {},
      });
    } else if (measureMode === "area" && measurePoints.length >= 3) {
      features.push({
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [[...measurePoints, measurePoints[0]]],
        },
        properties: {},
      });
    }
    const fc: GeoJSON.FeatureCollection = { type: "FeatureCollection", features };
    const existing = map.getSource(MEASURE_SOURCE_ID) as GeoJSONSource | undefined;
    if (!existing) {
      map.addSource(MEASURE_SOURCE_ID, { type: "geojson", data: fc });
      map.addLayer({
        id: "measure-fill",
        type: "fill",
        source: MEASURE_SOURCE_ID,
        filter: ["==", ["geometry-type"], "Polygon"],
        paint: { "fill-color": "#0E5566", "fill-opacity": 0.18 },
      });
      map.addLayer({
        id: "measure-line",
        type: "line",
        source: MEASURE_SOURCE_ID,
        filter: ["!=", ["geometry-type"], "Point"],
        paint: { "line-color": "#B4611A", "line-width": 2.5, "line-dasharray": [2, 2] },
      });
      map.addLayer({
        id: "measure-points",
        type: "circle",
        source: MEASURE_SOURCE_ID,
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": 5,
          "circle-color": "#B4611A",
          "circle-stroke-color": "#FFFFFF",
          "circle-stroke-width": 1.5,
        },
      });
    } else {
      existing.setData(fc);
    }
  }, [measureMode, measurePoints, mapReady]);

  function resetProvincialView() {
    mapRef.current?.fitBounds(
      [
        [defaultBbox[0], defaultBbox[1]],
        [defaultBbox[2], defaultBbox[3]],
      ],
      { padding: 36, duration: 500 },
    );
  }

  function exportMapImage() {
    const map = mapRef.current;
    if (!map) return;
    map.once("render", () => {
      try {
        const srcCanvas = map.getCanvas();
        const out = document.createElement("canvas");
        const footerH = 58;
        out.width = srcCanvas.width;
        out.height = srcCanvas.height + footerH;
        const ctx = out.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(srcCanvas, 0, 0);
        ctx.fillStyle = isDarkTheme ? "#0C3440" : "#FFFFFF";
        ctx.fillRect(0, srcCanvas.height, out.width, footerH);
        ctx.strokeStyle = "#C6D2D6";
        ctx.beginPath();
        ctx.moveTo(0, srcCanvas.height);
        ctx.lineTo(out.width, srcCanvas.height);
        ctx.stroke();

        ctx.fillStyle = isDarkTheme ? "#E5EEF0" : "#132A35";
        ctx.font = "600 14px 'IBM Plex Sans', sans-serif";
        const todayStr = new Intl.DateTimeFormat("es-AR").format(new Date());
        ctx.fillText(
          `Visor Climático de Jujuy · Variable: ${selectedVariableLabel || "—"} · ${todayStr}`,
          16,
          srcCanvas.height + 24,
        );
        ctx.fillStyle = isDarkTheme ? "#BFD6DB" : "#5B7079";
        ctx.font = "400 12px 'IBM Plex Sans', sans-serif";
        ctx.fillText(
          `Límites: IDEJuy / DIPEC / INDEC · Base: ${basemapDef.attribution}`,
          16,
          srcCanvas.height + 44,
        );

        const link = document.createElement("a");
        link.download = `visor_climatico_jujuy_${new Date().toISOString().slice(0, 10)}.png`;
        link.href = out.toDataURL("image/png");
        link.click();
      } catch {
        window.alert(
          "No se pudo exportar la imagen directamente debido a restricciones de CORS del mapa base actual. Probá cambiar al mapa base Claro.",
        );
      }
    });
    map.triggerRepaint();
  }

  return (
    <div className="viewer-map-wrap">
      <div ref={containerRef} className="viewer-map-canvas" aria-label="Mapa climático interactivo de Jujuy" />

      <div className="viewer-north-badge" title="Norte geográfico">
        <span style={{ transform: `rotate(${-bearing}deg)`, display: "inline-block" }}>N ↑</span>
      </div>

      <div className="viewer-map-tools" role="toolbar" aria-label="Herramientas del mapa">
        <button type="button" onClick={() => mapRef.current?.zoomIn()} title="Acercar" aria-label="Acercar">
          +
        </button>
        <button type="button" onClick={() => mapRef.current?.zoomOut()} title="Alejar" aria-label="Alejar">
          −
        </button>
        <button
          type="button"
          onClick={resetProvincialView}
          title="Ver toda la provincia"
          aria-label="Volver a la vista provincial"
        >
          ⌂
        </button>
        <button
          type="button"
          className={measureMode === "distance" ? "is-active" : undefined}
          onClick={() => {
            setMeasureMode((m) => (m === "distance" ? "none" : "distance"));
            setMeasurePoints([]);
          }}
          title="Medir distancia"
          aria-label="Medir distancia"
          aria-pressed={measureMode === "distance"}
        >
          ╱
        </button>
        <button
          type="button"
          className={measureMode === "area" ? "is-active" : undefined}
          onClick={() => {
            setMeasureMode((m) => (m === "area" ? "none" : "area"));
            setMeasurePoints([]);
          }}
          title="Medir área"
          aria-label="Medir área"
          aria-pressed={measureMode === "area"}
        >
          ⬠
        </button>
        <button
          type="button"
          onClick={exportMapImage}
          title="Exportar imagen PNG"
          aria-label="Exportar imagen PNG del mapa"
        >
          ⤓
        </button>
      </div>

      {activeMeasureText && (
        <div className="viewer-measure-banner" role="status">
          <span>{activeMeasureText}</span>
          <button
            type="button"
            onClick={() => {
              setMeasureMode("none");
              setMeasurePoints([]);
            }}
          >
            Cerrar
          </button>
        </div>
      )}

      <div className="viewer-legend" aria-label="Leyenda del mapa">
        <strong>Estaciones</strong>
        {visibleSources.map((src) => (
          <div key={src.id} className="viewer-legend-row">
            <span className="viewer-swatch" style={{ background: src.style.color }} aria-hidden="true" />
            <span>{src.name}</span>
          </div>
        ))}
        <div className="viewer-legend-row">
          <span className="viewer-swatch" style={{ background: "#93A4AB" }} aria-hidden="true" />
          <span>Sin datos cargados</span>
        </div>
        {selectedVariableLabel && (
          <div className="viewer-legend-var">Variable: {selectedVariableLabel}</div>
        )}
      </div>

      <div className="viewer-map-attribution">
        {cursorCoord && <span>{formatCoordAr(cursorCoord.lat, cursorCoord.lon)} · </span>}
        <span>Límites: IDEJuy · Base: {basemapDef.attribution}</span>
      </div>
    </div>
  );
}
