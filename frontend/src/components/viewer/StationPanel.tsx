import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  fetchStationClimogram,
  fetchStationSummary,
  type ViewerVariableOption,
} from "../../api/viewer";
import { encodeStationIdentity } from "../../api/filters";
import { DownloadPanel } from "../DownloadPanel";
import { ClimogramChart } from "./ClimogramChart";
import { StationSeriesTab } from "./StationSeriesTab";
import { formatCoordAr, formatDateAr, formatNumberAr, formatUnitDisplay } from "./geo";
import type { SelectedStationKey } from "./types";

interface StationPanelProps {
  station: SelectedStationKey;
  variables: ViewerVariableOption[];
  onClose: () => void;
  onShare: () => void;
  shareCopied: boolean;
}

type PanelTab = "climogram" | "series" | "info";

export function StationPanel({
  station,
  variables,
  onClose,
  onShare,
  shareCopied,
}: StationPanelProps) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<PanelTab>("climogram");
  const [selectedYear, setSelectedYear] = useState<number | undefined>(undefined);
  const [includeDubious, setIncludeDubious] = useState(false);
  const [showDownload, setShowDownload] = useState(false);

  // Reset year when switching stations
  useEffect(() => {
    setSelectedYear(undefined);
    setShowDownload(false);
  }, [station.source_code, station.external_code]);

  const summaryQuery = useQuery({
    queryKey: ["station-summary", station.source_code, station.external_code],
    queryFn: ({ signal }) =>
      fetchStationSummary(station.source_code, station.external_code, signal),
    refetchInterval: 60_000,
    refetchOnMount: "always",
  });

  const summary = summaryQuery.data;
  const effectiveYear = selectedYear ?? summary?.available_years[0];

  const climogramQuery = useQuery({
    queryKey: [
      "station-climogram",
      station.source_code,
      station.external_code,
      effectiveYear,
      includeDubious,
    ],
    queryFn: ({ signal }) =>
      fetchStationClimogram(
        station.source_code,
        station.external_code,
        { year: effectiveYear, includeDubious },
        signal,
      ),
    enabled: Boolean(summary?.has_climogram) && tab === "climogram",
    refetchInterval: 60_000,
    refetchOnMount: "always",
  });

  const dailyHighlights = (summary?.latest_values ?? [])
    .filter((lv) => lv.period_kind === "daily")
    .slice(0, 3);

  function openInDatabase() {
    const encoded = encodeStationIdentity({
      source_code: station.source_code,
      site_code: station.external_code,
    });
    navigate("/", {
      state: {
        initialFilters: {
          sources: [station.source_code],
          stations: [encoded],
        },
        autoSearch: true,
      },
    });
  }

  return (
    <aside className="station-panel" aria-label="Ficha de estación">
      <div className="station-panel-head">
        <div>
          <h2>{summary?.name ?? `Estación ${station.external_code}`}</h2>
          <p className="station-subtitle">
            Estación {station.external_code} · {summary?.source_name ?? station.source_code}
            {summary?.department ? ` · Dpto. ${summary.department}` : ""}
          </p>
        </div>
        <button
          type="button"
          className="viewer-icon-btn"
          onClick={onClose}
          aria-label="Cerrar ficha de estación"
        >
          ×
        </button>
      </div>

      {summaryQuery.isPending ? (
        <div className="viewer-inline-state">Cargando ficha de estación…</div>
      ) : summaryQuery.isError ? (
        <div className="viewer-inline-state is-error" role="alert">
          <p>{summaryQuery.error.message || "No se pudo cargar la estación."}</p>
          <button
            type="button"
            className="button button-quiet"
            onClick={() => void summaryQuery.refetch()}
          >
            Reintentar
          </button>
        </div>
      ) : summary ? (
        <div className="station-panel-scroll">
          <div className="station-badges">
            <span className="station-badge-date">
              {summary.latest_date
                ? `Último dato: ${formatDateAr(summary.latest_date)}`
                : "Sin datos cargados"}
            </span>
            {summary.location_status === "provisional" && (
              <span className="station-badge-prov">Ubicación provisoria</span>
            )}
          </div>

          {dailyHighlights.length > 0 && (
            <div className="viewer-stats-grid">
              {dailyHighlights.map((lv) => {
                const isRain = lv.physical_dimension === "precipitation";
                return (
                  <div key={lv.variable_code}>
                    <small>{lv.variable_name.replace(/ diaria$/i, "")}</small>
                    <strong className={isRain ? "stat-rain" : "stat-temp"}>
                      {formatNumberAr(lv.value)} {formatUnitDisplay(lv.unit)}
                    </strong>
                    <small className="stat-date">{formatDateAr(lv.observation_date)}</small>
                  </div>
                );
              })}
            </div>
          )}

          <div className="station-tabs" role="tablist" aria-label="Secciones de la ficha">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "climogram"}
              className={tab === "climogram" ? "is-active" : undefined}
              onClick={() => setTab("climogram")}
            >
              Climograma
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "series"}
              className={tab === "series" ? "is-active" : undefined}
              onClick={() => setTab("series")}
            >
              Serie
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "info"}
              className={tab === "info" ? "is-active" : undefined}
              onClick={() => setTab("info")}
            >
              Información
            </button>
          </div>

          <div className="station-tab-body" role="tabpanel">
            {tab === "climogram" && (
              summary.has_climogram ? (
                <ClimogramChart
                  climogram={climogramQuery.data}
                  isLoading={climogramQuery.isPending}
                  isError={climogramQuery.isError}
                  errorMessage={climogramQuery.error?.message}
                  selectedYear={effectiveYear}
                  includeDubious={includeDubious}
                  onYearChange={setSelectedYear}
                  onIncludeDubiousChange={setIncludeDubious}
                  onRetry={() => void climogramQuery.refetch()}
                />
              ) : (
                <div className="viewer-inline-state">
                  <h4>Climograma no disponible</h4>
                  <p>{summary.climogram_missing_reason || "No hay datos suficientes para graficar."}</p>
                </div>
              )
            )}

            {tab === "series" && (
              <StationSeriesTab
                sourceCode={summary.source_code}
                externalCode={summary.external_code}
                variables={variables}
              />
            )}

            {tab === "info" && (
              <dl className="station-info-list">
                <div>
                  <dt>Código</dt>
                  <dd>{summary.external_code}</dd>
                </div>
                <div>
                  <dt>Fuente</dt>
                  <dd>{summary.source_name}</dd>
                </div>
                {summary.department && (
                  <div>
                    <dt>Departamento</dt>
                    <dd>{summary.department}</dd>
                  </div>
                )}
                {summary.municipality && (
                  <div>
                    <dt>Municipio / CM</dt>
                    <dd>{summary.municipality}</dd>
                  </div>
                )}
                {summary.finca && (
                  <div>
                    <dt>Finca</dt>
                    <dd>{summary.finca}</dd>
                  </div>
                )}
                {summary.sector && (
                  <div>
                    <dt>Sector</dt>
                    <dd>{summary.sector}</dd>
                  </div>
                )}
                {summary.ue && (
                  <div>
                    <dt>UE</dt>
                    <dd>{summary.ue}</dd>
                  </div>
                )}
                {summary.latitude !== null &&
                  summary.latitude !== undefined &&
                  summary.longitude !== null &&
                  summary.longitude !== undefined && (
                    <div>
                      <dt>Coordenadas (WGS 84)</dt>
                      <dd>
                        {formatCoordAr(summary.latitude, summary.longitude)}
                        {summary.location_status === "provisional" && " (provisoria)"}
                      </dd>
                    </div>
                  )}
                {summary.elevation_m !== null && summary.elevation_m !== undefined && (
                  <div>
                    <dt>Altura</dt>
                    <dd>{formatNumberAr(summary.elevation_m, 0)} m s. n. m.</dd>
                  </div>
                )}
                {summary.installed_at && (
                  <div>
                    <dt>Instalación</dt>
                    <dd>{formatDateAr(summary.installed_at)}</dd>
                  </div>
                )}
                <div>
                  <dt>Período con datos</dt>
                  <dd>
                    {summary.first_date && summary.latest_date
                      ? `${formatDateAr(summary.first_date)} – ${formatDateAr(summary.latest_date)}`
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt>Registros normalizados</dt>
                  <dd>{summary.observation_count.toLocaleString("es-AR")}</dd>
                </div>
                <div>
                  <dt>Días con registros</dt>
                  <dd>
                    {summary.distinct_days.toLocaleString("es-AR")}
                    {summary.coverage_pct !== null && summary.coverage_pct !== undefined
                      ? ` (${formatNumberAr(summary.coverage_pct, 1)} % del período)`
                      : ""}
                  </dd>
                </div>
                {summary.location_source && (
                  <div>
                    <dt>Origen de coordenadas</dt>
                    <dd>{summary.location_source}</dd>
                  </div>
                )}
              </dl>
            )}
          </div>

          <div className="station-actions">
            <button type="button" className="button button-primary" onClick={openInDatabase}>
              Ver en base de datos
            </button>
            <button
              type="button"
              className="button button-quiet"
              disabled={summary.observation_count === 0}
              onClick={() => setShowDownload(true)}
            >
              Descargar
            </button>
            <button type="button" className="button button-quiet" onClick={onShare}>
              {shareCopied ? "Enlace copiado" : "Compartir"}
            </button>
          </div>
        </div>
      ) : null}

      {showDownload && summary && (
        <DownloadPanel
          filters={{
            sources: [summary.source_code],
            stations: [
              encodeStationIdentity({
                source_code: summary.source_code,
                site_code: summary.external_code,
              }),
            ],
          }}
          total={summary.observation_count}
          onClose={() => setShowDownload(false)}
        />
      )}
    </aside>
  );
}
