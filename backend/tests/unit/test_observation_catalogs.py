from unittest.mock import Mock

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
            ("ledesma", "daily_precipitation", "Precipitación diaria", "mm")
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
                "source_code": "ledesma",
                "code": "daily_precipitation",
                "name": "Precipitación diaria",
                "unit": "mm",
            }
        ],
    }
