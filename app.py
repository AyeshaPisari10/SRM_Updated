"""
Supply Risk Management — API Server
Run:   python3 app.py
API:   http://localhost:5050
UI:    http://localhost:5173 (Vite dev server)
"""

from __future__ import annotations

import json
import logging
import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd

_HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(_HERE))
os.chdir(_HERE)

from analytics.logging_config import setup_logging  # noqa: E402
setup_logging()

from flask import Flask, jsonify, request  # noqa: E402
from analytics.risk_api import RiskEngine  # noqa: E402

logger = logging.getLogger(__name__)

app = Flask(__name__)

try:
    from flask_cors import CORS
    CORS(app)
except ImportError:
    @app.after_request
    def _cors(resp):
        resp.headers["Access-Control-Allow-Origin"] = "*"
        resp.headers["Access-Control-Allow-Headers"] = "Content-Type"
        resp.headers["Access-Control-Allow-Methods"] = "GET,POST,OPTIONS"
        return resp

engine = RiskEngine(srm_root=_HERE)

# Pre-compute overview data (performance + dependency from PO; financial/geo are live)
_overview_cache: dict | None = None


def _safe(v):
    if v is None or (isinstance(v, float) and np.isnan(v)):
        return None
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (np.floating,)):
        return round(float(v), 2)
    return v


def _safe_level(v) -> str:
    if v is None:
        return ""
    try:
        if pd.isna(v):
            return ""
    except (ValueError, TypeError):
        pass
    s = str(v).strip()
    return "" if s.lower() in ("nan", "none", "") else s


def _csv_lookup(path: Path, id_col: str = "supplier_id") -> dict[str, dict]:
    """supplier_id -> row dict; IDs normalized to str (fixes merge misses)."""
    if not path.exists():
        return {}
    df = pd.read_csv(path)
    if id_col not in df.columns:
        return {}
    df = df.copy()
    df[id_col] = df[id_col].map(lambda x: str(x).strip() if x is not None and str(x).strip() != "nan" else "")
    df = df[df[id_col] != ""]
    df = df.drop_duplicates(subset=[id_col], keep="last")
    return df.set_index(id_col).to_dict(orient="index")


def _overall_level_from_score(score: float) -> str:
    levels = {
        "LOW": (0, 20),
        "MEDIUM": (20, 30),
        "HIGH": (30, 40),
        "CRITICAL": (40, 100.001),
    }
    for name, (lo, hi) in levels.items():
        if lo <= score < hi:
            return name
    return "CRITICAL"


def _blend_overall(p, f, g, d) -> tuple[float | None, str]:
    w = {"performance": 0.30, "financial": 0.25, "geopolitical": 0.20, "dependency": 0.25}
    parts: dict[str, float] = {}
    if p is not None and not (isinstance(p, float) and np.isnan(p)):
        parts["performance"] = float(p)
    if f is not None and not (isinstance(f, float) and np.isnan(f)):
        parts["financial"] = float(f)
    if g is not None and not (isinstance(g, float) and np.isnan(g)):
        parts["geopolitical"] = float(g)
    if d is not None and not (isinstance(d, float) and np.isnan(d)):
        parts["dependency"] = float(d)
    if not parts:
        return None, ""
    tw = sum(w[k] for k in parts)
    overall = round(sum(parts[k] * (w[k] / tw) for k in parts), 2)
    return overall, _overall_level_from_score(overall)


def _apply_batch_scores_to_rows(rows: list[dict]) -> None:
    """Merge analytics_output CSVs so map + Risk Analysis have fin/geo/overall without extra API calls."""
    out_dir = _HERE / "analytics_output"
    smap = _csv_lookup(out_dir / "supplier_risk_scores.csv")
    fmap = _csv_lookup(out_dir / "financial_risk.csv")
    gmap = _csv_lookup(out_dir / "geopolitical_risk.csv")

    merged_from = []
    if smap:
        merged_from.append("supplier_risk_scores.csv")
    if fmap:
        merged_from.append("financial_risk.csv")
    if gmap:
        merged_from.append("geopolitical_risk.csv")

    for row in rows:
        sid = str(row.get("supplier_id", "")).strip()
        sc = smap.get(sid) or {}
        fc = fmap.get(sid) or {}
        gc = gmap.get(sid) or {}

        if sc:
            row["overall_risk_score"] = _safe(sc.get("overall_risk_score"))
            row["overall_risk_level"] = _safe_level(sc.get("overall_risk_level"))
            row["financial_risk_score"] = _safe(sc.get("financial_risk_score"))
            row["financial_risk_level"] = _safe_level(sc.get("financial_risk_level"))
            row["geopolitical_risk_score"] = _safe(sc.get("geopolitical_risk_score"))
            row["geopolitical_risk_level"] = _safe_level(sc.get("geopolitical_risk_level"))

        if row.get("financial_risk_score") is None and fc.get("financial_risk_score") is not None:
            row["financial_risk_score"] = _safe(fc.get("financial_risk_score"))
            row["financial_risk_level"] = _safe_level(fc.get("financial_risk_level"))
        if row.get("geopolitical_risk_score") is None and gc.get("geopolitical_risk_score") is not None:
            row["geopolitical_risk_score"] = _safe(gc.get("geopolitical_risk_score"))
            row["geopolitical_risk_level"] = _safe_level(gc.get("geopolitical_risk_level"))

        p, f, g, d = (
            row.get("performance_risk_score"),
            row.get("financial_risk_score"),
            row.get("geopolitical_risk_score"),
            row.get("dependency_risk_score"),
        )
        if row.get("overall_risk_score") is None:
            ov, ol = _blend_overall(p, f, g, d)
            if ov is not None:
                row["overall_risk_score"] = ov
                row["overall_risk_level"] = ol
        elif not row.get("overall_risk_level") and row.get("overall_risk_score") is not None:
            row["overall_risk_level"] = _overall_level_from_score(float(row["overall_risk_score"]))

    if merged_from:
        logger.info("Batch score merge: %s (%d supplier rows)", ", ".join(merged_from), len(rows))
    else:
        logger.warning(
            "No analytics_output CSVs found under %s — run: python3 -m analytics.run_analytics",
            out_dir,
        )


def _build_overview():
    global _overview_cache
    if _overview_cache is not None:
        return _overview_cache

    rows = []
    for _, r in engine.supplier_master.iterrows():
        sid = str(r["supplier_id"])
        perf = engine.get_performance_risk(sid)
        dep = engine.get_dependency_risk(sid)
        rows.append({
            "supplier_id": sid,
            "supplier_name": str(r.get("supplier_name", "")),
            "country": str(r.get("country", "")),
            "vendor_mco": str(r.get("vendor_mco", "")),
            "performance_risk_score": _safe(perf.get("performance_risk_score")),
            "performance_risk_level": perf.get("performance_risk_level", ""),
            "dependency_risk_score": _safe(dep.get("dependency_risk_score")),
            "dependency_risk_level": dep.get("dependency_risk_level", ""),
            "perf_components": perf.get("components", {}),
            "dep_components": dep.get("components", {}),
            "avg_delivery_delay_days": _safe(perf.get("avg_delivery_delay_days")),
            "avg_quality_score": _safe(perf.get("avg_quality_score")),
            "avg_fill_rate_pct": _safe(perf.get("avg_fill_rate_pct")),
            "avg_rejection_rate_pct": _safe(perf.get("avg_rejection_rate_pct")),
            "po_count": _safe(perf.get("po_count")),
            "spend_share_pct": _safe(dep.get("spend_share_pct")),
            "avg_lead_time_days": _safe(dep.get("avg_lead_time_days")),
            "materials_supplied": dep.get("materials_supplied", []),
        })

    sm = engine.supplier_master
    po = engine._enriched_po
    mm = engine.material_master

    po_mat = po.merge(mm.rename(columns={"material_code": "material"})[["material", "material_class", "material_subclass"]].drop_duplicates(),
                       left_on="material_code", right_on="material", how="left")
    sup_mats = po_mat.groupby("supplier_id").agg(
        materials=("material_code", lambda x: list(x.unique())),
        material_classes=("material_class", lambda x: list(x.dropna().unique())),
        material_subclasses=("material_subclass", lambda x: list(x.dropna().unique())),
    ).to_dict(orient="index")

    for row in rows:
        sid = row["supplier_id"]
        if sid in sup_mats:
            row["material_codes"] = sup_mats[sid]["materials"]
            row["material_classes"] = sup_mats[sid]["material_classes"]
            row["material_subclasses"] = sup_mats[sid]["material_subclasses"]
        else:
            row["material_codes"] = []
            row["material_classes"] = []
            row["material_subclasses"] = []
        row["overall_risk_score"] = None
        row["overall_risk_level"] = ""
        row["financial_risk_score"] = None
        row["financial_risk_level"] = ""
        row["geopolitical_risk_score"] = None
        row["geopolitical_risk_level"] = ""

    _apply_batch_scores_to_rows(rows)

    all_classes = sorted({c for r in rows for c in r.get("material_classes", []) if c and str(c) != "nan"})
    all_subclasses = sorted({c for r in rows for c in r.get("material_subclasses", []) if c and str(c) != "nan"})

    _overview_cache = {
        "suppliers": rows,
        "summary": {
            "total_suppliers": len(rows),
            "total_countries": int(sm["country"].nunique()),
            "total_materials": int(mm["material_code"].nunique()),
            "countries": sorted(sm["country"].dropna().unique().tolist()),
            "material_classes": all_classes,
            "material_subclasses": all_subclasses,
        },
    }
    logger.info("Overview cache built: %d suppliers", len(rows))
    return _overview_cache


# ── Endpoints ────────────────────────────────────────────────────────

@app.route("/api/overview")
def overview():
    global _overview_cache
    if request.args.get("refresh"):
        _overview_cache = None
        logger.info("Overview cache cleared (refresh request)")
    data = _build_overview()
    return jsonify(data)


@app.route("/api/filters/cascade", methods=["POST"])
def cascade_filters():
    """Given partial selections, return valid remaining options."""
    body = request.json or {}
    sel_supplier = body.get("supplier_id")
    sel_country = body.get("country")
    sel_material = body.get("material_code")
    sel_material_class = body.get("material_class")
    sel_material_subclass = body.get("material_subclass")

    data = _build_overview()
    rows = data["suppliers"]

    filtered = rows
    if sel_supplier:
        filtered = [r for r in filtered if str(r["supplier_id"]).strip() == str(sel_supplier).strip()]
    if sel_country:
        filtered = [r for r in filtered if r["country"] == sel_country]
    if sel_material:
        filtered = [r for r in filtered if sel_material in r.get("material_codes", [])]
    if sel_material_class:
        filtered = [r for r in filtered if sel_material_class in r.get("material_classes", [])]
    if sel_material_subclass:
        filtered = [r for r in filtered if sel_material_subclass in r.get("material_subclasses", [])]

    valid_suppliers = sorted(set(r["supplier_id"] for r in filtered))
    valid_countries = sorted(set(r["country"] for r in filtered))
    valid_materials = set()
    valid_classes = set()
    valid_subclasses = set()
    for r in filtered:
        valid_materials.update(r.get("material_codes", []))
        valid_classes.update(r.get("material_classes", []))
        valid_subclasses.update(r.get("material_subclasses", []))

    return jsonify({
        "suppliers": [{"supplier_id": r["supplier_id"], "supplier_name": r["supplier_name"], "country": r["country"]}
                      for r in data["suppliers"] if r["supplier_id"] in valid_suppliers],
        "countries": sorted(valid_countries),
        "material_codes": sorted(valid_materials),
        "material_classes": sorted(valid_classes),
        "material_subclasses": sorted(valid_subclasses),
    })


@app.route("/api/supplier/<supplier_id>/kpis")
def supplier_kpis(supplier_id):
    """All risk scores + components + raw KPIs for one supplier."""
    perf = engine.get_performance_risk(supplier_id)
    dep = engine.get_dependency_risk(supplier_id)
    return jsonify({
        "performance": perf,
        "dependency": dep,
    })


@app.route("/api/methodology")
def methodology():
    """Return all formulas, weights, levels from config files."""
    cfg_path = _HERE / "analytics" / "config" / "po_analytics_rules.json"
    proxy_path = _HERE / "analytics" / "config" / "financial_proxy_map.json"
    with open(cfg_path) as f:
        rules = json.load(f)
    with open(proxy_path) as f:
        proxy = json.load(f)

    return jsonify({
        "performance": {
            "overall_weight": 0.30,
            "data_source": "Internal PO history",
            "components": rules["performance_score"]["components"],
            "risk_levels": rules["performance_score"]["risk_levels"],
        },
        "financial": {
            "overall_weight": 0.25,
            "data_source": "yfinance (live) + Finnhub (live)",
            "weights": proxy["financial_risk_weights"],
            "risk_levels": proxy["risk_levels"],
            "components": [
                {"id": "debt_risk", "weight": 0.20, "source": "yfinance", "formula": "D/E × 30"},
                {"id": "liquidity_risk", "weight": 0.15, "source": "yfinance", "formula": "(2.0 - CR) × 60"},
                {"id": "profitability_risk", "weight": 0.20, "source": "yfinance", "formula": "(10 - PM%) × 12"},
                {"id": "volatility_risk", "weight": 0.15, "source": "yfinance", "formula": "daily_vol × 4000"},
                {"id": "market_trend_risk", "weight": 0.15, "source": "yfinance", "formula": "-annual_return × 200"},
                {"id": "news_sentiment_risk", "weight": 0.15, "source": "Finnhub", "formula": "neg_articles × 15"},
            ],
        },
        "geopolitical": {
            "overall_weight": 0.20,
            "data_source": "Open-Meteo, USGS, GDACS, Google News (all live)",
            "risk_levels": {"LOW": {"min": 0, "max": 15}, "MEDIUM": {"min": 15, "max": 35},
                            "HIGH": {"min": 35, "max": 55}, "CRITICAL": {"min": 55, "max": 100.001}},
            "components": [
                {"id": "weather_severity_risk", "weight": 0.20, "source": "Open-Meteo", "formula": "severity / 385 × 100"},
                {"id": "earthquake_risk", "weight": 0.20, "source": "USGS", "formula": "Σ(mag-3) × 15"},
                {"id": "disaster_alert_risk", "weight": 0.25, "source": "GDACS RSS", "formula": "matches × 25"},
                {"id": "news_sentiment_risk", "weight": 0.35, "source": "Google News RSS", "formula": "neg_count × 20"},
            ],
        },
        "dependency": {
            "overall_weight": 0.25,
            "data_source": "Internal PO history",
            "components": [
                {"id": "spend_concentration_risk", "weight": 0.30, "formula": "spend_share% × 12"},
                {"id": "material_single_source_risk", "weight": 0.25, "formula": "(12 - avg_alternatives) × 8"},
                {"id": "geographic_concentration_risk", "weight": 0.20, "formula": "country_share% × 2.5"},
                {"id": "spend_volatility_risk", "weight": 0.15, "formula": "CV × 25"},
                {"id": "lead_time_risk", "weight": 0.10, "formula": "avg_lead_time × 1.5"},
            ],
            "risk_levels": rules["dependency_risk"]["risk_levels"],
        },
        "overall": {
            "data_source": "Weighted composite of operational, financial, geopolitical, and dependency scores (batch run)",
            "components": [
                {
                    "id": k,
                    "label": k.replace("_", " ").title(),
                    "weight": float(v),
                    "formula": f"Weight in composite: {float(v) * 100:.0f}%",
                }
                for k, v in rules["overall_risk"]["weights"].items()
            ],
            "risk_levels": rules["overall_risk"]["risk_levels"],
        },
    })


@app.route("/api/risk", methods=["POST"])
def risk():
    body = request.json or {}
    risk_type = body.get("risk_type", "all")
    supplier_id = body.get("supplier_id")
    country = body.get("country")
    logger.info("API /api/risk ← risk_type=%s supplier=%s country=%s", risk_type, supplier_id, country)

    if risk_type == "financial":
        if not supplier_id:
            return jsonify({"error": "Select a supplier for financial risk"}), 400
        return jsonify(engine.get_financial_risk(supplier_id))

    if risk_type == "geopolitical":
        if not supplier_id and not country:
            return jsonify({"error": "Select a supplier or country for geopolitical risk"}), 400
        return jsonify(engine.get_geopolitical_risk(supplier_id=supplier_id, country=country))

    if risk_type == "performance":
        if not supplier_id:
            return jsonify({"error": "Select a supplier for performance risk"}), 400
        return jsonify(engine.get_performance_risk(supplier_id))

    if risk_type == "dependency":
        if not supplier_id:
            return jsonify({"error": "Select a supplier for dependency risk"}), 400
        return jsonify(engine.get_dependency_risk(supplier_id))

    if risk_type == "all":
        if not supplier_id:
            return jsonify({"error": "Select a supplier"}), 400
        return jsonify(engine.get_all_risks(supplier_id))

    if risk_type == "overall":
        if not supplier_id:
            return jsonify({"error": "Select a supplier for overall risk"}), 400
        return jsonify(engine.get_all_risks(supplier_id))

    return jsonify({"error": f"Unknown risk type: {risk_type}"}), 400


@app.route("/api/filters")
def filters_endpoint():
    return jsonify({
        "suppliers": engine.get_available_suppliers(),
        "countries": engine.get_available_countries(),
        "materials": engine.get_available_materials(),
    })


if __name__ == "__main__":
    _build_overview()
    print("\n  Supply Risk Management API")
    print("  http://localhost:5050\n")
    app.run(host="0.0.0.0", port=5050, debug=False)
