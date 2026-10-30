"""
Tijuana River discharge at the international boundary, from the IBWC Aquarius
portal's bulk CSV export.

`Discharge.Best Available` is used for history because it reaches back to 2000,
where the telemetry series only starts in 2020.
"""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from ..config import IBWC_LOCATION, RAW_DIR
from ..http import get_text

EXPORT_URL = "https://waterdata.ibwc.gov/AQWebPortal/Export/DataSet"
DATASET = f"Discharge.Best Available@{IBWC_LOCATION}"
CMS_TO_CFS = 35.3147
CHUNK_YEARS = 2


def _chunk_url(start: pd.Timestamp, end: pd.Timestamp) -> str:
    from urllib.parse import urlencode

    params = {
        "DataSet": DATASET,
        "ExportFormat": "csv",
        "Compressed": "false",
        "RoundData": "true",
        "Calendar": "CALENDARYEAR",
        "Timezone": "0",
        "DateRange": "Custom",
        "StartTime": start.strftime("%Y-%m-%dT%H:%M:%S"),
        "EndTime": end.strftime("%Y-%m-%dT%H:%M:%S"),
    }
    return f"{EXPORT_URL}?{urlencode(params)}"


def parse_csv(text: str) -> pd.DataFrame:
    """Extract timestamped discharge rows, ignoring the trailing disclaimer."""
    rows = []
    for line in text.splitlines():
        parts = line.split(",")
        if len(parts) < 2:
            continue
        stamp, value = parts[0].strip(), parts[1].strip()
        if len(stamp) != 19 or stamp[4] != "-" or stamp[10] != " ":
            continue
        try:
            rows.append((pd.Timestamp(stamp, tz="UTC"), float(value)))
        except ValueError:
            continue
    if not rows:
        raise ValueError("IBWC export contained no discharge rows")
    return pd.DataFrame(rows, columns=["time", "discharge_cms"])


def download(start: str, end: str, out_path: Path | None = None) -> Path:
    frames = []
    cursor = pd.Timestamp(start, tz="UTC")
    stop = pd.Timestamp(end, tz="UTC")
    while cursor < stop:
        chunk_end = min(cursor + pd.DateOffset(years=CHUNK_YEARS), stop)
        frames.append(parse_csv(get_text(_chunk_url(cursor, chunk_end))))
        cursor = chunk_end
    combined = (
        pd.concat(frames, ignore_index=True)
        .sort_values("time")
        .drop_duplicates(subset="time")
        .reset_index(drop=True)
    )
    combined["discharge_cfs"] = combined["discharge_cms"] * CMS_TO_CFS
    out_path = out_path or RAW_DIR / "ibwc_discharge.csv.gz"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    combined.to_csv(out_path, index=False)
    return out_path


def load(path: Path) -> pd.DataFrame:
    return pd.read_csv(path, parse_dates=["time"]).set_index("time").sort_index()
