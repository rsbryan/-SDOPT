"""
Join the bacteria labels to the environmental drivers.

Every predictor is evaluated over windows that end at the moment the sample was
collected, so nothing after the sample can leak into its features.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

HOUR = pd.Timedelta(hours=1)

# Windows, in hours, over which each driver is summarised before a sample.
WAVE_WINDOWS_H = (6, 24, 72)
RIVER_WINDOWS_H = (24, 72, 168)
RAIN_WINDOWS_D = (1, 3, 7, 14)

DAYS_PER_YEAR = 365.25


def _as_of(
    frame: pd.DataFrame,
    times: pd.Series,
    direction: str,
    tolerance: pd.Timedelta | None = None,
) -> np.ndarray:
    """
    As-of join a driver onto sample times, returned in the caller's row order.

    Results are placed by position rather than by index label, because the
    label frame is filtered upstream and so carries a gappy index that would
    not line up with the join result.
    """
    lookup = pd.DataFrame({"time": pd.to_datetime(pd.Series(times).to_numpy(), utc=True)})
    lookup["_row"] = np.arange(len(lookup))
    lookup = lookup.sort_values("time")
    merged = pd.merge_asof(
        lookup, frame.sort_index(), left_on="time", right_index=True,
        direction=direction, tolerance=tolerance,
    )
    out = np.full(len(lookup), np.nan)
    out[merged["_row"].to_numpy()] = merged["value"].to_numpy(dtype=float)
    return out


def _window_stat(series: pd.Series, times: pd.Series, hours: int, how: str) -> np.ndarray:
    """
    Aggregate `series` over the `hours` preceding each timestamp in `times`.

    Implemented as a rolling aggregate on the driver's own index followed by an
    as-of join, so cost stays linear rather than one slice per sample.
    """
    rolled = series.rolling(f"{hours}h", min_periods=1).agg(how)
    return _as_of(pd.DataFrame({"value": rolled}), times, direction="backward")


def _instant(series: pd.Series, times: pd.Series, tolerance_h: int = 3) -> np.ndarray:
    """Value of a driver at (or just before) each sample time."""
    return _as_of(
        pd.DataFrame({"value": series}), times,
        direction="nearest", tolerance=pd.Timedelta(hours=tolerance_h),
    )


def build(
    labels: pd.DataFrame,
    waves: pd.DataFrame,
    river: pd.DataFrame,
    rain: pd.DataFrame,
    tide: pd.DataFrame,
) -> pd.DataFrame:
    """
    Assemble the model matrix.

    `labels` needs `station`, `collection_time`, `exceeds` and `value`. The
    driver frames are indexed by UTC timestamp.
    """
    out = labels.copy()
    times = pd.to_datetime(out["collection_time"], utc=True)
    out["time"] = times

    # Waves. Sxy is signed: positive drives the plume north toward Imperial
    # Beach, so its sign matters and it is kept alongside its magnitude.
    for hours in WAVE_WINDOWS_H:
        out[f"sxy_mean_{hours}h"] = _window_stat(waves["waveSxy"], times, hours, "mean")
        out[f"hs_mean_{hours}h"] = _window_stat(waves["waveHs"], times, hours, "mean")
    out["sxy_now"] = _instant(waves["waveSxy"], times)
    out["hs_now"] = _instant(waves["waveHs"], times)
    out["tp_now"] = _instant(waves["waveTp"], times)
    out["dp_now"] = _instant(waves["waveDp"], times)
    out["sxy_abs_24h"] = np.abs(out["sxy_mean_24h"])
    out["northward_24h"] = (out["sxy_mean_24h"] > 0).astype(float)

    # River. Discharge is heavily skewed, so a log transform is carried too.
    for hours in RIVER_WINDOWS_H:
        out[f"river_mean_{hours}h"] = _window_stat(river["discharge_cfs"], times, hours, "mean")
        out[f"river_max_{hours}h"] = _window_stat(river["discharge_cfs"], times, hours, "max")
    out["river_now"] = _instant(river["discharge_cfs"], times)
    out["log_river_24h"] = np.log1p(out["river_mean_24h"].clip(lower=0))

    # Rain, summed over the days before the sample.
    daily = rain["precip_mm"]
    for days in RAIN_WINDOWS_D:
        out[f"rain_{days}d"] = _window_stat(daily, times, days * 24, "sum")
    out["rained_3d"] = (out["rain_3d"] > 1.0).astype(float)

    # Tide at the moment of collection, plus its recent change, which
    # distinguishes a draining ebb from a flooding tide.
    out["tide_m"] = _instant(tide["tide_m"], times)
    tide_3h_ago = _instant(tide["tide_m"], times - pd.Timedelta(hours=3))
    out["tide_change_3h"] = out["tide_m"] - tide_3h_ago

    # Season and time of day.
    day_of_year = times.dt.dayofyear.to_numpy()
    out["doy_sin"] = np.sin(2 * np.pi * day_of_year / DAYS_PER_YEAR)
    out["doy_cos"] = np.cos(2 * np.pi * day_of_year / DAYS_PER_YEAR)
    out["hour"] = times.dt.hour.to_numpy()
    out["year"] = times.dt.year.to_numpy()

    return out


FEATURE_COLUMNS: list[str] = (
    [f"sxy_mean_{h}h" for h in WAVE_WINDOWS_H]
    + [f"hs_mean_{h}h" for h in WAVE_WINDOWS_H]
    + ["sxy_now", "hs_now", "tp_now", "dp_now", "sxy_abs_24h", "northward_24h"]
    + [f"river_mean_{h}h" for h in RIVER_WINDOWS_H]
    + [f"river_max_{h}h" for h in RIVER_WINDOWS_H]
    + ["river_now", "log_river_24h"]
    + [f"rain_{d}d" for d in RAIN_WINDOWS_D]
    + ["rained_3d", "tide_m", "tide_change_3h", "doy_sin", "doy_cos", "hour"]
)
