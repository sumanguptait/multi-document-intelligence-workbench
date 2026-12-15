import { v4 as uuidv4 } from 'uuid';
import type {
  CollectiveAnalysisResult,
  ComparisonCell,
  ComparisonRow,
  DiscrepancyItem,
  DocumentDetail,
  DocumentProvenanceRef,
  ExtractedFactRecord,
  KeyValueItem,
  MissingInformationItem,
  PerDocumentInsight,
} from '@workbench/shared';

interface CanonicalBucket {
  attribute: string;
  category: string;
  matchers: RegExp[];
  importance: 'critical' | 'recommended' | 'informational';
}

const CANONICAL_ATTRIBUTES: CanonicalBucket[] = [
  {
    attribute: 'Company / Legal Name',
    category: 'Entity',
    matchers: [/company|legal\s*name|entity|applicant|borrower|vendor/i],
    importance: 'critical',
  },
  {
    attribute: 'Registration / Tax ID',
    category: 'Identifier',
    matchers: [/registration|abn|acn|ein|tax\s*id|company\s*reg|gst/i],
    importance: 'critical',
  },
  {
    attribute: 'Licence / Permit Number',
    category: 'Identifier',
    matchers: [/licen[cs]e|permit|afsl|acl/i],
    importance: 'critical',
  },
  {
    attribute: 'Registered Address',
    category: 'Address',
    matchers: [/address|headquarters|principal\s*place/i],
    importance: 'recommended',
  },
  {
    attribute: 'Primary Contact / Signatory',
    category: 'Contact',
    matchers: [/director|signatory|contact|ceo|cfo/i],
    importance: 'recommended',
  },
  {
    attribute: 'Annual Revenue',
    category: 'Financial',
    matchers: [/annual\s*revenue|total\s*revenue|gross\s*revenue|declared\s*revenue|^revenue$/i],
    importance: 'critical',
  },
  {
    attribute: 'Net Profit / EBITDA',
    category: 'Financial',
    matchers: [/net\s*profit|net\s*income|ebitda|operating\s*profit|profit\s*after\s*tax/i],
    importance: 'recommended',
  },
  {
    attribute: 'Total Assets',
    category: 'Financial',
    matchers: [/total\s*assets|cash\s*balance|cash\s*and\s*equivalents/i],
    importance: 'recommended',
  },
  {
    attribute: 'Total Liabilities / Debt',
    category: 'Financial',
    matchers: [/total\s*liabilit|total\s*debt|outstanding\s*debt/i],
    importance: 'recommended',
  },
  {
    attribute: 'Key Expiry / Effective Date',
    category: 'Date',
    matchers: [/expiry|expiration|effective\s*date|maturity|due\s*date/i],
    importance: 'critical',
  },
];

function guessDocumentType(doc: DocumentDetail): string {
  const sample = `${doc.originalName} ${doc.chunks[0]?.content.slice(0, 600) ?? ''}`.toLowerCase();
  if (/application\s*form|loan\s*application|credit\s*application/.test(sample)) {
    return 'Application Form';
  }
  if (/certificate|licen[cs]e|registry|asic|incorporation/.test(sample)) {
    return 'Licence / Registration Record';
  }
  if (/financial|balance\s*sheet|income\s*statement|ledger|p&l|revenue|ebitda/.test(sample) || doc.format === 'csv') {
    return 'Financial Statement / Ledger';
  }
  if (/agreement|contract|covenant|terms|obligation|deed/.test(sample)) {
    return 'Contract / Compliance Agreement';
  }
  if (/audit|review|memo|assessment|due\s*diligence/.test(sample)) {
    return 'Audit / Assessment Memo';
  }
  return `${doc.format.toUpperCase()} Source Document`;
}

function makeCitation(
  doc: DocumentDetail,
  locationLabel: string,
  snippet: string,
  sourceType: 'extracted_fact' | 'ai_interpretation',
): DocumentProvenanceRef {
  return {
    documentId: doc.id,
    documentName: doc.originalName,
    format: doc.format,
    locationLabel,
    snippet: snippet.slice(0, 220),
    sourceType,
  };
}

/**
 * Stage 1 (Deterministic Local Mode): Independently profiles each document
 * within its own isolated boundary.
 */
export function buildLocalPerDocumentInsight(doc: DocumentDetail): PerDocumentInsight {
  const docType = guessDocumentType(doc);
  const entities = Array.from(
    new Set(
      doc.facts
        .filter((f) => f.category === 'entity')
        .map((f) => f.value.trim()),
    ),
  ).slice(0, 8);

  const obligations = doc.facts
    .filter((f) => f.category === 'obligation')
    .slice(0, 6)
    .map((f) => ({
      statement: f.value,
      citation: makeCitation(doc, f.locationLabel, f.rawSnippet, 'extracted_fact'),
    }));

  const highlights = doc.facts
    .filter((f) => f.category !== 'obligation')
    .slice(0, 10)
    .map((f) => ({
      label: f.label,
      value: f.value,
      citation: makeCitation(doc, f.locationLabel, f.rawSnippet, 'extracted_fact'),
    }));

  const warnings: string[] = [];
  if (doc.facts.length === 0) {
    warnings.push('No structured key-value or numeric facts were automatically detected; review raw chunks.');
  }
  if (doc.wordCount < 20) {
    warnings.push('Document contains very little text (< 20 words), which may limit cross-document coverage.');
  }

  const csvMeta = doc.metadata as { rowCount?: number; headers?: string[] };
  const summaryParts = [
    `Classified as ${docType} (${doc.format.toUpperCase()}, ${doc.wordCount} words across ${doc.chunks.length} indexed chunk${doc.chunks.length === 1 ? '' : 's'}).`,
  ];
  if (entities.length > 0) {
    summaryParts.push(`Primary entity referenced: ${entities.join(', ')}.`);
  }
  if (typeof csvMeta.rowCount === 'number' && Array.isArray(csvMeta.headers)) {
    summaryParts.push(`Tabular dataset with ${csvMeta.rowCount} rows and columns: ${csvMeta.headers.join(', ')}.`);
  }
  if (doc.facts.length > 0) {
    summaryParts.push(`Extracted ${doc.facts.length} verifiable fact(s) directly from document text.`);
  }

  return {
    documentId: doc.id,
    documentName: doc.originalName,
    format: doc.format,
    documentTypeGuess: docType,
    summary: summaryParts.join(' '),
    keyEntities: entities,
    extractedFactCount: doc.facts.length,
    obligations,
    highlights,
    warnings,
  };
}

function findMatchingFacts(facts: ExtractedFactRecord[], matchers: RegExp[]): ExtractedFactRecord[] {
  return facts.filter((f) => matchers.some((rx) => rx.test(f.label)));
}

function valuesConflict(facts: ExtractedFactRecord[]): boolean {
  if (facts.length < 2) return false;
  const distinctNormalized = new Set(facts.map((f) => f.normalizedValue).filter(Boolean));
  if (distinctNormalized.size <= 1) return false;

  // For numeric strings, compare numerically with tiny rounding tolerance
  const nums = Array.from(distinctNormalized).map((v) => Number(v));
  if (nums.every((n) => !Number.isNaN(n))) {
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    return Math.abs(max - min) > 0.01;
  }

  return true;
}

function severityForCategory(category: string): 'high' | 'medium' | 'low' {
  if (/identifier|financial|entity/i.test(category)) return 'high';
  if (/address|date/i.test(category)) return 'medium';
  return 'low';
}

function buildCsvDerivedFinancialFacts(doc: DocumentDetail): ExtractedFactRecord[] {
  const summaries = (doc.metadata as {
    numericSummaries?: Record<string, { count: number; sum: number; min: number; max: number }>;
  })?.numericSummaries;

  if (!summaries) return [];
  const derived: ExtractedFactRecord[] = [];
  for (const [col, stats] of Object.entries(summaries)) {
    if (/revenue|profit|ebitda|asset|liabilit|cash|debt|expense|income/i.test(col)) {
      derived.push({
        id: uuidv4(),
        documentId: doc.id,
        documentName: doc.originalName,
        category: 'financial',
        label: `${col} (CSV Total)`,
        value: `$${stats.sum.toLocaleString('en-US')}`,
        normalizedValue: String(stats.sum),
        locationLabel: doc.chunks[0]?.locationLabel ?? 'CSV Table',
        rawSnippet: `Computed sum of column "${col}" across ${stats.count} rows = ${stats.sum} (min ${stats.min}, max ${stats.max})`,
        confidence: 0.98,
      });
    }
  }
  return derived;
}

/**
 * Stage 2 (Deterministic Local Mode): Synthesizes cross-document comparison,
 * discrepancy detection, missing information analysis, and key-value extraction
 * while keeping strict provenance and Fact vs. Interpretation boundaries.
 */
export function buildLocalCollectiveResult(
  documents: DocumentDetail[],
  perDocInsights: PerDocumentInsight[],
  instruction: string,
): CollectiveAnalysisResult {
  const augmentedFactsByDoc = new Map<string, ExtractedFactRecord[]>();
  for (const doc of documents) {
    const csvTotals = buildCsvDerivedFinancialFacts(doc);
    augmentedFactsByDoc.set(doc.id, [...doc.facts, ...csvTotals]);
  }

  const comparisonTable: ComparisonRow[] = [];
  const discrepancies: DiscrepancyItem[] = [];
  const missingInformation: MissingInformationItem[] = [];

  for (const bucket of CANONICAL_ATTRIBUTES) {
    const docMatches = documents.map((doc) => {
      const docFacts = augmentedFactsByDoc.get(doc.id) ?? [];
      const matched = findMatchingFacts(docFacts, bucket.matchers);
      return { doc, matched };
    });

    const docsWithValues = docMatches.filter((m) => m.matched.length > 0);
    if (docsWithValues.length === 0) {
      // Only include in Missing Info if instruction relates or attribute is critical
      const instructionLower = instruction.toLowerCase();
      const relevantToPrompt =
        bucket.importance === 'critical' ||
        instructionLower.includes(bucket.category.toLowerCase()) ||
        instructionLower.includes('missing') ||
        instructionLower.includes('compare') ||
        instructionLower.includes('inconsisten');

      if (relevantToPrompt) {
        missingInformation.push({
          id: uuidv4(),
          field: bucket.attribute,
          importance: bucket.importance,
          reason: `No uploaded document explicitly specifies "${bucket.attribute}".`,
          expectedInDocuments: documents.map((d) => d.originalName),
          checkedDocuments: documents.map((d) => ({
            documentId: d.id,
            documentName: d.originalName,
            found: false,
          })),
          sourceType: 'extracted_fact',
        });
      }
      continue;
    }

    // Pick primary fact per document (preferring explicit totals or higher confidence)
    const primaryFactsPerDoc = docsWithValues.map(({ doc, matched }) => {
      const sorted = [...matched].sort((a, b) => b.confidence - a.confidence);
      return { doc, primary: sorted[0]!, all: matched };
    });

    const hasConflict = valuesConflict(primaryFactsPerDoc.map((p) => p.primary));
    const hasMissingDocs = docsWithValues.length < documents.length;

    const consensusStatus: ComparisonRow['consensusStatus'] = hasConflict
      ? 'discrepancy'
      : hasMissingDocs
        ? 'partial'
        : 'consistent';

    const cells: ComparisonCell[] = docMatches.map(({ doc, matched }) => {
      if (matched.length === 0) {
        return {
          documentId: doc.id,
          documentName: doc.originalName,
          value: 'Not stated',
          status: 'missing',
          citations: [],
        };
      }
      const uniqueVals = Array.from(new Set(matched.map((m) => m.value)));
      return {
        documentId: doc.id,
        documentName: doc.originalName,
        value: uniqueVals.join(' / '),
        status: hasConflict ? 'conflict' : 'present',
        citations: matched.slice(0, 3).map((m) =>
          makeCitation(doc, m.locationLabel, m.rawSnippet, 'extracted_fact'),
        ),
      };
    });

    comparisonTable.push({
      attribute: bucket.attribute,
      category: bucket.category,
      consensusStatus,
      notes: hasConflict
        ? `Conflicting values detected across ${docsWithValues.length} documents.`
        : hasMissingDocs
          ? `Consistent where present (${docsWithValues.length}/${documents.length} documents).`
          : `Consistent across all ${documents.length} documents.`,
      cells,
    });

    if (hasConflict) {
      discrepancies.push({
        id: uuidv4(),
        title: `Discrepancy in ${bucket.attribute}`,
        severity: severityForCategory(bucket.category),
        category: bucket.category,
        explanation: `Uploaded documents report different values for ${bucket.attribute} (${primaryFactsPerDoc
          .map((p) => `${p.doc.originalName}: "${p.primary.value}"`)
          .join(' vs. ')}).`,
        sourceType: 'extracted_fact',
        conflictingClaims: primaryFactsPerDoc.map((p) => ({
          documentId: p.doc.id,
          documentName: p.doc.originalName,
          claimedValue: p.primary.value,
          locationLabel: p.primary.locationLabel,
          snippet: p.primary.rawSnippet,
        })),
      });
    }

    if (hasMissingDocs && bucket.importance !== 'informational') {
      const missingDocs = docMatches.filter((m) => m.matched.length === 0).map((m) => m.doc.originalName);
      missingInformation.push({
        id: uuidv4(),
        field: bucket.attribute,
        importance: bucket.importance,
        reason: `Present in ${docsWithValues.map((d) => d.doc.originalName).join(', ')} but omitted in ${missingDocs.join(', ')}.`,
        expectedInDocuments: missingDocs,
        checkedDocuments: docMatches.map(({ doc, matched }) => ({
          documentId: doc.id,
          documentName: doc.originalName,
          found: matched.length > 0,
        })),
        sourceType: 'extracted_fact',
      });
    }
  }

  // Also check instruction-specific terms like "obligations" or "covenants"
  const totalObligations = documents.reduce(
    (sum, d) => sum + d.facts.filter((f) => f.category === 'obligation').length,
    0,
  );
  if (/obligation|covenant|compliance|requirement/i.test(instruction) && totalObligations === 0) {
    missingInformation.push({
      id: uuidv4(),
      field: 'Contractual / Compliance Obligations',
      importance: 'recommended',
      reason: 'Instruction requested obligation analysis, but no explicit obligation clauses were detected.',
      expectedInDocuments: documents.map((d) => d.originalName),
      checkedDocuments: documents.map((d) => ({
        documentId: d.id,
        documentName: d.originalName,
        found: false,
      })),
      sourceType: 'ai_interpretation',
    });
  }

  // Build Key-Value Extraction list combining verified extracted facts + synthesized interpretations
  const keyValueExtraction: KeyValueItem[] = [];
  for (const doc of documents) {
    const docFacts = augmentedFactsByDoc.get(doc.id) ?? [];
    for (const fact of docFacts) {
      keyValueExtraction.push({
        id: fact.id,
        category: fact.category,
        key: fact.label,
        value: fact.value,
        normalizedValue: fact.normalizedValue,
        sourceType: 'extracted_fact',
        confidence: fact.confidence,
        citations: [makeCitation(doc, fact.locationLabel, fact.rawSnippet, 'extracted_fact')],
      });
    }
  }

  // Add AI-interpreted summary metrics per document (distinct from raw facts)
  for (const insight of perDocInsights) {
    const doc = documents.find((d) => d.id === insight.documentId);
    if (!doc) continue;
    keyValueExtraction.push({
      id: uuidv4(),
      category: 'metric',
      key: `Document Classification (${doc.originalName})`,
      value: insight.documentTypeGuess,
      sourceType: 'ai_interpretation',
      confidence: 0.85,
      citations: [
        makeCitation(
          doc,
          doc.chunks[0]?.locationLabel ?? 'Document Header',
          doc.chunks[0]?.content.slice(0, 180) ?? '',
          'ai_interpretation',
        ),
      ],
    });
  }

  // Consolidated Summary
  const keyTakeaways: CollectiveAnalysisResult['consolidatedSummary']['keyTakeaways'] = [];

  if (discrepancies.length > 0) {
    for (const disc of discrepancies.slice(0, 4)) {
      keyTakeaways.push({
        statement: `${disc.title}: ${disc.explanation}`,
        sourceType: 'extracted_fact',
        citations: disc.conflictingClaims.map((c) => ({
          documentId: c.documentId,
          documentName: c.documentName,
          format: documents.find((d) => d.id === c.documentId)?.format ?? 'txt',
          locationLabel: c.locationLabel,
          snippet: c.snippet,
          sourceType: 'extracted_fact',
        })),
      });
    }
  } else {
    keyTakeaways.push({
      statement: `No cross-document contradictions were detected across the ${comparisonTable.length} canonical attributes evaluated.`,
      sourceType: 'ai_interpretation',
      citations: documents.map((d) =>
        makeCitation(d, d.chunks[0]?.locationLabel ?? 'Document', d.chunks[0]?.content.slice(0, 140) ?? '', 'ai_interpretation'),
      ),
    });
  }

  if (missingInformation.length > 0) {
    keyTakeaways.push({
      statement: `${missingInformation.length} information gap(s) flagged across the document set (e.g., ${missingInformation
        .slice(0, 3)
        .map((m) => m.field)
        .join(', ')}).`,
      sourceType: 'ai_interpretation',
      citations: [],
    });
  }

  if (totalObligations > 0) {
    const obligationFacts = documents.flatMap((d) =>
      d.facts
        .filter((f) => f.category === 'obligation')
        .slice(0, 2)
        .map((f) => ({ doc: d, fact: f })),
    );
    keyTakeaways.push({
      statement: `Identified ${totalObligations} contractual or compliance obligation(s) across the uploaded files.`,
      sourceType: 'extracted_fact',
      citations: obligationFacts.map(({ doc, fact }) =>
        makeCitation(doc, fact.locationLabel, fact.rawSnippet, 'extracted_fact'),
      ),
    });
  }

  const totalFacts = Array.from(augmentedFactsByDoc.values()).reduce((sum, arr) => sum + arr.length, 0);
  const overview = [
    `Analyzed ${documents.length} parsed document(s) against instruction: "${instruction}".`,
    `Stage 1 profiled each document independently (${totalFacts} deterministic facts extracted across ${documents.reduce((s, d) => s + d.chunks.length, 0)} bounded chunks).`,
    `Stage 2 cross-referenced ${comparisonTable.length} canonical attributes, identifying ${discrepancies.length} discrepancy(ies) and ${missingInformation.length} missing-information item(s).`,
  ].join(' ');

  return {
    consolidatedSummary: {
      overview,
      keyTakeaways,
      factVsInterpretationNote:
        'Items badged "Verified Fact" are deterministically extracted verbatim from document chunks/CSV cells with exact location provenance. Items badged "AI Interpretation" represent synthesized classifications, cross-document gap assessments, or narrative summaries.',
    },
    comparisonTable,
    discrepancies,
    missingInformation,
    keyValueExtraction: keyValueExtraction.slice(0, 120),
  };
}
