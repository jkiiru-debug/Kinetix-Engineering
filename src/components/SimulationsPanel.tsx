import { Cpu, Eye, Zap } from 'lucide-react';
import { explainSimulationSummary } from '../lib/explainResults';
import { useWorkspaceStore, type ViewportOverlayMode } from '../store/useWorkspaceStore';
import type { SimulationSuite } from '../types/engineering';
import { ProvenanceTag, StatusText } from './ProvenanceBadge';

interface SimulationsPanelProps {
  simulations: SimulationSuite;
}

function buildPolyline(
  points: Array<{ x: number; y: number }>,
  width: number,
  height: number,
  pad: number,
  maxY: number
): string {
  const safeMax = Math.max(maxY, 1e-4);
  return points
    .map((p) => {
      const px = pad + (p.x / 100) * (width - pad * 2);
      const py = height - pad - (p.y / safeMax) * (height - pad * 2);
      return `${px.toFixed(1)},${py.toFixed(1)}`;
    })
    .join(' ');
}

export function SimulationsPanel({ simulations }: SimulationsPanelProps) {
  const setOverlayMode = useWorkspaceStore((s) => s.setOverlayMode);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);

  const inspectIn3D = (mode: ViewportOverlayMode) => {
    setOverlayMode(mode);
    setActiveTab('cad');
  };

  const fea = simulations.structural_fea;
  const modal = simulations.modal_analysis;
  const therm = simulations.thermal_analysis;
  const cfd = simulations.cfd_flow;
  const elec = simulations.electrical_analysis;
  const cfdApplicable = cfd.applicable !== false;

  const maxVm = Math.max(...fea.stress_profile_stations.map((s) => s.von_mises_mpa), 10);
  const maxCfdVel = Math.max(...cfd.stations.map((s) => s.velocity_m_s), 1);

  return (
    <div className="space-y-6">
      {/* Top Simulation Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">Structural FEA</span>
            <StatusText status={fea.status} />
          </div>
          <div className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {fea.max_von_mises_mpa} <span className="text-xs font-normal text-slate-500">MPa peak</span>
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            SF: {fea.safety_factor}× · δ_max: {fea.max_displacement_mm} mm
            {fea.buckling_load_factor ? ` · Buckling: ${fea.buckling_load_factor}×` : ''}
          </div>
          <p className="text-[11px] text-slate-600 leading-snug">
            <span className="font-medium text-slate-800">What this means:</span> {explainSimulationSummary('structural', simulations)}
          </p>
          <button
            onClick={() => inspectIn3D('von_mises')}
            className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-sky-600 hover:text-sky-700"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>View Stress Contour in 3D</span>
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">Modal Vibration</span>
            <StatusText status={modal.status} />
          </div>
          <div className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {modal.first_natural_freq_hz} <span className="text-xs font-normal text-slate-500">Hz (Mode 1)</span>
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            Excitation: {modal.operating_excitation_hz} Hz
          </div>
          <p className="text-[11px] text-slate-600 leading-snug">
            <span className="font-medium text-slate-800">What this means:</span> {explainSimulationSummary('modal', simulations)}
          </p>
          <button
            onClick={() => inspectIn3D('displacement')}
            className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-sky-600 hover:text-sky-700"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>View Deflection Mode in 3D</span>
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">Thermal Network</span>
            <StatusText status={therm.status} />
          </div>
          <div className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {therm.max_temp_c} <span className="text-xs font-normal text-slate-500">°C peak</span>
          </div>
          <div className="text-[11px] font-mono text-slate-500">
            Heat Load: {therm.heat_load_w} W · Limit: {therm.allowable_temp_c} °C
          </div>
          <p className="text-[11px] text-slate-600 leading-snug">
            <span className="font-medium text-slate-800">What this means:</span> {explainSimulationSummary('thermal', simulations)}
          </p>
          <button
            onClick={() => inspectIn3D('temperature')}
            className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-sky-600 hover:text-sky-700"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>View Thermal Field in 3D</span>
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-600">
              {elec?.applicable ? 'Electrical Nodal' : 'CFD Fluid Flow'}
            </span>
            <StatusText status={elec?.applicable ? (elec.status === 'not_applicable' ? 'pass' : elec.status) : cfd.status} />
          </div>
          {elec?.applicable ? (
            <>
              <div className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {elec.total_power_w} <span className="text-xs font-normal text-slate-500">W ({elec.bus_voltage_v} V)</span>
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                Drop: {elec.voltage_drop_pct}% · Trace ΔT: +{elec.pcb_trace_temp_rise_c}°C · η: {elec.efficiency_pct}%
              </div>
              <p className="text-[11px] text-slate-600 leading-snug">
                <span className="font-medium text-slate-800">What this means:</span> {explainSimulationSummary('fluid_or_elec', simulations)}
              </p>
            </>
          ) : cfdApplicable ? (
            <>
              <div className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                {cfd.pressure_drop_kpa} <span className="text-xs font-normal text-slate-500">kPa ΔP</span>
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                Re: {cfd.reynolds_number.toLocaleString()} ({cfd.flow_regime}) · Nu: {cfd.nusselt_number}
              </div>
              <p className="text-[11px] text-slate-600 leading-snug">
                <span className="font-medium text-slate-800">What this means:</span> {explainSimulationSummary('fluid_or_elec', simulations)}
              </p>
              <button
                onClick={() => inspectIn3D('cfd_velocity')}
                className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-sky-600 hover:text-sky-700"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>View Flow Streamlines in 3D</span>
              </button>
            </>
          ) : (
            <>
              <div className="font-mono text-sm font-semibold text-slate-700">Not Applicable</div>
              <div className="text-[11px] text-slate-500">
                {explainSimulationSummary('fluid_or_elec', simulations)} ({cfd.fluid_medium})
              </div>
            </>
          )}
        </div>
      </div>

      {/* Honest Solver & External Engine Adapter Matrix */}
      {simulations.adapters && simulations.adapters.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-slate-500" />
              <h3 className="text-sm font-semibold text-slate-900">
                Simulation Engine &amp; External Adapter Status (Honest Execution Report)
              </h3>
            </div>
            <ProvenanceTag provenance="numerical_simulation" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2 px-4">Category</th>
                  <th className="py-2 px-4">Solver / Engine</th>
                  <th className="py-2 px-4">Availability</th>
                  <th className="py-2 px-4">Executed</th>
                  <th className="py-2 px-4">Verification Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {simulations.adapters.map((ad) => (
                  <tr key={ad.adapter_id}>
                    <td className="py-2 px-4 font-mono uppercase text-slate-700">{ad.category}</td>
                    <td className="py-2 px-4 font-medium text-slate-900">{ad.engine_name}</td>
                    <td className="py-2 px-4 font-mono text-[11px]">
                      <span
                        className={
                          ad.availability === 'builtin_executed'
                            ? 'text-emerald-700 font-semibold'
                            : 'text-slate-500'
                        }
                      >
                        {ad.availability.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="py-2 px-4 font-mono">{ad.executed ? 'Yes' : 'No'}</td>
                    <td className="py-2 px-4 text-slate-600">{ad.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* FEA Stress Profile + Mesh Quality */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Structural FEA Von Mises Stress Distribution</h3>
              <p className="text-xs text-slate-500">{fea.solver} · {fea.element_type}</p>
            </div>
            <ProvenanceTag provenance="numerical_simulation" />
          </div>

          <svg viewBox="0 0 560 200" className="w-full h-48 bg-slate-50 border border-slate-200 rounded">
            <line x1="40" y1="20" x2="40" y2="170" stroke="#cbd5e1" strokeWidth="1" />
            <line x1="40" y1="170" x2="530" y2="170" stroke="#cbd5e1" strokeWidth="1" />
            <polyline
              fill="none"
              stroke="#0284c7"
              strokeWidth="2.4"
              points={buildPolyline(
                fea.stress_profile_stations.map((s) => ({ x: s.station_pct, y: s.von_mises_mpa })),
                560,
                200,
                32,
                maxVm * 1.15
              )}
            />
            <polyline
              fill="none"
              stroke="#94a3b8"
              strokeWidth="1.4"
              strokeDasharray="4,3"
              points={buildPolyline(
                fea.stress_profile_stations.map((s) => ({ x: s.station_pct, y: s.bending_mpa })),
                560,
                200,
                32,
                maxVm * 1.15
              )}
            />
            <text x="44" y="188" fontFamily="JetBrains Mono, monospace" fontSize="10" fill="#64748b">0% Span</text>
            <text x="470" y="188" fontFamily="JetBrains Mono, monospace" fontSize="10" fill="#64748b">100% Span</text>
            <text x="48" y="34" fontFamily="JetBrains Mono, monospace" fontSize="10" fill="#0284c7">
              Solid: Von Mises (Peak {fea.max_von_mises_mpa} MPa) · Dashed: Bending
            </text>
          </svg>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1">
            <div>
              <span className="text-slate-500 block text-[11px]">Mesh Nodes / Elements</span>
              <span className="font-mono font-medium tabular-nums">{fea.node_count.toLocaleString()} / {fea.element_count.toLocaleString()}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">DOF Solved</span>
              <span className="font-mono font-medium tabular-nums">{fea.dof_count.toLocaleString()}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">Min Jacobian / Aspect</span>
              <span className="font-mono font-medium tabular-nums">{fea.min_jacobian} / {fea.max_aspect_ratio}</span>
            </div>
            <div>
              <span className="text-slate-500 block text-[11px]">Solver Residual</span>
              <span className="font-mono font-medium tabular-nums">{fea.convergence_residual.toExponential(1)}</span>
            </div>
          </div>
        </div>

        {/* Modal Vibration & Thermal Breakdown */}
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Modal &amp; Thermal Results</h3>
            <ProvenanceTag provenance="numerical_simulation" />
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-slate-700">Natural Frequencies vs Excitation ({modal.operating_excitation_hz} Hz)</div>
            {modal.modes.map((m) => (
              <div key={m.mode} className="border border-slate-200 rounded p-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-slate-900">Mode {m.mode}: {m.frequency_hz} Hz</span>
                  <StatusText status={m.status} />
                </div>
                <div className="text-[11px] text-slate-500">{m.mode_shape} · Margin {m.separation_margin_pct}%</div>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-slate-200 space-y-1.5">
            <div className="text-xs font-medium text-slate-700">Steady-State Thermal Nodes</div>
            {therm.thermal_nodes.map((n, i) => (
              <div key={i} className="flex items-center justify-between text-xs py-0.5">
                <span className="text-slate-600">{n.label}</span>
                <span className="font-mono font-medium text-slate-900 tabular-nums">{n.temp_c} °C</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Electrical Nodal Summary if applicable */}
      {elec?.applicable && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-2">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-600" />
            <h3 className="text-sm font-semibold text-slate-900">Electrical DC/Power Nodal Analysis (Built-In Solver)</h3>
          </div>
          <p className="text-xs text-slate-600">{elec.notes}</p>
        </div>
      )}

      {/* CFD Axial Velocity & Pressure Profile (only when fluid flow applies) */}
      {cfdApplicable && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">CFD Velocity &amp; Pressure Drop Profile ({cfd.fluid_medium})</h3>
              <p className="text-xs text-slate-500">
                Mean Velocity: {cfd.mean_velocity_m_s} m/s · Max Velocity: {cfd.max_velocity_m_s} m/s · ΔP: {cfd.pressure_drop_kpa} kPa
              </p>
            </div>
            <ProvenanceTag provenance="numerical_simulation" />
          </div>
          <svg viewBox="0 0 720 150" className="w-full h-36 bg-slate-50 border border-slate-200 rounded">
            <polyline
              fill="none"
              stroke="#0284c7"
              strokeWidth="2.2"
              points={buildPolyline(
                cfd.stations.map((s) => ({ x: s.position_pct, y: s.velocity_m_s })),
                720,
                150,
                28,
                maxCfdVel * 1.25
              )}
            />
            <text x="30" y="24" fontFamily="JetBrains Mono, monospace" fontSize="10" fill="#0284c7">
              Axial Flow Velocity (m/s) — Re = {cfd.reynolds_number.toLocaleString()} ({cfd.flow_regime})
            </text>
            <text x="30" y="140" fontFamily="JetBrains Mono, monospace" fontSize="10" fill="#64748b">Inlet (0%)</text>
            <text x="640" y="140" fontFamily="JetBrains Mono, monospace" fontSize="10" fill="#64748b">Outlet (100%)</text>
          </svg>
        </div>
      )}
    </div>
  );
}
