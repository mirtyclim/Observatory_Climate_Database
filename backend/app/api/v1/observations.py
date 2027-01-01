from datetime import date
import re
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.repositories.observations import (
    list_public_sources,
    list_public_stations,
    list_public_variables,
)
from app.schemas.catalogs import (
    ObservationCatalogsResponse,
    SourceOption,
    StationOption,
    VariableOption,
)
from app.schemas.observations import ObservationResponse
from app.services.observations import (
    InvalidObservationFilters,
    InvalidObservationLayout,
    ObservationFilters,
    export_observations_csv,
    export_observations_json,
    export_observations_xlsx,
    list_observations as query_observations,
)

router = APIRouter()
XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

SourceFilter = Annotated[
    str | None,
    Query(description="Código de la fuente. Texto, por ejemplo: ledesma."),
]
SiteCodeFilter = Annotated[
    str | None,
    Query(
        description=(
            "Código del sitio tal como lo informa la fuente. Texto, por ejemplo: 1101."
        )
    ),
]
VariableFilter = Annotated[
    str | None,
    Query(
        description=(
            "Código canónico exacto seleccionado del catálogo de variables. "
            "Texto, por ejemplo: daily_air_temperature_minimum."
        )
    ),
]
ExportLayout = Annotated[
    Literal["long", "wide"],
    Query(
        description=(
            "Organización de las filas: 'long' genera una fila por observación; "
            "'wide' agrupa por fuente, estación, fecha y período, con una columna "
            "por variable. Valor predeterminado: long."
        )
    ),
]
DateOrderFilter = Annotated[
    Literal["asc", "desc"],
    Query(
        description=(
            "Orden cronológico de los resultados por fecha: 'asc' (más antiguas "
            "primero) o 'desc' (más recientes primero). Predeterminado: desc."
        )
    ),
]
ExactDateFilter = Annotated[
    date | None,
    Query(
        description=(
            "Fecha exacta en formato ISO AAAA-MM-DD, por ejemplo: 2026-05-24. "
            "No combinar con start_date ni end_date."
        )
    ),
]
StartDateFilter = Annotated[
    date | None,
    Query(
        description=(
            "Inicio inclusivo del rango en formato ISO AAAA-MM-DD, "
            "por ejemplo: 2026-05-01."
        )
    ),
]
EndDateFilter = Annotated[
    date | None,
    Query(
        description=(
            "Fin inclusivo del rango en formato ISO AAAA-MM-DD, "
            "por ejemplo: 2026-05-31."
        )
    ),
]


def _filters(
    source: str | None,
    site_code: str | None,
    variable: str | None,
    observation_date: date | None,
    start_date: date | None,
    end_date: date | None,
) -> ObservationFilters:
    return ObservationFilters(
        source_code=source,
        site_code=site_code,
        variable_code=variable,
        observation_date=observation_date,
        start_date=start_date,
        end_date=end_date,
    )


def _validate_filter_error(error: InvalidObservationFilters) -> HTTPException:
    return HTTPException(status_code=422, detail=str(error))


def _download_filename(
    filters: ObservationFilters,
    extension: str,
    layout: Literal["long", "wide"] = "long",
) -> str:
    parts = ["observaciones"]
    for label, value in (
        ("fuente", filters.source_code),
        ("sitio", filters.site_code),
        ("variable", filters.variable_code),
    ):
        if value:
            safe_value = re.sub(r"[^A-Za-z0-9_-]+", "_", value).strip("_-")
            if safe_value:
                parts.append(f"{label}_{safe_value[:48]}")

    if filters.observation_date:
        parts.append(filters.observation_date.isoformat())
    elif filters.start_date or filters.end_date:
        start = filters.start_date.isoformat() if filters.start_date else "inicio"
        end = filters.end_date.isoformat() if filters.end_date else "fin"
        parts.append(f"desde_{start}_hasta_{end}")

    if len(parts) == 1:
        parts.append("todas")
    if layout == "wide":
        parts.append("ancho")
    filename = "_".join(parts)
    return f'attachment; filename="{filename}.{extension}"'


@router.get("/catalogs", response_model=ObservationCatalogsResponse)
def list_observation_catalogs(
    session: Session = Depends(get_db),
) -> ObservationCatalogsResponse:
    return ObservationCatalogsResponse(
        sources=[
            SourceOption(code=code, name=name)
            for code, name in list_public_sources(session)
        ],
        stations=[
            StationOption(
                source_code=source_code,
                site_code=site_code,
                site_name=site_name,
            )
            for source_code, site_code, site_name in list_public_stations(session)
        ],
        variables=[
            VariableOption(
                source_code=source_code,
                code=code,
                name=name,
                unit=unit,
            )
            for source_code, code, name, unit in list_public_variables(session)
        ],
    )


@router.get("/export.csv")
def download_observations_csv(
    source: SourceFilter = None,
    site_code: SiteCodeFilter = None,
    variable: VariableFilter = None,
    date: ExactDateFilter = None,
    start_date: StartDateFilter = None,
    end_date: EndDateFilter = None,
    layout: ExportLayout = "long",
    session: Session = Depends(get_db),
) -> Response:
    filters = _filters(source, site_code, variable, date, start_date, end_date)
    try:
        content = export_observations_csv(session, filters, layout)
    except InvalidObservationFilters as error:
        raise _validate_filter_error(error) from error
    except InvalidObservationLayout as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    return Response(
        content=content,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": _download_filename(filters, "csv", layout)},
    )


@router.get("/export.json")
def download_observations_json(
    source: SourceFilter = None,
    site_code: SiteCodeFilter = None,
    variable: VariableFilter = None,
    date: ExactDateFilter = None,
    start_date: StartDateFilter = None,
    end_date: EndDateFilter = None,
    layout: ExportLayout = "long",
    session: Session = Depends(get_db),
) -> Response:
    filters = _filters(source, site_code, variable, date, start_date, end_date)
    try:
        content = export_observations_json(session, filters, layout)
    except InvalidObservationFilters as error:
        raise _validate_filter_error(error) from error
    except InvalidObservationLayout as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    return Response(
        content=content,
        media_type="application/json",
        headers={"Content-Disposition": _download_filename(filters, "json", layout)},
    )


@router.get("/export.xlsx")
def download_observations_xlsx(
    source: SourceFilter = None,
    site_code: SiteCodeFilter = None,
    variable: VariableFilter = None,
    date: ExactDateFilter = None,
    start_date: StartDateFilter = None,
    end_date: EndDateFilter = None,
    layout: ExportLayout = "long",
    session: Session = Depends(get_db),
) -> Response:
    filters = _filters(source, site_code, variable, date, start_date, end_date)
    try:
        content = export_observations_xlsx(session, filters, layout)
    except InvalidObservationFilters as error:
        raise _validate_filter_error(error) from error
    except InvalidObservationLayout as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    return Response(
        content=content,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": _download_filename(filters, "xlsx", layout)},
    )


@router.get("", response_model=list[ObservationResponse])
def list_observations(
    response: Response,
    source: SourceFilter = None,
    site_code: SiteCodeFilter = None,
    variable: VariableFilter = None,
    date: ExactDateFilter = None,
    start_date: StartDateFilter = None,
    end_date: EndDateFilter = None,
    date_order: DateOrderFilter = "desc",
    limit: Annotated[
        int,
        Query(
            ge=1,
            le=10000,
            description=(
                "Cantidad máxima de resultados por página. Entero entre 1 y 10000. "
                "Valor predeterminado: 1000."
            ),
        ),
    ] = 1000,
    offset: Annotated[
        int,
        Query(
            ge=0,
            description=(
                "Cantidad de resultados a omitir antes de devolver la página. "
                "Entero mayor o igual a 0; predeterminado: 0."
            ),
        ),
    ] = 0,
    session: Session = Depends(get_db),
) -> list[ObservationResponse]:
    try:
        items, total = query_observations(
            session,
            _filters(
                source,
                site_code,
                variable,
                date,
                start_date,
                end_date,
            ),
            limit=limit,
            offset=offset,
            date_order=date_order,
        )
    except InvalidObservationFilters as error:
        raise _validate_filter_error(error) from error
    response.headers["X-Total-Count"] = str(total)
    return items
