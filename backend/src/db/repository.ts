import type { DatabaseSync } from 'node:sqlite';
import type {
  AnalysisRunRecord,
  CollectiveAnalysisResult,
  DocumentChunkRecord,
  DocumentDetail,
  DocumentFormat,
  DocumentRecord,
  DocumentStatus,
  ExtractedFactRecord,
  FactCategory,
  PerDocumentInsight,
  SessionDetail,
  SessionSummary,
} from '@workbench/shared';
import { runInTransaction } from './database.js';

interface SessionRow {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

interface SessionSummaryRow extends SessionRow {
  document_count: number;
  parsed_document_count: number;
  failed_document_count: number;
  analysis_count: number;
}

interface DocumentRow {
  id: string;
  session_id: string;
  original_name: string;
  stored_name: string;
  mime_type: string;
  format: string;
  size_bytes: number;
  sha256: string;
  status: string;
  error_code: string | null;
  error_message: string | null;
  page_count: number | null;
  word_count: number;
  char_count: number;
  metadata_json: string;
  created_at: string;
}

interface ChunkRow {
  id: string;
  document_id: string;
  chunk_index: number;
  location_label: string;
  content: string;
  char_count: number;
  token_estimate: number;
}

interface FactRow {
  id: string;
  document_id: string;
  document_name: string;
  category: string;
  label: string;
  value: string;
  normalized_value: string;
  location_label: string;
  raw_snippet: string;
  confidence: number;
}

interface AnalysisRow {
  id: string;
  session_id: string;
  instruction: string;
  provider: string;
  model: string;
  status: string;
  per_doc_insights_json: string;
  collective_result_json: string | null;
  token_usage_json: string;
  duration_ms: number;
  error_message: string | null;
  created_at: string;
}

export interface CreateDocumentInput {
  id: string;
  sessionId: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  format: DocumentFormat;
  sizeBytes: number;
  sha256: string;
  status: DocumentStatus;
  errorCode: string | null;
  errorMessage: string | null;
  pageCount: number | null;
  wordCount: number;
  charCount: number;
  metadata: Record<string, unknown>;
  createdAt: string;
  chunks: Omit<DocumentChunkRecord, 'documentId'>[];
  facts: Array<Omit<ExtractedFactRecord, 'documentId' | 'documentName'>>;
}

export interface CreateAnalysisInput {
  id: string;
  sessionId: string;
  instruction: string;
  provider: 'mock' | 'openai' | 'gemini';
  model: string;
  status: 'completed' | 'failed';
  perDocumentInsights: PerDocumentInsight[];
  collectiveResult: CollectiveAnalysisResult | null;
  tokenUsage: {
    estimatedInputTokens: number;
    estimatedOutputTokens: number;
    chunksAnalyzed: number;
    documentsAnalyzed: number;
  };
  durationMs: number;
  errorMessage: string | null;
  createdAt: string;
}

function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapDocumentRow(row: DocumentRow): DocumentRecord {
  return {
    id: row.id,
    sessionId: row.session_id,
    originalName: row.original_name,
    mimeType: row.mime_type,
    format: row.format as DocumentFormat,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    status: row.status as DocumentStatus,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    pageCount: row.page_count,
    wordCount: row.word_count,
    charCount: row.char_count,
    metadata: safeParseJson<Record<string, unknown>>(row.metadata_json, {}),
    createdAt: row.created_at,
  };
}

function mapAnalysisRow(row: AnalysisRow): AnalysisRunRecord {
  return {
    id: row.id,
    sessionId: row.session_id,
    instruction: row.instruction,
    provider: row.provider as 'mock' | 'openai' | 'gemini',
    model: row.model,
    status: row.status as 'completed' | 'failed',
    perDocumentInsights: safeParseJson<PerDocumentInsight[]>(row.per_doc_insights_json, []),
    collectiveResult: safeParseJson<CollectiveAnalysisResult | null>(row.collective_result_json, null),
    tokenUsage: safeParseJson(row.token_usage_json, {
      estimatedInputTokens: 0,
      estimatedOutputTokens: 0,
      chunksAnalyzed: 0,
      documentsAnalyzed: 0,
    }),
    durationMs: row.duration_ms,
    errorMessage: row.error_message,
    createdAt: row.created_at,
  };
}

export class WorkbenchRepository {
  constructor(private readonly db: DatabaseSync) {}

  createSession(id: string, title: string): SessionSummary {
    const now = new Date().toISOString();
    this.db
      .prepare('INSERT INTO sessions (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(id, title, now, now);

    return {
      id,
      title,
      documentCount: 0,
      parsedDocumentCount: 0,
      failedDocumentCount: 0,
      analysisCount: 0,
      createdAt: now,
      updatedAt: now,
    };
  }

  touchSession(sessionId: string): void {
    const now = new Date().toISOString();
    this.db.prepare('UPDATE sessions SET updated_at = ? WHERE id = ?').run(now, sessionId);
  }

  renameSession(sessionId: string, title: string): void {
    const now = new Date().toISOString();
    this.db.prepare('UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?').run(title, now, sessionId);
  }

  listSessions(): SessionSummary[] {
    const rows = this.db
      .prepare(
        `SELECT
           s.id,
           s.title,
           s.created_at,
           s.updated_at,
           (SELECT COUNT(*) FROM documents d WHERE d.session_id = s.id) AS document_count,
           (SELECT COUNT(*) FROM documents d WHERE d.session_id = s.id AND d.status = 'parsed') AS parsed_document_count,
           (SELECT COUNT(*) FROM documents d WHERE d.session_id = s.id AND d.status != 'parsed') AS failed_document_count,
           (SELECT COUNT(*) FROM analysis_runs a WHERE a.session_id = s.id) AS analysis_count
         FROM sessions s
         ORDER BY s.updated_at DESC`,
      )
      .all() as unknown as SessionSummaryRow[];

    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      documentCount: row.document_count,
      parsedDocumentCount: row.parsed_document_count,
      failedDocumentCount: row.failed_document_count,
      analysisCount: row.analysis_count,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  getSessionDetail(sessionId: string): SessionDetail | null {
    const session = this.db
      .prepare('SELECT id, title, created_at, updated_at FROM sessions WHERE id = ?')
      .get(sessionId) as unknown as SessionRow | undefined;

    if (!session) return null;

    const docRows = this.db
      .prepare('SELECT * FROM documents WHERE session_id = ? ORDER BY created_at ASC')
      .all(sessionId) as unknown as DocumentRow[];

    const analysisRows = this.db
      .prepare('SELECT * FROM analysis_runs WHERE session_id = ? ORDER BY created_at DESC')
      .all(sessionId) as unknown as AnalysisRow[];

    return {
      id: session.id,
      title: session.title,
      createdAt: session.created_at,
      updatedAt: session.updated_at,
      documents: docRows.map(mapDocumentRow),
      analyses: analysisRows.map(mapAnalysisRow),
    };
  }

  deleteSession(sessionId: string): boolean {
    const result = this.db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    return Number(result.changes) > 0;
  }

  saveDocumentWithArtifacts(input: CreateDocumentInput): DocumentRecord {
    return runInTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO documents (
            id, session_id, original_name, stored_name, mime_type, format,
            size_bytes, sha256, status, error_code, error_message,
            page_count, word_count, char_count, metadata_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.sessionId,
          input.originalName,
          input.storedName,
          input.mimeType,
          input.format,
          input.sizeBytes,
          input.sha256,
          input.status,
          input.errorCode,
          input.errorMessage,
          input.pageCount,
          input.wordCount,
          input.charCount,
          JSON.stringify(input.metadata),
          input.createdAt,
        );

      const insertChunk = this.db.prepare(
        `INSERT INTO document_chunks (
          id, document_id, chunk_index, location_label, content, char_count, token_estimate
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );

      for (const chunk of input.chunks) {
        insertChunk.run(
          chunk.id,
          input.id,
          chunk.chunkIndex,
          chunk.locationLabel,
          chunk.content,
          chunk.charCount,
          chunk.tokenEstimate,
        );
      }

      const insertFact = this.db.prepare(
        `INSERT INTO extracted_facts (
          id, document_id, category, label, value, normalized_value,
          location_label, raw_snippet, confidence
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );

      for (const fact of input.facts) {
        insertFact.run(
          fact.id,
          input.id,
          fact.category,
          fact.label,
          fact.value,
          fact.normalizedValue,
          fact.locationLabel,
          fact.rawSnippet,
          fact.confidence,
        );
      }

      this.touchSession(input.sessionId);

      const created = this.db
        .prepare('SELECT * FROM documents WHERE id = ?')
        .get(input.id) as unknown as DocumentRow;

      return mapDocumentRow(created);
    });
  }

  getDocumentDetail(documentId: string): DocumentDetail | null {
    const docRow = this.db
      .prepare('SELECT * FROM documents WHERE id = ?')
      .get(documentId) as unknown as DocumentRow | undefined;

    if (!docRow) return null;

    const chunkRows = this.db
      .prepare('SELECT * FROM document_chunks WHERE document_id = ? ORDER BY chunk_index ASC')
      .all(documentId) as unknown as ChunkRow[];

    const factRows = this.db
      .prepare(
        `SELECT ef.*, d.original_name AS document_name
         FROM extracted_facts ef
         JOIN documents d ON d.id = ef.document_id
         WHERE ef.document_id = ?
         ORDER BY ef.rowid ASC`,
      )
      .all(documentId) as unknown as FactRow[];

    return {
      ...mapDocumentRow(docRow),
      chunks: chunkRows.map((c) => ({
        id: c.id,
        documentId: c.document_id,
        chunkIndex: c.chunk_index,
        locationLabel: c.location_label,
        content: c.content,
        charCount: c.char_count,
        tokenEstimate: c.token_estimate,
      })),
      facts: factRows.map((f) => ({
        id: f.id,
        documentId: f.document_id,
        documentName: f.document_name,
        category: f.category as FactCategory,
        label: f.label,
        value: f.value,
        normalizedValue: f.normalized_value,
        locationLabel: f.location_label,
        rawSnippet: f.raw_snippet,
        confidence: f.confidence,
      })),
    };
  }

  getParsedDocumentsWithDetails(sessionId: string): DocumentDetail[] {
    const docRows = this.db
      .prepare("SELECT * FROM documents WHERE session_id = ? AND status = 'parsed' ORDER BY created_at ASC")
      .all(sessionId) as unknown as DocumentRow[];

    return docRows
      .map((doc) => this.getDocumentDetail(doc.id))
      .filter((doc): doc is DocumentDetail => doc !== null);
  }

  deleteDocument(documentId: string): { deleted: boolean; storedName: string | null; sessionId: string | null } {
    const doc = this.db
      .prepare('SELECT stored_name, session_id FROM documents WHERE id = ?')
      .get(documentId) as unknown as { stored_name: string; session_id: string } | undefined;

    if (!doc) {
      return { deleted: false, storedName: null, sessionId: null };
    }

    const res = this.db.prepare('DELETE FROM documents WHERE id = ?').run(documentId);
    if (Number(res.changes) > 0) {
      this.touchSession(doc.session_id);
      return { deleted: true, storedName: doc.stored_name, sessionId: doc.session_id };
    }
    return { deleted: false, storedName: null, sessionId: null };
  }

  saveAnalysisRun(input: CreateAnalysisInput): AnalysisRunRecord {
    return runInTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO analysis_runs (
            id, session_id, instruction, provider, model, status,
            per_doc_insights_json, collective_result_json, token_usage_json,
            duration_ms, error_message, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.sessionId,
          input.instruction,
          input.provider,
          input.model,
          input.status,
          JSON.stringify(input.perDocumentInsights),
          input.collectiveResult ? JSON.stringify(input.collectiveResult) : null,
          JSON.stringify(input.tokenUsage),
          input.durationMs,
          input.errorMessage,
          input.createdAt,
        );

      this.touchSession(input.sessionId);

      const row = this.db
        .prepare('SELECT * FROM analysis_runs WHERE id = ?')
        .get(input.id) as unknown as AnalysisRow;

      return mapAnalysisRow(row);
    });
  }
}
