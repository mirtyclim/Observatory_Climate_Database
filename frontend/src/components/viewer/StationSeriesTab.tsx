import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchObservations } from "../../api/client";
import { encodeStationIdentity } from "../../api/filters";
import type { ViewerVariableOption } from "../../api/viewer";
import { formatDateAr, formatNumberAr, formatUnitDisplay } from "./geo";

interface StationSeriesTabProps {
  sourceCode: string;
  externalCode: string;
  variables: ViewerVariableOption[];
}

export function StationSeriesTab({
  sourceCode,
  externalCode,
  variables,
}: StationSeriesTabProps) {
  const defaultVar =
    variables.find((v) => v.code === "daily_air_temperature_maximum")?.code ??
    variables[0]?.code ??
    "";
  const [variableCode, setVariableCode] = useState(defaultVar);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const stationKey = useMemo(
    () => encodeStationIdentity({ source_code: sourceCode, site_code: externalCode }),
    [sourceCode, externalCode],
  );

  const seriesQuery = useQuery({
    queryKey: ["station-series", sourceCode, externalCode, variableCode, startDate, endDate],
    queryFn: ({ signal }) =>
      fetchObservations(
        {
          stations: [stationKey],
          variables: variableCode ? [variableCode] : undefined,
          start_date: startDate || undefined,
          end_date: endDate || undefined,
          date_order: "asc",
          limit: 500,
          offset: 0,
        },
        signal,
      ),
    enabled: Boolean(variableCode),
  });

  const selectedVarMeta = variables.find((v) => v.code === variableCode);
  const points = (seriesQuery.data?.items ?? []).filter((item) => item.value !== null);
  const isRain = selectedVarMeta?.physical_dimension === "precipitation";
  const strokeColor = isRain ? "#2764B0" : "#B4611A";

  const chart = useMemo(() => {
    if (points.length === 0) return null;
    const width = 384;
    const height = 190;
    const padL = 36;
    const padR = 14;
    const padT = 16;
    const padB = 26;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const vals = points.map((p) => p.value as number);
    const rawMin = isRain ? 0 : Math.min(...vals);
    const rawMax = Math.max(...vals);
    const min = Math.floor(rawMin);
    const max = rawMax === rawMin ? rawMin + 1 : Math.ceil(rawMax);
    const range = max - min;

    const x = (i: number) =>
      points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
    const y = (v: number) => padT + plotH - ((v - min) / range) * plotH;

    return { width, height, padL, padR, padT, padB, plotW, plotH, min, max, x, y };
  }, [points, isRain]);

  return (
    <div className="series-module">
      <div className="series-filters">
        <label>
          Variable
          <select value={variableCode} onChange={(e) => setVariableCode(e.target.value)}>
            {variables.map((v) => (
              <option key={v.code} value={v.code}>
                {v.name} ({formatUnitDisplay(v.unit)})
              </option>
            ))}
          </select>
        </label>
        <div className="series-dates">
          <label>
            Desde
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label>
            Hasta
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </label>
        </div>
      </div>

      {seriesQuery.isPending ? (
        <div className="viewer-inline-state">Cargando serie…</div>
      ) : seriesQuery.isError ? (
        <div className="viewer-inline-state is-error" role="alert">
          <p>No se pudo cargar la serie de observaciones.</p>
          <button
            type="button"
            className="button button-quiet"
            onClick={() => void seriesQuery.refetch()}
          >
            Reintentar
          </button>
        </div>
      ) : points.length === 0 ? (
        <div className="viewer-inline-state">
          No hay valores medidos para los filtros seleccionados.
        </div>
      ) : (
        <>
          {chart && (
            <svg
              viewBox={`0 0 ${chart.width} ${chart.height}`}
              className="series-svg"
              role="img"
              aria-label={`Serie de ${selectedVarMeta?.name ?? variableCode}`}
            >
              <line
                x1={chart.padL}
                x2={chart.width - chart.padR}
                y1={chart.padT}
                y2={chart.padT}
                className="cg-grid"
              />
              <line
                x1={chart.padL}
                x2={chart.width - chart.padR}
                y1={chart.padT + chart.plotH}
                y2={chart.padT + chart.plotH}
                className="cg-grid"
              />
              <text x={chart.padL - 5} y={chart.padT + 4} textAnchor="end" className="cg-month">
                {formatNumberAr(chart.max, 0)}
              </text>
              <text
                x={chart.padL - 5}
                y={chart.padT + chart.plotH + 3}
                textAnchor="end"
                className="cg-month"
              >
                {formatNumberAr(chart.min, 0)}
              </text>
              {isRain ? (
                points.map((p, i) => {
                  const barW = Math.max(2, Math.min(12, chart.plotW / Math.max(points.length, 1) - 1));
                  const top = chart.y(p.value as number);
                  const h = chart.padT + chart.plotH - top;
                  return (
                    <rect
                      key={p.id}
                      x={chart.x(i) - barW / 2}
                      y={top}
                      width={barW}
                      height={Math.max(1, h)}
                      fill="#7FAAD8"
                    >
                      <title>{`${formatDateAr(p.observation_date)}: ${formatNumberAr(p.value)} ${formatUnitDisplay(p.unit)}`}</title>
                    </rect>
                  );
                })
              ) : (
                <>
                  <polyline
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={2}
                    points={points
                      .map((p, i) => `${chart.x(i).toFixed(1)},${chart.y(p.value as number).toFixed(1)}`)
                      .join(" ")}
                  />
                  {points.length <= 60 &&
                    points.map((p, i) => (
                      <circle key={p.id} cx={chart.x(i)} cy={chart.y(p.value as number)} r={2.5} fill={strokeColor}>
                        <title>{`${formatDateAr(p.observation_date)}: ${formatNumberAr(p.value)} ${formatUnitDisplay(p.unit)}`}</title>
                      </circle>
                    ))}
                </>
              )}
              <text x={chart.padL} y={chart.height - 6} className="cg-month">
                {formatDateAr(points[0].observation_date)}
              </text>
              <text
                x={chart.width - chart.padR}
                y={chart.height - 6}
                textAnchor="end"
                className="cg-month"
              >
                {formatDateAr(points[points.length - 1].observation_date)}
              </text>
            </svg>
          )}
          <p className="viewer-muted-note">
            Mostrando {points.length} valores medidos
            {seriesQuery.data && seriesQuery.data.total > 500
              ? ` (primeros 500 de ${seriesQuery.data.total.toLocaleString("es-AR")})`
              : ""}
            .
          </p>
        </>
      )}
    </div>
  );
}
