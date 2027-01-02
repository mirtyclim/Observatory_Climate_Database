"""Add stations and station_identifiers tables with PostGIS location.

Revision ID: 20270101_04
Revises: 20261231_03
Create Date: 2027-01-01
"""

from typing import Sequence, Union

from alembic import op
from geoalchemy2 import Geography
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "20270101_04"
down_revision: Union[str, None] = "20261231_03"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "stations",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("name", sa.Text(), nullable=True),
        sa.Column("station_type", sa.String(length=50), nullable=True),
        sa.Column(
            "location",
            Geography(geometry_type="POINT", srid=4326, spatial_index=False),
            nullable=True,
        ),
        sa.Column("location_status", sa.String(length=30), nullable=True),
        sa.Column("location_source", sa.Text(), nullable=True),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.create_index(
        "ix_stations_location",
        "stations",
        ["location"],
        postgresql_using="gist",
    )

    op.create_table(
        "station_identifiers",
        sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "station_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("stations.id"),
            nullable=False,
        ),
        sa.Column(
            "data_source_id",
            sa.Uuid(as_uuid=True),
            sa.ForeignKey("data_sources.id"),
            nullable=False,
        ),
        sa.Column("external_code", sa.String(length=100), nullable=False),
        sa.Column("display_name", sa.Text(), nullable=True),
        sa.Column(
            "source_metadata",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint(
            "data_source_id",
            "external_code",
            name="uq_station_identifiers_source_code",
        ),
    )
    op.create_index(
        "ix_station_identifiers_station_id",
        "station_identifiers",
        ["station_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_station_identifiers_station_id", table_name="station_identifiers")
    op.drop_table("station_identifiers")
    op.drop_index("ix_stations_location", table_name="stations")
    op.drop_table("stations")
