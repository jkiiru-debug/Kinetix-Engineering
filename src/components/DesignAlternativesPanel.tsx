import { useState } from 'react';
import { Check, Layers, Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import type { DesignAlternative } from '../types/engineering';

interface DesignAlternativesPanelProps {
  projectId: string;
  canEdit: boolean;
  onApplied: () => Promise<void>;
}

export function DesignAlternativesPanel({
  projectId,
  canEdit,
  onApplied,
}: DesignAlternativesPanelProps) {
  const [alternatives, setAlternatives] = useState<DesignAlternative[]>([]);
  const [loading, setLoading] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [appliedBanner, setAppliedBanner] = useState<string | null>(null);

  const handleGenerate = async () => {
    setLoading(true);
    setError(null);
    setAppliedBanner(null);
    try {
      const res = await api.generateAlternatives(projectId);
      setAlternatives(res.alternatives);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to evaluate design alternatives.');
    } finally {
      setLoading(false);
    }
  };

  const handleApply = async (alt: DesignAlternative) => {
    if (!canEdit) return;
    setApplyingId(alt.id);
    setError(null);
    try {
      await api.applyAlternative(projectId, alt.name, alt.parameters);
      await onApplied();
      setAppliedBanner(`Applied "${alt.name}" as a new non-destructive revision.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply design alternative.');
    } finally {
      setApplyingId(null);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-sky-600" />
            <h3 className="text-sm font-semibold text-slate-900">
              Engineering Design Alternatives &amp; Trade-Off Exploration
            </h3>
          </div>
          <p className="text-xs text-slate-600 mt-0.5">
            Evaluate Balanced Industrial, Lightweight Mass-Optimized, and High-Volume DFM Cost alternatives using live deterministic calculations and parametric CAD sizing.
          </p>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={handleGenerate}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-md disabled:opacity-50 whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5 text-sky-400" />
          <span>{loading ? 'Evaluating Alternatives…' : alternatives.length ? 'Re-Evaluate Alternatives' : 'Generate 3 Design Alternatives'}</span>
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 text-xs px-3 py-2 rounded">
          {error}
        </div>
      )}

      {appliedBanner && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs px-3 py-2 rounded flex items-center gap-2">
          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span>{appliedBanner}</span>
        </div>
      )}

      {alternatives.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {alternatives.map((alt) => (
            <div
              key={alt.id}
              className="border border-slate-200 rounded-lg p-4 flex flex-col justify-between gap-3 bg-slate-50/40"
            >
              <div className="space-y-2.5">
                <div>
                  <div className="text-xs font-semibold text-slate-900">{alt.name}</div>
                  <div className="text-[11px] font-mono text-sky-700 mt-0.5">{alt.material_name}</div>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">{alt.summary}</p>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 text-xs">
                  <div>
                    <div className="text-[10px] text-slate-500">Est. Mass</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums">{alt.estimated_mass_kg} kg</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Min Safety Factor</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums">{alt.safety_factor}×</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">Max Stress</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums">{alt.max_stress_mpa} MPa</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">DFM Unit Cost</div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums">${alt.estimated_unit_cost_usd}</div>
                  </div>
                </div>

                <div className="text-[11px] text-slate-600 space-y-1 pt-2 border-t border-slate-200">
                  <div>
                    <span className="font-semibold text-slate-800">Process:</span> {alt.manufacturing_approach}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-800">Envelope:</span>{' '}
                    <span className="font-mono tabular-nums">{alt.envelope_mm.join(' × ')} mm</span>
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-600">
                    {alt.advantages.map((adv, idx) => (
                      <li key={idx}>{adv}</li>
                    ))}
                  </ul>
                  <div className="text-[10px] text-slate-500">
                    Assumptions: {alt.assumptions.join(' ')}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={!canEdit || applyingId === alt.id}
                onClick={() => handleApply(alt)}
                className="w-full px-3 py-2 bg-white hover:bg-slate-900 hover:text-white border border-slate-300 text-slate-900 rounded text-xs font-medium transition-colors disabled:opacity-50"
              >
                {applyingId === alt.id
                  ? 'Creating Revision…'
                  : canEdit
                    ? 'Apply as New Revision'
                    : 'Sign In to Apply'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
