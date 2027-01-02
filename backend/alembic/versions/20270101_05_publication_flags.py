"""Add publication_level flags to data_sources and stations.

Revision ID: 20270101_05
Revises: 20270101_04
Create Date: 2027-01-01
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "20270101_05"
down_revision: Union[str, None] = "20270101_04"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "data_sources",
        sa.Column(
            "publication_level",
            sa.String(length=30),
            nullable=False,
            server_default=sa.text("'internal'"),
        ),
    )
    op.add_column(
        "stations",
        sa.Column(
            "publication_level",
            sa.String(length=30),
            nullable=False,
            server_default=sa.text("'internal'"),
        ),
    )


def downgrade() -> None:
    op.drop_column("stations", "publication_level")
    op.drop_column("data_sources", "publication_level")
