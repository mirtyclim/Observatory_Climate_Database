from datetime import date, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

from geoalchemy2 import Geography
from sqlalchemy import (
    Boolean,
    Computed,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    Uuid,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class DataSource(Base):
    __tablename__ = "data_sources"
    __table_args__ = (UniqueConstraint("code", name="uq_data_sources_code"),)

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    code: Mapped[str] = mapped_column(String(50), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    publication_level: Mapped[str] = mapped_column(
        String(30), nullable=False, default="internal", server_default=text("'internal'")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class IngestionBatch(Base):
    __tablename__ = "ingestion_batches"

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    data_source_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("data_sources.id"), nullable=False
    )
    document_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("documents.id"), nullable=False
    )
    mechanism: Mapped[str] = mapped_column(String(30), nullable=False)
    status: Mapped[str] = mapped_column(String(30), nullable=False)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error_summary: Mapped[str | None] = mapped_column(Text)


class SourceDocument(Base):
    __tablename__ = "documents"
    __table_args__ = (
        UniqueConstraint(
            "data_source_id",
            "sha256",
            name="uq_documents_source_sha256",
        ),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    data_source_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("data_sources.id"), nullable=False
    )
    original_filename: Mapped[str] = mapped_column(Text, nullable=False)
    storage_key: Mapped[str] = mapped_column(Text, nullable=False)
    media_type: Mapped[str] = mapped_column(String(100), nullable=False)
    file_size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    report_date: Mapped[date | None] = mapped_column(Date)
    document_status: Mapped[str] = mapped_column(String(30), nullable=False)
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class Variable(Base):
    __tablename__ = "variables"
    __table_args__ = (UniqueConstraint("code", name="uq_variables_code"),)

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    code: Mapped[str] = mapped_column(String(100), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    physical_dimension: Mapped[str] = mapped_column(String(50), nullable=False)
    canonical_unit: Mapped[str] = mapped_column(String(30), nullable=False)


class VariableAlias(Base):
    __tablename__ = "variable_aliases"
    __table_args__ = (
        Index("ix_variable_aliases_source_name", "data_source_id", "source_name"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    data_source_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("data_sources.id"), nullable=False
    )
    source_name: Mapped[str] = mapped_column(Text, nullable=False)
    period_kind: Mapped[str] = mapped_column(String(30), nullable=False)
    variable_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("variables.id")
    )
    status: Mapped[str] = mapped_column(String(30), nullable=False)


class Observation(Base):
    __tablename__ = "observations"
    __table_args__ = (
        UniqueConstraint("identity_key", "version_number", name="uq_observations_identity_version"),
        Index(
            "uq_observations_current_identity",
            "identity_key",
            unique=True,
            postgresql_where=text("is_current = true"),
        ),
        Index("ix_observations_public_query", "normalization_status", "period_kind", "observation_date"),
        Index("ix_observations_source_site_date", "data_source_id", "source_site_code", "observation_date"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    identity_key: Mapped[str] = mapped_column(String(64), nullable=False)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    previous_version_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("observations.id")
    )
    is_current: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    data_source_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("data_sources.id"), nullable=False
    )
    document_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("documents.id"), nullable=False
    )
    ingestion_batch_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("ingestion_batches.id"), nullable=False
    )
    variable_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("variables.id")
    )
    variable_alias_id: Mapped[UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("variable_aliases.id")
    )

    source_site_code: Mapped[str | None] = mapped_column(String(100))
    source_site_name: Mapped[str | None] = mapped_column(Text)
    source_context: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, default=dict)
    source_variable_name: Mapped[str] = mapped_column(Text, nullable=False)
    period_kind: Mapped[str] = mapped_column(String(30), nullable=False)
    period_label: Mapped[str | None] = mapped_column(String(100))
    observation_date: Mapped[date | None] = mapped_column(Date)
    observation_year: Mapped[int | None] = mapped_column(
        Integer,
        Computed("EXTRACT(YEAR FROM observation_date)::integer", persisted=True),
    )
    observation_month: Mapped[int | None] = mapped_column(
        Integer,
        Computed("EXTRACT(MONTH FROM observation_date)::integer", persisted=True),
    )
    value: Mapped[Decimal | None] = mapped_column(Numeric(20, 8))
    raw_value: Mapped[str | None] = mapped_column(Text)
    value_status: Mapped[str] = mapped_column(String(30), nullable=False)
    normalization_status: Mapped[str] = mapped_column(String(30), nullable=False)
    raw_unit: Mapped[str | None] = mapped_column(String(30))
    canonical_unit: Mapped[str | None] = mapped_column(String(30))
    source_location: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, default=dict)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class Station(Base):
    __tablename__ = "stations"
    __table_args__ = (
        Index("ix_stations_location", "location", postgresql_using="gist"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    name: Mapped[str | None] = mapped_column(Text)
    station_type: Mapped[str | None] = mapped_column(String(50))
    location: Mapped[Any | None] = mapped_column(
        Geography(geometry_type="POINT", srid=4326, spatial_index=False),
        nullable=True,
    )
    location_status: Mapped[str | None] = mapped_column(String(30))
    location_source: Mapped[str | None] = mapped_column(Text)
    publication_level: Mapped[str] = mapped_column(
        String(30), nullable=False, default="internal", server_default=text("'internal'")
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default=text("true")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class StationIdentifier(Base):
    __tablename__ = "station_identifiers"
    __table_args__ = (
        UniqueConstraint(
            "data_source_id",
            "external_code",
            name="uq_station_identifiers_source_code",
        ),
        Index("ix_station_identifiers_station_id", "station_id"),
    )

    id: Mapped[UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid4)
    station_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("stations.id"), nullable=False
    )
    data_source_id: Mapped[UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("data_sources.id"), nullable=False
    )
    external_code: Mapped[str] = mapped_column(String(100), nullable=False)
    display_name: Mapped[str | None] = mapped_column(Text)
    source_metadata: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, default=dict, server_default=text("'{}'::jsonb")
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
