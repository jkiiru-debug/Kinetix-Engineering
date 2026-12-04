import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckSquare, GitCompare, MessageSquare, RotateCcw, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import type {
  ApprovalStatus,
  AuditLogEntry,
  ProjectComment,
  ProjectTask,
  RevisionRecord,
  UserRole,
} from '../types/engineering';
import { ProvenanceTag, StatusText } from './ProvenanceBadge';

interface StandardsAndRevisionsPanelProps {
  mode: 'standards' | 'revisions';
  projectId: string;
  activeRevision: RevisionRecord;
  revisions: RevisionRecord[];
  auditLogs: AuditLogEntry[];
  comments?: ProjectComment[];
  tasks?: ProjectTask[];
  approvalStatus: ApprovalStatus;
  approvedBy: string | null;
  approvedAt: string | null;
  userRole: UserRole | null;
  onReviewSubmit: (decision: 'independent_review' | 'approved_for_production' | 'rejected', notes: string) => Promise<void>;
  onRestoreRevision: (revNum: number) => Promise<void>;
}

export function StandardsAndRevisionsPanel({
  mode,
  projectId,
  activeRevision,
  revisions,
  auditLogs,
  comments = [],
  tasks = [],
  approvalStatus,
  approvedBy,
  approvedAt,
  userRole,
  onReviewSubmit,
  onRestoreRevision,
}: StandardsAndRevisionsPanelProps) {
  const queryClient = useQueryClient();
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Revision diff state
  const [revA, setRevA] = useState<number>(revisions[1]?.revision_number ?? activeRevision.revision_number);
  const [revB, setRevB] = useState<number>(activeRevision.revision_number);

  // Comments & Tasks state
  const [commentBody, setCommentBody] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDisc, setTaskDisc] = useState('Structural');
  const [taskPriority, setTaskPriority] = useState<'critical' | 'high' | 'standard'>('high');

  const canReview = userRole === 'admin' || userRole === 'principal_engineer' || userRole === 'reviewer';
  const canApproveProduction = userRole === 'admin' || userRole === 'principal_engineer';
  const canRestore = userRole === 'admin' || userRole === 'principal_engineer' || userRole === 'mechanical_engineer';

  const compareQuery = useQuery({
    queryKey: ['rev-compare', projectId, revA, revB],
    queryFn: () => api.compareRevisions(projectId, revA, revB),
    enabled: mode === 'revisions' && revisions.length >= 2,
  });

  const handleDecision = async (decision: 'independent_review' | 'approved_for_production' | 'rejected') => {
    if (notes.trim().length < 4) {
      setError('Please enter engineering review justification notes (4+ characters).');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await onReviewSubmit(decision, notes.trim());
      setNotes('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Review submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddComment = async () => {
    if (commentBody.trim().length < 2) return;
    await api.addComment(projectId, activeRevision.revision_number, commentBody.trim());
    setCommentBody('');
    queryClient.invalidateQueries({ queryKey: ['project', projectId] });
  };

  const handleAddTask = async () => {
    if (taskTitle.trim().length < 3) return;
    await api.addTask(projectId, taskTitle.trim(), taskDisc, 'team@kinetix.local', taskPriority);
    setTaskTitle('');
    queryClient.invalidateQueries({ queryKey: ['project', projectId] });
  };

  const handleTaskStatus = async (taskId: string, status: 'open' | 'in_progress' | 'done') => {
    await api.updateTaskStatus(projectId, taskId, status);
    queryClient.invalidateQueries({ queryKey: ['project', projectId] });
  };

  if (mode === 'standards') {
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Standards &amp; Regulatory Compliance Matrix</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Quantitative evaluation of deterministic calculations and numerical simulations against applicable engineering standards with transparent verification tiers.
              </p>
            </div>
            <ProvenanceTag provenance="standards_assessment" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                  <th className="py-2.5 px-4">Standard Code</th>
                  <th className="py-2.5 px-4">Title &amp; Clause</th>
                  <th className="py-2.5 px-4">Requirement</th>
                  <th className="py-2.5 px-4">Measured / Calculated Result</th>
                  <th className="py-2.5 px-4">Verification Tier</th>
                  <th className="py-2.5 px-4">Assessment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {activeRevision.standards_compliance.map((item, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {item.standard_code}
                      {item.edition && <div className="text-[10px] font-normal text-slate-500">Ed. {item.edition}</div>}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{item.title}</div>
                      <div className="text-[11px] text-slate-500">
                        {item.clause} {item.discipline ? `· ${item.discipline}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{item.requirement}</td>
                    <td className="py-3 px-4 font-mono text-slate-900">{item.actual_result}</td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600">
                      {(item.verification_tier ?? 'automated_check').replace(/_/g, ' ')}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusText status={item.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Human Engineering Review & Production Release Gate */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-200">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-slate-700" />
              <h3 className="text-sm font-semibold text-slate-900">Independent Engineering Review &amp; Production Release Gate</h3>
            </div>
            <div className="flex items-center gap-3">
              <StatusText status={approvalStatus} />
              {approvedBy && (
                <span className="text-xs font-mono text-slate-500">
                  Signed by {approvedBy} {approvedAt ? `· ${new Date(approvedAt).toLocaleDateString()}` : ''}
                </span>
              )}
            </div>
          </div>

          <p className="text-xs text-slate-600">
            Autonomous AI recommendations and numerical solvers cannot self-approve a design for manufacturing or construction. Formal release requires an Independent Review or Principal Engineer sign-off with zero unresolved calculation or interference failures.
          </p>

          {error && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2.5">{error}</div>}

          <div className="space-y-3">
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="Enter engineering review notes, verification observations, or release conditions..."
              disabled={!canReview || submitting}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded focus:outline-none focus:border-sky-600"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => handleDecision('independent_review')}
                disabled={!canReview || submitting}
                className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-45 text-white text-xs font-medium rounded"
              >
                Log Independent Review
              </button>
              <button
                onClick={() => handleDecision('approved_for_production')}
                disabled={!canApproveProduction || submitting}
                className="px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-xs font-medium rounded"
              >
                Approve for Production Release
              </button>
              <button
                onClick={() => handleDecision('rejected')}
                disabled={!canReview || submitting}
                className="px-3.5 py-2 bg-white border border-red-300 text-red-700 hover:bg-red-50 disabled:opacity-45 text-xs font-medium rounded"
              >
                Reject / Request Revision
              </button>
              {!canReview && (
                <span className="text-xs text-slate-500">
                  Sign in as Reviewer, Principal Engineer, or Admin to submit gate approvals.
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Side-by-Side Revision Comparison Diff */}
      {revisions.length >= 2 && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <GitCompare className="w-4 h-4 text-sky-600" />
              <h2 className="text-base font-semibold text-slate-900">Revision Comparison &amp; Impact Diff</h2>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono">
              <select
                value={revA}
                onChange={(e) => setRevA(Number(e.target.value))}
                className="px-2 py-1 border border-slate-300 rounded bg-white"
              >
                {revisions.map((r) => (
                  <option key={r.id} value={r.revision_number}>Rev {r.revision_number}</option>
                ))}
              </select>
              <span className="text-slate-400">vs</span>
              <select
                value={revB}
                onChange={(e) => setRevB(Number(e.target.value))}
                className="px-2 py-1 border border-slate-300 rounded bg-white"
              >
                {revisions.map((r) => (
                  <option key={r.id} value={r.revision_number}>Rev {r.revision_number}</option>
                ))}
              </select>
            </div>
          </div>

          {compareQuery.data && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="border border-slate-200 rounded p-3 space-y-2">
                <div className="font-semibold text-slate-800">Engineering KPI Deltas</div>
                <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                  <div>Mass: {compareQuery.data.metrics.mass_kg.revA} → {compareQuery.data.metrics.mass_kg.revB} kg ({compareQuery.data.metrics.mass_kg.delta >= 0 ? '+' : ''}{compareQuery.data.metrics.mass_kg.delta})</div>
                  <div>Min SF: {compareQuery.data.metrics.min_safety_factor.revA} → {compareQuery.data.metrics.min_safety_factor.revB} ({compareQuery.data.metrics.min_safety_factor.delta >= 0 ? '+' : ''}{compareQuery.data.metrics.min_safety_factor.delta})</div>
                  <div>FEA Peak: {compareQuery.data.metrics.fea_peak_mpa.revA} → {compareQuery.data.metrics.fea_peak_mpa.revB} MPa ({compareQuery.data.metrics.fea_peak_mpa.delta >= 0 ? '+' : ''}{compareQuery.data.metrics.fea_peak_mpa.delta})</div>
                  <div>Unit Cost: ${compareQuery.data.metrics.unit_cost_usd.revA} → ${compareQuery.data.metrics.unit_cost_usd.revB} ({compareQuery.data.metrics.unit_cost_usd.delta >= 0 ? '+' : ''}{compareQuery.data.metrics.unit_cost_usd.delta})</div>
                </div>
              </div>
              <div className="border border-slate-200 rounded p-3 space-y-1.5">
                <div className="font-semibold text-slate-800">Changed Parameters ({compareQuery.data.paramDiffs.length})</div>
                {compareQuery.data.paramDiffs.length === 0 ? (
                  <div className="text-slate-500">No parameter changes between selected revisions.</div>
                ) : (
                  <div className="max-h-24 overflow-y-auto space-y-1 font-mono text-[11px]">
                    {compareQuery.data.paramDiffs.map((d) => (
                      <div key={d.key} className="text-slate-700">
                        <span className="font-semibold">{d.key}:</span> {String(d.revA)} → {String(d.revB)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Parametric Revision History */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Parametric Revision History</h2>
          <div className="space-y-3">
            {revisions.map((rev) => {
              const isActive = rev.revision_number === activeRevision.revision_number;
              return (
                <div
                  key={rev.id}
                  className={`border rounded-md p-3.5 text-xs space-y-1.5 ${
                    isActive ? 'border-sky-300 bg-sky-50/40' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-slate-900">Revision {rev.revision_number}</span>
                      {isActive && <span className="font-mono text-[11px] text-sky-700">· Active</span>}
                      {rev.parent_revision && (
                        <span className="font-mono text-[11px] text-slate-400">from Rev {rev.parent_revision}</span>
                      )}
                    </div>
                    <StatusText status={rev.calculations.overall_status} />
                  </div>
                  <p className="text-slate-700">{rev.change_summary}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono text-slate-500">
                    <span>
                      Min SF: {rev.calculations.minimum_safety_factor}× · FEA Peak: {rev.simulations.structural_fea.max_von_mises_mpa} MPa · Mass: {rev.cad_spec.total_mass_kg} kg
                    </span>
                    {!isActive && canRestore && (
                      <button
                        onClick={() => onRestoreRevision(rev.revision_number)}
                        className="inline-flex items-center gap-1 text-sky-600 hover:text-sky-700 font-sans font-medium"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Restore as New Rev</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Traceability & Audit Trail */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Engineering Traceability &amp; Audit Log</h2>
          <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
            {auditLogs.map((log) => (
              <div key={log.id} className="border border-slate-200 rounded p-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-medium text-slate-900">{log.action}</span>
                  <ProvenanceTag provenance={log.provenance_type} />
                </div>
                <div className="text-[11px] text-slate-500 font-mono">
                  {log.user_email} · {new Date(log.created_at).toLocaleString()}
                </div>
                <div className="text-[11px] font-mono text-slate-600 break-all">
                  {JSON.stringify(log.details)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Collaboration: Engineering Review Comments & Discipline Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-sky-600" />
            <h3 className="text-sm font-semibold text-slate-900">Revision Review Comments ({comments.length})</h3>
          </div>
          {userRole && (
            <div className="flex gap-2">
              <input
                type="text"
                value={commentBody}
                onChange={(e) => setCommentBody(e.target.value)}
                placeholder={`Add comment on Rev ${activeRevision.revision_number}...`}
                className="flex-1 px-3 py-1.5 border border-slate-300 rounded text-xs"
              />
              <button
                type="button"
                onClick={handleAddComment}
                className="px-3 py-1.5 bg-slate-900 text-white rounded text-xs font-medium"
              >
                Post
              </button>
            </div>
          )}
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {comments.length === 0 ? (
              <div className="text-xs text-slate-500">No review comments logged yet.</div>
            ) : (
              comments.map((c) => (
                <div key={c.id} className="border border-slate-200 rounded p-2.5 text-xs space-y-1">
                  <div className="flex justify-between font-mono text-[11px] text-slate-500">
                    <span>{c.author_name} ({c.author_email})</span>
                    <span>Rev {c.revision_number}</span>
                  </div>
                  <p className="text-slate-800">{c.body}</p>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center gap-2">
            <CheckSquare className="w-4 h-4 text-sky-600" />
            <h3 className="text-sm font-semibold text-slate-900">Engineering Action Items ({tasks.length})</h3>
          </div>
          {canReview || canRestore ? (
            <div className="grid grid-cols-[1fr_110px_90px_auto] gap-2">
              <input
                type="text"
                value={taskTitle}
                onChange={(e) => setTaskTitle(e.target.value)}
                placeholder="Assign discipline engineering task..."
                className="px-2.5 py-1.5 border border-slate-300 rounded text-xs"
              />
              <input
                type="text"
                value={taskDisc}
                onChange={(e) => setTaskDisc(e.target.value)}
                className="px-2 py-1.5 border border-slate-300 rounded text-xs"
              />
              <select
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as 'critical' | 'high' | 'standard')}
                className="px-2 py-1.5 border border-slate-300 rounded bg-white text-xs"
              >
                <option value="critical">critical</option>
                <option value="high">high</option>
                <option value="standard">standard</option>
              </select>
              <button
                type="button"
                onClick={handleAddTask}
                className="px-3 py-1.5 bg-slate-900 text-white rounded text-xs font-medium"
              >
                Add
              </button>
            </div>
          ) : null}
          <div className="space-y-2 max-h-60 overflow-y-auto">
            {tasks.length === 0 ? (
              <div className="text-xs text-slate-500">No open engineering action items.</div>
            ) : (
              tasks.map((t) => (
                <div key={t.id} className="border border-slate-200 rounded p-2.5 text-xs flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-900">{t.title}</div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {t.discipline} · {t.priority} · {t.assignee_email}
                    </div>
                  </div>
                  <select
                    value={t.status}
                    onChange={(e) => handleTaskStatus(t.id, e.target.value as 'open' | 'in_progress' | 'done')}
                    className="px-2 py-1 border border-slate-300 rounded bg-white text-[11px] font-mono"
                  >
                    <option value="open">open</option>
                    <option value="in_progress">in_progress</option>
                    <option value="done">done</option>
                  </select>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
