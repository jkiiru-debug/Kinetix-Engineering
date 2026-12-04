import { useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileUp,
  Layers,
  Play,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  api,
  type OptimizationObjective,
  type ParsedAssignmentResponse,
  type UploadedIntakeFile,
} from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type { ResearchIntensity, UnitSystem } from '../types/engineering';

interface NewProjectModalProps {
  onProjectCreated: (projectId: string) => void;
}

type TemplateGroup = 'mechanical' | 'structural' | 'product' | 'all';

interface StarterTemplate {
  id: string;
  group: 'mechanical' | 'structural' | 'product';
  label: string;
  summary: string;
  prompt: string;
}

const STARTER_TEMPLATES: StarterTemplate[] = [
  // Mechanical (brackets, shafts, bolted joints)
  {
    id: 'mech-bracket',
    group: 'mechanical',
    label: 'Cantilever Mounting Bracket',
    summary: 'I-section steel bracket · 18.5 kN tip load · bolted anchor flange',
    prompt:
      'Design a heavy-duty AISI 4140 cantilever mounting bracket supporting 18.5 kN at a 320 mm moment arm with an I-section beam, 6x M16 anchor bolts, root stress-relief fillet, and deflection limit under 1.0 mm.',
  },
  {
    id: 'mech-shaft-gearbox',
    group: 'mechanical',
    label: 'Stepped Shaft & Helical Gearbox',
    summary: '22 kW @ 1450 RPM · 4.1:1 ratio · 20MnCr5 gears & stepped shafts',
    prompt:
      'Design a single-stage helical industrial gearbox and stepped transmission shafts transmitting 22 kW at 1450 RPM input with a 4.1:1 speed reduction ratio, 25,000 hour bearing life, 20MnCr5 case-hardened gears, and EN-GJL-250 cast enclosure.',
  },
  {
    id: 'mech-bolted-joint',
    group: 'mechanical',
    label: 'Preloaded Bolted Shear Joint',
    summary: '8x M20 Class 10.9 flange joint · 65 kN shear · VDI 2230 preload',
    prompt:
      'Design a heavy-duty bolted structural splice and cantilever anchor joint in AISI 4140 steel carrying 65 kN shear load at a 180 mm offset arm with 8x M20 bolts, 22 mm gusset flange, and bolt-bearing & slip resistance checks per VDI 2230.',
  },
  // Structural (beams, trusses, frames)
  {
    id: 'str-beam',
    group: 'structural',
    label: 'Wide-Flange Structural Beam',
    summary: '12 m clear span · S355 plate girder · L/360 serviceability',
    prompt:
      'Design a 12 m span structural steel plate girder beam in S355 supporting 95 kN total distributed deck load with 600 mm web depth, 240 mm flange width, and Eurocode 3 / AISC 360 bending & L/360 deflection checks.',
  },
  {
    id: 'str-truss',
    group: 'structural',
    label: '24 m Steel Truss Bridge',
    summary: '24 m Warren truss · 3.2 m deck · 140 kN design load',
    prompt:
      'Design a 24 m span steel Warren truss pedestrian bridge in S355 structural steel, 3.2 m deck width, supporting 140 kN live + dead design load with Eurocode 3 / AISC 360 buckling and L/300 deflection checks.',
  },
  {
    id: 'str-frame',
    group: 'structural',
    label: 'Portal Warehouse Frame & BIM',
    summary: '3-storey / clear-span frame · RC / S355 columns · clash check',
    prompt:
      'Design a 3-storey structural building frame in reinforced concrete C30/37 with 18 m × 24 m footprint, 3.6 m floor-to-floor height, 6.0 m column grid, integrated HVAC risers, and MEP-vs-structure clash detection.',
  },
  // Product Design (enclosures, housings, mounts)
  {
    id: 'prod-enclosure',
    group: 'product',
    label: 'Pressurized Fluid Enclosure',
    summary: 'ASME VIII shell enclosure · 2.4 MPa internal · inspection nozzle',
    prompt:
      'Design a horizontal ASME Section VIII pressure vessel enclosure rated for 2.4 MPa internal pressure, 1200 mm ID, 3200 mm cylindrical length in 316L stainless steel with 2:1 ellipsoidal heads and a DN200 process nozzle.',
  },
  {
    id: 'prod-housing',
    group: 'product',
    label: 'Finned Product Housing & PCB',
    summary: '6061-T6 chassis housing · 48V 35A electronics · thermal fins',
    prompt:
      'Design a 48 V 35 A brushless motor control electronics PCB (140 × 100 mm FR4 2 oz copper) inside an anodized Aluminum 6061-T6 finned product housing at 45°C ambient with IPC-2221 trace temperature rise and thermal checks.',
  },
  {
    id: 'prod-mount',
    group: 'product',
    label: 'Articulated Gimbal Mount & Arm',
    summary: 'Multi-part 7075-T6 mount · 12 kg payload · 1200 mm reach',
    prompt:
      'Design a multi-part 6-DOF articulated mounting arm and gimbal assembly with 1200 mm reach and 12 kg payload in 7075-T6 aluminum links, including joint static torque sizing, DOF analysis, and structural deflection FEA.',
  },
];

const TEXT_EXTENSIONS = new Set(['.txt', '.csv', '.json', '.stp', '.step', '.igs', '.iges', '.dxf', '.ifc', '.obj']);

export function NewProjectModal({ onProjectCreated }: NewProjectModalProps) {
  const open = useWorkspaceStore((s) => s.newProjectModalOpen);
  const setOpen = useWorkspaceStore((s) => s.setNewProjectModalOpen);

  const [templateGroup, setTemplateGroup] = useState<TemplateGroup>('mechanical');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(STARTER_TEMPLATES[0].id);
  const [prompt, setPrompt] = useState(STARTER_TEMPLATES[0].prompt);
  const [title, setTitle] = useState('');
  const [unitSystem, setUnitSystem] = useState<UnitSystem>('SI');
  const [objective, setObjective] = useState<OptimizationObjective>('balanced_safety');
  const [autoOptimize, setAutoOptimize] = useState(true);
  const [runInternetResearch, setRunInternetResearch] = useState(false);
  const [researchIntensity, setResearchIntensity] = useState<ResearchIntensity>('standard');
  const [attachedFiles, setAttachedFiles] = useState<UploadedIntakeFile[]>([]);

  const [interpretation, setInterpretation] = useState<ParsedAssignmentResponse | null>(null);
  const [parsing, setParsing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const visibleTemplates =
    templateGroup === 'all'
      ? STARTER_TEMPLATES
      : STARTER_TEMPLATES.filter((t) => t.group === templateGroup);

  const handleFilesSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    if (fileList.length === 0) return;

    const loaded: UploadedIntakeFile[] = [];
    for (const file of fileList.slice(0, 6)) {
      const dot = file.name.lastIndexOf('.');
      const ext = dot >= 0 ? file.name.slice(dot).toLowerCase() : '';
      if (TEXT_EXTENSIONS.has(ext) && file.size < 250_000) {
        const textContent = await file.text();
        loaded.push({
          filename: file.name,
          mimeType: file.type || 'text/plain',
          textContent,
        });
      } else {
        const base64Content = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            const raw = String(reader.result || '');
            resolve(raw.includes(',') ? raw.split(',')[1] : raw);
          };
          reader.readAsDataURL(file);
        });
        loaded.push({
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          base64Content,
        });
      }
    }
    setAttachedFiles((prev) => [...prev, ...loaded].slice(0, 8));
    setInterpretation(null);
  };

  const handleInterpret = async (): Promise<ParsedAssignmentResponse | null> => {
    setError(null);
    setParsing(true);
    try {
      const res = await api.parseAssignment(prompt, '', attachedFiles);
      setTitle(res.title);
      setInterpretation(res);
      return res;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Engineering intake parsing failed.');
      return null;
    } finally {
      setParsing(false);
    }
  };

  const handleLaunch = async () => {
    setError(null);
    setCreating(true);
    try {
      const activeInterp = interpretation ?? (await handleInterpret());
      if (!activeInterp) {
        setCreating(false);
        return;
      }

      const finalTitle = title.trim() || activeInterp.title || 'Kinetix Engineering Project';
      const res = await api.createProject({
        title: finalTitle,
        description: prompt,
        discipline: activeInterp.discipline,
        domain_type: activeInterp.domain_type,
        unit_system: unitSystem,
        classification: activeInterp.classification,
        parameters: activeInterp.parameters,
        requirements: activeInterp.requirements,
        ai_recommendations: activeInterp.ai_recommendations,
        autoOptimize,
        runInternetResearch,
        researchIntensity,
        objective,
      });
      setOpen(false);
      setInterpretation(null);
      setAttachedFiles([]);
      onProjectCreated(res.project.project.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create engineering project.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Start a New Engineering Project
            </h2>
            <p className="text-xs text-slate-500">
              Choose a Mechanical, Structural, or Product Design starter template or describe your own requirements in plain language.
            </p>
          </div>
          <button onClick={() => setOpen(false)} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4 text-xs">
          {/* Categorized Starter Templates */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] font-medium text-slate-600">Starter Templates by Discipline</div>
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-md">
                {[
                  { id: 'mechanical', label: 'Mechanical' },
                  { id: 'structural', label: 'Structural' },
                  { id: 'product', label: 'Product Design' },
                  { id: 'all', label: 'All Templates' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTemplateGroup(tab.id as TemplateGroup)}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap transition-colors ${
                      templateGroup === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {visibleTemplates.map((tpl) => {
                const active = selectedTemplateId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => {
                      setSelectedTemplateId(tpl.id);
                      setPrompt(tpl.prompt);
                      setTitle('');
                      setInterpretation(null);
                    }}
                    className={`p-3 border rounded-md text-left transition-colors ${
                      active
                        ? 'border-sky-600 bg-sky-50/60'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="font-semibold text-slate-900">{tpl.label}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">{tpl.summary}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="block">
            <span className="font-medium text-slate-800">
              Design Brief, Loads, Dimensions &amp; Standards
            </span>
            <textarea
              rows={4}
              value={prompt}
              onChange={(e) => {
                setPrompt(e.target.value);
                setInterpretation(null);
              }}
              placeholder="Describe what you want to engineer in plain language (loads, dimensions, materials, operating conditions, codes)..."
              className="mt-1 w-full px-3 py-2 border border-slate-300 rounded focus:outline-none focus:border-sky-600 leading-relaxed"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block sm:col-span-1">
              <span className="font-medium text-slate-800">Project Title (Optional)</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Auto-named from brief"
                className="mt-1 w-full px-3 py-2 border border-slate-300 rounded"
              />
            </label>

            <label className="block">
              <span className="font-medium text-slate-800">Display Units</span>
              <select
                value={unitSystem}
                onChange={(e) => setUnitSystem(e.target.value as UnitSystem)}
                className="mt-1 w-full px-3 py-2 border border-slate-300 rounded bg-white"
              >
                <option value="SI">SI Metric (mm, MPa, kW, °C)</option>
                <option value="Imperial">Imperial (in, psi, hp, °F)</option>
              </select>
            </label>

            <label className="block">
              <span className="font-medium text-slate-800">Optimization Goal</span>
              <select
                value={objective}
                onChange={(e) => setObjective(e.target.value as OptimizationObjective)}
                className="mt-1 w-full px-3 py-2 border border-slate-300 rounded bg-white"
              >
                <option value="balanced_safety">Balanced Safety &amp; Compliance</option>
                <option value="min_mass">Minimize Mass / Structural Weight</option>
                <option value="min_cost">Minimize Material &amp; Unit Cost</option>
                <option value="thermal_efficiency">Maximize Thermal Margin</option>
              </select>
            </label>
          </div>

          {/* Multi-file engineering document / CAD / BIM upload */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 px-3 py-2 border border-dashed border-slate-300 rounded cursor-pointer hover:border-sky-500 hover:bg-slate-50 text-slate-700">
              <FileUp className="w-3.5 h-3.5 text-sky-600" />
              <span>Attach Reference Files (STEP, IGES, GLB, STL, OBJ, DXF, IFC, PDF, CSV, XLSX, PNG)</span>
              <input
                type="file"
                multiple
                accept=".txt,.csv,.json,.stp,.step,.igs,.iges,.stl,.obj,.glb,.dxf,.dwg,.ifc,.pdf,.docx,.xlsx,.png,.jpg,.jpeg"
                onChange={handleFilesSelected}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={handleInterpret}
              disabled={parsing || prompt.trim().length < 5}
              className="inline-flex items-center gap-1.5 px-4 py-2 border border-sky-600 bg-sky-50 text-sky-900 hover:bg-sky-100 disabled:opacity-50 rounded font-medium"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{parsing ? 'Analyzing Scope...' : 'Preview Disciplines & Plan'}</span>
            </button>
          </div>

          {attachedFiles.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {attachedFiles.map((f, idx) => (
                <div
                  key={`${f.filename}-${idx}`}
                  className="inline-flex items-center gap-2 px-2.5 py-1 border border-slate-200 bg-slate-50 rounded text-[11px] font-mono text-slate-700"
                >
                  <span>{f.filename}</span>
                  <button
                    type="button"
                    onClick={() => setAttachedFiles((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Universal Interpretation Preview */}
          {interpretation && (
            <div className="border border-slate-200 rounded-md bg-slate-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                <div className="font-semibold text-slate-900">
                  Category: <span className="font-mono text-sky-700">{interpretation.classification.project_category}</span>
                  <span className="mx-2 text-slate-300">·</span>
                  <span className="font-mono text-slate-600">
                    Stage: {interpretation.classification.design_stage.replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-slate-500">
                  Intake: {interpretation.intake_mode === 'gemini_ai' ? 'AI Interpretation + Deterministic Checks' : 'Deterministic Engine'}
                </div>
              </div>

              <p className="text-slate-700 leading-relaxed">{interpretation.classification.summary_interpretation}</p>

              {interpretation.classification.is_safety_critical && (
                <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded p-2.5 text-amber-900">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold">Safety-Critical Notice: </span>
                    {interpretation.classification.safety_review_notice}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="bg-white border border-slate-200 rounded p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <Layers className="w-3.5 h-3.5 text-sky-600" />
                    <span>Discovered Disciplines ({interpretation.classification.discovered_disciplines.length})</span>
                  </div>
                  <div className="space-y-1">
                    {interpretation.classification.discovered_disciplines.map((d) => (
                      <div key={d.id} className="text-[11px] text-slate-700">
                        <span className="font-medium text-slate-900">{d.name}</span>{' '}
                        <span className="font-mono text-slate-500">({d.role_in_project})</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                    <Cpu className="w-3.5 h-3.5 text-sky-600" />
                    <span>Execution Plan ({interpretation.classification.execution_plan.length} Steps)</span>
                  </div>
                  <div className="space-y-1">
                    {interpretation.classification.execution_plan.map((st) => (
                      <div key={st.step_id} className="text-[11px] text-slate-700 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                        <span className="truncate">{st.order}. {st.title}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-slate-700">
              <input
                type="checkbox"
                checked={autoOptimize}
                onChange={(e) => setAutoOptimize(e.target.checked)}
                className="accent-sky-600"
              />
              <span>Automatically size geometry to meet safety factor targets</span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-slate-700">
                <input
                  type="checkbox"
                  checked={runInternetResearch}
                  onChange={(e) => setRunInternetResearch(e.target.checked)}
                  className="accent-sky-600"
                />
                <span>Include cited online standards &amp; datasheet research during creation</span>
              </label>
              {runInternetResearch && (
                <select
                  value={researchIntensity}
                  onChange={(e) => setResearchIntensity(e.target.value as ResearchIntensity)}
                  className="px-2.5 py-1 border border-slate-300 rounded bg-white text-xs"
                >
                  <option value="standard">Standard Intensity</option>
                  <option value="deep">Deep Intensity</option>
                  <option value="extensive">Extensive Intensity</option>
                  <option value="maximum">Maximum Available</option>
                </select>
              )}
            </div>
          </div>

          {error && <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2.5">{error}</div>}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="px-4 py-2 text-xs font-medium text-slate-700 hover:text-slate-900"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleLaunch}
            disabled={creating || parsing || prompt.trim().length < 5}
            className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-medium rounded"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{creating ? 'Building Model & Running Checks...' : 'Create Project'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
