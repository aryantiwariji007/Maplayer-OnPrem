"""
AI service layer — previously backed by Google Gemini, now routed to:
  • MaintServe  (Qwen3-VL-8B-Instruct)  — all text-reasoning functions
  • PrismAPI    (/v1/process/)            — PDF/image table extraction via Qwen pipeline

All public function signatures are unchanged; callers require no modification.
"""

import os
import json

from datetime import date, datetime

from .maintserve_client import call_maintserve, _extract_json
from .prism_client import upload_and_process, extract_tables_from_result

MAINTSERVE_API_KEY = os.getenv("MAINTSERVE_API_KEY", "ms_admin_default_key_change_me")


class DateTimeEncoder(json.JSONEncoder):
    def default(self, obj):
        if isinstance(obj, (datetime, date)):
            return obj.isoformat()
        return super().default(obj)


# ─────────────────────────────────────────────────────────────────────────────
# TEXT-ONLY FUNCTIONS  (MaintServe)
# ─────────────────────────────────────────────────────────────────────────────

def map_columns_with_ai(source_columns, sample_data, target_columns, schema_description):
    if not MAINTSERVE_API_KEY:
        print("MaintServe API key missing, skipping AI mapper.")
        return []

    try:
        is_string_list = all(isinstance(c, str) for c in target_columns)

        if is_string_list:
            formatted_targets = json.dumps([{"key": c} for c in target_columns], indent=2)
        else:
            formatted_targets = json.dumps(
                [
                    {
                        "key": getattr(c, "key", str(c)),
                        "label": getattr(c, "label", ""),
                        "description": getattr(c, "description", ""),
                    }
                    for c in target_columns
                ],
                indent=2,
            )

        prompt = f"""
        You are an expert data migration assistant. Your task is to map source columns from an uploaded file to a specific target schema.

        Target Schema Description: {schema_description or "A dynamic analytics schema"}

        Target Schema Fields (keys you can map to):
        {formatted_targets}

        Source Columns To Map: {json.dumps(source_columns)}

        Sample Data from Source File (first few rows):
        {json.dumps(sample_data, indent=2, cls=DateTimeEncoder)}

        Please map EACH source column to exactly ONE target key from the schema.
        Respond ONLY with a valid JSON array of objects. Each object must have:
        1. "source": the exact source column name
        2. "target": the chosen target schema key (must exist in schema) or null if no appropriate map exists
        3. "confidence": a number from 0 to 1 indicating your confidence
        4. "reason": a brief string explaining why

        JSON response format:
        [
            {{ "source": "...", "target": "...", "confidence": 0.95, "reason": "..." }}
        ]
        Respond ONLY with the JSON array, no explanation.
        """

        raw = call_maintserve([{"role": "user", "content": prompt}])
        return _extract_json(raw)
    except Exception as e:
        print(f"MaintServe map_columns_with_ai error: {e}")
        return []


def choose_best_schema_with_ai(
    source_columns: list,
    sample_data: list,
    static_candidates: list,
    dynamic_candidates: list,
) -> dict | None:
    if not MAINTSERVE_API_KEY:
        return None

    if not static_candidates and not dynamic_candidates:
        return None

    try:
        prompt = f"""
You are a world-class data integration engineer. You are matching an uploaded Excel/CSV file to the most appropriate target schema.

**Source File Columns:**
{json.dumps(source_columns, indent=2)}

**Sample Data (first rows of the file):**
{json.dumps(sample_data[:5], indent=2, cls=DateTimeEncoder)}

**Available Static Schemas (fixed, production DB contracts):**
{json.dumps([{"id": s["id"], "name": s["name"], "description": s["description"], "fields": s["target_keys"], "aliases": s.get("aliases", {})} for s in static_candidates], indent=2)}

**Available Dynamic Schemas (AI-discovered schema groups):**
{json.dumps([{"id": d["id"], "name": d["name"], "description": d["description"], "known_columns": d["target_keys"]} for d in dynamic_candidates], indent=2)}

**Your Task:**
1. Determine which schema (static or dynamic) this file MOST LIKELY belongs to, based on columns and data.
2. For static schemas, the "aliases" dict maps each field key to a list of alternative column names that may appear in source files. Use aliases when matching source columns to fields.
3. Prefer static schemas if the file is clearly following a strict contract.
4. Prefer dynamic schemas if the file is a variation of an already-seen dataset type.
5. If no schema matches, return schema_type "none".
6. For the winning schema, provide a complete column_mapping of source columns to target schema keys.
   - Only map source columns where you are confident (confidence > 0.6).
   - For dynamic schemas with no existing columns, map each source column to itself (identity mapping).

Respond ONLY with valid JSON:
{{
    "schema_type": "static" | "dynamic" | "none",
    "schema_id": "<id of the chosen schema>",
    "schema_name": "<name of the chosen schema>",
    "confidence": 0.85,
    "column_mapping": {{"source_col_1": "target_col_a", "source_col_2": "target_col_b"}},
    "reason": "Brief explanation of why this schema was chosen"
}}
"""
        raw = call_maintserve([{"role": "user", "content": prompt}])
        result = _extract_json(raw)
        print(
            f"DEBUG: MaintServe Schema Resolution: type={result.get('schema_type')}, "
            f"schema={result.get('schema_name')}, confidence={result.get('confidence')}"
        )
        return result
    except Exception as e:
        print(f"MaintServe choose_best_schema_with_ai error: {e}")
        return None


def generate_narrative_with_ai(
    dataset_name: str,
    column_profiles: list,
    anomaly_summary: dict,
    trend_summary: list,
) -> dict:
    if not MAINTSERVE_API_KEY:
        return {"narrative": "", "bullet_points": []}

    try:
        prompt = f"""
You are a senior data analyst generating an executive summary from pre-computed dataset statistics.
You are analyzing COMPUTED STATISTICS ONLY — you are not receiving any raw customer data.

Dataset Name: {dataset_name}

Column Statistics Summary:
{json.dumps(column_profiles, indent=2, cls=DateTimeEncoder)}

Anomaly Detection Summary:
- Total flagged values: {anomaly_summary.get("total", 0)}
- High severity: {anomaly_summary.get("high", 0)}
- Medium severity: {anomaly_summary.get("medium", 0)}
- Low severity: {anomaly_summary.get("low", 0)}
- Most affected columns: {json.dumps(anomaly_summary.get("top_columns", []))}

Trend Analysis Summary:
{json.dumps(trend_summary, indent=2) if trend_summary else "No time-series data detected."}

Instructions:
1. Write EXACTLY 3 bullet points as an executive summary for a business stakeholder.
2. Be specific — reference actual numbers from the statistics (means, null percentages, anomaly counts, trend directions).
3. Keep each bullet point to 1-2 sentences.
4. Write in plain English, avoiding technical jargon like "z-score" or "IQR".
5. Focus on: (1) data quality/completeness, (2) notable patterns or anomalies, (3) trends if available.

Respond ONLY with valid JSON:
{{
    "bullet_points": [
        "First bullet point...",
        "Second bullet point...",
        "Third bullet point..."
    ]
}}
"""
        raw = call_maintserve([{"role": "user", "content": prompt}])
        result = _extract_json(raw)
        bullet_points = result.get("bullet_points", [])
        narrative = "\n".join(f"• {b}" for b in bullet_points)
        return {"narrative": narrative, "bullet_points": bullet_points}
    except Exception as e:
        print(f"MaintServe generate_narrative_with_ai error: {e}")
        return {"narrative": "", "bullet_points": []}


def suggest_comparison_config_with_ai(schema_name: str, columns: list) -> dict:
    if not MAINTSERVE_API_KEY:
        return {}

    try:
        prompt = f"""
You are an expert data analyst. Given the schema name and column definitions below, suggest the best configuration for a vendor comparison pivot table.

Schema Name: {schema_name}

Columns (with types where available):
{json.dumps(columns, indent=2)}

Your task:
1. Choose 1-3 columns that best serve as GROUP BY keys (row identifiers that uniquely identify a line item, e.g. description, ref_no, item code).
2. Choose 1-2 columns that are numeric values to compare across vendors (e.g. price, rate, cost, quantity).
3. Choose the best aggregation: "min" if comparing prices/costs (lower is better), "max" if comparing performance metrics (higher is better), "avg" for averages, "first" for text/categorical.
4. Explain your reasoning briefly.

Respond ONLY with valid JSON:
{{
    "group_by": ["description", "ref_no"],
    "value_columns": ["price", "currency"],
    "aggregation": "min",
    "rationale": "price is numeric so minimum finds cheapest vendor; description+ref_no uniquely identify line items"
}}
"""
        raw = call_maintserve([{"role": "user", "content": prompt}])
        return _extract_json(raw)
    except Exception as e:
        print(f"MaintServe suggest_comparison_config_with_ai error: {e}")
        return {}


def generate_comparison_narrative_with_ai(schema_name: str, comparison_summary: dict) -> dict:
    if not MAINTSERVE_API_KEY:
        return {}

    try:
        prompt = f"""
You are a senior procurement analyst generating an executive summary from pre-computed vendor comparison statistics.
You are analyzing COMPUTED STATISTICS ONLY — no raw customer data.

Schema / Dataset: {schema_name}

Comparison Summary:
{json.dumps(comparison_summary, indent=2, cls=DateTimeEncoder)}

CRITICAL RULES — follow exactly:
1. The `best_vendor` field is the system's pre-computed winner per value column, determined by row-by-row minimum/maximum comparison across all items. Your recommendation MUST name this vendor as the best choice. Do NOT contradict it by recalculating from averages — a vendor with fewer data points (see coverage_stats) will have a misleadingly low average.
2. If coverage_stats shows a vendor is missing many rows, note this as a data gap, not as evidence of cheaper pricing.
3. Write a 1-line headline consistent with the `best_vendor` result.
4. Write exactly 3 bullet points referencing actual numbers from vendor_stats and noting large coverage gaps.
5. The recommendation must name the vendor from `best_vendor` and explain it won the most row-by-row comparisons.

Respond ONLY with valid JSON:
{{
    "headline": "1-line summary consistent with best_vendor",
    "bullets": ["Finding 1...", "Finding 2...", "Finding 3..."],
    "recommendation": "Vendor from best_vendor and why it won row-by-row"
}}
"""
        raw = call_maintserve([{"role": "user", "content": prompt}])
        return _extract_json(raw)
    except Exception as e:
        print(f"MaintServe generate_comparison_narrative_with_ai error: {e}")
        return {}


def discover_metrics_with_ai(dataset_name, columns, sample_data):
    if not MAINTSERVE_API_KEY:
        raise RuntimeError("MAINTSERVE_API_KEY is not configured on the server.")

    prompt = f"""
    You are a world-class Business Intelligence and Data Analyst.
    Given the following dataset schema and sample data, suggest 5-8 highly relevant business metrics.

    Dataset Name: {dataset_name}

    Schema (Column Names and Types):
    {json.dumps(columns, indent=2)}

    Sample Data:
    {json.dumps(sample_data, indent=2, cls=DateTimeEncoder)}

    Instructions:
    1. Each metric must be a valid PostgreSQL SQL aggregate expression (e.g., 'SUM(revenue)', 'COUNT(DISTINCT user_id)', 'AVG(price)').
    2. Focus on metrics that provide business value (Growth, Efficiency, Volume, etc.).
    3. Ensure the SQL expressions only use columns that exist in the schema.

    Respond ONLY with a valid JSON array of objects. Each object must have:
    - "metric_name": A clear, professional name for the metric.
    - "sql_expression": The SQL aggregate expression.
    - "description": A brief explanation of what this metric represents.

    Example Output:
    [
        {{ "metric_name": "Total Revenue", "sql_expression": "SUM(revenue)", "description": "Total sum of all transaction revenue." }}
    ]
    """

    raw = call_maintserve([{"role": "user", "content": prompt}], max_tokens=1024)
    print(f"MaintServe discover_metrics response: {raw[:200]}")
    return _extract_json(raw)


# ─────────────────────────────────────────────────────────────────────────────
# VISION FUNCTIONS  (PrismAPI table extraction + MaintServe reasoning)
# ─────────────────────────────────────────────────────────────────────────────

CONFIDENCE_THRESHOLD = 0.7


def extract_pdf_table_with_ai(
    page_image_b64: str,
    schema_columns: list[dict],
    hint: str | None = None,
    filename: str = "page.png",
) -> list[dict]:
    """
    Extract structured table data from a PDF page image and map it to a static schema.

    Flow:
      1. Upload page image to PrismAPI → get OCR + table recognition results
      2. Use MaintServe to map raw OCR rows to the target schema_columns keys

    Returns a list of row dicts keyed by schema column keys, or [] on failure.
    """
    if not MAINTSERVE_API_KEY:
        print("MaintServe API key missing, skipping PDF extraction.")
        return []

    try:
        raw_result = upload_and_process(page_image_b64, filename=filename)
        tables = extract_tables_from_result(raw_result)
        markdown = raw_result.get("markdown", "")

        if not tables:
            if not markdown.strip():
                return []
            fallback_prompt = f"""You are a data extraction assistant. The following text was extracted from a PDF page by OCR.

Extracted text:
{markdown[:3000]}

Target columns to extract: {json.dumps([c.get("key") for c in schema_columns])}
Hint: {hint or "none"}

Extract all data rows you can find. Rules:
- For numeric columns, extract the leading number from values like "1SET" → 1, "2 SETS" → 2, "3.5 kg" → 3.5. Never return null when a number is present.
- For string columns, keep the full original value.
- Use null only for genuinely blank or missing cells.

Return ONLY a JSON array of objects with the target column keys:
[{{"col1": "val", "col2": "val"}}, ...]
If no data rows are found, return: []
"""
            raw_fb = call_maintserve([{"role": "user", "content": fallback_prompt}])
            try:
                return _extract_json(raw_fb) or []
            except Exception:
                return []

        # Use the largest table found
        best_table = max(tables, key=lambda t: len(t["rows"]))
        if not best_table["rows"]:
            return []

        schema_desc = json.dumps(schema_columns, indent=2)
        hint_line = f"\nExtraction Hint: {hint}" if hint else ""

        prompt = f"""You are a document data extraction assistant. Below are raw OCR rows extracted from a PDF table.
Map them to the target schema exactly.

Target Schema — map data into EXACTLY these keys:
{schema_desc}
{hint_line}

Raw OCR table headers: {json.dumps(best_table["headers"])}
Raw OCR rows (first 200):
{json.dumps(best_table["rows"][:200], indent=2)}

Instructions:
1. Map EVERY raw row to a row object whose keys are the schema key names above.
2. Use null ONLY for cells that are truly empty (blank, "-", "N/A"). Never use null when a value is present.
3. For numeric fields (integer/float data_type), extract the leading number and discard any trailing text suffix.
   Examples: "3.5 kg" → 3.5 | "1SET" → 1 | "2 SETS" → 2 | "1set" → 1 | "10.9" → 10.9
   If the cell starts with a number, always return that number — never null.
4. For string fields, keep the full original value including any suffix (e.g. "1SET", "or S.S304 E.Q").
5. If no matching data is found, return an empty array [].

Respond ONLY with a valid JSON array of row objects — no explanation, no markdown, just the array."""

        raw = call_maintserve([{"role": "user", "content": prompt}], max_tokens=4096)
        result = _extract_json(raw)
        if isinstance(result, list):
            return result
        return []
    except Exception as e:
        print(f"PDF extraction error: {e}")
        return []


def analyze_pdf_table(
    page_image_b64: str,
    existing_schemas: list[dict],
    confidence_threshold: float = CONFIDENCE_THRESHOLD,
    filename: str = "page.png",
) -> dict:
    """
    Detect table column headers on a PDF page and suggest the best matching schema.

    Flow:
      1. Upload page image to PrismAPI → get table recognition results (headers)
      2. Use MaintServe to match detected headers against existing_schemas

    Returns:
      {
        "detected_columns": [{"detected_header": str, "suggested_key": str, "data_type": str}],
        "best_match": {"schema_id": ..., "schema_name": ..., "confidence": float, "reason": str} | None,
        "confidence_threshold": float,
      }
    """
    empty = {
        "detected_columns": [],
        "best_match": None,
        "confidence_threshold": confidence_threshold,
    }

    if not MAINTSERVE_API_KEY:
        print("MaintServe API key missing, skipping PDF table analysis.")
        return empty

    try:
        raw_result = upload_and_process(page_image_b64, filename=filename)
        tables = extract_tables_from_result(raw_result)
        markdown = raw_result.get("markdown", "")
        print(f"PrismAPI markdown (first 500 chars): {markdown[:500]!r}")

        if not tables:
            if not markdown.strip():
                return empty
            fallback_prompt = f"""You are a document analysis assistant. The following text was extracted from a PDF page by OCR. It may contain tabular data, spec sheets, or lists of parameters.

Extracted text:
{markdown[:3000]}

Identify any table column headers or parameter names present. Return ONLY this JSON:
{{
  "headers": ["col1", "col2", ...]
}}
If no tabular structure is detectable, return: {{"headers": []}}
"""
            raw_fb = call_maintserve([{"role": "user", "content": fallback_prompt}])
            fb_result = _extract_json(raw_fb)
            headers = fb_result.get("headers") or []
            if not headers:
                return empty
            tables = [{"headers": headers, "rows": []}]

        best_table = max(tables, key=lambda t: len(t["headers"]))
        headers = best_table["headers"]

        if not headers:
            return empty

        detected_columns = [
            {
                "detected_header": h,
                "suggested_key": h.lower().strip().replace(" ", "_").replace("-", "_"),
                "data_type": "string",
            }
            for h in headers
        ]

        schemas_desc = json.dumps(existing_schemas, indent=2) if existing_schemas else "[]"
        detected_count = len(headers)

        prompt = f"""You are a document analysis assistant.

Detected table column headers from a PDF page ({detected_count} total):
{json.dumps(headers, indent=2)}

Available schemas:
{schemas_desc}

For EACH schema, count how many detected headers semantically match any column key or label in that schema (consider synonyms and abbreviations, e.g. "QTY" matches "Quantity", "No." matches "Number").
Use this formula: confidence = matched_count / max(detected_count, schema_column_count)
Round to 2 decimal places.

Return ALL schemas ranked by confidence descending:
{{
  "all_matches": [
    {{"schema_id": "<id>", "schema_name": "<name>", "confidence": 0.75, "reason": "3 of 5 detected columns match 3 schema columns"}},
    ...
  ]
}}

Include every schema even if confidence is 0. Do not omit any schema.
"""

        raw = call_maintserve([{"role": "user", "content": prompt}])
        match_result = _extract_json(raw)

        all_matches = match_result.get("all_matches") or []
        # Sort descending by confidence (AI should already do this, but enforce)
        all_matches = sorted(all_matches, key=lambda m: m.get("confidence", 0), reverse=True)

        best_match = all_matches[0] if all_matches and all_matches[0].get("confidence", 0) >= confidence_threshold else None

        return {
            "detected_columns": detected_columns,
            "best_match": best_match,
            "all_matches": all_matches,
            "confidence_threshold": confidence_threshold,
        }

    except Exception as e:
        print(f"PDF analysis error: {e}")
        return empty


# ─────────────────────────────────────────────────────────────────────────────
# NATURAL LANGUAGE → SQL
# ─────────────────────────────────────────────────────────────────────────────

def nl_to_sql_with_ai(question: str, table_name: str, columns: list) -> str:
    """Translate a natural language question into a PostgreSQL SELECT query."""
    col_list = ", ".join(f'"{c}"' for c in columns)
    prompt = f"""You are a PostgreSQL SQL expert. Generate a single valid SELECT query.

Table name: "{table_name}"
Available columns: {col_list}

User question: {question}

Rules:
- Use ONLY the table and columns listed above (with double-quoted identifiers)
- Return ONLY the raw SQL query — no markdown, no code blocks, no explanation
- Add LIMIT 100 if the user has not specified a limit
- Use standard PostgreSQL syntax"""

    try:
        raw = call_maintserve([{"role": "user", "content": prompt}])
        # Strip markdown code fences if the model added them
        sql = raw.strip()
        if sql.startswith("```"):
            lines = sql.split("\n")
            sql = "\n".join(
                line for line in lines
                if not line.strip().startswith("```")
            )
        return sql.strip()
    except Exception as e:
        print(f"NL-to-SQL error: {e}")
        return f'SELECT * FROM "{table_name}" LIMIT 50;'
