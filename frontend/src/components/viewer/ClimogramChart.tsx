import { useState } from "react";
import type { ClimogramResponse } from "../../api/viewer";
import { MONTH_LABELS_FULL, MONTH_LABELS_SHORT } from "./types";
import { formatDateAr, formatNumberAr } from "./geo";

interface ClimogramChartProps {
  climogram?: ClimogramResponse;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  selectedYear: number | undefined;
  includeDubious: boolean;
  onYearChange: (year: number) => void;
  onIncludeDubiousChange: (value: boolean) => void;
  onRetry: () => void;
}

export function ClimogramChart({
  climogram,
  isLoading,
  isError,
  errorMessage,
  selectedYear,
  includeDubious,
  onYearChange,
  onIncludeDubiousChange,
  onRetry,
}: ClimogramChartProps) {
  const [showTable, setShowTable] = useState(false);

  if (isLoading) {
    return (
      <div className="viewer-inline-state" aria-live="polite">
        Calculando climograma desde la base…
      </div>
    );
  }

  if (isError) {
    return (
      <div className="viewer-inline-state is-error" role="alert">
        <p>{errorMessage || "No se pudo calcular el climograma."}</p>
        <button type="button" className="button button-quiet" onClick={onRetry}>
          Reintentar
        </button>
      </div>
    );
  }

  if (!climogram) return null;

  if (!climogram.available) {
    return (
      <div className="viewer-inline-state">
        <h4>Climograma no disponible</h4>
        <p>
          Falta información obligatoria:{" "}
          <strong>{climogram.missing_requirements.join(" y ")}</strong>.
        </p>
        <p className="viewer-muted-note">{climogram.note}</p>
      </div>
    );
  }

  const months = climogram.months;
  const maxPrecip = Math.max(
    50,
    ...months.map((m) => m.precipitation_mm ?? 0),
  );
  const precipCeil = Math.ceil(maxPrecip / 50) * 50;
  const tempValues = months.flatMap((m) => [m.tmax_mean_c, m.tmin_mean_c]).filter(
    (v): v is number => v !== null,
  );
  const minTemp = tempValues.length ? Math.min(0, Math.floor(Math.min(...tempValues) / 5) * 5) : 0;
  const maxTemp = tempValues.length ? Math.max(30, Math.ceil(Math.max(...tempValues) / 5) * 5) : 40;
  const tempRange = Math.max(10, maxTemp - minTemp);

  const width = 384;
  const height = 225;
  const padL = 34;
  const padR = 34;
  const padT = 22;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const colW = plotW / 12;

  const yTemp = (val: number) => padT + plotH - ((val - minTemp) / tempRange) * plotH;
  const xCenter = (index: number) => padL + colW * index + colW / 2;

  const buildSegments = (getter: (m: (typeof months)[number]) => number | null) => {
    const segments: string[] = [];
    let current: string[] = [];
    months.forEach((m, i) => {
      const val = getter(m);
      if (val === null) {
        if (current.length > 0) {
          segments.push(current.join(" "));
          current = [];
        }
      } else {
        current.push(`${xCenter(i).toFixed(1)},${yTemp(val).toFixed(1)}`);
      }
    });
    if (current.length > 0) segments.push(current.join(" "));
    return segments;
  };

  const tmaxSegments = buildSegments((m) => m.tmax_mean_c);
  const tminSegments = buildSegments((m) => m.tmin_mean_c);
  const allInsufficient = months.every(
    (m) => m.precipitation_mm === null && m.tmax_mean_c === null && m.tmin_mean_c === null,
  );
  const tickCount = 4;

  return (
    <div className="climogram-module">
      <div className="climogram-header">
        <div>
          <h3>Año observado {climogram.year}</h3>
          {climogram.last_observation_date && (
            <small className="viewer-muted-note">
              Último dato: {formatDateAr(climogram.last_observation_date)}
            </small>
          )}
        </div>
        <label className="climogram-year-select">
          <span className="sr-only">Seleccionar año</span>
          <select
            value={selectedYear ?? climogram.year ?? ""}
            onChange={(e) => onYearChange(Number(e.target.value))}
          >
            {climogram.available_years.map((y) => (
              <option key={y} value={y}>
                Año: {y}
              </option>
            ))}
          </select>
        </label>
      </div>

      {allInsufficient ? (
        <div className="viewer-inline-state climogram-warning">
          <h4>Datos insuficientes en {climogram.year}</h4>
          <p>
            Ningún mes alcanza el umbral mínimo de cobertura (
            {formatNumberAr(climogram.min_coverage_pct, 0)} % de días válidos).
            Los meses incompletos no se grafican como cero para evitar
            interpretaciones engañosas.
          </p>
        </div>
      ) : (
        <div className="climogram-svg-wrap">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={`Climograma observado del año ${climogram.year} para ${climogram.station_name}`}
          >
            <defs>
              <pattern
                id="partial-hatch"
                width="6"
                height="6"
                patternTransform="rotate(45 0 0)"
                patternUnits="userSpaceOnUse"
              >
                <rect width="6" height="6" fill="#7FAAD8" fillOpacity="0.45" />
                <line x1="0" y1="0" x2="0" y2="6" stroke="#2764B0" strokeWidth="1.5" />
              </pattern>
            </defs>

            <text x="6" y="14" className="cg-axis-rain">
              mm
            </text>
            <text x={width - 28} y="14" className="cg-axis-temp">
              °C
            </text>

            {Array.from({ length: tickCount + 1 }, (_, idx) => {
              const frac = idx / tickCount;
              const y = padT + plotH - frac * plotH;
              const pTick = Math.round(frac * precipCeil);
              const tTick = Math.round(minTemp + frac * tempRange);
              return (
                <g key={idx}>
                  <line x1={padL} x2={width - padR} y1={y} y2={y} className="cg-grid" />
                  <text x={padL - 5} y={y + 3.5} textAnchor="end" className="cg-axis-rain">
                    {pTick}
                  </text>
                  <text x={width - padR + 5} y={y + 3.5} className="cg-axis-temp">
                    {tTick}
                  </text>
                </g>
              );
            })}

            {months.map((m, i) => {
              const barW = Math.max(10, colW - 8);
              const x = padL + colW * i + (colW - barW) / 2;
              const hasRain = m.precipitation_mm !== null;
              const barH = hasRain ? (m.precipitation_mm! / precipCeil) * plotH : 0;
              const barY = padT + plotH - barH;
              return (
                <g key={m.month}>
                  {hasRain ? (
                    <rect
                      x={x}
                      y={barY}
                      width={barW}
                      height={barH}
                      rx={2}
                      fill={m.precipitation_status === "partial" ? "url(#partial-hatch)" : "#7FAAD8"}
                    >
                      <title>
                        {`${MONTH_LABELS_FULL[i]}: ${formatNumberAr(m.precipitation_mm)} mm (${m.precipitation_valid_days}/${m.days_in_month} días${m.is_current_month ? ", mes en curso" : ""})`}
                      </title>
                    </rect>
                  ) : (
                    <text
                      x={xCenter(i)}
                      y={padT + plotH - 6}
                      textAnchor="middle"
                      className="cg-insufficient"
                    >
                      s/d
                    </text>
                  )}
                  <text x={xCenter(i)} y={padT + plotH + 15} textAnchor="middle" className="cg-month">
                    {MONTH_LABELS_SHORT[i]}
                  </text>
                </g>
              );
            })}

            {tmaxSegments.map((pts, idx) => (
              <polyline key={`tx-${idx}`} fill="none" stroke="#B4611A" strokeWidth={2.4} points={pts} />
            ))}
            {tminSegments.map((pts, idx) => (
              <polyline key={`tn-${idx}`} fill="none" stroke="#E09A52" strokeWidth={2.4} points={pts} />
            ))}

            {months.map((m, i) => (
              <g key={`dots-${m.month}`}>
                {m.tmax_mean_c !== null && (
                  <circle cx={xCenter(i)} cy={yTemp(m.tmax_mean_c)} r={3} fill="#B4611A">
                    <title>{`${MONTH_LABELS_FULL[i]} Tmáx media: ${formatNumberAr(m.tmax_mean_c)} °C (${m.tmax_valid_days}/${m.days_in_month} días)`}</title>
                  </circle>
                )}
                {m.tmin_mean_c !== null && (
                  <circle cx={xCenter(i)} cy={yTemp(m.tmin_mean_c)} r={3} fill="#E09A52">
                    <title>{`${MONTH_LABELS_FULL[i]} Tmín media: ${formatNumberAr(m.tmin_mean_c)} °C (${m.tmin_valid_days}/${m.days_in_month} días)`}</title>
                  </circle>
                )}
              </g>
            ))}
          </svg>
          <div className="climogram-legend">
            <span>
              <i style={{ background: "#7FAAD8" }} /> Precipitación
            </span>
            <span>
              <i style={{ background: "#B4611A" }} /> Media Tmáx diaria
            </span>
            <span>
              <i style={{ background: "#E09A52" }} /> Media Tmín diaria
            </span>
            <span className="viewer-muted-note">s/d = datos insuficientes</span>
          </div>
        </div>
      )}

      <div className="viewer-stats-grid">
        <div>
          <small>
            Lluvia anual{climogram.annual_precipitation_is_partial ? " (parcial)" : ""}
          </small>
          <strong className="stat-rain">
            {climogram.annual_precipitation_mm !== null
              ? `${formatNumberAr(climogram.annual_precipitation_mm)} mm`
              : "—"}
          </strong>
        </div>
        <div>
          <small>Mes más lluvioso</small>
          <strong>
            {climogram.rainiest_month
              ? MONTH_LABELS_FULL[climogram.rainiest_month - 1]
              : "—"}
          </strong>
        </div>
        <div>
          <small>Cobertura anual</small>
          <strong>
            {climogram.annual_coverage_pct !== null
              ? `${formatNumberAr(climogram.annual_coverage_pct, 0)} %`
              : "—"}
          </strong>
        </div>
      </div>

      <div className="climogram-controls">
        <label className="climogram-checkbox">
          <input
            type="checkbox"
            checked={includeDubious}
            onChange={(e) => onIncludeDubiousChange(e.target.checked)}
          />
          Incluir valores dudosos
        </label>
        <button
          type="button"
          className="button button-quiet btn-compact"
          onClick={() => setShowTable((prev) => !prev)}
        >
          {showTable ? "Ocultar tabla" : "Ver detalle mensual"}
        </button>
      </div>

      {showTable && (
        <div className="climogram-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Mes</th>
                <th>Lluvia</th>
                <th>Tmáx</th>
                <th>Tmín</th>
                <th>Días vál.</th>
              </tr>
            </thead>
            <tbody>
              {months.map((m, i) => (
                <tr key={m.month}>
                  <td>
                    {MONTH_LABELS_FULL[i]}
                    {m.is_current_month ? " (en curso)" : ""}
                  </td>
                  <td>
                    {m.precipitation_mm !== null
                      ? `${formatNumberAr(m.precipitation_mm)} mm`
                      : "Datos insuf."}
                  </td>
                  <td>
                    {m.tmax_mean_c !== null
                      ? `${formatNumberAr(m.tmax_mean_c)} °C`
                      : "Datos insuf."}
                  </td>
                  <td>
                    {m.tmin_mean_c !== null
                      ? `${formatNumberAr(m.tmin_mean_c)} °C`
                      : "Datos insuf."}
                  </td>
                  <td>
                    {m.precipitation_valid_days}/{m.days_in_month} (
                    {formatNumberAr(m.precipitation_coverage_pct, 0)} %)
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="viewer-muted-note climogram-disclaimer">{climogram.note}</p>
    </div>
  );
}
