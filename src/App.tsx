import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Archive,
  CheckCircle2,
  FileText,
  FolderKanban,
  Layers,
  Lock,
  Pencil,
  Plus,
  Shield,
  UserCheck,
} from 'lucide-react';
import { AdminPanel } from './components/AdminPanel';
import { AssemblyAndParametersPanel } from './components/AssemblyAndParametersPanel';
import { AuthModal } from './components/AuthModal';
import { BIMCoordinationPanel } from './components/BIMCoordinationPanel';
import { CADViewport3D } from './components/CADViewport3D';
import { CalculationsPanel } from './components/CalculationsPanel';
import { DesignAlternativesPanel } from './components/DesignAlternativesPanel';
import { DesignHistoryPlaybackPanel } from './components/DesignHistoryPlaybackPanel';
import { EngineeringAssistantPanel } from './components/EngineeringAssistantPanel';
import { InternetResearchPanel } from './components/InternetResearchPanel';
import { ManufacturingPanel } from './components/ManufacturingPanel';
import { NewProjectModal } from './components/NewProjectModal';
import { ProvenanceTag, StatusText } from './components/ProvenanceBadge';
import { SimulationsPanel } from './components/SimulationsPanel';
import { Sketch2DAndFeatureStudio } from './components/Sketch2DAndFeatureStudio';
import { StandardsAndRevisionsPanel } from './components/StandardsAndRevisionsPanel';
import { SystematicDiagramStudio } from './components/SystematicDiagramStudio';
import { WorkflowTrackerBar } from './components/WorkflowTrackerBar';
import { api, type OptimizationObjective } from './lib/api';
import {
  explainMassAndCollisions,
  explainPeakStress,
  explainSafetyFactor,
  explainUnitCost,
} from './lib/explainResults';
import { useWorkspaceStore, type DisciplinePreset, type WorkspaceTab } from './store/useWorkspaceStore';
import type { DesignParameters, MissingInformationItem } from './types/engineering';

export default function App() {
  const queryClient = useQueryClient();
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [batchQty, setBatchQty] = useState<number>(250);
  const [finishOption, setFinishOption] = useState<string>('ISO 2768-mK (Ra 3.2 µm)');
  const [customAnswers, setCustomAnswers] = useState<Record<string, string>>({});
  const [editingMissingId, setEditingMissingId] = useState<string | null>(null);
  const [resolvingItemId, setResolvingItemId] = useState<string | null>(null);
  const [cadSideMode, setCadSideMode] = useState<'assembly' | 'history' | 'sketch'>('assembly');
  const [selectedOperationId, setSelectedOperationId] = useState<string | null>(null);

  const currentUser = useWorkspaceStore((s) => s.currentUser);
  const adminClaimed = useWorkspaceStore((s) => s.adminClaimed);
  const selectedProjectId = useWorkspaceStore((s) => s.selectedProjectId);
  const activeTab = useWorkspaceStore((s) => s.activeTab);
  const disciplinePreset = useWorkspaceStore((s) => s.disciplinePreset);
  const unitSystem = useWorkspaceStore((s) => s.unitSystem);
  const liveJob = useWorkspaceStore((s) => s.liveJob);
  const playbackActive = useWorkspaceStore((s) => s.playbackActive);
  const playbackStepIndex = useWorkspaceStore((s) => s.playbackStepIndex);

  const setAuth = useWorkspaceStore((s) => s.setAuth);
  const setAdminClaimed = useWorkspaceStore((s) => s.setAdminClaimed);
  const setAuthModalOpen = useWorkspaceStore((s) => s.setAuthModalOpen);
  const setNewProjectModalOpen = useWorkspaceStore((s) => s.setNewProjectModalOpen);
  const setSelectedProjectId = useWorkspaceStore((s) => s.setSelectedProjectId);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const setDisciplinePreset = useWorkspaceStore((s) => s.setDisciplinePreset);
  const setUnitSystem = useWorkspaceStore((s) => s.setUnitSystem);
  const setLiveJob = useWorkspaceStore((s) => s.setLiveJob);

  // Check initial auth/admin bootstrap status
  useEffect(() => {
    api.authStatus().then((st) => {
      setAdminClaimed(st.adminClaimed);
      if (st.user) setAuth(useWorkspaceStore.getState().authToken, st.user);
    }).catch(() => {});
  }, [setAdminClaimed, setAuth]);

  // Connect WebSocket for live autonomous pipeline & research updates
  useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'workflow_progress') {
          setLiveJob({
            jobId: msg.jobId,
            projectId: msg.projectId,
            status: msg.status,
            progress: msg.progress,
            step: msg.step,
            provenance: msg.provenance,
          });
          if (msg.status === 'completed' || msg.status === 'failed' || msg.status === 'cancelled') {
            queryClient.invalidateQueries({ queryKey: ['projects'] });
            queryClient.invalidateQueries({ queryKey: ['project', msg.projectId] });
            queryClient.invalidateQueries({ queryKey: ['design-history', msg.projectId] });
            setTimeout(() => setLiveJob(null), 1500);
          }
        } else if (
          msg.type === 'approval_updated' ||
          msg.type === 'research_completed' ||
          msg.type === 'history_updated'
        ) {
          queryClient.invalidateQueries({ queryKey: ['project', msg.projectId] });
          queryClient.invalidateQueries({ queryKey: ['projects'] });
          queryClient.invalidateQueries({ queryKey: ['design-history', msg.projectId] });
        }
      } catch {
        // Ignore malformed socket frames
      }
    };
    return () => ws.close();
  }, [queryClient, setLiveJob]);

  const materialsQuery = useQuery({
    queryKey: ['materials'],
    queryFn: api.listMaterials,
  });

  const projectsQuery = useQuery({
    queryKey: ['projects', showArchived],
    queryFn: () => api.listProjects(showArchived),
  });

  const activeProjectId = selectedProjectId ?? projectsQuery.data?.[0]?.id ?? null;

  const projectQuery = useQuery({
    queryKey: ['project', activeProjectId],
    queryFn: () => api.getProject(activeProjectId!),
    enabled: Boolean(activeProjectId),
  });

  const detail = projectQuery.data;
  const activeRev = detail?.activeRevision ?? null;
  const historyQuery = useQuery({
    queryKey: ['design-history', activeProjectId, activeRev?.revision_number],
    queryFn: () => api.getDesignHistory(activeProjectId!, activeRev!.revision_number),
    enabled: Boolean(activeProjectId && activeRev),
  });
  const canEdit = Boolean(currentUser && ['admin', 'principal_engineer', 'mechanical_engineer'].includes(currentUser.role));

  const handleNewProjectClick = () => {
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }
    setNewProjectModalOpen(true);
  };

  const handleRegenerate = async (params: Partial<DesignParameters>, summary: string) => {
    if (!activeProjectId) return;
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }
    setActionError(null);
    setActionBusy(true);
    try {
      await api.updateParameters(activeProjectId, params, summary, false, 'balanced_safety', unitSystem);
      await queryClient.invalidateQueries({ queryKey: ['project', activeProjectId] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      await queryClient.invalidateQueries({ queryKey: ['diagram', activeProjectId] });
      await queryClient.invalidateQueries({ queryKey: ['design-history', activeProjectId] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Regeneration failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleOptimize = async (objective: OptimizationObjective = 'balanced_safety') => {
    if (!activeProjectId) return;
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }
    setActionError(null);
    setActionBusy(true);
    try {
      await api.optimizeProject(activeProjectId, objective);
      await queryClient.invalidateQueries({ queryKey: ['project', activeProjectId] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      await queryClient.invalidateQueries({ queryKey: ['diagram', activeProjectId] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Optimization failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleResolveMissingInfo = async (item: MissingInformationItem, mode: 'confirm' | 'default') => {
    if (!activeProjectId) return;
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }
    setActionError(null);
    setResolvingItemId(item.id);
    try {
      const isBatchFinish = item.id === 'miss-3' || /batch volume|surface finish/i.test(item.parameter);
      if (isBatchFinish) {
        if (mode === 'default') {
          await api.resolveMissingInfo(activeProjectId, item.id, {
            value: '100 units/yr · ISO 2768-mK (Ra 3.2 µm) [Default]',
            annual_batch_volume: 100,
            surface_finish_ra_um: 3.2,
            tolerance_class: 'ISO 2768-mK',
          });
        } else {
          const qty = Math.max(1, Math.round(Number(batchQty) || 100));
          const ra = finishOption.includes('0.8') ? 0.8 : finishOption.includes('6.3') ? 6.3 : 3.2;
          const tolParts = finishOption.split(' ');
          const tolClass = tolParts.length >= 2 ? `${tolParts[0]} ${tolParts[1]}` : 'ISO 2768-mK';
          await api.resolveMissingInfo(activeProjectId, item.id, {
            value: `${qty} units/yr · ${finishOption}`,
            annual_batch_volume: qty,
            surface_finish_ra_um: ra,
            tolerance_class: tolClass,
          });
        }
      } else {
        const answer =
          mode === 'default'
            ? item.preliminary_assumption
            : (customAnswers[item.id] ?? '').trim() || item.preliminary_assumption;
        await api.resolveMissingInfo(activeProjectId, item.id, { value: answer });
      }
      setEditingMissingId(null);
      await queryClient.invalidateQueries({ queryKey: ['project', activeProjectId] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to resolve assumption.');
    } finally {
      setResolvingItemId(null);
    }
  };

  const handleCancelLiveJob = async () => {
    if (!activeProjectId || !liveJob) return;
    try {
      await api.cancelWorkflowJob(activeProjectId, liveJob.jobId);
      setLiveJob(null);
      await queryClient.invalidateQueries({ queryKey: ['project', activeProjectId] });
    } catch {
      // Ignore cancel race
    }
  };

  const handleArchiveToggle = async () => {
    if (!detail || !canEdit) return;
    const nextArchived = !(detail.project.archived === 1);
    await api.archiveProject(detail.project.id, nextArchived);
    await queryClient.invalidateQueries({ queryKey: ['projects'] });
    await queryClient.invalidateQueries({ queryKey: ['project', detail.project.id] });
  };

  const handleReviewSubmit = async (
    decision: 'independent_review' | 'approved_for_production' | 'rejected',
    notes: string
  ) => {
    if (!activeProjectId) return;
    await api.submitReview(activeProjectId, decision, notes);
    await queryClient.invalidateQueries({ queryKey: ['project', activeProjectId] });
    await queryClient.invalidateQueries({ queryKey: ['projects'] });
  };

  const handleRestoreRevision = async (revNum: number) => {
    if (!activeProjectId) return;
    setActionBusy(true);
    try {
      await api.activateRevision(activeProjectId, revNum);
      await queryClient.invalidateQueries({ queryKey: ['project', activeProjectId] });
    } finally {
      setActionBusy(false);
    }
  };

  const topNavLinks: Array<{ id: WorkspaceTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'diagrams', label: 'Diagrams' },
    { id: 'cad', label: '3D CAD' },
    { id: 'calculations', label: 'Calculations' },
    { id: 'simulations', label: 'Simulations' },
    { id: 'manufacturing', label: 'Manufacturing' },
  ];

  const allSecondaryTabs: Array<{ id: WorkspaceTab; label: string; presets: DisciplinePreset[] }> = [
    { id: 'research', label: 'Internet Research', presets: ['all', 'mechanical', 'structural', 'product'] },
    { id: 'bim', label: 'BIM & Clash', presets: ['all', 'structural'] },
    { id: 'standards', label: 'Standards', presets: ['all', 'mechanical', 'structural', 'product'] },
    { id: 'revisions', label: `Revisions (${detail?.revisions.length ?? 0})`, presets: ['all', 'mechanical', 'structural', 'product'] },
    { id: 'assistant', label: 'AI Advisor & Docs', presets: ['all', 'mechanical', 'structural', 'product'] },
    { id: 'plugins', label: 'Plugins & Materials', presets: ['all', 'mechanical', 'product'] },
    { id: 'admin', label: 'System & RBAC', presets: ['all'] },
  ];

  const secondaryTabs = allSecondaryTabs.filter(
    (t) =>
      t.presets.includes(disciplinePreset) ||
      activeTab === t.id ||
      (t.id === 'bim' && Boolean(activeRev?.bim_data?.applicable))
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract: [Brand wordmark] — [5 single-line nav links] — [Unit Switch + New Project] */}
      <header className="h-14 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-6 shrink-0">
        <a
          href="#workspace"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('cad');
          }}
          className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          Kinetix Engineering
        </a>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          {topNavLinks.map((link) => (
            <button
              key={link.id}
              onClick={() => setActiveTab(link.id)}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === link.id
                  ? 'border-sky-600 text-slate-900'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              {link.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden sm:flex items-center border border-slate-300 rounded overflow-hidden text-xs font-mono">
            <button
              type="button"
              onClick={() => setUnitSystem('SI')}
              className={`px-2 py-1 ${unitSystem === 'SI' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`}
            >
              SI
            </button>
            <button
              type="button"
              onClick={() => setUnitSystem('Imperial')}
              className={`px-2 py-1 ${unitSystem === 'Imperial' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`}
            >
              IMP
            </button>
          </div>

          <button
            onClick={handleNewProjectClick}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Project</span>
          </button>
        </div>
      </header>

      {/* Main Workspace Canvas: Left Sidebar (260px) + Main Viewport */}
      <div className="flex-1 flex min-h-0">
        {/* Sidebar: Project Navigator & Account Session */}
        <aside className="w-64 bg-white border-r border-slate-200 flex flex-col shrink-0 hidden lg:flex">
          <div className="p-4 border-b border-slate-200 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                <FolderKanban className="w-4 h-4 text-slate-500" />
                <span>Engineering Projects</span>
              </div>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                {projectsQuery.data?.length ?? 0}
              </span>
            </div>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-500 cursor-pointer">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="accent-sky-600"
              />
              <span>Show archived projects</span>
            </label>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
            {(projectsQuery.data ?? []).map((proj) => {
              const isSelected = proj.id === activeProjectId;
              return (
                <button
                  key={proj.id}
                  onClick={() => setSelectedProjectId(proj.id)}
                  className={`w-full text-left p-2.5 rounded-md border transition-colors ${
                    isSelected
                      ? 'bg-sky-50/70 border-sky-300 text-slate-900'
                      : 'bg-white border-transparent hover:bg-slate-50 hover:border-slate-200 text-slate-700'
                  }`}
                >
                  <div className="text-xs font-semibold leading-snug line-clamp-2">
                    {proj.archived === 1 ? '[Archived] ' : ''}{proj.title}
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 font-mono">
                    <span>Rev {proj.active_revision}</span>
                    <span>{proj.approval_status === 'approved_for_production' ? 'Released' : proj.approval_status.replace(/_/g, ' ')}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Account & RBAC Session Footer */}
          <div className="p-3.5 border-t border-slate-200 bg-slate-50/70 space-y-2">
            {currentUser ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-900 truncate">{currentUser.name}</span>
                  <span className="font-mono text-[10px] text-sky-700 uppercase">{currentUser.role}</span>
                </div>
                <div className="text-[11px] font-mono text-slate-500 truncate">{currentUser.email}</div>
                <button
                  onClick={async () => {
                    await api.logout().catch(() => {});
                    setAuth(null, null);
                  }}
                  className="text-[11px] text-slate-600 hover:text-slate-900 underline"
                >
                  Sign out
                </button>
              </div>
            ) : (
              <button
                onClick={() => setAuthModalOpen(true)}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 border border-slate-300 bg-white hover:bg-slate-50 rounded text-xs font-medium text-slate-800"
              >
                {adminClaimed ? <UserCheck className="w-3.5 h-3.5 text-sky-600" /> : <Shield className="w-3.5 h-3.5 text-amber-600" />}
                <span>{adminClaimed ? 'Sign In to Edit' : 'Claim Admin Access'}</span>
              </button>
            )}
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {detail && activeRev ? (
            <>
              {/* Contextual Project Sub-Header & Secondary Workspace Toolbar */}
              <div className="bg-white border-b border-slate-200 px-6 py-3 flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>{detail.project.discipline}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">REV {activeRev.revision_number}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-600">
                      {(activeRev.design_stage ?? detail.project.design_stage ?? 'validated_design').replace(/_/g, ' ')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <StatusText status={detail.project.approval_status} />
                  </div>
                  <h1 className="text-lg font-semibold text-slate-900 truncate mt-0.5">{detail.project.title}</h1>
                </div>

                {/* Discipline Workspace Focus Preset + Secondary Tabs + Archive + Dossier Export */}
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Workspace Discipline Preset"
                    value={disciplinePreset}
                    onChange={(e) => setDisciplinePreset(e.target.value as DisciplinePreset)}
                    className="px-2.5 py-1.5 border border-slate-300 bg-white rounded text-xs font-medium text-slate-700"
                  >
                    <option value="all">Focus: All Controls</option>
                    <option value="mechanical">Focus: Mechanical</option>
                    <option value="structural">Focus: Structural</option>
                    <option value="product">Focus: Product Design</option>
                  </select>

                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-md overflow-x-auto max-w-full">
                    {secondaryTabs.map((t) => (
                      <button
                        key={t.id}
                        onClick={() => setActiveTab(t.id)}
                        className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap transition-colors ${
                          activeTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {canEdit && (
                    <button
                      type="button"
                      onClick={handleArchiveToggle}
                      title={detail.project.archived === 1 ? 'Restore from Archive' : 'Archive Project'}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 rounded text-xs font-medium text-slate-700"
                    >
                      <Archive className="w-3.5 h-3.5 text-slate-500" />
                      <span>{detail.project.archived === 1 ? 'Unarchive' : 'Archive'}</span>
                    </button>
                  )}

                  <a
                    href={`/api/projects/${detail.project.id}/export/dossier`}
                    download
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 rounded text-xs font-medium text-slate-700 whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5 text-sky-600" />
                    <span>Export Dossier</span>
                  </a>
                </div>
              </div>

              {/* Mobile primary nav fallback */}
              <div className="md:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-2 overflow-x-auto">
                {topNavLinks.map((link) => (
                  <button
                    key={link.id}
                    onClick={() => setActiveTab(link.id)}
                    className={`px-3 py-1 rounded text-xs font-medium whitespace-nowrap ${
                      activeTab === link.id ? 'bg-slate-900 text-white' : 'text-slate-600 bg-slate-100'
                    }`}
                  >
                    {link.label}
                  </button>
                ))}
              </div>

              {/* Interactive 6-Stage Engineering Workflow Tracker */}
              <WorkflowTrackerBar
                activeRevision={activeRev}
                approvalStatus={detail.project.approval_status}
                activeTab={activeTab}
                liveStep={liveJob?.projectId === detail.project.id ? liveJob.step : null}
                liveProgress={liveJob?.projectId === detail.project.id ? liveJob.progress : null}
                onSelectStage={(tab) => setActiveTab(tab)}
                onCancelJob={liveJob?.projectId === detail.project.id ? handleCancelLiveJob : undefined}
              />

              {actionError && (
                <div className="mx-6 mt-4 bg-red-50 border border-red-200 text-red-800 text-xs px-4 py-2.5 rounded">
                  {actionError}
                </div>
              )}

              {/* Active Workspace Viewport */}
              <div className="flex-1 overflow-y-auto p-6">
                {activeTab === 'overview' && (
                  <div className="space-y-6">
                    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="max-w-3xl">
                          <h2 className="text-sm font-semibold text-slate-900">Project Engineering Assignment</h2>
                          <p className="text-xs text-slate-600 mt-1 leading-relaxed">{detail.project.description}</p>
                        </div>
                        {detail.project.approval_status !== 'approved_for_production' && (
                          <div className="flex items-center gap-1.5 text-xs text-amber-700 font-medium">
                            <Lock className="w-3.5 h-3.5" />
                            <span>Pending Production Release Sign-Off</span>
                          </div>
                        )}
                      </div>

                      {/* Cross-Disciplinary Verification Summary with Plain-Language Takeaways */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 pt-3 border-t border-slate-200">
                        <div className="space-y-1">
                          <div className="text-[11px] text-slate-500">Min Deterministic SF</div>
                          <div className="font-mono text-lg font-semibold tabular-nums text-slate-900">
                            {activeRev.calculations.minimum_safety_factor}×
                          </div>
                          <ProvenanceTag provenance="deterministic_calculation" />
                          <p className="text-[11px] text-slate-600 leading-snug">
                            <span className="font-medium text-slate-800">What this means:</span>{' '}
                            {explainSafetyFactor(activeRev.calculations.minimum_safety_factor)}
                          </p>
                        </div>
                        <div className="space-y-1">
                          <div className="text-[11px] text-slate-500">FEA Peak Stress / Disp</div>
                          <div className="font-mono text-lg font-semibold tabular-nums text-slate-900">
                            {activeRev.simulations.structural_fea.max_von_mises_mpa} MPa
                          </div>
                          <ProvenanceTag provenance="numerical_simulation" />
                          <p className="text-[11px] text-slate-600 leading-snug">
                            <span className="font-medium text-slate-800">What this means:</span>{' '}
                            {explainPeakStress(
                              activeRev.simulations.structural_fea.max_von_mises_mpa,
                              activeRev.simulations.structural_fea.allowable_stress_mpa
                            )}
                          </p>
                        </div>
                        <div className="space-y-1">
                          <div className="text-[11px] text-slate-500">CAD Mass / Collisions</div>
                          <div className="font-mono text-lg font-semibold tabular-nums text-slate-900">
                            {activeRev.cad_spec.total_mass_kg} kg · {activeRev.interference.collision_count} hits
                          </div>
                          <ProvenanceTag provenance="geometric_cad_validation" />
                          <p className="text-[11px] text-slate-600 leading-snug">
                            <span className="font-medium text-slate-800">What this means:</span>{' '}
                            {explainMassAndCollisions(
                              activeRev.cad_spec.total_mass_kg,
                              activeRev.interference.collision_count,
                              activeRev.interference.min_clearance_mm
                            )}
                          </p>
                        </div>
                        <div className="space-y-1">
                          <div className="text-[11px] text-slate-500">Est. Unit Cost (DFM)</div>
                          <div className="font-mono text-lg font-semibold tabular-nums text-slate-900">
                            ${activeRev.dfm.estimated_unit_cost_usd}
                          </div>
                          <ProvenanceTag provenance="material_table" />
                          <p className="text-[11px] text-slate-600 leading-snug">
                            <span className="font-medium text-slate-800">What this means:</span>{' '}
                            {explainUnitCost(activeRev.dfm)}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Discovered Disciplines & Universal Classification Card */}
                    {detail.project.classification && (
                      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Layers className="w-4 h-4 text-sky-600" />
                            <h3 className="text-sm font-semibold text-slate-900">
                              Universal Multidisciplinary Classification &amp; Active Capabilities
                            </h3>
                          </div>
                          <span className="font-mono text-xs text-slate-500">
                            Category: {detail.project.classification.project_category} · Safety Critical:{' '}
                            {detail.project.classification.is_safety_critical ? 'YES' : 'NO'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700">{detail.project.classification.summary_interpretation}</p>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                          {detail.project.classification.discovered_disciplines.map((d) => (
                            <div key={d.id} className="border border-slate-200 rounded p-3 space-y-1">
                              <div className="font-semibold text-slate-900">
                                {d.name} <span className="font-mono text-[11px] text-sky-700">({d.role_in_project})</span>
                              </div>
                              <div className="text-[11px] text-slate-600">{d.rationale}</div>
                            </div>
                          ))}
                        </div>
                        {detail.project.classification.missing_information.length > 0 && (() => {
                          const items = detail.project.classification.missing_information;
                          const resolvedCount = items.filter((i) => i.resolved).length;
                          const allResolved = resolvedCount === items.length;
                          return (
                            <div
                              className={`border rounded-lg p-4 text-xs space-y-3 ${
                                allResolved ? 'bg-emerald-50/50 border-emerald-200' : 'bg-amber-50/70 border-amber-200'
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className={`font-semibold ${allResolved ? 'text-emerald-950' : 'text-amber-950'}`}>
                                  Missing Information &amp; Preliminary Assumptions Register
                                </div>
                                <span
                                  className={`font-mono text-[11px] tabular-nums ${
                                    allResolved ? 'text-emerald-700' : 'text-amber-800'
                                  }`}
                                >
                                  {resolvedCount}/{items.length} Confirmed
                                </span>
                              </div>
                              <div className="space-y-2.5">
                                {items.map((m) => {
                                  const isBatchFinish = m.id === 'miss-3' || /batch volume|surface finish/i.test(m.parameter);
                                  const isEditing = !m.resolved || editingMissingId === m.id;
                                  const isBusy = resolvingItemId === m.id;
                                  return (
                                    <div
                                      key={m.id}
                                      className="bg-white border border-slate-200 rounded p-3 space-y-2"
                                    >
                                      <div className="flex flex-wrap items-start justify-between gap-2">
                                        <div className="space-y-0.5">
                                          <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                                            {m.resolved && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                                            <span>{m.parameter}</span>
                                            <span className="font-mono font-normal text-[11px] text-slate-500">
                                              ({m.severity} · {m.discipline})
                                            </span>
                                          </div>
                                          <div className="text-slate-600">{m.question}</div>
                                          <div className="text-[11px] text-slate-500">
                                            Default: <em>{m.preliminary_assumption}</em>
                                          </div>
                                        </div>
                                        {m.resolved && editingMissingId !== m.id && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (!currentUser) {
                                                setAuthModalOpen(true);
                                                return;
                                              }
                                              setEditingMissingId(m.id);
                                            }}
                                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded hover:bg-slate-50"
                                          >
                                            <Pencil className="w-3 h-3" />
                                            Edit
                                          </button>
                                        )}
                                      </div>

                                      {m.resolved && !isEditing && (
                                        <div className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2.5 py-1.5 font-mono">
                                          Confirmed: {m.resolved_value}
                                          {m.resolved_by ? ` · by ${m.resolved_by}` : ''}
                                        </div>
                                      )}

                                      {isEditing && (
                                        <div className="pt-1 flex flex-wrap items-end gap-2">
                                          {isBatchFinish ? (
                                            <>
                                              <label className="flex flex-col gap-1">
                                                <span className="text-[11px] font-medium text-slate-700">
                                                  Annual Volume (units/yr)
                                                </span>
                                                <input
                                                  type="number"
                                                  min={1}
                                                  max={1000000}
                                                  value={batchQty}
                                                  onChange={(e) => setBatchQty(Math.max(1, Number(e.target.value) || 1))}
                                                  className="w-32 px-2 py-1.5 border border-slate-300 rounded font-mono text-xs tabular-nums text-slate-900 bg-white focus:outline-none focus:border-sky-500"
                                                />
                                              </label>
                                              <label className="flex flex-col gap-1">
                                                <span className="text-[11px] font-medium text-slate-700">
                                                  Tolerance &amp; Surface Finish
                                                </span>
                                                <select
                                                  value={finishOption}
                                                  onChange={(e) => setFinishOption(e.target.value)}
                                                  className="px-2 py-1.5 border border-slate-300 rounded text-xs text-slate-900 bg-white focus:outline-none focus:border-sky-500"
                                                >
                                                  <option value="ISO 2768-mK (Ra 3.2 µm)">
                                                    ISO 2768-mK (Ra 3.2 µm — Standard Batch)
                                                  </option>
                                                  <option value="ISO 2768-fH (Ra 0.8 µm — Precision CNC)">
                                                    ISO 2768-fH (Ra 0.8 µm — Precision CNC)
                                                  </option>
                                                  <option value="ISO 2768-cL (Ra 6.3 µm — As-Cast / Rough)">
                                                    ISO 2768-cL (Ra 6.3 µm — As-Cast / Rough)
                                                  </option>
                                                </select>
                                              </label>
                                            </>
                                          ) : (
                                            <label className="flex-1 min-w-[200px] flex flex-col gap-1">
                                              <span className="text-[11px] font-medium text-slate-700">
                                                Engineering Value / Specification
                                              </span>
                                              <input
                                                type="text"
                                                placeholder={m.preliminary_assumption}
                                                value={customAnswers[m.id] ?? m.resolved_value ?? ''}
                                                onChange={(e) =>
                                                  setCustomAnswers((prev) => ({ ...prev, [m.id]: e.target.value }))
                                                }
                                                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs text-slate-900 bg-white focus:outline-none focus:border-sky-500"
                                              />
                                            </label>
                                          )}

                                          <div className="flex items-center gap-2">
                                            <button
                                              type="button"
                                              disabled={isBusy || actionBusy}
                                              onClick={() => handleResolveMissingInfo(m, 'confirm')}
                                              className="px-3 py-1.5 bg-sky-600 text-white rounded text-xs font-medium hover:bg-sky-700 disabled:opacity-50"
                                            >
                                              {isBusy
                                                ? 'Recalculating…'
                                                : currentUser && !canEdit
                                                  ? 'Read-Only Role'
                                                  : 'Confirm & Recalculate'}
                                            </button>
                                            <button
                                              type="button"
                                              disabled={isBusy || actionBusy}
                                              onClick={() => handleResolveMissingInfo(m, 'default')}
                                              className="px-2.5 py-1.5 border border-slate-300 bg-white text-slate-700 rounded text-xs font-medium hover:bg-slate-50 disabled:opacity-50"
                                            >
                                              Accept Default
                                            </button>
                                            {m.resolved && (
                                              <button
                                                type="button"
                                                onClick={() => setEditingMissingId(null)}
                                                className="px-2 py-1.5 text-xs text-slate-500 hover:text-slate-800"
                                              >
                                                Cancel
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    {/* Design Alternatives & Trade-Off Comparison */}
                    <DesignAlternativesPanel
                      projectId={detail.project.id}
                      canEdit={canEdit}
                      onApplied={async () => {
                        await queryClient.invalidateQueries({ queryKey: ['project', detail.project.id] });
                        await queryClient.invalidateQueries({ queryKey: ['projects'] });
                        await queryClient.invalidateQueries({ queryKey: ['design-history', detail.project.id] });
                      }}
                    />

                    {/* Requirements Traceability Matrix */}
                    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                      <div className="p-4 border-b border-slate-200 flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-slate-900">Structured Engineering Requirements</h3>
                        <span className="font-mono text-xs text-slate-500">{detail.requirements.length} Requirements</span>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                              <th className="py-2.5 px-4">Code</th>
                              <th className="py-2.5 px-4">Category</th>
                              <th className="py-2.5 px-4">Requirement</th>
                              <th className="py-2.5 px-4">Target</th>
                              <th className="py-2.5 px-4">Verification Method</th>
                              <th className="py-2.5 px-4">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {detail.requirements.map((req) => (
                              <tr key={req.id}>
                                <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">{req.code}</td>
                                <td className="py-2.5 px-4 text-slate-700">{req.category}</td>
                                <td className="py-2.5 px-4 font-medium text-slate-900">{req.title}</td>
                                <td className="py-2.5 px-4 font-mono tabular-nums">
                                  {req.target_value} {req.unit} ({req.tolerance})
                                </td>
                                <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600">
                                  {req.verification_method.replace(/_/g, ' ')}
                                </td>
                                <td className="py-2.5 px-4">
                                  <StatusText status={req.status} />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === 'diagrams' && (
                  <SystematicDiagramStudio
                    projectId={detail.project.id}
                    projectTitle={detail.project.title}
                    revision={activeRev}
                    materials={materialsQuery.data ?? []}
                    historyEvents={historyQuery.data?.events ?? []}
                    canEdit={canEdit}
                    isBusy={actionBusy}
                    onRegenerate={handleRegenerate}
                    onMutated={async () => {
                      await queryClient.invalidateQueries({ queryKey: ['project', detail.project.id] });
                      await queryClient.invalidateQueries({ queryKey: ['design-history', detail.project.id] });
                      await queryClient.invalidateQueries({ queryKey: ['diagram', detail.project.id] });
                    }}
                    onOpen3DWorkspace={() => setActiveTab('cad')}
                  />
                )}

                {activeTab === 'cad' && (
                  <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-4 h-full min-h-[600px]">
                    <CADViewport3D
                      cad={activeRev.cad_spec}
                      simulations={activeRev.simulations}
                      interference={activeRev.interference}
                      playbackActive={playbackActive}
                      playbackStepIndex={playbackStepIndex}
                      historyEvents={historyQuery.data?.events ?? []}
                      selectedOperationId={selectedOperationId}
                    />
                    <div className="flex flex-col gap-3 min-h-0">
                      <div className="flex items-center justify-between gap-2 shrink-0">
                        <div className="flex-1 grid grid-cols-3 bg-slate-200/70 p-1 rounded-md text-xs font-medium">
                          <button
                            type="button"
                            onClick={() => setCadSideMode('assembly')}
                            className={`py-1.5 px-2 rounded transition-colors whitespace-nowrap ${
                              cadSideMode === 'assembly' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Assembly
                          </button>
                          <button
                            type="button"
                            onClick={() => setCadSideMode('history')}
                            className={`py-1.5 px-2 rounded transition-colors whitespace-nowrap ${
                              cadSideMode === 'history' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            History Playback
                          </button>
                          <button
                            type="button"
                            onClick={() => setCadSideMode('sketch')}
                            className={`py-1.5 px-2 rounded transition-colors whitespace-nowrap ${
                              cadSideMode === 'sketch' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            2D Sketch
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('diagrams')}
                          className="px-2.5 py-1.5 border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 rounded text-xs font-medium whitespace-nowrap shrink-0"
                        >
                          Diagram
                        </button>
                      </div>

                      <div className="flex-1 min-h-0 overflow-y-auto">
                        {cadSideMode === 'assembly' && (
                          <AssemblyAndParametersPanel
                            cad={activeRev.cad_spec}
                            interference={activeRev.interference}
                            materials={materialsQuery.data ?? []}
                            onRegenerate={handleRegenerate}
                            onOptimize={handleOptimize}
                            isBusy={actionBusy}
                            canEdit={canEdit}
                          />
                        )}
                        {cadSideMode === 'history' && (
                          <DesignHistoryPlaybackPanel
                            projectId={detail.project.id}
                            history={historyQuery.data}
                            isLoading={historyQuery.isLoading}
                            canEdit={canEdit}
                            selectedOperationId={selectedOperationId}
                            onSelectOperationId={setSelectedOperationId}
                            onHistoryMutated={async () => {
                              await queryClient.invalidateQueries({ queryKey: ['project', detail.project.id] });
                              await queryClient.invalidateQueries({ queryKey: ['design-history', detail.project.id] });
                              await queryClient.invalidateQueries({ queryKey: ['diagram', detail.project.id] });
                            }}
                          />
                        )}
                        {cadSideMode === 'sketch' && (
                          <Sketch2DAndFeatureStudio
                            projectId={detail.project.id}
                            components={activeRev.cad_spec.components}
                            canEdit={canEdit}
                            onMutated={async () => {
                              await queryClient.invalidateQueries({ queryKey: ['project', detail.project.id] });
                              await queryClient.invalidateQueries({ queryKey: ['design-history', detail.project.id] });
                              await queryClient.invalidateQueries({ queryKey: ['diagram', detail.project.id] });
                            }}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === 'calculations' && (
                  <CalculationsPanel
                    calculations={activeRev.calculations}
                    optimizationLog={activeRev.optimization_log}
                    aiRecommendations={activeRev.ai_recommendations}
                  />
                )}

                {activeTab === 'simulations' && <SimulationsPanel simulations={activeRev.simulations} />}

                {activeTab === 'bim' && (
                  <BIMCoordinationPanel
                    projectId={detail.project.id}
                    bimData={activeRev.bim_data}
                    interference={activeRev.interference}
                  />
                )}

                {activeTab === 'manufacturing' && (
                  <ManufacturingPanel projectId={detail.project.id} revision={activeRev} />
                )}

                {activeTab === 'research' && (
                  <InternetResearchPanel
                    projectId={detail.project.id}
                    defaultTopic={`${detail.project.title}: ${detail.project.description}`}
                    latestResearch={detail.latestResearch ?? activeRev.research_report ?? null}
                    history={detail.researchHistory ?? []}
                    canEdit={canEdit}
                  />
                )}

                {(activeTab === 'standards' || activeTab === 'revisions') && (
                  <StandardsAndRevisionsPanel
                    mode={activeTab}
                    projectId={detail.project.id}
                    activeRevision={activeRev}
                    revisions={detail.revisions}
                    auditLogs={detail.auditLogs}
                    comments={detail.comments}
                    tasks={detail.tasks}
                    approvalStatus={detail.project.approval_status}
                    approvedBy={detail.project.approved_by}
                    approvedAt={detail.project.approved_at}
                    userRole={currentUser?.role ?? null}
                    onReviewSubmit={handleReviewSubmit}
                    onRestoreRevision={handleRestoreRevision}
                  />
                )}

                {activeTab === 'assistant' && (
                  <EngineeringAssistantPanel
                    projectId={detail.project.id}
                    documents={detail.documents}
                    onDocumentsUpdated={() => queryClient.invalidateQueries({ queryKey: ['project', detail.project.id] })}
                  />
                )}

                {activeTab === 'plugins' && <AdminPanel mode="plugins" />}

                {activeTab === 'admin' && <AdminPanel mode="admin" />}
              </div>
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center p-12 text-sm text-slate-500">
              {projectsQuery.isLoading ? 'Loading engineering workspace...' : 'Select or create an engineering project to begin.'}
            </div>
          )}
        </main>
      </div>

      <AuthModal />
      <NewProjectModal
        onProjectCreated={(newId) => {
          queryClient.invalidateQueries({ queryKey: ['projects'] });
          setSelectedProjectId(newId);
          setActiveTab('overview');
        }}
      />
    </div>
  );
}
