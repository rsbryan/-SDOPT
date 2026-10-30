import numpy as np
import pandas as pd

from sdopt_model import features
from sdopt_model.train import chronological_split


def _hourly(values, start="2020-01-01", column="v"):
    index = pd.date_range(start, periods=len(values), freq="h", tz="UTC")
    return pd.DataFrame({column: values}, index=index)


def _labels(times):
    return pd.DataFrame({
        "station": ["IB-030"] * len(times),
        "collection_time": pd.to_datetime(times),
        "exceeds": [0] * len(times),
        "value": [1.0] * len(times),
    })


def _drivers(n=200):
    waves = _hourly(np.linspace(-0.01, 0.01, n), column="waveSxy")
    waves["waveHs"] = np.linspace(0.5, 2.0, n)
    waves["waveTp"] = 12.0
    waves["waveDp"] = 250.0
    river = _hourly(np.arange(n, dtype=float), column="discharge_cfs")
    # Rain on day 1 and day 4 only, so the 1, 3 and 7 day windows differ.
    rain = pd.DataFrame(
        {"precip_mm": [20.0, 0.0, 0.0, 5.0, 0.0, 0.0, 0.0, 0.0]},
        index=pd.date_range("2020-01-01", periods=8, freq="D", tz="UTC"),
    )
    tide = _hourly(np.sin(np.linspace(0, 8 * np.pi, n)), column="tide_m")
    return waves, river, rain, tide


def test_window_features_only_look_backwards():
    waves, river, rain, tide = _drivers()
    # A sample at hour 50; the river series equals its own hour index, so a
    # forward-looking mean would exceed 50.
    table = features.build(_labels(["2020-01-03 02:00"]), waves, river, rain, tide)
    assert table["river_now"].iloc[0] == 50.0
    assert table["river_mean_24h"].iloc[0] < 50.0
    assert table["river_max_24h"].iloc[0] == 50.0


def test_rain_windows_accumulate_over_the_right_span():
    waves, river, rain, tide = _drivers()
    table = features.build(_labels(["2020-01-04 12:00"]), waves, river, rain, tide)
    assert table["rain_1d"].iloc[0] == 5.0
    assert table["rain_3d"].iloc[0] == 5.0, "the 20 mm on day 1 is outside a 72 h window"
    assert table["rain_7d"].iloc[0] == 25.0
    assert table["rained_3d"].iloc[0] == 1.0


def test_sxy_sign_is_preserved_and_direction_flag_follows_it():
    waves, river, rain, tide = _drivers()
    early = features.build(_labels(["2020-01-01 05:00"]), waves, river, rain, tide)
    late = features.build(_labels(["2020-01-08 00:00"]), waves, river, rain, tide)
    assert early["sxy_mean_24h"].iloc[0] < 0
    assert early["northward_24h"].iloc[0] == 0.0
    assert late["sxy_mean_24h"].iloc[0] > 0
    assert late["northward_24h"].iloc[0] == 1.0
    assert early["sxy_abs_24h"].iloc[0] > 0


def test_every_declared_feature_column_is_produced():
    waves, river, rain, tide = _drivers()
    table = features.build(_labels(["2020-01-05 09:00"]), waves, river, rain, tide)
    missing = [c for c in features.FEATURE_COLUMNS if c not in table.columns]
    assert missing == []


def test_seasonal_encoding_wraps_around_the_year():
    waves, river, rain, tide = _drivers()
    table = features.build(_labels(["2020-01-01 00:00"]), waves, river, rain, tide)
    assert table["doy_cos"].iloc[0] > 0.99


def test_chronological_split_never_puts_later_rows_in_training():
    df = pd.DataFrame({
        "time": pd.date_range("2020-01-01", periods=100, freq="D", tz="UTC"),
        "exceeds": [0, 1] * 50,
    })
    train, test = chronological_split(df, test_fraction=0.25)
    assert len(train) == 75 and len(test) == 25
    assert train["time"].max() < test["time"].min()


def test_join_survives_a_filtered_non_contiguous_label_index():
    """
    Labels are filtered by analyte and date upstream, which leaves gaps in the
    index. An earlier version placed join results by index label and silently
    returned NaN for most rows.
    """
    waves, river, rain, tide = _drivers()
    labels = _labels(["2020-01-02 06:00", "2020-01-03 06:00", "2020-01-04 06:00"])
    labels.index = [7, 19, 33]
    table = features.build(labels, waves, river, rain, tide)
    assert table[features.FEATURE_COLUMNS].notna().all().all()
    assert table["river_now"].tolist() == [30.0, 54.0, 78.0]
