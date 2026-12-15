import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  FileCode2,
  FolderPlus,
  Layers,
  Play,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AnalysisRunRecord,
  DocumentDetail,
  SessionDetail,
  SessionSummary,
} from '@workbench/shared';
import { apiClient, type HealthResponse } from './api/client.ts';
import { AnalysisViews } from './components/AnalysisViews.tsx';
import { DocumentInspectorModal } from './components/DocumentInspectorModal.tsx';
import { DocumentListPanel } from './components/DocumentListPanel.tsx';
import { formatAnalysisAsMarkdown } from './utils/exportMarkdown.ts';

const PRESET_INSTRUCTIONS = [
  'Identify inconsistencies between the application form and supporting documents.',
  'Extract key dates, obligations, financial values, and missing information.',
  'Highlight discrepancies in names, addresses, licence details, or revenue figures.',
  'Compare the financial position and obligations across all uploaded documents.',
];

export function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [activeSession, setActiveSession] = useState<SessionDetail | null>(null);
  const [selectedAnalysisId, setSelectedAnalysisId] = useState<string | null>(null);
  const [instruction, setInstruction] = useState<string>(PRESET_INSTRUCTIONS[0]!);
  const [providerOverride, setProviderOverride] = useState<'mock' | 'openai' | 'gemini'>('mock');

  const [loading, setLoading] = useState<boolean>(true);
  const [uploading, setUploading] = useState<boolean>(false);
  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerInfo, setBannerInfo] = useState<string | null>(null);
  const [copiedMode, setCopiedMode] = useState<'md' | 'json' | null>(null);

  const [inspectedDoc, setInspectedDoc] = useState<DocumentDetail | null>(null);
  const [inspectLocation, setInspectLocation] = useState<string | undefined>(undefined);
  const [inspectSnippet, setInspectSnippet] = useState<string | undefined>(undefined);

  const refreshSessionsAndSelect = useCallback(async (targetSessionId?: string) => {
    const list = await apiClient.listSessions();
    setSessions(list);

    const chosenId = targetSessionId ?? list[0]?.id;
    if (chosenId) {
      const detail = await apiClient.getSession(chosenId);
      setActiveSession(detail);
      setSelectedAnalysisId(detail.analyses[0]?.id ?? null);
    } else {
      const created = await apiClient.createSession('New Analysis Workspace');
      const detail = await apiClient.getSession(created.id);
      setSessions([created]);
      setActiveSession(detail);
      setSelectedAnalysisId(null);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [h] = await Promise.all([apiClient.getHealth()]);
        setHealth(h);
        setProviderOverride(h.aiProvider);
        await refreshSessionsAndSelect();
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Failed to initialize workbench.');
      } finally {
        setLoading(false);
      }
    })();
  }, [refreshSessionsAndSelect]);

  const handleSelectSession = async (sessionId: string) => {
    setBannerError(null);
    setBannerInfo(null);
    try {
      const detail = await apiClient.getSession(sessionId);
      setActiveSession(detail);
      setSelectedAnalysisId(detail.analyses[0]?.id ?? null);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Could not load session.');
    }
  };

  const handleCreateSession = async () => {
    setBannerError(null);
    setBannerInfo(null);
    try {
      const created = await apiClient.createSession(`Session ${sessions.length + 1}`);
      await refreshSessionsAndSelect(created.id);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Could not create session.');
    }
  };

  const handleLoadSample = async () => {
    setBannerError(null);
    setBannerInfo(null);
    setUploading(true);
    try {
      const sampleSession = await apiClient.loadSampleSession();
      await refreshSessionsAndSelect(sampleSession.id);
      setBannerInfo(
        `Loaded ${sampleSession.documents.length} synthetic documents into "${sampleSession.title}". Click Run Analysis to compare them.`,
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to load sample documents.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    setBannerError(null);
    try {
      await apiClient.deleteSession(sessionId);
      await refreshSessionsAndSelect(
        activeSession?.id === sessionId ? undefined : activeSession?.id,
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to delete session.');
    }
  };

  const handleUploadFiles = async (files: File[]) => {
    if (!activeSession) return;
    setBannerError(null);
    setBannerInfo(null);
    setUploading(true);
    try {
      const res = await apiClient.uploadDocuments(activeSession.id, files);
      const detail = await apiClient.getSession(activeSession.id);
      setActiveSession(detail);
      const list = await apiClient.listSessions();
      setSessions(list);

      if (res.rejectedCount > 0) {
        setBannerError(
          `Uploaded ${res.uploaded.length} file(s): ${res.uploaded.length - res.rejectedCount} parsed successfully, ${res.rejectedCount} rejected or unreadable (see document status details).`,
        );
      } else {
        setBannerInfo(`Successfully ingested and indexed ${res.uploaded.length} document(s).`);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteDocument = async (documentId: string) => {
    if (!activeSession) return;
    setBannerError(null);
    try {
      await apiClient.deleteDocument(documentId);
      const detail = await apiClient.getSession(activeSession.id);
      setActiveSession(detail);
      setSessions(await apiClient.listSessions());
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Could not delete document.');
    }
  };

  const handleInspectDocument = async (
    documentId: string,
    locationLabel?: string,
    snippet?: string,
  ) => {
    try {
      const doc = await apiClient.getDocumentDetail(documentId);
      setInspectedDoc(doc);
      setInspectLocation(locationLabel);
      setInspectSnippet(snippet);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Could not load document details.');
    }
  };

  const handleRunAnalysis = async () => {
    if (!activeSession) return;
    setBannerError(null);
    setBannerInfo(null);
    setAnalyzing(true);
    try {
      const run = await apiClient.runAnalysis(activeSession.id, instruction, providerOverride);
      const detail = await apiClient.getSession(activeSession.id);
      setActiveSession(detail);
      setSelectedAnalysisId(run.id);
      setSessions(await apiClient.listSessions());
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const activeAnalysis: AnalysisRunRecord | null =
    activeSession?.analyses.find((a) => a.id === selectedAnalysisId) ??
    activeSession?.analyses[0] ??
    null;

  const parsedDocCount = activeSession?.documents.filter((d) => d.status === 'parsed').length ?? 0;

  const handleCopy = async (mode: 'md' | 'json') => {
    if (!activeAnalysis) return;
    const text =
      mode === 'md'
        ? formatAnalysisAsMarkdown(activeAnalysis)
        : JSON.stringify(activeAnalysis, null, 2);

    await navigator.clipboard.writeText(text);
    setCopiedMode(mode);
    setTimeout(() => setCopiedMode(null), 2000);
  };

  if (loading) {
    return (
      <div className="loading-screen">
        <Layers size={28} />
        <p>Loading Multi-Document Intelligence Workbench…</p>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <Layers size={20} />
          </div>
          <div>
            <h1>Multi-Document Intelligence Workbench</h1>
            <p className="brand-sub">
              Provenance-preserving document extraction, cross-document comparison &amp; discrepancy analysis
            </p>
          </div>
        </div>

        <div className="topbar-actions">
          {health && (
            <span className="provider-pill" title="Active default server AI provider">
              <Database size={13} />
              Engine: {providerOverride === 'mock' ? 'Local Deterministic' : providerOverride.toUpperCase()}
            </span>
          )}
          <button type="button" className="btn btn-secondary" onClick={handleLoadSample} disabled={uploading}>
            <Sparkles size={15} />
            Load Sample Case
          </button>
          <button type="button" className="btn btn-primary" onClick={handleCreateSession}>
            <FolderPlus size={15} />
            New Session
          </button>
        </div>
      </header>

      {bannerError && (
        <div className="alert-banner alert-error" role="alert">
          <span>{bannerError}</span>
          <button type="button" onClick={() => setBannerError(null)}>
            Dismiss
          </button>
        </div>
      )}

      {bannerInfo && (
        <div className="alert-banner alert-info">
          <span>{bannerInfo}</span>
          <button type="button" onClick={() => setBannerInfo(null)}>
            Dismiss
          </button>
        </div>
      )}

      <main className="workbench-grid">
        <aside className="sidebar">
          <section className="panel-card">
            <div className="panel-header">
              <h3>Workspaces ({sessions.length})</h3>
            </div>
            <ul className="session-list">
              {sessions.map((s) => (
                <li
                  key={s.id}
                  className={`session-item ${s.id === activeSession?.id ? 'session-active' : ''}`}
                >
                  <button
                    type="button"
                    className="session-select-btn"
                    onClick={() => handleSelectSession(s.id)}
                  >
                    <span className="session-title">{s.title}</span>
                    <span className="session-meta">
                      {s.parsedDocumentCount} parsed
                      {s.failedDocumentCount > 0 ? ` • ${s.failedDocumentCount} failed` : ''} •{' '}
                      {s.analysisCount} runs
                    </span>
                  </button>
                  {sessions.length > 1 && (
                    <button
                      type="button"
                      className="icon-btn icon-btn-danger"
                      onClick={() => handleDeleteSession(s.id)}
                      title="Delete session"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>

          {activeSession && (
            <DocumentListPanel
              documents={activeSession.documents}
              uploading={uploading}
              onUploadFiles={handleUploadFiles}
              onInspectDocument={(id) => handleInspectDocument(id)}
              onDeleteDocument={handleDeleteDocument}
            />
          )}
        </aside>

        <section className="main-workspace">
          <div className="panel-card prompt-card">
            <div className="prompt-header">
              <div>
                <h2>Analysis Instruction</h2>
                <p className="muted-xs">
                  Stage 1 profiles each document independently; Stage 2 synthesizes findings across document boundaries.
                </p>
              </div>
              <div className="provider-select-wrap">
                <label htmlFor="provider-select">AI Mode:</label>
                <select
                  id="provider-select"
                  value={providerOverride}
                  onChange={(e) => setProviderOverride(e.target.value as 'mock' | 'openai' | 'gemini')}
                >
                  <option value="mock">Local Deterministic Engine</option>
                  <option value="openai">OpenAI (API Key)</option>
                  <option value="gemini">Google Gemini (API Key)</option>
                </select>
              </div>
            </div>

            <textarea
              className="instruction-input"
              rows={3}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder="Describe what you want to compare, extract, or audit across the uploaded documents..."
            />

            <div className="presets-row">
              {PRESET_INSTRUCTIONS.map((preset, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="preset-chip"
                  onClick={() => setInstruction(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="prompt-footer">
              <div className="muted-xs">
                {parsedDocCount === 0
                  ? 'Upload at least 1 valid document to enable analysis.'
                  : `${parsedDocCount} parsed document${parsedDocCount === 1 ? '' : 's'} ready for two-stage analysis`}
              </div>
              <button
                type="button"
                className="btn btn-primary btn-run"
                disabled={analyzing || parsedDocCount === 0 || instruction.trim().length < 3}
                onClick={handleRunAnalysis}
              >
                <Play size={15} />
                {analyzing ? 'Analyzing Documents…' : 'Run Analysis'}
              </button>
            </div>
          </div>

          {activeAnalysis ? (
            <div className="panel-card results-card">
              <div className="results-toolbar">
                <div className="results-meta">
                  <h3>Analysis Output</h3>
                  <span className="muted-xs">
                    {activeAnalysis.provider} ({activeAnalysis.model}) • {activeAnalysis.durationMs}ms • ~
                    {activeAnalysis.tokenUsage.estimatedInputTokens.toLocaleString()} input tokens
                  </span>
                </div>

                <div className="results-actions">
                  {activeSession && activeSession.analyses.length > 1 && (
                    <select
                      aria-label="Select analysis run"
                      value={activeAnalysis.id}
                      onChange={(e) => setSelectedAnalysisId(e.target.value)}
                      className="run-history-select"
                    >
                      {activeSession.analyses.map((run, idx) => (
                        <option key={run.id} value={run.id}>
                          Run #{activeSession.analyses.length - idx} — {run.instruction.slice(0, 42)}…
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => handleCopy('md')}
                  >
                    {copiedMode === 'md' ? <Check size={14} /> : <Copy size={14} />}
                    {copiedMode === 'md' ? 'Copied Markdown' : 'Copy Markdown'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => handleCopy('json')}
                  >
                    {copiedMode === 'json' ? <Check size={14} /> : <FileCode2 size={14} />}
                    {copiedMode === 'json' ? 'Copied JSON' : 'Copy JSON'}
                  </button>
                </div>
              </div>

              <AnalysisViews analysis={activeAnalysis} onInspectCitation={handleInspectDocument} />
            </div>
          ) : (
            <div className="panel-card empty-results">
              <Sparkles size={28} />
              <h3>Ready to Analyze</h3>
              <p>
                Upload multiple documents (PDF, CSV, TXT, MD, PNG, JPG) or click{' '}
                <strong>Load Sample Case</strong>, then run your analysis instruction to view structured
                comparisons, discrepancies, missing fields, and provenance-backed facts.
              </p>
            </div>
          )}
        </section>
      </main>

      <DocumentInspectorModal
        document={inspectedDoc}
        highlightLocation={inspectLocation}
        highlightSnippet={inspectSnippet}
        onClose={() => setInspectedDoc(null)}
      />
    </div>
  );
}
export default App;
