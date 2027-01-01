from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel

ObservationPeriod = Literal["daily", "reported_month"]


class ObservationResponse(BaseModel):
    id: UUID
    source_code: str
    source_name: str
    source_site_code: str | None
    source_site_name: str | None
    source_context: dict[str, str | None]
    period_kind: ObservationPeriod
    period_label: str | None
    variable_code: str
    variable_name: str
    observation_date: date
    observation_year: int
    observation_month: int
    value: float | None
    value_status: str
    unit: str
    source_document: str
