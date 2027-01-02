export type BasemapId = "light" | "satellite" | "relief";

export type MeasureMode = "none" | "distance" | "area";

export interface SelectedStationKey {
  source_code: string;
  external_code: string;
}

export interface BasemapDefinition {
  id: BasemapId;
  label: string;
  tiles: string[];
  darkTiles?: string[];
  tileSize: number;
  maxzoom: number;
  attribution: string;
  licenseNote: string;
}

export const BASEMAPS: BasemapDefinition[] = [
  {
    id: "light",
    label: "Claro",
    tiles: [
      "https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png",
      "https://b.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png",
      "https://c.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png",
    ],
    darkTiles: [
      "https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png",
      "https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png",
      "https://c.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png",
    ],
    tileSize: 256,
    maxzoom: 19,
    attribution: "© OpenStreetMap contributors · © CARTO",
    licenseNote: "ODbL (OSM) / CC BY (CARTO). Adaptado automáticamente a modo claro/oscuro.",
  },
  {
    id: "satellite",
    label: "Satélite",
    tiles: [
      "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg",
    ],
    tileSize: 256,
    maxzoom: 14,
    attribution: "Sentinel-2 cloudless – https://s2maps.eu by EOX IT Services GmbH (Copernicus 2024)",
    licenseNote: "CC BY 4.0 — uso institucional libre con atribución obligatoria.",
  },
  {
    id: "relief",
    label: "Relieve",
    tiles: [
      "https://a.tile.opentopomap.org/{z}/{x}/{y}.png",
      "https://b.tile.opentopomap.org/{z}/{x}/{y}.png",
      "https://c.tile.opentopomap.org/{z}/{x}/{y}.png",
    ],
    tileSize: 256,
    maxzoom: 17,
    attribution: "Datos: © OpenStreetMap, SRTM | Estilo: © OpenTopoMap (CC-BY-SA)",
    licenseNote: "CC-BY-SA 3.0 — relieve topográfico abierto con atribución.",
  },
];

export const MONTH_LABELS_SHORT = ["E", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

export const MONTH_LABELS_FULL = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];
