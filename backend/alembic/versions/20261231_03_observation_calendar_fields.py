"""Add generated year and month fields to observations.

Revision ID: 20261231_03
Revises: 20261126_02
Create Date: 2026-12-31
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "20261231_03"
down_revision: Union[str, None] = "20261126_02"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "observations",
        sa.Column(
            "observation_year",
            sa.Integer(),
            sa.Computed("EXTRACT(YEAR FROM observation_date)::integer", persisted=True),
            nullable=True,
        ),
    )
    op.add_column(
        "observations",
        sa.Column(
            "observation_month",
            sa.Integer(),
            sa.Computed("EXTRACT(MONTH FROM observation_date)::integer", persisted=True),
            nullable=True,
        ),
    )


def downgrade() -> None:
    op.drop_column("observations", "observation_month")
    op.drop_column("observations", "observation_year")
