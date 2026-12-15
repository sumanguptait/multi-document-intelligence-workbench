import { z } from 'zod';

export const provenanceRefSchema = z.object({
  documentId: z.string(),
  documentName: z.string(),
  format: z.enum(['pdf', 'csv', 'txt', 'image', 'unknown']),
  locationLabel: z.string(),
  chunkId: z.string().optional(),
  snippet: z.string().optional(),
  sourceType: z.enum(['extracted_fact', 'ai_interpretation']),
});

export const perDocumentInsightSchema = z.object({
  documentId: z.string(),
  documentName: z.string(),
  format: z.enum(['pdf', 'csv', 'txt', 'image', 'unknown']),
  documentTypeGuess: z.string(),
  summary: z.string(),
  keyEntities: z.array(z.string()),
  extractedFactCount: z.number(),
  obligations: z.array(
    z.object({
      statement: z.string(),
      citation: provenanceRefSchema,
    }),
  ),
  highlights: z.array(
    z.object({
      label: z.string(),
      value: z.string(),
      citation: provenanceRefSchema,
    }),
  ),
  warnings: z.array(z.string()),
});

export const collectiveAnalysisResultSchema = z.object({
  consolidatedSummary: z.object({
    overview: z.string(),
    keyTakeaways: z.array(
      z.object({
        statement: z.string(),
        sourceType: z.enum(['extracted_fact', 'ai_interpretation']),
        citations: z.array(provenanceRefSchema),
      }),
    ),
    factVsInterpretationNote: z.string(),
  }),
  comparisonTable: z.array(
    z.object({
      attribute: z.string(),
      category: z.string(),
      consensusStatus: z.enum(['consistent', 'discrepancy', 'partial', 'missing']),
      notes: z.string(),
      cells: z.array(
        z.object({
          documentId: z.string(),
          documentName: z.string(),
          value: z.string(),
          status: z.enum(['present', 'missing', 'conflict']),
          citations: z.array(provenanceRefSchema),
        }),
      ),
    }),
  ),
  discrepancies: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      severity: z.enum(['high', 'medium', 'low']),
      category: z.string(),
      explanation: z.string(),
      sourceType: z.enum(['extracted_fact', 'ai_interpretation']),
      conflictingClaims: z.array(
        z.object({
          documentId: z.string(),
          documentName: z.string(),
          claimedValue: z.string(),
          locationLabel: z.string(),
          snippet: z.string(),
        }),
      ),
    }),
  ),
  missingInformation: z.array(
    z.object({
      id: z.string(),
      field: z.string(),
      importance: z.enum(['critical', 'recommended', 'informational']),
      reason: z.string(),
      expectedInDocuments: z.array(z.string()),
      checkedDocuments: z.array(
        z.object({
          documentId: z.string(),
          documentName: z.string(),
          found: z.boolean(),
        }),
      ),
      sourceType: z.enum(['extracted_fact', 'ai_interpretation']),
    }),
  ),
  keyValueExtraction: z.array(
    z.object({
      id: z.string(),
      category: z.enum([
        'date',
        'financial',
        'identifier',
        'entity',
        'address',
        'obligation',
        'metric',
        'contact',
      ]),
      key: z.string(),
      value: z.string(),
      normalizedValue: z.string().optional(),
      sourceType: z.enum(['extracted_fact', 'ai_interpretation']),
      confidence: z.number(),
      citations: z.array(provenanceRefSchema),
    }),
  ),
});
