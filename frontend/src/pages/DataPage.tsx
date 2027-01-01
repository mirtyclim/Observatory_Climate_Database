import { useEffect, useMemo, useState } from "react";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type VisibilityState,
} from "@tanstack/react-table";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import {
  ApiError,
  fetchObservationCatalogs,
  fetchObservations,
  type Observation,
} from "../api/client";
import {
  filtersToSearchParams,
  readDateOrder,
  readFilters,
  type ObservationFilters,
} from "../api/filters";
import { DownloadPanel } from "../components/DownloadPanel";
import { FilterPanel } from "../components/FilterPanel";

const PAGE_SIZE = 50;

function displayDate(value: string): string {
  const [year, month, day] = value.split("-");
  return `${day}/${month}/${year}`;
}

function displayValue(value: number | null): string {
  return value === null
    ? "—"
    : new Intl.NumberFormat("es-AR", { maximumFractionDigits: 4 }).format(value);
}

function filterLabel(key: keyof ObservationFilters, value: string): string {
  const labels: Record<keyof ObservationFilters, string> = {
    source: "Fuente",
    site_code: "Estación",
    variable: "Variable",
    date: "Fecha",
    start_date: "Desde",
    end_date: "Hasta",
  };
  return `${labels[key]}: ${value}`;
}

function permissionMessage(error: unknown): string | undefined {
  if (error instanceof ApiError && error.status === 401) {
    return "La API solicita una sesión, pero el frontend todavía no tiene un flujo de autenticación configurado.";
  }
  if (error instanceof ApiError && error.status === 403) {
    return "No tenés permiso para consultar estos datos.";
  }
  return undefined;
}

export function DataPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [showDownload, setShowDownload] = useState(false);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [catalogNotice, setCatalogNotice] = useState("");
  const [linkCopied, setLinkCopied] = useState(false);
  const filters = useMemo(
    () => readFilters(searchParams.toString()),
    [searchParams],
  );
  const dateOrder = useMemo(
    () => readDateOrder(searchParams.toString()),
    [searchParams],
  );
  const requestedLimit = Number(searchParams.get("limit"));
  const requestedOffset = Number(searchParams.get("offset"));
  const limit =
    Number.isInteger(requestedLimit) && requestedLimit >= 1 && requestedLimit <= 10000
      ? requestedLimit
      : PAGE_SIZE;
  const offset =
    Number.isInteger(requestedOffset) && requestedOffset >= 0
      ? requestedOffset
      : 0;

  const catalogsQuery = useQuery({
    queryKey: ["observation-catalogs"],
    queryFn: ({ signal }) => fetchObservationCatalogs(signal),
  });
  const observationsQuery = useQuery({
    queryKey: ["observations", filters, dateOrder, limit, offset],
    queryFn: ({ signal }) =>
      fetchObservations({ ...filters, date_order: dateOrder, limit, offset }, signal),
  });

  useEffect(() => {
    const requestedVariable = filters.variable;
    const availableVariables = catalogsQuery.data?.variables.filter(
      (variable) =>
        !filters.source || variable.source_code === filters.source,
    );
    if (!requestedVariable || !availableVariables) return;
    if (availableVariables.some((item) => item.code === requestedVariable)) {
      return;
    }

    const normalized = requestedVariable.toLocaleLowerCase("es-AR");
    const matches = availableVariables.filter(
      (item) =>
        item.code.toLocaleLowerCase("es-AR") === normalized ||
        item.name.toLocaleLowerCase("es-AR").includes(normalized) ||
        item.code.toLocaleLowerCase("es-AR").includes(normalized),
    );
    const next = { ...filters };
    if (matches.length === 1) {
      next.variable = matches[0].code;
      setCatalogNotice(
        "Se actualizó el filtro de variable al código canónico disponible.",
      );
    } else {
      delete next.variable;
      setCatalogNotice(
        "El filtro de variable de este enlace ya no es válido. Elegí una variable del catálogo.",
      );
    }
    setSearchParams(filtersToSearchParams(next, undefined, dateOrder));
  }, [catalogsQuery.data, dateOrder, filters, setSearchParams]);
  const items = observationsQuery.data?.items ?? [];
  const total = observationsQuery.data?.total ?? 0;

  const contextColumns = useMemo(() => {
    const keys = new Set<string>();
    for (const item of items) {
      for (const [key, value] of Object.entries(item.source_context)) {
        if (value !== null && value !== "") keys.add(key);
      }
    }
    return [...keys];
  }, [items]);

  const columns = useMemo<ColumnDef<Observation>[]>(
    () => [
      {
        accessorKey: "source_code",
        header: "Fuente",
        cell: (context) => (
          <span className="source-cell">
            {String(context.getValue())}
          </span>
        ),
      },
      {
        accessorKey: "source_site_name",
        header: "Estación",
        cell: ({ row }) => (
          <div>
            <strong>{row.original.source_site_name || "—"}</strong>
            {row.original.source_site_code && (
              <span className="secondary-cell">
                Código: {row.original.source_site_code}
              </span>
            )}
          </div>
        ),
      },
      ...contextColumns.map<ColumnDef<Observation>>((key) => ({
        id: `context-${key}`,
        header: key,
        accessorFn: (row) => row.source_context[key] ?? null,
        cell: ({ getValue }) => String(getValue() ?? "—"),
      })),
      {
        accessorKey: "observation_date",
        header: "Fecha",
        cell: ({ getValue }) => displayDate(String(getValue())),
      },
      {
        accessorKey: "period_kind",
        header: "Período",
        cell: ({ getValue }) =>
          getValue() === "reported_month" ? "Mes informado" : "Diario",
      },
      {
        accessorKey: "variable_name",
        header: "Variable",
        cell: ({ row }) => (
          <div>
            <strong>{row.original.variable_name}</strong>
            <span className="secondary-cell">{row.original.variable_code}</span>
          </div>
        ),
      },
      {
        accessorKey: "value",
        header: "Valor",
        cell: ({ row }) => (
          <span className="numeric-cell">{displayValue(row.original.value)}</span>
        ),
      },
      {
        accessorKey: "unit",
        header: "Unidad",
      },
      {
        accessorKey: "value_status",
        header: "Estado",
        cell: ({ getValue }) => (
          <span className="status-label">{String(getValue())}</span>
        ),
      },
      {
        accessorKey: "source_document",
        header: "Documento de origen",
        cell: ({ getValue }) => (
          <span className="document-cell" title={String(getValue())}>
            {String(getValue()) || "—"}
          </span>
        ),
      },
    ],
    [contextColumns, dateOrder, filters, limit, setSearchParams],
  );

  const table = useReactTable({
    data: items,
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    manualPagination: true,
    pageCount: Math.ceil(total / limit),
    state: {
      pagination: { pageIndex: Math.floor(offset / limit), pageSize: limit },
      columnVisibility,
    },
    onColumnVisibilityChange: setColumnVisibility,
  });

  function applyFilters(next: ObservationFilters) {
    setCatalogNotice("");
    setSearchParams(filtersToSearchParams(next, undefined, dateOrder));
  }

  function changePage(pageIndex: number) {
    const next = filtersToSearchParams(filters, {
      limit,
      offset: Math.max(0, pageIndex * limit),
    }, dateOrder);
    setSearchParams(next);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      setLinkCopied(false);
      window.prompt("Copiá el enlace de consulta:", window.location.href);
    }
  }

  const accessMessage = permissionMessage(observationsQuery.error);

  return (
    <main className="page-shell">
      <section className="page-heading">
        <div>
          <p className="eyebrow">Consulta de datos</p>
          <h1>Observaciones meteorológicas</h1>
          <p>
            Consultá los registros normalizados disponibles en la base de datos
            climática de Jujuy.
          </p>
        </div>
        <div className="heading-actions">
          <button className="button button-quiet" onClick={copyLink}>
            {linkCopied ? "Enlace copiado" : "Copiar enlace"}
          </button>
          <button
            className="button button-primary"
            onClick={() => setShowDownload(true)}
            disabled={observationsQuery.isPending || total === 0}
          >
            Descargar
          </button>
        </div>
      </section>

      <div className="data-layout">
        <FilterPanel
          filters={filters}
          catalogs={catalogsQuery.data}
          catalogsLoading={catalogsQuery.isPending}
          catalogsError={
            catalogsQuery.isError ? catalogsQuery.error.message : undefined
          }
          onRetryCatalogs={() => void catalogsQuery.refetch()}
          onApply={applyFilters}
          onClear={() => applyFilters({})}
        />

        <section className="results-section" aria-labelledby="results-title">
        {catalogNotice && (
          <p className="catalog-notice" role="status">
            {catalogNotice}
          </p>
        )}
        <div className="results-heading">
          <div>
            <h2 id="results-title">Resultados</h2>
            <p className="result-count" aria-live="polite">
              {observationsQuery.isPending
                ? "Cargando registros…"
                : observationsQuery.isError
                  ? "Total no disponible"
                  : `${total.toLocaleString("es-AR")} registros`}
            </p>
          </div>
          <div className="active-filters" aria-label="Filtros activos">
            {Object.entries(filters).map(([key, value]) => (
              <button
                className="filter-chip"
                key={key}
                type="button"
                onClick={() => {
                  const next = { ...filters };
                  delete next[key as keyof ObservationFilters];
                  applyFilters(next);
                }}
                aria-label={`Quitar filtro ${filterLabel(key as keyof ObservationFilters, value)}`}
              >
                {filterLabel(key as keyof ObservationFilters, value)} <span>×</span>
              </button>
            ))}
          </div>
          <details className="column-menu">
            <summary>Columnas</summary>
            <div className="column-menu-options">
              {table.getAllLeafColumns().map((column) => (
                <label key={column.id}>
                  <input
                    type="checkbox"
                    checked={column.getIsVisible()}
                    disabled={column.id === "source_code"}
                    onChange={column.getToggleVisibilityHandler()}
                  />
                  {String(column.columnDef.header ?? column.id)}
                </label>
              ))}
            </div>
          </details>
        </div>

        {observationsQuery.isPending ? (
          <div className="table-skeleton" aria-label="Cargando observaciones">
            <div />
            <div />
            <div />
            <div />
          </div>
        ) : observationsQuery.isError ? (
          <div className="error-state" role="alert">
            <h3>{accessMessage ? "Acceso restringido" : "No se pudo conectar"}</h3>
            <p>
              {accessMessage ??
                "No se pudieron obtener los registros. Verificá la conexión con la API e intentá nuevamente."}
            </p>
            <button
              className="button button-primary"
              onClick={() => void observationsQuery.refetch()}
            >
              Reintentar
            </button>
          </div>
        ) : total === 0 ? (
          <div className="empty-state">
            <h3>No hay observaciones para estos filtros</h3>
            <p>Probá quitar filtros para consultar otros registros.</p>
            <button className="button button-primary" onClick={() => applyFilters({})}>
              Limpiar filtros
            </button>
          </div>
        ) : (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  {table.getHeaderGroups().map((group) => (
                    <tr key={group.id}>
                      {group.headers.map((header) => (
                        <th
                          key={header.id}
                          className={header.column.id === "value" ? "numeric" : undefined}
                          aria-sort={
                            header.column.id === "observation_date"
                              ? dateOrder === "asc"
                                ? "ascending"
                                : "descending"
                              : undefined
                          }
                          scope="col"
                        >
                          {header.isPlaceholder
                            ? null
                            : header.column.id === "observation_date"
                              ? (
                                <button
                                  className="table-sort-button"
                                  type="button"
                                  aria-label={`Ordenar por fecha ${
                                    dateOrder === "desc"
                                      ? "ascendente"
                                      : "descendente"
                                  }`}
                                  onClick={() => {
                                    const nextOrder =
                                      dateOrder === "desc" ? "asc" : "desc";
                                    setSearchParams(
                                      filtersToSearchParams(
                                        filters,
                                        { limit, offset: 0 },
                                        nextOrder,
                                      ),
                                    );
                                  }}
                                >
                                  Fecha{" "}
                                  <span aria-hidden="true">
                                    {dateOrder === "desc" ? "↓" : "↑"}
                                  </span>
                                </button>
                              )
                              : flexRender(
                                  header.column.columnDef.header,
                                  header.getContext(),
                                )}
                        </th>
                      ))}
                    </tr>
                  ))}
                </thead>
                <tbody>
                  {table.getRowModel().rows.map((row) => (
                    <tr key={row.id}>
                      {row.getVisibleCells().map((cell) => (
                        <td
                          key={cell.id}
                          className={cell.column.id === "value" ? "numeric" : undefined}
                        >
                          {flexRender(
                            cell.column.columnDef.cell,
                            cell.getContext(),
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pagination">
              <span>
                Página {Math.floor(offset / limit) + 1} de{" "}
                {Math.max(1, Math.ceil(total / limit))}
              </span>
              <div>
                <button
                  className="button button-quiet"
                  onClick={() => changePage(Math.floor(offset / limit) - 1)}
                  disabled={offset === 0}
                >
                  Anterior
                </button>
                <button
                  className="button button-quiet"
                  onClick={() => changePage(Math.floor(offset / limit) + 1)}
                  disabled={offset + limit >= total}
                >
                  Siguiente
                </button>
              </div>
            </div>
          </>
        )}
        </section>
      </div>
      {showDownload && (
        <DownloadPanel
          filters={filters}
          total={total}
          onClose={() => setShowDownload(false)}
        />
      )}
    </main>
  );
}
