from unittest.mock import Mock

import pytest
from fastapi import HTTPException

from app.api.v1 import observations as observation_api


def test_catalog_response_includes_available_sources_and_stations(monkeypatch) -> None:
    monkeypatch.setattr(
        observation_api,
        "list_public_sources",
        lambda _session: [("ledesma", "Ledesma")],
    )
    monkeypatch.setattr(
        observation_api,
        "list_public_stations",
        lambda _session: [("ledesma", "1101", "San Antonio")],
    )
    monkeypatch.setattr(
        observation_api,
        "list_public_variables",
        lambda _session: [
            (
                "ledesma",
                "1101",
                "daily_precipitation",
                "Precipitación diaria",
                "mm",
            ),
            (
                "inta",
                "1101",
                "daily_precipitation",
                "Precipitación diaria",
                "mm",
            ),
        ],
    )

    response = observation_api.list_observation_catalogs(Mock())

    assert response.model_dump() == {
        "sources": [{"code": "ledesma", "name": "Ledesma"}],
        "stations": [
            {
                "source_code": "ledesma",
                "site_code": "1101",
                "site_name": "San Antonio",
            }
        ],
        "variables": [
            {
                "code": "daily_precipitation",
                "name": "Precipitación diaria",
                "unit": "mm",
                "availability": [
                    {"source_code": "ledesma", "site_code": "1101"},
                    {"source_code": "inta", "site_code": "1101"},
                ],
            }
        ],
    }


def test_multi_filters_keep_station_identity_and_remove_duplicate_codes() -> None:
    filters = observation_api._filters(
        [" ledesma ", "ledesma", "inta"],
        None,
        ['["ledesma","1101"]', '["inta","1101"]'],
        ["daily_precipitation", " daily_precipitation "],
        None,
        None,
        None,
    )

    assert filters.source_codes == ("ledesma", "inta")
    assert filters.station_keys == (("ledesma", "1101"), ("inta", "1101"))
    assert filters.variable_codes == ("daily_precipitation",)


def test_invalid_station_filter_is_reported_as_validation_error() -> None:
    with pytest.raises(HTTPException) as error:
        observation_api._filters(None, None, ["1101"], None, None, None, None)

    assert error.value.status_code == 422
