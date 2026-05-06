# MapLayer Architecture

## AI Backend — Quick Reference

```
┌─────────────────────────────────────────────────────────────────┐
│                        MapLayer Backend                         │
│                        (FastAPI / Python)                       │
└──────────────────────┬───────────────────────┬─────────────────┘
                       │                       │
           ┌───────────▼──────────┐  ┌─────────▼────────────────┐
           │     MaintServe       │  │        PrismAPI           │
           │  (your local server) │  │   (your local server)    │
           │                      │  │                          │
           │  POST /api/v1/       │  │  POST /v1/documents/v2/  │
           │    chat/completions  │  │  GET  /v1/jobs/          │
           │                      │  │  GET  /v1/results/jobs/  │
           │  Model: Qwen3-VL-8B  │  │  (Qwen pipeline OCR)    │
           │  OpenAI-compatible   │  │                          │
           └──────────────────────┘  └──────────────────────────┘
```

### Who calls what

| Task | Service Used | Endpoint |
|---|---|---|
| PDF OCR / table extraction | PrismAPI | `POST /v1/documents/v2/` → `GET /v1/jobs/` → `GET /v1/results/jobs/{id}` |
| Column header analysis | PrismAPI (extract) → MaintServe (reason) | Both |
| Schema matching / confidence scoring | MaintServe | `/api/v1/chat/completions` |
| CSV/Excel column mapping | MaintServe | `/api/v1/chat/completions` |
| Row data extraction / mapping to schema | MaintServe | `/api/v1/chat/completions` |
| Analytics metric discovery | MaintServe | `/api/v1/chat/completions` |
| Comparison narrative generation | MaintServe | `/api/v1/chat/completions` |

### The two-step PDF pipeline

```
PDF page (base64)
      │
      ▼
  PrismAPI /v1/documents/v2/          ← OCR + table structure recognition
      │  returns: markdown + table headers/rows
      │
      ▼
  MaintServe /api/v1/chat/completions  ← reasoning on top of OCR output
      │  tasks: schema matching, row-to-schema mapping, fallback header detection
      │
      ▼
  Structured dataset rows → PostgreSQL
```

---

## Overview

MapLayer is a data ingestion platform that lets users upload CSV, Excel, and PDF files, map them to structured schemas, and query the resulting datasets through analytics views. AI drives the heavy lifting — schema matching, column mapping, table extraction from PDFs, and narrative generation.

---

## System Components

```
┌────────────────────────────────────────────────────────────────────────────┐
│                              User Browser                                  │
│                         Next.js Frontend (:3001)                           │
└──────────────────────────────────┬─────────────────────────────────────────┘
                                   │ REST/HTTP
┌──────────────────────────────────▼─────────────────────────────────────────┐
│                       FastAPI Backend (:8002)                               │
│                                                                            │
│  Routers:                                                                  │
│   /ingest        — CSV / Excel upload, schema auto-mapping, dataset CRUD   │
│   /pdf           — PDF preview, AI analysis, AI extraction                 │
│   /schemas       — Static schema CRUD                                      │
│   /analytics     — Metric discovery, data profiling, narrative generation  │
│   /map           — Logical dataset / composite view queries                │
│   /compose       — Composite views across multiple datasets                │
└──────┬──────────────────┬───────────────────────────┬──────────────────────┘
       │                  │                           │
       ▼                  ▼                           ▼
  PostgreSQL          Celery Worker              Qdrant (vector DB)
  (:5432)             (async jobs)               (:6333)
  — dataset tables    — bulk CSV/Excel           — (reserved for
  — schema metadata     background ingestion       future semantic search)
  — job tracking      — uses Redis broker
                           │
                      Redis (:6379)
                      — task queue / broker
```

---

## AI Services

MapLayer uses two self-hosted AI services. Neither is cloud-hosted — both run on your local network.

### 1. MaintServe — Text Reasoning

| Property | Value |
|---|---|
| Endpoint | `POST /api/v1/chat/completions` |
| Protocol | OpenAI-compatible chat completions |
| Model | `Qwen/Qwen3-VL-8B-Instruct` |
| Auth | `X-API-Key` header |
| Config | `MAINTSERVE_BASE_URL`, `MAINTSERVE_API_KEY`, `MAINTSERVE_MODEL` |

Used for all structured reasoning tasks — schema matching, column mapping, data extraction decisions, narrative text generation.

### 2. PrismAPI — Document Extraction

| Property | Value |
|---|---|
| Endpoint | `POST /v1/documents/v2/` |
| Protocol | Custom REST (multipart file upload) |
| Pipeline | Qwen VL OCR + table recognition |
| Auth | `X-API-Key` header |
| Config | `PRISM_BASE_URL`, `PRISM_API_KEY` |

Used exclusively for PDF ingestion. Runs full OCR and table structure detection on PDF pages. Returns markdown and structured table data.

Three-step call sequence:
```
POST /v1/documents/v2/          → upload PDF page, get document_id
GET  /v1/jobs/?limit=50         → find the processing job for that document
GET  /v1/results/jobs/{job_id}  → fetch extracted markdown + tables
```

---

## AI Function Map

All AI calls are orchestrated through `src/services/gemini.py` (named historically — no longer uses Google Gemini).

| Function | Calls | Purpose |
|---|---|---|
| `map_columns_with_ai` | MaintServe | Map source CSV/Excel columns to target schema keys |
| `choose_best_schema_with_ai` | MaintServe | Auto-select best static or dynamic schema for an uploaded file |
| `generate_narrative_with_ai` | MaintServe | Generate 3-bullet executive summary from dataset statistics |
| `suggest_comparison_config_with_ai` | MaintServe | Suggest group-by keys and value columns for vendor comparison pivot |
| `generate_comparison_narrative_with_ai` | MaintServe | Generate vendor comparison headline + bullets + recommendation |
| `discover_metrics_with_ai` | MaintServe | Suggest 5–8 SQL aggregate metrics for a dataset |
| `extract_pdf_table_with_ai` | PrismAPI → MaintServe | OCR a PDF page, then map rows to target schema |
| `analyze_pdf_table` | PrismAPI → MaintServe | OCR a PDF page, detect column headers, rank all schemas by confidence |

---

## PDF Ingestion Pipeline

```
User uploads PDF
      │
      ▼
 /pdf/preview  →  render page thumbnail (72 DPI PNG via PyMuPDF)
                  returns base64 PNG to frontend for display

      │  (user clicks Analyze Table)
      ▼
 /pdf/analyze
      ├─ render single page as base64 PDF
      ├─ PrismAPI /v1/documents/v2/  →  OCR + table header detection
      ├─ MaintServe chat/completions →  rank ALL schemas by column overlap
      │     confidence = matched_cols / max(detected_cols, schema_cols)
      └─ returns: detected_columns[], all_matches[] ranked, best_match | null

      │  (user selects schema and clicks Extract & Save)
      ▼
 /pdf/extract
      ├─ render single page as base64 PDF
      ├─ PrismAPI /v1/documents/v2/  →  OCR + table rows
      ├─ MaintServe chat/completions →  map OCR rows to schema keys
      ├─ create PostgreSQL table  upload_{uuid}
      ├─ insert rows
      └─ persist Dataset metadata
```

Three extraction modes supported:
- **Static schema** — user picks a pre-defined schema; AI maps OCR rows to its exact column keys
- **Auto-detect** — no schema selected; AI discovers columns from OCR output and creates a dynamic schema on the fly
- **Dynamic columns** — user provides a custom column list inline

---

## CSV / Excel Ingestion Pipeline

```
User uploads file
      │
      ▼
 POST /ingest/upload
      ├─ parse file with pandas (xlsx, xlsm, csv)
      ├─ infer column types (schema_inference.py)
      ├─ MaintServe → choose_best_schema_with_ai
      │     compares source columns + sample data against all static + dynamic schemas
      ├─ MaintServe → map_columns_with_ai
      │     maps source columns to target schema keys with confidence scores
      ├─ create PostgreSQL table  upload_{uuid}
      ├─ insert rows
      └─ persist Dataset metadata + column mapping

 (large files / batch)
      └─ POST /ingest/upload-batch
            → Celery task (async, tracked via UploadJob)
            → Flower UI at :5555 for worker monitoring
```

---

## Schema System

Two schema types exist side by side:

| Type | Description | Source |
|---|---|---|
| **Static** | Fixed production contracts with named columns, types, aliases | Defined by user in Profiles UI |
| **Dynamic** | AI-discovered groupings from previously ingested files | Auto-created during ingestion or promoted from a dataset |

Schemas live in `target_schemas` + `target_columns` tables. Each ingested dataset stores its `column_mapping` (source key → target key) and records which schema it matched.

---

## Data Storage

| Store | Purpose |
|---|---|
| PostgreSQL | Schema metadata, dataset metadata, column mappings, per-dataset data tables (`upload_*`) |
| Redis | Celery task broker and result backend |
| Qdrant | Vector store (provisioned, reserved for future semantic search / RAG features) |

---

## Infrastructure (Docker Compose)

| Container | Image | Port | Role |
|---|---|---|---|
| `maplayer-api` | custom (backend.Dockerfile) | 8002 | FastAPI backend |
| `maplayer-worker` | custom (backend.Dockerfile) | — | Celery worker (hot-reload via watchfiles) |
| `maplayer-frontend` | custom (frontend/Dockerfile) | 3001 | Next.js frontend |
| `maplayer-postgres` | postgres:15 | 5432 | Primary database |
| `maplayer-redis` | redis:7-alpine | 6379 | Broker + cache |
| `maplayer-qdrant` | qdrant/qdrant | 6333/6334 | Vector DB |
| `maplayer-flower` | mher/flower | 5555 | Celery task monitor |

The API and worker containers join both `maplayer-network` (internal) and `prism-network` (external — shared with PrismAPI so the backend can reach PrismAPI over Docker networking).

---

## Key Source Files

```
src/
  main.py                        — FastAPI app, router mounts
  models.py                      — SQLAlchemy ORM models
  schemas.py                     — Pydantic request/response models
  celery_app.py                  — Celery configuration
  database.py                    — DB engine + session factory

  routers/
    ingest.py                    — CSV/Excel upload, dataset CRUD
    pdf_extract.py               — PDF preview / analyze / extract
    schemas.py                   — Static schema CRUD
    analytics.py                 — Profiling, metrics, narratives, comparison
    map_endpoint.py              — Logical dataset queries
    composite_views.py           — Cross-dataset composite views

  services/
    gemini.py                    — AI orchestration (all AI function calls)
    maintserve_client.py         — MaintServe HTTP client (chat completions)
    prism_client.py              — PrismAPI HTTP client (document extraction)
    pdf_extractor.py             — PyMuPDF page rendering (preview thumbnails)
    data_processor.py            — pandas file loading
    schema_inference.py          — column type inference
    schema_resolver.py           — schema matching logic
    dataset_store.py             — PostgreSQL table creation + row insertion
    ingestion_service.py         — orchestrates full ingest flow

frontend/
  app/
    upload/page.tsx              — File ingestion UI (CSV, Excel, PDF)
    mapping/page.tsx             — Dataset → schema mapping UI
  components/
    upload/UploadResults.tsx     — Post-upload result display
  lib/api.ts                    — All frontend API calls
  types/index.ts                — Shared TypeScript types
```

---

## Environment Variables

| Variable | Service | Default | Purpose |
|---|---|---|---|
| `MAINTSERVE_BASE_URL` | MaintServe | `http://localhost:8000/api/v1` | Chat completions base URL |
| `MAINTSERVE_API_KEY` | MaintServe | `ms_admin_default_key_change_me` | API key for MaintServe |
| `MAINTSERVE_MODEL` | MaintServe | `Qwen/Qwen3-VL-8B-Instruct` | Model name to pass in requests |
| `PRISM_BASE_URL` | PrismAPI | `http://localhost:9000` | Document extraction base URL |
| `PRISM_API_KEY` | PrismAPI | `` | API key for PrismAPI |
| `DATABASE_URL` | PostgreSQL | — | SQLAlchemy connection string |
| `REDIS_URL` | Redis | `redis://redis:6379/0` | Celery broker URL |
