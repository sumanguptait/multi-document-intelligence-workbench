import { v4 as uuidv4 } from 'uuid';
import type {
  AnalysisRunRecord,
  CollectiveAnalysisResult,
  DocumentDetail,
  PerDocumentInsight,
} from '@workbench/shared';
import { config, type AiProviderName } from '../config.js';
import type { WorkbenchRepository } from '../db/repository.js';
import { callStructuredLlm } from './llmClient.js';
import { buildLocalCollectiveResult, buildLocalPerDocumentInsight } from './localEngine.js';
import { collectiveAnalysisResultSchema, perDocumentInsightSchema } from './outputSchemas.js';

function selectBoundedChunks(doc: DocumentDetail, maxChunks: number) {
  if (doc.chunks.length <= maxChunks) return doc.chunks;
  // Keep head, middle, and tail chunks so large documents remain bounded while preserving coverage
  const headCount = Math.ceil(maxChunks * 0.5);
  const tailCount = Math.floor(maxChunks * 0.25);
  const midCount = maxChunks - headCount - tailCount;
  const head = doc.chunks.slice(0, headCount);
  const midStart = Math.floor((doc.chunks.length - midCount) / 2);
  const mid = doc.chunks.slice(midStart, midStart + midCount);
  const tail = doc.chunks.slice(-tailCount);
  return [...head, ...mid, ...tail];
}

async function analyzeSingleDocumentWithLlm(
  provider: Exclude<AiProviderName, 'mock'>,
  doc: DocumentDetail,
  instruction: string,
): Promise<{
  insight: PerDocumentInsight;
  inputTokens: number;
  outputTokens: number;
  model: string;
}> {
  const selectedChunks = selectBoundedChunks(doc, config.chunking.maxChunksPerDocPrompt);
  const serializedChunks = selectedChunks
    .map((c) => `--- [DOC_ID: ${doc.id} | FILE: ${doc.originalName} | LOC: ${c.locationLabel}] ---\n${c.content}`)
    .join('\n\n');

  const serializedFacts = doc.facts
    .slice(0, 40)
    .map((f) => `- [${f.category}] ${f.label}: "${f.value}" (LOC: ${f.locationLabel})`)
    .join('\n');

  const systemPrompt = `You are Stage 1 of a Multi-Document Intelligence Workbench.
Analyze ONLY the single document provided below within its strict provenance boundary.
Return valid JSON matching this exact shape:
{
  "documentId": string,
  "documentName": string,
  "format": "${doc.format}",
  "documentTypeGuess": string,
  "summary": string,
  "keyEntities": string[],
  "extractedFactCount": number,
  "obligations": [{ "statement": string, "citation": { "documentId": string, "documentName": string, "format": "${doc.format}", "locationLabel": string, "snippet": string, "sourceType": "extracted_fact" | "ai_interpretation" } }],
  "highlights": [{ "label": string, "value": string, "citation": { "documentId": string, "documentName": string, "format": "${doc.format}", "locationLabel": string, "snippet": string, "sourceType": "extracted_fact" | "ai_interpretation" } }],
  "warnings": string[]
}`;

  const userPrompt = `Analysis Instruction: ${instruction}

Document Metadata:
- documentId: ${doc.id}
- documentName: ${doc.originalName}
- format: ${doc.format}
- wordCount: ${doc.wordCount}
- totalChunks: ${doc.chunks.length} (showing ${selectedChunks.length})

Pre-Extracted Deterministic Facts:
${serializedFacts || '(none)'}

Document Chunks:
${serializedChunks}`;

  const completion = await callStructuredLlm(provider, { systemPrompt, userPrompt });
  const validated = perDocumentInsightSchema.parse(completion.rawJson);
  return {
    insight: validated,
    inputTokens: completion.estimatedInputTokens,
    outputTokens: completion.estimatedOutputTokens,
    model: completion.model,
  };
}

async function synthesizeCollectiveWithLlm(
  provider: Exclude<AiProviderName, 'mock'>,
  documents: DocumentDetail[],
  perDocInsights: PerDocumentInsight[],
  instruction: string,
): Promise<{
  collective: CollectiveAnalysisResult;
  inputTokens: number;
  outputTokens: number;
  model: string;
}> {
  const docProfilesBlock = perDocInsights
    .map((insight) => {
      const doc = documents.find((d) => d.id === insight.documentId);
      const factsList = (doc?.facts ?? [])
        .slice(0, 35)
        .map(
          (f) =>
            `  * [${f.category}] ${f.label} = "${f.value}" (normalized: "${f.normalizedValue}") | LOC: ${f.locationLabel} | SNIPPET: ${f.rawSnippet}`,
        )
        .join('\n');

      return `=== DOCUMENT BOUNDARY: ${insight.documentName} (id=${insight.documentId}, format=${insight.format}) ===
Type: ${insight.documentTypeGuess}
Summary: ${insight.summary}
Deterministic Facts:
${factsList || '  (none)'}`;
    })
    .join('\n\n');

  const systemPrompt = `You are Stage 2 of a Multi-Document Intelligence Workbench.
Synthesize findings across the independently profiled documents below while STRICTLY preserving document boundaries and exact provenance citations.
Clearly distinguish deterministic "extracted_fact" values from "ai_interpretation".
Return valid JSON matching the CollectiveAnalysisResult schema with keys:
consolidatedSummary, comparisonTable, discrepancies, missingInformation, keyValueExtraction.`;

  const userPrompt = `User Instruction: ${instruction}

Independently Analyzed Document Profiles & Facts:
${docProfilesBlock}`;

  const completion = await callStructuredLlm(provider, { systemPrompt, userPrompt });
  const validated = collectiveAnalysisResultSchema.parse(completion.rawJson);
  return {
    collective: validated,
    inputTokens: completion.estimatedInputTokens,
    outputTokens: completion.estimatedOutputTokens,
    model: completion.model,
  };
}

/**
 * Runs the two-stage provenance-preserving analysis pipeline for a session.
 */
export async function runSessionAnalysis(
  repo: WorkbenchRepository,
  sessionId: string,
  instruction: string,
  requestedProvider?: AiProviderName,
): Promise<AnalysisRunRecord> {
  const startMs = Date.now();
  const provider: AiProviderName = requestedProvider ?? config.aiProvider;
  const documents = repo.getParsedDocumentsWithDetails(sessionId);

  if (documents.length === 0) {
    throw new Error('No successfully parsed documents are available in this session to analyze.');
  }

  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  const totalChunksAnalyzed = documents.reduce(
    (sum, d) => sum + Math.min(d.chunks.length, config.chunking.maxChunksPerDocPrompt),
    0,
  );
  let modelName = 'deterministic-cross-doc-v1';

  try {
    const perDocumentInsights: PerDocumentInsight[] = [];

    if (provider === 'mock') {
      for (const doc of documents) {
        perDocumentInsights.push(buildLocalPerDocumentInsight(doc));
        totalInputTokens += doc.chunks.reduce((s, c) => s + c.tokenEstimate, 0);
      }
      const collectiveResult = buildLocalCollectiveResult(documents, perDocumentInsights, instruction);
      totalOutputTokens = Math.ceil(JSON.stringify(collectiveResult).length / 4);

      return repo.saveAnalysisRun({
        id: uuidv4(),
        sessionId,
        instruction,
        provider: 'mock',
        model: modelName,
        status: 'completed',
        perDocumentInsights,
        collectiveResult,
        tokenUsage: {
          estimatedInputTokens: totalInputTokens,
          estimatedOutputTokens: totalOutputTokens,
          chunksAnalyzed: totalChunksAnalyzed,
          documentsAnalyzed: documents.length,
        },
        durationMs: Date.now() - startMs,
        errorMessage: null,
        createdAt: new Date().toISOString(),
      });
    }

    // Stage 1: Independent per-document LLM analysis
    for (const doc of documents) {
      const stage1 = await analyzeSingleDocumentWithLlm(provider, doc, instruction);
      perDocumentInsights.push(stage1.insight);
      totalInputTokens += stage1.inputTokens;
      totalOutputTokens += stage1.outputTokens;
      modelName = stage1.model;
    }

    // Stage 2: Collective cross-document synthesis
    const stage2 = await synthesizeCollectiveWithLlm(
      provider,
      documents,
      perDocumentInsights,
      instruction,
    );
    totalInputTokens += stage2.inputTokens;
    totalOutputTokens += stage2.outputTokens;

    return repo.saveAnalysisRun({
      id: uuidv4(),
      sessionId,
      instruction,
      provider,
      model: modelName,
      status: 'completed',
      perDocumentInsights,
      collectiveResult: stage2.collective,
      tokenUsage: {
        estimatedInputTokens: totalInputTokens,
        estimatedOutputTokens: totalOutputTokens,
        chunksAnalyzed: totalChunksAnalyzed,
        documentsAnalyzed: documents.length,
      },
      durationMs: Date.now() - startMs,
      errorMessage: null,
      createdAt: new Date().toISOString(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return repo.saveAnalysisRun({
      id: uuidv4(),
      sessionId,
      instruction,
      provider,
      model: modelName,
      status: 'failed',
      perDocumentInsights: [],
      collectiveResult: null,
      tokenUsage: {
        estimatedInputTokens: totalInputTokens,
        estimatedOutputTokens: totalOutputTokens,
        chunksAnalyzed: totalChunksAnalyzed,
        documentsAnalyzed: documents.length,
      },
      durationMs: Date.now() - startMs,
      errorMessage: message,
      createdAt: new Date().toISOString(),
    });
  }
}
