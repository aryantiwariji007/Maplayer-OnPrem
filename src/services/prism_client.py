import os
import re
import base64
import requests

PRISM_BASE_URL = os.getenv("PRISM_BASE_URL", "http://localhost:9000")
PRISM_API_KEY  = os.getenv("PRISM_API_KEY", "")

POST_TIMEOUT = 620  # seconds — /v1/documents/v2/ is synchronous, waits for full pipeline
GET_TIMEOUT  = 30


def _headers() -> dict:
    return {"X-API-Key": PRISM_API_KEY}


def upload_and_process(image_b64: str, filename: str = "page.png") -> dict:
    """
    Upload a base64-encoded PDF/image to PrismAPI and return the extracted markdown.

    Flow:
      1. POST /v1/documents/v2/ — synchronous; runs full Qwen pipeline; returns doc metadata only
      2. GET /v1/jobs/?limit=50 — find the job for this document (ordered createdAt desc)
      3. GET /v1/results/jobs/{job_id}?include_content=true — fetch the markdown from the job result

    Returns: {"markdown": "<extracted markdown>", "document_id": "<id>"}
    Raises RuntimeError on failure.
    """
    image_bytes = base64.b64decode(image_b64)

    ext = os.path.splitext(filename)[1].lower()
    content_type_map = {
        ".pdf":  "application/pdf",
        ".jpg":  "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png":  "image/png",
        ".tiff": "image/tiff",
        ".tif":  "image/tiff",
        ".bmp":  "image/bmp",
        ".webp": "image/webp",
    }
    content_type = content_type_map.get(ext, "image/png")

    # Step 1 — upload and run pipeline synchronously
    resp = requests.post(
        f"{PRISM_BASE_URL}/v1/documents/v2/",
        headers=_headers(),
        files={"file": (filename, image_bytes, content_type)},
        params={"force": "true"},
        timeout=POST_TIMEOUT,
    )
    resp.raise_for_status()
    post_data = resp.json()

    if post_data.get("status") != "completed":
        raise RuntimeError(f"PrismAPI /v1/documents/v2/ returned non-completed status: {post_data}")

    doc_id = post_data.get("id")
    if not doc_id:
        raise RuntimeError(f"PrismAPI response missing document id: {post_data}")

    # Step 2 — find the job for this document (jobs are ordered createdAt desc)
    jobs_resp = requests.get(
        f"{PRISM_BASE_URL}/v1/jobs/",
        headers=_headers(),
        params={"limit": 50},
        timeout=GET_TIMEOUT,
    )
    jobs_resp.raise_for_status()
    jobs = jobs_resp.json()

    job_id = next(
        (j["id"] for j in jobs if j.get("document_id") == doc_id),
        None,
    )
    if not job_id:
        raise RuntimeError(f"PrismAPI: no job found for document {doc_id}")

    # Step 3 — fetch the job result with full markdown content
    results_resp = requests.get(
        f"{PRISM_BASE_URL}/v1/results/jobs/{job_id}",
        headers=_headers(),
        params={"include_content": "true"},
        timeout=GET_TIMEOUT,
    )
    results_resp.raise_for_status()
    results = results_resp.json()

    markdown = ""
    for r in results:
        content = r.get("content")
        if isinstance(content, str) and len(content) > 10:
            markdown = content
            break

    print(f"PrismAPI markdown length: {len(markdown)}")
    print(f"PrismAPI markdown (first 500 chars): {markdown[:500]!r}")

    return {
        "markdown": markdown,
        "document_id": doc_id,
    }


def extract_tables_from_result(result: dict) -> list[dict]:
    """
    Parse the dict returned by upload_and_process and extract structured tables.

    Each returned table dict:
        {"headers": ["col1", "col2", ...], "rows": [{"col1": val, "col2": val}, ...]}
    """
    markdown = result.get("markdown") or ""
    if not markdown:
        return []
    return _parse_markdown_tables(markdown)


def _parse_markdown_tables(markdown: str) -> list[dict]:
    """
    Extract all GFM markdown tables from a string.

        | Header1 | Header2 |
        |---------|---------|
        | val1    | val2    |
    """
    tables = []
    lines = markdown.splitlines()
    _SEP_RE = re.compile(r"^\|[\s\-:| ]+\|$")
    i = 0

    while i < len(lines):
        line = lines[i].strip()
        if line.startswith("|") and line.endswith("|"):
            # Collect all contiguous pipe-delimited lines
            table_lines = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                table_lines.append(lines[i].strip())
                i += 1

            if len(table_lines) < 2:
                continue

            headers = [c.strip() for c in table_lines[0].split("|")[1:-1]]
            headers = [h for h in headers if h]
            if not headers:
                continue

            data_lines = [l for l in table_lines[1:] if not _SEP_RE.match(l)]

            rows = []
            for row_line in data_lines:
                cells = [c.strip() for c in row_line.split("|")[1:-1]]
                row_dict = {
                    (headers[j] if j < len(headers) else f"col_{j}"): cell
                    for j, cell in enumerate(cells)
                }
                if any(v for v in row_dict.values()):
                    rows.append(row_dict)

            tables.append({"headers": headers, "rows": rows})
        else:
            i += 1

    return tables
