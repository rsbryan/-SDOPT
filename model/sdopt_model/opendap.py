"""Minimal reader for OPeNDAP `.ascii` responses.

Avoids a NetCDF client dependency: THREDDS will serve any variable subset as
plain text, which is enough for the scalar time series this model needs.
"""

from __future__ import annotations

import re

import numpy as np

from .http import get_text
_ARRAY_HEADER = re.compile(r"^(\w+)\[\d+\]$")
_SCALAR = re.compile(r"^(\w+),\s*(.+)$")


def parse_ascii(text: str) -> dict[str, np.ndarray]:
    """Parse arrays and scalars out of an OPeNDAP ascii payload."""
    separator = text.find("---")
    if separator < 0:
        raise ValueError("OPeNDAP ascii response has no data separator")
    lines = text[separator:].split("\n")[1:]
    out: dict[str, np.ndarray] = {}
    index = 0
    while index < len(lines):
        line = lines[index].strip()
        if not line:
            index += 1
            continue
        array_match = _ARRAY_HEADER.match(line)
        if array_match and index + 1 < len(lines):
            values = [v.strip() for v in lines[index + 1].split(",")]
            out[array_match.group(1)] = np.array(values, dtype=float)
            index += 2
            continue
        scalar_match = _SCALAR.match(line)
        if scalar_match:
            try:
                out[scalar_match.group(1)] = np.array([float(scalar_match.group(2))])
            except ValueError:
                pass
        index += 1
    return out


def fetch_ascii(url: str) -> dict[str, np.ndarray]:
    return parse_ascii(get_text(url))


def dataset_length(base_url: str, dimension: str = "waveTime") -> int:
    """Read a dimension length from the dataset's DDS."""
    dds = get_text(f"{base_url}.dds")
    match = re.search(rf"{dimension}\[{dimension} = (\d+)\]", dds)
    if not match:
        raise ValueError(f"could not read {dimension} length from DDS")
    return int(match.group(1))
