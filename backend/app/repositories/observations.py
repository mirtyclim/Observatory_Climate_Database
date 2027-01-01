from datetime import date
from typing import Literal, TypedDict

from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session

from app.models.observations import DataSource, Observation, SourceDocument, Variable

ObservationRow = tuple[Observation, DataSource, Variable, SourceDocument]


class ObservationQueryFilters(TypedDict):
    source_code: str | None
    site_code: str | None
    variable_code: str | None
    observation_date: date | None
    start_date: date | None
    end_date: date | None


def _public_observation_query(
    source_code: str | None,
    site_code: str | None,
    variable_code: str | None,
    observation_date: date | None,
    start_date: date | None,
    end_date: date | None,
) -> Select[tuple[Observation, DataSource, Variable, SourceDocument]]:
    statement = (
        select(Observation, DataSource, Variable, SourceDocument)
        .join(DataSource, Observation.data_source_id == DataSource.id)
        .join(Variable, Observation.variable_id == Variable.id)
        .join(SourceDocument, Observation.document_id == SourceDocument.id)
        .where(
            Observation.is_current.is_(True),
            Observation.normalization_status == "normalized",
            Observation.observation_date.is_not(None),
        )
    )
    if source_code:
        statement = statement.where(DataSource.code == source_code)
    if site_code:
        statement = statement.where(Observation.source_site_code == site_code)
    if variable_code and variable_code.strip():
        statement = statement.where(Variable.code == variable_code.strip())
    if observation_date:
        statement = statement.where(Observation.observation_date == observation_date)
    if start_date:
        statement = statement.where(Observation.observation_date >= start_date)
    if end_date:
        statement = statement.where(Observation.observation_date <= end_date)
    return statement


def list_public_observations(
    session: Session,
    *,
    source_code: str | None = None,
    site_code: str | None = None,
    variable_code: str | None = None,
    observation_date: date | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    limit: int | None = None,
    offset: int = 0,
    date_order: Literal["asc", "desc"] = "desc",
) -> list[ObservationRow]:
    date_sort = (
        Observation.observation_date.asc()
        if date_order == "asc"
        else Observation.observation_date.desc()
    )
    statement = _public_observation_query(
        source_code,
        site_code,
        variable_code,
        observation_date,
        start_date,
        end_date,
    ).order_by(
        date_sort,
        DataSource.code,
        Observation.source_site_code,
        Variable.code,
    )
    if limit is not None:
        statement = statement.limit(limit)
    if offset:
        statement = statement.offset(offset)
    return list(session.execute(statement).all())


def count_public_observations(
    session: Session,
    *,
    source_code: str | None = None,
    site_code: str | None = None,
    variable_code: str | None = None,
    observation_date: date | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
) -> int:
    statement = (
        select(func.count(Observation.id))
        .select_from(Observation)
        .join(DataSource, Observation.data_source_id == DataSource.id)
        .join(Variable, Observation.variable_id == Variable.id)
        .where(
            Observation.is_current.is_(True),
            Observation.normalization_status == "normalized",
            Observation.observation_date.is_not(None),
        )
    )
    if source_code:
        statement = statement.where(DataSource.code == source_code)
    if site_code:
        statement = statement.where(Observation.source_site_code == site_code)
    if variable_code and variable_code.strip():
        statement = statement.where(Variable.code == variable_code.strip())
    if observation_date:
        statement = statement.where(Observation.observation_date == observation_date)
    if start_date:
        statement = statement.where(Observation.observation_date >= start_date)
    if end_date:
        statement = statement.where(Observation.observation_date <= end_date)
    return int(session.scalar(statement) or 0)


def list_public_sources(session: Session) -> list[tuple[str, str]]:
    statement = (
        select(DataSource.code, DataSource.name)
        .join(Observation, Observation.data_source_id == DataSource.id)
        .join(Variable, Observation.variable_id == Variable.id)
        .where(
            Observation.is_current.is_(True),
            Observation.normalization_status == "normalized",
            Observation.observation_date.is_not(None),
        )
        .distinct()
        .order_by(DataSource.code)
    )
    return [(code, name) for code, name in session.execute(statement).all()]


def list_public_stations(
    session: Session,
) -> list[tuple[str, str, str | None]]:
    statement = (
        select(
            DataSource.code,
            Observation.source_site_code,
            func.min(Observation.source_site_name),
        )
        .join(Observation, Observation.data_source_id == DataSource.id)
        .join(Variable, Observation.variable_id == Variable.id)
        .where(
            Observation.is_current.is_(True),
            Observation.normalization_status == "normalized",
            Observation.observation_date.is_not(None),
            Observation.source_site_code.is_not(None),
        )
        .group_by(DataSource.code, Observation.source_site_code)
        .order_by(DataSource.code, Observation.source_site_code)
    )
    return [
        (source_code, site_code, site_name)
        for source_code, site_code, site_name in session.execute(statement).all()
    ]


def list_public_variables(
    session: Session,
) -> list[tuple[str, str, str, str]]:
    statement = (
        select(
            DataSource.code,
            Variable.code,
            Variable.name,
            Variable.canonical_unit,
        )
        .join(Observation, Observation.data_source_id == DataSource.id)
        .join(Variable, Observation.variable_id == Variable.id)
        .where(
            Observation.is_current.is_(True),
            Observation.normalization_status == "normalized",
            Observation.observation_date.is_not(None),
        )
        .distinct()
        .order_by(DataSource.code, Variable.name, Variable.code)
    )
    return [
        (source_code, code, name, unit)
        for source_code, code, name, unit in session.execute(statement).all()
    ]
