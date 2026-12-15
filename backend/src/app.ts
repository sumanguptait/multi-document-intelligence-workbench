import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { ZodError } from 'zod';
import type { AiProviderName } from './config.js';
import type { WorkbenchRepository } from './db/repository.js';
import type { IngestConfig } from './pipeline/ingestPipeline.js';
import { createWorkbenchRouter } from './routes/workbenchRoutes.js';

export interface AppOptions {
  repo: WorkbenchRepository;
  corsOrigin: string;
  ingestConfig: IngestConfig;
  maxFilesPerSession: number;
  defaultProvider: AiProviderName;
  samplesDir: string;
}

export function createApp(options: AppOptions): express.Express {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: options.corsOrigin,
      methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    }),
  );
  app.use(express.json({ limit: '2mb' }));

  app.use(
    '/api',
    createWorkbenchRouter({
      repo: options.repo,
      ingestConfig: options.ingestConfig,
      maxFilesPerSession: options.maxFilesPerSession,
      defaultProvider: options.defaultProvider,
      samplesDir: options.samplesDir,
    }),
  );

  // Centralized error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({
        error: 'Validation error',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
      return;
    }

    if (err instanceof multer.MulterError) {
      res.status(400).json({
        error: `Upload error (${err.code}): ${err.message}`,
      });
      return;
    }

    const message = err instanceof Error ? err.message : 'Internal server error';
    res.status(500).json({ error: message });
  });

  return app;
}
