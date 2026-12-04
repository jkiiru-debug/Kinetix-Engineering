import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Cpu,
  Edit3,
  GitBranch,
  History,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Square,
} from 'lucide-react';
import { api } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type {
  DesignHistoryEvent,
  DesignHistoryResponse,
  DesignOperationNarration,
  HistoryTreeCategory,
} from '../types/engineering';

interface DesignHistoryPlaybackPanelProps {
  projectId: string;
  history: DesignHistoryResponse | undefined;
  isLoading: boolean;
  canEdit: boolean;
  selectedOperationId: string | null;
  onSelectOperationId: (opId: string | null) => void;
  onHistoryMutated: () => Promise<void>;
}

const SPEED_OPTIONS = [0.25, 0.5, 1, 2, 4, 8, 16];

const CATEGORY_TABS: Array<{ id: 'all' | HistoryTreeCategory; label: string }> = [
  { id: 'all', label: 'All Steps' },
  { id: 'sketch', label: 'Sketches' },
  { id: 'feature', label: 'Features' },
  { id: 'body', label: 'Bodies' },
  { id: 'component', label: 'Components' },
  { id: 'assembly', label: 'Assembly' },
  { id: 'material', label: 'Materials' },
  { id: 'constraint', label: 'Constraints' },
  { id: 'reference', label: 'Reference' },
  { id: 'simulation', label: 'Simulation' },
  { id: 'manufacturing', label: 'Mfg' },
];

export function DesignHistoryPlaybackPanel({
  projectId,
  history,
  isLoading,
  canEdit,
  selectedOperationId,
  onSelectOperationId,
  onHistoryMutated,
}: DesignHistoryPlaybackPanelProps) {
  const playbackActive = useWorkspaceStore((s) => s.playbackActive);
  const playbackStepIndex = useWorkspaceStore((s) => s.playbackStepIndex);
  const playbackPlaying = useWorkspaceStore((s) => s.playbackPlaying);
  const playbackSpeed = useWorkspaceStore((s) => s.playbackSpeed);

  const setPlaybackActive = useWorkspaceStore((s) => s.setPlaybackActive);
  const setPlaybackStepIndex = useWorkspaceStore((s) => s.setPlaybackStepIndex);
  const setPlaybackPlaying = useWorkspaceStore((s) => s.setPlaybackPlaying);
  const setPlaybackSpeed = useWorkspaceStore((s) => s.setPlaybackSpeed);

  const [categoryFilter, setCategoryFilter] = useState<'all' | HistoryTreeCategory>('all');
  const [editingOpId, setEditingOpId] = useState<string | null>(null);
  const [editParamValues, setEditParamValues] = useState<Record<string, string>>({});
  const [mutationBusy, setMutationBusy] = useState(false);
  const [mutationMessage, setMutationMessage] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [freshNarration, setFreshNarration] = useState<{ opId: string; data: DesignOperationNarration } | null>(null);
  const [narrateBusy, setNarrateBusy] = useState(false);
  const [boundariesOpen, setBoundariesOpen] = useState(false);

  const events = history?.events ?? [];
  const totalSteps = events.length;

  // Automatic playback timer
  useEffect(() => {
    if (!playbackActive || !playbackPlaying || totalSteps === 0) return;
    const intervalMs = Math.max(150, Math.round(1200 / playbackSpeed));
    const timer = window.setInterval(() => {
      const current = useWorkspaceStore.getState().playbackStepIndex;
      if (current >= totalSteps) {
        useWorkspaceStore.getState().setPlaybackPlaying(false);
      } else {
        useWorkspaceStore.getState().setPlaybackStepIndex(current + 1);
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [playbackActive, playbackPlaying, playbackSpeed, totalSteps]);

  const activeEvent: DesignHistoryEvent | null = useMemo(() => {
    if (events.length === 0) return null;
    if (playbackActive && playbackStepIndex > 0) {
      return events.find((e) => e.sequence_index === playbackStepIndex) ?? null;
    }
    if (selectedOperationId) {
      return events.find((e) => e.operation_id === selectedOperationId) ?? events[events.length - 1];
    }
    return events[events.length - 1];
  }, [events, playbackActive, playbackStepIndex, selectedOperationId]);

  const visibleEvents = useMemo(() => {
    if (categoryFilter === 'all') return events;
    return events.filter((e) => e.category === categoryFilter);
  }, [events, categoryFilter]);

  // Upstream parents and downstream dependents of activeEvent
  const { upstreamSet, downstreamSet } = useMemo(() => {
    const up = new Set<string>();
    const down = new Set<string>();
    if (!activeEvent) return { upstreamSet: up, downstreamSet: down };
    for (const p of activeEvent.parent_operations) up.add(p);
    for (const ev of events) {
      if (ev.parent_operations.includes(activeEvent.operation_id)) {
        down.add(ev.operation_id);
      }
    }
    return { upstreamSet: up, downstreamSet: down };
  }, [activeEvent, events]);

  const handlePlayToggle = () => {
    if (!playbackActive) {
      setPlaybackActive(true);
      if (playbackStepIndex === 0 || playbackStepIndex >= totalSteps) {
        setPlaybackStepIndex(1);
      }
      setPlaybackPlaying(true);
    } else {
      if (!playbackPlaying && playbackStepIndex >= totalSteps) {
        setPlaybackStepIndex(1);
      }
      setPlaybackPlaying(!playbackPlaying);
    }
  };

  const handleStop = () => {
    setPlaybackPlaying(false);
    setPlaybackActive(false);
    setPlaybackStepIndex(totalSteps);
  };

  const handleRestart = () => {
    setPlaybackActive(true);
    setPlaybackStepIndex(0);
    setPlaybackPlaying(true);
  };

  const handleStepClick = (ev: DesignHistoryEvent) => {
    onSelectOperationId(ev.operation_id);
    setPlaybackActive(true);
    setPlaybackPlaying(false);
    setPlaybackStepIndex(ev.sequence_index);
  };

  const startEditOperation = (ev: DesignHistoryEvent) => {
    const initial: Record<string, string> = {};
    for (const [k, v] of Object.entries(ev.parameters)) {
      initial[k] = String(v);
    }
    setEditParamValues(initial);
    setEditingOpId(ev.operation_id);
    setMutationMessage(null);
  };

  const submitOperationEdit = async (ev: DesignHistoryEvent) => {
    setMutationBusy(true);
    setMutationMessage(null);
    try {
      const coerced: Record<string, number | string | boolean> = {};
      for (const [k, raw] of Object.entries(editParamValues)) {
        const origVal = ev.parameters[k];
        if (typeof origVal === 'number') {
          const n = Number(raw);
          coerced[k] = Number.isFinite(n) ? n : origVal;
        } else if (typeof origVal === 'boolean') {
          coerced[k] = raw === 'true';
        } else {
          coerced[k] = raw;
        }
      }
      const res = await api.editDesignOperation(projectId, ev.operation_id, coerced);
      setEditingOpId(null);
      await onHistoryMutated();
      if (res.failedOpIds.length > 0) {
        setMutationMessage({
          tone: 'error',
          text: `Detected ${res.failedOpIds.length} failed downstream feature(s) in Rev ${res.history.revision_number}. Review highlighted operation or roll back.`,
        });
      } else {
        setMutationMessage({
          tone: 'info',
          text: `Updated step #${ev.sequence_index} and recomputed ${res.affectedOpIds.length} dependent operation(s) into Rev ${res.history.revision_number}.`,
        });
      }
    } catch (err) {
      setMutationMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to update historical operation.',
      });
    } finally {
      setMutationBusy(false);
    }
  };

  const handleRollback = async (seqIdx: number) => {
    setMutationBusy(true);
    setMutationMessage(null);
    try {
      const res = await api.rollbackDesignHistory(projectId, seqIdx);
      await onHistoryMutated();
      setPlaybackActive(false);
      setMutationMessage({
        tone: 'info',
        text: `Branched non-destructively to step #${seqIdx} as Rev ${res.history.revision_number} (prior revisions preserved).`,
      });
    } catch (err) {
      setMutationMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Rollback failed.',
      });
    } finally {
      setMutationBusy(false);
    }
  };

  const handleExplainOperation = async (ev: DesignHistoryEvent) => {
    setNarrateBusy(true);
    try {
      const res = await api.narrateOperation(projectId, ev.operation_id);
      setFreshNarration({ opId: ev.operation_id, data: res.narration });
    } catch {
      // Keep stored grounded narration
    } finally {
      setNarrateBusy(false);
    }
  };

  if (isLoading) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-4 text-xs text-slate-500">
        Loading event-sourced design history...
      </div>
    );
  }

  const displayedNarration =
    activeEvent && freshNarration?.opId === activeEvent.operation_id
      ? freshNarration.data
      : activeEvent?.narration ?? null;

  return (
    <div className="bg-white border border-slate-200 rounded-lg flex flex-col overflow-hidden text-xs">
      {/* Header & Origin Classification */}
      <div className="p-3.5 border-b border-slate-200 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-slate-900">
            <History className="w-4 h-4 text-sky-600 shrink-0" />
            <span>Design History &amp; 3D Playback</span>
          </div>
          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
            Rev {history?.revision_number ?? 1} · {totalSteps} ops
          </span>
        </div>

        <div
          className={`text-[11px] font-mono ${
            history?.history_origin === 'AI_RECONSTRUCTED_DESIGN_HISTORY'
              ? 'text-amber-700'
              : 'text-emerald-700'
          }`}
        >
          {history?.history_origin === 'AI_RECONSTRUCTED_DESIGN_HISTORY'
            ? 'ORIGIN: AI-RECONSTRUCTED DESIGN HISTORY (INFERRED FROM IMPORTED CAD)'
            : 'ORIGIN: ORIGINAL RECORDED DESIGN HISTORY (EVENT-SOURCED)'}
        </div>
      </div>

      {/* Playback Transport Bar & Scrubber */}
      <div className="p-3 bg-slate-50 border-b border-slate-200 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleRestart}
              title="Restart from empty reference workspace (Step 0)"
              className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaybackActive(true);
                setPlaybackPlaying(false);
                setPlaybackStepIndex(Math.max(0, playbackStepIndex - 1));
              }}
              title="Previous Step"
              className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handlePlayToggle}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-sky-600 hover:bg-sky-700 text-white font-medium whitespace-nowrap"
            >
              {playbackPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{playbackPlaying ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaybackActive(true);
                setPlaybackPlaying(false);
                setPlaybackStepIndex(Math.min(totalSteps, playbackStepIndex + 1));
              }}
              title="Next Step"
              className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleStop}
              title="Exit Playback & Show Full Assembly"
              className="p-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700"
            >
              <Square className="w-3.5 h-3.5" />
            </button>
          </div>

          <label className="flex items-center gap-1 text-[11px] font-mono text-slate-600">
            <span>Speed</span>
            <select
              value={playbackSpeed}
              onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
              className="px-1.5 py-1 border border-slate-300 rounded bg-white text-slate-900 font-mono text-[11px]"
            >
              {SPEED_OPTIONS.map((sp) => (
                <option key={sp} value={sp}>
                  {sp}×
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Timeline Scrubber */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-600 tabular-nums">
            <span>{playbackActive ? `Step ${playbackStepIndex} of ${totalSteps}` : 'Full Assembly Mode'}</span>
            <span>
              {activeEvent ? `${activeEvent.execution_duration_ms} ms · ${activeEvent.visual_treatment}` : '—'}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(1, totalSteps)}
            step={1}
            value={playbackActive ? playbackStepIndex : totalSteps}
            onChange={(e) => {
              setPlaybackActive(true);
              setPlaybackPlaying(false);
              setPlaybackStepIndex(Number(e.target.value));
            }}
            className="w-full accent-sky-600 cursor-pointer"
          />
        </div>
      </div>

      {mutationMessage && (
        <div
          className={`mx-3 mt-3 px-2.5 py-2 rounded border text-[11px] ${
            mutationMessage.tone === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-sky-50 border-sky-200 text-sky-900'
          }`}
        >
          {mutationMessage.text}
        </div>
      )}

      {/* Feature Tree Category Filter */}
      <div className="px-3 pt-2.5 pb-1.5 border-b border-slate-200 flex items-center gap-1 overflow-x-auto">
        {CATEGORY_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setCategoryFilter(tab.id)}
            className={`px-2 py-1 rounded text-[11px] whitespace-nowrap shrink-0 ${
              categoryFilter === tab.id
                ? 'bg-slate-900 text-white font-medium'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Feature Tree Event List */}
      <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
        {visibleEvents.map((ev) => {
          const isCurrent = playbackActive
            ? ev.sequence_index === playbackStepIndex
            : activeEvent?.operation_id === ev.operation_id;
          const isUpstream = upstreamSet.has(ev.operation_id);
          const isDownstream = downstreamSet.has(ev.operation_id);
          const isFailed = ev.status === 'failed';

          return (
            <div
              key={ev.operation_id}
              className={`p-2.5 transition-colors ${
                isCurrent
                  ? 'bg-sky-50/90'
                  : isFailed
                    ? 'bg-red-50/70'
                    : isUpstream
                      ? 'bg-amber-50/50'
                      : isDownstream
                        ? 'bg-emerald-50/40'
                        : 'hover:bg-slate-50'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => handleStepClick(ev)}
                  className="text-left flex-1 min-w-0 space-y-0.5"
                >
                  <div className="font-medium text-slate-900 flex items-center gap-1.5">
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                      #{String(ev.sequence_index).padStart(2, '0')}
                    </span>
                    {isFailed && <AlertTriangle className="w-3.5 h-3.5 text-red-600 shrink-0" />}
                    <span className="truncate">{ev.operation_label}</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 truncate">
                    {ev.category} · {ev.visual_treatment} · {ev.actor_type === 'ai_agent' ? 'AI' : 'User'}
                    {isUpstream ? ' · Parent' : ''}
                    {isDownstream ? ' · Dependent' : ''}
                  </div>
                </button>

                {canEdit && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => startEditOperation(ev)}
                      title="Edit operation parameters"
                      className="p-1 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-200/60"
                    >
                      <Edit3 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      disabled={mutationBusy}
                      onClick={() => handleRollback(ev.sequence_index)}
                      title={`Rollback non-destructively to step #${ev.sequence_index}`}
                      className="p-1 text-slate-500 hover:text-sky-700 rounded hover:bg-slate-200/60 disabled:opacity-40"
                    >
                      <GitBranch className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>

              {ev.error_info && (
                <div className="mt-1 text-[11px] text-red-700 font-mono">{ev.error_info}</div>
              )}

              {/* Inline Parameter Editor for Selected Historical Operation */}
              {editingOpId === ev.operation_id && (
                <div className="mt-2 p-2 bg-white border border-slate-300 rounded space-y-2">
                  <div className="text-[11px] font-semibold text-slate-800">
                    Edit Step #{ev.sequence_index} Parameters (Propagates to Dependents)
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {Object.entries(editParamValues).slice(0, 6).map(([k, val]) => (
                      <label key={k} className="flex flex-col gap-0.5">
                        <span className="text-[10px] font-mono text-slate-500 truncate">{k}</span>
                        <input
                          type="text"
                          value={val}
                          onChange={(e) => setEditParamValues((prev) => ({ ...prev, [k]: e.target.value }))}
                          className="px-1.5 py-1 border border-slate-300 rounded font-mono text-[11px] text-slate-900 bg-white"
                        />
                      </label>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={mutationBusy}
                      onClick={() => submitOperationEdit(ev)}
                      className="px-2.5 py-1 bg-sky-600 text-white rounded text-[11px] font-medium hover:bg-sky-700 disabled:opacity-50"
                    >
                      {mutationBusy ? 'Recomputing…' : 'Apply & Recompute'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingOpId(null)}
                      className="px-2 py-1 text-[11px] text-slate-600 hover:text-slate-900"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Grounded Design Narrator Panel */}
      {activeEvent && displayedNarration && (
        <div className="p-3.5 border-t border-slate-200 bg-slate-50/70 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900">
              <Cpu className="w-3.5 h-3.5 text-sky-600 shrink-0" />
              <span className="truncate">Narrator · Step #{activeEvent.sequence_index}</span>
            </div>
            <button
              type="button"
              disabled={narrateBusy}
              onClick={() => handleExplainOperation(activeEvent)}
              className="text-[11px] font-medium text-sky-700 hover:text-sky-900 underline whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {narrateBusy ? 'Analyzing…' : 'Deep AI Explain'}
            </button>
          </div>

          <div className="text-xs font-medium text-slate-900">{displayedNarration.operation_name}</div>
          <p className="text-[11px] text-slate-700 leading-relaxed">{displayedNarration.engineering_explanation}</p>

          <div className="text-[11px] text-slate-600 space-y-0.5">
            <div>
              <span className="font-semibold text-slate-800">Purpose:</span> {displayedNarration.purpose}
            </div>
            <div>
              <span className="font-semibold text-slate-800">Validation:</span> {activeEvent.validation_results}
            </div>
            {displayedNarration.relevant_formulas.length > 0 && (
              <div className="font-mono text-[10px] text-slate-500">
                Formulas: {displayedNarration.relevant_formulas.join(' · ')}
              </div>
            )}
            <div className="font-mono text-[10px] text-slate-500">
              Tool: {activeEvent.tool_used} · Actor: {activeEvent.actor}
            </div>
          </div>
        </div>
      )}

      {/* Kernel & Solver Capability Boundaries Disclosure */}
      {history?.kernel_boundaries && (
        <div className="border-t border-slate-200 px-3.5 py-2 bg-white">
          <button
            type="button"
            onClick={() => setBoundariesOpen((o) => !o)}
            className="w-full flex items-center justify-between text-[11px] font-medium text-slate-600 hover:text-slate-900"
          >
            <span>Architecture &amp; External Solver Boundaries</span>
            {boundariesOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
          {boundariesOpen && (
            <div className="mt-2 space-y-1 text-[10px] text-slate-600 leading-snug">
              <div><strong className="text-slate-800">Geometry Kernel:</strong> {history.kernel_boundaries.geometry_creation}</div>
              <div><strong className="text-slate-800">Visualization:</strong> {history.kernel_boundaries.geometry_visualization}</div>
              <div><strong className="text-slate-800">Parametric Features:</strong> {history.kernel_boundaries.parametric_feature_modeling}</div>
              <div><strong className="text-slate-800">Simulation:</strong> {history.kernel_boundaries.engineering_simulation}</div>
              <div><strong className="text-slate-800">Manufacturing Prep:</strong> {history.kernel_boundaries.manufacturing_toolpath_prep}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
