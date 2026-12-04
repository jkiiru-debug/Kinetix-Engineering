import { Building2, CalendarClock, Download, Layers3, Wrench } from 'lucide-react';
import type { BIMModelData, InterferenceReport } from '../types/engineering';
import { ProvenanceTag, StatusText } from './ProvenanceBadge';

interface BIMCoordinationPanelProps {
  projectId: string;
  bimData?: BIMModelData;
  interference: InterferenceReport;
}

export function BIMCoordinationPanel({ projectId, bimData, interference }: BIMCoordinationPanelProps) {
  if (!bimData || !bimData.applicable) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3">
        <div className="flex items-center gap-2 text-slate-900">
          <Building2 className="w-4 h-4 text-slate-500" />
          <h2 className="text-base font-semibold">BIM &amp; Built-Environment Coordination</h2>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">
          {bimData?.ifc_support_note ||
            'This engineering project is not classified as a multi-storey building or industrial BIM facility. Switch to 3D CAD, Calculations, or Manufacturing tabs for domain deliverables, or create a building/facility project to activate floor levels, MEP sizing, clash register, and IFC4 export.'}
        </p>
      </div>
    );
  }

  const totalTakeoffUsd = bimData.quantity_takeoff.reduce((s, q) => s + q.estimated_cost_usd, 0);
  const clashRegister = interference.clash_register ?? [];

  return (
    <div className="space-y-6">
      {/* BIM Summary Header + IFC4 / Quantity Exports */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-3 border-b border-slate-200">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-base font-semibold text-slate-900">{bimData.building_type}</h2>
              <ProvenanceTag provenance="geometric_cad_validation" />
            </div>
            <p className="text-xs text-slate-600 mt-1">{bimData.structural_system}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/projects/${projectId}/export/ifc`}
              download
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 rounded text-xs font-medium text-slate-700"
            >
              <Download className="w-3.5 h-3.5 text-sky-600" />
              <span>Export IFC4 (.ifc)</span>
            </a>
            <a
              href={`/api/projects/${projectId}/export/bim-csv`}
              download
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 rounded text-xs font-medium text-slate-700"
            >
              <Download className="w-3.5 h-3.5 text-sky-600" />
              <span>Quantity Take-Off (.csv)</span>
            </a>
          </div>
        </div>

        {/* MEP & Spatial Metrics */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          <div>
            <div className="text-[11px] text-slate-500">Gross Floor Area</div>
            <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
              {bimData.gross_floor_area_m2} m²
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">HVAC Cooling Load</div>
            <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
              {bimData.mep_systems.hvac_cooling_kw} kW
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Supply Airflow</div>
            <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
              {bimData.mep_systems.hvac_airflow_m3_h.toLocaleString()} m³/h
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Electrical Demand</div>
            <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
              {bimData.mep_systems.electrical_demand_kva} kVA
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Plumbing Supply</div>
            <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
              {bimData.mep_systems.plumbing_supply_l_min} L/min
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">NFPA 13 Sprinklers</div>
            <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
              {bimData.mep_systems.fire_protection_sprinklers_qty} heads
            </div>
          </div>
        </div>

        <div className="text-[11px] text-slate-500 border-t border-slate-100 pt-2">
          Scope Note: {bimData.ifc_support_note}
        </div>
      </div>

      {/* Levels & Clash Register */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center gap-2">
            <Layers3 className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-slate-900">Building Levels &amp; Floor Plate Schedule</h3>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-4">Level</th>
                <th className="py-2.5 px-4 text-right">Elevation</th>
                <th className="py-2.5 px-4 text-right">Clear Height</th>
                <th className="py-2.5 px-4 text-right">Floor Area</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {bimData.levels.map((lvl) => (
                <tr key={lvl.level_index}>
                  <td className="py-2.5 px-4 font-medium text-slate-900">{lvl.name}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">+{lvl.elevation_m.toFixed(2)} m</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{lvl.height_m.toFixed(2)} m</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{lvl.floor_area_m2} m²</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Wrench className="w-4 h-4 text-slate-500" />
              <h3 className="text-sm font-semibold text-slate-900">Structure vs MEP Clash Register</h3>
            </div>
            <span className="font-mono text-xs text-slate-500">{clashRegister.length} Recorded</span>
          </div>
          {clashRegister.length === 0 ? (
            <div className="border border-slate-200 rounded p-3 text-xs text-slate-600">
              Zero hard structural-vs-MEP clashes detected in parametric 3D bounding volumes.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-64 overflow-y-auto">
              {clashRegister.map((c) => (
                <div key={c.clash_id} className="border border-slate-200 rounded p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900">
                      {c.clash_id} · {c.component_names.join(' ↔ ')}
                    </span>
                    <StatusText status={c.severity === 'critical_hard_clash' ? 'fail' : 'warning'} />
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Disciplines: {c.affected_disciplines.join(' / ')} · Location ({c.location_mm.join(', ')}) mm
                  </div>
                  <div className="text-[11px] text-slate-700">{c.proposed_resolution}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Quantity Take-Off & Construction Phasing Schedule */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">BIM Quantity Take-Off &amp; Cost Estimate</h3>
            <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
              Total Est.: ${totalTakeoffUsd.toLocaleString()}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-4">Work Package</th>
                  <th className="py-2.5 px-4">Discipline</th>
                  <th className="py-2.5 px-4 text-right">Quantity</th>
                  <th className="py-2.5 px-4 text-right">Est. Cost (USD)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {bimData.quantity_takeoff.map((q, idx) => (
                  <tr key={idx}>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{q.item}</td>
                    <td className="py-2.5 px-4 text-slate-600">{q.discipline}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {q.quantity} {q.unit}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium">
                      ${q.estimated_cost_usd.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-slate-500" />
            <h3 className="text-sm font-semibold text-slate-900">Construction Phasing</h3>
          </div>
          <div className="space-y-2.5">
            {bimData.construction_schedule.map((ph, i) => (
              <div key={i} className="border border-slate-200 rounded p-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-900">{ph.phase}</span>
                  <span className="font-mono text-sky-700 shrink-0">{ph.duration_weeks} wks</span>
                </div>
                <div className="text-[11px] text-slate-500 font-mono">{ph.disciplines.join(' · ')}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
