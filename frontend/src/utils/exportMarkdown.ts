import type { AnalysisRunRecord } from '@workbench/shared';

export function formatAnalysisAsMarkdown(run: AnalysisRunRecord): string {
  const c = run.collectiveResult;
  if (!c) return `# Analysis Failed\n\n${run.errorMessage ?? 'Unknown error'}`;

  const lines: string[] = [];
  lines.push(`# Multi-Document Intelligence Report`);
  lines.push(`- **Instruction:** ${run.instruction}`);
  lines.push(`- **Provider / Model:** ${run.provider} (${run.model})`);
  lines.push(`- **Generated:** ${new Date(run.createdAt).toLocaleString()}`);
  lines.push('');

  lines.push(`## Consolidated Summary`);
  lines.push(c.consolidatedSummary.overview);
  lines.push('');
  lines.push(`> ${c.consolidatedSummary.factVsInterpretationNote}`);
  lines.push('');
  if (c.consolidatedSummary.keyTakeaways.length > 0) {
    lines.push('### Key Takeaways');
    for (const t of c.consolidatedSummary.keyTakeaways) {
      const badge = t.sourceType === 'extracted_fact' ? '[Verified Fact]' : '[AI Interpretation]';
      const cites = t.citations.map((ref) => `${ref.documentName} (${ref.locationLabel})`).join('; ');
      lines.push(`- ${badge} ${t.statement}${cites ? ` — *Sources: ${cites}*` : ''}`);
    }
    lines.push('');
  }

  if (c.discrepancies.length > 0) {
    lines.push(`## Discrepancies (${c.discrepancies.length})`);
    for (const d of c.discrepancies) {
      lines.push(`### [${d.severity.toUpperCase()}] ${d.title}`);
      lines.push(d.explanation);
      for (const claim of d.conflictingClaims) {
        lines.push(`- **${claim.documentName}** (${claim.locationLabel}): \`${claim.claimedValue}\``);
      }
      lines.push('');
    }
  }

  if (c.comparisonTable.length > 0) {
    lines.push(`## Structured Comparison Table`);
    const docNames = c.comparisonTable[0]?.cells.map((cell) => cell.documentName) ?? [];
    lines.push(`| Attribute | Status | ${docNames.join(' | ')} |`);
    lines.push(`| --- | --- | ${docNames.map(() => '---').join(' | ')} |`);
    for (const row of c.comparisonTable) {
      const cellCols = row.cells.map((cell) => {
        const loc = cell.citations[0]?.locationLabel ? ` (${cell.citations[0].locationLabel})` : '';
        return `${cell.value.replace(/\|/g, '/')}${loc}`;
      });
      lines.push(`| ${row.attribute} | ${row.consensusStatus} | ${cellCols.join(' | ')} |`);
    }
    lines.push('');
  }

  if (c.missingInformation.length > 0) {
    lines.push(`## Missing Information Report (${c.missingInformation.length})`);
    for (const m of c.missingInformation) {
      lines.push(`- **[${m.importance.toUpperCase()}] ${m.field}**: ${m.reason}`);
    }
    lines.push('');
  }

  if (c.keyValueExtraction.length > 0) {
    lines.push(`## Key-Value Extraction (${c.keyValueExtraction.length})`);
    lines.push(`| Category | Key | Value | Type | Source |`);
    lines.push(`| --- | --- | --- | --- | --- |`);
    for (const kv of c.keyValueExtraction) {
      const src = kv.citations.map((ref) => `${ref.documentName} (${ref.locationLabel})`).join('; ');
      const kind = kv.sourceType === 'extracted_fact' ? 'Verified Fact' : 'AI Interpretation';
      lines.push(
        `| ${kv.category} | ${kv.key.replace(/\|/g, '/')} | ${kv.value.replace(/\|/g, '/')} | ${kind} | ${src} |`,
      );
    }
  }

  return lines.join('\n');
}
