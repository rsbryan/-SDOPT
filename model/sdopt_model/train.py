"""
Per-station gradient boosting for bacteria exceedance.

The split is chronological, never random: a random split would let a model see
conditions from the same storm on both sides of the split and report a skill it
does not have in operation.
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score

from .features import FEATURE_COLUMNS

TEST_FRACTION = 0.25
MIN_SAMPLES = 300
MIN_POSITIVES = 25
RANDOM_STATE = 0
CALIBRATION_FOLDS = 3

MODEL_PARAMS = dict(
    max_iter=300,
    learning_rate=0.06,
    max_leaf_nodes=15,
    min_samples_leaf=25,
    l2_regularization=1.0,
    early_stopping=True,
    validation_fraction=0.15,
    random_state=RANDOM_STATE,
)


@dataclass
class StationResult:
    station: str
    n_train: int
    n_test: int
    base_rate: float
    roc_auc: float
    average_precision: float
    brier: float
    brier_baseline: float
    rain_only_auc: float
    split_date: pd.Timestamp
    importances: dict[str, float] = field(default_factory=dict)

    @property
    def brier_skill(self) -> float:
        """Fraction of the climatology Brier score removed. Positive is better."""
        if self.brier_baseline <= 0:
            return float("nan")
        return 1.0 - self.brier / self.brier_baseline


def chronological_split(df: pd.DataFrame, test_fraction: float = TEST_FRACTION):
    ordered = df.sort_values("time")
    cut = int(len(ordered) * (1 - test_fraction))
    return ordered.iloc[:cut], ordered.iloc[cut:]


def _fit(train: pd.DataFrame, columns: list[str]) -> CalibratedClassifierCV:
    """
    Fit a boosted tree and wrap it in isotonic calibration, so the output can be
    read as a probability rather than an unscaled score.
    """
    base = HistGradientBoostingClassifier(**MODEL_PARAMS)
    model = CalibratedClassifierCV(base, method="isotonic", cv=CALIBRATION_FOLDS)
    model.fit(train[columns], train["exceeds"])
    return model


def _permutation_importance(
    model, test: pd.DataFrame, columns: list[str], rng: np.random.Generator
) -> dict[str, float]:
    """Drop in ROC AUC when one column is shuffled. Cheap and model agnostic."""
    baseline = roc_auc_score(test["exceeds"], model.predict_proba(test[columns])[:, 1])
    out: dict[str, float] = {}
    for column in columns:
        shuffled = test.copy()
        shuffled[column] = rng.permutation(shuffled[column].to_numpy())
        score = roc_auc_score(test["exceeds"], model.predict_proba(shuffled[columns])[:, 1])
        out[column] = baseline - score
    return dict(sorted(out.items(), key=lambda kv: kv[1], reverse=True))


def train_station(
    df: pd.DataFrame,
    station: str,
    columns: list[str] | None = None,
    with_importance: bool = True,
) -> tuple[StationResult, CalibratedClassifierCV] | None:
    """
    Train one station. Returns None when the station lacks the data to support
    an honest evaluation, rather than reporting a metric from a handful of rows.
    """
    columns = columns or FEATURE_COLUMNS
    station_df = df[df["station"] == station].dropna(subset=["exceeds"])
    if len(station_df) < MIN_SAMPLES or station_df["exceeds"].sum() < MIN_POSITIVES:
        return None

    train, test = chronological_split(station_df)
    if test["exceeds"].nunique() < 2 or train["exceeds"].sum() < MIN_POSITIVES:
        return None

    model = _fit(train, columns)
    probability = model.predict_proba(test[columns])[:, 1]
    base_rate = float(train["exceeds"].mean())

    rain_columns = [c for c in columns if c.startswith("rain")]
    rain_model = _fit(train, rain_columns)
    rain_probability = rain_model.predict_proba(test[rain_columns])[:, 1]

    rng = np.random.default_rng(RANDOM_STATE)
    result = StationResult(
        station=station,
        n_train=len(train),
        n_test=len(test),
        base_rate=base_rate,
        roc_auc=float(roc_auc_score(test["exceeds"], probability)),
        average_precision=float(average_precision_score(test["exceeds"], probability)),
        brier=float(brier_score_loss(test["exceeds"], probability)),
        brier_baseline=float(brier_score_loss(test["exceeds"], np.full(len(test), base_rate))),
        rain_only_auc=float(roc_auc_score(test["exceeds"], rain_probability)),
        split_date=test["time"].min(),
        importances=_permutation_importance(model, test, columns, rng) if with_importance else {},
    )
    return result, model


def train_all(df: pd.DataFrame, columns: list[str] | None = None) -> tuple[list[StationResult], dict]:
    results: list[StationResult] = []
    models: dict = {}
    for station in sorted(df["station"].unique()):
        trained = train_station(df, station, columns)
        if trained is None:
            continue
        result, model = trained
        results.append(result)
        models[station] = model
    return results, models


def results_frame(results: list[StationResult]) -> pd.DataFrame:
    return pd.DataFrame(
        [
            {
                "station": r.station,
                "n_train": r.n_train,
                "n_test": r.n_test,
                "base_rate": round(r.base_rate, 3),
                "roc_auc": round(r.roc_auc, 3),
                "avg_precision": round(r.average_precision, 3),
                "brier": round(r.brier, 4),
                "brier_skill": round(r.brier_skill, 3),
                "rain_only_auc": round(r.rain_only_auc, 3),
            }
            for r in results
        ]
    ).sort_values("roc_auc", ascending=False)
