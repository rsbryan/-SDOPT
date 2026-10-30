"""Reporting helpers: driver attribution, calibration, and skill summaries."""

from __future__ import annotations

import numpy as np
import pandas as pd

from .train import StationResult

DRIVER_PREFIXES: dict[str, tuple[str, ...]] = {
    "waves": ("sxy", "hs", "tp", "dp", "northward"),
    "river": ("river", "log_river"),
    "rain": ("rain", "rained"),
    "tide": ("tide",),
    "season": ("doy", "hour"),
}


def driver_of(feature: str) -> str:
    for driver, prefixes in DRIVER_PREFIXES.items():
        if feature.startswith(prefixes):
            return driver
    return "other"


def importance_frame(results: list[StationResult]) -> pd.DataFrame:
    """Permutation importance per station and feature, as AUC lost when shuffled."""
    return pd.DataFrame({r.station: r.importances for r in results}).fillna(0.0)


def driver_attribution(results: list[StationResult]) -> pd.DataFrame:
    """
    Share of each station's predictive signal carried by each driver group.

    Negative importances are clipped to zero: a feature whose shuffling
    improves the score carries no signal, and letting it net out against real
    contributions would distort the shares.
    """
    imp = importance_frame(results).clip(lower=0.0)
    grouped = imp.groupby(driver_of).sum()
    totals = grouped.sum(axis=0).replace(0.0, np.nan)
    return (grouped / totals).T.sort_index()


def reliability(y_true: np.ndarray, probability: np.ndarray, bins: int = 10) -> pd.DataFrame:
    """Observed exceedance rate against predicted probability, for calibration."""
    edges = np.linspace(0.0, 1.0, bins + 1)
    index = np.clip(np.digitize(probability, edges[1:-1]), 0, bins - 1)
    rows = []
    for b in range(bins):
        mask = index == b
        if not mask.any():
            continue
        rows.append({
            "bin_low": edges[b],
            "bin_high": edges[b + 1],
            "n": int(mask.sum()),
            "predicted": float(probability[mask].mean()),
            "observed": float(np.asarray(y_true)[mask].mean()),
        })
    return pd.DataFrame(rows)


def skill_summary(results: list[StationResult]) -> pd.DataFrame:
    """Model skill next to the rain-only and climatology baselines."""
    return pd.DataFrame([
        {
            "station": r.station,
            "n_test": r.n_test,
            "base_rate": round(r.base_rate, 3),
            "roc_auc": round(r.roc_auc, 3),
            "rain_only_auc": round(r.rain_only_auc, 3),
            "auc_gain": round(r.roc_auc - r.rain_only_auc, 3),
            "brier_skill": round(r.brier_skill, 3),
        }
        for r in results
    ]).sort_values("auc_gain", ascending=False)
