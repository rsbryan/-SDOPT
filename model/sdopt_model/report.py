"""Write the training run's results to disk as CSV plus a short markdown summary."""

from __future__ import annotations

from pathlib import Path

import pandas as pd

from .config import STATIONS
from .evaluate import driver_attribution, importance_frame, skill_summary
from .train import StationResult, results_frame

SUMMARY_NAME = "report.md"


def write(results: list[StationResult], out_dir: Path) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    metrics = results_frame(results)
    attribution = driver_attribution(results)
    metrics.to_csv(out_dir / "station_metrics.csv", index=False)
    attribution.to_csv(out_dir / "driver_attribution.csv")
    importance_frame(results).to_csv(out_dir / "feature_importance.csv")
    skill_summary(results).to_csv(out_dir / "skill_vs_baselines.csv", index=False)

    path = out_dir / SUMMARY_NAME
    path.write_text(_markdown(metrics, attribution))
    return path


def _table(df: pd.DataFrame, index_label: str | None = None) -> str:
    """Render a small frame as a GitHub markdown table without pulling in tabulate."""
    frame = df.reset_index() if index_label else df
    if index_label:
        frame = frame.rename(columns={frame.columns[0]: index_label})
    header = [str(c) for c in frame.columns]
    rows = [["" if pd.isna(v) else str(v) for v in row] for row in frame.itertuples(index=False)]
    widths = [max(len(header[i]), *(len(r[i]) for r in rows)) if rows else len(header[i])
              for i in range(len(header))]
    def line(cells):
        return "| " + " | ".join(c.ljust(w) for c, w in zip(cells, widths)) + " |"
    out = [line(header), "|" + "|".join("-" * (w + 2) for w in widths) + "|"]
    out.extend(line(r) for r in rows)
    return "\n".join(out)


def _markdown(metrics: pd.DataFrame, attribution: pd.DataFrame) -> str:
    named = metrics.copy()
    named.insert(1, "name", [STATIONS.get(s, s) for s in named["station"]])
    lines = [
        "# Exceedance model results",
        "",
        f"Stations trained: {len(metrics)}. "
        f"Mean ROC AUC {metrics['roc_auc'].mean():.3f} against "
        f"{metrics['rain_only_auc'].mean():.3f} for a rain-only model on the same split.",
        "",
        "Evaluation is on the most recent quarter of each station's record, held out",
        "chronologically. Probabilities are isotonically calibrated.",
        "",
        "## Skill by station",
        "",
        _table(named),
        "",
        "## Share of predictive signal by driver",
        "",
        "Permutation importance, grouped and normalised per station.",
        "",
        _table(attribution.round(3), index_label="station"),
        "",
    ]
    return "\n".join(lines)
