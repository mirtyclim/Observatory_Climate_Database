from pydantic import BaseModel


class SourceOption(BaseModel):
    code: str
    name: str


class StationOption(BaseModel):
    source_code: str
    site_code: str
    site_name: str | None


class VariableOption(BaseModel):
    source_code: str
    code: str
    name: str
    unit: str


class ObservationCatalogsResponse(BaseModel):
    sources: list[SourceOption]
    stations: list[StationOption]
    variables: list[VariableOption]
