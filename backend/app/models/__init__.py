# Import model modules here so Alembic registers their tables in Base.metadata.
from app.models.observations import (
    DataSource,
    IngestionBatch,
    Observation,
    SourceDocument,
    Station,
    StationIdentifier,
    Variable,
    VariableAlias,
)

__all__ = [
    "DataSource",
    "IngestionBatch",
    "Observation",
    "SourceDocument",
    "Station",
    "StationIdentifier",
    "Variable",
    "VariableAlias",
]
