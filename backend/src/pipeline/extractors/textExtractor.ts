import type { DocumentExtractor, ExtractedSection, ExtractorResult } from './types.js';

/**
 * Extracts UTF-8 plain-text and Markdown documents into line-numbered sections
 * so downstream citations map back to exact `[Lines A-B]`.
 */
export class TextExtractor implements DocumentExtractor {
  readonly format = 'txt' as const;

  async extract(buffer: Buffer): Promise<ExtractorResult> {
    const normalized = buffer
      .toString('utf-8')
      .replace(/^\uFEFF/, '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .trim();

    if (!normalized) {
      return {
        ok: false,
        errorCode: 'EMPTY_TEXT',
        errorMessage: 'Text document contains no readable characters.',
      };
    }

    const lines = normalized.split('\n');
    const linesPerSection = 40;
    const sections: ExtractedSection[] = [];

    for (let i = 0; i < lines.length; i += linesPerSection) {
      const slice = lines.slice(i, i + linesPerSection);
      const startLine = i + 1;
      const endLine = i + slice.length;
      const text = slice.join('\n').trim();
      if (text.length > 0) {
        sections.push({
          locationLabel: startLine === endLine ? `Line ${startLine}` : `Lines ${startLine}-${endLine}`,
          text,
        });
      }
    }

    return {
      ok: true,
      format: 'txt',
      pageCount: null,
      sections,
      metadata: {
        lineCount: lines.length,
      },
    };
  }
}
