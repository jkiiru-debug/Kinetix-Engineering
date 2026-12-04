import { useEffect, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { explainDFMSummary } from '../lib/explainResults';
import type { RevisionRecord } from '../types/engineering';
import { ProvenanceTag, StatusText } from './ProvenanceBadge';

interface ManufacturingPanelProps {
  projectId: string;
  revision: RevisionRecord;
}

export function ManufacturingPanel({ projectId, revision }: ManufacturingPanelProps) {
  const [subTab, setSubTab] = useState<'drawing' | 'bom' | 'dfm' | 'gdt'>('drawing');
  const [svgDrawing, setSvgDrawing] = useState<string>('');

  useEffect(() => {
    let active = true;
    fetch(`/api/projects/${projectId}/export/diagram-svg`)
      .then((r) => r.text())
      .then((txt) => {
        if (active) setSvgDrawing(txt);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [projectId, revision.revision_number]);

  const exports = [
    { fmt: 'pdf', label: 'PDF Sheet (.pdf)' },
    { fmt: 'diagram-svg', label: 'Diagram (.svg)' },
    { fmt: 'diagram-dxf', label: 'Diagram (.dxf)' },
    { fmt: 'step', label: 'STEP (.stp)' },
    { fmt: 'iges', label: 'IGES (.igs)' },
    { fmt: 'glb', label: 'glTF (.glb)' },
    { fmt: 'dxf', label: 'CAD DXF (.dxf)' },
    { fmt: 'stl', label: 'STL (.stl)' },
    { fmt: 'obj', label: 'OBJ (.obj)' },
    ...(revision.bim_data?.applicable ? [{ fmt: 'ifc', label: 'IFC4 (.ifc)' }, { fmt: 'bim-csv', label: 'BIM CSV' }] : []),
    { fmt: 'kcad', label: 'IR (.json)' },
    { fmt: 'bom-csv', label: 'BOM (.csv)' },
    { fmt: 'dossier', label: 'Dossier (.html)' },
  ];

  const totalBomCost = revision.bom.reduce((s, b) => s + b.extended_cost_usd, 0);

  return (
    <div className="space-y-6">
      {/* Deliverable Export Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-md">
          {[
            { id: 'drawing', label: 'Technical Drawing' },
            { id: 'bom', label: `Bill of Materials (${revision.bom.length})` },
            { id: 'dfm', label: `DFM (${revision.dfm.manufacturability_index}/100)` },
            { id: 'gdt', label: 'GD&T & Inspection Plan' },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setSubTab(t.id as typeof subTab)}
              className={`px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap transition-colors ${
                subTab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {exports.map((ex) => (
            <a
              key={ex.fmt}
              href={`/api/projects/${projectId}/export/${ex.fmt}`}
              download
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 rounded text-[11px] font-medium text-slate-700 whitespace-nowrap"
            >
              <Download className="w-3 h-3 text-sky-600" />
              <span>{ex.label}</span>
            </a>
          ))}
        </div>
      </div>

      {subTab === 'drawing' && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                {revision.bim_data?.applicable
                  ? 'Architectural Floor Plan & Structural Elevation (SVG)'
                  : '2D Orthographic Technical Drawing (Third Angle Projection)'}
              </h3>
              <p className="text-xs text-slate-500">
                Generated directly from parametric CAD bounding envelopes, grid axes, and datum frames.
              </p>
            </div>
            <ProvenanceTag provenance="geometric_cad_validation" />
          </div>
          <div
            className="border border-slate-300 rounded overflow-hidden bg-white"
            dangerouslySetInnerHTML={{ __html: svgDrawing }}
          />
        </div>
      )}

      {subTab === 'bom' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Engineering Bill of Materials (BOM)</h3>
              <p className="text-xs text-slate-500">
                Total Assembly Mass: <span className="font-mono text-slate-800">{revision.cad_spec.total_mass_kg} kg</span> · Estimated Unit Cost:{' '}
                <span className="font-mono text-slate-800">${totalBomCost.toFixed(2)}</span>
              </p>
            </div>
            <ProvenanceTag provenance="deterministic_calculation" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-medium">
                  <th className="py-2.5 px-4">#</th>
                  <th className="py-2.5 px-4">Part Number</th>
                  <th className="py-2.5 px-4">Component Name</th>
                  <th className="py-2.5 px-4">Qty</th>
                  <th className="py-2.5 px-4">Material</th>
                  <th className="py-2.5 px-4">Make / Buy</th>
                  <th className="py-2.5 px-4">Heat Treatment</th>
                  <th className="py-2.5 px-4 text-right">Mass (kg)</th>
                  <th className="py-2.5 px-4 text-right">Unit Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {revision.bom.map((b) => (
                  <tr key={b.part_number} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500">{b.item_no}</td>
                    <td className="py-2.5 px-4 font-mono font-medium text-slate-900">{b.part_number}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-800">{b.name}</td>
                    <td className="py-2.5 px-4 font-mono tabular-nums">{b.quantity}</td>
                    <td className="py-2.5 px-4 text-slate-700">{b.material}</td>
                    <td className="py-2.5 px-4 text-slate-700">{b.make_or_buy}</td>
                    <td className="py-2.5 px-4 text-slate-600">{b.heat_treatment}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{b.unit_mass_kg}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium">${b.unit_cost_usd.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'dfm' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Design for Manufacturability (DFM) &amp; Cost Analysis</h3>
                <p className="text-xs text-slate-500">
                  Material: ${revision.dfm.material_cost_usd} · Machining/Tooling: ${revision.dfm.machining_cost_usd} · Total Est.: ${revision.dfm.estimated_unit_cost_usd}
                </p>
              </div>
              <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                DFM Readiness: {revision.dfm.manufacturability_index}/100
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded p-3 text-xs text-slate-700">
              <span className="font-semibold text-slate-900">What this means: </span>
              {explainDFMSummary(revision.dfm, revision.gdt)}
            </div>

            <div className="space-y-2.5">
              {revision.dfm.checks.map((chk) => (
                <div key={chk.id} className="border border-slate-200 rounded p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{chk.component_name} — {chk.rule}</span>
                    <StatusText status={chk.status} />
                  </div>
                  <div className="font-mono text-[11px] text-slate-600">
                    Measured: {chk.measured} · Guideline: {chk.guideline} · Process: {chk.process}
                  </div>
                  <div className="text-slate-600">{chk.recommendation}</div>
                </div>
              ))}
            </div>
          </div>

          {((revision.dfm.cutting_list && revision.dfm.cutting_list.length > 0) ||
            (revision.dfm.welding_specs && revision.dfm.welding_specs.length > 0)) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {revision.dfm.cutting_list && revision.dfm.cutting_list.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900">Stock &amp; Structural Cutting List</h3>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2 px-3">Member</th>
                        <th className="py-2 px-3">Stock</th>
                        <th className="py-2 px-3 text-right">Cut (mm)</th>
                        <th className="py-2 px-3 text-right">Qty</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {revision.dfm.cutting_list.map((c, idx) => (
                        <tr key={idx}>
                          <td className="py-2 px-3 font-medium text-slate-800">{c.item}</td>
                          <td className="py-2 px-3 font-mono text-slate-600">{c.stock_profile}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{c.cut_length_mm}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{c.qty}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {revision.dfm.welding_specs && revision.dfm.welding_specs.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900">Welding &amp; Joining Specifications</h3>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2 px-3">Joint</th>
                        <th className="py-2 px-3">Process</th>
                        <th className="py-2 px-3 text-right">Size (mm)</th>
                        <th className="py-2 px-3">Code</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {revision.dfm.welding_specs.map((w, idx) => (
                        <tr key={idx}>
                          <td className="py-2 px-3 font-medium text-slate-800">{w.joint}</td>
                          <td className="py-2 px-3 font-mono text-slate-700">{w.process}</td>
                          <td className="py-2 px-3 text-right font-mono tabular-nums">{w.leg_size_mm}</td>
                          <td className="py-2 px-3 font-mono text-slate-600">{w.standard}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {subTab === 'gdt' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">ASME Y14.5 GD&amp;T &amp; Tolerance Stackup</h3>
                <p className="text-xs font-mono text-slate-500 mt-0.5">{revision.gdt.datum_scheme}</p>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <div>
                  <span className="text-slate-500">Worst-Case:</span>{' '}
                  <span className="font-mono font-semibold tabular-nums">{revision.gdt.worst_case_stackup_mm} mm</span>
                </div>
                <div>
                  <span className="text-slate-500">RSS Stackup:</span>{' '}
                  <span className="font-mono font-semibold tabular-nums">{revision.gdt.rss_stackup_mm} mm</span>
                </div>
                <StatusText status={revision.gdt.stackup_status} />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 px-3">Component</th>
                    <th className="py-2 px-3">Feature</th>
                    <th className="py-2 px-3">Characteristic</th>
                    <th className="py-2 px-3">Tolerance</th>
                    <th className="py-2 px-3">Datum</th>
                    <th className="py-2 px-3">ISO 286 Fit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {revision.gdt.callouts.map((c) => (
                    <tr key={c.id}>
                      <td className="py-2 px-3 font-medium text-slate-900">{c.component}</td>
                      <td className="py-2 px-3 text-slate-700">{c.feature}</td>
                      <td className="py-2 px-3 font-mono">{c.symbol} {c.characteristic}</td>
                      <td className="py-2 px-3 font-mono tabular-nums">{c.tolerance_mm} mm</td>
                      <td className="py-2 px-3 font-mono">{c.datum_ref}</td>
                      <td className="py-2 px-3 font-mono text-sky-700">{c.iso_fit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-slate-500" />
              <h3 className="text-sm font-semibold text-slate-900">Quality Assurance &amp; Metrology Inspection Plan</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 px-3">Op</th>
                    <th className="py-2 px-3">Characteristic</th>
                    <th className="py-2 px-3">Component</th>
                    <th className="py-2 px-3">Tolerance</th>
                    <th className="py-2 px-3">Instrument</th>
                    <th className="py-2 px-3">Sampling</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {revision.inspection_plan.map((item) => (
                    <tr key={item.step}>
                      <td className="py-2 px-3 font-mono tabular-nums">{item.step}</td>
                      <td className="py-2 px-3 font-medium text-slate-900">{item.characteristic}</td>
                      <td className="py-2 px-3 text-slate-700">{item.component}</td>
                      <td className="py-2 px-3 font-mono">{item.tolerance}</td>
                      <td className="py-2 px-3 text-slate-700">{item.instrument}</td>
                      <td className="py-2 px-3 text-slate-600">{item.sample_plan}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
