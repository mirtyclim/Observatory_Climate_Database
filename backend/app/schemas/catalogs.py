from pydantic import BaseModel


class SourceOption(BaseModel):
    code: str
    name: str


class StationOption(BaseModel):
    source_code: str
    site_code: str
    site_name: str | None


class VariableAvailability(BaseModel):
    source_code: str
    site_code: str | None


class VariableOption(BaseModel):
    code: str
    name: str
    unit: str
    availability: list[VariableAvailability]


class ObservationCatalogsResponse(BaseModel):
    sources: list[SourceOption]
    stations: list[StationOption]
    variables: list[VariableOption]
