import { useState } from "react";
import type { ObservationFilters } from "../api/filters";
import {
  ApiError,
  downloadObservations,
  type ExportLayout,
  type ExportFormat,
} from "../api/client";

interface DownloadPanelProps {
  filters: ObservationFilters;
  total: number;
  onClose: () => void;
}

const formats: { value: ExportFormat; label: string }[] = [
  { value: "csv", label: "CSV" },
  { value: "xlsx", label: "Excel (.xlsx)" },
  { value: "json", label: "JSON" },
];

export function DownloadPanel({
  filters,
  total,
  onClose,
}: DownloadPanelProps) {
  const [format, setFormat] = useState<ExportFormat>("csv");
  const [layout, setLayout] = useState<ExportLayout>("long");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [downloadedFilename, setDownloadedFilename] = useState("");

  async function prepareDownload() {
    setPending(true);
    setError("");
    setDownloadedFilename("");
    try {
      const file = await downloadObservations(filters, format, layout);
      const url = URL.createObjectURL(file.blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = file.filename;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDownloadedFilename(file.filename);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) {
        setError("La sesión no tiene permiso para descargar estos datos.");
      } else if (cause instanceof ApiError && cause.status === 403) {
        setError("No tenés permiso para descargar estos datos.");
      } else {
        setError(
          cause instanceof Error
            ? cause.message
            : "No se pudo preparar el archivo.",
        );
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="drawer-backdrop" role="presentation" onMouseDown={onClose}>
      <aside
        className="download-panel"
        aria-labelledby="download-title"
        aria-modal="true"
        role="dialog"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="drawer-heading">
          <div>
            <p className="eyebrow">Exportación</p>
            <h2 id="download-title">Descargar datos</h2>
          </div>
          <button
            className="icon-button"
            type="button"
            aria-label="Cerrar panel de descarga"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <p>
          Se exportan <strong>{total.toLocaleString("es-AR")}</strong>{" "}
          observaciones coincidentes con los filtros activos, no solo la página
          visible.
        </p>
        <label>
          Formato
          <select
            value={format}
            onChange={(event) => {
              const selected = formats.find(
                (item) => item.value === event.target.value,
              );
              if (selected) setFormat(selected.value);
            }}
          >
            {formats.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <fieldset className="layout-options">
          <legend>Organización de filas</legend>
          <label>
            <input
              type="radio"
              name="export-layout"
              value="long"
              checked={layout === "long"}
              onChange={() => setLayout("long")}
            />
            Larga — una fila por medición
          </label>
          <label>
            <input
              type="radio"
              name="export-layout"
              value="wide"
              checked={layout === "wide"}
              onChange={() => setLayout("wide")}
            />
            Ancha — una columna por variable
          </label>
        </fieldset>
        <p className="filter-note">
          La exportación respeta los filtros activos e incluye todos los
          resultados. La cantidad indicada es de observaciones; en formato
          ancho pueden agruparse varias observaciones en una fila, conservando
          fuente, estación, fecha, período, unidad y estado por variable.
        </p>
        {error && (
          <div className="error-message" role="alert">
            <p>{error}</p>
            <button className="button button-quiet" onClick={prepareDownload}>
              Reintentar
            </button>
          </div>
        )}
        {downloadedFilename && (
          <p className="download-success" role="status">
            Archivo preparado: <strong>{downloadedFilename}</strong>
          </p>
        )}
        <button
          className="button button-primary download-submit"
          type="button"
          onClick={prepareDownload}
          disabled={pending}
        >
          {pending ? "Preparando archivo…" : "Preparar descarga"}
        </button>
      </aside>
    </div>
  );
}
