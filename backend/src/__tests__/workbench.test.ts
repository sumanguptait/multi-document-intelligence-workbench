import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AnalysisRunRecord, DocumentDetail, UploadBatchResponse } from '@workbench/shared';
import { createApp } from '../app.js';
import { openDatabase } from '../db/database.js';
import { WorkbenchRepository } from '../db/repository.js';
import { chunkSections } from '../pipeline/chunker.js';
import { validateUploadedFile } from '../pipeline/validation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES_DIR = path.resolve(__dirname, '../../../samples');

describe('Document Validation & Chunking', () => {
  it('sanitizes filenames and rejects spoofed PDFs, empty files, and unsupported formats', () => {
    const emptyRes = validateUploadedFile('empty.txt', 'text/plain', Buffer.alloc(0), 1024 * 1024);
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) expect(emptyRes.errorCode).toBe('EMPTY_FILE');

    const spoofPdf = validateUploadedFile(
      '../../evil.pdf',
      'application/pdf',
      Buffer.from('NOT_A_PDF_HEADER'),
      1024 * 1024,
    );
    expect(spoofPdf.ok).toBe(false);
    if (!spoofPdf.ok) {
      expect(spoofPdf.sanitizedName).toBe('evil.pdf');
      expect(spoofPdf.errorCode).toBe('INVALID_PDF_SIGNATURE');
    }

    const unsupported = validateUploadedFile(
      'payload.exe',
      'application/octet-stream',
      Buffer.from('MZ...'),
      1024 * 1024,
    );
    expect(unsupported.ok).toBe(false);
    if (!unsupported.ok) {
      expect(unsupported.status).toBe('unsupported');
      expect(unsupported.errorCode).toBe('UNSUPPORTED_FORMAT');
    }
  });

  it('chunks large sections cleanly while preserving location provenance', () => {
    const longParagraph = Array.from({ length: 120 }, (_, i) => `Sentence number ${i + 1} with factual details.`).join(' ');
    const chunks = chunkSections([{ locationLabel: 'Page 4', text: longParagraph }], {
      maxChunkChars: 600,
      overlapChars: 80,
    });

    expect(chunks.length).toBeGreaterThan(3);
    expect(chunks[0]?.locationLabel).toBe('Page 4 (Part 1)');
    expect(chunks[1]?.locationLabel).toBe('Page 4 (Part 2)');
    expect(chunks.every((c) => c.charCount <= 600)).toBe(true);
  });
});

describe('Multi-Document Intelligence Workbench API (End-to-End)', () => {
  let tempUploadDir: string;
  let app: ReturnType<typeof createApp>;

  beforeAll(() => {
    tempUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-test-'));
    const db = openDatabase(':memory:');
    const repo = new WorkbenchRepository(db);
    app = createApp({
      repo,
      corsOrigin: 'http://localhost:5173',
      ingestConfig: {
        uploadDir: tempUploadDir,
        maxFileSizeBytes: 5 * 1024 * 1024,
        maxChunkChars: 3500,
        overlapChars: 250,
      },
      maxFilesPerSession: 15,
      defaultProvider: 'mock',
      samplesDir: SAMPLES_DIR,
    });
  });

  afterAll(() => {
    fs.rmSync(tempUploadDir, { recursive: true, force: true });
  });

  it('ingests mixed valid + invalid files gracefully and detects cross-document discrepancies with provenance', async () => {
    const createRes = await request(app)
      .post('/api/sessions')
      .send({ title: 'Integration Test Case' })
      .expect(201);

    const sessionId = createRes.body.session.id as string;

    const uploadRes = await request(app)
      .post(`/api/sessions/${sessionId}/documents`)
      .attach('files', path.join(SAMPLES_DIR, '01_credit_application_form.pdf'))
      .attach('files', path.join(SAMPLES_DIR, '02_financial_ledger_fy2026.csv'))
      .attach('files', path.join(SAMPLES_DIR, '03_transport_licence_registry_extract.txt'))
      .attach('files', path.join(SAMPLES_DIR, '04_auditor_risk_memo.pdf'))
      .attach('files', Buffer.from('binary-ish\x00data'), 'corrupt_notes.txt')
      .expect(201);

    const batch = uploadRes.body as UploadBatchResponse;
    expect(batch.uploaded).toHaveLength(5);
    expect(batch.rejectedCount).toBe(1);

    const failedDoc = batch.uploaded.find((d) => d.originalName === 'corrupt_notes.txt');
    expect(failedDoc?.status).toBe('failed');
    expect(failedDoc?.errorCode).toBe('BINARY_CONTENT_IN_TEXT_FILE');

    const parsedDocs = batch.uploaded.filter((d) => d.status === 'parsed');
    expect(parsedDocs).toHaveLength(4);

    // Run analysis against the parsed documents
    const analyzeRes = await request(app)
      .post(`/api/sessions/${sessionId}/analyze`)
      .send({
        instruction:
          'Identify inconsistencies between the application form and supporting documents, and extract key dates, obligations, financial values, and missing information.',
      })
      .expect(201);

    const analysis = analyzeRes.body.analysis as AnalysisRunRecord;
    expect(analysis.status).toBe('completed');
    expect(analysis.perDocumentInsights).toHaveLength(4);
    expect(analysis.collectiveResult).not.toBeNull();

    const collective = analysis.collectiveResult!;
    const discrepancyTitles = collective.discrepancies.map((d) => d.title);

    // Must detect all 4 planted discrepancies across PDF, CSV, and TXT
    expect(discrepancyTitles.some((t) => /Annual Revenue/i.test(t))).toBe(true);
    expect(discrepancyTitles.some((t) => /Net Profit/i.test(t))).toBe(true);
    expect(discrepancyTitles.some((t) => /Licence/i.test(t))).toBe(true);
    expect(discrepancyTitles.some((t) => /Address/i.test(t))).toBe(true);

    // Every discrepancy claim must carry document provenance
    for (const disc of collective.discrepancies) {
      expect(disc.conflictingClaims.length).toBeGreaterThanOrEqual(2);
      for (const claim of disc.conflictingClaims) {
        expect(claim.documentId).toBeTruthy();
        expect(claim.documentName).toBeTruthy();
        expect(claim.locationLabel).toBeTruthy();
      }
    }

    // Must separate verified extracted facts from AI interpretations
    const hasFacts = collective.keyValueExtraction.some((kv) => kv.sourceType === 'extracted_fact');
    const hasInterpretations = collective.keyValueExtraction.some(
      (kv) => kv.sourceType === 'ai_interpretation',
    );
    expect(hasFacts).toBe(true);
    expect(hasInterpretations).toBe(true);

    // Document inspector endpoint returns chunks & facts
    const appFormDoc = parsedDocs.find((d) => d.originalName === '01_credit_application_form.pdf')!;
    const docDetailRes = await request(app).get(`/api/documents/${appFormDoc.id}`).expect(200);
    const detail = docDetailRes.body.document as DocumentDetail;
    expect(detail.chunks.some((c) => c.locationLabel.includes('Page 1'))).toBe(true);
    expect(detail.chunks.some((c) => c.locationLabel.includes('Page 2'))).toBe(true);
    expect(detail.facts.length).toBeGreaterThan(5);
  });
});
