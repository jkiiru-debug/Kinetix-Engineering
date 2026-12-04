import { Check, CircleDot, Lock, Sparkles } from 'lucide-react';
import type { WorkspaceTab } from '../store/useWorkspaceStore';
import type { ApprovalStatus, RevisionRecord } from '../types/engineering';

interface WorkflowTrackerBarProps {
  activeRevision: RevisionRecord | null;
  approvalStatus: ApprovalStatus;
  activeTab: WorkspaceTab;
  liveStep: string | null;
  liveProgress: number | null;
  onSelectStage: (tab: WorkspaceTab) => void;
  onCancelJob?: () => void;
}

export function WorkflowTrackerBar({
  activeRevision,
  approvalStatus,
  activeTab,
  liveStep,
  liveProgress,
  onSelectStage,
  onCancelJob,
}: WorkflowTrackerBarProps) {
  const stages: Array<{
    id: string;
    label: string;
    subtitle: string;
    targetTab: WorkspaceTab;
    matchTabs: WorkspaceTab[];
    done: boolean;
    warn?: boolean;
    locked?: boolean;
  }> = [
    {
      id: 'setup',
      label: '1. Setup & Specs',
      subtitle: 'Assumptions & Scope',
      targetTab: 'overview',
      matchTabs: ['overview', 'research', 'assistant'],
      done: Boolean(activeRevision),
    },
    {
      id: 'sketch',
      label: '2. Live Diagram & Measurements',
      subtitle: 'Live Drafting, 3D & Params',
      targetTab: 'diagrams',
      matchTabs: ['diagrams', 'cad'],
      done: Boolean(activeRevision?.cad_spec.validation.valid),
    },
    {
      id: 'calc',
      label: '3. Calculations & Checks',
      subtitle: 'Clashes & Safety Factor',
      targetTab: 'calculations',
      matchTabs: ['calculations', 'bim'],
      done:
        Boolean(activeRevision?.calculations) &&
        activeRevision?.calculations.overall_status !== 'fail' &&
        (activeRevision?.interference.collision_count ?? 0) === 0,
      warn:
        activeRevision?.calculations.overall_status === 'fail' ||
        (activeRevision?.interference.collision_count ?? 0) > 0,
    },
    {
      id: 'sim',
      label: '4. Simulation & Alternatives',
      subtitle: 'FEA / Modal / Thermal',
      targetTab: 'simulations',
      matchTabs: ['simulations'],
      done: activeRevision?.simulations.structural_fea.status !== 'fail',
      warn: activeRevision?.simulations.structural_fea.status === 'fail',
    },
    {
      id: 'mfg',
      label: '5. Manufacturing & Standards',
      subtitle: 'DFM, BOM & Codes',
      targetTab: 'manufacturing',
      matchTabs: ['manufacturing', 'standards'],
      done: Boolean(activeRevision?.bom.length) && Boolean(activeRevision?.standards_compliance.length),
    },
    {
      id: 'export',
      label: '6. Export & Revision',
      subtitle: 'Sign-Off & CAD Files',
      targetTab: 'revisions',
      matchTabs: ['revisions', 'plugins', 'admin'],
      done: approvalStatus === 'approved_for_production',
      locked: approvalStatus !== 'approved_for_production',
    },
  ];

  return (
    <div className="bg-white border-b border-slate-200 px-6 py-2">
      {liveStep && liveProgress !== null && liveProgress < 100 && (
        <div className="mb-2 flex items-center justify-between gap-4 text-xs bg-sky-50 border border-sky-200 rounded px-3 py-1.5 text-sky-900">
          <div className="flex items-center gap-2 font-medium">
            <Sparkles className="w-3.5 h-3.5 text-sky-600" />
            <span>Autonomous Pipeline: {liveStep}</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-32 h-1.5 bg-sky-200 rounded-full overflow-hidden">
              <div className="h-full bg-sky-600 transition-all duration-200" style={{ width: `${liveProgress}%` }} />
            </div>
            <span className="font-mono tabular-nums text-[11px]">{liveProgress}%</span>
            {onCancelJob && (
              <button
                type="button"
                onClick={onCancelJob}
                className="px-2 py-0.5 border border-sky-300 bg-white hover:bg-sky-100 rounded text-[11px] font-medium"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 overflow-x-auto">
        {stages.map((st, idx) => {
          const isCurrent = st.matchTabs.includes(activeTab);
          return (
            <div key={st.id} className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onSelectStage(st.targetTab)}
                className={`flex items-center gap-2 px-2.5 py-1.5 rounded-md transition-colors text-left ${
                  isCurrent
                    ? 'bg-sky-50 border border-sky-200'
                    : 'hover:bg-slate-50 border border-transparent'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] border shrink-0 ${
                    st.warn
                      ? 'border-red-300 bg-red-50 text-red-700'
                      : st.done
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                        : st.locked
                          ? 'border-slate-200 bg-slate-50 text-slate-400'
                          : 'border-sky-300 bg-sky-50 text-sky-700'
                  }`}
                >
                  {st.done ? <Check className="w-3 h-3" /> : st.locked ? <Lock className="w-2.5 h-2.5" /> : <CircleDot className="w-3 h-3" />}
                </span>
                <div>
                  <div className={`text-xs font-medium whitespace-nowrap ${isCurrent ? 'text-sky-900' : 'text-slate-800'}`}>
                    {st.label}
                  </div>
                  <div className="text-[10px] font-mono text-slate-500 whitespace-nowrap">{st.subtitle}</div>
                </div>
              </button>
              {idx < stages.length - 1 && <div className="w-4 h-px bg-slate-200 shrink-0" />}
            </div>
          );
        })}
      </div>
    </div>
  );
}
