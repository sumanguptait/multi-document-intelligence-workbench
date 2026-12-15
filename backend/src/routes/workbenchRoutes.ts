import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import type { AiProviderName } from '../config.js';
import type { WorkbenchRepository } from '../db/repository.js';
import { runSessionAnalysis } from '../analysis/analysisOrchestrator.js';
import { ingestDocument, type IngestConfig } from '../pipeline/ingestPipeline.js';

export interface RoutesDependencies {
  repo: WorkbenchRepository;
  ingestConfig: IngestConfig;
  maxFilesPerSession: number;
  defaultProvider: AiProviderName;
  samplesDir: string;
}

const createSessionSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
});

const renameSessionSchema = z.object({
  title: z.string().trim().min(1).max(120),
});

const analyzeSchema = z.object({
  instruction: z.string().trim().min(3, 'Please provide an analysis instruction (min 3 characters).').max(2000),
  provider: z.enum(['mock', 'openai', 'gemini']).optional(),
});

const MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

export function createWorkbenchRouter(deps: RoutesDependencies): express.Router {
  const router = express.Router();

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      // Allow slightly over maxFileSizeBytes in multer so our validation pipeline
      // can record a structured FILE_TOO_LARGE status per document if desired,
      // while still capping raw memory abuse at 2x limit.
      fileSize: deps.ingestConfig.maxFileSizeBytes * 2,
      files: deps.maxFilesPerSession,
    },
  });

  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      aiProvider: deps.defaultProvider,
      supportedFormats: ['pdf', 'csv', 'txt', 'md', 'png', 'jpg', 'jpeg'],
      maxFileSizeBytes: deps.ingestConfig.maxFileSizeBytes,
      maxFilesPerSession: deps.maxFilesPerSession,
    });
  });

  router.get('/sessions', (_req: Request, res: Response) => {
    const sessions = deps.repo.listSessions();
    res.json({ sessions });
  });

  router.post('/sessions', (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createSessionSchema.parse(req.body ?? {});
      const title = parsed.title ?? `Workbench Session ${new Date().toLocaleDateString('en-US')}`;
      const session = deps.repo.createSession(uuidv4(), title);
      res.status(201).json({ session });
    } catch (error) {
      next(error);
    }
  });

  router.post('/sessions/load-sample', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      if (!fs.existsSync(deps.samplesDir)) {
        res.status(404).json({ error: 'Sample documents directory was not found on the server.' });
        return;
      }

      const entries = fs
        .readdirSync(deps.samplesDir)
        .filter((name) => !name.startsWith('.'))
        .sort();

      if (entries.length === 0) {
        res.status(404).json({ error: 'No sample documents exist in samples/.' });
        return;
      }

      const session = deps.repo.createSession(uuidv4(), 'Sample: Meridian Logistics Due Diligence');
      for (const fileName of entries) {
        const fullPath = path.join(deps.samplesDir, fileName);
        if (!fs.statSync(fullPath).isFile()) continue;
        const ext = path.extname(fileName).toLowerCase();
        const buffer = fs.readFileSync(fullPath);
        await ingestDocument(
          deps.repo,
          session.id,
          {
            originalName: fileName,
            mimeType: MIME_BY_EXT[ext] ?? 'application/octet-stream',
            buffer,
          },
          deps.ingestConfig,
        );
      }

      const detail = deps.repo.getSessionDetail(session.id);
      res.status(201).json({ session: detail });
    } catch (error) {
      next(error);
    }
  });

  router.get('/sessions/:sessionId', (req: Request, res: Response) => {
    const detail = deps.repo.getSessionDetail(String(req.params.sessionId));
    if (!detail) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    res.json({ session: detail });
  });

  router.patch('/sessions/:sessionId', (req: Request, res: Response, next: NextFunction) => {
    try {
      const sessionId = String(req.params.sessionId);
      const existing = deps.repo.getSessionDetail(sessionId);
      if (!existing) {
        res.status(404).json({ error: 'Session not found.' });
        return;
      }
      const parsed = renameSessionSchema.parse(req.body);
      deps.repo.renameSession(sessionId, parsed.title);
      res.json({ session: deps.repo.getSessionDetail(sessionId) });
    } catch (error) {
      next(error);
    }
  });

  router.delete('/sessions/:sessionId', (req: Request, res: Response) => {
    const sessionId = String(req.params.sessionId);
    const existing = deps.repo.getSessionDetail(sessionId);
    if (!existing) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }

    // Remove uploaded binary files from disk cleanly
    for (const doc of existing.documents) {
      const ext = path.extname(doc.originalName).toLowerCase() || '.bin';
      const candidate = path.join(deps.ingestConfig.uploadDir, `${doc.id}${ext}`);
      if (fs.existsSync(candidate)) {
        fs.unlinkSync(candidate);
      }
    }

    deps.repo.deleteSession(sessionId);
    res.status(204).send();
  });

  router.post(
    '/sessions/:sessionId/documents',
    upload.array('files', deps.maxFilesPerSession),
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const sessionId = String(req.params.sessionId);
        const session = deps.repo.getSessionDetail(sessionId);
        if (!session) {
          res.status(404).json({ error: 'Session not found.' });
          return;
        }

        const files = (req.files as Express.Multer.File[] | undefined) ?? [];
        if (files.length === 0) {
          res.status(400).json({ error: 'No files were attached. Upload at least one document under field "files".' });
          return;
        }

        if (session.documents.length + files.length > deps.maxFilesPerSession) {
          res.status(400).json({
            error: `Session limit exceeded. Maximum ${deps.maxFilesPerSession} documents allowed per session.`,
          });
          return;
        }

        const uploaded = [];
        for (const file of files) {
          const doc = await ingestDocument(
            deps.repo,
            sessionId,
            {
              originalName: file.originalname,
              mimeType: file.mimetype,
              buffer: file.buffer,
            },
            deps.ingestConfig,
          );
          uploaded.push(doc);
        }

        const rejectedCount = uploaded.filter((d) => d.status !== 'parsed').length;
        res.status(201).json({
          sessionId,
          uploaded,
          rejectedCount,
        });
      } catch (error) {
        next(error);
      }
    },
  );

  router.get('/documents/:documentId', (req: Request, res: Response) => {
    const detail = deps.repo.getDocumentDetail(String(req.params.documentId));
    if (!detail) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    res.json({ document: detail });
  });

  router.delete('/documents/:documentId', (req: Request, res: Response) => {
    const result = deps.repo.deleteDocument(String(req.params.documentId));
    if (!result.deleted) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    if (result.storedName) {
      const filePath = path.join(deps.ingestConfig.uploadDir, result.storedName);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }
    res.status(204).send();
  });

  router.post('/sessions/:sessionId/analyze', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sessionId = String(req.params.sessionId);
      const session = deps.repo.getSessionDetail(sessionId);
      if (!session) {
        res.status(404).json({ error: 'Session not found.' });
        return;
      }

      const parsed = analyzeSchema.parse(req.body);
      const parsedDocs = session.documents.filter((d) => d.status === 'parsed');
      if (parsedDocs.length === 0) {
        res.status(400).json({
          error: 'At least one successfully parsed document is required before running analysis.',
        });
        return;
      }

      const analysis = await runSessionAnalysis(
        deps.repo,
        sessionId,
        parsed.instruction,
        parsed.provider ?? deps.defaultProvider,
      );

      if (analysis.status === 'failed') {
        res.status(502).json({
          error: analysis.errorMessage ?? 'Analysis execution failed.',
          analysis,
        });
        return;
      }

      res.status(201).json({ analysis });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
