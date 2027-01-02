import calendar
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from typing import Literal

from app.schemas.viewer import ClimogramMonth, ClimogramResponse

PRECIP_CODE = "daily_precipitation"
TMAX_CODE = "daily_air_temperature_maximum"
TMIN_CODE = "daily_air_temperature_minimum"

BAD_STATUSES = frozenset({"bad", "invalid", "error", "rejected"})
DUBIOUS_STATUSES = frozenset({"dubious", "suspect", "questionable"})
MISSING_STATUSES = frozenset({"missing", "not_reported", "absent"})


@dataclass(frozen=True)
class DailyObservationSample:
    observation_date: date
    variable_code: str
    value: float | None
    value_status: str


def _status_bucket(
    *,
    is_current_month: bool,
    valid_days: int,
    coverage_pct: float,
    min_coverage_pct: float,
) -> Literal["complete", "partial", "insufficient_data"]:
    if valid_days == 0 or coverage_pct < min_coverage_pct:
        return "insufficient_data"
    if is_current_month:
        return "partial"
    return "complete"


def _compute_metric(
    values: list[float],
    days_in_month: int,
    *,
    is_current_month: bool,
    min_coverage_pct: float,
    agg: Literal["sum", "mean"],
) -> tuple[float | None, int, float, Literal["complete", "partial", "insufficient_data"]]:
    valid_days = len(values)
    coverage_pct = round((valid_days / days_in_month) * 100.0, 1) if days_in_month else 0.0
    status = _status_bucket(
        is_current_month=is_current_month,
        valid_days=valid_days,
        coverage_pct=coverage_pct,
        min_coverage_pct=min_coverage_pct,
    )
    if status == "insufficient_data":
        return None, valid_days, coverage_pct, status
    result = sum(values) if agg == "sum" else sum(values) / valid_days
    return round(result, 2), valid_days, coverage_pct, status


def compute_climogram(
    *,
    source_code: str,
    external_code: str,
    station_name: str,
    samples: list[DailyObservationSample],
    year: int | None = None,
    today: date | None = None,
    min_coverage_pct: float = 80.0,
    include_dubious: bool = False,
) -> ClimogramResponse:
    """Calculate an observed annual climogram strictly from daily observations.

    - Excludes missing, bad, and (by default) dubious observations.
    - Months below `min_coverage_pct` valid days return None (insufficient_data), never 0.
    - Never computes (Tmax + Tmin) / 2 as a measured mean temperature.
    - Deduplicates per (month, day, variable) conservatively using the last sample provided
      if needed, while keeping all valid daily values in exact agreement with raw exports.
    """
    reference_today = today or date.today()
    available_years = sorted({s.observation_date.year for s in samples}, reverse=True)
    last_date = max((s.observation_date for s in samples), default=None)

    present_vars = {
        s.variable_code
        for s in samples
        if s.value is not None and s.value_status.lower() not in MISSING_STATUSES | BAD_STATUSES
    }
    missing_requirements: list[str] = []
    if PRECIP_CODE not in present_vars:
        missing_requirements.append("precipitación diaria")
    if TMAX_CODE not in present_vars and TMIN_CODE not in present_vars:
        missing_requirements.append("temperatura diaria (máxima/mínima)")

    note = (
        "Climograma de un año observado (no representa una normal climática de ~30 años). "
        f"Los meses con menos del {min_coverage_pct:g} % de días válidos se informan como "
        "datos insuficientes y nunca se reemplazan por cero."
    )

    if missing_requirements or not available_years:
        return ClimogramResponse(
            source_code=source_code,
            external_code=external_code,
            station_name=station_name,
            year=year,
            available_years=available_years,
            available=False,
            missing_requirements=missing_requirements or ["datos diarios"],
            min_coverage_pct=min_coverage_pct,
            include_dubious=include_dubious,
            last_observation_date=last_date,
            note=note,
        )

    target_year = year if year in available_years else available_years[0]
    month_values: dict[tuple[int, str], dict[int, float]] = defaultdict(dict)
    month_excluded_dubious: dict[int, int] = defaultdict(int)
    month_excluded_bad: dict[int, int] = defaultdict(int)
    month_missing: dict[int, int] = defaultdict(int)

    for sample in samples:
        if sample.observation_date.year != target_year:
            continue
        if sample.variable_code not in (PRECIP_CODE, TMAX_CODE, TMIN_CODE):
            continue
        m = sample.observation_date.month
        d = sample.observation_date.day
        st = sample.value_status.strip().lower()

        if st in BAD_STATUSES:
            month_excluded_bad[m] += 1
            continue
        if st in DUBIOUS_STATUSES and not include_dubious:
            month_excluded_dubious[m] += 1
            continue
        if st in MISSING_STATUSES or sample.value is None:
            month_missing[m] += 1
            continue
        month_values[(m, sample.variable_code)][d] = sample.value

    months: list[ClimogramMonth] = []
    annual_precip_sum = 0.0
    months_with_precip = 0
    annual_precip_partial = target_year == reference_today.year
    rainiest_month: int | None = None
    rainiest_value = -1.0
    total_valid_day_slots = 0
    total_day_slots = 0

    for month in range(1, 13):
        days_in_month = calendar.monthrange(target_year, month)[1]
        is_current = (
            target_year == reference_today.year and month == reference_today.month
        )
        p_vals = list(month_values[(month, PRECIP_CODE)].values())
        tx_vals = list(month_values[(month, TMAX_CODE)].values())
        tn_vals = list(month_values[(month, TMIN_CODE)].values())

        p_mm, p_days, p_cov, p_status = _compute_metric(
            p_vals,
            days_in_month,
            is_current_month=is_current,
            min_coverage_pct=min_coverage_pct,
            agg="sum",
        )
        tx_c, tx_days, tx_cov, tx_status = _compute_metric(
            tx_vals,
            days_in_month,
            is_current_month=is_current,
            min_coverage_pct=min_coverage_pct,
            agg="mean",
        )
        tn_c, tn_days, tn_cov, tn_status = _compute_metric(
            tn_vals,
            days_in_month,
            is_current_month=is_current,
            min_coverage_pct=min_coverage_pct,
            agg="mean",
        )

        # Coverage considers unique days with at least one valid climogram variable
        valid_days_any = (
            set(month_values[(month, PRECIP_CODE)])
            | set(month_values[(month, TMAX_CODE)])
            | set(month_values[(month, TMIN_CODE)])
        )
        total_valid_day_slots += len(valid_days_any)
        total_day_slots += days_in_month

        if p_mm is not None:
            annual_precip_sum += p_mm
            months_with_precip += 1
            if p_mm > rainiest_value:
                rainiest_value = p_mm
                rainiest_month = month
        if p_status != "complete":
            annual_precip_partial = True

        months.append(
            ClimogramMonth(
                month=month,
                days_in_month=days_in_month,
                is_current_month=is_current,
                precipitation_mm=p_mm,
                precipitation_valid_days=p_days,
                precipitation_coverage_pct=p_cov,
                precipitation_status=p_status,
                tmax_mean_c=tx_c,
                tmax_valid_days=tx_days,
                tmax_coverage_pct=tx_cov,
                tmax_status=tx_status,
                tmin_mean_c=tn_c,
                tmin_valid_days=tn_days,
                tmin_coverage_pct=tn_cov,
                tmin_status=tn_status,
                excluded_dubious_count=month_excluded_dubious[month],
                excluded_bad_count=month_excluded_bad[month],
                missing_count=month_missing[month],
            )
        )

    annual_precip = round(annual_precip_sum, 2) if months_with_precip > 0 else None
    annual_coverage = (
        round((total_valid_day_slots / total_day_slots) * 100.0, 1)
        if total_day_slots
        else None
    )

    return ClimogramResponse(
        source_code=source_code,
        external_code=external_code,
        station_name=station_name,
        year=target_year,
        available_years=available_years,
        available=True,
        missing_requirements=[],
        min_coverage_pct=min_coverage_pct,
        include_dubious=include_dubious,
        last_observation_date=last_date,
        months=months,
        annual_precipitation_mm=annual_precip,
        annual_precipitation_is_partial=annual_precip_partial,
        rainiest_month=rainiest_month if rainiest_value > 0 else None,
        annual_coverage_pct=annual_coverage,
        note=note,
    )
