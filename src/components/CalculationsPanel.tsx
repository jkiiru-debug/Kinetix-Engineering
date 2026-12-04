import { useState } from 'react';
import { explainCalculationEntry, explainSafetyFactor } from '../lib/explainResults';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { CalculationSuite, OptimizationIteration } from '../types/engineering';
import { ProvenanceTag, StatusText } from './ProvenanceBadge';

interface CalculationsPanelProps {
  calculations: CalculationSuite;
  optimizationLog: OptimizationIteration[];
  aiRecommendations: Array<{ title: string; detail: string; confidence: string; provenance: 'ai_recommendation' }>;
}

export function CalculationsPanel({
  calculations,
  optimizationLog,
  aiRecommendations,
}: CalculationsPanelProps) {
  const unitSystem = useWorkspaceStore((s) => s.unitSystem);
  const [discFilter, setDiscFilter] = useState<string>('all');

  const disciplines = Array.from(
    new Set(calculations.entries.map((e) => e.discipline || e.module))
  );

  const filteredEntries =
    discFilter === 'all'
      ? calculations.entries
      : calculations.entries.filter((e) => (e.discipline || e.module) === discFilter);

  return (
    <div className="space-y-6">
      {/* Deterministic Summary Header */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-base font-semibold text-slate-900">Deterministic Engineering Calculations</h2>
              <ProvenanceTag provenance="deterministic_calculation" />
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Executed via closed-form analytical solvers ({calculations.domain_type.replace(/_/g, ' ')}) · Display Units:{' '}
              <span className="font-mono text-slate-800">{unitSystem}</span>
            </p>
          </div>
          <div className="flex items-center gap-6">
            <div>
              <div className="text-[11px] text-slate-500">Minimum Safety Factor</div>
              <div className="font-mono text-lg font-semibold tabular-nums text-slate-900">
                {calculations.minimum_safety_factor}×
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">Overall Verification</div>
              <StatusText status={calculations.overall_status} />
            </div>
          </div>
        </div>

        {/* Plain-Language Summary Takeaway */}
        <div className="mt-4 bg-slate-50 border border-slate-200 rounded p-3 text-xs text-slate-700">
          <span className="font-semibold text-slate-900">What this means: </span>
          {explainSafetyFactor(calculations.minimum_safety_factor)}
        </div>

        {/* Summary Key Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4 pt-4">
          {Object.entries(calculations.summary_metrics).map(([k, v]) => (
            <div key={k} className="space-y-0.5">
              <div className="text-[11px] text-slate-500 capitalize">{k.replace(/_/g, ' ')}</div>
              <div className="font-mono text-sm font-medium text-slate-900 tabular-nums truncate">{String(v)}</div>
            </div>
          ))}
        </div>

        {calculations.critical_failure_reasons.length > 0 && (
          <div className="mt-4 bg-red-50 border border-red-200 rounded p-3 text-xs text-red-900 space-y-1">
            <div className="font-semibold">Identified Engineering Failures</div>
            {calculations.critical_failure_reasons.map((r, i) => (
              <div key={i} className="font-mono">• {r}</div>
            ))}
          </div>
        )}

        {calculations.uncertainty_notes && calculations.uncertainty_notes.length > 0 && (
          <div className="mt-4 bg-slate-50 border border-slate-200 rounded p-3 text-[11px] text-slate-600 space-y-1">
            <div className="font-semibold text-slate-800">Model Scope &amp; Uncertainty Notes</div>
            {calculations.uncertainty_notes.map((n, i) => (
              <div key={i}>• {n}</div>
            ))}
          </div>
        )}
      </div>

      {/* Discipline Filter + Calculations Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {disciplines.length > 1 && (
          <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500">Filter Discipline:</span>
            <button
              onClick={() => setDiscFilter('all')}
              className={`px-2.5 py-1 rounded ${discFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'}`}
            >
              All ({calculations.entries.length})
            </button>
            {disciplines.map((d) => (
              <button
                key={d}
                onClick={() => setDiscFilter(d)}
                className={`px-2.5 py-1 rounded ${discFilter === d ? 'bg-slate-900 text-white' : 'bg-white border border-slate-200 text-slate-700'}`}
              >
                {d}
              </button>
            ))}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                <th className="py-2.5 px-4">Discipline / Module</th>
                <th className="py-2.5 px-4">Calculation &amp; What This Means</th>
                <th className="py-2.5 px-4">Formula &amp; Inputs</th>
                <th className="py-2.5 px-4 text-right">Computed ({unitSystem})</th>
                <th className="py-2.5 px-4 text-right">Allowable</th>
                <th className="py-2.5 px-4 text-right">SF</th>
                <th className="py-2.5 px-4 text-right">Sens. (±10%)</th>
                <th className="py-2.5 px-4">Standard</th>
                <th className="py-2.5 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredEntries.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    <div className="font-medium text-slate-800">{row.module}</div>
                    {row.discipline && <div className="text-[11px] text-slate-500">{row.discipline}</div>}
                  </td>
                  <td className="py-2.5 px-4">
                    <div className="font-medium text-slate-900">{row.name}</div>
                    <div className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                      {explainCalculationEntry(row)}
                    </div>
                  </td>
                  <td className="py-2.5 px-4">
                    <div className="font-mono text-[11px] text-slate-700">{row.equation}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{row.inputs_summary}</div>
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                    {unitSystem === 'Imperial' && row.imperial_value
                      ? row.imperial_value
                      : `${row.value} ${row.unit}`}
                    {unitSystem === 'SI' && row.imperial_value && (
                      <div className="text-[10px] font-normal text-slate-400">{row.imperial_value}</div>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono text-slate-600 tabular-nums whitespace-nowrap">
                    {row.allowable !== null ? `${row.allowable} ${row.unit}` : '—'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono font-medium text-slate-900 tabular-nums">
                    {row.safety_factor !== null ? `${row.safety_factor}×` : '—'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono text-[11px] text-slate-500 tabular-nums">
                    {row.sensitivity_pct_per_10pct_change !== undefined
                      ? `${row.sensitivity_pct_per_10pct_change > 0 ? '+' : ''}${row.sensitivity_pct_per_10pct_change}%`
                      : '—'}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">{row.standard_ref}</td>
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    <StatusText status={row.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Closed-Loop Optimization Trace & AI Recommendations (explicitly separated!) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Autonomous Optimization Convergence Log</h3>
            <ProvenanceTag provenance="deterministic_calculation" />
          </div>
          {optimizationLog.length === 0 ? (
            <p className="text-xs text-slate-500">
              Current baseline parameters passed all deterministic criteria with zero optimization iterations required.
            </p>
          ) : (
            <div className="space-y-2.5">
              {optimizationLog.map((it) => (
                <div key={it.iteration} className="border border-slate-200 rounded p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-slate-900">
                      Iteration {it.iteration} · {it.parameter_changed}: {it.old_value} → {it.new_value}
                    </span>
                    <StatusText status={it.status} />
                  </div>
                  <div className="text-red-700 font-mono text-[11px]">Trigger: {it.trigger_failure}</div>
                  <div className="text-slate-600">{it.rationale}</div>
                  <div className="font-mono text-[11px] text-slate-500">
                    Resulting Min SF: {it.resulting_min_sf}×
                    {it.mass_kg ? ` · Mass: ${it.mass_kg} kg` : ''}
                    {it.objective ? ` · Obj: ${it.objective}` : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Advisory Design Recommendations</h3>
            <ProvenanceTag provenance="ai_recommendation" />
          </div>
          {aiRecommendations.length === 0 ? (
            <p className="text-xs text-slate-500">No AI advisory recommendations recorded for this revision.</p>
          ) : (
            <div className="space-y-2.5">
              {aiRecommendations.map((rec, i) => (
                <div key={i} className="border border-slate-200 rounded p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">{rec.title}</span>
                    <span className="font-mono text-[11px] text-indigo-700">Confidence: {rec.confidence}</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">{rec.detail}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
