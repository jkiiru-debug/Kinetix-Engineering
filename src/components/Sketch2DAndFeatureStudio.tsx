import { useMemo, useState, type ChangeEvent, type MouseEvent } from 'react';
import {
  Box,
  Circle,
  Compass,
  FileUp,
  Layers,
  Minus,
  PencilRuler,
  Plus,
  Spline,
  Square,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import type {
  CADComponentSpec,
  CADFeatureOperationType,
  SketchConstraint,
  SketchConstraintType,
  SketchEntity,
  SketchEntityType,
  SketchPlane,
  SketchProfile,
} from '../types/engineering';

interface Sketch2DAndFeatureStudioProps {
  projectId: string;
  components: CADComponentSpec[];
  canEdit: boolean;
  onMutated: () => Promise<void>;
}

const CONSTRAINTS_LIST: Array<{ id: SketchConstraintType; label: string }> = [
  { id: 'horizontal', label: 'Horiz' },
  { id: 'vertical', label: 'Vert' },
  { id: 'coincident', label: 'Coincid' },
  { id: 'tangent', label: 'Tangent' },
  { id: 'parallel', label: 'Parallel' },
  { id: 'perpendicular', label: 'Perp' },
  { id: 'concentric', label: 'Conc' },
  { id: 'equal_length', label: 'Equal' },
  { id: 'symmetry', label: 'Symm' },
  { id: 'distance', label: 'Dist' },
  { id: 'angle', label: 'Angle' },
  { id: 'radius', label: 'Radius' },
];

const FEATURE_OPS: Array<{ id: CADFeatureOperationType; label: string }> = [
  { id: 'extrude', label: 'Extrude Boss' },
  { id: 'revolve', label: 'Revolve Profile' },
  { id: 'sweep', label: 'Sweep Path' },
  { id: 'loft', label: 'Loft Sections' },
  { id: 'boolean_cut', label: 'Boolean Cut' },
  { id: 'boolean_union', label: 'Boolean Union' },
  { id: 'hole', label: 'Drilled Hole' },
  { id: 'fillet', label: 'Edge Fillet' },
  { id: 'chamfer', label: 'Edge Chamfer' },
  { id: 'shell', label: 'Shell Wall' },
  { id: 'rib', label: 'Structural Rib' },
  { id: 'thread', label: 'ISO Thread' },
  { id: 'pattern', label: 'Linear Pattern' },
  { id: 'mirror', label: 'Mirror Feature' },
  { id: 'sheet_metal_bend', label: 'Sheet Metal Bend' },
];

export function Sketch2DAndFeatureStudio({
  projectId,
  components,
  canEdit,
  onMutated,
}: Sketch2DAndFeatureStudioProps) {
  const [plane, setPlane] = useState<SketchPlane>('XY');
  const [tool, setTool] = useState<SketchEntityType>('rectangle');
  const [constructionMode, setConstructionMode] = useState(false);
  const [entities, setEntities] = useState<SketchEntity[]>([
    {
      id: 'ent-1',
      type: 'rectangle',
      construction: false,
      points: [
        { x: -45, y: -30 },
        { x: 45, y: 30 },
      ],
    },
  ]);
  const [constraints, setConstraints] = useState<SketchConstraint[]>([
    { id: 'cst-1', type: 'horizontal', entity_ids: ['ent-1'] },
    { id: 'cst-2', type: 'distance', entity_ids: ['ent-1'], value: 90, unit: 'mm' },
  ]);
  const [dofStatus, setDofStatus] = useState<{
    dof_remaining: number;
    constraint_status: SketchProfile['constraint_status'];
    summary: string;
  }>({
    dof_remaining: 0,
    constraint_status: 'fully_constrained',
    summary: 'Profile ready (0 DOF remaining).',
  });

  // 3D Feature builder state
  const [featureOp, setFeatureOp] = useState<CADFeatureOperationType>('extrude');
  const [featureName, setFeatureName] = useState('Custom Parametric Boss');
  const [targetCompId, setTargetCompId] = useState(components[0]?.id ?? '');
  const [dimDepth, setDimDepth] = useState(35);
  const [dimWidth, setDimWidth] = useState(80);
  const [dimRadius, setDimRadius] = useState(12);
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);

  const currentSketch: SketchProfile = useMemo(
    () => ({
      id: `sketch-${plane.toLowerCase()}`,
      name: `${plane} Base Sketch`,
      plane,
      entities,
      constraints,
      dof_remaining: dofStatus.dof_remaining,
      constraint_status: dofStatus.constraint_status,
    }),
    [plane, entities, constraints, dofStatus]
  );

  const runDofSolve = async (nextEntities: SketchEntity[], nextConstraints: SketchConstraint[]) => {
    try {
      const res = await api.solveSketch(projectId, {
        ...currentSketch,
        entities: nextEntities,
        constraints: nextConstraints,
      });
      setDofStatus({
        dof_remaining: res.dof_remaining,
        constraint_status: res.constraint_status,
        summary: res.summary,
      });
    } catch {
      // Non-blocking fallback
    }
  };

  const handleCanvasClick = (ev: MouseEvent<SVGSVGElement>) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    const cx = Math.round(((ev.clientX - rect.left) / rect.width) * 200 - 100);
    const cy = Math.round(-(((ev.clientY - rect.top) / rect.height) * 140 - 70));
    const id = `ent-${entities.length + 1}`;
    let newEnt: SketchEntity;
    if (tool === 'circle') {
      newEnt = { id, type: 'circle', construction: constructionMode, points: [{ x: cx, y: cy }], radius_mm: 18 };
    } else if (tool === 'arc') {
      newEnt = {
        id,
        type: 'arc',
        construction: constructionMode,
        points: [{ x: cx, y: cy }],
        radius_mm: 22,
        start_angle_deg: 0,
        end_angle_deg: 180,
      };
    } else if (tool === 'rectangle') {
      newEnt = {
        id,
        type: 'rectangle',
        construction: constructionMode,
        points: [
          { x: cx - 20, y: cy - 15 },
          { x: cx + 20, y: cy + 15 },
        ],
      };
    } else if (tool === 'polygon') {
      newEnt = { id, type: 'polygon', construction: constructionMode, points: [{ x: cx, y: cy }], radius_mm: 20, sides: 6 };
    } else if (tool === 'ellipse') {
      newEnt = { id, type: 'ellipse', construction: constructionMode, points: [{ x: cx, y: cy }], rx_mm: 26, ry_mm: 14 };
    } else if (tool === 'spline') {
      newEnt = {
        id,
        type: 'spline',
        construction: constructionMode,
        points: [
          { x: cx - 25, y: cy },
          { x: cx, y: cy + 18 },
          { x: cx + 25, y: cy - 8 },
        ],
      };
    } else {
      newEnt = {
        id,
        type: 'line',
        construction: constructionMode,
        points: [
          { x: cx - 24, y: cy },
          { x: cx + 24, y: cy },
        ],
      };
    }
    const nextEntities = [...entities, newEnt];
    setEntities(nextEntities);
    runDofSolve(nextEntities, constraints);
  };

  const apply2DUtility = (kind: 'offset' | 'mirror' | 'pattern' | 'trim') => {
    if (entities.length === 0) return;
    let nextEntities = [...entities];
    if (kind === 'offset') {
      const last = entities[entities.length - 1];
      nextEntities.push({
        ...last,
        id: `ent-${entities.length + 1}`,
        points: last.points.map((p) => ({ x: p.x + 10, y: p.y + 10 })),
        radius_mm: last.radius_mm ? last.radius_mm + 6 : undefined,
      });
    } else if (kind === 'mirror') {
      const last = entities[entities.length - 1];
      nextEntities.push({
        ...last,
        id: `ent-${entities.length + 1}`,
        points: last.points.map((p) => ({ x: -p.x, y: p.y })),
      });
    } else if (kind === 'pattern') {
      const last = entities[entities.length - 1];
      nextEntities.push({
        ...last,
        id: `ent-${entities.length + 1}`,
        points: last.points.map((p) => ({ x: p.x + 32, y: p.y })),
      });
    } else if (kind === 'trim' && entities.length > 1) {
      nextEntities = entities.slice(0, -1);
    }
    setEntities(nextEntities);
    runDofSolve(nextEntities, constraints);
  };

  const addConstraint = (type: SketchConstraintType) => {
    const targetIds = entities.slice(-2).map((e) => e.id);
    if (targetIds.length === 0) return;
    const nextConstraints: SketchConstraint[] = [
      ...constraints,
      {
        id: `cst-${constraints.length + 1}`,
        type,
        entity_ids: targetIds,
        value: type === 'distance' || type === 'radius' ? 25 : type === 'angle' ? 90 : undefined,
      },
    ];
    setConstraints(nextConstraints);
    runDofSolve(entities, nextConstraints);
  };

  const handleApply3DFeature = async () => {
    if (!canEdit) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await api.appendFeatureOperation(projectId, {
        operation_type: featureOp,
        component_name: featureName.trim() || undefined,
        target_component_id: targetCompId || components[0]?.id,
        parameters: {
          depth_mm: dimDepth,
          width_mm: dimWidth,
          height_mm: Math.round(dimWidth * 0.75),
          diameter_mm: dimRadius * 2,
          radius_mm: dimRadius,
          wall_thickness_mm: Math.max(2, dimRadius * 0.4),
          count: 2,
          spacing_mm: 75,
        },
        sketch: currentSketch,
      });
      await onMutated();
      setStatusMsg({
        tone: 'ok',
        text: `Recorded ${res.newEvent.operation_label} in Rev ${res.history.revision_number}.`,
      });
    } catch (err) {
      setStatusMsg({ tone: 'err', text: err instanceof Error ? err.message : '3D feature failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleImportCAD = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file || !canEdit) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const textContent = await file.text();
      const res = await api.importCADFile(projectId, {
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        textContent: textContent.slice(0, 290000),
      });
      await onMutated();
      setStatusMsg({
        tone: 'ok',
        text: `Imported ${file.name} (${res.history.history_origin.replace(/_/g, ' ')}).`,
      });
    } catch (err) {
      setStatusMsg({ tone: 'err', text: err instanceof Error ? err.message : 'CAD file import failed.' });
    } finally {
      setBusy(false);
      ev.target.value = '';
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-4 text-xs">
      {/* 2D Parametric Sketcher */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-semibold text-slate-900">
            <PencilRuler className="w-4 h-4 text-sky-600" />
            <span>2D Parametric Sketcher</span>
          </div>
          <div className="flex items-center gap-1 border border-slate-300 rounded overflow-hidden font-mono text-[11px]">
            {(['XY', 'XZ', 'YZ'] as SketchPlane[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPlane(p)}
                className={`px-2 py-0.5 ${plane === p ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        {/* Entity Toolbar */}
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'line', label: 'Line', Icon: Minus },
              { id: 'circle', label: 'Circle', Icon: Circle },
              { id: 'arc', label: 'Arc', Icon: Compass },
              { id: 'rectangle', label: 'Rect', Icon: Square },
              { id: 'polygon', label: 'Poly', Icon: Box },
              { id: 'spline', label: 'Spline', Icon: Spline },
              { id: 'ellipse', label: 'Ellipse', Icon: Circle },
            ] as Array<{ id: SketchEntityType; label: string; Icon: typeof Minus }>
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTool(id)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] ${
                tool === id
                  ? 'bg-sky-600 border-sky-600 text-white'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Icon className="w-3 h-3" />
              <span>{label}</span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => setConstructionMode((c) => !c)}
            className={`px-2 py-1 rounded border text-[11px] font-mono ${
              constructionMode
                ? 'bg-amber-50 border-amber-400 text-amber-800'
                : 'bg-white border-slate-200 text-slate-600'
            }`}
          >
            Constr
          </button>
        </div>

        {/* Interactive SVG Sketch Canvas */}
        <div className="border border-slate-300 rounded bg-slate-950 overflow-hidden">
          <svg
            viewBox="-100 -70 200 140"
            onClick={handleCanvasClick}
            className="w-full h-40 cursor-crosshair select-none"
          >
            <defs>
              <pattern id="sketch-grid" width="20" height="20" patternUnits="userSpaceOnUse">
                <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#1e293b" strokeWidth="0.6" />
              </pattern>
            </defs>
            <rect x="-100" y="-70" width="200" height="140" fill="url(#sketch-grid)" />
            <line x1="-100" y1="0" x2="100" y2="0" stroke="#334155" strokeWidth="0.7" />
            <line x1="0" y1="-70" x2="0" y2="70" stroke="#334155" strokeWidth="0.7" />
            {entities.map((ent) => {
              const stroke = ent.construction ? '#f59e0b' : '#38bdf8';
              const dash = ent.construction ? '3 2' : undefined;
              const p0 = ent.points[0] ?? { x: 0, y: 0 };
              const p1 = ent.points[1] ?? { x: p0.x + 30, y: p0.y + 20 };
              if (ent.type === 'circle') {
                return (
                  <circle
                    key={ent.id}
                    cx={p0.x}
                    cy={-p0.y}
                    r={ent.radius_mm ?? 18}
                    fill="none"
                    stroke={stroke}
                    strokeWidth="1.2"
                    strokeDasharray={dash}
                  />
                );
              }
              if (ent.type === 'ellipse') {
                return (
                  <ellipse
                    key={ent.id}
                    cx={p0.x}
                    cy={-p0.y}
                    rx={ent.rx_mm ?? 26}
                    ry={ent.ry_mm ?? 14}
                    fill="none"
                    stroke={stroke}
                    strokeWidth="1.2"
                    strokeDasharray={dash}
                  />
                );
              }
              if (ent.type === 'rectangle') {
                const x = Math.min(p0.x, p1.x);
                const y = Math.min(-p0.y, -p1.y);
                const w = Math.abs(p1.x - p0.x);
                const h = Math.abs(p1.y - p0.y);
                return (
                  <rect
                    key={ent.id}
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    fill="none"
                    stroke={stroke}
                    strokeWidth="1.2"
                    strokeDasharray={dash}
                  />
                );
              }
              return (
                <line
                  key={ent.id}
                  x1={p0.x}
                  y1={-p0.y}
                  x2={p1.x}
                  y2={-p1.y}
                  stroke={stroke}
                  strokeWidth="1.2"
                  strokeDasharray={dash}
                />
              );
            })}
          </svg>
        </div>

        {/* 2D Utilities & DOF Readout */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1">
            {(['offset', 'mirror', 'pattern', 'trim'] as const).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => apply2DUtility(u)}
                className="px-2 py-0.5 border border-slate-300 rounded bg-white hover:bg-slate-50 text-slate-700 capitalize"
              >
                {u}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setEntities([]);
                setConstraints([]);
                runDofSolve([], []);
              }}
              title="Clear sketch"
              className="p-1 text-slate-500 hover:text-red-600"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
          <span
            className={`font-mono tabular-nums ${
              dofStatus.constraint_status === 'fully_constrained'
                ? 'text-emerald-700'
                : dofStatus.constraint_status === 'over_constrained'
                  ? 'text-red-700'
                  : 'text-amber-700'
            }`}
          >
            DOF: {dofStatus.dof_remaining} ({dofStatus.constraint_status.replace(/_/g, ' ')})
          </span>
        </div>

        {/* 12 Constraints Strip */}
        <div className="grid grid-cols-4 gap-1">
          {CONSTRAINTS_LIST.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => addConstraint(c.id)}
              className="px-1.5 py-1 border border-slate-200 rounded bg-slate-50 hover:bg-sky-50 hover:border-sky-300 text-[10px] font-mono text-slate-700 truncate"
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3D Feature Modeling Builder */}
      <div className="pt-3 border-t border-slate-200 space-y-2.5">
        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
          <Layers className="w-4 h-4 text-sky-600" />
          <span>3D Parametric Feature Operation</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-600">Operation</span>
            <select
              value={featureOp}
              onChange={(e) => setFeatureOp(e.target.value as CADFeatureOperationType)}
              className="px-2 py-1.5 border border-slate-300 rounded bg-white text-slate-900 text-xs"
            >
              {FEATURE_OPS.map((op) => (
                <option key={op.id} value={op.id}>
                  {op.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-600">Target Body</span>
            <select
              value={targetCompId}
              onChange={(e) => setTargetCompId(e.target.value)}
              className="px-2 py-1.5 border border-slate-300 rounded bg-white text-slate-900 text-xs"
            >
              {components.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-[10px] font-mono text-slate-500">Depth/Len (mm)</span>
            <input
              type="number"
              value={dimDepth}
              onChange={(e) => setDimDepth(Number(e.target.value))}
              className="px-2 py-1 border border-slate-300 rounded font-mono text-xs tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[10px] font-mono text-slate-500">Width (mm)</span>
            <input
              type="number"
              value={dimWidth}
              onChange={(e) => setDimWidth(Number(e.target.value))}
              className="px-2 py-1 border border-slate-300 rounded font-mono text-xs tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[10px] font-mono text-slate-500">Radius/Wall (mm)</span>
            <input
              type="number"
              value={dimRadius}
              onChange={(e) => setDimRadius(Number(e.target.value))}
              className="px-2 py-1 border border-slate-300 rounded font-mono text-xs tabular-nums"
            />
          </label>
        </div>

        <input
          type="text"
          value={featureName}
          onChange={(e) => setFeatureName(e.target.value)}
          placeholder="Feature name"
          className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs text-slate-900"
        />

        <button
          type="button"
          disabled={!canEdit || busy}
          onClick={handleApply3DFeature}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded font-medium disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{busy ? 'Executing Kernel…' : canEdit ? 'Execute Feature & Record History' : 'Sign In to Edit CAD'}</span>
        </button>
      </div>

      {/* Neutral CAD File Import + History Reconstruction */}
      <div className="pt-3 border-t border-slate-200 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-900">Import CAD &amp; Reconstruct History</span>
          <span className="font-mono text-[10px] text-slate-500">STEP · IGES · DXF · STL · OBJ · IFC</span>
        </div>
        <label
          className={`flex items-center justify-center gap-2 px-3 py-2 border border-dashed border-slate-300 rounded cursor-pointer hover:bg-slate-50 ${
            !canEdit || busy ? 'opacity-50 pointer-events-none' : ''
          }`}
        >
          <FileUp className="w-4 h-4 text-sky-600" />
          <span className="text-slate-700 font-medium">Upload CAD File (AI Reconstructed History)</span>
          <input
            type="file"
            accept=".stp,.step,.igs,.iges,.dxf,.stl,.obj,.ifc"
            onChange={handleImportCAD}
            className="hidden"
          />
        </label>
      </div>

      {statusMsg && (
        <div
          className={`px-2.5 py-2 rounded border text-[11px] ${
            statusMsg.tone === 'err'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          {statusMsg.text}
        </div>
      )}
    </div>
  );
}
