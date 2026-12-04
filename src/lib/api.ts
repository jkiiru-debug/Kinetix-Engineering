import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type {
  AuditLogEntry,
  CADFeatureOperationType,
  DesignAlternative,
  DesignHistoryEvent,
  DesignHistoryOrigin,
  DesignHistoryResponse,
  DesignOperationNarration,
  DesignParameters,
  DiagramViewType,
  EngineeringPluginManifest,
  EngineeringRequirement,
  InternetResearchReport,
  MaterialSpec,
  ProjectComment,
  ProjectDocument,
  ProjectSummary,
  ProjectTask,
  ResearchIntensity,
  ResearchNetworkConfig,
  ResearchSourceRecord,
  RevisionRecord,
  SketchProfile,
  SystematicDiagramSpec,
  UnitSystem,
  UniversalClassification,
  UserProfile,
  WorkflowJob,
} from '../types/engineering';

export interface ProjectDetailResponse {
  project: ProjectSummary;
  requirements: EngineeringRequirement[];
  documents: ProjectDocument[];
  revisions: RevisionRecord[];
  activeRevision: RevisionRecord | null;
  jobs: WorkflowJob[];
  auditLogs: AuditLogEntry[];
  comments: ProjectComment[];
  tasks: ProjectTask[];
  latestResearch?: InternetResearchReport | null;
  researchHistory?: InternetResearchReport[];
}

export interface UploadedIntakeFile {
  filename: string;
  mimeType: string;
  textContent?: string;
  base64Content?: string;
}

export interface ParsedAssignmentResponse {
  title: string;
  domain_type: string;
  discipline: string;
  classification: UniversalClassification;
  discipline_dependency_graph: Array<{ from: string; to: string; relation: string }>;
  parameters: Record<string, unknown>;
  requirements: Array<Omit<EngineeringRequirement, 'id' | 'project_id' | 'status'>>;
  ai_recommendations: Array<{ title: string; detail: string; confidence: string }>;
  intake_mode: 'gemini_ai' | 'deterministic_intake';
  parsedFiles?: Array<{ filename: string; format: string; sizeBytes: number; extractedText: string; parserNotes: string[] }>;
}

export type OptimizationObjective = 'balanced_safety' | 'min_mass' | 'min_cost' | 'thermal_efficiency';

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = useWorkspaceStore.getState().authToken;
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let json: unknown = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { error: text || res.statusText };
  }

  if (!res.ok) {
    const msg = (json as { error?: string }).error || `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return json as T;
}

export const api = {
  authStatus: () => apiFetch<{ adminClaimed: boolean; envPasscodeConfigured: boolean; user: UserProfile | null }>('/api/auth/status'),
  claimAdmin: (body: { name: string; email: string; password: string; bootstrapPasscode?: string }) =>
    apiFetch<{ token: string; user: UserProfile }>('/api/auth/claim-admin', { method: 'POST', body: JSON.stringify(body) }),
  register: (body: { name: string; email: string; password: string; role?: string }) =>
    apiFetch<{ token: string; user: UserProfile }>('/api/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  login: (body: { email: string; password: string }) =>
    apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', { method: 'POST', body: JSON.stringify(body) }),
  logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  listMaterials: () => apiFetch<MaterialSpec[]>('/api/materials'),
  registerCustomMaterial: (body: Partial<MaterialSpec>) =>
    apiFetch<MaterialSpec>('/api/materials/custom', { method: 'POST', body: JSON.stringify(body) }),

  listStandards: () => apiFetch<Array<{ code: string; title: string; domain: string; key_limits: string }>>('/api/standards'),
  listDisciplines: () =>
    apiFetch<Array<{ id: string; name: string; cluster: string; dependencies: string[]; supported_capabilities: string[]; unsupported_capabilities: string[] }>>(
      '/api/disciplines'
    ),
  registerCustomDiscipline: (body: {
    id: string;
    name: string;
    cluster: string;
    keywords: string[];
    dependencies: string[];
  }) => apiFetch('/api/disciplines/custom', { method: 'POST', body: JSON.stringify(body) }),

  listPlugins: () => apiFetch<EngineeringPluginManifest[]>('/api/plugins'),
  registerPlugin: (body: Partial<EngineeringPluginManifest>) =>
    apiFetch<EngineeringPluginManifest>('/api/plugins', { method: 'POST', body: JSON.stringify(body) }),
  togglePlugin: (pluginId: string, active: boolean) =>
    apiFetch<EngineeringPluginManifest>(`/api/plugins/${pluginId}/toggle`, {
      method: 'POST',
      body: JSON.stringify({ active }),
    }),

  listProjects: (includeArchived = false) =>
    apiFetch<ProjectSummary[]>(`/api/projects${includeArchived ? '?includeArchived=true' : ''}`),
  getProject: (id: string) => apiFetch<ProjectDetailResponse>(`/api/projects/${id}`),

  parseAssignment: (prompt: string, documentText?: string, files?: UploadedIntakeFile[]) =>
    apiFetch<ParsedAssignmentResponse>('/api/projects/parse-assignment', {
      method: 'POST',
      body: JSON.stringify({ prompt, documentText, files }),
    }),

  createProject: (body: Record<string, unknown>) =>
    apiFetch<{ project: ProjectDetailResponse; jobId: string }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateParameters: (
    id: string,
    parameters: Record<string, unknown>,
    changeSummary: string,
    autoOptimize = false,
    objective: OptimizationObjective = 'balanced_safety',
    unit_system?: UnitSystem
  ) =>
    apiFetch<{ detail: ProjectDetailResponse; jobId: string }>(`/api/projects/${id}/parameters`, {
      method: 'POST',
      body: JSON.stringify({ parameters, changeSummary, autoOptimize, objective, unit_system }),
    }),

  optimizeProject: (id: string, objective: OptimizationObjective = 'balanced_safety') =>
    apiFetch<{ detail: ProjectDetailResponse; jobId: string }>(`/api/projects/${id}/optimize`, {
      method: 'POST',
      body: JSON.stringify({ objective }),
    }),

  cancelWorkflowJob: (id: string, jobId: string) =>
    apiFetch<{ ok: boolean }>(`/api/projects/${id}/workflow/${jobId}/cancel`, { method: 'POST' }),

  archiveProject: (id: string, archived: boolean) =>
    apiFetch<{ ok: boolean; archived: boolean }>(`/api/projects/${id}/archive`, {
      method: 'PATCH',
      body: JSON.stringify({ archived }),
    }),

  uploadDocument: (
    id: string,
    body: { filename: string; mimeType: string; textContent?: string; base64Content?: string }
  ) =>
    apiFetch<ProjectDetailResponse>(`/api/projects/${id}/documents`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  addComment: (id: string, revisionNumber: number, body: string) =>
    apiFetch<ProjectComment>(`/api/projects/${id}/comments`, {
      method: 'POST',
      body: JSON.stringify({ revision_number: revisionNumber, body }),
    }),

  addTask: (id: string, title: string, discipline: string, assignee_email: string, priority: 'critical' | 'high' | 'standard') =>
    apiFetch<ProjectTask>(`/api/projects/${id}/tasks`, {
      method: 'POST',
      body: JSON.stringify({ title, discipline, assignee_email, priority }),
    }),

  updateTaskStatus: (id: string, taskId: string, status: 'open' | 'in_progress' | 'done') =>
    apiFetch<{ ok: boolean }>(`/api/projects/${id}/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  submitReview: (id: string, decision: 'independent_review' | 'approved_for_production' | 'rejected', notes: string) =>
    apiFetch<ProjectDetailResponse>(`/api/projects/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision, notes }),
    }),

  compareRevisions: (id: string, revA: number, revB: number) =>
    apiFetch<{
      revA: number;
      revB: number;
      metrics: {
        mass_kg: { revA: number; revB: number; delta: number };
        min_safety_factor: { revA: number; revB: number; delta: number };
        fea_peak_mpa: { revA: number; revB: number; delta: number };
        unit_cost_usd: { revA: number; revB: number; delta: number };
        collisions: { revA: number; revB: number };
      };
      paramDiffs: Array<{ key: string; revA: unknown; revB: unknown }>;
    }>(`/api/projects/${id}/revisions/compare?revA=${revA}&revB=${revB}`),

  activateRevision: (id: string, revNum: number) =>
    apiFetch<ProjectDetailResponse>(`/api/projects/${id}/revisions/${revNum}/activate`, {
      method: 'POST',
    }),

  askAssistant: (id: string, question: string, history: Array<{ role: 'user' | 'model'; text: string }>) =>
    apiFetch<{ answer: string; provenance: string }>(`/api/projects/${id}/assistant`, {
      method: 'POST',
      body: JSON.stringify({ question, history }),
    }),

  adminOverview: () =>
    apiFetch<{
      users: UserProfile[];
      stats: { projectCount: number; revisionCount: number; jobCount: number };
      recentAudit: AuditLogEntry[];
    }>('/api/admin/overview'),

  updateUserRole: (userId: string, role: string) =>
    apiFetch<{ ok: boolean }>(`/api/admin/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),

  createBackup: () =>
    apiFetch<{ backupId: string; snapshot: Record<string, unknown> }>('/api/admin/backup', {
      method: 'POST',
    }),

  restoreBackup: (snapshot: Record<string, unknown>) =>
    apiFetch<{ ok: boolean; restoredProjects: number }>('/api/admin/restore', {
      method: 'POST',
      body: JSON.stringify({ snapshot }),
    }),

  getResearchSettings: () => apiFetch<ResearchNetworkConfig>('/api/research/settings'),
  updateResearchSettings: (body: Partial<ResearchNetworkConfig>) =>
    apiFetch<ResearchNetworkConfig>('/api/research/settings', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  getResearchAnalytics: () =>
    apiFetch<{
      total_requests: number;
      succeeded: number;
      cache_hits: number;
      bytes_downloaded: number;
      avg_duration_ms: number;
      knowledge_documents_count: number;
      cached_urls_count: number;
      research_reports_count: number;
      by_provider: Array<{ provider: string; requests: number; succeeded: number; cache_hits: number; bytes: number }>;
    }>('/api/research/analytics'),
  runProjectResearch: (id: string, intensity?: ResearchIntensity, topic?: string) =>
    apiFetch<InternetResearchReport>(`/api/projects/${id}/research`, {
      method: 'POST',
      body: JSON.stringify({ intensity, topic }),
    }),
  getProjectResearch: (id: string) =>
    apiFetch<{ latest: InternetResearchReport | null; history: InternetResearchReport[] }>(`/api/projects/${id}/research`),
  searchKnowledge: (query: string) =>
    apiFetch<{ query: string; results: Array<ResearchSourceRecord & { relevance_score: number; project_id: string | null }> }>(
      `/api/knowledge/search?q=${encodeURIComponent(query)}`
    ),
  applyResearchParameter: (
    id: string,
    body: { key: string; label?: string; value: number | string; unit?: string; source_url: string; claim_type: string }
  ) =>
    apiFetch<{ detail: ProjectDetailResponse; jobId: string }>(`/api/projects/${id}/research/apply-parameter`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  resolveMissingInfo: (
    id: string,
    itemId: string,
    body: {
      value: string;
      annual_batch_volume?: number;
      surface_finish_ra_um?: number;
      tolerance_class?: string;
    }
  ) =>
    apiFetch<{ detail: ProjectDetailResponse; jobId?: string }>(
      `/api/projects/${id}/missing-information/${encodeURIComponent(itemId)}/resolve`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),

  getDesignHistory: (id: string, revision?: number) =>
    apiFetch<DesignHistoryResponse>(
      `/api/projects/${id}/history${revision !== undefined ? `?revision=${revision}` : ''}`
    ),

  solveSketch: (id: string, sketch: SketchProfile) =>
    apiFetch<{
      dof_remaining: number;
      constraint_status: SketchProfile['constraint_status'];
      total_entity_dof: number;
      removed_dof: number;
      summary: string;
    }>(`/api/projects/${id}/sketch/solve`, {
      method: 'POST',
      body: JSON.stringify(sketch),
    }),

  appendFeatureOperation: (
    id: string,
    body: {
      operation_type: CADFeatureOperationType;
      component_name?: string;
      target_component_id?: string;
      parameters: Record<string, number | string | boolean>;
      parent_operations?: string[];
      sketch?: SketchProfile;
    }
  ) =>
    apiFetch<{ detail: ProjectDetailResponse; history: DesignHistoryResponse; newEvent: DesignHistoryEvent }>(
      `/api/projects/${id}/history/operations`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),

  editDesignOperation: (
    id: string,
    opId: string,
    parameters: Record<string, number | string | boolean>
  ) =>
    apiFetch<{
      detail: ProjectDetailResponse;
      history: DesignHistoryResponse;
      affectedOpIds: string[];
      failedOpIds: string[];
    }>(`/api/projects/${id}/history/operations/${encodeURIComponent(opId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ parameters }),
    }),

  rollbackDesignHistory: (id: string, sequence_index: number) =>
    apiFetch<{ detail: ProjectDetailResponse; history: DesignHistoryResponse }>(
      `/api/projects/${id}/history/rollback`,
      {
        method: 'POST',
        body: JSON.stringify({ sequence_index }),
      }
    ),

  narrateOperation: (id: string, opId: string) =>
    apiFetch<{
      operation_id: string;
      history_origin: DesignHistoryOrigin;
      narration: DesignOperationNarration;
    }>(`/api/projects/${id}/history/narrate/${encodeURIComponent(opId)}`),

  generateAlternatives: (id: string) =>
    apiFetch<{ alternatives: DesignAlternative[] }>(`/api/projects/${id}/alternatives`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  applyAlternative: (id: string, name: string, parameters: DesignParameters) =>
    apiFetch<{ detail: ProjectDetailResponse; jobId: string }>(`/api/projects/${id}/alternatives/apply`, {
      method: 'POST',
      body: JSON.stringify({ name, parameters }),
    }),

  getDiagram: (id: string, revision?: number, view?: DiagramViewType) => {
    const params = new URLSearchParams();
    if (revision !== undefined) params.set('revision', String(revision));
    if (view) params.set('view', view);
    const qs = params.toString();
    return apiFetch<SystematicDiagramSpec>(`/api/projects/${id}/diagram${qs ? `?${qs}` : ''}`);
  },

  importCADFile: (
    id: string,
    body: { filename: string; mimeType: string; textContent?: string; base64Content?: string }
  ) =>
    apiFetch<{ detail: ProjectDetailResponse; history: DesignHistoryResponse }>(`/api/projects/${id}/import-cad`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};
