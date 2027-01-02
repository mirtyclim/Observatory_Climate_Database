import { useQuery } from "@tanstack/react-query";
import { fetchViewerLayers, fetchViewerSources } from "../api/viewer";
import { formatDateAr } from "../components/viewer/geo";
import { BASEMAPS } from "../components/viewer/types";

export function SourcesPage() {
  const sourcesQuery = useQuery({
    queryKey: ["viewer-sources"],
    queryFn: ({ signal }) => fetchViewerSources(signal),
  });
  const layersQuery = useQuery({
    queryKey: ["viewer-layers"],
    queryFn: ({ signal }) => fetchViewerLayers(signal),
  });

  const geoLayers = (layersQuery.data?.layers ?? []).filter(
    (l) => l.kind === "geojson_polygon",
  );

  return (
    <main className="page-shell info-page">
      <section className="page-heading">
        <div>
          <p className="eyebrow">Trazabilidad y metadatos</p>
          <h1>Fuentes de datos</h1>
          <p>
            Organismos, capas geográficas oficiales y mapas base abiertos
            integrados en la Base de Datos Climática y el Visor de Jujuy.
          </p>
        </div>
      </section>

      <section className="info-card">
        <h2>Fuentes meteorológicas</h2>
        {sourcesQuery.isPending ? (
          <p className="viewer-muted-note">Cargando fuentes…</p>
        ) : sourcesQuery.isError ? (
          <div role="alert" className="error-message">
            <p>No se pudieron cargar las fuentes registradas.</p>
            <button
              type="button"
              className="button button-quiet"
              onClick={() => void sourcesQuery.refetch()}
            >
              Reintentar
            </button>
          </div>
        ) : (
          <div className="info-source-grid">
            {sourcesQuery.data.sources.map((src) => (
              <article key={src.code} className="info-source-item">
                <div className="info-source-head">
                  <h3>{src.name}</h3>
                  <span className="status-label">{src.publication_level}</span>
                </div>
                <dl className="station-info-list">
                  <div>
                    <dt>Estaciones</dt>
                    <dd>
                      {src.station_count} ({src.stations_with_location} con coordenadas
                      {src.provisional_location_count > 0
                        ? `, ${src.provisional_location_count} provisorias`
                        : ""}
                      )
                    </dd>
                  </div>
                  <div>
                    <dt>Observaciones</dt>
                    <dd>{src.observation_count.toLocaleString("es-AR")}</dd>
                  </div>
                  <div>
                    <dt>Cobertura</dt>
                    <dd>
                      {src.first_date && src.last_observation_date
                        ? `${formatDateAr(src.first_date)} – ${formatDateAr(src.last_observation_date)}`
                        : "Sin datos"}
                    </dd>
                  </div>
                </dl>
                {src.variables.length > 0 && (
                  <p className="viewer-muted-note">
                    <strong>Variables:</strong> {src.variables.join(", ")}.
                  </p>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="info-card">
        <h2>Capas geográficas oficiales</h2>
        <div className="info-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Capa</th>
                <th>Grupo</th>
                <th>Elementos</th>
                <th>Fuente oficial</th>
                <th>Fecha</th>
              </tr>
            </thead>
            <tbody>
              {geoLayers.map((layer) => (
                <tr key={layer.id}>
                  <td>
                    <strong>{layer.name}</strong>
                  </td>
                  <td>{layer.group}</td>
                  <td>{layer.feature_count ?? "—"}</td>
                  <td>{layer.source}</td>
                  <td>{formatDateAr(layer.source_date)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="info-card">
        <h2>Mapas base (uso libre / open source)</h2>
        <div className="info-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Mapa base</th>
                <th>Atribución obligatoria</th>
                <th>Licencia / notas</th>
              </tr>
            </thead>
            <tbody>
              {BASEMAPS.map((bm) => (
                <tr key={bm.id}>
                  <td>
                    <strong>{bm.label}</strong>
                  </td>
                  <td>{bm.attribution}</td>
                  <td>{bm.licenseNote}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
