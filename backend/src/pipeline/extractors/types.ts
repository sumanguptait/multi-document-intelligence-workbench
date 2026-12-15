import type { DocumentFormat } from '@workbench/shared';

export interface ExtractedSection {
  locationLabel: string;
  text: string;
}

export interface ExtractorSuccess {
  ok: true;
  format: DocumentFormat;
  pageCount: number | null;
  sections: ExtractedSection[];
  metadata: Record<string, unknown>;
}

export interface ExtractorFailure {
  ok: false;
  errorCode: string;
  errorMessage: string;
}

export type ExtractorResult = ExtractorSuccess | ExtractorFailure;

export interface DocumentExtractor {
  readonly format: DocumentFormat;
  extract(buffer: Buffer, filename: string): Promise<ExtractorResult>;
}
