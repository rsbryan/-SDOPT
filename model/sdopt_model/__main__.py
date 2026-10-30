"""
Command line entry point.

    python -m sdopt_model download
    python -m sdopt_model build
    python -m sdopt_model train
"""

from __future__ import annotations

import argparse
import sys

import pandas as pd

from . import ceden, dataset, report, train
from .config import PRIMARY_ANALYTE, PROCESSED_DIR, RAW_DIR, STUDY_END, STUDY_START
from .predictors import rain, river, tide, waves

FIRST_YEAR = int(STUDY_START[:4])
LAST_YEAR = int(STUDY_END[:4])


def _download(_: argparse.Namespace) -> int:
    print("labels (CEDEN)...", flush=True)
    print("  ", ceden.download(range(FIRST_YEAR, LAST_YEAR + 1)))
    print("waves (CDIP MOP)...", flush=True)
    print("  ", waves.download())
    print("river (IBWC)...", flush=True)
    print("  ", river.download(STUDY_START, STUDY_END))
    print("rain (NOAA GHCN)...", flush=True)
    print("  ", rain.download(STUDY_START, STUDY_END))
    print("tide (NOAA CO-OPS)...", flush=True)
    print("  ", tide.download(STUDY_START, STUDY_END))
    return 0


def _build(args: argparse.Namespace) -> int:
    absent = dataset.missing_inputs(RAW_DIR)
    if absent:
        print(f"missing raw downloads: {', '.join(absent)}", file=sys.stderr)
        print("run: python -m sdopt_model download", file=sys.stderr)
        return 1
    table = dataset.build(analyte=args.analyte)
    print(f"{len(table)} rows across {table['station'].nunique()} stations")
    print(f"exceedance rate {table['exceeds'].mean():.3f}")
    return 0


def _train(args: argparse.Namespace) -> int:
    path = PROCESSED_DIR / f"dataset_{args.analyte.replace(', ', '_').lower()}.csv.gz"
    if not path.exists():
        print(f"no dataset at {path}; run: python -m sdopt_model build", file=sys.stderr)
        return 1
    results, _ = train.train_all(dataset.load(path))
    if not results:
        print("no station had enough data to train", file=sys.stderr)
        return 1
    pd.set_option("display.width", 200)
    print(train.results_frame(results).to_string(index=False))
    print()
    print("wrote", report.write(results, PROCESSED_DIR))
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="sdopt_model", description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("download", help="fetch labels and every driver").set_defaults(func=_download)
    for name, func in (("build", _build), ("train", _train)):
        p = sub.add_parser(name)
        p.add_argument("--analyte", default=PRIMARY_ANALYTE)
        p.set_defaults(func=func)

    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
