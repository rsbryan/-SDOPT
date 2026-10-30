"""Shared configuration: stations, thresholds, paths, and study period."""

from __future__ import annotations

from pathlib import Path

DATA_DIR = Path(__file__).resolve().parents[1] / "data"
RAW_DIR = DATA_DIR / "raw"
PROCESSED_DIR = DATA_DIR / "processed"

STUDY_START = "2010-01-01"
STUDY_END = "2026-09-01"

# South county monitoring stations, ordered south to north.
STATIONS: dict[str, str] = {
    "IB-010": "Border Fence N Side",
    "IB-020": "Monument Rd.",
    "IB-030": "Tijuana Estuary mouth",
    "IB-040": "3/4 mi. N of TJ River",
    "IB-050": "End of Seacoast Dr",
    "EH-010": "Cortez Ave",
    "EH-030": "Imperial Beach Pier",
    "IB-060": "Carnation Ave.",
    "IB-068": "Silver Strand Guard Shack",
    "IB-069": "Silver Strand mid",
    "IB-070": "Silver Strand N End",
    "IB-079": "Avenida Lunar",
    "IB-080": "Coronado south",
    "EH-050": "Coronado Main Lifeguard Tower",
    "EH-060": "Coronado North Beach",
    "EH-070": "Tidelands Park",
}

# California single-sample maximum standards, culture-based methods only.
# Units are MPN/100 mL or CFU/100 mL; ddPCR copies/100 mL are on a different
# scale and share no threshold, so they are excluded from the label set.
SINGLE_SAMPLE_LIMITS: dict[str, float] = {
    "Enterococcus": 104.0,
    "Coliform, Fecal": 400.0,
    "Coliform, Total": 10000.0,
}
CULTURE_UNITS = ("MPN/100 mL", "CFU/100 mL")

PRIMARY_ANALYTE = "Enterococcus"

# CDIP MOP alongshore model point off the Imperial Beach pier. All south county
# stations lie within about 20 km of it and share the same offshore swell, so a
# single point supplies the wave forcing; per-station models absorb the
# differences in shore orientation.
MOP_SITE = "D0050"

# IBWC gauge on the Tijuana River at the international boundary.
IBWC_LOCATION = "11013300"

# NOAA CO-OPS tide station, San Diego Bay.
TIDE_STATION = "9410170"

# NOAA GHCN daily station, San Diego International Airport.
GHCN_STATION = "USW00023188"
