# Exceedance model

Predicts the probability that a south San Diego County beach station exceeds
the California single-sample Enterococcus standard, from the conditions leading
up to the sample.

This is the third rung of the SDOPT model ladder. The site's physics estimates
say which way the plume is moving; this says how often that has actually
translated into a failed sample, per station, over sixteen years.

## Result

Twelve stations have enough history to train and evaluate honestly. On the most
recent quarter of each station's record, held out chronologically:

| | mean |
| --- | --- |
| ROC AUC, full model | 0.840 |
| ROC AUC, rain-only baseline | 0.671 |

Every station beats both the rain-only model and climatology. Full tables land
in `data/processed/report.md` after a training run.

The best station is the Tijuana Estuary mouth: ROC AUC 0.912, average precision
0.918 against a 33% base rate, and a Brier score 55% below climatology.

## What the model says about the mechanism

The driver attribution recovers the physical story without being told it. Share
of predictive signal, running south to north:

| Station | river | rain | waves |
| --- | --- | --- | --- |
| Tijuana Estuary mouth | 0.71 | 0.02 | 0.02 |
| Imperial Beach Pier | 0.79 | 0.09 | 0.04 |
| Silver Strand N End | 0.46 | 0.20 | 0.17 |
| Coronado south | 0.34 | 0.18 | 0.16 |
| Coronado North Beach | 0.05 | 0.32 | 0.34 |

At the source, the amount of sewage in the river is nearly the whole story. The
further north a station sits, the less the river explains and the more the
answer depends on transport and local rainfall. By Coronado North Beach the
river signal has essentially vanished.

Two honest caveats on that table. River discharge outranks the wave terms
overall, so the surfzone conveyor is a secondary predictor at daily sampling
resolution, not the dominant one. And the wave forcing comes from a single MOP
point off the Imperial Beach pier, so what the wave columns capture at Coronado
is regional swell, not that beach's own shore-normal geometry.

## Usage

```
pip install -r requirements.txt
python -m sdopt_model download   # about 15 minutes, roughly 25 MB cached
python -m sdopt_model build      # join labels to drivers
python -m sdopt_model train      # fit, evaluate, write the report
pytest
```

Downloads are cached under `data/raw/` and are not committed.

## Data

| Input | Source | Span |
| --- | --- | --- |
| Bacteria samples | CEDEN Safe to Swim, via the data.ca.gov CKAN datastore | 2010 to 2026, 14,491 Enterococcus samples |
| Nearshore waves | CDIP MOP alongshore model, point D0050 | 2000 to present, hourly |
| River discharge | IBWC gauge 11013300, Tijuana River at the boundary | 2010 to present, 15 minute |
| Rainfall | NOAA GHCN daily, San Diego airport | 2010 to present, daily |
| Tide | NOAA CO-OPS station 9410170 predictions | 2010 to present, hourly |

Labels use CEDEN's `ResultSub`, which already has non-detects substituted.
Only culture-based units carry a comparable standard, so ddPCR results in
copies per 100 mL are excluded rather than pooled onto a threshold that does
not apply to them.

## Method notes

- **The split is chronological, never random.** A random split lets the model
  see conditions from the same storm on both sides of the split and report a
  skill it does not have in operation.
- **Every feature window ends at the moment of collection**, so nothing after
  the sample can leak into its features. A regression test covers this, along
  with a join bug that silently dropped two thirds of rows to NaN.
- **Probabilities are isotonically calibrated**, so the output can be read as a
  probability rather than an unscaled score.
- **Stations below 300 samples or 25 exceedances are skipped** rather than
  reported with a metric computed from a handful of rows. That excludes
  IB-068, IB-069, IB-079 and EH-050.
- Importances are permutation-based: the ROC AUC lost when one column is
  shuffled on the held-out set.

## Not done

The model is trained and evaluated offline. It is not wired into the site, and
it does not serve live predictions. Doing that needs a forecast-time feature
pipeline, since the site would have to build the same windows from forecast
rather than observed drivers.

Nothing here should be used to decide whether to swim. The county's posted
status is the authority.
