import { FileText, Sparkles, ShieldCheck } from 'lucide-react';
import type { DocumentProvenanceRef, EpistemicSourceType } from '@workbench/shared';

export function SourceTypeBadge({ sourceType }: { sourceType: EpistemicSourceType }) {
  if (sourceType === 'extracted_fact') {
    return (
      <span className="badge badge-fact" title="Deterministically extracted directly from source text">
        <ShieldCheck size={12} />
        Verified Fact
      </span>
    );
  }
  return (
    <span className="badge badge-ai" title="Synthesized interpretation or cross-document assessment">
      <Sparkles size={12} />
      AI Interpretation
    </span>
  );
}

interface CitationPillProps {
  citation: DocumentProvenanceRef;
  onInspect: (documentId: string, locationLabel?: string, snippet?: string) => void;
}

export function CitationPill({ citation, onInspect }: CitationPillProps) {
  return (
    <button
      type="button"
      className="citation-pill"
      onClick={() => onInspect(citation.documentId, citation.locationLabel, citation.snippet)}
      title={citation.snippet ? `Snippet: "${citation.snippet}"` : `Inspect ${citation.documentName}`}
    >
      <FileText size={12} />
      <span className="citation-name">{citation.documentName}</span>
      <span className="citation-loc">{citation.locationLabel}</span>
    </button>
  );
}
