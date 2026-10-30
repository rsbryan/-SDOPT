"""Assemble the modelling table from the cached raw downloads."""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from . import ceden, features
from .config import MOP_SITE, PRIMARY_ANALYTE, PROCESSED_DIR, RAW_DIR, STUDY_START
from .predictors import rain, river, tide, waves

RAW_FILES = {
    "labels": "ceden_fib.csv",
    "waves": f"mop_{MOP_SITE}.csv.gz",
    "river": "ibwc_discharge.csv.gz",
    "rain": "ghcn_precip.csv.gz",
    "tide": "noaa_tide.csv.gz",
}


def missing_inputs(raw_dir: Path = RAW_DIR) -> list[str]:
    return [name for name, f in RAW_FILES.items() if not (raw_dir / f).exists()]


def build(
    analyte: str = PRIMARY_ANALYTE,
    raw_dir: Path = RAW_DIR,
    out_path: Path | None = None,
) -> pd.DataFrame:
    """Join labels to drivers and persist the result."""
    absent = missing_inputs(raw_dir)
    if absent:
        raise FileNotFoundError(f"missing raw downloads: {', '.join(absent)}. Run download first.")

    labels = ceden.load(raw_dir / RAW_FILES["labels"])
    labels = labels[labels["analyte"] == analyte]
    labels = labels[labels["sample_date"] >= pd.Timestamp(STUDY_START)].reset_index(drop=True)

    table = features.build(
        labels,
        waves.load(raw_dir / RAW_FILES["waves"]),
        river.load(raw_dir / RAW_FILES["river"]),
        rain.load(raw_dir / RAW_FILES["rain"]),
        tide.load(raw_dir / RAW_FILES["tide"]),
    )
    out_path = out_path or PROCESSED_DIR / f"dataset_{analyte.replace(', ', '_').lower()}.csv.gz"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    table.to_csv(out_path, index=False)
    return table


def load(path: Path) -> pd.DataFrame:
    return pd.read_csv(path, parse_dates=["time", "sample_date", "collection_time"])
