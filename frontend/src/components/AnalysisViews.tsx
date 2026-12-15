import { useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  FileSearch,
  HelpCircle,
  KeyRound,
  Table2,
} from 'lucide-react';
import type { AnalysisRunRecord, EpistemicSourceType, FactCategory } from '@workbench/shared';
import { CitationPill, SourceTypeBadge } from './ProvenanceBadge.tsx';

export type ResultTab = 'summary' | 'comparison' | 'discrepancies' | 'missing' | 'keyvalues';

interface AnalysisViewsProps {
  analysis: AnalysisRunRecord;
  onInspectCitation: (documentId: string, locationLabel?: string, snippet?: string) => void;
}

export function AnalysisViews({ analysis, onInspectCitation }: AnalysisViewsProps) {
  const [activeTab, setActiveTab] = useState<ResultTab>('summary');
  const [kvCategoryFilter, setKvCategoryFilter] = useState<FactCategory | 'all'>('all');
  const [kvSourceFilter, setKvSourceFilter] = useState<EpistemicSourceType | 'all'>('all');

  const collective = analysis.collectiveResult;
  if (!collective) {
    return (
      <div className="error-panel">
        <AlertOctagon size={20} />
        <div>
          <strong>Analysis failed</strong>
          <p>{analysis.errorMessage ?? 'No structured result was returned.'}</p>
        </div>
      </div>
    );
  }

  const filteredKvs = collective.keyValueExtraction.filter((item) => {
    if (kvCategoryFilter !== 'all' && item.category !== kvCategoryFilter) return false;
    if (kvSourceFilter !== 'all' && item.sourceType !== kvSourceFilter) return false;
    return true;
  });

  return (
    <div className="results-shell">
      <div className="tabs-bar" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'summary'}
          className={`tab-btn ${activeTab === 'summary' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('summary')}
        >
          <ClipboardList size={15} />
          Consolidated Summary
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'comparison'}
          className={`tab-btn ${activeTab === 'comparison' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('comparison')}
        >
          <Table2 size={15} />
          Comparison Table ({collective.comparisonTable.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'discrepancies'}
          className={`tab-btn ${activeTab === 'discrepancies' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('discrepancies')}
        >
          <AlertTriangle size={15} />
          Discrepancies ({collective.discrepancies.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'missing'}
          className={`tab-btn ${activeTab === 'missing' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('missing')}
        >
          <HelpCircle size={15} />
          Missing Info ({collective.missingInformation.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'keyvalues'}
          className={`tab-btn ${activeTab === 'keyvalues' ? 'tab-active' : ''}`}
          onClick={() => setActiveTab('keyvalues')}
        >
          <KeyRound size={15} />
          Key-Value Extraction ({collective.keyValueExtraction.length})
        </button>
      </div>

      <div className="epistemic-legend">
        <span>{collective.consolidatedSummary.factVsInterpretationNote}</span>
      </div>

      {activeTab === 'summary' && (
        <div className="tab-content">
          <section className="summary-box">
            <h4>Collective Synthesis</h4>
            <p className="overview-text">{collective.consolidatedSummary.overview}</p>
            <div className="takeaways-list">
              {collective.consolidatedSummary.keyTakeaways.map((item, idx) => (
                <div key={idx} className="takeaway-card">
                  <div className="takeaway-head">
                    <SourceTypeBadge sourceType={item.sourceType} />
                  </div>
                  <p>{item.statement}</p>
                  {item.citations.length > 0 && (
                    <div className="citation-row">
                      {item.citations.map((c, cIdx) => (
                        <CitationPill key={cIdx} citation={c} onInspect={onInspectCitation} />
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section className="per-doc-section">
            <h4>Stage 1: Independent Per-Document Analysis ({analysis.perDocumentInsights.length})</h4>
            <div className="per-doc-grid">
              {analysis.perDocumentInsights.map((doc) => (
                <article key={doc.documentId} className="per-doc-card">
                  <div className="per-doc-head">
                    <div>
                      <strong>{doc.documentName}</strong>
                      <div className="muted-xs">{doc.documentTypeGuess}</div>
                    </div>
                    <button
                      type="button"
                      className="btn-link"
                      onClick={() => onInspectCitation(doc.documentId)}
                    >
                      <FileSearch size={14} /> Inspect
                    </button>
                  </div>
                  <p className="per-doc-summary">{doc.summary}</p>
                  {doc.obligations.length > 0 && (
                    <div className="per-doc-subblock">
                      <strong>Key Obligations ({doc.obligations.length}):</strong>
                      <ul>
                        {doc.obligations.map((ob, i) => (
                          <li key={i}>
                            <span>{ob.statement}</span>
                            <CitationPill citation={ob.citation} onInspect={onInspectCitation} />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {doc.warnings.length > 0 && (
                    <div className="doc-warning-box">
                      {doc.warnings.map((w, i) => (
                        <div key={i}>⚠ {w}</div>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          </section>
        </div>
      )}

      {activeTab === 'comparison' && (
        <div className="tab-content">
          {collective.comparisonTable.length === 0 ? (
            <p className="empty-hint">No overlapping attributes found across documents to compare.</p>
          ) : (
            <div className="table-scroll">
              <table className="comparison-table">
                <thead>
                  <tr>
                    <th>Attribute</th>
                    <th>Consensus</th>
                    {collective.comparisonTable[0]?.cells.map((cell) => (
                      <th key={cell.documentId}>{cell.documentName}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {collective.comparisonTable.map((row, idx) => (
                    <tr key={idx}>
                      <td>
                        <div className="attr-name">{row.attribute}</div>
                        <div className="muted-xs">{row.category}</div>
                      </td>
                      <td>
                        <span className={`consensus-pill consensus-${row.consensusStatus}`}>
                          {row.consensusStatus}
                        </span>
                      </td>
                      {row.cells.map((cell) => (
                        <td key={cell.documentId} className={`cell-${cell.status}`}>
                          <div className="cell-value">{cell.value}</div>
                          {cell.citations.length > 0 && (
                            <div className="citation-row">
                              {cell.citations.map((c, cIdx) => (
                                <CitationPill key={cIdx} citation={c} onInspect={onInspectCitation} />
                              ))}
                            </div>
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === 'discrepancies' && (
        <div className="tab-content">
          {collective.discrepancies.length === 0 ? (
            <div className="clean-state">
              <CheckCircle2 size={22} />
              <div>
                <strong>No Discrepancies Detected</strong>
                <p>All comparable attributes across the analyzed documents align.</p>
              </div>
            </div>
          ) : (
            <div className="discrepancy-list">
              {collective.discrepancies.map((disc) => (
                <article key={disc.id} className={`discrepancy-card severity-${disc.severity}`}>
                  <div className="disc-header">
                    <div className="disc-title-group">
                      <span className={`severity-pill sev-${disc.severity}`}>{disc.severity.toUpperCase()}</span>
                      <h4>{disc.title}</h4>
                    </div>
                    <SourceTypeBadge sourceType={disc.sourceType} />
                  </div>
                  <p>{disc.explanation}</p>
                  <div className="claims-grid">
                    {disc.conflictingClaims.map((claim, idx) => (
                      <div key={idx} className="claim-box">
                        <div className="claim-head">
                          <strong>{claim.documentName}</strong>
                          <button
                            type="button"
                            className="btn-link"
                            onClick={() =>
                              onInspectCitation(claim.documentId, claim.locationLabel, claim.snippet)
                            }
                          >
                            {claim.locationLabel}
                          </button>
                        </div>
                        <div className="claim-value">{claim.claimedValue}</div>
                        <blockquote className="claim-snippet">{claim.snippet}</blockquote>
                      </div>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'missing' && (
        <div className="tab-content">
          {collective.missingInformation.length === 0 ? (
            <div className="clean-state">
              <CheckCircle2 size={22} />
              <div>
                <strong>No Missing Information Flagged</strong>
                <p>All expected fields were located across the uploaded document set.</p>
              </div>
            </div>
          ) : (
            <div className="missing-list">
              {collective.missingInformation.map((item) => (
                <article key={item.id} className="missing-card">
                  <div className="disc-header">
                    <div className="disc-title-group">
                      <span className={`severity-pill imp-${item.importance}`}>
                        {item.importance.toUpperCase()}
                      </span>
                      <h4>{item.field}</h4>
                    </div>
                    <SourceTypeBadge sourceType={item.sourceType} />
                  </div>
                  <p>{item.reason}</p>
                  <div className="checked-docs-row">
                    {item.checkedDocuments.map((doc) => (
                      <span
                        key={doc.documentId}
                        className={`doc-check-pill ${doc.found ? 'check-found' : 'check-missing'}`}
                      >
                        {doc.found ? '✓' : '✕'} {doc.documentName}
                      </span>
                    ))}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'keyvalues' && (
        <div className="tab-content">
          <div className="kv-filters">
            <label>
              Category:
              <select
                value={kvCategoryFilter}
                onChange={(e) => setKvCategoryFilter(e.target.value as FactCategory | 'all')}
              >
                <option value="all">All categories</option>
                <option value="entity">Entity</option>
                <option value="identifier">Identifier</option>
                <option value="financial">Financial</option>
                <option value="date">Date</option>
                <option value="address">Address</option>
                <option value="obligation">Obligation</option>
                <option value="contact">Contact</option>
                <option value="metric">Metric</option>
              </select>
            </label>
            <label>
              Evidence Type:
              <select
                value={kvSourceFilter}
                onChange={(e) => setKvSourceFilter(e.target.value as EpistemicSourceType | 'all')}
              >
                <option value="all">Facts & Interpretations</option>
                <option value="extracted_fact">Verified Facts Only</option>
                <option value="ai_interpretation">AI Interpretations Only</option>
              </select>
            </label>
          </div>

          <div className="table-scroll">
            <table className="kv-table">
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Key</th>
                  <th>Extracted Value</th>
                  <th>Epistemic Type</th>
                  <th>Source Provenance</th>
                </tr>
              </thead>
              <tbody>
                {filteredKvs.map((kv) => (
                  <tr key={kv.id}>
                    <td>
                      <span className="cat-tag">{kv.category}</span>
                    </td>
                    <td className="kv-key">{kv.key}</td>
                    <td className="kv-val">{kv.value}</td>
                    <td>
                      <SourceTypeBadge sourceType={kv.sourceType} />
                    </td>
                    <td>
                      <div className="citation-row">
                        {kv.citations.map((c, idx) => (
                          <CitationPill key={idx} citation={c} onInspect={onInspectCitation} />
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
