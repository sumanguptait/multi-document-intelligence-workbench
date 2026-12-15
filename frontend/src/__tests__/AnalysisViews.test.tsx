import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AnalysisRunRecord } from '@workbench/shared';
import { AnalysisViews } from '../components/AnalysisViews.tsx';

const MOCK_ANALYSIS: AnalysisRunRecord = {
  id: 'run-1',
  sessionId: 'sess-1',
  instruction: 'Identify discrepancies across documents.',
  provider: 'mock',
  model: 'deterministic-cross-doc-v1',
  status: 'completed',
  durationMs: 12,
  errorMessage: null,
  createdAt: '2026-12-15T08:00:00.000Z',
  tokenUsage: {
    estimatedInputTokens: 450,
    estimatedOutputTokens: 320,
    chunksAnalyzed: 3,
    documentsAnalyzed: 2,
  },
  perDocumentInsights: [
    {
      documentId: 'doc-1',
      documentName: 'application.pdf',
      format: 'pdf',
      documentTypeGuess: 'Application Form',
      summary: 'Applicant claims $4.85M revenue.',
      keyEntities: ['Meridian Horizon Logistics Pty Ltd'],
      extractedFactCount: 4,
      obligations: [],
      highlights: [],
      warnings: [],
    },
  ],
  collectiveResult: {
    consolidatedSummary: {
      overview: 'Detected 1 major revenue discrepancy across 2 documents.',
      factVsInterpretationNote: 'Verified Facts come directly from source chunks.',
      keyTakeaways: [
        {
          statement: 'Annual revenue differs between application form and ledger.',
          sourceType: 'extracted_fact',
          citations: [
            {
              documentId: 'doc-1',
              documentName: 'application.pdf',
              format: 'pdf',
              locationLabel: 'Page 1',
              snippet: 'Annual Revenue: $4,850,000',
              sourceType: 'extracted_fact',
            },
          ],
        },
      ],
    },
    comparisonTable: [
      {
        attribute: 'Annual Revenue',
        category: 'Financial',
        consensusStatus: 'discrepancy',
        notes: 'Conflicting values.',
        cells: [
          {
            documentId: 'doc-1',
            documentName: 'application.pdf',
            value: '$4,850,000',
            status: 'conflict',
            citations: [
              {
                documentId: 'doc-1',
                documentName: 'application.pdf',
                format: 'pdf',
                locationLabel: 'Page 1',
                snippet: 'Annual Revenue: $4,850,000',
                sourceType: 'extracted_fact',
              },
            ],
          },
        ],
      },
    ],
    discrepancies: [
      {
        id: 'disc-1',
        title: 'Discrepancy in Annual Revenue',
        severity: 'high',
        category: 'Financial',
        explanation: 'Application reports $4,850,000 whereas ledger totals $4,120,000.',
        sourceType: 'extracted_fact',
        conflictingClaims: [
          {
            documentId: 'doc-1',
            documentName: 'application.pdf',
            claimedValue: '$4,850,000',
            locationLabel: 'Page 1',
            snippet: 'Annual Revenue: $4,850,000',
          },
        ],
      },
    ],
    missingInformation: [
      {
        id: 'miss-1',
        field: 'Tax Clearance Certificate',
        importance: 'critical',
        reason: 'Not present in any uploaded document.',
        expectedInDocuments: ['application.pdf'],
        checkedDocuments: [{ documentId: 'doc-1', documentName: 'application.pdf', found: false }],
        sourceType: 'ai_interpretation',
      },
    ],
    keyValueExtraction: [
      {
        id: 'kv-1',
        category: 'financial',
        key: 'Annual Revenue',
        value: '$4,850,000',
        sourceType: 'extracted_fact',
        confidence: 0.94,
        citations: [
          {
            documentId: 'doc-1',
            documentName: 'application.pdf',
            format: 'pdf',
            locationLabel: 'Page 1',
            snippet: 'Annual Revenue: $4,850,000',
            sourceType: 'extracted_fact',
          },
        ],
      },
    ],
  },
};

describe('AnalysisViews', () => {
  it('switches tabs cleanly and triggers citation inspection with exact provenance', () => {
    const onInspect = vi.fn();
    render(<AnalysisViews analysis={MOCK_ANALYSIS} onInspectCitation={onInspect} />);

    // Summary tab renders Verified Fact badge & citation pill
    expect(screen.getByText('Verified Fact')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /application\.pdf/i }));
    expect(onInspect).toHaveBeenCalledWith('doc-1', 'Page 1', 'Annual Revenue: $4,850,000');

    // Discrepancies tab
    fireEvent.click(screen.getByRole('tab', { name: /Discrepancies/i }));
    expect(screen.getByText('Discrepancy in Annual Revenue')).toBeInTheDocument();

    // Missing Info tab
    fireEvent.click(screen.getByRole('tab', { name: /Missing Info/i }));
    expect(screen.getByText('Tax Clearance Certificate')).toBeInTheDocument();
    expect(screen.getByText('AI Interpretation')).toBeInTheDocument();
  });
});
