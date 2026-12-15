export type DocumentFormat = 'pdf' | 'csv' | 'txt' | 'image' | 'unknown';

export type DocumentStatus = 'parsed' | 'failed' | 'unsupported';

export type FactCategory =
  | 'date'
  | 'financial'
  | 'identifier'
  | 'entity'
  | 'address'
  | 'obligation'
  | 'metric'
  | 'contact';

export type EpistemicSourceType = 'extracted_fact' | 'ai_interpretation';

export interface DocumentProvenanceRef {
  documentId: string;
  documentName: string;
  format: DocumentFormat;
  locationLabel: string;
  chunkId?: string;
  snippet?: string;
  sourceType: EpistemicSourceType;
}

export interface DocumentChunkRecord {
  id: string;
  documentId: string;
  chunkIndex: number;
  locationLabel: string;
  content: string;
  charCount: number;
  tokenEstimate: number;
}

export interface ExtractedFactRecord {
  id: string;
  documentId: string;
  documentName: string;
  category: FactCategory;
  label: string;
  value: string;
  normalizedValue: string;
  locationLabel: string;
  rawSnippet: string;
  confidence: number;
}

export interface DocumentRecord {
  id: string;
  sessionId: string;
  originalName: string;
  mimeType: string;
  format: DocumentFormat;
  sizeBytes: number;
  sha256: string;
  status: DocumentStatus;
  errorCode: string | null;
  errorMessage: string | null;
  pageCount: number | null;
  wordCount: number;
  charCount: number;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface DocumentDetail extends DocumentRecord {
  chunks: DocumentChunkRecord[];
  facts: ExtractedFactRecord[];
}

export interface PerDocumentInsight {
  documentId: string;
  documentName: string;
  format: DocumentFormat;
  documentTypeGuess: string;
  summary: string;
  keyEntities: string[];
  extractedFactCount: number;
  obligations: Array<{
    statement: string;
    citation: DocumentProvenanceRef;
  }>;
  highlights: Array<{
    label: string;
    value: string;
    citation: DocumentProvenanceRef;
  }>;
  warnings: string[];
}

export interface ComparisonCell {
  documentId: string;
  documentName: string;
  value: string;
  status: 'present' | 'missing' | 'conflict';
  citations: DocumentProvenanceRef[];
}

export interface ComparisonRow {
  attribute: string;
  category: string;
  consensusStatus: 'consistent' | 'discrepancy' | 'partial' | 'missing';
  notes: string;
  cells: ComparisonCell[];
}

export interface DiscrepancyItem {
  id: string;
  title: string;
  severity: 'high' | 'medium' | 'low';
  category: string;
  explanation: string;
  sourceType: EpistemicSourceType;
  conflictingClaims: Array<{
    documentId: string;
    documentName: string;
    claimedValue: string;
    locationLabel: string;
    snippet: string;
  }>;
}

export interface MissingInformationItem {
  id: string;
  field: string;
  importance: 'critical' | 'recommended' | 'informational';
  reason: string;
  expectedInDocuments: string[];
  checkedDocuments: Array<{
    documentId: string;
    documentName: string;
    found: boolean;
  }>;
  sourceType: EpistemicSourceType;
}

export interface KeyValueItem {
  id: string;
  category: FactCategory;
  key: string;
  value: string;
  normalizedValue?: string;
  sourceType: EpistemicSourceType;
  confidence: number;
  citations: DocumentProvenanceRef[];
}

export interface ConsolidatedSummary {
  overview: string;
  keyTakeaways: Array<{
    statement: string;
    sourceType: EpistemicSourceType;
    citations: DocumentProvenanceRef[];
  }>;
  factVsInterpretationNote: string;
}

export interface CollectiveAnalysisResult {
  consolidatedSummary: ConsolidatedSummary;
  comparisonTable: ComparisonRow[];
  discrepancies: DiscrepancyItem[];
  missingInformation: MissingInformationItem[];
  keyValueExtraction: KeyValueItem[];
}

export interface AnalysisRunRecord {
  id: string;
  sessionId: string;
  instruction: string;
  provider: 'mock' | 'openai' | 'gemini';
  model: string;
  status: 'completed' | 'failed';
  perDocumentInsights: PerDocumentInsight[];
  collectiveResult: CollectiveAnalysisResult | null;
  tokenUsage: {
    estimatedInputTokens: number;
    estimatedOutputTokens: number;
    chunksAnalyzed: number;
    documentsAnalyzed: number;
  };
  durationMs: number;
  errorMessage: string | null;
  createdAt: string;
}

export interface SessionSummary {
  id: string;
  title: string;
  documentCount: number;
  parsedDocumentCount: number;
  failedDocumentCount: number;
  analysisCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SessionDetail {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  documents: DocumentRecord[];
  analyses: AnalysisRunRecord[];
}

export interface UploadBatchResponse {
  sessionId: string;
  uploaded: DocumentRecord[];
  rejectedCount: number;
}
