import csv
from datetime import date
from io import BytesIO, StringIO
import json
from unittest.mock import Mock
from uuid import uuid4

from openpyxl import load_workbook
import pytest
from sqlalchemy.dialects import postgresql

from app.api.v1.observations import _download_filename
from app.repositories.observations import (
    count_public_observations,
    list_public_observations,
)
from app.schemas.observations import ObservationResponse
from app.services import observations as observation_service
from app.services.observations import (
    InvalidObservationFilters,
    InvalidObservationLayout,
    ObservationFilters,
    _safe_text,
)


def _observation() -> ObservationResponse:
    return ObservationResponse(
        id=uuid4(),
        source_code="ledesma",
        source_name="Ledesma",
        source_site_code="1101",
        source_site_name="Finca A",
        source_context={"Finca": "Finca A", "Sector": "Norte", "UE": "1"},
        period_kind="daily",
        period_label=None,
        variable_code="daily_air_temperature_minimum",
        variable_name="Temperatura mínima diaria",
        observation_date=date(2026, 5, 24),
        observation_year=2026,
        observation_month=5,
        value=-0.25,
        value_status="observed",
        unit="degC",
        source_document="24.05.2026 TEMP.pdf",
    )


def test_query_orders_observations_newest_first() -> None:
    session = Mock()
    session.execute.return_value.all.return_value = []

    list_public_observations(session)
    statement = session.execute.call_args.args[0]
    sql = str(statement)
    assert "observations.observation_date DESC" in sql


def test_query_can_order_observations_oldest_first() -> None:
    session = Mock()
    session.execute.return_value.all.return_value = []

    list_public_observations(session, date_order="asc")

    statement = session.execute.call_args.args[0]
    assert "observations.observation_date ASC" in str(statement)


def test_query_includes_all_periods_without_a_period_filter() -> None:
    session = Mock()
    session.execute.return_value.all.return_value = []

    list_public_observations(session)
    statement = session.execute.call_args.args[0]

    assert "observations.period_kind =" not in str(statement)


def test_variable_filter_matches_exact_canonical_codes() -> None:
    for query in (list_public_observations, count_public_observations):
        session = Mock()
        session.execute.return_value.all.return_value = []
        session.scalar.return_value = 0

        query(session, variable_codes=("daily_air_temperature_minimum",))

        statement = (
            session.execute.call_args.args[0]
            if query is list_public_observations
            else session.scalar.call_args.args[0]
        )
        compiled = statement.compile(dialect=postgresql.dialect())
        assert "variables.code IN" in str(compiled)
        assert "daily_air_temperature_minimum" in repr(compiled.params)


def test_variable_filter_does_not_fall_back_to_partial_matches() -> None:
    session = Mock()
    session.execute.return_value.all.return_value = []

    list_public_observations(session, variable_codes=("temperatura",))

    compiled = session.execute.call_args.args[0].compile(
        dialect=postgresql.dialect()
    )
    assert "ILIKE" not in str(compiled)
    assert "temperatura" in repr(compiled.params)


def test_multiple_station_filters_keep_source_and_station_pairs_together() -> None:
    session = Mock()
    session.execute.return_value.all.return_value = []

    list_public_observations(
        session,
        source_codes=("ledesma", "inta"),
        station_keys=(("ledesma", "1101"), ("inta", "1101")),
        variable_codes=("daily_precipitation", "daily_air_temperature_minimum"),
    )

    compiled = session.execute.call_args.args[0].compile(
        dialect=postgresql.dialect()
    )
    sql = str(compiled)
    assert "data_sources.code IN" in sql
    assert "OR" in sql
    assert "variables.code IN" in sql
    for expected in (
        "ledesma",
        "inta",
        "1101",
        "daily_precipitation",
        "daily_air_temperature_minimum",
    ):
        assert expected in repr(compiled.params)


def test_exact_date_cannot_be_combined_with_date_range() -> None:
    filters = ObservationFilters(
        observation_date=date(2026, 5, 24),
        start_date=date(2026, 5, 1),
    )
    with pytest.raises(InvalidObservationFilters, match="Use date"):
        observation_service._validate_filters(filters)


def test_csv_export_is_downloadable_and_preserves_numeric_values(monkeypatch) -> None:
    observation = _observation().model_copy(
        update={"source_site_name": "=HYPERLINK(\"https://example.test\")"}
    )
    monkeypatch.setattr(
        observation_service,
        "_all_filtered_observations",
        Mock(return_value=[observation]),
    )

    content = observation_service.export_observations_csv(
        object(), ObservationFilters()
    )
    assert content.startswith("\ufeff")
    rows = list(csv.reader(StringIO(content.lstrip("\ufeff"))))
    assert rows[0] == [
        "source",
        "site_name",
        "finca",
        "sector",
        "date",
        "observation_year",
        "observation_month",
        "period_kind",
        "variable",
        "value",
        "unit",
        "value_status",
    ]
    assert rows[1][1].startswith("'=")
    assert rows[1][9] == "-0.25"
    assert rows[1][5:7] == ["2026", "5"]
    assert "id" not in rows[0]
    assert "source_name" not in rows[0]
    assert "site_code" not in rows[0]
    assert "ue" not in rows[0]
    assert "period_label" not in rows[0]
    assert "source_document" not in rows[0]


def test_json_export_is_valid_and_keeps_response_fields(monkeypatch) -> None:
    observation = _observation().model_copy(
        update={
            "period_kind": "reported_month",
            "period_label": "Feb/2026",
            "observation_date": date(2026, 2, 1),
            "observation_month": 2,
            "source_document": "01.2.2026 TEMP.pdf",
            "source_context": {
                "Finca": "Finca A",
                "Sector": "Norte",
                "UE": "1",
                "Casilla": "1101",
            },
        }
    )
    monkeypatch.setattr(
        observation_service,
        "_all_filtered_observations",
        Mock(return_value=[observation]),
    )

    content = observation_service.export_observations_json(
        object(), ObservationFilters()
    )

    data = json.loads(content)
    assert data[0]["observation_date"] == "2026-02-01"
    assert data[0]["observation_year"] == 2026
    assert data[0]["observation_month"] == 2
    assert data[0]["source_context"]["Sector"] == "Norte"
    assert data[0]["source_context"]["Finca"] == "Finca A"
    assert "UE" not in data[0]["source_context"]
    assert "Casilla" not in data[0]["source_context"]
    assert data[0]["period_kind"] == "reported_month"
    assert "source_name" not in data[0]
    assert "id" not in data[0]
    assert "source_site_code" not in data[0]
    assert "period_label" not in data[0]
    assert "source_document" not in data[0]


def test_xlsx_export_escapes_formula_like_text(monkeypatch) -> None:
    observation = _observation().model_copy(
        update={"source_site_name": "=HYPERLINK(\"https://example.test\")"}
    )
    monkeypatch.setattr(
        observation_service,
        "_all_filtered_observations",
        Mock(return_value=[observation]),
    )

    content = observation_service.export_observations_xlsx(
        object(), ObservationFilters()
    )
    sheet = load_workbook(BytesIO(content), data_only=False).active
    assert sheet["B2"].value == "'=HYPERLINK(\"https://example.test\")"
    assert sheet["J2"].value == -0.25
    assert sheet["E2"].value.date() == date(2026, 5, 24)
    assert sheet["F2"].value == 2026
    assert sheet["G2"].value == 5
    assert sheet.max_column == 12
    assert "period_label" not in [cell.value for cell in sheet[1]]
    assert "id" not in [cell.value for cell in sheet[1]]


def test_wide_csv_keeps_units_status_and_sources_separate(monkeypatch) -> None:
    temperature = _observation()
    precipitation = temperature.model_copy(
        update={
            "id": uuid4(),
            "variable_code": "daily_precipitation",
            "variable_name": "Precipitación diaria",
            "value": 1.5,
            "unit": "mm",
        }
    )
    other_source = temperature.model_copy(
        update={"id": uuid4(), "source_code": "other", "source_name": "Otro"}
    )
    monkeypatch.setattr(
        observation_service,
        "_all_filtered_observations",
        Mock(return_value=[temperature, precipitation, other_source]),
    )

    content = observation_service.export_observations_csv(
        object(), ObservationFilters(), "wide"
    )
    rows = list(csv.reader(StringIO(content.lstrip("\ufeff"))))

    assert rows[0][:8] == [
        "source",
        "site_name",
        "finca",
        "sector",
        "date",
        "observation_year",
        "observation_month",
        "period_kind",
    ]
    assert "daily_air_temperature_minimum [degC]" in rows[0]
    assert "daily_precipitation [mm]" in rows[0]
    assert rows[1][0] == "ledesma"
    assert rows[2][0] == "other"
    assert "1101" not in rows[0]
    assert "-0.25" in rows[1]
    assert "1.5" in rows[1]
    assert "observed" in rows[1]
    assert rows[1][10:12] == ["1.5", "observed"]
    assert rows[2][10:12] == ["", ""]


def test_wide_json_groups_by_period_and_exposes_per_variable_metadata(
    monkeypatch,
) -> None:
    daily = _observation()
    monthly = daily.model_copy(
        update={
            "id": uuid4(),
            "period_kind": "reported_month",
            "period_label": "May/2026",
        }
    )
    monkeypatch.setattr(
        observation_service,
        "_all_filtered_observations",
        Mock(return_value=[daily, monthly]),
    )

    data = json.loads(
        observation_service.export_observations_json(
            object(), ObservationFilters(), "wide"
        )
    )

    assert len(data) == 2
    assert {row["period_kind"] for row in data} == {"daily", "reported_month"}
    assert data[0]["values"]["daily_air_temperature_minimum"] == -0.25
    assert data[0]["units"]["daily_air_temperature_minimum"] == "degC"
    assert data[0]["value_status"]["daily_air_temperature_minimum"] == "observed"
    assert "id" not in data[0]
    assert "source_site_code" not in data[0]
    assert "period_label" not in data[0]


def test_wide_xlsx_keeps_the_measurement_numeric_and_adds_status_column(
    monkeypatch,
) -> None:
    monkeypatch.setattr(
        observation_service,
        "_all_filtered_observations",
        Mock(return_value=[_observation()]),
    )

    content = observation_service.export_observations_xlsx(
        object(), ObservationFilters(), "wide"
    )
    sheet = load_workbook(BytesIO(content), data_only=False).active

    assert sheet["I1"].value == "daily_air_temperature_minimum [degC]"
    assert sheet["I2"].value == -0.25
    assert sheet["J1"].value == "daily_air_temperature_minimum__value_status"
    assert sheet["J2"].value == "observed"
    assert sheet.max_column == 10


def test_wide_export_rejects_duplicate_variable_in_same_group(monkeypatch) -> None:
    observation = _observation()
    duplicate = observation.model_copy(update={"id": uuid4(), "value": 1.0})
    monkeypatch.setattr(
        observation_service,
        "_all_filtered_observations",
        Mock(return_value=[observation, duplicate]),
    )

    with pytest.raises(InvalidObservationLayout, match="más de una observación"):
        observation_service.export_observations_json(
            object(), ObservationFilters(), "wide"
        )


def test_download_filename_includes_filters_and_sanitizes_values() -> None:
    filename = _download_filename(
        ObservationFilters(
            source_codes=("Ledesma",),
            variable_codes=("precipitation/../../evil",),
            start_date=date(2026, 5, 1),
            end_date=date(2026, 5, 31),
        ),
        "csv",
    )

    assert filename == (
        'attachment; filename="observaciones_fuente_Ledesma_'
        'variable_precipitation_evil_desde_2026-05-01_hasta_2026-05-31.csv"'
    )


def test_download_filename_without_filters_is_explicit() -> None:
    assert _download_filename(ObservationFilters(), "xlsx") == (
        'attachment; filename="observaciones_todas.xlsx"'
    )
    assert _download_filename(
        ObservationFilters(), "csv", "wide"
    ) == 'attachment; filename="observaciones_todas_ancho.csv"'


def test_safe_text_escapes_formula_indicators_after_whitespace() -> None:
    assert _safe_text(" \t=1+1").startswith("'")
    assert _safe_text("-0.25") == "'-0.25"
