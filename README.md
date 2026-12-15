# Multi-Document Intelligence Workbench

A full-stack TypeScript application for uploading heterogeneous documents, running user-defined cross-document analysis instructions, and inspecting structured insights—with strict document boundary preservation, verifiable source provenance, and explicit separation between deterministically extracted facts and AI-generated interpretation.

---

## Architecture

The repository is structured as an npm workspace monorepo (`shared`, `backend`, `frontend`):

```text
multi-document-intelligence-workbench/
├── shared/                     # Shared TypeScript domain contracts (@workbench/shared)
├── backend/
│   ├── src/
│   │   ├── db/
│   │   │   ├── schema.sql      # Relational SQLite schema (sessions, documents, chunks, facts, analyses)
│   │   │   ├── database.ts     # Node built-in SQLite (node:sqlite) connection & transactions
│   │   │   ├── repository.ts   # Typed data access layer
│   │   │   └── seed.ts         # Idempotent seed script using synthetic sample documents
│   │   ├── pipeline/
│   │   │   ├── validation.ts   # Extension, MIME, magic-byte signature, size & filename sanitization
│   │   │   ├── extractors/     # Modular extractors: PDF, CSV, TXT/MD, Image (Tesseract OCR)
│   │   │   ├── chunker.ts      # Bounded chunking with location labels & overlap
│   │   │   ├── factExtractor.ts# Deterministic rule-based fact & obligation extraction
│   │   │   └── ingestPipeline.ts
│   │   ├── analysis/
│   │   │   ├── analysisOrchestrator.ts  # Two-stage analysis coordinator
│   │   │   ├── localEngine.ts           # Deterministic cross-document analyzer (AI_PROVIDER=mock)
│   │   │   ├── llmClient.ts             # OpenAI & Google Gemini structured JSON clients
│   │   │   └── outputSchemas.ts         # Zod schemas validating AI responses
│   │   ├── routes/
│   │   │   └── workbenchRoutes.ts       # Express REST endpoints
│   │   └── __tests__/
│   │       └── workbench.test.ts        # Validation, chunking, and E2E Supertest suite
├── frontend/
│   └── src/
│       ├── api/client.ts                # Typed API client
│       ├── components/                  # Uploader, Tabbed AnalysisViews, Provenance Inspector Drawer
│       └── __tests__/AnalysisViews.test.tsx
├── samples/                    # 4 synthetic documents (2 PDFs, 1 CSV, 1 TXT) with planted discrepancies
└── .env.example
```

### Two-Stage Provenance-Preserving Pipeline

Rather than concatenating multiple files into an unstructured prompt, the backend enforces strict boundaries:

1. **Ingestion & Deterministic Fact Extraction**:
   - Each uploaded file is validated via extension, MIME type, binary magic bytes (`%PDF-`, PNG/JPEG headers, UTF-8 text checks), and SHA-256 hashing.
   - Format-specific extractors emit location-tagged sections (`Page N`, `Rows A-B`, `Lines A-B`, `Image OCR`).
   - Oversized sections are chunked with overlap (`MAX_CHUNK_CHARS`, `CHUNK_OVERLAP_CHARS`).
   - Before any AI inference runs, `extractDeterministicFacts` extracts verifiable facts (entities, registration/licence IDs, addresses, dates, currency amounts, obligations) anchored to exact `(documentId, locationLabel, rawSnippet)`.
2. **Stage 1 — Independent Per-Document Analysis**:
   - Each document is profiled in isolation (`PerDocumentInsight`), summarizing document type, entities, obligations, and bounded chunk coverage.
3. **Stage 2 — Collective Cross-Document Synthesis**:
   - Per-document profiles and provenance-tagged facts (`[DOC_ID | FILE | LOC]`) are synthesized against the user's instruction into 5 structured views:
     - **Consolidated Summary**
     - **Structured Comparison Table**
     - **Discrepancies** (side-by-side conflicting claims + severity)
     - **Missing Information Report**
     - **Key-Value Extraction** (explicitly badged `Verified Fact` vs. `AI Interpretation`)

---

## Setup Instructions

### Prerequisites
- **Node.js `>= 22.5.0`** (uses built-in `node:sqlite`, avoiding native C++ addon compilation failures)
- **npm `>= 10`**

### Installation & Running Locally

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment**:
   ```bash
   cp .env.example .env
   ```
   By default, `AI_PROVIDER=mock` runs the built-in deterministic cross-document analyzer with zero external API keys required. To use a live LLM, set `AI_PROVIDER=openai` (with `OPENAI_API_KEY`) or `AI_PROVIDER=gemini` (with `GEMINI_API_KEY`).

3. **Build shared types and seed sample data (optional)**:
   ```bash
   npm run build --workspace=shared
   npm run seed
   ```

4. **Start backend and frontend dev servers**:
   ```bash
   npm run dev
   ```
   - Frontend: `http://localhost:5173`
   - Backend API: `http://localhost:4000/api`

5. **Run automated tests & typechecks**:
   ```bash
   npm run typecheck
   npm test
   ```

---

## Completed Functionality

- **Multi-format document ingestion**: Supports `.pdf` (via `pdf-parse`), `.csv` (via `csv-parse` with automatic numeric column totals), `.txt`/`.md`, and `.png`/`.jpg` (via `tesseract.js` OCR).
- **Graceful partial-batch handling**: Invalid, empty, binary-spoofed, or unsupported files in a multi-file upload are recorded with structured `errorCode` and `errorMessage` statuses without aborting valid documents in the same batch.
- **Relational persistence**: SQLite schema (`backend/src/db/schema.sql`) storing sessions, documents, indexed chunks, deterministic facts, and versioned analysis runs.
- **Interactive Provenance Inspector**: Clicking any `[filename • Location]` citation pill opens a slide-over inspector showing the exact chunk text and extracted facts for that document.
- **Copy & Export**: One-click **Copy Markdown** and **Copy JSON** for generated reports.
- **Synthetic Sample Dataset**: 4 synthetic files in `samples/` (`01_credit_application_form.pdf`, `02_financial_ledger_fy2026.csv`, `03_transport_licence_registry_extract.txt`, `04_auditor_risk_memo.pdf`) containing deliberate discrepancies in revenue, net profit, licence number, and registered address, plus missing supporting documents.

---

## Assumptions

- Uploaded documents are primarily English-language business, financial, regulatory, or application records.
- In `mock` mode, cross-document comparison aligns canonical business attributes (legal name, registration/tax ID, licence number, address, revenue, profit, assets, liabilities, dates, and obligations) using deterministic extraction and normalization; free-form semantic nuances require an LLM provider (`openai` or `gemini`).
- Image OCR (`tesseract.js`) assumes either cached/accessible Tesseract English language data or falls back gracefully with an `OCR_FAILED` document status if offline.

---

## Known Limitations

- **Scanned PDFs**: `pdf-parse` extracts embedded text streams; purely rasterized/scanned PDFs without an OCR text layer are flagged with `EMPTY_PDF_TEXT` rather than rasterizing pages to Tesseract.
- **Very Large Documents**: Prompts cap chunks per document (`MAX_CHUNKS_PER_DOC_PROMPT`, sampling head/middle/tail chunks) to respect LLM context windows; retrieval-augmented chunk ranking (embeddings/BM25) is not yet implemented.
- **Single-Node SQLite**: Designed for local single-process evaluation (`node:sqlite` WAL mode); horizontal multi-instance scaling requires PostgreSQL.

---

## Security Considerations

- **File Validation & Magic-Byte Sniffing**: Rejects files exceeding `MAX_FILE_SIZE_MB`, empty files, binary payloads masquerading as `.txt`/`.csv` (NUL-byte & control-char checks), and `.pdf`/image files lacking valid binary headers.
- **Path Traversal Prevention**: Original filenames are sanitized strictly for display metadata; files are stored on disk under server-generated UUID filenames.
- **HTTP Hardening**: Uses `helmet`, explicit `CORS_ORIGIN`, JSON body size caps (`2mb`), and Zod schema validation on all API inputs and external LLM JSON outputs.
- **Deletion Hygiene**: Deleting a document or session cascades relational rows and unlinks stored upload files from disk.

---

## How the Solution Would Be Productionised

1. **Database & Storage**: Migrate SQLite (`WorkbenchRepository`) to PostgreSQL (with `pgvector` for semantic chunk retrieval) and move local disk uploads (`UPLOAD_DIR`) to encrypted object storage (S3/GCS) with pre-signed uploads and ClamAV malware scanning.
2. **Async Job Queue**: Offload PDF/OCR extraction and multi-stage LLM calls to a background worker queue (BullMQ / Cloud Tasks) with WebSocket or SSE progress streaming.
3. **Hybrid Retrieval for Large Docs**: Index chunks with embeddings + full-text search so Stage 1 selects the top-$k$ instruction-relevant chunks rather than fixed head/middle/tail sampling.
4. **Auth & Observability**: Add OIDC/JWT tenant authentication, per-tenant row-level isolation, structured OpenTelemetry tracing, and rate limiting.

---

## AI Tooling Disclosure & Personal Design Decisions

- **AI Development Tools Used**: Antigravity AI coding assistant was used to accelerate boilerplate generation, TypeScript type scaffolding, and test authoring.
- **Architectural & Implementation Decisions**:
  - Chose a **two-stage bounded architecture** (per-document profiling + provenance-tagged collective synthesis) over single-prompt concatenation to guarantee traceability.
  - Separated **deterministic fact extraction** (`factExtractor.ts`) from AI synthesis so financial figures, dates, and identifiers are auditable verbatim against source chunks (`Verified Fact` vs. `AI Interpretation`).
  - Selected **Node's built-in `node:sqlite`** after validating that native addons (`better-sqlite3`) require C++ toolchain headers not portable across all environments, ensuring zero-friction local setup.
