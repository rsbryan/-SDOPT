"""
Fecal indicator bacteria labels from the CEDEN "Safe to Swim" dataset.

Published on data.ca.gov as three CKAN resources split by era. The datastore
SQL endpoint filters server side, which avoids pulling multi-gigabyte CSVs.
"""

from __future__ import annotations

import io
import urllib.parse
from pathlib import Path

import pandas as pd

from .config import CULTURE_UNITS, RAW_DIR, SINGLE_SAMPLE_LIMITS, STATIONS
from .http import get_json

CKAN_SQL_URL = "https://data.ca.gov/api/3/action/datastore_search_sql"

# CKAN resource ids, keyed by the first year each one covers.
RESOURCES: list[tuple[int, str]] = [
    (1998, "1d333989-559a-433f-b93f-bb43d21da2b9"),
    (2010, "04d98c22-5523-4cc1-86e7-3a6abf40bb60"),
    (2020, "15a63495-8d9f-4a49-b43a-3092ef3106b9"),
]

COLUMNS = [
    "StationCode", "StationName", "TargetLatitude", "TargetLongitude",
    "SampleDate", "CollectionTime", "Analyte", "MethodName", "Unit",
    "Result", "ResultSub", "ResultQualCode", "MDL", "RL", "LocationCode",
    "MatrixName", "Program", "DataSource", "QACode", "DataQuality",
]

REQUEST_TIMEOUT_S = 900


def _resource_for_year(year: int) -> str:
    chosen = RESOURCES[0][1]
    for start, resource in RESOURCES:
        if year >= start:
            chosen = resource
    return chosen


def _build_sql(resource: str, year: int) -> str:
    cols = ", ".join(f'"{c}"' for c in COLUMNS)
    stations = ", ".join(f"'{s}'" for s in STATIONS)
    return (
        f'SELECT {cols} FROM "{resource}" '
        f'WHERE "StationCode" IN ({stations}) '
        f"AND \"MatrixName\"='samplewater' "
        f"AND \"SampleDate\" >= '{year}-01-01' "
        f"AND \"SampleDate\" < '{year + 1}-01-01'"
    )


def fetch_year(year: int) -> pd.DataFrame:
    """Download one calendar year of samples for the configured stations."""
    sql = _build_sql(_resource_for_year(year), year)
    url = f"{CKAN_SQL_URL}?{urllib.parse.urlencode({'sql': sql})}"
    payload = get_json(url, timeout=REQUEST_TIMEOUT_S)
    if not payload.get("success"):
        raise RuntimeError(f"CKAN query failed for {year}: {payload.get('error')}")
    return pd.DataFrame(payload["result"]["records"])


def download(years: range, out_path: Path | None = None) -> Path:
    """Download every year and write one CSV. Returns the written path."""
    frames = [fetch_year(year) for year in years]
    frames = [f for f in frames if not f.empty]
    if not frames:
        raise RuntimeError("CEDEN returned no rows for any requested year")
    combined = pd.concat(frames, ignore_index=True)
    out_path = out_path or RAW_DIR / "ceden_fib.csv"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    combined.to_csv(out_path, index=False)
    return out_path


def load(path: Path | str) -> pd.DataFrame:
    """Read a downloaded CSV with the columns typed the way the model needs."""
    if isinstance(path, (str, Path)) and Path(path).exists():
        raw = pd.read_csv(path, low_memory=False)
    else:
        raw = pd.read_csv(io.StringIO(str(path)))
    return clean(raw)


def clean(raw: pd.DataFrame) -> pd.DataFrame:
    """
    Reduce the CEDEN extract to one labelled observation per station, date and
    analyte.

    ResultSub is used rather than Result because CEDEN has already substituted
    non-detects there. Only culture-based units carry a comparable single-sample
    standard, so ddPCR copies are dropped.
    """
    df = raw.copy()
    df = df[df["Analyte"].isin(SINGLE_SAMPLE_LIMITS)]
    df = df[df["Unit"].isin(CULTURE_UNITS)]
    df["ResultSub"] = pd.to_numeric(df["ResultSub"], errors="coerce")
    df = df.dropna(subset=["ResultSub"])
    df = df[df["ResultSub"] >= 0]

    df["sample_date"] = pd.to_datetime(df["SampleDate"], errors="coerce").dt.normalize()
    df = df.dropna(subset=["sample_date"])
    df["collection_time"] = _collection_datetime(df)

    limits = df["Analyte"].map(SINGLE_SAMPLE_LIMITS)
    df["exceeds"] = (df["ResultSub"] > limits).astype(int)

    keep = [
        "StationCode", "Analyte", "sample_date", "collection_time",
        "ResultSub", "Unit", "MethodName", "exceeds",
    ]
    df = df[keep].rename(columns={"StationCode": "station", "Analyte": "analyte", "ResultSub": "value"})

    # Several labs occasionally report a station twice on one day. Take the
    # higher reading, which is the one that would drive a posting decision.
    df = (
        df.sort_values("value")
        .groupby(["station", "analyte", "sample_date"], as_index=False)
        .last()
    )
    return df.sort_values(["station", "analyte", "sample_date"]).reset_index(drop=True)


def _collection_datetime(df: pd.DataFrame) -> pd.Series:
    """
    CEDEN stores the clock time on a 1900-01-01 placeholder date. Combine it
    with the sample date; fall back to 09:00 local when it is missing, which is
    the routine morning sampling hour.
    """
    times = pd.to_datetime(df["CollectionTime"], errors="coerce")
    hours = times.dt.hour.fillna(9).astype(int)
    minutes = times.dt.minute.fillna(0).astype(int)
    return df["sample_date"] + pd.to_timedelta(hours, unit="h") + pd.to_timedelta(minutes, unit="m")
