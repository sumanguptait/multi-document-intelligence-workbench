import { v4 as uuidv4 } from 'uuid';
import type { DocumentChunkRecord } from '@workbench/shared';
import type { ExtractedSection } from './extractors/types.js';

export interface ChunkingOptions {
  maxChunkChars: number;
  overlapChars: number;
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * Splits extracted document sections into bounded chunks while preserving
 * exact document provenance (`locationLabel`). Never merges content across documents.
 */
export function chunkSections(
  sections: ExtractedSection[],
  options: ChunkingOptions,
): Array<Omit<DocumentChunkRecord, 'documentId'>> {
  const chunks: Array<Omit<DocumentChunkRecord, 'documentId'>> = [];
  const maxChars = Math.max(400, options.maxChunkChars);
  const overlap = Math.min(Math.max(0, options.overlapChars), Math.floor(maxChars / 3));

  let chunkIndex = 0;

  for (const section of sections) {
    const cleanText = section.text.trim();
    if (!cleanText) continue;

    if (cleanText.length <= maxChars) {
      chunks.push({
        id: uuidv4(),
        chunkIndex: chunkIndex++,
        locationLabel: section.locationLabel,
        content: cleanText,
        charCount: cleanText.length,
        tokenEstimate: estimateTokens(cleanText),
      });
      continue;
    }

    // Split oversized section on paragraph/line boundaries when possible
    let cursor = 0;
    let part = 1;
    while (cursor < cleanText.length) {
      let end = Math.min(cursor + maxChars, cleanText.length);
      if (end < cleanText.length) {
        const lastNewline = cleanText.lastIndexOf('\n', end);
        const lastSpace = cleanText.lastIndexOf(' ', end);
        if (lastNewline > cursor + maxChars * 0.5) {
          end = lastNewline;
        } else if (lastSpace > cursor + maxChars * 0.5) {
          end = lastSpace;
        }
      }

      const slice = cleanText.slice(cursor, end).trim();
      if (slice.length > 0) {
        chunks.push({
          id: uuidv4(),
          chunkIndex: chunkIndex++,
          locationLabel: `${section.locationLabel} (Part ${part})`,
          content: slice,
          charCount: slice.length,
          tokenEstimate: estimateTokens(slice),
        });
        part++;
      }

      if (end >= cleanText.length) break;
      cursor = Math.max(end - overlap, cursor + 1);
    }
  }

  return chunks;
}
