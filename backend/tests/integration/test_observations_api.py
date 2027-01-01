from fastapi.testclient import TestClient


def test_observation_endpoints_document_filters_without_period_kind(
    client: TestClient,
) -> None:
    openapi = client.get("/openapi.json").json()
    paths = (
        "/api/v1/observations/catalogs",
        "/api/v1/observations",
        "/api/v1/observations/export.csv",
        "/api/v1/observations/export.json",
        "/api/v1/observations/export.xlsx",
    )

    for path in paths:
        if path.endswith("/catalogs"):
            continue
        parameters = openapi["paths"][path]["get"]["parameters"]
        parameter_by_name = {parameter["name"]: parameter for parameter in parameters}

        assert "period_kind" not in parameter_by_name
        assert all(parameter.get("description") for parameter in parameters)

        for name in ("date", "start_date", "end_date"):
            schema = parameter_by_name[name]["schema"]
            assert schema.get("format") == "date" or any(
                variant.get("format") == "date"
                for variant in schema.get("anyOf", [])
            )

    list_parameters = openapi["paths"]["/api/v1/observations"]["get"]["parameters"]
    parameter_by_name = {parameter["name"]: parameter for parameter in list_parameters}
    assert parameter_by_name["limit"]["description"]
    assert parameter_by_name["offset"]["description"]
    assert "código canónico exacto" in parameter_by_name["variable"][
        "description"
    ].casefold()
    assert "se puede repetir" in parameter_by_name["source"]["description"].casefold()
    assert "se puede repetir" in parameter_by_name["station"]["description"].casefold()
    assert "se puede repetir" in parameter_by_name["variable"]["description"].casefold()
    for name in ("source", "station", "variable"):
        schema = parameter_by_name[name]["schema"]
        assert schema.get("type") == "array" or any(
            variant.get("type") == "array" for variant in schema.get("anyOf", [])
        )
    date_order = parameter_by_name["date_order"]
    assert date_order["schema"]["enum"] == ["asc", "desc"]
    assert date_order["schema"]["default"] == "desc"
    assert "orden cronológico" in date_order["description"].casefold()

    for path in (
        "/api/v1/observations/export.csv",
        "/api/v1/observations/export.json",
        "/api/v1/observations/export.xlsx",
    ):
        parameters = openapi["paths"][path]["get"]["parameters"]
        layout = next(
            parameter for parameter in parameters if parameter["name"] == "layout"
        )
        assert layout["schema"]["enum"] == ["long", "wide"]
        assert layout["schema"]["default"] == "long"
        assert "una columna por variable" in layout["description"]


def test_observation_catalogs_are_documented(client: TestClient) -> None:
    openapi = client.get("/openapi.json").json()
    operation = openapi["paths"]["/api/v1/observations/catalogs"]["get"]

    assert operation["responses"]["200"]["content"]["application/json"]["schema"] == {
        "$ref": "#/components/schemas/ObservationCatalogsResponse"
    }
    assert "VariableOption" in openapi["components"]["schemas"]
