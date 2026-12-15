import type {
  AnalysisRunRecord,
  DocumentDetail,
  SessionDetail,
  SessionSummary,
  UploadBatchResponse,
} from '@workbench/shared';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '/api';

export interface HealthResponse {
  status: string;
  aiProvider: 'mock' | 'openai' | 'gemini';
  supportedFormats: string[];
  maxFileSizeBytes: number;
  maxFilesPerSession: number;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, init);
  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(text);
    }
  }

  if (!response.ok) {
    const errMsg =
      typeof data === 'object' && data !== null && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Request failed with status ${response.status}`;
    throw new Error(errMsg);
  }

  return data as T;
}

export const apiClient = {
  getHealth(): Promise<HealthResponse> {
    return requestJson<HealthResponse>('/health');
  },

  async listSessions(): Promise<SessionSummary[]> {
    const res = await requestJson<{ sessions: SessionSummary[] }>('/sessions');
    return res.sessions;
  },

  async createSession(title?: string): Promise<SessionSummary> {
    const res = await requestJson<{ session: SessionSummary }>('/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(title ? { title } : {}),
    });
    return res.session;
  },

  async loadSampleSession(): Promise<SessionDetail> {
    const res = await requestJson<{ session: SessionDetail }>('/sessions/load-sample', {
      method: 'POST',
    });
    return res.session;
  },

  async getSession(sessionId: string): Promise<SessionDetail> {
    const res = await requestJson<{ session: SessionDetail }>(`/sessions/${sessionId}`);
    return res.session;
  },

  async deleteSession(sessionId: string): Promise<void> {
    return requestJson<void>(`/sessions/${sessionId}`, { method: 'DELETE' });
  },

  uploadDocuments(sessionId: string, files: File[]): Promise<UploadBatchResponse> {
    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file);
    }
    return requestJson<UploadBatchResponse>(`/sessions/${sessionId}/documents`, {
      method: 'POST',
      body: formData,
    });
  },

  async getDocumentDetail(documentId: string): Promise<DocumentDetail> {
    const res = await requestJson<{ document: DocumentDetail }>(`/documents/${documentId}`);
    return res.document;
  },

  deleteDocument(documentId: string): Promise<void> {
    return requestJson<void>(`/documents/${documentId}`, { method: 'DELETE' });
  },

  async runAnalysis(
    sessionId: string,
    instruction: string,
    provider?: 'mock' | 'openai' | 'gemini',
  ): Promise<AnalysisRunRecord> {
    const res = await requestJson<{ analysis: AnalysisRunRecord }>(`/sessions/${sessionId}/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instruction, provider }),
    });
    return res.analysis;
  },
};
