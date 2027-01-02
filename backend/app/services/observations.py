import csv
from dataclasses import dataclass
from datetime import date
from io import BytesIO, StringIO
import json
from typing import Literal

from openpyxl import Workbook
from sqlalchemy.orm import Session

from app.repositories.observations import (
    ObservationQueryFilters,
    ObservationRow,
    count_public_observations,
    list_public_observations,
)
from app.schemas.observations import ObservationResponse


@dataclass(frozen=True)
class ObservationFilters:
    source_codes: tuple[str, ...] = ()
    site_code: str | None = None
    station_keys: tuple[tuple[str, str], ...] = ()
    variable_codes: tuple[str, ...] = ()
    observation_date: date | None = None
    start_date: date | None = None
    end_date: date | None = None


class InvalidObservationFilters(ValueError):
    pass


class InvalidObservationLayout(ValueError):
    pass


@dataclass
class _WideRow:
    source: str
    site_name: str
    finca: str
    sector: str
    observation_date: date
    observation_year: int
    observation_month: int
    period_kind: str
    values: dict[str, float | None]
    units: dict[str, str]
    statuses: dict[str, str]


def _validate_filters(filters: ObservationFilters) -> None:
    if filters.observation_date and (filters.start_date or filters.end_date):
        raise InvalidObservationFilters(
            "Use date o el rango start_date/end_date, pero no ambos."
        )
    if filters.start_date and filters.end_date and filters.start_date > filters.end_date:
        raise InvalidObservationFilters("start_date no puede ser posterior a end_date.")


def _repository_filters(filters: ObservationFilters) -> ObservationQueryFilters:
    return {
        "source_codes": filters.source_codes,
        "site_code": filters.site_code,
        "station_keys": filters.station_keys,
        "variable_codes": filters.variable_codes,
        "observation_date": filters.observation_date,
        "start_date": filters.start_date,
        "end_date": filters.end_date,
    }


def _to_response(row: ObservationRow) -> ObservationResponse:
    observation, source, variable, document = row
    if observation.observation_date is None:
        raise RuntimeError("La consulta pública devolvió una observación sin fecha.")
    if observation.observation_year is None or observation.observation_month is None:
        raise RuntimeError(
            "La consulta pública devolvió una observación sin año o mes calculado."
        )
    return ObservationResponse(
        id=observation.id,
        source_code=source.code,
        source_name=source.name,
        source_site_code=observation.source_site_code,
        source_site_name=observation.source_site_name,
        source_context=observation.source_context,
        period_kind=observation.period_kind,
        period_label=observation.period_label,
        variable_code=variable.code,
        variable_name=variable.name,
        observation_date=observation.observation_date,
        observation_year=observation.observation_year,
        observation_month=observation.observation_month,
        value=float(observation.value) if observation.value is not None else None,
        value_status=observation.value_status,
        unit=variable.canonical_unit,
        source_document=document.original_filename,
    )


def list_observations(
    session: Session,
    filters: ObservationFilters,
    *,
    limit: int,
    offset: int,
    date_order: Literal["asc", "desc"] = "desc",
) -> tuple[list[ObservationResponse], int]:
    _validate_filters(filters)
    query_filters = _repository_filters(filters)
    rows = list_public_observations(
        session,
        **query_filters,
        limit=limit,
        offset=offset,
        date_order=date_order,
    )
    total = count_public_observations(session, **query_filters)
    return [_to_response(row) for row in rows], total


def _all_filtered_observations(
    session: Session,
    filters: ObservationFilters,
) -> list[ObservationResponse]:
    _validate_filters(filters)
    rows = list_public_observations(
        session,
        **_repository_filters(filters),
    )
    return [_to_response(row) for row in rows]


def _safe_text(value: str | None) -> str:
    if value is None:
        return ""
    if value.lstrip(" \t\r\n").startswith(("=", "+", "-", "@")):
        return "'" + value
    return value


def _export_headers() -> list[str]:
    return [
        "date",
        "observation_year",
        "observation_month",
        "period_kind",
        "source",
        "site_name",
        "finca",
        "sector",
        "variable",
        "value",
        "unit",
        "value_status",
    ]


def _export_row(item: ObservationResponse) -> list[str | date | int | float | None]:
    return [
        item.observation_date,
        item.observation_year,
        item.observation_month,
        _safe_text(item.period_kind),
        _safe_text(item.source_code),
        _safe_text(item.source_site_name),
        _safe_text(item.source_context.get("Finca")),
        _safe_text(item.source_context.get("Sector")),
        _safe_text(item.variable_code),
        item.value,
        _safe_text(item.unit),
        _safe_text(item.value_status),
    ]


def _wide_export_rows(
    items: list[ObservationResponse],
) -> tuple[list[str], list[_WideRow]]:
    variable_units: dict[str, str] = {}
    grouped: dict[tuple[object, ...], _WideRow] = {}
    for item in items:
        existing_unit = variable_units.setdefault(item.variable_code, item.unit)
        if existing_unit != item.unit:
            raise InvalidObservationLayout(
                f"La variable {item.variable_code} tiene más de una unidad."
            )
        group_key = (
            item.source_code,
            item.source_site_code,
            item.source_site_name,
            tuple(sorted(item.source_context.items())),
            item.observation_date,
            item.period_kind,
            item.period_label,
        )
        row = grouped.get(group_key)
        if row is None:
            row = _WideRow(
                source=item.source_code,
                site_name=item.source_site_name or "",
                finca=item.source_context.get("Finca") or "",
                sector=item.source_context.get("Sector") or "",
                observation_date=item.observation_date,
                observation_year=item.observation_year,
                observation_month=item.observation_month,
                period_kind=item.period_kind,
                values={},
                units={},
                statuses={},
            )
            grouped[group_key] = row
        if item.variable_code in row.values:
            raise InvalidObservationLayout(
                "No se puede agrupar en formato ancho: hay más de una observación "
                f"para la variable {item.variable_code} en la misma fuente, "
                "estación, fecha y período."
            )
        row.values[item.variable_code] = item.value
        row.units[item.variable_code] = item.unit
        row.statuses[item.variable_code] = item.value_status

    variable_codes = sorted(variable_units)
    return variable_codes, list(grouped.values())


def _wide_headers(
    variable_codes: list[str],
    rows: list[_WideRow],
) -> list[str]:
    units: dict[str, str] = {}
    for row in rows:
        units.update(row.units)
    headers = _export_headers()[:8]
    for code in variable_codes:
        headers.extend((f"{code} [{units[code]}]", f"{code}__value_status"))
    return headers


def _wide_row_values(
    row: _WideRow,
    variable_codes: list[str],
) -> list[str | date | int | float | None]:
    values: list[str | date | int | float | None] = [
        row.observation_date,
        row.observation_year,
        row.observation_month,
        _safe_text(row.period_kind),
        _safe_text(row.source),
        _safe_text(row.site_name),
        _safe_text(row.finca),
        _safe_text(row.sector),
    ]
    for code in variable_codes:
        values.append(row.values.get(code))
        values.append(_safe_text(row.statuses.get(code)))
    return values


def _wide_json_rows(rows: list[_WideRow]) -> list[dict[str, object]]:
    return [
        {
            "date": row.observation_date.isoformat(),
            "observation_year": row.observation_year,
            "observation_month": row.observation_month,
            "period_kind": row.period_kind,
            "source": row.source,
            "site_name": row.site_name,
            "finca": row.finca,
            "sector": row.sector,
            "values": row.values,
            "units": row.units,
            "value_status": row.statuses,
        }
        for row in rows
    ]


def export_observations_json(
    session: Session,
    filters: ObservationFilters,
    layout: Literal["long", "wide"] = "long",
) -> str:
    items = _all_filtered_observations(session, filters)
    if layout == "wide":
        _, rows = _wide_export_rows(items)
        return json.dumps(
            _wide_json_rows(rows),
            ensure_ascii=False,
            indent=2,
        )
    excluded_fields = {
        "id",
        "source_name",
        "source_site_code",
        "period_label",
        "source_document",
    }
    data = []
    for item in items:
        exported = item.model_dump(mode="json", exclude=excluded_fields)
        exported["source_context"].pop("UE", None)
        exported["source_context"].pop("Casilla", None)
        data.append(exported)
    return json.dumps(
        data,
        ensure_ascii=False,
        indent=2,
    )


def export_observations_csv(
    session: Session,
    filters: ObservationFilters,
    layout: Literal["long", "wide"] = "long",
) -> str:
    items = _all_filtered_observations(session, filters)
    output = StringIO()
    writer = csv.writer(output)
    if layout == "wide":
        variable_codes, rows = _wide_export_rows(items)
        writer.writerow(_wide_headers(variable_codes, rows))
        for row in rows:
            writer.writerow(_wide_row_values(row, variable_codes))
    else:
        writer.writerow(_export_headers())
        for item in items:
            writer.writerow(_export_row(item))
    return "\ufeff" + output.getvalue()


def export_observations_xlsx(
    session: Session,
    filters: ObservationFilters,
    layout: Literal["long", "wide"] = "long",
) -> bytes:
    items = _all_filtered_observations(session, filters)
    workbook = Workbook()
    worksheet = workbook.active
    worksheet.title = "Observaciones"
    if layout == "wide":
        variable_codes, rows = _wide_export_rows(items)
        worksheet.append(_wide_headers(variable_codes, rows))
        for row in rows:
            worksheet.append(_wide_row_values(row, variable_codes))
    else:
        worksheet.append(_export_headers())
        for item in items:
            worksheet.append(_export_row(item))

    worksheet.freeze_panes = "A2"
    worksheet.auto_filter.ref = worksheet.dimensions
    for column, width in {
        "A": 14,
        "B": 18,
        "C": 20,
        "D": 16,
        "E": 16,
        "F": 28,
        "G": 22,
        "H": 24,
        "I": 36,
        "J": 14,
        "K": 12,
        "L": 16,
    }.items():
        worksheet.column_dimensions[column].width = width
    if layout == "wide":
        for column_index in range(9, worksheet.max_column + 1):
            worksheet.column_dimensions[
                worksheet.cell(row=1, column=column_index).column_letter
            ].width = 28

    output = BytesIO()
    workbook.save(output)
    return output.getvalue()
