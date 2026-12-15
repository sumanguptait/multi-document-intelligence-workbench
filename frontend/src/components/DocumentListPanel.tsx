import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Trash2,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import type { DocumentFormat, DocumentRecord } from '@workbench/shared';

interface DocumentListPanelProps {
  documents: DocumentRecord[];
  uploading: boolean;
  onUploadFiles: (files: File[]) => void;
  onInspectDocument: (documentId: string) => void;
  onDeleteDocument: (documentId: string) => void;
}

function FormatIcon({ format }: { format: DocumentFormat }) {
  if (format === 'csv') return <FileSpreadsheet size={16} className="icon-csv" />;
  if (format === 'image') return <ImageIcon size={16} className="icon-img" />;
  return <FileText size={16} className="icon-doc" />;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentListPanel({
  documents,
  uploading,
  onUploadFiles,
  onInspectDocument,
  onDeleteDocument,
}: DocumentListPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handleFileSelection = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    onUploadFiles(Array.from(fileList));
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  return (
    <section className="panel-card">
      <div className="panel-header">
        <h3>Uploaded Documents ({documents.length})</h3>
        <span className="muted-xs">PDF, CSV, TXT, MD, PNG, JPG</span>
      </div>

      <div
        className={`dropzone ${dragging ? 'dropzone-active' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFileSelection(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
        }}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.csv,.txt,.md,.png,.jpg,.jpeg"
          onChange={(e) => handleFileSelection(e.target.files)}
          hidden
        />
        <UploadCloud size={22} />
        <div className="dropzone-text">
          <strong>{uploading ? 'Ingesting & extracting documents…' : 'Drop multiple files here or click to upload'}</strong>
          <span>Each file is validated, chunked, and indexed independently</span>
        </div>
      </div>

      {documents.length === 0 ? (
        <p className="empty-hint">
          No documents uploaded yet. Upload 2+ files or click <strong>Load Sample Case</strong> above.
        </p>
      ) : (
        <ul className="doc-list">
          {documents.map((doc) => (
            <li key={doc.id} className={`doc-item doc-status-${doc.status}`}>
              <div className="doc-item-main">
                <FormatIcon format={doc.format} />
                <div className="doc-item-meta">
                  <div className="doc-name-row">
                    <span className="doc-name" title={doc.originalName}>
                      {doc.originalName}
                    </span>
                    <span className={`status-pill status-${doc.status}`}>
                      {doc.status === 'parsed' && <CheckCircle2 size={12} />}
                      {doc.status === 'failed' && <XCircle size={12} />}
                      {doc.status === 'unsupported' && <AlertTriangle size={12} />}
                      {doc.status}
                    </span>
                  </div>
                  {doc.status === 'parsed' ? (
                    <div className="doc-stats">
                      <span>{doc.format.toUpperCase()}</span>
                      <span>•</span>
                      <span>{formatBytes(doc.sizeBytes)}</span>
                      <span>•</span>
                      <span>{doc.wordCount.toLocaleString()} words</span>
                      {doc.pageCount ? (
                        <>
                          <span>•</span>
                          <span>{doc.pageCount} pg</span>
                        </>
                      ) : null}
                    </div>
                  ) : (
                    <div className="doc-error-msg">
                      <strong>{doc.errorCode}:</strong> {doc.errorMessage}
                    </div>
                  )}
                </div>
              </div>
              <div className="doc-actions">
                {doc.status === 'parsed' && (
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => onInspectDocument(doc.id)}
                    title="Inspect extracted chunks & facts"
                  >
                    <Eye size={15} />
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn icon-btn-danger"
                  onClick={() => onDeleteDocument(doc.id)}
                  title="Remove document"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
