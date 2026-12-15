import { createWorker } from 'tesseract.js';
import type { DocumentExtractor, ExtractorResult } from './types.js';

/**
 * Extracts text from PNG/JPEG images via Tesseract OCR.
 * Fails gracefully if OCR produces no legible text or if language data is unavailable.
 */
export class ImageOcrExtractor implements DocumentExtractor {
  readonly format = 'image' as const;

  async extract(buffer: Buffer): Promise<ExtractorResult> {
    let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
    try {
      worker = await createWorker('eng', undefined, {
        logger: () => undefined,
      });
      const result = await worker.recognize(buffer);
      const text = result.data.text.replace(/\n{3,}/g, '\n\n').trim();
      const confidence = Math.round(result.data.confidence ?? 0);

      if (!text || text.length < 3) {
        return {
          ok: false,
          errorCode: 'OCR_NO_TEXT',
          errorMessage: 'OCR completed but no legible text was detected in the image.',
        };
      }

      return {
        ok: true,
        format: 'image',
        pageCount: 1,
        sections: [
          {
            locationLabel: `Image OCR (Confidence ${confidence}%)`,
            text,
          },
        ],
        metadata: {
          ocrConfidence: confidence,
        },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        ok: false,
        errorCode: 'OCR_FAILED',
        errorMessage: `Image OCR processing failed: ${message}`,
      };
    } finally {
      if (worker) {
        await worker.terminate().catch(() => undefined);
      }
    }
  }
}
