import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(__dirname, '../../../.env');
const backendEnvPath = path.resolve(__dirname, '../../.env');

dotenv.config({ path: rootEnvPath });
dotenv.config({ path: backendEnvPath });

export type AiProviderName = 'mock' | 'openai' | 'gemini';

function parseProvider(value: string | undefined): AiProviderName {
  const normalized = (value ?? 'mock').trim().toLowerCase();
  if (normalized === 'openai' || normalized === 'gemini') {
    return normalized;
  }
  return 'mock';
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  databasePath: path.resolve(
    path.resolve(__dirname, '../../'),
    process.env.DATABASE_PATH ?? './data/workbench.sqlite',
  ),
  uploadDir: path.resolve(
    path.resolve(__dirname, '../../'),
    process.env.UPLOAD_DIR ?? './uploads',
  ),
  maxFileSizeBytes: Number(process.env.MAX_FILE_SIZE_MB ?? 10) * 1024 * 1024,
  maxFilesPerSession: Number(process.env.MAX_FILES_PER_SESSION ?? 15),
  aiProvider: parseProvider(process.env.AI_PROVIDER),
  openai: {
    apiKey: process.env.OPENAI_API_KEY ?? '',
    model: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
    baseUrl: process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
  },
  gemini: {
    apiKey: process.env.GEMINI_API_KEY ?? '',
    model: process.env.GEMINI_MODEL ?? 'gemini-2.5-flash',
  },
  chunking: {
    maxChunkChars: Number(process.env.MAX_CHUNK_CHARS ?? 3500),
    overlapChars: Number(process.env.CHUNK_OVERLAP_CHARS ?? 250),
    maxChunksPerDocPrompt: Number(process.env.MAX_CHUNKS_PER_DOC_PROMPT ?? 12),
  },
};
