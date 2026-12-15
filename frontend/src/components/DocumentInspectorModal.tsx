import { X, FileText, ShieldCheck } from 'lucide-react';
import type { DocumentDetail } from '@workbench/shared';

interface DocumentInspectorModalProps {
  document: DocumentDetail | null;
  highlightLocation?: string;
  highlightSnippet?: string;
  onClose: () => void;
}

export function DocumentInspectorModal({
  document,
  highlightLocation,
  highlightSnippet,
  onClose,
}: DocumentInspectorModalProps) {
  if (!document) return null;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="inspector-drawer" onClick={(e) => e.stopPropagation()} aria-label="Document Provenance Inspector">
        <header className="drawer-header">
          <div>
            <div className="drawer-title-row">
              <FileText size={18} />
              <h3>{document.originalName}</h3>
            </div>
            <p className="muted-xs">
              {document.format.toUpperCase()} • {document.wordCount.toLocaleString()} words •{' '}
              {document.chunks.length} chunks • {document.facts.length} verified facts • SHA256{' '}
              <code>{document.sha256.slice(0, 12)}…</code>
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close inspector">
            <X size={18} />
          </button>
        </header>

        {highlightSnippet && (
          <div className="highlight-banner">
            <strong>Cited Evidence ({highlightLocation ?? 'Matched Location'}):</strong>
            <blockquote>{highlightSnippet}</blockquote>
          </div>
        )}

        <div className="drawer-body">
          <section>
            <h4>Extracted Deterministic Facts ({document.facts.length})</h4>
            {document.facts.length === 0 ? (
              <p className="muted-sm">No structured facts detected in this document.</p>
            ) : (
              <div className="facts-grid">
                {document.facts.map((fact) => (
                  <div key={fact.id} className="fact-card">
                    <div className="fact-card-top">
                      <span className="cat-tag">{fact.category}</span>
                      <span className="muted-xs">{fact.locationLabel}</span>
                    </div>
                    <div className="fact-label">{fact.label}</div>
                    <div className="fact-value">
                      <ShieldCheck size={13} className="fact-icon" />
                      {fact.value}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section>
            <h4>Indexed Document Chunks ({document.chunks.length})</h4>
            <div className="chunks-list">
              {document.chunks.map((chunk) => {
                const isTarget =
                  highlightLocation &&
                  (chunk.locationLabel === highlightLocation ||
                    highlightLocation.startsWith(chunk.locationLabel));
                return (
                  <div key={chunk.id} className={`chunk-card ${isTarget ? 'chunk-highlighted' : ''}`}>
                    <div className="chunk-header">
                      <strong>{chunk.locationLabel}</strong>
                      <span className="muted-xs">
                        Chunk #{chunk.chunkIndex + 1} • ~{chunk.tokenEstimate} tokens
                      </span>
                    </div>
                    <pre className="chunk-content">{chunk.content}</pre>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </aside>
    </div>
  );
}
