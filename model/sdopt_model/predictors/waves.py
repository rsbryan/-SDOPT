"""
Nearshore wave forcing from the CDIP MOP alongshore model.

MOP transforms the offshore buoy spectrum to a 10 m depth site including
island and headland sheltering, and publishes the alongshore radiation stress
directly. That stress, not the raw swell direction, is what drives the
longshore current that carries the plume, so it is the physically meaningful
predictor.
"""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from ..config import MOP_SITE, RAW_DIR
from ..opendap import dataset_length, fetch_ascii

THREDDS_BASE = "https://thredds.cdip.ucsd.edu/thredds/dodsC/cdip/model/MOP_alongshore"
VARIABLES = ["waveTime", "waveFlagPrimary", "waveHs", "waveTp", "waveDp", "waveDm", "waveSxy"]
CHUNK = 20000
GOOD_FLAG = 1


def _chunk_url(dataset: str, start: int, stop: int) -> str:
    span = f"[{start}:1:{stop}]"
    query = ",".join(f"{v}{span}" for v in VARIABLES)
    return f"{THREDDS_BASE}/{dataset}.nc.ascii?{query}"


def fetch_series(dataset: str) -> pd.DataFrame:
    """Download one MOP dataset in chunks and return an hourly frame."""
    base = f"{THREDDS_BASE}/{dataset}.nc"
    length = dataset_length(base)
    frames = []
    for start in range(0, length, CHUNK):
        stop = min(start + CHUNK, length) - 1
        data = fetch_ascii(_chunk_url(dataset, start, stop))
        frames.append(pd.DataFrame({v: data[v] for v in VARIABLES}))
    df = pd.concat(frames, ignore_index=True)
    df["time"] = pd.to_datetime(df["waveTime"], unit="s", utc=True)
    df["good"] = df["waveFlagPrimary"] == GOOD_FLAG
    return df.drop(columns=["waveTime", "waveFlagPrimary"])


def download(site: str = MOP_SITE, out_path: Path | None = None) -> Path:
    """Combine the hindcast and the nowcast into one continuous series."""
    parts = [fetch_series(f"{site}_hindcast"), fetch_series(f"{site}_nowcast")]
    combined = pd.concat(parts, ignore_index=True)
    combined = (
        combined.sort_values("time")
        .drop_duplicates(subset="time", keep="last")
        .reset_index(drop=True)
    )
    out_path = out_path or RAW_DIR / f"mop_{site}.csv.gz"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    combined.to_csv(out_path, index=False)
    return out_path


def load(path: Path) -> pd.DataFrame:
    df = pd.read_csv(path, parse_dates=["time"])
    df.loc[~df["good"], ["waveHs", "waveTp", "waveDp", "waveDm", "waveSxy"]] = pd.NA
    return df.drop(columns=["good"]).set_index("time").sort_index()
