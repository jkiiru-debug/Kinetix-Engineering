import { useEffect, useMemo, useRef, useState, type MouseEvent, type WheelEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Maximize2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  SkipBack,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { api } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type {
  DesignHistoryEvent,
  DesignParameters,
  DiagramDimensionCallout,
  DiagramShapeElement,
  DiagramViewType,
  MaterialSpec,
  RevisionRecord,
} from '../types/engineering';
import { CADViewport3D } from './CADViewport3D';
import { ProvenanceTag, StatusText } from './ProvenanceBadge';
import { Sketch2DAndFeatureStudio } from './Sketch2DAndFeatureStudio';

interface SystematicDiagramStudioProps {
  projectId: string;
  projectTitle: string;
  revision: RevisionRecord;
  materials: MaterialSpec[];
  historyEvents: DesignHistoryEvent[];
  canEdit: boolean;
  isBusy: boolean;
  onRegenerate: (params: Partial<DesignParameters>, summary: string) => Promise<void>;
  onMutated: () => Promise<void>;
  onOpen3DWorkspace: () => void;
}

type DraftingSpeed = '0.5' | '1' | '2' | 'instant';

const BASE_STEP_DURATION_MS = 3200; // 1x Normal Human Speed (~3.2s per step -> ~16s total for 5 steps)
const STROKE_END_FRAC = 0.58; // 0..0.58 progressive vector path tracing
const ANNOT_END_FRAC = 0.78; // 0.58..0.78 hatch fill, extension lines & callouts; 0.78..1.00 natural reading pause

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, val));
}

function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp01(t);
}

function estimateShapeStrokeLength(sh: DiagramShapeElement): number {
  if (sh.kind === 'rect' || sh.kind === 'hatch_rect') {
    return 2 * ((sh.width ?? 20) + (sh.height ?? 20));
  }
  if (sh.kind === 'circle') {
    return 2 * Math.PI * (sh.r ?? 12);
  }
  if (sh.kind === 'polygon' && sh.points) {
    const nums = sh.points
      .trim()
      .split(/[\s,]+/)
      .map(Number)
      .filter((n) => Number.isFinite(n));
    let total = 0;
    for (let i = 0; i + 3 < nums.length; i += 2) {
      total += Math.hypot(nums[i + 2] - nums[i], nums[i + 3] - nums[i + 1]);
    }
    return Math.max(40, total);
  }
  if (sh.kind === 'path' && sh.d) {
    return 320;
  }
  if (sh.kind === 'support_pin' || sh.kind === 'support_roller') {
    return 64;
  }
  return Math.max(24, Math.hypot((sh.x2 ?? 0) - (sh.x1 ?? 0), (sh.y2 ?? 0) - (sh.y1 ?? 0)));
}

interface StrokeWindow {
  start: number;
  end: number;
}

export function SystematicDiagramStudio({
  projectId,
  projectTitle,
  revision,
  materials,
  historyEvents,
  canEdit,
  isBusy,
  onRegenerate,
  onMutated,
  onOpen3DWorkspace,
}: SystematicDiagramStudioProps) {
  const setDiagramStepIndex = useWorkspaceStore((s) => s.setDiagramStepIndex);
  const setSelectedComponentId = useWorkspaceStore((s) => s.setSelectedComponentId);

  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const handler = (ev: MediaQueryListEvent) => setPrefersReducedMotion(ev.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const [viewType, setViewType] = useState<DiagramViewType | undefined>(undefined);
  const [speedMode, setSpeedMode] = useState<DraftingSpeed>('1');
  const [isPlaying, setIsPlaying] = useState(false);
  const [draftProgress, setDraftProgress] = useState(0);
  const [focusedStep, setFocusedStep] = useState<number | null>(null);

  const [showCenterlines, setShowCenterlines] = useState(true);
  const [showDatums, setShowDatums] = useState(true);
  const [showDimBadges, setShowDimBadges] = useState(true);
  const [split3D, setSplit3D] = useState(true);
  const [sideTab, setSideTab] = useState<'measurements' | 'steps' | 'sketch'>('measurements');

  // Pan & Zoom state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  // Two-way bound dimension draft values & active highlighted dimension
  const [draftValues, setDraftValues] = useState<Record<string, number>>({});
  const [selectedDimId, setSelectedDimId] = useState<string | null>(null);
  const [hoveredDimId, setHoveredDimId] = useState<string | null>(null);
  const [selectedMaterialId, setSelectedMaterialId] = useState(revision.cad_spec.parameters.material_id);

  // Track whether refresh came from inline two-way dimension edit vs initial load / view change
  const snapNextLoadRef = useRef(false);
  const lastProjectViewRef = useRef<string>('');

  const diagramQuery = useQuery({
    queryKey: ['diagram', projectId, revision.revision_number, viewType ?? 'auto'],
    queryFn: () => api.getDiagram(projectId, revision.revision_number, viewType),
  });

  const diagram = diagramQuery.data;
  const maxStep = diagram?.steps.length ?? 5;

  // Reset drafts & trigger natural scratch-to-finish playback on initial project/view load
  useEffect(() => {
    if (!diagram) return;
    const init: Record<string, number> = {};
    for (const d of diagram.dimensions) {
      init[d.id] = d.value;
    }
    setDraftValues(init);
    setSelectedMaterialId(revision.cad_spec.parameters.material_id);

    const projectViewKey = `${projectId}:${viewType ?? 'auto'}`;
    const isNewProjectOrView = lastProjectViewRef.current !== projectViewKey;
    lastProjectViewRef.current = projectViewKey;

    if (snapNextLoadRef.current || prefersReducedMotion || speedMode === 'instant') {
      snapNextLoadRef.current = false;
      setDraftProgress(diagram.steps.length);
      setIsPlaying(false);
      setFocusedStep(null);
    } else if (isNewProjectOrView) {
      setDraftProgress(0);
      setFocusedStep(null);
      setIsPlaying(true);
    }
  }, [diagram, projectId, viewType, revision.revision_number, revision.cad_spec.parameters.material_id, prefersReducedMotion, speedMode]);

  // Continuous human-paced requestAnimationFrame drafting loop
  useEffect(() => {
    if (!isPlaying || !diagram || diagram.steps.length === 0) return;
    if (prefersReducedMotion || speedMode === 'instant') {
      setDraftProgress(diagram.steps.length);
      setIsPlaying(false);
      return;
    }

    const mult = speedMode === '0.5' ? 0.5 : speedMode === '2' ? 2.0 : 1.0;
    const stepRatePerMs = mult / BASE_STEP_DURATION_MS;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(80, Math.max(0, now - lastTs));
      lastTs = now;
      let finished = false;
      setDraftProgress((prev) => {
        const next = prev + dt * stepRatePerMs;
        if (next >= diagram.steps.length) {
          finished = true;
          return diagram.steps.length;
        }
        return next;
      });
      if (finished) {
        setIsPlaying(false);
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, diagram, speedMode, prefersReducedMotion]);

  // Compute length-weighted stroke schedules per step so larger outlines draw naturally longer than small holes
  const stepSchedules = useMemo(() => {
    const map = new Map<string, StrokeWindow>();
    if (!diagram) return map;

    for (const st of diagram.steps) {
      const stepNum = st.step_number;
      const items: Array<{ key: string; len: number }> = [];

      for (const cl of diagram.centerlines) {
        if (cl.step_number === stepNum) {
          items.push({
            key: `cl:${cl.id}`,
            len: Math.max(24, Math.hypot(cl.x2 - cl.x1, cl.y2 - cl.y1) * 0.75),
          });
        }
      }
      for (const sh of diagram.shapes) {
        if (sh.step_number === stepNum) {
          items.push({
            key: `sh:${sh.id}`,
            len: estimateShapeStrokeLength(sh),
          });
        }
      }

      if (items.length === 0) continue;
      const totalLen = items.reduce((acc, it) => acc + it.len, 0);
      let cursor = 0;
      const n = items.length;
      for (let i = 0; i < n; i++) {
        const frac = items[i].len / totalLen;
        const rawStart = cursor * STROKE_END_FRAC;
        const rawEnd = (cursor + frac) * STROKE_END_FRAC;
        // Slight natural overlap between strokes within the same step
        const overlap = n > 1 ? Math.min(0.035, (rawEnd - rawStart) * 0.22) : 0;
        map.set(items[i].key, {
          start: Math.max(0, rawStart - (i > 0 ? overlap : 0)),
          end: Math.min(STROKE_END_FRAC, rawEnd + (i < n - 1 ? overlap * 0.4 : 0)),
        });
        cursor += frac;
      }
    }

    return map;
  }, [diagram]);

  // Active drafting step derived from continuous timeline or explicit step focus
  const liveStepNumber = useMemo(() => {
    if (!diagram || diagram.steps.length === 0) return 0;
    if (focusedStep !== null) return focusedStep;
    if (draftProgress <= 0.001) return 0;
    if (draftProgress >= diagram.steps.length - 0.001) {
      return isPlaying ? diagram.steps.length : 0;
    }
    return Math.min(diagram.steps.length, Math.floor(draftProgress) + 1);
  }, [diagram, draftProgress, focusedStep, isPlaying]);

  const stepLocalFrac = useMemo(() => {
    if (liveStepNumber <= 0) return 1;
    return clamp01(draftProgress - (liveStepNumber - 1));
  }, [draftProgress, liveStepNumber]);

  const inReadingPause =
    isPlaying &&
    liveStepNumber > 0 &&
    stepLocalFrac >= ANNOT_END_FRAC &&
    stepLocalFrac < 0.999;

  // Keep global store & 3D selection synchronized with live drafting step
  useEffect(() => {
    setDiagramStepIndex(liveStepNumber);
    if (!diagram || liveStepNumber <= 0) return;
    const stepObj = diagram.steps.find((s) => s.step_number === liveStepNumber);
    if (stepObj && stepObj.component_ids.length > 0) {
      setSelectedComponentId(stepObj.component_ids[0]);
    }
  }, [diagram, liveStepNumber, setDiagramStepIndex, setSelectedComponentId]);

  const activeStep = useMemo(() => {
    if (!diagram || liveStepNumber <= 0) return null;
    return diagram.steps.find((s) => s.step_number === liveStepNumber) ?? null;
  }, [diagram, liveStepNumber]);

  const selectedDim: DiagramDimensionCallout | null = useMemo(() => {
    if (!diagram || !selectedDimId) return null;
    return diagram.dimensions.find((d) => d.id === selectedDimId) ?? null;
  }, [diagram, selectedDimId]);

  const hasPendingChanges = useMemo(() => {
    if (!diagram) return false;
    if (selectedMaterialId !== revision.cad_spec.parameters.material_id) return true;
    return diagram.dimensions.some((d) => {
      const v = draftValues[d.id];
      return typeof v === 'number' && Math.abs(v - d.value) > 1e-6;
    });
  }, [diagram, draftValues, selectedMaterialId, revision.cad_spec.parameters.material_id]);

  const commitDimensionUpdates = async (singleDim?: DiagramDimensionCallout, overrideValue?: number) => {
    if (!diagram || !canEdit) return;
    const currentParams = revision.cad_spec.parameters;
    const nextParams: Partial<DesignParameters> = {};
    const nextUniv = { ...(currentParams.universal_params ?? {}) };
    let univChanged = false;
    const changedLabels: string[] = [];

    if (selectedMaterialId !== currentParams.material_id) {
      nextParams.material_id = selectedMaterialId;
      changedLabels.push(`material=${selectedMaterialId}`);
    }

    const targets = singleDim ? [singleDim] : diagram.dimensions;
    for (const d of targets) {
      if (!d.editable) continue;
      const newVal = singleDim && overrideValue !== undefined ? overrideValue : draftValues[d.id];
      if (typeof newVal !== 'number' || !Number.isFinite(newVal)) continue;
      if (Math.abs(newVal - d.value) < 1e-6 && !singleDim) continue;

      if (d.is_universal || nextUniv[d.param_key]) {
        const existing = nextUniv[d.param_key];
        if (existing) {
          nextUniv[d.param_key] = { ...existing, value: newVal, provenance: 'user_provided' };
          univChanged = true;
          changedLabels.push(`${d.short_label}=${newVal}${d.unit}`);
        }
      } else {
        (nextParams as Record<string, unknown>)[d.param_key] = newVal;
        changedLabels.push(`${d.short_label}=${newVal}${d.unit}`);
      }
    }

    if (univChanged) {
      nextParams.universal_params = nextUniv;
    }
    if (changedLabels.length === 0) return;

    // Snap straight to finished drawing after two-way parameter edits so updated numbers & 3D reflect immediately
    snapNextLoadRef.current = true;
    setIsPlaying(false);
    setFocusedStep(null);
    await onRegenerate(nextParams, `Diagram measurements updated (${changedLabels.join(', ')})`);
  };

  const handleWheel = (e: WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    setZoom((z) => Math.max(0.55, Math.min(3.0, Number((z * factor).toFixed(2)))));
  };

  const handleMouseDown = (e: MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    dragRef.current = { active: true, startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y };
  };

  const handleMouseMove = (e: MouseEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return;
    const dx = (e.clientX - dragRef.current.startX) / zoom;
    const dy = (e.clientY - dragRef.current.startY) / zoom;
    setPan({ x: dragRef.current.origX + dx, y: dragRef.current.origY + dy });
  };

  const handleMouseUp = () => {
    dragRef.current.active = false;
  };

  const handlePlayToggle = () => {
    if (!diagram) return;
    setFocusedStep(null);
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (speedMode === 'instant') {
      setSpeedMode('1');
    }
    if (draftProgress >= maxStep - 0.02) {
      setDraftProgress(0);
    }
    setIsPlaying(true);
  };

  const handleReplay = () => {
    if (!diagram) return;
    setFocusedStep(null);
    if (speedMode === 'instant') {
      setSpeedMode('1');
    }
    setDraftProgress(0);
    setIsPlaying(!prefersReducedMotion);
    if (prefersReducedMotion) {
      setDraftProgress(maxStep);
    }
  };

  const handleStepBack = () => {
    setIsPlaying(false);
    const currentWhole = Math.ceil(draftProgress - 0.02);
    const target = Math.max(0, currentWhole - 1);
    setDraftProgress(target);
    setFocusedStep(target > 0 ? target : null);
  };

  const handleStepForward = () => {
    setIsPlaying(false);
    const currentWhole = Math.floor(draftProgress + 0.02);
    const target = Math.min(maxStep, currentWhole + 1);
    setDraftProgress(target);
    setFocusedStep(target);
  };

  const handleSelectStepNumber = (stepNum: number) => {
    setIsPlaying(false);
    setDraftProgress(stepNum);
    setFocusedStep(stepNum);
  };

  const handleSelectSpeed = (nextSpeed: DraftingSpeed) => {
    setSpeedMode(nextSpeed);
    if (nextSpeed === 'instant') {
      setIsPlaying(false);
      setFocusedStep(null);
      setDraftProgress(maxStep);
    }
  };

  // Helper returning per-item progressive drafting parameters
  const getElementDrawState = (key: string, stepNum: number) => {
    const uStep = clamp01(draftProgress - (stepNum - 1));
    if (uStep <= 0.0001) {
      return { visible: false, strokeFrac: 0, fillOpacity: 0, annotFrac: 0, isCurrentStep: false };
    }
    if (uStep >= 0.999) {
      return {
        visible: true,
        strokeFrac: 1,
        fillOpacity: 1,
        annotFrac: 1,
        isCurrentStep: liveStepNumber === stepNum,
      };
    }

    const win = stepSchedules.get(key) ?? { start: 0, end: STROKE_END_FRAC };
    const rawStroke = clamp01((uStep - win.start) / Math.max(0.05, win.end - win.start));
    const strokeFrac = easeInOutCubic(rawStroke);
    const fillOpacity = clamp01((uStep - STROKE_END_FRAC) / 0.12);
    const annotFrac = clamp01((uStep - STROKE_END_FRAC) / (ANNOT_END_FRAC - STROKE_END_FRAC));

    return {
      visible: rawStroke > 0.001,
      strokeFrac,
      fillOpacity,
      annotFrac,
      isCurrentStep: liveStepNumber === stepNum,
    };
  };

  if (diagramQuery.isLoading || !diagram) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-xs text-slate-500">
        Generating human-paced vector drafting sheet and instructions...
      </div>
    );
  }

  // Reveal PASS/WARN/FAIL status checks on critical dimensions during Step 5 verification or completed sheet
  const statusBadgesRevealed = showDimBadges && draftProgress >= maxStep - 0.25;
  const pctComplete = Math.round((draftProgress / Math.max(1, maxStep)) * 100);
  const currentPhaseLabel =
    draftProgress <= 0.01
      ? 'Blank Canvas'
      : draftProgress >= maxStep - 0.01
        ? 'Completed Drawing'
        : inReadingPause
          ? `Reading Pause · Step ${liveStepNumber}/${maxStep}`
          : stepLocalFrac <= STROKE_END_FRAC
            ? `Drafting Geometry · Step ${liveStepNumber}/${maxStep}`
            : `Annotating Dimensions · Step ${liveStepNumber}/${maxStep}`;

  return (
    <div className="space-y-4">
      {/* Studio Top Bar: View Type, 3D Sync & Annotated Drawing Exports */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <div className="text-sm font-semibold text-slate-900">Guided Live Drafting &amp; Instruction Studio</div>
            <div className="text-[11px] font-mono text-slate-500 flex flex-wrap items-center gap-2">
              <span>{diagram.projection}</span>
              <span aria-hidden="true">·</span>
              <span>Scale {diagram.scale_label}</span>
              <span aria-hidden="true">·</span>
              <span>{diagram.units_label}</span>
              <span aria-hidden="true">·</span>
              <span>Rev {diagram.revision_number}</span>
            </div>
          </div>
          <ProvenanceTag provenance="geometric_cad_validation" />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Diagram View Type Selector */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-md text-xs">
            {[
              { id: 'orthographic', label: 'Orthographic' },
              { id: 'cross_section', label: 'Cross-Section' },
              { id: 'structural_load', label: 'Load Diagram' },
            ].map((vt) => {
              const isSelected = (viewType ?? diagram.view_type) === vt.id;
              return (
                <button
                  key={vt.id}
                  type="button"
                  onClick={() => setViewType(vt.id as DiagramViewType)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap transition-colors ${
                    isSelected ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {vt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setSplit3D((s) => !s)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 border rounded text-[11px] font-medium whitespace-nowrap transition-colors ${
              split3D ? 'bg-sky-50 border-sky-300 text-sky-900' : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            <span>{split3D ? '3D Synced' : 'Show 3D Split'}</span>
          </button>

          {/* Annotated Sheet Exports */}
          <div className="flex items-center gap-1.5">
            <a
              href={`/api/projects/${projectId}/export/diagram-svg`}
              download
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 rounded text-[11px] font-medium text-slate-700 whitespace-nowrap"
            >
              <Download className="w-3 h-3 text-sky-600" />
              <span>SVG Sheet</span>
            </a>
            <a
              href={`/api/projects/${projectId}/export/pdf`}
              download
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 rounded text-[11px] font-medium text-slate-700 whitespace-nowrap"
            >
              <Download className="w-3 h-3 text-sky-600" />
              <span>PDF Drawing</span>
            </a>
            <a
              href={`/api/projects/${projectId}/export/diagram-dxf`}
              download
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 rounded text-[11px] font-medium text-slate-700 whitespace-nowrap"
            >
              <Download className="w-3 h-3 text-sky-600" />
              <span>DXF</span>
            </a>
          </div>
        </div>
      </div>

      {/* Main Split Workspace: Left Vector Drafting Canvas (+ Optional 3D Sync) | Right Two-Way Measurements & Steps */}
      <div className="grid grid-cols-1 xl:grid-cols-[1fr_390px] gap-4 items-start">
        <div className="space-y-3 min-w-0">
          {/* Human-Paced Playback, Timeline Scrubber & Speed Selector */}
          <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handlePlayToggle}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap ${
                    isPlaying ? 'bg-amber-600 text-white hover:bg-amber-700' : 'bg-slate-900 text-white hover:bg-slate-800'
                  }`}
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{isPlaying ? 'Pause' : draftProgress >= maxStep - 0.02 ? 'Play Again' : 'Play'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleReplay}
                  title="Replay from blank canvas"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 rounded text-xs font-medium text-slate-700 whitespace-nowrap"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                  <span>Replay</span>
                </button>

                <button
                  type="button"
                  onClick={handleStepBack}
                  disabled={draftProgress <= 0.01}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 rounded text-xs font-medium text-slate-700 whitespace-nowrap"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Step Back</span>
                </button>

                <button
                  type="button"
                  onClick={handleStepForward}
                  disabled={draftProgress >= maxStep - 0.01}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 rounded text-xs font-medium text-slate-700 whitespace-nowrap"
                >
                  <span>Step Forward</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Numbered Sequential Step Jump Buttons */}
              <div className="flex items-center gap-1 overflow-x-auto">
                {diagram.steps.map((st) => {
                  const isCur = liveStepNumber === st.step_number;
                  const isDone = draftProgress >= st.step_number - 0.01 && !isCur;
                  return (
                    <button
                      key={st.step_number}
                      type="button"
                      title={`${st.step_number}. ${st.title}`}
                      onClick={() => handleSelectStepNumber(st.step_number)}
                      className={`w-7 h-7 rounded text-xs font-mono font-semibold tabular-nums transition-colors shrink-0 ${
                        isCur
                          ? 'bg-sky-600 text-white'
                          : isDone
                            ? 'bg-emerald-50 border border-emerald-300 text-emerald-800'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {st.step_number}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setFocusedStep(null);
                    setDraftProgress(maxStep);
                  }}
                  className={`px-2 py-1 border rounded text-[11px] font-medium whitespace-nowrap ${
                    draftProgress >= maxStep - 0.01 && focusedStep === null
                      ? 'bg-sky-50 border-sky-300 text-sky-900'
                      : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Finished
                </button>
              </div>

              {/* Speed Selector */}
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-md text-[11px]" role="group" aria-label="Drafting Speed">
                {[
                  { id: '0.5', label: '0.5x Study' },
                  { id: '1', label: '1x Normal' },
                  { id: '2', label: '2x Fast' },
                  { id: 'instant', label: 'Instant' },
                ].map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => handleSelectSpeed(sp.id as DraftingSpeed)}
                    className={`px-2 py-0.5 rounded font-medium whitespace-nowrap transition-colors ${
                      speedMode === sp.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Continuous Timeline Scrubber */}
            <div className="flex items-center gap-3 pt-1 border-t border-slate-100">
              <span className="font-mono text-[11px] text-slate-600 whitespace-nowrap tabular-nums w-48 truncate">
                {currentPhaseLabel}
              </span>
              <input
                type="range"
                aria-label="Drafting timeline scrubber"
                min={0}
                max={maxStep}
                step={0.01}
                value={draftProgress}
                onChange={(e) => {
                  setIsPlaying(false);
                  setFocusedStep(null);
                  setDraftProgress(Number(e.target.value));
                }}
                className="flex-1 accent-sky-600 cursor-pointer"
              />
              <span className="font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap w-12 text-right">
                {pctComplete}%
              </span>
            </div>
          </div>

          {/* Active Step Instruction Callout */}
          {activeStep ? (
            <div className="bg-sky-50/70 border border-sky-200 rounded-lg p-3.5 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-slate-900">
                  <span>
                    Step {activeStep.step_number} of {maxStep}: {activeStep.title}
                  </span>
                  {inReadingPause && (
                    <span className="font-mono text-[11px] font-medium text-sky-800 tabular-nums">
                      · Reading pause…
                    </span>
                  )}
                </div>
                <ProvenanceTag provenance={activeStep.provenance} />
              </div>
              <p className="text-slate-800 leading-relaxed">{activeStep.instruction}</p>
              <div className="text-[11px] text-slate-600">
                <span className="font-semibold text-slate-800">Design rationale: </span>
                {activeStep.rationale}
              </div>
              {activeStep.measurements.length > 0 && (
                <div className="flex flex-wrap items-center gap-3 pt-1 font-mono text-[11px] text-sky-900 tabular-nums">
                  {activeStep.measurements.map((m, idx) => (
                    <span key={idx}>
                      {m.label}: <strong>{m.value}</strong>
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                {draftProgress <= 0.01
                  ? 'Blank drafting sheet ready. Press Play to watch the diagram construct step by step from centerlines to final loads.'
                  : `Finished drawing (${diagram.steps.length} drafting stages complete). Click any dimension to edit its value or press Replay to re-watch construction.`}
              </span>
              <span className="font-mono text-[11px] text-slate-500">Wheel to zoom · Drag to pan</span>
            </div>
          )}

          {/* Vector SVG Drafting Sheet + Optional Side-by-Side 3D Sync */}
          <div className={`grid gap-3 ${split3D ? 'grid-cols-1 lg:grid-cols-[1.35fr_1fr]' : 'grid-cols-1'}`}>
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
              {/* Sheet Sub-Toolbar */}
              <div className="px-3 py-2 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-3 text-slate-600">
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={showCenterlines} onChange={(e) => setShowCenterlines(e.target.checked)} className="accent-sky-600" />
                    <span>Centerlines</span>
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={showDatums} onChange={(e) => setShowDatums(e.target.checked)} className="accent-sky-600" />
                    <span>Datums</span>
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input type="checkbox" checked={showDimBadges} onChange={(e) => setShowDimBadges(e.target.checked)} className="accent-sky-600" />
                    <span>Status Checks</span>
                  </label>
                </div>

                <div className="flex items-center gap-1 font-mono tabular-nums">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.15).toFixed(2))))}
                    title="Zoom out"
                    className="p-1 border border-slate-300 bg-white hover:bg-slate-100 rounded"
                  >
                    <ZoomOut className="w-3.5 h-3.5 text-slate-700" />
                  </button>
                  <span className="px-1.5 text-slate-700">{Math.round(zoom * 100)}%</span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(3.0, Number((z + 0.15).toFixed(2))))}
                    title="Zoom in"
                    className="p-1 border border-slate-300 bg-white hover:bg-slate-100 rounded"
                  >
                    <ZoomIn className="w-3.5 h-3.5 text-slate-700" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setZoom(1);
                      setPan({ x: 0, y: 0 });
                    }}
                    title="Reset Pan & Zoom"
                    className="inline-flex items-center gap-1 px-2 py-1 border border-slate-300 bg-white hover:bg-slate-100 rounded text-slate-700"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Fit</span>
                  </button>
                </div>
              </div>

              {/* Interactive Pan/Zoom SVG Sheet */}
              <div className="relative bg-white overflow-hidden select-none">
                <svg
                  viewBox={`0 0 ${diagram.viewBox.width} ${diagram.viewBox.height}`}
                  onWheel={handleWheel}
                  onMouseDown={handleMouseDown}
                  onMouseMove={handleMouseMove}
                  onMouseUp={handleMouseUp}
                  onMouseLeave={handleMouseUp}
                  className="w-full h-[460px] cursor-grab active:cursor-grabbing bg-white"
                >
                  <defs>
                    <pattern id="diag-grid" width="20" height="20" patternUnits="userSpaceOnUse">
                      <circle cx="1" cy="1" r="0.6" fill="#cbd5e1" />
                    </pattern>
                    <pattern id="diag-hatch" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
                      <line x1="0" y1="0" x2="0" y2="8" stroke="#94a3b8" strokeWidth="1.1" />
                    </pattern>
                  </defs>

                  <g
                    transform={`translate(${diagram.viewBox.width / 2}, ${diagram.viewBox.height / 2}) scale(${zoom}) translate(${-diagram.viewBox.width / 2 + pan.x}, ${-diagram.viewBox.height / 2 + pan.y})`}
                  >
                    {/* Drafting Sheet Frame & Grid */}
                    <rect x="8" y="8" width={diagram.viewBox.width - 16} height={diagram.viewBox.height - 16} fill="url(#diag-grid)" stroke="#0f172a" strokeWidth="1.5" />
                    <rect x="14" y="14" width={diagram.viewBox.width - 28} height={diagram.viewBox.height - 28} fill="none" stroke="#475569" strokeWidth="0.6" />
                    <line x1="560" y1="22" x2="560" y2="440" stroke="#e2e8f0" strokeWidth="1" strokeDasharray="4,4" />

                    {/* View Labels */}
                    <text x="26" y="34" fontFamily="JetBrains Mono, monospace" fontSize="10.5" fontWeight="700" fill="#0f172a">
                      {diagram.view_title}
                    </text>
                    {diagram.secondary_view_title && (
                      <text x="580" y="34" fontFamily="JetBrains Mono, monospace" fontSize="10.5" fontWeight="700" fill="#475569">
                        {diagram.secondary_view_title}
                      </text>
                    )}

                    {/* Centerlines (Step 1) — interpolated tip-to-tip to keep crisp dash-dot pattern */}
                    {showCenterlines &&
                      diagram.centerlines.map((cl) => {
                        const ds = getElementDrawState(`cl:${cl.id}`, cl.step_number);
                        if (!ds.visible) return null;
                        const x2Cur = lerp(cl.x1, cl.x2, ds.strokeFrac);
                        const y2Cur = lerp(cl.y1, cl.y2, ds.strokeFrac);
                        return (
                          <line
                            key={cl.id}
                            x1={cl.x1}
                            y1={cl.y1}
                            x2={x2Cur}
                            y2={y2Cur}
                            stroke={ds.isCurrentStep ? '#0284c7' : '#dc2626'}
                            strokeWidth={ds.isCurrentStep ? 1.1 : 0.75}
                            strokeDasharray="10,3,2,3"
                          />
                        );
                      })}

                    {/* Progressive Vector Geometry Shapes */}
                    {diagram.shapes.map((sh) => {
                      const ds = getElementDrawState(`sh:${sh.id}`, sh.step_number);
                      if (!ds.visible) return null;
                      const active = ds.isCurrentStep;
                      const stroke = active ? '#0284c7' : sh.layer === 'load' ? '#dc2626' : '#0f172a';
                      const sw = active ? 2.1 : sh.layer === 'load' ? 1.6 : 1.3;
                      const dash = sh.dashed ? '5,3' : undefined;
                      const isDoneTracing = ds.strokeFrac >= 0.99;

                      const handleShapeClick = () => {
                        if (sh.component_id) setSelectedComponentId(sh.component_id);
                        handleSelectStepNumber(sh.step_number);
                      };

                      if (sh.kind === 'rect' || sh.kind === 'hatch_rect') {
                        const x = sh.x ?? 0;
                        const y = sh.y ?? 0;
                        const w = sh.width ?? 10;
                        const h = sh.height ?? 10;
                        const fillVal = sh.kind === 'hatch_rect' ? 'url(#diag-hatch)' : sh.fill ?? 'none';
                        return (
                          <g key={sh.id} onClick={handleShapeClick} className="cursor-pointer">
                            {fillVal !== 'none' && ds.fillOpacity > 0.01 && (
                              <rect x={x} y={y} width={w} height={h} fill={fillVal} stroke="none" opacity={ds.fillOpacity} />
                            )}
                            <rect
                              x={x}
                              y={y}
                              width={w}
                              height={h}
                              fill="none"
                              stroke={stroke}
                              strokeWidth={sw}
                              pathLength={100}
                              strokeDasharray={isDoneTracing && dash ? dash : '100 100'}
                              strokeDashoffset={isDoneTracing ? 0 : 100 * (1 - ds.strokeFrac)}
                            />
                          </g>
                        );
                      }

                      if (sh.kind === 'circle') {
                        return (
                          <circle
                            key={sh.id}
                            cx={sh.cx ?? 0}
                            cy={sh.cy ?? 0}
                            r={sh.r ?? 10}
                            fill="none"
                            stroke={stroke}
                            strokeWidth={sw}
                            pathLength={100}
                            strokeDasharray={isDoneTracing && dash ? dash : '100 100'}
                            strokeDashoffset={isDoneTracing ? 0 : 100 * (1 - ds.strokeFrac)}
                            onClick={handleShapeClick}
                            className="cursor-pointer"
                          />
                        );
                      }

                      if (sh.kind === 'polygon' && sh.points) {
                        return (
                          <g key={sh.id} onClick={handleShapeClick} className="cursor-pointer">
                            {ds.fillOpacity > 0.01 && (
                              <polygon points={sh.points} fill="url(#diag-hatch)" stroke="none" opacity={ds.fillOpacity} />
                            )}
                            <polygon
                              points={sh.points}
                              fill="none"
                              stroke={stroke}
                              strokeWidth={sw}
                              pathLength={100}
                              strokeDasharray="100 100"
                              strokeDashoffset={100 * (1 - ds.strokeFrac)}
                            />
                          </g>
                        );
                      }

                      if (sh.kind === 'path' && sh.d) {
                        return (
                          <path
                            key={sh.id}
                            d={sh.d}
                            fill="none"
                            stroke={active ? '#0284c7' : '#0ea5e9'}
                            strokeWidth={1.5}
                            pathLength={100}
                            strokeDasharray={isDoneTracing && dash ? dash : '100 100'}
                            strokeDashoffset={isDoneTracing ? 0 : 100 * (1 - ds.strokeFrac)}
                          />
                        );
                      }

                      if (sh.kind === 'arrow') {
                        const x1 = sh.x1 ?? 0, y1 = sh.y1 ?? 0, x2 = sh.x2 ?? 0, y2 = sh.y2 ?? 0;
                        const xCur = lerp(x1, x2, ds.strokeFrac);
                        const yCur = lerp(y1, y2, ds.strokeFrac);
                        const headOp = clamp01((ds.strokeFrac - 0.72) / 0.28);
                        const up = y2 < y1;
                        const headPts = up
                          ? `${x2},${y2} ${x2 - 4},${y2 + 8} ${x2 + 4},${y2 + 8}`
                          : `${x2},${y2} ${x2 - 4},${y2 - 8} ${x2 + 4},${y2 - 8}`;
                        return (
                          <g key={sh.id}>
                            <line x1={x1} y1={y1} x2={xCur} y2={yCur} stroke="#dc2626" strokeWidth={active ? 2.2 : 1.6} />
                            {headOp > 0.01 && <polygon points={headPts} fill="#dc2626" opacity={headOp} />}
                            {sh.label && headOp > 0.05 && (
                              <text
                                x={x1}
                                y={up ? Math.min(y1, y2) - 5 : Math.max(y1, y2) + 12}
                                textAnchor="middle"
                                fontFamily="JetBrains Mono, monospace"
                                fontSize="9.5"
                                fontWeight="700"
                                fill="#dc2626"
                                opacity={headOp}
                              >
                                {sh.label}
                              </text>
                            )}
                          </g>
                        );
                      }

                      if (sh.kind === 'support_pin') {
                        const x = sh.x ?? 0, y = sh.y ?? 0;
                        const pts = `${x},${y} ${x - 10},${y + 16} ${x + 10},${y + 16}`;
                        return (
                          <g key={sh.id}>
                            <polygon
                              points={pts}
                              fill="#ffffff"
                              stroke={stroke}
                              strokeWidth={sw}
                              pathLength={100}
                              strokeDasharray="100 100"
                              strokeDashoffset={100 * (1 - ds.strokeFrac)}
                            />
                            <line
                              x1={x - 14}
                              y1={y + 16}
                              x2={lerp(x - 14, x + 14, ds.strokeFrac)}
                              y2={y + 16}
                              stroke={stroke}
                              strokeWidth={1.2}
                            />
                          </g>
                        );
                      }

                      if (sh.kind === 'support_roller') {
                        const x = sh.x ?? 0, y = sh.y ?? 0;
                        const pts = `${x},${y} ${x - 10},${y + 12} ${x + 10},${y + 12}`;
                        const wheelOp = clamp01((ds.strokeFrac - 0.5) / 0.5);
                        return (
                          <g key={sh.id}>
                            <polygon
                              points={pts}
                              fill="#ffffff"
                              stroke={stroke}
                              strokeWidth={sw}
                              pathLength={100}
                              strokeDasharray="100 100"
                              strokeDashoffset={100 * (1 - ds.strokeFrac)}
                            />
                            <circle cx={x - 5} cy={y + 15.5} r={3} fill="none" stroke={stroke} strokeWidth={1.2} opacity={wheelOp} />
                            <circle cx={x + 5} cy={y + 15.5} r={3} fill="none" stroke={stroke} strokeWidth={1.2} opacity={wheelOp} />
                          </g>
                        );
                      }

                      if (sh.kind === 'support_fixed') {
                        const x1 = sh.x1 ?? 0, y1 = sh.y1 ?? 0, x2 = sh.x2 ?? 0, y2 = sh.y2 ?? 0;
                        const yCur = lerp(y1, y2, ds.strokeFrac);
                        return (
                          <g key={sh.id}>
                            <line x1={x1} y1={y1} x2={lerp(x1, x2, ds.strokeFrac)} y2={yCur} stroke="#0f172a" strokeWidth={2.5} />
                            {Array.from({ length: 12 }).map((_, idx) => {
                              const tickFrac = idx / 12;
                              const tickOp = clamp01((ds.strokeFrac - tickFrac * 0.85) / 0.25);
                              if (tickOp <= 0.01) return null;
                              const sy = y1 + idx * ((y2 - y1) / 12);
                              return <line key={idx} x1={x1 - 9} y1={sy + 7} x2={x1} y2={sy} stroke="#64748b" strokeWidth={0.9} opacity={tickOp} />;
                            })}
                          </g>
                        );
                      }

                      // Line (solid or hidden dashed) — endpoint interpolation preserves dash rhythm cleanly
                      const x1 = sh.x1 ?? 0, y1 = sh.y1 ?? 0, x2 = sh.x2 ?? 0, y2 = sh.y2 ?? 0;
                      const xCur = lerp(x1, x2, ds.strokeFrac);
                      const yCur = lerp(y1, y2, ds.strokeFrac);
                      return (
                        <g key={sh.id}>
                          <line x1={x1} y1={y1} x2={xCur} y2={yCur} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} />
                          {sh.label && ds.annotFrac > 0.05 && (
                            <text
                              x={(x1 + x2) / 2}
                              y={y1 - 6}
                              textAnchor="middle"
                              fontFamily="JetBrains Mono, monospace"
                              fontSize="9.5"
                              fontWeight="700"
                              fill="#dc2626"
                              opacity={ds.annotFrac}
                            >
                              {sh.label}
                            </text>
                          )}
                        </g>
                      );
                    })}

                    {/* Datum Markers */}
                    {showDatums &&
                      diagram.datums.map((dt) => {
                        const uStep = clamp01(draftProgress - (dt.step_number - 1));
                        const dtOp = uStep >= 0.999 ? 1 : clamp01((uStep - 0.35) / 0.3);
                        if (dtOp <= 0.01) return null;
                        const active = liveStepNumber === dt.step_number;
                        return (
                          <g key={dt.id} opacity={dtOp}>
                            <rect
                              x={dt.x - 9}
                              y={dt.y - 9}
                              width="18"
                              height="18"
                              fill="#ffffff"
                              stroke={active ? '#0284c7' : '#0f172a'}
                              strokeWidth={active ? 1.8 : 1.2}
                            />
                            <text
                              x={dt.x}
                              y={dt.y + 3.5}
                              textAnchor="middle"
                              fontFamily="JetBrains Mono, monospace"
                              fontSize="10"
                              fontWeight="700"
                              fill={active ? '#0284c7' : '#0f172a'}
                            >
                              {dt.symbol}
                            </text>
                          </g>
                        );
                      })}

                    {/* Interactive Dimension Lines, Progressive Extension Lines & Step 5 Status Badges */}
                    {diagram.dimensions.map((d) => {
                      const uStep = clamp01(draftProgress - (d.step_number - 1));
                      if (uStep <= STROKE_END_FRAC) return null;

                      // Smooth sub-phases after outlines complete:
                      // 0.58..0.66 extension lines slide out -> 0.64..0.74 dim bar traces across -> 0.70..0.78 callout text fades in
                      const extFrac = uStep >= 0.999 ? 1 : easeInOutCubic(clamp01((uStep - STROKE_END_FRAC) / 0.08));
                      const barFrac = uStep >= 0.999 ? 1 : easeInOutCubic(clamp01((uStep - (STROKE_END_FRAC + 0.06)) / 0.1));
                      const lblOp = uStep >= 0.999 ? 1 : clamp01((uStep - (STROKE_END_FRAC + 0.12)) / 0.08);

                      const isFocused = selectedDimId === d.id || hoveredDimId === d.id || liveStepNumber === d.step_number;
                      const liveVal = draftValues[d.id] ?? d.value;
                      const isDirty = Math.abs(liveVal - d.value) > 1e-6;
                      const color = isFocused
                        ? '#0284c7'
                        : !statusBadgesRevealed
                          ? '#0369a1'
                          : d.status === 'fail'
                            ? '#dc2626'
                            : d.status === 'warning'
                              ? '#d97706'
                              : '#0369a1';
                      const badge = d.status === 'fail' ? 'FAIL' : d.status === 'warning' ? 'WARN' : 'PASS';
                      const isHoriz = Math.abs(d.x2 - d.x1) >= Math.abs(d.y2 - d.y1);
                      const labelText = `${d.short_label}: ${liveVal}${isDirty ? '*' : ''} ${d.unit}${statusBadgesRevealed ? ` [${badge}]` : ''}`;

                      if (isHoriz) {
                        const dimY = d.y1 + d.offset;
                        const extEndY1 = lerp(d.y1, dimY + (d.offset >= 0 ? 4 : -4), extFrac);
                        const extEndY2 = lerp(d.y2, dimY + (d.offset >= 0 ? 4 : -4), extFrac);
                        const barX2 = lerp(d.x1, d.x2, barFrac);
                        const tx = (d.x1 + d.x2) / 2;
                        return (
                          <g
                            key={d.id}
                            onClick={() => {
                              setSelectedDimId(d.id);
                              setSideTab('measurements');
                              if (d.component_id) setSelectedComponentId(d.component_id);
                            }}
                            onMouseEnter={() => setHoveredDimId(d.id)}
                            onMouseLeave={() => setHoveredDimId(null)}
                            className="cursor-pointer"
                          >
                            <line x1={d.x1} y1={d.y1} x2={d.x1} y2={extEndY1} stroke="#94a3b8" strokeWidth="0.7" />
                            <line x1={d.x2} y1={d.y2} x2={d.x2} y2={extEndY2} stroke="#94a3b8" strokeWidth="0.7" />
                            {barFrac > 0.01 && (
                              <>
                                <line x1={d.x1} y1={dimY} x2={barX2} y2={dimY} stroke={color} strokeWidth={isFocused ? 2 : 1.2} />
                                <circle cx={d.x1} cy={dimY} r="2.2" fill={color} opacity={barFrac} />
                                <circle cx={d.x2} cy={dimY} r="2.2" fill={color} opacity={barFrac >= 0.95 ? 1 : 0} />
                              </>
                            )}
                            {lblOp > 0.02 && (
                              <g opacity={lblOp}>
                                <rect
                                  x={tx - labelText.length * 3.1 - 5}
                                  y={dimY - 15}
                                  width={labelText.length * 6.2 + 10}
                                  height="13"
                                  rx="2"
                                  fill="#ffffff"
                                  stroke={isFocused ? '#0284c7' : '#e2e8f0'}
                                  strokeWidth={isFocused ? 1.2 : 0.7}
                                />
                                <text
                                  x={tx}
                                  y={dimY - 5.5}
                                  textAnchor="middle"
                                  fontFamily="JetBrains Mono, monospace"
                                  fontSize="9"
                                  fontWeight="700"
                                  fill={color}
                                >
                                  {labelText}
                                </text>
                              </g>
                            )}
                          </g>
                        );
                      }

                      const dimX = d.x1 + d.offset;
                      const extEndX1 = lerp(d.x1, dimX + (d.offset >= 0 ? 4 : -4), extFrac);
                      const extEndX2 = lerp(d.x2, dimX + (d.offset >= 0 ? 4 : -4), extFrac);
                      const barY2 = lerp(d.y1, d.y2, barFrac);
                      const ty = (d.y1 + d.y2) / 2;
                      const anchorRight = d.offset >= 0;
                      return (
                        <g
                          key={d.id}
                          onClick={() => {
                            setSelectedDimId(d.id);
                            setSideTab('measurements');
                            if (d.component_id) setSelectedComponentId(d.component_id);
                          }}
                          onMouseEnter={() => setHoveredDimId(d.id)}
                          onMouseLeave={() => setHoveredDimId(null)}
                          className="cursor-pointer"
                        >
                          <line x1={d.x1} y1={d.y1} x2={extEndX1} y2={d.y1} stroke="#94a3b8" strokeWidth="0.7" />
                          <line x1={d.x2} y1={d.y2} x2={extEndX2} y2={d.y2} stroke="#94a3b8" strokeWidth="0.7" />
                          {barFrac > 0.01 && (
                            <>
                              <line x1={dimX} y1={d.y1} x2={dimX} y2={barY2} stroke={color} strokeWidth={isFocused ? 2 : 1.2} />
                              <circle cx={dimX} cy={d.y1} r="2.2" fill={color} opacity={barFrac} />
                              <circle cx={dimX} cy={d.y2} r="2.2" fill={color} opacity={barFrac >= 0.95 ? 1 : 0} />
                            </>
                          )}
                          {lblOp > 0.02 && (
                            <text
                              x={dimX + (anchorRight ? 6 : -6)}
                              y={ty + 3}
                              textAnchor={anchorRight ? 'start' : 'end'}
                              fontFamily="JetBrains Mono, monospace"
                              fontSize="9"
                              fontWeight="700"
                              fill={color}
                              opacity={lblOp}
                            >
                              {labelText}
                            </text>
                          )}
                        </g>
                      );
                    })}

                    {/* Embedded Mini Title Block on Bottom */}
                    <rect x="14" y="454" width={diagram.viewBox.width - 28} height="52" fill="#f8fafc" stroke="#0f172a" strokeWidth="1" />
                    <line x1="560" y1="454" x2="560" y2="506" stroke="#0f172a" strokeWidth="0.8" />
                    <line x1="740" y1="454" x2="740" y2="506" stroke="#0f172a" strokeWidth="0.8" />
                    <text x="26" y="476" fontFamily="Plus Jakarta Sans, sans-serif" fontSize="11.5" fontWeight="700" fill="#0f172a">
                      {projectTitle.slice(0, 58)}
                    </text>
                    <text x="26" y="494" fontFamily="JetBrains Mono, monospace" fontSize="9" fill="#475569">
                      {diagram.projection} · SCALE {diagram.scale_label} · {diagram.units_label}
                    </text>
                    <text x="572" y="476" fontFamily="JetBrains Mono, monospace" fontSize="9.5" fill="#0f172a">
                      MIN SF: {revision.calculations.minimum_safety_factor}x
                    </text>
                    <text x="572" y="494" fontFamily="JetBrains Mono, monospace" fontSize="9" fill="#475569">
                      MASS: {revision.cad_spec.total_mass_kg} kg
                    </text>
                    <text x="752" y="476" fontFamily="JetBrains Mono, monospace" fontSize="9.5" fill="#0f172a">
                      REV {diagram.revision_number}
                    </text>
                    <text x="752" y="494" fontFamily="JetBrains Mono, monospace" fontSize="9" fill="#0284c7">
                      {revision.calculations.overall_status.toUpperCase()}
                    </text>
                  </g>
                </svg>

                {/* Inline Quick-Edit Bar when a diagram dimension is clicked */}
                {selectedDim && (
                  <div className="px-4 py-2.5 border-t border-sky-200 bg-sky-50/70 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-900 flex items-center gap-2">
                        <span>Selected Dimension: {selectedDim.label}</span>
                        <StatusText status={selectedDim.status} />
                      </div>
                      <div className="text-[11px] text-slate-600">{selectedDim.status_reason}</div>
                    </div>

                    {selectedDim.editable ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          step={selectedDim.step ?? 'any'}
                          min={selectedDim.min}
                          max={selectedDim.max}
                          disabled={!canEdit || isBusy}
                          value={draftValues[selectedDim.id] ?? selectedDim.value}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (!Number.isNaN(val)) {
                              setDraftValues((prev) => ({ ...prev, [selectedDim.id]: val }));
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && canEdit && !isBusy) {
                              commitDimensionUpdates(selectedDim, Number((e.target as HTMLInputElement).value));
                            }
                          }}
                          className="w-24 px-2 py-1 border border-slate-300 bg-white rounded font-mono text-xs text-right tabular-nums"
                        />
                        <span className="font-mono text-[11px] text-slate-500">{selectedDim.unit}</span>
                        <button
                          type="button"
                          disabled={!canEdit || isBusy}
                          onClick={() => commitDimensionUpdates(selectedDim)}
                          className="px-3 py-1 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded text-xs font-medium whitespace-nowrap"
                        >
                          {isBusy ? 'Updating…' : canEdit ? 'Apply & Update 3D' : 'Sign In'}
                        </button>
                      </div>
                    ) : (
                      <span className="font-mono text-[11px] text-slate-500">Derived engineering metric</span>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Optional Side-by-Side Synchronized 3D CAD Viewport */}
            {split3D && (
              <div className="flex flex-col gap-2 min-h-[460px]">
                <div className="flex items-center justify-between px-1 text-[11px] text-slate-600">
                  <span className="font-semibold text-slate-900">Synchronized 3D Assembly</span>
                  <button
                    type="button"
                    onClick={onOpen3DWorkspace}
                    className="inline-flex items-center gap-1 text-sky-700 hover:text-sky-900 font-medium whitespace-nowrap"
                  >
                    <Maximize2 className="w-3 h-3" />
                    <span>Open Full 3D Studio</span>
                  </button>
                </div>
                <div className="h-[460px]">
                  <CADViewport3D
                    cad={revision.cad_spec}
                    simulations={revision.simulations}
                    interference={revision.interference}
                    historyEvents={historyEvents}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Side Inspector: Two-Way Measurements | Sequential Instructions | 2D Sketch Studio */}
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
          <div className="p-2 border-b border-slate-200 bg-slate-50 grid grid-cols-3 gap-1">
            {[
              { id: 'measurements', label: 'Measurements' },
              { id: 'steps', label: `Steps (${diagram.steps.length})` },
              { id: 'sketch', label: '2D Sketch' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSideTab(t.id as typeof sideTab)}
                className={`px-2 py-1.5 rounded text-xs font-medium whitespace-nowrap transition-colors ${
                  sideTab === t.id ? 'bg-white text-slate-900 border border-slate-200' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {sideTab === 'measurements' && (
            <div className="p-3.5 space-y-3 text-xs">
              <div className="text-[11px] text-slate-600">
                Edit any critical measurement below or click a dimension directly on the diagram. Updates apply immediately to the diagram, 3D model, and safety checks.
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-slate-700">Material Selection</span>
                <select
                  value={selectedMaterialId}
                  onChange={(e) => setSelectedMaterialId(e.target.value)}
                  disabled={!canEdit}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white text-xs text-slate-900"
                >
                  {materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} (Sy={m.yield_strength_mpa} MPa)
                    </option>
                  ))}
                </select>
              </label>

              <div className="space-y-2 max-h-[360px] overflow-y-auto pr-0.5">
                {diagram.dimensions.map((d) => {
                  const isSel = selectedDimId === d.id || hoveredDimId === d.id;
                  const val = draftValues[d.id] ?? d.value;
                  const StatusIcon = d.status === 'fail' ? XCircle : d.status === 'warning' ? AlertTriangle : CheckCircle2;
                  const statusColor =
                    d.status === 'fail' ? 'text-red-700' : d.status === 'warning' ? 'text-amber-700' : 'text-emerald-700';

                  return (
                    <div
                      key={d.id}
                      onMouseEnter={() => setHoveredDimId(d.id)}
                      onMouseLeave={() => setHoveredDimId(null)}
                      onClick={() => {
                        setSelectedDimId(d.id);
                        handleSelectStepNumber(d.step_number);
                        if (d.component_id) setSelectedComponentId(d.component_id);
                      }}
                      className={`p-2.5 rounded border transition-colors cursor-pointer space-y-1.5 ${
                        isSel ? 'border-sky-400 bg-sky-50/50' : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-900 truncate">{d.label}</span>
                        <span className={`inline-flex items-center gap-1 text-[11px] font-medium shrink-0 ${statusColor}`}>
                          <StatusIcon className="w-3 h-3" />
                          <span>{d.status === 'fail' ? 'Fail' : d.status === 'warning' ? 'Warn' : 'Pass'}</span>
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2" onClick={(e) => e.stopPropagation()}>
                        <span className="text-[11px] text-slate-500 truncate">{d.status_reason}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          {d.editable ? (
                            <input
                              type="number"
                              step={d.step ?? 'any'}
                              min={d.min}
                              max={d.max}
                              disabled={!canEdit || isBusy}
                              value={val}
                              onChange={(e) => {
                                const num = Number(e.target.value);
                                if (!Number.isNaN(num)) {
                                  setDraftValues((prev) => ({ ...prev, [d.id]: num }));
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && canEdit && !isBusy) {
                                  commitDimensionUpdates(d, Number((e.target as HTMLInputElement).value));
                                }
                              }}
                              className="w-20 px-2 py-1 border border-slate-300 rounded font-mono text-xs text-right tabular-nums bg-white"
                            />
                          ) : (
                            <span className="font-mono font-semibold text-slate-900 tabular-nums">{val}</span>
                          )}
                          <span className="font-mono text-[11px] text-slate-500 w-8">{d.unit}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={!canEdit || isBusy || !hasPendingChanges}
                onClick={() => commitDimensionUpdates()}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded text-xs font-medium"
              >
                {isBusy ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                <span>{canEdit ? 'Apply Changes to Diagram, 3D & Checks' : 'Sign In to Edit Measurements'}</span>
              </button>
            </div>
          )}

          {sideTab === 'steps' && (
            <div className="p-3.5 space-y-2.5 max-h-[520px] overflow-y-auto text-xs">
              {diagram.steps.map((st) => {
                const isCur = liveStepNumber === st.step_number;
                return (
                  <button
                    key={st.step_number}
                    type="button"
                    onClick={() => handleSelectStepNumber(st.step_number)}
                    className={`w-full text-left p-3 rounded border transition-colors space-y-1.5 ${
                      isCur ? 'bg-sky-50 border-sky-400' : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {st.step_number}. {st.title}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                        Step {st.step_number}/{maxStep}
                      </span>
                    </div>
                    <p className="text-slate-700 leading-snug">{st.instruction}</p>
                    <div className="text-[11px] text-slate-500">{st.rationale}</div>
                    {st.measurements.length > 0 && (
                      <div className="font-mono text-[11px] text-sky-800 pt-0.5 tabular-nums">
                        {st.measurements.map((m) => `${m.label}: ${m.value}`).join(' · ')}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {sideTab === 'sketch' && (
            <div className="p-2 max-h-[540px] overflow-y-auto">
              <Sketch2DAndFeatureStudio
                projectId={projectId}
                components={revision.cad_spec.components}
                canEdit={canEdit}
                onMutated={onMutated}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
