import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import type { DocumentFormat, DocumentRecord } from '@workbench/shared';
import type { WorkbenchRepository } from '../db/repository.js';
import { chunkSections } from './chunker.js';
import { extractDeterministicFacts } from './factExtractor.js';
import { CsvExtractor } from './extractors/csvExtractor.js';
import { ImageOcrExtractor } from './extractors/imageOcrExtractor.js';
import { PdfExtractor } from './extractors/pdfExtractor.js';
import { TextExtractor } from './extractors/textExtractor.js';
import type { DocumentExtractor } from './extractors/types.js';
import { validateUploadedFile } from './validation.js';

export interface IngestConfig {
  uploadDir: string;
  maxFileSizeBytes: number;
  maxChunkChars: number;
  overlapChars: number;
}

export interface IngestFileInput {
  originalName: string;
  mimeType: string;
  buffer: Buffer;
}

const EXTRACTORS: Partial<Record<DocumentFormat, DocumentExtractor>> = {
  pdf: new PdfExtractor(),
  csv: new CsvExtractor(),
  txt: new TextExtractor(),
  image: new ImageOcrExtractor(),
};

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/**
 * Securely validates, persists, extracts, chunks, and indexes uploaded files.
 * Unsupported or corrupt files are recorded with structured error details so a single
 * bad document never aborts the rest of the multi-document upload batch.
 */
export async function ingestDocument(
  repo: WorkbenchRepository,
  sessionId: string,
  file: IngestFileInput,
  cfg: IngestConfig,
): Promise<DocumentRecord> {
  const docId = uuidv4();
  const createdAt = new Date().toISOString();
  const validation = validateUploadedFile(
    file.originalName,
    file.mimeType,
    file.buffer,
    cfg.maxFileSizeBytes,
  );

  if (!validation.ok) {
    return repo.saveDocumentWithArtifacts({
      id: docId,
      sessionId,
      originalName: validation.sanitizedName,
      storedName: '',
      mimeType: validation.mimeType,
      format: validation.format,
      sizeBytes: file.buffer.length,
      sha256: validation.sha256,
      status: validation.status,
      errorCode: validation.errorCode,
      errorMessage: validation.errorMessage,
      pageCount: null,
      wordCount: 0,
      charCount: 0,
      metadata: {},
      createdAt,
      chunks: [],
      facts: [],
    });
  }

  // Persist validated binary safely using UUID filename (prevents path traversal/overwrite)
  fs.mkdirSync(cfg.uploadDir, { recursive: true });
  const ext = path.extname(validation.sanitizedName).toLowerCase() || '.bin';
  const storedName = `${docId}${ext}`;
  const storedPath = path.join(cfg.uploadDir, storedName);
  fs.writeFileSync(storedPath, file.buffer);

  const extractor = EXTRACTORS[validation.format];
  if (!extractor) {
    return repo.saveDocumentWithArtifacts({
      id: docId,
      sessionId,
      originalName: validation.sanitizedName,
      storedName,
      mimeType: validation.mimeType,
      format: validation.format,
      sizeBytes: file.buffer.length,
      sha256: validation.sha256,
      status: 'unsupported',
      errorCode: 'NO_EXTRACTOR_FOR_FORMAT',
      errorMessage: `No extractor registered for format "${validation.format}".`,
      pageCount: null,
      wordCount: 0,
      charCount: 0,
      metadata: {},
      createdAt,
      chunks: [],
      facts: [],
    });
  }

  const extraction = await extractor.extract(file.buffer, validation.sanitizedName);
  if (!extraction.ok) {
    return repo.saveDocumentWithArtifacts({
      id: docId,
      sessionId,
      originalName: validation.sanitizedName,
      storedName,
      mimeType: validation.mimeType,
      format: validation.format,
      sizeBytes: file.buffer.length,
      sha256: validation.sha256,
      status: 'failed',
      errorCode: extraction.errorCode,
      errorMessage: extraction.errorMessage,
      pageCount: null,
      wordCount: 0,
      charCount: 0,
      metadata: {},
      createdAt,
      chunks: [],
      facts: [],
    });
  }

  const fullText = extraction.sections.map((s) => s.text).join('\n\n');
  const chunks = chunkSections(extraction.sections, {
    maxChunkChars: cfg.maxChunkChars,
    overlapChars: cfg.overlapChars,
  });
  const facts = extractDeterministicFacts(chunks, extraction.format);

  return repo.saveDocumentWithArtifacts({
    id: docId,
    sessionId,
    originalName: validation.sanitizedName,
    storedName,
    mimeType: validation.mimeType,
    format: extraction.format,
    sizeBytes: file.buffer.length,
    sha256: validation.sha256,
    status: 'parsed',
    errorCode: null,
    errorMessage: null,
    pageCount: extraction.pageCount,
    wordCount: countWords(fullText),
    charCount: fullText.length,
    metadata: extraction.metadata,
    createdAt,
    chunks,
    facts,
  });
}
