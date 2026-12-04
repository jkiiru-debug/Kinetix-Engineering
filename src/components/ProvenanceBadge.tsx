import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Cpu,
  Calculator,
  Box,
  Activity,
  ShieldCheck,
  UserCheck,
  Award,
  Database,
  FileText,
  Globe,
} from 'lucide-react';
import type { ProvenanceType } from '../types/engineering';

const PROVENANCE_META: Record<ProvenanceType, { label: string; color: string; Icon: typeof Cpu }> = {
  ai_recommendation: { label: 'AI Suggestion', color: 'text-indigo-700', Icon: Cpu },
  deterministic_calculation: { label: 'Deterministic Calculation', color: 'text-sky-700', Icon: Calculator },
  geometric_cad_validation: { label: 'CAD / Interference Check', color: 'text-teal-700', Icon: Box },
  numerical_simulation: { label: 'Numerical Simulation', color: 'text-cyan-700', Icon: Activity },
  standards_assessment: { label: 'Standards / Compliance', color: 'text-slate-700', Icon: ShieldCheck },
  material_table: { label: 'Material Table', color: 'text-slate-700', Icon: Database },
  document_extraction: { label: 'Uploaded Document', color: 'text-violet-700', Icon: FileText },
  web_research: { label: 'Web Research', color: 'text-blue-700', Icon: Globe },
  independent_review: { label: 'Independent Review', color: 'text-amber-700', Icon: UserCheck },
  production_approval: { label: 'Production Approval', color: 'text-emerald-700', Icon: Award },
};

export function ProvenanceTag({ provenance }: { provenance: ProvenanceType }) {
  const meta = PROVENANCE_META[provenance] ?? PROVENANCE_META.deterministic_calculation;
  const Icon = meta.Icon;
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-mono whitespace-nowrap shrink-0 ${meta.color}`}>
      <Icon className="w-3 h-3 shrink-0" />
      <span>{meta.label}</span>
    </span>
  );
}

export function StatusText({ status }: { status: string }) {
  const s = status.toLowerCase();
  if (s === 'pass' || s === 'compliant' || s === 'verified' || s === 'approved_for_production' || s === 'converged') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span className="capitalize">{status.replace(/_/g, ' ')}</span>
      </span>
    );
  }
  if (s === 'warning' || s === 'marginal' || s === 'independent_review' || s === 'improved') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span className="capitalize">{status.replace(/_/g, ' ')}</span>
      </span>
    );
  }
  if (s === 'fail' || s === 'non_compliant' || s === 'failed' || s === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700 whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        <span className="capitalize">{status.replace(/_/g, ' ')}</span>
      </span>
    );
  }
  return <span className="text-xs font-medium text-slate-600 capitalize whitespace-nowrap">{status.replace(/_/g, ' ')}</span>;
}
