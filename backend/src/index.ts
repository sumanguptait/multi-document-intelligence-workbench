import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { config } from './config.js';
import { openDatabase } from './db/database.js';
import { WorkbenchRepository } from './db/repository.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const samplesDir = path.resolve(__dirname, '../../../samples');

const db = openDatabase(config.databasePath);
const repo = new WorkbenchRepository(db);

const app = createApp({
  repo,
  corsOrigin: config.corsOrigin,
  ingestConfig: {
    uploadDir: config.uploadDir,
    maxFileSizeBytes: config.maxFileSizeBytes,
    maxChunkChars: config.chunking.maxChunkChars,
    overlapChars: config.chunking.overlapChars,
  },
  maxFilesPerSession: config.maxFilesPerSession,
  defaultProvider: config.aiProvider,
  samplesDir,
});

app.listen(config.port, () => {
  console.log(
    `[workbench-api] listening on http://localhost:${config.port} (provider=${config.aiProvider}, db=${config.databasePath})`,
  );
});
