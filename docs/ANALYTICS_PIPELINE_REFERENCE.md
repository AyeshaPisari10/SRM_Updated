# Analytics pipeline reference — enriched PO lines and KPI generation

This document describes how **`analytics_output/`** is produced from **`Processed_data/`**, including all formulas, grouping keys, and worked examples using real rows from this project (PO3001–PO3005, supplier V001, material M0001, country INDONESIA).

**Authoring note:** Numbers below match a historic run; after you rerun `python3 -m analytics.run_analytics`, CSV totals may change but the **logic** stays the same.

---

## 1. Inputs (`Processed_data/`)

| File | Purpose |
|------|---------|
| `po_data.csv` | Fact table: one row per purchase order line. |
| `supplier_master.csv` | One row per `supplier_id`: country, location, MCO, etc. |
| `material_master.csv` | One row per `material_code`: class, subclass, material key. |
| `supplier_material.csv` | Bridge: supplier + material + location (lane/plant). |

Configuration of paths and rules: **`analytics/config/po_analytics_rules.json`**.

---

## 2. How `enriched_po_lines.csv` is generated

The pipeline (`analytics/pipeline.py`) loads the four CSVs, then **`joins.build_enriched_po()`** and **`line_metrics.add_line_metrics()`**.

### 2.1 Step A — Normalize PO material key

- Source column **`material`** is renamed to **`material_code`** so it matches masters.

### 2.2 Step B — Merge `supplier_master` on `supplier_id`

- Prefix on master columns: **`sm_`** (e.g. `sm_country`, `sm_vendor_mco`, `sm_location_desc` before unification).
- Duplicate **`supplier_name`** from master is dropped when PO already has `supplier_name`.

### 2.3 Step C — Merge `material_master` on `material_code`

- Prefixed columns: **`mm_`** (e.g. `mm_material_key`, `mm_material_class`, `mm_material_subclass`).

### 2.4 Step D — Merge `supplier_material` on `supplier_id` + `material_code`

- Prefixed columns: **`br_`** … then redundant bridge fields are dropped (duplicate name, country, MCO, duplicate material class/subclass from bridge).

### 2.5 Step E — Unify location

- **`sm_location_desc`** and **`br_location_desc`** are replaced by a single column **`location_desc`**:
  - Use bridge (lane) text when present and non-empty;
  - Otherwise use supplier master location.

### 2.6 Step F — Line-level metrics (`line_metrics.py`)

These columns are **computed per PO line** and are the main inputs for later KPI **averages**.

| Metric column | Meaning | Formula / rule |
|---------------|---------|----------------|
| **`delivery_delay_days`** | Calendar days late (positive) or early (negative) vs **due date**. | `arrival_date - po_due_date` (days). |
| **`fill_rate_pct`** | How much of the order quantity was shipped. | `100 × shipped_quantity / po_quantity` (if `po_quantity ≠ 0`; else missing). |
| **`rejection_rate_pct`** | Rejects vs shipped qty. | `100 × rm_rejected / shipped_quantity` (if `shipped_quantity ≠ 0`; else missing). |
| **`on_time_delivery`** | Did arrival meet or beat the due date? | `1` if `delivery_delay_days ≤ 0`, else `0`; missing if delay cannot be computed. |
| **`lead_time_ship_to_arrival_days`** | Transit time after supplier shipment. | `arrival_date - shipment_date` (days). |

**Date meanings:**

- **`po_due_date`** — committed arrival date for the line.
- **`shipment_date`** — when goods left the supplier (per your data).
- **`arrival_date`** — when goods were received at your site.

**Output:** **`enriched_po_lines.csv`** — same number of rows as `po_data.csv` (one row per PO line), with master/bridge attributes + the metrics above.

---

## 3. Example enriched rows (used below)

Excerpt (first columns + key metrics):

| po_number | supplier_id | material_code | po_value | sm_country | location_desc | delivery_delay_days | fill_rate_pct | rejection_rate_pct | on_time_delivery | quality_score |
|-----------|-------------|---------------|----------|------------|---------------|---------------------|---------------|---------------------|------------------|---------------|
| PO3001 | V001 | M0001 | 24300 | INDONESIA | SU-INDO: … (INDONESIA) | −7 | 96.296… | 3.846… | 1 | 95.55 |
| PO3002 | V001 | M0002 | 63000 | INDONESIA | SU-INDO: … (INDONESIA) | −6 | 95.238… | 5.0 | 1 | 93.25 |
| PO3003 | V002 | M0001 | 34200 | INDONESIA | SHINTA WOOSUNG … | −5 | 94.736… | 5.556… | 1 | 92.4 |
| PO3004 | V003 | M0001 | 40200 | KOREA | DONGJIN (TR1) (KOREA) | −11 | 94.030… | 6.349… | 1 | 90.4 |
| PO3005 | V004 | M0001 | 46200 | VIETNAM | DONGJIN (VIETNAM) | −10 | 93.506… | 0.694… | 1 | 96.05 |

---

## 4. How KPI files are generated (general pattern)

Module: **`analytics/aggregates.py`**.

For each **aggregate profile** in `po_analytics_rules.json`:

1. **Group** all enriched rows that share the same values in the profile’s **`group_by`** list.
2. **`po_line_count`** = **number of enriched rows in that group** (i.e. number of PO lines in the bucket).
3. For each metric in the profile:
   - **`count`** → `po_line_count` (or explicit count metric).
   - **`sum`** on field `X` → sum of `X` over the group.
   - **`mean`** on field `X` → arithmetic mean of `X` over the group.
   - **`nunique`** on field `X` → count of distinct values of `X` in the group.
   - Optional **`scale`** → multiply the aggregate by that factor (e.g. on-time rate × 100).

Then **`scoring.apply_performance_score()`** adds **`performance_risk_score`** and **`performance_risk_level`** to profiles listed in `performance_score.apply_to_profiles` (supplier, material, supplier_material — **not** country).

---

## 5. `supplier_kpis.csv`

### 5.1 Grouping (`group_by`)

One row per unique combination of:

- `supplier_id`, `supplier_name`, `sm_country`, `location_desc`, `sm_vendor_mco`

### 5.2 Metrics (from config)

| Output column | Kind | Source field | Meaning |
|---------------|------|--------------|---------|
| `po_line_count` | count | — | Number of PO lines for this supplier bucket. |
| `total_po_value` | sum | `po_value` | Total spend (sum of line values). |
| `total_po_quantity` | sum | `po_quantity` | Total ordered quantity. |
| `avg_delivery_delay_days` | mean | `delivery_delay_days` | Average lateness/earliness vs due date. |
| `avg_quality_score` | mean | `quality_score` | Average quality across lines. |
| `avg_fill_rate_pct` | mean | `fill_rate_pct` | Average fill % across lines. |
| `avg_rejection_rate_pct` | mean | `rejection_rate_pct` | Average rejection % across lines. |
| `on_time_delivery_rate_pct` | mean + scale | `on_time_delivery` | `100 × mean(on_time_delivery)` → **% of lines on time**. |

### 5.3 Worked example — supplier **V001**

Enriched lines contributing: **PO3001** and **PO3002** (same `supplier_id`, name, country, `location_desc`, MCO).

| Calculation | Result |
|-------------|--------|
| `po_line_count` | 2 |
| `total_po_value` | 24300 + 63000 = **87300** |
| `total_po_quantity` | 81 + 105 = **186** |
| `avg_delivery_delay_days` | (−7 + −6) / 2 = **−6.5** |
| `avg_quality_score` | (95.55 + 93.25) / 2 = **94.4** |
| `avg_fill_rate_pct` | mean(96.296…, 95.238…) ≈ **95.767** |
| `avg_rejection_rate_pct` | mean(3.846…, 5.0) ≈ **4.423** |
| `on_time_delivery_rate_pct` | mean(1, 1) × 100 = **100%** |

Then **performance risk** is applied (see §8).

---

## 6. `material_kpis.csv`

### 6.1 Grouping (`group_by`)

One row per:

- `material_code`, `mm_material_key`, `mm_material_class`, `mm_material_subclass`

### 6.2 Metrics

Same pattern: `po_line_count`, `total_po_value`, means of delay/quality/fill/rejection, plus **`supplier_distinct_count`** (`nunique` of `supplier_id`) — how many different suppliers touched that material.

### 6.3 Worked example — material **M0001**

All enriched rows with **`material_code = M0001`** roll into **one** material row (sample snapshot):

| Field | Example snapshot value | Note |
|-------|-------------------------|------|
| `po_line_count` | **20** | PO3001, PO3003, PO3004, PO3005, … — twenty lines total for M0001. |
| `total_po_value` | **1265700** | Sum of `po_value` over those 20 lines. |
| `avg_delivery_delay_days` | **−10.55** | Mean of `delivery_delay_days` over those lines. |
| `avg_quality_score` | **94.0425** | Mean `quality_score`. |
| `avg_fill_rate_pct` | **96.1328…** | Mean `fill_rate_pct`. |
| `avg_rejection_rate_pct` | **2.667…** | Mean `rejection_rate_pct`. |
| `supplier_distinct_count` | **20** | Distinct suppliers on M0001 in that run. |

Individual lines (e.g. PO3001 with delay −7) are **only ingredients**; the material row is the **aggregate** of **all** M0001 lines.

---

## 7. `supplier_material_kpis.csv`

### 7.1 Grouping (`group_by`)

One row per “lane”:

- `supplier_id`, `supplier_name`, `material_code`, `location_desc`, `mm_material_class`

### 7.2 Metrics

`po_line_count`, `total_po_value`, means of `delivery_delay_days`, `quality_score`, `fill_rate_pct`, `rejection_rate_pct`, then performance score/level.

### 7.3 Worked example — **PO3001** only

Enriched row PO3001 has lane keys: V001, M0001, location `SU-INDO: … (INDONESIA)`, class `Textiles`.

Only **one** enriched row shares that full key in the sample → **`po_line_count = 1`**, and all `avg_*` equal that line’s metrics. PO3002 is a **different** lane (different **`material_code`** M0002) → separate KPI row.

If two POs later share the **same** five keys, **`po_line_count = 2`** and averages are across both.

---

## 8. `country_kpis.csv`

### 8.1 Grouping (`group_by`)

- `sm_country` only.

### 8.2 Metrics

| Output column | Meaning |
|---------------|---------|
| `po_line_count` | All PO lines whose supplier’s country is this value. |
| `total_po_value` | Sum of `po_value` for those lines. |
| `supplier_distinct_count` | Distinct `supplier_id` in that country bucket. |
| `avg_delivery_delay_days` | Mean delay over those lines. |

**No** `performance_risk_score` on this table (not in `apply_to_profiles`).

### 8.3 Worked example — **INDONESIA**

Rows **PO3001**, **PO3002**, **PO3003** each have `sm_country = INDONESIA`. They are **three** of **42** lines in the INDONESIA bucket in the sample export:

| Field | Snapshot |
|-------|----------|
| `po_line_count` | **42** |
| `total_po_value` | **12119400** |
| `supplier_distinct_count` | **34** |
| `avg_delivery_delay_days` | **−10.167** (approx.) |

---

## 9. Performance risk score and level (common formula)

Applied to **`supplier_kpis`**, **`material_kpis`**, and **`supplier_material_kpis`** only.

### 9.1 Inputs (per KPI row)

The row must already have:

- `avg_delivery_delay_days`
- `avg_quality_score`
- `avg_fill_rate_pct`
- `avg_rejection_rate_pct`

(These are **means** over whatever group that row represents — supplier, material, or lane.)

### 9.2 Four components (each clipped to 0…100 before weighting)

| Component | Weight | Expression |
|-----------|--------|------------|
| Delivery | **0.30** | `min(100, max(0, avg_delivery_delay_days * 3))` |
| Quality | **0.35** | `max(0, 100 - avg_quality_score)` |
| Fill | **0.20** | `max(0, 100 - avg_fill_rate_pct)` |
| Rejection | **0.15** | `min(100, avg_rejection_rate_pct * 4)` |

**Higher sub-score = worse** for that dimension (except delivery uses delay so early/negative delay is clipped to 0 risk contribution from that term).

### 9.3 Final score

\[
\textbf{performance\_risk\_score} = \sum_{\text{components}} (\textbf{weight} \times \textbf{component\_score})
\]

Then the total is clipped to **0…100** and rounded (implementation: 2 decimal places).

### 9.4 Worked example — **V001** (`supplier_kpis`)

Using §5.3 aggregates:

- Delivery: `max(0, −6.5×3) = 0` → `min(100, 0) = **0**`
- Quality: `max(0, 100 − 94.4) = **5.6**`
- Fill: `max(0, 100 − 95.767…) ≈ **4.23**`
- Rejection: `min(100, 4.423…×4) ≈ **17.69**`

\[
0.30\times 0 + 0.35\times 5.6 + 0.20\times 4.23 + 0.15\times 17.69 \approx \textbf{5.46}
\]

### 9.5 Performance risk **level** (band from score)

| Level | Score range (config) |
|-------|----------------------|
| LOW | \[0, 25) |
| MEDIUM | \[25, 50) |
| HIGH | \[50, 75) |
| CRITICAL | \[75, 100\] |

V001 ≈ **5.46** → **LOW**.

The **same** formula and bands apply to **`material_kpis`** and **`supplier_material_kpis`** rows; only the **`avg_*` inputs** change because grouping differs.

---

## 10. Rules (`rules_firing.json`) — brief

After KPI tables (with scores) are built, **`rules.py`** evaluates each **rule** in config: if the condition holds on a KPI row, an event is appended to **`rules_firing.json`** (no change to CSVs).

Examples: supplier average delay > 5 days, supplier average fill < 95%, material total PO value > 500000, lane average delay > 7 days.

---

## 11. End-to-end flow (checklist)

1. **Processed_data** → load PO + masters + bridge.  
2. **Joins** → one enriched row per PO + **`location_desc`**.  
3. **Line metrics** → delay, fill %, rejection %, on-time, lead time.  
4. **Write** `enriched_po_lines.csv`.  
5. **Aggregate** → supplier / material / supplier_material / country KPI tables (`po_line_count` = rows per group).  
6. **Score** → `performance_risk_score` + `performance_risk_level` on three KPI tables.  
7. **Rules** → `rules_firing.json`.  
8. **Manifest** → `analytics_run_manifest.json`.

---

## 12. How to regenerate outputs

From `Srm_Updated`:

```bash
PYTHONPATH=. python3 -m analytics.run_analytics
```

Ensure **`Processed_data/`** contains the four input CSVs and that **`analytics/config/po_analytics_rules.json`** paths match your folders.

---

*Document generated for the SRM analytics package; formulas match `po_analytics_rules.json`, `line_metrics.py`, `aggregates.py`, and `scoring.py`.*
