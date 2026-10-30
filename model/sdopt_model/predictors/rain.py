"""
Daily precipitation from the NOAA NCEI GHCN-Daily access service.

Rain is the classic driver of stormwater-borne bacteria, and it is the standard
predictor in published beach-quality models, so it anchors the wet-weather
signal that the wave and river terms cannot explain on their own.
"""

from __future__ import annotations

from io import StringIO
from pathlib import Path

import pandas as pd

from ..config import GHCN_STATION, RAW_DIR
from ..http import get_text

ACCESS_URL = "https://www.ncei.noaa.gov/access/services/data/v1"
TENTHS_MM_TO_MM = 0.1


def _url(station: str, start: str, end: str) -> str:
    from urllib.parse import urlencode

    params = {
        "dataset": "daily-summaries",
        "stations": station,
        "dataTypes": "PRCP",
        "startDate": start,
        "endDate": end,
        "format": "csv",
        "units": "metric",
    }
    return f"{ACCESS_URL}?{urlencode(params)}"


def parse_csv(text: str) -> pd.DataFrame:
    df = pd.read_csv(StringIO(text))
    if "PRCP" not in df.columns:
        raise ValueError("GHCN response has no PRCP column")
    df["date"] = pd.to_datetime(df["DATE"]).dt.tz_localize("UTC")
    df["precip_mm"] = pd.to_numeric(df["PRCP"], errors="coerce").fillna(0.0)
    return df[["date", "precip_mm"]].sort_values("date").reset_index(drop=True)


def download(start: str, end: str, station: str = GHCN_STATION, out_path: Path | None = None) -> Path:
    df = parse_csv(get_text(_url(station, start, end)))
    out_path = out_path or RAW_DIR / "ghcn_precip.csv.gz"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(out_path, index=False)
    return out_path


def load(path: Path) -> pd.DataFrame:
    return pd.read_csv(path, parse_dates=["date"]).set_index("date").sort_index()
