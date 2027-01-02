from datetime import date

from app.services.climogram import (
    PRECIP_CODE,
    TMAX_CODE,
    TMIN_CODE,
    DailyObservationSample,
    compute_climogram,
)


def _month_samples(year: int, month: int, days: list[int], precip: float, tmax: float, tmin: float) -> list[DailyObservationSample]:
    samples: list[DailyObservationSample] = []
    for d in days:
        dt = date(year, month, d)
        samples.append(DailyObservationSample(dt, PRECIP_CODE, precip, "measured"))
        samples.append(DailyObservationSample(dt, TMAX_CODE, tmax, "measured"))
        samples.append(DailyObservationSample(dt, TMIN_CODE, tmin, "measured"))
    return samples


def test_climogram_excludes_insufficient_months_instead_of_zero() -> None:
    # Jan 2025 has 31 days: 25 valid days = 80.6% (>= 80%), Feb has 10 days = 35.7% (< 80%)
    samples = _month_samples(2025, 1, list(range(1, 26)), precip=4.0, tmax=30.0, tmin=18.0)
    samples += _month_samples(2025, 2, list(range(1, 11)), precip=5.0, tmax=28.0, tmin=17.0)

    result = compute_climogram(
        source_code="ledesma",
        external_code="1101",
        station_name="San Antonio",
        samples=samples,
        year=2025,
        today=date(2026, 6, 1),
        min_coverage_pct=80.0,
    )

    assert result.available is True
    jan = result.months[0]
    feb = result.months[1]
    assert jan.precipitation_status == "complete"
    assert jan.precipitation_mm == 100.0  # 25 * 4.0 matches raw daily sum
    assert jan.tmax_mean_c == 30.0
    assert jan.tmin_mean_c == 18.0

    # Insufficient month must be None, never 0
    assert feb.precipitation_status == "insufficient_data"
    assert feb.precipitation_mm is None
    assert feb.tmax_mean_c is None
    assert feb.tmin_mean_c is None

    # Annual total must be marked partial when months are missing
    assert result.annual_precipitation_mm == 100.0
    assert result.annual_precipitation_is_partial is True
    assert result.rainiest_month == 1


def test_climogram_excludes_bad_missing_and_dubious_by_default() -> None:
    # 25 good days + 1 dubious + 1 bad + 1 missing in April (30 days)
    samples = _month_samples(2025, 4, list(range(1, 26)), precip=2.0, tmax=24.0, tmin=12.0)
    samples.append(DailyObservationSample(date(2025, 4, 26), PRECIP_CODE, 50.0, "dubious"))
    samples.append(DailyObservationSample(date(2025, 4, 27), PRECIP_CODE, 999.0, "bad"))
    samples.append(DailyObservationSample(date(2025, 4, 28), PRECIP_CODE, None, "missing"))

    excluded = compute_climogram(
        source_code="ledesma",
        external_code="1101",
        station_name="San Antonio",
        samples=samples,
        year=2025,
        today=date(2026, 6, 1),
    )
    apr_ex = excluded.months[3]
    assert apr_ex.precipitation_mm == 50.0
    assert apr_ex.excluded_dubious_count == 1
    assert apr_ex.excluded_bad_count == 1
    assert apr_ex.missing_count == 1

    included = compute_climogram(
        source_code="ledesma",
        external_code="1101",
        station_name="San Antonio",
        samples=samples,
        year=2025,
        today=date(2026, 6, 1),
        include_dubious=True,
    )
    apr_in = included.months[3]
    assert apr_in.precipitation_mm == 100.0
    assert apr_in.excluded_dubious_count == 0
    assert apr_in.excluded_bad_count == 1


def test_climogram_marks_current_month_as_partial() -> None:
    # Today is 2026-06-28; 25 days out of 30 = 83.3%, still ongoing month -> partial
    samples = _month_samples(2026, 6, list(range(1, 26)), precip=1.0, tmax=22.0, tmin=9.0)

    result = compute_climogram(
        source_code="ledesma",
        external_code="1101",
        station_name="San Antonio",
        samples=samples,
        year=2026,
        today=date(2026, 6, 28),
    )

    jun = result.months[5]
    assert jun.is_current_month is True
    assert jun.precipitation_status == "partial"
    assert jun.precipitation_mm == 25.0
    assert result.annual_precipitation_is_partial is True


def test_climogram_hides_when_precipitation_or_temperature_missing() -> None:
    only_temp = [
        DailyObservationSample(date(2025, 1, d), TMAX_CODE, 30.0, "measured")
        for d in range(1, 29)
    ]
    res = compute_climogram(
        source_code="test",
        external_code="1",
        station_name="Solo Temp",
        samples=only_temp,
        year=2025,
        today=date(2026, 1, 1),
    )
    assert res.available is False
    assert "precipitación diaria" in res.missing_requirements

    only_precip = [
        DailyObservationSample(date(2025, 1, d), PRECIP_CODE, 5.0, "measured")
        for d in range(1, 29)
    ]
    res2 = compute_climogram(
        source_code="test",
        external_code="2",
        station_name="Solo Lluvia",
        samples=only_precip,
        year=2025,
        today=date(2026, 1, 1),
    )
    assert res2.available is False
    assert "temperatura diaria (máxima/mínima)" in res2.missing_requirements


def test_climogram_totals_match_raw_daily_series_with_variable_values() -> None:
    # Check exact arithmetic agreement on a full 28-day February
    daily_precip = [0.0 if i % 3 else float(i) for i in range(1, 29)]
    daily_tmax = [25.0 + (i % 5) for i in range(1, 29)]
    daily_tmin = [14.0 + (i % 4) for i in range(1, 29)]
    samples: list[DailyObservationSample] = []
    for i in range(28):
        dt = date(2025, 2, i + 1)
        samples.append(DailyObservationSample(dt, PRECIP_CODE, daily_precip[i], "measured"))
        samples.append(DailyObservationSample(dt, TMAX_CODE, daily_tmax[i], "measured"))
        samples.append(DailyObservationSample(dt, TMIN_CODE, daily_tmin[i], "measured"))

    res = compute_climogram(
        source_code="ledesma",
        external_code="1101",
        station_name="San Antonio",
        samples=samples,
        year=2025,
        today=date(2026, 1, 1),
    )
    feb = res.months[1]
    assert feb.precipitation_mm == round(sum(daily_precip), 2)
    assert feb.tmax_mean_c == round(sum(daily_tmax) / 28, 2)
    assert feb.tmin_mean_c == round(sum(daily_tmin) / 28, 2)
    assert res.annual_precipitation_mm == round(sum(daily_precip), 2)
    assert res.annual_precipitation_is_partial is True  # other 11 months empty
