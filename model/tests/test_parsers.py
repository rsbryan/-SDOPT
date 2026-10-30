import numpy as np
import pandas as pd
import pytest

from sdopt_model import ceden
from sdopt_model.opendap import parse_ascii
from sdopt_model.predictors import rain, river, tide

OPENDAP_SAMPLE = """Dataset {
    Int32 waveTime[waveTime = 3];
} test.nc;
---------------------------------------------
waveTime[3]
100, 200, 300

waveHs[3]
1.0, 1.5, 2.0

metaShoreNormal, 267.48
"""


def test_parse_ascii_reads_arrays_and_scalars():
    out = parse_ascii(OPENDAP_SAMPLE)
    assert out["waveTime"].tolist() == [100.0, 200.0, 300.0]
    assert out["waveHs"].tolist() == [1.0, 1.5, 2.0]
    assert out["metaShoreNormal"][0] == pytest.approx(267.48)


def test_parse_ascii_rejects_payload_without_data():
    with pytest.raises(ValueError, match="separator"):
        parse_ascii("Dataset { }")


def _ceden_row(**overrides):
    row = {
        "StationCode": "IB-030", "StationName": "n", "TargetLatitude": 32.5,
        "TargetLongitude": -117.1, "SampleDate": "2020-06-01T00:00:00",
        "CollectionTime": "1900-01-01 08:30:00", "Analyte": "Enterococcus",
        "MethodName": "Enterolert", "Unit": "MPN/100 mL", "Result": 50.0,
        "ResultSub": 50.0, "ResultQualCode": "=", "MDL": 10, "RL": 10,
        "LocationCode": "SurfZone", "MatrixName": "samplewater",
        "Program": "BeachWatch", "DataSource": "BeachWatch", "QACode": "NR",
        "DataQuality": "Unknown data quality",
    }
    row.update(overrides)
    return row


def test_clean_labels_exceedance_against_the_standard():
    raw = pd.DataFrame([
        _ceden_row(ResultSub=50.0),
        _ceden_row(ResultSub=200.0, SampleDate="2020-06-02T00:00:00"),
        _ceden_row(ResultSub=104.0, SampleDate="2020-06-03T00:00:00"),
    ])
    out = ceden.clean(raw)
    assert out["exceeds"].tolist() == [0, 1, 0], "threshold is exclusive at 104"


def test_clean_drops_ddpcr_and_other_units():
    raw = pd.DataFrame([
        _ceden_row(Unit="copies/100 mL", ResultSub=5000.0),
        _ceden_row(Unit="CFU/100 mL", ResultSub=5.0, SampleDate="2020-06-02T00:00:00"),
    ])
    out = ceden.clean(raw)
    assert len(out) == 1
    assert out.iloc[0]["Unit"] == "CFU/100 mL"


def test_clean_keeps_the_higher_of_two_readings_on_one_day():
    raw = pd.DataFrame([_ceden_row(ResultSub=10.0), _ceden_row(ResultSub=900.0)])
    out = ceden.clean(raw)
    assert len(out) == 1
    assert out.iloc[0]["value"] == 900.0
    assert out.iloc[0]["exceeds"] == 1


def test_clean_combines_collection_clock_time_with_sample_date():
    out = ceden.clean(pd.DataFrame([_ceden_row()]))
    assert out.iloc[0]["collection_time"] == pd.Timestamp("2020-06-01 08:30:00")


def test_clean_defaults_missing_collection_time_to_morning():
    out = ceden.clean(pd.DataFrame([_ceden_row(CollectionTime=None)]))
    assert out.iloc[0]["collection_time"] == pd.Timestamp("2020-06-01 09:00:00")


RIVER_CSV = """#Bulk Export - Points as recorded,
,11013300
,Tijuana River At International Boundary
Timestamp (UTC),Value (m^3/s)
2020-01-01 00:00:00,0.43
2020-01-01 00:15:00,1.20
"Data are provisional and subject to revision.",
"""


def test_river_parse_reads_rows_and_ignores_the_disclaimer():
    out = river.parse_csv(RIVER_CSV)
    assert len(out) == 2
    assert out["discharge_cms"].tolist() == [0.43, 1.20]


def test_river_parse_fails_loudly_on_an_empty_export():
    with pytest.raises(ValueError, match="no discharge rows"):
        river.parse_csv("Timestamp (UTC),Value\n")


def test_rain_parse_fills_missing_days_with_zero():
    out = rain.parse_csv("STATION,DATE,PRCP\nX,2020-01-01,5.1\nX,2020-01-02,\n")
    assert out["precip_mm"].tolist() == [5.1, 0.0]


def test_tide_parse_surfaces_api_errors():
    with pytest.raises(ValueError, match="nope"):
        tide.parse_json({"error": {"message": "nope"}})


def test_tide_parse_reads_predictions():
    out = tide.parse_json({"predictions": [{"t": "2020-01-01 00:00", "v": "1.23"}]})
    assert out.iloc[0]["tide_m"] == pytest.approx(1.23)
    assert out.iloc[0]["time"] == pd.Timestamp("2020-01-01 00:00", tz="UTC")
