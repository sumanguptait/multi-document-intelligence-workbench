import pdfParse from 'pdf-parse';
import type { DocumentExtractor, ExtractedSection, ExtractorResult } from './types.js';

interface PdfTextItem {
  str?: string;
  hasEOL?: boolean;
}

interface PdfPageData {
  getTextContent(): Promise<{ items: PdfTextItem[] }>;
}

/**
 * Extracts text from PDFs page-by-page so every downstream finding retains
 * exact `[Page N]` provenance.
 */
export class PdfExtractor implements DocumentExtractor {
  readonly format = 'pdf' as const;

  async extract(buffer: Buffer): Promise<ExtractorResult> {
    const pages: string[] = [];

    try {
      const parsed = await pdfParse(buffer, {
        pagerender: async (pageData: PdfPageData) => {
          const textContent = await pageData.getTextContent();
          let lastY: number | undefined;
          let text = '';
          for (const item of textContent.items) {
            const raw = item as PdfTextItem & { transform?: number[] };
            const y = raw.transform?.[5];
            if (lastY !== undefined && y !== undefined && Math.abs(lastY - y) > 2) {
              text += '\n';
            }
            text += raw.str ?? '';
            if (raw.hasEOL) {
              text += '\n';
            } else {
              text += ' ';
            }
            lastY = y;
          }
          const cleaned = text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
          pages.push(cleaned);
          return cleaned;
        },
      });

      const sections: ExtractedSection[] = [];
      if (pages.length > 0) {
        pages.forEach((pageText, index) => {
          if (pageText.trim().length > 0) {
            sections.push({
              locationLabel: `Page ${index + 1}`,
              text: pageText.trim(),
            });
          }
        });
      } else if (parsed.text && parsed.text.trim().length > 0) {
        sections.push({
          locationLabel: 'Page 1',
          text: parsed.text.trim(),
        });
      }

      if (sections.length === 0) {
        return {
          ok: false,
          errorCode: 'EMPTY_PDF_TEXT',
          errorMessage:
            'No extractable text was found in this PDF (it may be a scanned image-only PDF or empty document).',
        };
      }

      return {
        ok: true,
        format: 'pdf',
        pageCount: parsed.numpages || sections.length,
        sections,
        metadata: {
          numPages: parsed.numpages || sections.length,
          infoTitle: typeof parsed.info?.Title === 'string' ? parsed.info.Title : undefined,
        },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const isEncrypted = /password|encrypted/i.test(message);
      return {
        ok: false,
        errorCode: isEncrypted ? 'ENCRYPTED_PDF' : 'PDF_PARSE_ERROR',
        errorMessage: isEncrypted
          ? 'The PDF is password-protected or encrypted and cannot be read.'
          : `Failed to parse PDF document: ${message}`,
      };
    }
  }
}
