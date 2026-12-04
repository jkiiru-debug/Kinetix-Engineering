import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Box,
  Crosshair,
  Eye,
  EyeOff,
  Link2,
  Play,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type { OptimizationObjective } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type {
  CADAssemblySpec,
  DesignParameters,
  InterferenceReport,
  MaterialSpec,
  TypedParameter,
} from '../types/engineering';
import { ProvenanceTag, StatusText } from './ProvenanceBadge';

interface AssemblyAndParametersPanelProps {
  cad: CADAssemblySpec;
  interference: InterferenceReport;
  materials: MaterialSpec[];
  onRegenerate: (params: Partial<DesignParameters>, summary: string) => void;
  onOptimize: (objective: OptimizationObjective) => void;
  isBusy: boolean;
  canEdit: boolean;
}

export function AssemblyAndParametersPanel({
  cad,
  interference,
  materials,
  onRegenerate,
  onOptimize,
  isBusy,
  canEdit,
}: AssemblyAndParametersPanelProps) {
  const [subTab, setSubTab] = useState<'tree' | 'params' | 'interference'>('tree');
  const [draftParams, setDraftParams] = useState<DesignParameters>(cad.parameters);
  const [objective, setObjective] = useState<OptimizationObjective>('balanced_safety');

  useEffect(() => {
    setDraftParams(cad.parameters);
  }, [cad.revision, cad.project_id]);

  const selectedComponentId = useWorkspaceStore((s) => s.selectedComponentId);
  const isolatedComponentId = useWorkspaceStore((s) => s.isolatedComponentId);
  const hiddenComponentIds = useWorkspaceStore((s) => s.hiddenComponentIds);
  const setSelectedComponentId = useWorkspaceStore((s) => s.setSelectedComponentId);
  const setIsolatedComponentId = useWorkspaceStore((s) => s.setIsolatedComponentId);
  const toggleComponentVisibility = useWorkspaceStore((s) => s.toggleComponentVisibility);

  const selectedComp = cad.components.find((c) => c.id === selectedComponentId) ?? null;

  const updateNum = (key: keyof DesignParameters, val: string) => {
    const num = Number(val);
    if (!Number.isNaN(num)) {
      setDraftParams((prev) => ({ ...prev, [key]: num }));
    }
  };

  const updateUniversalParam = (key: string, val: string) => {
    const num = Number(val);
    if (Number.isNaN(num)) return;
    setDraftParams((prev) => {
      const existing = prev.universal_params ?? {};
      const item = existing[key];
      if (!item) return prev;
      return {
        ...prev,
        universal_params: {
          ...existing,
          [key]: { ...item, value: num, provenance: 'user_provided' },
        },
      };
    });
  };

  const isLegacy4Domain = ['gearbox_reducer', 'cantilever_bracket', 'pressure_vessel', 'heat_exchanger'].includes(
    cad.domain_type
  );

  const paramFields: Array<{ key: keyof DesignParameters; label: string; unit: string; step?: number }> =
    cad.domain_type === 'gearbox_reducer'
      ? [
          { key: 'power_kw', label: 'Input Power', unit: 'kW', step: 0.5 },
          { key: 'input_rpm', label: 'Input Speed', unit: 'rpm', step: 50 },
          { key: 'gear_ratio', label: 'Target Ratio', unit: ':1', step: 0.1 },
          { key: 'module_mm', label: 'Normal Module (m_n)', unit: 'mm', step: 0.5 },
          { key: 'pinion_teeth', label: 'Pinion Teeth (z1)', unit: 'teeth', step: 1 },
          { key: 'face_width_mm', label: 'Face Width (b)', unit: 'mm', step: 2 },
          { key: 'helix_angle_deg', label: 'Helix Angle (β)', unit: 'deg', step: 1 },
          { key: 'input_shaft_diam_mm', label: 'Input Shaft Ø', unit: 'mm', step: 1 },
          { key: 'output_shaft_diam_mm', label: 'Output Shaft Ø', unit: 'mm', step: 1 },
          { key: 'bearing_span_mm', label: 'Bearing Span', unit: 'mm', step: 5 },
          { key: 'housing_wall_mm', label: 'Housing Wall', unit: 'mm', step: 1 },
          { key: 'target_life_hours', label: 'Bearing Life L10h', unit: 'hrs', step: 1000 },
        ]
      : cad.domain_type === 'cantilever_bracket'
        ? [
            { key: 'load_n', label: 'Applied Tip Load', unit: 'N', step: 500 },
            { key: 'arm_length_mm', label: 'Cantilever Arm (L)', unit: 'mm', step: 10 },
            { key: 'beam_height_mm', label: 'I-Beam Depth (H)', unit: 'mm', step: 5 },
            { key: 'beam_width_mm', label: 'Flange Width (B)', unit: 'mm', step: 5 },
            { key: 'web_thickness_mm', label: 'Web Thickness', unit: 'mm', step: 1 },
            { key: 'flange_thickness_mm', label: 'Flange Thickness', unit: 'mm', step: 1 },
            { key: 'fillet_radius_mm', label: 'Root Fillet Radius', unit: 'mm', step: 1 },
            { key: 'bolt_count', label: 'Anchor Bolt Count', unit: 'qty', step: 2 },
            { key: 'bolt_diam_mm', label: 'Bolt Diameter', unit: 'mm', step: 2 },
          ]
        : cad.domain_type === 'pressure_vessel'
          ? [
              { key: 'design_pressure_mpa', label: 'Design Pressure', unit: 'MPa', step: 0.1 },
              { key: 'internal_diameter_mm', label: 'Shell ID', unit: 'mm', step: 20 },
              { key: 'cylindrical_length_mm', label: 'Tangent Length', unit: 'mm', step: 50 },
              { key: 'shell_thickness_mm', label: 'Shell Thickness', unit: 'mm', step: 1 },
              { key: 'head_thickness_mm', label: 'Head Thickness', unit: 'mm', step: 1 },
              { key: 'corrosion_allowance_mm', label: 'Corrosion Allow.', unit: 'mm', step: 0.5 },
              { key: 'weld_efficiency', label: 'Weld Efficiency', unit: 'E', step: 0.05 },
              { key: 'nozzle_diam_mm', label: 'Nozzle Bore', unit: 'mm', step: 10 },
            ]
          : cad.domain_type === 'heat_exchanger'
            ? [
                { key: 'heat_duty_kw', label: 'Thermal Duty', unit: 'kW', step: 10 },
                { key: 'hot_inlet_c', label: 'Hot Inlet Temp', unit: '°C', step: 2 },
                { key: 'hot_outlet_c', label: 'Hot Outlet Temp', unit: '°C', step: 2 },
                { key: 'cold_inlet_c', label: 'Cold Inlet Temp', unit: '°C', step: 2 },
                { key: 'cold_outlet_c', label: 'Cold Outlet Temp', unit: '°C', step: 2 },
                { key: 'mass_flow_kg_s', label: 'Tube Mass Flow', unit: 'kg/s', step: 0.2 },
                { key: 'tube_count', label: 'Tube Count', unit: 'qty', step: 4 },
                { key: 'tube_length_mm', label: 'Tube Length', unit: 'mm', step: 100 },
                { key: 'shell_id_mm', label: 'Shell ID', unit: 'mm', step: 10 },
              ]
            : [];

  const universalEntries: TypedParameter[] = Object.values(draftParams.universal_params ?? {});

  return (
    <div className="bg-white border border-slate-200 rounded-lg flex flex-col h-full overflow-hidden">
      {/* Segmented Sub-Tab Control */}
      <div className="p-2 border-b border-slate-200 bg-slate-50 flex items-center gap-1">
        {[
          { id: 'tree', label: 'Assembly & DOF' },
          { id: 'params', label: 'Parameters' },
          { id: 'interference', label: `Clashes (${interference.pairs.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setSubTab(t.id as typeof subTab)}
            className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
              subTab === t.id ? 'bg-white text-slate-900 border border-slate-200' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {cad.is_conceptual_primitive && (
          <div className="bg-amber-50 border border-amber-200 rounded p-2.5 text-[11px] text-amber-900 flex items-start gap-2">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>
              {cad.conceptual_notice ||
                'Generated using universal conceptual parametric primitives. Perform specialist CAD/FEA validation before production.'}
            </span>
          </div>
        )}

        {subTab === 'tree' && (
          <>
            <div className="space-y-1">
              {cad.components.map((comp) => {
                const isSelected = selectedComponentId === comp.id;
                const isIsolated = isolatedComponentId === comp.id;
                const isHidden = hiddenComponentIds.includes(comp.id);
                return (
                  <div
                    key={comp.id}
                    className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded border text-xs cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-sky-50 border-sky-300 text-slate-900'
                        : 'bg-white border-slate-200/80 hover:border-slate-300 text-slate-700'
                    }`}
                    onClick={() => setSelectedComponentId(isSelected ? null : comp.id)}
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <Box className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-medium truncate">{comp.name}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {comp.part_number} · {comp.mass_kg} kg
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => setIsolatedComponentId(isIsolated ? null : comp.id)}
                        title={isIsolated ? 'Exit isolation' : 'Isolate component'}
                        className={`p-1 rounded hover:bg-slate-100 ${isIsolated ? 'text-sky-600 bg-sky-50' : 'text-slate-400'}`}
                      >
                        <Crosshair className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => toggleComponentVisibility(comp.id)}
                        title={isHidden ? 'Show component' : 'Hide component'}
                        className={`p-1 rounded hover:bg-slate-100 ${isHidden ? 'text-amber-600' : 'text-slate-400'}`}
                      >
                        {isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {selectedComp && (
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <div className="text-xs font-semibold text-slate-900">
                  Component Feature Tree — {selectedComp.part_number}
                </div>
                <div className="text-[11px] font-mono text-slate-500">
                  Datum: {selectedComp.datum_frame} · Volume: {selectedComp.volume_cm3} cm³
                </div>
                <div className="space-y-1.5">
                  {selectedComp.features.map((f) => (
                    <div key={f.id} className="bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 text-[11px]">
                      <div className="font-medium text-slate-800">{f.name}</div>
                      <div className="font-mono text-slate-500 mt-0.5">
                        {f.type} · {Object.entries(f.parameters).map(([k, v]) => `${k}=${v}`).join(', ')}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Kinematic Joints & DOF Summary */}
            {cad.dof_analysis && (
              <div className="pt-3 border-t border-slate-200 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
                  <span className="inline-flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-sky-600" />
                    <span>Kinematic Joints &amp; DOF</span>
                  </span>
                  <span className="font-mono text-[11px] text-sky-700">
                    {cad.dof_analysis.free_dof} Free DOF
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded p-2">
                  <div>
                    <span className="font-mono font-medium text-slate-800">
                      {cad.dof_analysis.mechanism_classification.replace(/_/g, ' ')}
                    </span>{' '}
                    ({cad.dof_analysis.body_count} bodies, {cad.dof_analysis.joint_count} joints)
                  </div>
                  <div className="mt-0.5 text-slate-500">{cad.dof_analysis.notes}</div>
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">Geometric CAD Validation</span>
                <ProvenanceTag provenance="geometric_cad_validation" />
              </div>
              {cad.validation.checks.map((chk, idx) => (
                <div key={idx} className="text-[11px] border border-slate-200 rounded p-2 bg-slate-50/70">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-800">{chk.rule}</span>
                    <StatusText status={chk.status} />
                  </div>
                  <div className="font-mono text-slate-600 mt-0.5">
                    {chk.measured_value} (limit: {chk.limit_value})
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {subTab === 'params' && (
          <div className="space-y-3">
            <div className="text-[11px] text-slate-600">
              Modifying parameters regenerates dependent CAD features, recalculates safety factors, and re-solves numerical matrices.
            </div>

            <div className="space-y-2">
              <label className="block">
                <span className="text-[11px] font-medium text-slate-700">Primary Structural / Functional Material</span>
                <select
                  value={draftParams.material_id}
                  onChange={(e) => setDraftParams((p) => ({ ...p, material_id: e.target.value }))}
                  disabled={!canEdit}
                  className="mt-1 w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:border-sky-600"
                >
                  {materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.category}, Sy={m.yield_strength_mpa} MPa)
                    </option>
                  ))}
                </select>
              </label>

              {isLegacy4Domain &&
                paramFields.map((f) => (
                  <label key={String(f.key)} className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-700 truncate">{f.label}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="number"
                        step={f.step ?? 1}
                        value={Number(draftParams[f.key] ?? 0)}
                        onChange={(e) => updateNum(f.key, e.target.value)}
                        disabled={!canEdit}
                        className="w-24 px-2 py-1 text-right font-mono text-xs border border-slate-300 rounded focus:outline-none focus:border-sky-600 tabular-nums"
                      />
                      <span className="font-mono text-[11px] text-slate-500 w-10">{f.unit}</span>
                    </div>
                  </label>
                ))}

              {universalEntries.map((u) => (
                <label key={u.key} className="block border border-slate-200/80 rounded p-2 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-800 font-medium truncate">{u.label}</span>
                    <span className="font-mono text-[10px] text-slate-400">{u.provenance.replace(/_/g, ' ')}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500 truncate">{u.discipline}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {typeof u.value === 'number' ? (
                        <input
                          type="number"
                          step={u.step ?? 'any'}
                          value={u.value}
                          onChange={(e) => updateUniversalParam(u.key, e.target.value)}
                          disabled={!canEdit || u.editable === false}
                          className="w-24 px-2 py-1 text-right font-mono text-xs border border-slate-300 rounded focus:outline-none focus:border-sky-600 tabular-nums"
                        />
                      ) : (
                        <span className="font-mono text-xs text-slate-900">{String(u.value)}</span>
                      )}
                      <span className="font-mono text-[11px] text-slate-500 w-12 truncate">{u.unit}</span>
                    </div>
                  </div>
                </label>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-200 flex flex-col gap-2">
              <button
                onClick={() => onRegenerate(draftParams, 'Parametric dimensions updated by engineer.')}
                disabled={isBusy || !canEdit}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-medium rounded transition-colors"
              >
                {isBusy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                <span>Regenerate CAD &amp; Re-Solve</span>
              </button>

              <div className="flex items-center gap-1.5">
                <select
                  value={objective}
                  onChange={(e) => setObjective(e.target.value as OptimizationObjective)}
                  disabled={isBusy || !canEdit}
                  className="flex-1 px-2 py-2 border border-slate-300 rounded text-[11px] bg-white"
                >
                  <option value="balanced_safety">Obj: Balanced Safety</option>
                  <option value="min_mass">Obj: Minimize Mass</option>
                  <option value="min_cost">Obj: Minimize Cost</option>
                  <option value="thermal_efficiency">Obj: Thermal Margin</option>
                </select>
                <button
                  onClick={() => onOptimize(objective)}
                  disabled={isBusy || !canEdit}
                  className="flex items-center justify-center gap-1.5 px-3 py-2 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-medium rounded transition-colors whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Optimize</span>
                </button>
              </div>
              {!canEdit && (
                <p className="text-[11px] text-amber-700">
                  Sign in as an Engineer or Admin to modify CAD parameters.
                </p>
              )}
            </div>
          </div>
        )}

        {subTab === 'interference' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800">Assembly Clearance &amp; Clash Matrix</span>
              <ProvenanceTag provenance="geometric_cad_validation" />
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="border border-slate-200 rounded p-2">
                <div className="text-slate-500 text-[11px]">Hard Clashes</div>
                <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
                  {interference.collision_count}
                </div>
              </div>
              <div className="border border-slate-200 rounded p-2">
                <div className="text-slate-500 text-[11px]">Min Clearance</div>
                <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
                  {interference.min_clearance_mm} mm
                </div>
              </div>
            </div>

            {interference.pairs.map((p, i) => (
              <div key={i} className="border border-slate-200 rounded p-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-800 truncate">
                    {p.component_a} ↔ {p.component_b}
                  </span>
                  <StatusText status={p.status} />
                </div>
                <div className="font-mono text-[11px] text-slate-600 tabular-nums">
                  Clearance: {p.clearance_mm} mm (req ≥ {p.required_clearance_mm} mm)
                </div>
                <div className="text-[11px] text-slate-500">{p.notes}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
