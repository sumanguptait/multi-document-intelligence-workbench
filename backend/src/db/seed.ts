import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { v4 as uuidv4 } from 'uuid';
import { runSessionAnalysis } from '../analysis/analysisOrchestrator.js';
import { config } from '../config.js';
import { openDatabase } from './database.js';
import { WorkbenchRepository } from './repository.js';
import { ingestDocument } from '../pipeline/ingestPipeline.js';
import { generateSyntheticSamples } from '../scripts/generateSamples.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SAMPLES_DIR = path.resolve(__dirname, '../../../samples');

const MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
};

async function seed(): Promise<void> {
  if (!fs.existsSync(SAMPLES_DIR) || fs.readdirSync(SAMPLES_DIR).length === 0) {
    await generateSyntheticSamples(SAMPLES_DIR);
  }

  const db = openDatabase(config.databasePath);
  const repo = new WorkbenchRepository(db);

  const existing = repo.listSessions();
  if (existing.length > 0) {
    console.log(`Database already has ${existing.length} session(s); skipping duplicate seed.`);
    return;
  }

  const session = repo.createSession(uuidv4(), 'Sample: Meridian Logistics Credit Review');
  const files = fs.readdirSync(SAMPLES_DIR).filter((f) => !f.startsWith('.')).sort();

  for (const fileName of files) {
    const filePath = path.join(SAMPLES_DIR, fileName);
    const ext = path.extname(fileName).toLowerCase();
    const buffer = fs.readFileSync(filePath);
    await ingestDocument(
      repo,
      session.id,
      {
        originalName: fileName,
        mimeType: MIME_BY_EXT[ext] ?? 'application/octet-stream',
        buffer,
      },
      {
        uploadDir: config.uploadDir,
        maxFileSizeBytes: config.maxFileSizeBytes,
        maxChunkChars: config.chunking.maxChunkChars,
        overlapChars: config.chunking.overlapChars,
      },
    );
  }

  await runSessionAnalysis(
    repo,
    session.id,
    'Identify inconsistencies between the credit application form and supporting documents, and extract key dates, obligations, financial values, and missing information.',
    'mock',
  );

  console.log(`Seeded session "${session.title}" (${session.id}) with ${files.length} documents and initial analysis.`);
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
