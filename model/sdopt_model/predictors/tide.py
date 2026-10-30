"""
Tide predictions from NOAA CO-OPS.

Predictions rather than observations, because the model must run on future
dates as well as past ones, and the astronomical tide is identical either way.
"""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from ..config import RAW_DIR, TIDE_STATION
from ..http import get_json

DATAGETTER_URL = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"
INTERVAL_MINUTES = "h"
CHUNK_DAYS = 300


def _url(station: str, start: pd.Timestamp, end: pd.Timestamp) -> str:
    from urllib.parse import urlencode

    params = {
        "station": station,
        "product": "predictions",
        "datum": "MLLW",
        "time_zone": "gmt",
        "units": "metric",
        "interval": INTERVAL_MINUTES,
        "format": "json",
        "begin_date": start.strftime("%Y%m%d"),
        "end_date": end.strftime("%Y%m%d"),
    }
    return f"{DATAGETTER_URL}?{urlencode(params)}"


def parse_json(payload: dict) -> pd.DataFrame:
    if "error" in payload:
        raise ValueError(f"NOAA tides: {payload['error'].get('message')}")
    records = payload.get("predictions")
    if not records:
        raise ValueError("NOAA tides returned no predictions")
    df = pd.DataFrame(records)
    df["time"] = pd.to_datetime(df["t"], utc=True)
    df["tide_m"] = pd.to_numeric(df["v"], errors="coerce")
    return df[["time", "tide_m"]]


def download(start: str, end: str, station: str = TIDE_STATION, out_path: Path | None = None) -> Path:
    frames = []
    cursor = pd.Timestamp(start, tz="UTC")
    stop = pd.Timestamp(end, tz="UTC")
    while cursor < stop:
        chunk_end = min(cursor + pd.Timedelta(days=CHUNK_DAYS), stop)
        frames.append(parse_json(get_json(_url(station, cursor, chunk_end))))
        cursor = chunk_end + pd.Timedelta(days=1)
    combined = (
        pd.concat(frames, ignore_index=True)
        .sort_values("time")
        .drop_duplicates(subset="time")
        .reset_index(drop=True)
    )
    out_path = out_path or RAW_DIR / "noaa_tide.csv.gz"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    combined.to_csv(out_path, index=False)
    return out_path


def load(path: Path) -> pd.DataFrame:
    return pd.read_csv(path, parse_dates=["time"]).set_index("time").sort_index()
