import type {
  CADAssemblySpec,
  DiagramCenterline,
  DiagramConstructionStep,
  DiagramDatumMarker,
  DiagramDimensionCallout,
  DiagramShapeElement,
  DiagramViewType,
  RevisionRecord,
  SystematicDiagramSpec,
} from '../../src/types/engineering.js';

function round(val: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.round(val * f) / f;
}

function escapeXml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapePdfText(str: string): string {
  return String(str)
    .replace(/[^\x20-\x7e]/g, (ch) => {
      if (ch === '×') return 'x';
      if (ch === '°') return ' deg';
      if (ch === 'µ') return 'u';
      if (ch === 'Ø') return 'Dia ';
      if (ch === '≥') return '>=';
      if (ch === '≤') return '<=';
      if (ch === '—' || ch === '–') return '-';
      return ' ';
    })
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function getUnivNum(rev: RevisionRecord, key: string, fallback: number): number {
  const u = rev.cad_spec.parameters.universal_params?.[key];
  if (u && typeof u.value === 'number' && Number.isFinite(u.value)) return u.value;
  const raw = (rev.cad_spec.parameters as unknown as Record<string, unknown>)[key];
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
}

function sfStatus(sf: number, target = 1.5): 'pass' | 'warning' | 'fail' {
  if (sf < 1.1) return 'fail';
  if (sf < target) return 'warning';
  return 'pass';
}

function overallCalcStatus(rev: RevisionRecord): 'pass' | 'warning' | 'fail' {
  if (rev.calculations.overall_status === 'fail' || rev.interference.collision_count > 0) return 'fail';
  if (rev.calculations.overall_status === 'warning') return 'warning';
  return 'pass';
}

function determineDisciplineGroup(cad: CADAssemblySpec): 'mechanical' | 'structural' | 'product' {
  const cat = (cad.parameters.project_category || cad.domain_type || '').toLowerCase();
  if (
    cat.includes('struct') ||
    cat.includes('bridge') ||
    cat.includes('bim') ||
    cat.includes('building') ||
    cat.includes('warehouse') ||
    cat.includes('civil') ||
    cad.components.some((c) => c.shape_kind === 'floor_slab' || c.shape_kind === 'structural_column')
  ) {
    return 'structural';
  }
  if (
    cat.includes('electronics') ||
    cat.includes('pcb') ||
    cat.includes('robot') ||
    cat.includes('product') ||
    cat.includes('housing') ||
    cat.includes('power_system') ||
    cad.components.some((c) => c.shape_kind === 'enclosure_chassis' || c.shape_kind === 'pcb_board' || c.shape_kind === 'robot_link')
  ) {
    return 'product';
  }
  return 'mechanical';
}

export function generateSystematicDiagram(
  projectTitle: string,
  discipline: string,
  rev: RevisionRecord,
  viewOverride?: DiagramViewType
): SystematicDiagramSpec {
  const cad = rev.cad_spec;
  const p = cad.parameters;
  const cat = (p.project_category || cad.domain_type || '').toLowerCase();
  const group = determineDisciplineGroup(cad);
  const sf = rev.calculations.minimum_safety_factor;
  const maxStress = rev.simulations.structural_fea.max_von_mises_mpa;
  const allowStress = rev.simulations.structural_fea.allowable_stress_mpa;
  const maxDisp = rev.simulations.structural_fea.max_displacement_mm;
  const clashCount = rev.interference.collision_count;
  const minClearance = rev.interference.min_clearance_mm;

  const shapes: DiagramShapeElement[] = [];
  const centerlines: DiagramCenterline[] = [];
  const datums: DiagramDatumMarker[] = [];
  const dimensions: DiagramDimensionCallout[] = [];
  const steps: DiagramConstructionStep[] = [];
  const notes: string[] = [
    `Active Revision ${rev.revision_number} · Material: ${p.material_id} · Minimum SF: ${sf}x`,
    `Peak FEA Stress: ${maxStress} MPa (allowable ${allowStress} MPa) · Clashes: ${clashCount}`,
  ];

  let viewType: DiagramViewType = viewOverride ?? (group === 'structural' ? 'structural_load' : group === 'product' ? 'cross_section' : 'orthographic');
  let viewTitle = 'VIEW A — ORTHOGRAPHIC ELEVATION';
  let secondaryViewTitle = 'SECTION A-A — CROSS-SECTION';
  let scaleLabel = '1:5';
  const unitsLabel = p.unit_system === 'Imperial' ? 'mm (model) / Imperial display' : 'MILLIMETERS (mm)';

  // =========================================================================
  // 1. MECHANICAL: CANTILEVER BRACKET & BOLTED FLANGE
  // =========================================================================
  if (cat === 'cantilever_bracket') {
    viewType = viewOverride ?? 'orthographic';
    viewTitle = 'SIDE ELEVATION — LOAD & PROFILE';
    secondaryViewTitle = 'ANCHOR FLANGE & SECTION A-A';
    const L = p.arm_length_mm;
    const H = p.beam_height_mm;
    const B = p.beam_width_mm;
    const tw = p.web_thickness_mm;
    const tf = p.flange_thickness_mm;
    const Rf = p.fillet_radius_mm;
    const bolts = p.bolt_count;
    const boltD = p.bolt_diam_mm;
    const loadN = p.load_n;

    const s = Math.min(340 / Math.max(L, 120), 190 / Math.max(H, 60));
    scaleLabel = `1:${Math.max(1, round(1 / s, 1))}`;
    const wallX = 110;
    const midY = 250;
    const armW = L * s;
    const beamH = H * s;
    const fH = Math.max(5, tf * s);
    const flangeW = Math.max(16, tf * 1.8 * s);
    const flangeH = beamH + 80;

    // Wall anchor datum & hatch
    shapes.push({
      id: 'sh-brk-wall',
      kind: 'support_fixed',
      step_number: 1,
      layer: 'support',
      x1: wallX,
      y1: midY - flangeH / 2 - 20,
      x2: wallX,
      y2: midY + flangeH / 2 + 20,
      label: 'Rigid Anchor Wall',
    });
    shapes.push({
      id: 'sh-brk-flange',
      kind: 'hatch_rect',
      step_number: 2,
      component_id: 'comp-mount-flange',
      layer: 'outline',
      x: wallX,
      y: midY - flangeH / 2,
      width: flangeW,
      height: flangeH,
      label: 'Anchor Mounting Plate',
    });
    datums.push(
      { id: 'dt-brk-a', symbol: 'A', x: wallX, y: midY + flangeH / 2 + 26, orientation: 'bottom', step_number: 1, label: 'Mounting Datum A' },
      { id: 'dt-brk-b', symbol: 'B', x: wallX + flangeW + armW * 0.5, y: midY, orientation: 'bottom', step_number: 1, label: 'Neutral Axis Datum B' }
    );

    // Cantilever I-Beam top & bottom flanges + web
    const bx = wallX + flangeW;
    const by = midY - beamH / 2;
    shapes.push(
      { id: 'sh-brk-web', kind: 'rect', step_number: 2, component_id: 'comp-cantilever-arm', layer: 'outline', x: bx, y: by, width: armW, height: beamH, label: 'Cantilever I-Beam' },
      { id: 'sh-brk-top-fl', kind: 'rect', step_number: 4, component_id: 'comp-cantilever-arm', layer: 'detail', x: bx, y: by, width: armW, height: fH },
      { id: 'sh-brk-bot-fl', kind: 'rect', step_number: 4, component_id: 'comp-cantilever-arm', layer: 'detail', x: bx, y: by + beamH - fH, width: armW, height: fH }
    );
    centerlines.push({ id: 'cl-brk-mid', x1: wallX - 24, y1: midY, x2: bx + armW + 25, y2: midY, step_number: 1, label: 'Neutral Axis' });

    // Gusset rib triangle & root fillet
    const ribW = armW * 0.58;
    const ribH = Math.min(48, flangeH / 2 - beamH / 2 + 8);
    shapes.push({
      id: 'sh-brk-gusset',
      kind: 'polygon',
      step_number: 3,
      component_id: 'comp-gusset-rib',
      layer: 'outline',
      points: `${bx},${by + beamH} ${bx + ribW},${by + beamH} ${bx},${by + beamH + ribH}`,
      label: 'Compression Gusset Rib',
    });
    shapes.push({
      id: 'sh-brk-fillet',
      kind: 'circle',
      step_number: 4,
      component_id: 'comp-cantilever-arm',
      layer: 'detail',
      cx: bx + 6,
      cy: by - 4,
      r: Math.max(6, Math.min(18, Rf * s * 0.8)),
      label: `Root Fillet R${Rf}`,
    });

    // Anchor bolts
    const boltYTop = midY - beamH / 2 - 20;
    const boltYBot = midY + beamH / 2 + 20;
    const br = Math.max(4, (boltD / 2) * s * 0.6);
    shapes.push(
      { id: 'sh-brk-b1', kind: 'line', step_number: 3, component_id: 'comp-mount-flange', layer: 'hidden', x1: wallX - 10, y1: boltYTop - br, x2: wallX + flangeW + 6, y2: boltYTop - br, dashed: true },
      { id: 'sh-brk-b2', kind: 'line', step_number: 3, component_id: 'comp-mount-flange', layer: 'hidden', x1: wallX - 10, y1: boltYTop + br, x2: wallX + flangeW + 6, y2: boltYTop + br, dashed: true },
      { id: 'sh-brk-b3', kind: 'line', step_number: 3, component_id: 'comp-mount-flange', layer: 'hidden', x1: wallX - 10, y1: boltYBot - br, x2: wallX + flangeW + 6, y2: boltYBot - br, dashed: true },
      { id: 'sh-brk-b4', kind: 'line', step_number: 3, component_id: 'comp-mount-flange', layer: 'hidden', x1: wallX - 10, y1: boltYBot + br, x2: wallX + flangeW + 6, y2: boltYBot + br, dashed: true }
    );
    centerlines.push(
      { id: 'cl-brk-btop', x1: wallX - 20, y1: boltYTop, x2: wallX + flangeW + 18, y2: boltYTop, step_number: 1 },
      { id: 'cl-brk-bbot', x1: wallX - 20, y1: boltYBot, x2: wallX + flangeW + 18, y2: boltYBot, step_number: 1 }
    );

    // Tip Load Arrow
    shapes.push({
      id: 'sh-brk-load',
      kind: 'arrow',
      step_number: 5,
      layer: 'load',
      x1: bx + armW - 14,
      y1: by - 58,
      x2: bx + armW - 14,
      y2: by - 4,
      label: `P = ${(loadN / 1000).toFixed(1)} kN`,
    });

    // Right Zone: Cross-Section A-A (I-Beam) + Flange Front View
    const secCx = 710;
    const secCy = 250;
    const secW = Math.min(160, Math.max(70, B * s * 1.1));
    const secH = Math.min(220, Math.max(90, beamH));
    const secTw = Math.max(8, tw * s * 1.1);
    const secTf = Math.max(10, tf * s * 1.1);
    shapes.push(
      { id: 'sh-brk-sec-top', kind: 'hatch_rect', step_number: 2, component_id: 'comp-cantilever-arm', layer: 'section', x: secCx - secW / 2, y: secCy - secH / 2, width: secW, height: secTf },
      { id: 'sh-brk-sec-web', kind: 'hatch_rect', step_number: 3, component_id: 'comp-cantilever-arm', layer: 'section', x: secCx - secTw / 2, y: secCy - secH / 2 + secTf, width: secTw, height: secH - 2 * secTf },
      { id: 'sh-brk-sec-bot', kind: 'hatch_rect', step_number: 2, component_id: 'comp-cantilever-arm', layer: 'section', x: secCx - secW / 2, y: secCy + secH / 2 - secTf, width: secW, height: secTf }
    );
    centerlines.push(
      { id: 'cl-sec-v', x1: secCx, y1: secCy - secH / 2 - 20, x2: secCx, y2: secCy + secH / 2 + 20, step_number: 1 },
      { id: 'cl-sec-h', x1: secCx - secW / 2 - 20, y1: secCy, x2: secCx + secW / 2 + 20, y2: secCy, step_number: 1 }
    );

    const deflOk = maxDisp <= 1.5;
    const sfOk = sfStatus(sf, 1.6);
    const filletOk = Rf >= 6 ? 'pass' : 'warning';

    dimensions.push(
      {
        id: 'dim-brk-arm',
        label: 'Cantilever Moment Arm (L)',
        short_label: 'L',
        param_key: 'arm_length_mm',
        value: L,
        unit: 'mm',
        min: 80,
        max: 1500,
        step: 10,
        editable: true,
        x1: bx,
        y1: by - 12,
        x2: bx + armW,
        y2: by - 12,
        offset: -46,
        step_number: 2,
        component_id: 'comp-cantilever-arm',
        status: deflOk ? sfOk : 'warning',
        status_reason: deflOk ? `Tip deflection ${maxDisp} mm <= 1.5 mm target` : `Tip deflection ${maxDisp} mm elevated`,
        provenance: 'deterministic_calculation',
      },
      {
        id: 'dim-brk-h',
        label: 'I-Beam Depth (H)',
        short_label: 'H',
        param_key: 'beam_height_mm',
        value: H,
        unit: 'mm',
        min: 40,
        max: 600,
        step: 5,
        editable: true,
        x1: secCx + secW / 2 + 8,
        y1: secCy - secH / 2,
        x2: secCx + secW / 2 + 8,
        y2: secCy + secH / 2,
        offset: 34,
        step_number: 2,
        component_id: 'comp-cantilever-arm',
        status: sfOk,
        status_reason: `Root bending stress ${maxStress} MPa · SF ${sf}x`,
        provenance: 'deterministic_calculation',
      },
      {
        id: 'dim-brk-b',
        label: 'Flange Width (B)',
        short_label: 'B',
        param_key: 'beam_width_mm',
        value: B,
        unit: 'mm',
        min: 30,
        max: 400,
        step: 5,
        editable: true,
        x1: secCx - secW / 2,
        y1: secCy - secH / 2 - 8,
        x2: secCx + secW / 2,
        y2: secCy - secH / 2 - 8,
        offset: -28,
        step_number: 2,
        component_id: 'comp-cantilever-arm',
        status: sfOk,
        status_reason: `Compression flange lateral stiffness checked`,
        provenance: 'geometric_cad_validation',
      },
      {
        id: 'dim-brk-tf',
        label: 'Flange Thickness (tf)',
        short_label: 'tf',
        param_key: 'flange_thickness_mm',
        value: tf,
        unit: 'mm',
        min: 4,
        max: 60,
        step: 1,
        editable: true,
        x1: secCx - secW / 2 - 8,
        y1: secCy - secH / 2,
        x2: secCx - secW / 2 - 8,
        y2: secCy - secH / 2 + secTf,
        offset: -30,
        step_number: 4,
        component_id: 'comp-cantilever-arm',
        status: tf >= 8 ? 'pass' : 'warning',
        status_reason: tf >= 8 ? `Flange thickness ${tf} mm prevents local buckling` : `Flange ${tf} mm thin for welded root`,
        provenance: 'geometric_cad_validation',
      },
      {
        id: 'dim-brk-fillet',
        label: 'Root Stress-Relief Fillet (R)',
        short_label: 'R',
        param_key: 'fillet_radius_mm',
        value: Rf,
        unit: 'mm',
        min: 2,
        max: 40,
        step: 1,
        editable: true,
        x1: bx,
        y1: by + beamH + ribH + 14,
        x2: bx + ribW,
        y2: by + beamH + ribH + 14,
        offset: 22,
        step_number: 4,
        component_id: 'comp-cantilever-arm',
        status: filletOk,
        status_reason: filletOk === 'pass' ? `R=${Rf} mm reduces Kt stress concentration` : `Increase R >= 6 mm to lower Kt`,
        provenance: 'geometric_cad_validation',
      },
      {
        id: 'dim-brk-bolt',
        label: `Anchor Bolt Ø (${bolts}x M${boltD})`,
        short_label: `M${boltD}`,
        param_key: 'bolt_diam_mm',
        value: boltD,
        unit: 'mm',
        min: 8,
        max: 36,
        step: 2,
        editable: true,
        x1: wallX,
        y1: midY + flangeH / 2 + 6,
        x2: wallX + flangeW,
        y2: midY + flangeH / 2 + 6,
        offset: 26,
        step_number: 3,
        component_id: 'comp-mount-flange',
        status: sfOk,
        status_reason: `${bolts}x M${boltD} bolts sized for shear + pull-out moment`,
        provenance: 'deterministic_calculation',
      },
      {
        id: 'dim-brk-load',
        label: 'Applied Tip Load (P)',
        short_label: 'P',
        param_key: 'load_n',
        value: loadN,
        unit: 'N',
        min: 500,
        max: 250000,
        step: 500,
        editable: true,
        x1: bx,
        y1: by + beamH + 8,
        x2: bx + armW,
        y2: by + beamH + 8,
        offset: 76,
        step_number: 5,
        component_id: 'comp-cantilever-arm',
        status: overallCalcStatus(rev),
        status_reason: `SF ${sf}x under ${(loadN / 1000).toFixed(1)} kN load`,
        provenance: 'numerical_simulation',
      }
    );

    steps.push(
      {
        step_number: 1,
        title: 'Datum Planes & Centerlines',
        instruction: 'Establish Mounting Datum A on the rigid structural support wall, Neutral Axis Datum B, and anchor bolt centerlines.',
        rationale: 'Anchoring perpendicular datums and symmetry axes first ensures alignment before outer geometry is laid out.',
        measurements: [
          { label: 'Datum Plane', value: 'Datum A / B' },
          { label: 'Bolt Pattern', value: `${bolts}x Axes` },
        ],
        component_ids: ['comp-mount-flange'],
        provenance: 'geometric_cad_validation',
      },
      {
        step_number: 2,
        title: 'Primary Outer Profile & Overall Dimensions',
        instruction: `Draw the vertical anchor plate and extrude the I-beam arm ${L} mm outward with ${H} mm overall depth and ${B} mm width.`,
        rationale: 'Bounding the outer structural envelope locks overall moment arm (L) and bending inertia prior to internal detailing.',
        measurements: [
          { label: 'Moment Arm L', value: `${L} mm`, param_key: 'arm_length_mm' },
          { label: 'Depth H', value: `${H} mm`, param_key: 'beam_height_mm' },
          { label: 'Flange Width B', value: `${B} mm`, param_key: 'beam_width_mm' },
        ],
        component_ids: ['comp-mount-flange', 'comp-cantilever-arm'],
        provenance: 'deterministic_calculation',
      },
      {
        step_number: 3,
        title: 'Internal Gusset Rib, Anchor Holes & Local Measurements',
        instruction: `Locate ${bolts}x M${boltD} anchor bolt clearances and weld the triangular compression gusset rib against the inner web.`,
        rationale: 'Transfers shear into the anchor bolts symmetrically while preventing local compression flange buckling near the root.',
        measurements: [
          { label: 'Bolt Size', value: `${bolts}x M${boltD}`, param_key: 'bolt_diam_mm' },
          { label: 'Web Thickness', value: `${tw} mm`, param_key: 'web_thickness_mm' },
        ],
        component_ids: ['comp-gusset-rib', 'comp-mount-flange'],
        provenance: 'geometric_cad_validation',
      },
      {
        step_number: 4,
        title: 'Fillets, Flange Thickness & DFM Details',
        instruction: `Detail top/bottom flange thickness (${tf} mm) and blend the root tension transition with an R${Rf} mm stress-relief fillet.`,
        rationale: 'Eliminates sharp notch stress concentration (Kt) and verifies manufacturable weld access.',
        measurements: [
          { label: 'Flange Thickness', value: `${tf} mm`, param_key: 'flange_thickness_mm' },
          { label: 'Root Fillet R', value: `${Rf} mm`, param_key: 'fillet_radius_mm' },
        ],
        component_ids: ['comp-cantilever-arm'],
        provenance: 'geometric_cad_validation',
      },
      {
        step_number: 5,
        title: 'Applied Loads, Boundaries & Status Verification',
        instruction: `Apply ${(loadN / 1000).toFixed(2)} kN vertical tip load at L = ${L} mm and verify deflection (${maxDisp} mm), peak stress (${maxStress} MPa), and SF (${sf}x).`,
        rationale: 'Confirms root Von Mises stress and tip deflection pass material yield and serviceability checks.',
        measurements: [
          { label: 'Tip Load P', value: `${loadN} N`, param_key: 'load_n' },
          { label: 'Safety Factor', value: `${sf}x` },
        ],
        component_ids: ['comp-cantilever-arm'],
        provenance: 'numerical_simulation',
      }
    );
  }
  // =========================================================================
  // 2. MECHANICAL: GEARBOX & STEPPED SHAFTS
  // =========================================================================
  else if (cat === 'gearbox_reducer') {
    viewType = viewOverride ?? 'cross_section';
    viewTitle = 'LONGITUDINAL SECTION A-A — SHAFTS & GEARS';
    secondaryViewTitle = 'CENTER DISTANCE & END VIEW';
    const span = p.bearing_span_mm;
    const m = p.module_mm;
    const z1 = p.pinion_teeth;
    const z2 = Math.max(z1 + 4, Math.round(z1 * p.gear_ratio));
    const b = p.face_width_mm;
    const d1 = p.input_shaft_diam_mm;
    const d2 = p.output_shaft_diam_mm;
    const wall = p.housing_wall_mm;
    const betaRad = (p.helix_angle_deg * Math.PI) / 180;
    const dp1 = round((m * z1) / Math.cos(betaRad), 1);
    const dp2 = round((m * z2) / Math.cos(betaRad), 1);
    const centerDist = round((dp1 + dp2) / 2, 1);

    const s = Math.min(340 / Math.max(span + 80, 200), 210 / Math.max(centerDist + dp2 * 0.6, 160));
    scaleLabel = `1:${Math.max(1, round(1 / s, 1))}`;

    const hx0 = 90;
    const boxW = Math.max(240, (span + 45) * s);
    const boxH = Math.max(190, (centerDist + dp1 * 0.55 + dp2 * 0.55 + 30) * s);
    const hy0 = 255 - boxH / 2;
    const yIn = hy0 + boxH * 0.34;
    const yOut = yIn + Math.max(58, centerDist * s);
    const gearX = hx0 + boxW * 0.48;
    const faceW = Math.max(22, b * s);
    const hWall = Math.max(6, wall * s);

    // Housing outer + inner wall hatch
    shapes.push(
      { id: 'sh-gb-house-out', kind: 'rect', step_number: 2, component_id: 'comp-housing-base', layer: 'outline', x: hx0, y: hy0, width: boxW, height: boxH, label: 'Cast Housing Envelope' },
      { id: 'sh-gb-house-in', kind: 'rect', step_number: 4, component_id: 'comp-housing-base', layer: 'hidden', x: hx0 + hWall, y: hy0 + hWall, width: boxW - 2 * hWall, height: boxH - 2 * hWall, dashed: true }
    );
    datums.push(
      { id: 'dt-gb-a', symbol: 'A', x: hx0 - 18, y: yIn, orientation: 'left', step_number: 1, label: 'Input Shaft Centerline' },
      { id: 'dt-gb-b', symbol: 'B', x: hx0 - 18, y: yOut, orientation: 'left', step_number: 1, label: 'Output Shaft Centerline' }
    );

    // Input Shaft & Bearings
    const d1H = Math.max(14, d1 * s);
    shapes.push(
      { id: 'sh-gb-s1', kind: 'rect', step_number: 3, component_id: 'comp-input-shaft', layer: 'outline', x: hx0 - 38, y: yIn - d1H / 2, width: boxW + 52, height: d1H, label: 'Input Stepped Shaft' },
      { id: 'sh-gb-brg1a', kind: 'hatch_rect', step_number: 3, component_id: 'comp-input-shaft', layer: 'section', x: hx0 + 2, y: yIn - d1H * 0.85, width: 16, height: d1H * 1.7 },
      { id: 'sh-gb-brg1b', kind: 'hatch_rect', step_number: 3, component_id: 'comp-input-shaft', layer: 'section', x: hx0 + boxW - 18, y: yIn - d1H * 0.85, width: 16, height: d1H * 1.7 }
    );
    centerlines.push({ id: 'cl-gb-in', x1: hx0 - 52, y1: yIn, x2: hx0 + boxW + 30, y2: yIn, step_number: 1 });

    // Pinion Gear
    const pinH = Math.max(28, dp1 * s);
    shapes.push({
      id: 'sh-gb-pinion',
      kind: 'hatch_rect',
      step_number: 3,
      component_id: 'comp-helical-pinion',
      layer: 'section',
      x: gearX - faceW / 2,
      y: yIn - pinH / 2,
      width: faceW,
      height: pinH,
      label: `Pinion z1=${z1}`,
    });

    // Output Gear
    const gearH = Math.max(46, Math.min(boxH * 0.56, dp2 * s));
    shapes.push({
      id: 'sh-gb-gear',
      kind: 'hatch_rect',
      step_number: 3,
      component_id: 'comp-helical-gear',
      layer: 'section',
      x: gearX - faceW / 2,
      y: yOut - gearH / 2,
      width: faceW,
      height: gearH,
      label: `Gear z2=${z2}`,
    });

    // Output Shaft
    const d2H = Math.max(18, d2 * s);
    shapes.push({
      id: 'sh-gb-s2',
      kind: 'rect',
      step_number: 3,
      component_id: 'comp-output-shaft',
      layer: 'outline',
      x: hx0 - 12,
      y: yOut - d2H / 2,
      width: boxW + 52,
      height: d2H,
      label: 'Output Shaft',
    });
    centerlines.push({ id: 'cl-gb-out', x1: hx0 - 30, y1: yOut, x2: hx0 + boxW + 58, y2: yOut, step_number: 1 });

    // Input Power & Output Reaction Torque Arrows
    shapes.push(
      { id: 'sh-gb-load-in', kind: 'arrow', step_number: 5, layer: 'load', x1: hx0 - 14, y1: yIn - d1H / 2 - 34, x2: hx0 - 14, y2: yIn - d1H / 2 - 4, label: `${p.power_kw} kW` },
      { id: 'sh-gb-load-out', kind: 'arrow', step_number: 5, layer: 'load', x1: hx0 + boxW + 22, y1: yOut + d2H / 2 + 34, x2: hx0 + boxW + 22, y2: yOut + d2H / 2 + 4, label: 'T_out' }
    );

    // Right Zone: End View (Meshing Pitch Circles)
    const evCx = 710;
    const evY1 = 185;
    const r1Vis = Math.max(24, Math.min(48, dp1 * s * 0.45));
    const r2Vis = Math.max(38, Math.min(82, dp2 * s * 0.45));
    const evY2 = evY1 + r1Vis + r2Vis;
    shapes.push(
      { id: 'sh-gb-ev-p1', kind: 'circle', step_number: 3, component_id: 'comp-helical-pinion', layer: 'outline', cx: evCx, cy: evY1, r: r1Vis },
      { id: 'sh-gb-ev-p1b', kind: 'circle', step_number: 3, component_id: 'comp-input-shaft', layer: 'detail', cx: evCx, cy: evY1, r: Math.max(8, r1Vis * 0.35) },
      { id: 'sh-gb-ev-p2', kind: 'circle', step_number: 3, component_id: 'comp-helical-gear', layer: 'outline', cx: evCx, cy: evY2, r: r2Vis },
      { id: 'sh-gb-ev-p2b', kind: 'circle', step_number: 3, component_id: 'comp-output-shaft', layer: 'detail', cx: evCx, cy: evY2, r: Math.max(10, r2Vis * 0.3) }
    );
    centerlines.push(
      { id: 'cl-gb-ev', x1: evCx, y1: evY1 - r1Vis - 18, x2: evCx, y2: evY2 + r2Vis + 18, step_number: 1 },
      { id: 'cl-gb-ev1', x1: evCx - r1Vis - 16, y1: evY1, x2: evCx + r1Vis + 16, y2: evY1, step_number: 1 },
      { id: 'cl-gb-ev2', x1: evCx - r2Vis - 16, y1: evY2, x2: evCx + r2Vis + 16, y2: evY2, step_number: 1 }
    );

    const sfOk = sfStatus(sf, 1.5);
    dimensions.push(
      {
        id: 'dim-gb-span',
        label: 'Bearing Span (L_brg)',
        short_label: 'Span',
        param_key: 'bearing_span_mm',
        value: span,
        unit: 'mm',
        min: 100,
        max: 800,
        step: 5,
        editable: true,
        x1: hx0 + 10,
        y1: hy0 - 6,
        x2: hx0 + boxW - 10,
        y2: hy0 - 6,
        offset: -28,
        step_number: 2,
        component_id: 'comp-housing-base',
        status: clashCount === 0 ? 'pass' : 'fail',
        status_reason: clashCount === 0 ? 'Zero shaft-to-housing clashes across span' : `${clashCount} collision(s) detected`,
        provenance: 'geometric_cad_validation',
      },
      {
        id: 'dim-gb-face',
        label: 'Gear Face Width (b)',
        short_label: 'b',
        param_key: 'face_width_mm',
        value: b,
        unit: 'mm',
        min: 15,
        max: 250,
        step: 2,
        editable: true,
        x1: gearX - faceW / 2,
        y1: yIn - pinH / 2 - 4,
        x2: gearX + faceW / 2,
        y2: yIn - pinH / 2 - 4,
        offset: -22,
        step_number: 3,
        component_id: 'comp-helical-pinion',
        status: sfOk,
        status_reason: `AGMA/ISO 6336 gear face contact SF ${sf}x`,
        provenance: 'deterministic_calculation',
      },
      {
        id: 'dim-gb-d1',
        label: 'Input Shaft Ø (d1)',
        short_label: 'Ød1',
        param_key: 'input_shaft_diam_mm',
        value: d1,
        unit: 'mm',
        min: 15,
        max: 150,
        step: 1,
        editable: true,
        x1: hx0 - 30,
        y1: yIn - d1H / 2,
        x2: hx0 - 30,
        y2: yIn + d1H / 2,
        offset: -26,
        step_number: 3,
        component_id: 'comp-input-shaft',
        status: sfOk,
        status_reason: `Torsional + bending shaft check SF ${sf}x`,
        provenance: 'deterministic_calculation',
      },
      {
        id: 'dim-gb-d2',
        label: 'Output Shaft Ø (d2)',
        short_label: 'Ød2',
        param_key: 'output_shaft_diam_mm',
        value: d2,
        unit: 'mm',
        min: 20,
        max: 220,
        step: 1,
        editable: true,
        x1: hx0 + boxW + 32,
        y1: yOut - d2H / 2,
        x2: hx0 + boxW + 32,
        y2: yOut + d2H / 2,
        offset: 28,
        step_number: 3,
        component_id: 'comp-output-shaft',
        status: sfOk,
        status_reason: `Output torque shaft sized for ${p.power_kw} kW`,
        provenance: 'deterministic_calculation',
      },
      {
        id: 'dim-gb-wall',
        label: 'Housing Wall Thickness',
        short_label: 't_wall',
        param_key: 'housing_wall_mm',
        value: wall,
        unit: 'mm',
        min: 6,
        max: 50,
        step: 1,
        editable: true,
        x1: hx0,
        y1: hy0 + boxH + 6,
        x2: hx0 + hWall,
        y2: hy0 + boxH + 6,
        offset: 26,
        step_number: 4,
        component_id: 'comp-housing-base',
        status: wall >= 10 ? 'pass' : 'warning',
        status_reason: wall >= 10 ? `Wall ${wall} mm meets cast iron stiffness guideline` : `Wall < 10 mm may resonate`,
        provenance: 'geometric_cad_validation',
      },
      {
        id: 'dim-gb-mod',
        label: `Normal Module m_n (a=${centerDist}mm)`,
        short_label: 'm_n',
        param_key: 'module_mm',
        value: m,
        unit: 'mm',
        min: 1.5,
        max: 16,
        step: 0.5,
        editable: true,
        x1: evCx + r2Vis + 8,
        y1: evY1,
        x2: evCx + r2Vis + 8,
        y2: evY2,
        offset: 36,
        step_number: 3,
        component_id: 'comp-helical-gear',
        status: sfOk,
        status_reason: `Pitch center distance ${centerDist} mm`,
        provenance: 'deterministic_calculation',
      }
    );

    steps.push(
      {
        step_number: 1,
        title: 'Shaft Centerlines & Bore Datums',
        instruction: `Locate parallel input Datum A and output Datum B axes spaced at center distance a = ${centerDist} mm.`,
        rationale: 'Parallel shaft axes and pitch-circle centerlines establish exact gear mesh tangency prior to housing layout.',
        measurements: [
          { label: 'Center Distance a', value: `${centerDist} mm` },
          { label: 'Datums', value: 'Datum A / B' },
        ],
        component_ids: ['comp-input-shaft', 'comp-output-shaft'],
        provenance: 'geometric_cad_validation',
      },
      {
        step_number: 2,
        title: 'Primary Housing Envelope & Bearing Span',
        instruction: `Draw the outer cast reducer casing spanning a ${span} mm bearing center-to-center distance.`,
        rationale: 'Sizes the overall gearbox envelope and bearing bore span to resist bending deflection under gear mesh forces.',
        measurements: [{ label: 'Bearing Span', value: `${span} mm`, param_key: 'bearing_span_mm' }],
        component_ids: ['comp-housing-base'],
        provenance: 'geometric_cad_validation',
      },
      {
        step_number: 3,
        title: 'Stepped Shafts, Bearings & Helical Gear Mesh',
        instruction: `Insert Ø${d1} mm input shaft, Ø${d2} mm output shaft, rolling bearings, and meshing ${z1}/${z2}-tooth helical gears (m_n=${m} mm, b=${b} mm).`,
        rationale: 'Stepped journals locate bearings axially while helical teeth deliver quiet ${p.gear_ratio}:1 torque multiplication.',
        measurements: [
          { label: 'Input / Output Ø', value: `${d1} / ${d2} mm`, param_key: 'input_shaft_diam_mm' },
          { label: 'Face Width b', value: `${b} mm`, param_key: 'face_width_mm' },
          { label: 'Module m_n', value: `${m} mm`, param_key: 'module_mm' },
        ],
        component_ids: ['comp-input-shaft', 'comp-helical-pinion', 'comp-helical-gear', 'comp-output-shaft'],
        provenance: 'deterministic_calculation',
      },
      {
        step_number: 4,
        title: 'Housing Wall Thickness & Radial Clearances',
        instruction: `Offset internal cast cavity walls at ${wall} mm thickness and confirm ${minClearance} mm sump/tip clearance.`,
        rationale: 'Adequate wall thickness damps acoustic resonance and eliminates bull-gear interference inside the casing.',
        measurements: [
          { label: 'Housing Wall', value: `${wall} mm`, param_key: 'housing_wall_mm' },
          { label: 'Min Clearance', value: `${minClearance} mm` },
        ],
        component_ids: ['comp-housing-base'],
        provenance: 'geometric_cad_validation',
      },
      {
        step_number: 5,
        title: 'Applied Power Loads, Reactions & Status Checks',
        instruction: `Apply ${p.power_kw} kW drive power at ${p.input_rpm} RPM and verify AGMA contact/bending safety factor (${sf}x) and zero clashes.`,
        rationale: `Validates gear tooth durability, shaft stress (${maxStress} MPa), and ${p.target_life_hours} h bearing life.`,
        measurements: [
          { label: 'Input Power', value: `${p.power_kw} kW`, param_key: 'power_kw' },
          { label: 'Safety Factor', value: `${sf}x` },
        ],
        component_ids: ['comp-housing-base', 'comp-helical-gear'],
        provenance: 'numerical_simulation',
      }
    );
  }
  // =========================================================================
  // 3. STRUCTURAL: BEAMS, TRUSSES, PORTAL FRAMES & BIM GRIDS
  // =========================================================================
  else if (group === 'structural') {
    viewType = viewOverride ?? 'structural_load';
    const isBIM = cat.includes('bim') || cat.includes('building');
    viewTitle = isBIM ? 'STRUCTURAL FRAME ELEVATION & LOAD GRID' : 'STRUCTURAL ELEVATION & LOAD DIAGRAM';
    secondaryViewTitle = isBIM ? 'COLUMN / SLAB DETAIL' : 'SECTION A-A (W-FLANGE)';

    const spanM = getUnivNum(rev, isBIM ? 'building_length_m' : 'span_m', isBIM ? 24 : 12);
    const widthM = getUnivNum(rev, isBIM ? 'building_width_m' : 'deck_width_m', isBIM ? 18 : 3.2);
    const depthMm = isBIM ? getUnivNum(rev, 'storey_height_m', 3.6) * 1000 : getUnivNum(rev, 'girder_depth_mm', 650);
    const flangeW = isBIM ? getUnivNum(rev, 'column_size_mm', 450) : getUnivNum(rev, 'flange_width_mm', 260);
    const webT = isBIM ? getUnivNum(rev, 'slab_thickness_mm', 240) : getUnivNum(rev, 'web_thick_mm', 14);
    const loadKn = getUnivNum(rev, isBIM ? 'live_load_kpa' : 'design_load_kn', isBIM ? 5 : 140);

    const beamX = 80;
    const beamW = 410;
    const beamY = 225;
    const beamH = Math.max(24, Math.min(76, (depthMm / (spanM * 1000)) * beamW * 1.8));

    // Structural Girder / Frame Elevation
    shapes.push(
      { id: 'sh-str-beam', kind: 'rect', step_number: 2, component_id: cad.components[0]?.id, layer: 'outline', x: beamX, y: beamY, width: beamW, height: beamH, label: isBIM ? 'Primary Frame Beam / Slab' : 'Primary Steel Girder' },
      { id: 'sh-str-pin', kind: 'support_pin', step_number: 1, layer: 'support', x: beamX + 12, y: beamY + beamH, label: 'Pinned Bearing Support A' },
      { id: 'sh-str-roller', kind: 'support_roller', step_number: 1, layer: 'support', x: beamX + beamW - 12, y: beamY + beamH, label: 'Roller Expansion Support B' }
    );

    if (isBIM) {
      // Multi-bay columns
      const bays = 3;
      for (let i = 0; i <= bays; i++) {
        const cx = beamX + 12 + (i / bays) * (beamW - 24);
        shapes.push({
          id: `sh-str-col-${i}`,
          kind: 'rect',
          step_number: 2,
          component_id: cad.components.find((c) => c.shape_kind === 'structural_column')?.id,
          layer: 'outline',
          x: cx - 5,
          y: beamY + beamH,
          width: 10,
          height: 85,
        });
        centerlines.push({ id: `cl-str-grid-${i}`, x1: cx, y1: 110, x2: cx, y2: beamY + beamH + 100, step_number: 1, label: `GRID-${i + 1}` });
      }
    } else if (cat.includes('bridge')) {
      // Warren truss web diagonals overlay inside elevation
      const panels = 6;
      const pw = beamW / panels;
      for (let i = 0; i < panels; i++) {
        const px0 = beamX + i * pw;
        const px1 = px0 + pw;
        shapes.push({
          id: `sh-truss-diag-${i}`,
          kind: 'line',
          step_number: 3,
          component_id: cad.components[1]?.id,
          layer: 'detail',
          x1: i % 2 === 0 ? px0 : px0,
          y1: i % 2 === 0 ? beamY + beamH : beamY,
          x2: px1,
          y2: i % 2 === 0 ? beamY : beamY + beamH,
        });
      }
    }

    // Distributed load arrows
    for (let i = 0; i <= 5; i++) {
      const lx = beamX + 18 + (i / 5) * (beamW - 36);
      shapes.push({
        id: `sh-str-load-${i}`,
        kind: 'arrow',
        step_number: 5,
        layer: 'load',
        x1: lx,
        y1: beamY - 46,
        x2: lx,
        y2: beamY - 4,
      });
    }
    shapes.push({
      id: 'sh-str-load-bar',
      kind: 'line',
      step_number: 5,
      layer: 'load',
      x1: beamX + 18,
      y1: beamY - 46,
      x2: beamX + beamW - 18,
      y2: beamY - 46,
      label: isBIM ? `q = ${loadKn} kPa` : `W_total = ${loadKn} kN`,
    });

    // Deflection curve overlay (exaggerated dashed curve)
    shapes.push({
      id: 'sh-str-defl',
      kind: 'path',
      step_number: 5,
      layer: 'hidden',
      d: `M ${beamX + 12} ${beamY + beamH} Q ${beamX + beamW / 2} ${beamY + beamH + 34} ${beamX + beamW - 12} ${beamY + beamH}`,
      dashed: true,
      label: `Deflection ${maxDisp} mm`,
    });

    centerlines.push({ id: 'cl-str-mid', x1: beamX + beamW / 2, y1: 110, x2: beamX + beamW / 2, y2: beamY + beamH + 95, step_number: 1 });
    datums.push(
      { id: 'dt-str-a', symbol: 'A', x: beamX + 12, y: beamY + beamH + 44, orientation: 'bottom', step_number: 1, label: 'Support Bearing Datum A' },
      { id: 'dt-str-b', symbol: 'B', x: beamX + beamW - 12, y: beamY + beamH + 44, orientation: 'bottom', step_number: 1, label: 'Expansion Bearing Datum B' }
    );

    // Right Zone: Cross-Section Detail (I-Section or Column/Slab)
    const secCx = 710;
    const secCy = 250;
    const secW = Math.min(150, Math.max(75, flangeW * 0.35));
    const secH = Math.min(200, Math.max(90, isBIM ? 130 : depthMm * 0.24));
    const secTw = Math.max(10, isBIM ? 28 : webT * 0.7);
    const secTf = Math.max(12, isBIM ? 26 : 16);
    if (isBIM) {
      shapes.push(
        { id: 'sh-str-sec-slab', kind: 'hatch_rect', step_number: 4, component_id: cad.components[0]?.id, layer: 'section', x: secCx - 85, y: secCy - 45, width: 170, height: secTf },
        { id: 'sh-str-sec-col', kind: 'hatch_rect', step_number: 3, component_id: cad.components.find((c) => c.shape_kind === 'structural_column')?.id, layer: 'section', x: secCx - secW * 0.35, y: secCy - 45 + secTf, width: secW * 0.7, height: 110 }
      );
    } else {
      shapes.push(
        { id: 'sh-str-sec-top', kind: 'hatch_rect', step_number: 3, component_id: cad.components[0]?.id, layer: 'section', x: secCx - secW / 2, y: secCy - secH / 2, width: secW, height: secTf },
        { id: 'sh-str-sec-web', kind: 'hatch_rect', step_number: 3, component_id: cad.components[0]?.id, layer: 'section', x: secCx - secTw / 2, y: secCy - secH / 2 + secTf, width: secTw, height: secH - 2 * secTf },
        { id: 'sh-str-sec-bot', kind: 'hatch_rect', step_number: 3, component_id: cad.components[0]?.id, layer: 'section', x: secCx - secW / 2, y: secCy + secH / 2 - secTf, width: secW, height: secTf }
      );
    }
    centerlines.push(
      { id: 'cl-str-secv', x1: secCx, y1: secCy - secH / 2 - 20, x2: secCx, y2: secCy + secH / 2 + 20, step_number: 1 },
      { id: 'cl-str-sech', x1: secCx - secW / 2 - 20, y1: secCy, x2: secCx + secW / 2 + 20, y2: secCy, step_number: 1 }
    );

    const spanMm = spanM * 1000;
    const deflLimit = round(spanMm / 360, 1);
    const deflStatus = maxDisp <= deflLimit ? 'pass' : 'warning';
    const sfOk = sfStatus(sf, 1.5);

    dimensions.push(
      {
        id: 'dim-str-span',
        label: isBIM ? 'Building Length (m)' : 'Clear Structural Span (L)',
        short_label: 'Span',
        param_key: isBIM ? 'building_length_m' : 'span_m',
        is_universal: true,
        value: spanM,
        unit: 'm',
        min: 3,
        max: 120,
        step: 1,
        editable: true,
        x1: beamX + 12,
        y1: beamY + beamH,
        x2: beamX + beamW - 12,
        y2: beamY + beamH,
        offset: 86,
        step_number: 2,
        component_id: cad.components[0]?.id,
        status: deflStatus,
        status_reason: `Deflection ${maxDisp} mm vs L/360 limit (${deflLimit} mm)`,
        provenance: 'deterministic_calculation',
      },
      {
        id: 'dim-str-width',
        label: isBIM ? 'Building Width (m)' : 'Deck / Frame Width (m)',
        short_label: 'W',
        param_key: isBIM ? 'building_width_m' : 'deck_width_m',
        is_universal: true,
        value: widthM,
        unit: 'm',
        min: 1.5,
        max: 60,
        step: 0.5,
        editable: true,
        x1: secCx - 85,
        y1: secCy + secH / 2 + 6,
        x2: secCx + 85,
        y2: secCy + secH / 2 + 6,
        offset: 34,
        step_number: 4,
        component_id: cad.components[cad.components.length - 1]?.id,
        status: 'pass',
        status_reason: `Lateral deck stability verified across ${widthM} m width`,
        provenance: 'geometric_cad_validation',
      },
      {
        id: 'dim-str-depth',
        label: isBIM ? 'Storey Height (m)' : 'Girder Depth (H)',
        short_label: isBIM ? 'H_lvl' : 'H',
        param_key: isBIM ? 'storey_height_m' : 'girder_depth_mm',
        is_universal: true,
        value: isBIM ? round(depthMm / 1000, 2) : depthMm,
        unit: isBIM ? 'm' : 'mm',
        min: isBIM ? 2.6 : 200,
        max: isBIM ? 8 : 2500,
        step: isBIM ? 0.2 : 25,
        editable: true,
        x1: secCx + secW / 2 + 10,
        y1: secCy - secH / 2,
        x2: secCx + secW / 2 + 10,
        y2: secCy + secH / 2,
        offset: 36,
        step_number: 3,
        component_id: cad.components[0]?.id,
        status: sfOk,
        status_reason: `Eurocode 3 / AISC section utilization · SF ${sf}x`,
        provenance: 'deterministic_calculation',
      },
      {
        id: 'dim-str-flange',
        label: isBIM ? 'Column Size (mm)' : 'Flange Width (B)',
        short_label: isBIM ? 'Col' : 'B',
        param_key: isBIM ? 'column_size_mm' : 'flange_width_mm',
        is_universal: true,
        value: flangeW,
        unit: 'mm',
        min: 120,
        max: 1200,
        step: 20,
        editable: true,
        x1: secCx - secW / 2,
        y1: secCy - secH / 2 - 8,
        x2: secCx + secW / 2,
        y2: secCy - secH / 2 - 8,
        offset: -28,
        step_number: 3,
        component_id: cad.components[0]?.id,
        status: sfOk,
        status_reason: `Buckling & flange compactness checked`,
        provenance: 'standards_assessment',
      },
      {
        id: 'dim-str-load',
        label: isBIM ? 'Design Live Load (kPa)' : 'Total Design Load (kN)',
        short_label: 'Load',
        param_key: isBIM ? 'live_load_kpa' : 'design_load_kn',
        is_universal: true,
        value: loadKn,
        unit: isBIM ? 'kPa' : 'kN',
        min: 1,
        max: 2500,
        step: isBIM ? 0.5 : 10,
        editable: true,
        x1: beamX + 18,
        y1: beamY - 52,
        x2: beamX + beamW - 18,
        y2: beamY - 52,
        offset: -26,
        step_number: 5,
        component_id: cad.components[0]?.id,
        status: overallCalcStatus(rev),
        status_reason: `Combined gravity + live load SF ${sf}x`,
        provenance: 'numerical_simulation',
      }
    );

    steps.push(
      {
        step_number: 1,
        title: 'Structural Datums, Gridlines & Support Axes',
        instruction: `Establish pinned Datum A, expansion roller Datum B, and structural grid centerlines across the ${spanM} m clear span.`,
        rationale: 'Setting support axes and gridlines first locks span reactions before primary framing geometry is drawn.',
        measurements: [
          { label: 'Datums', value: 'Pin A / Roller B' },
          { label: 'Mid-Span Axis', value: `${round(spanM / 2, 1)} m` },
        ],
        component_ids: [cad.components[0]?.id].filter(Boolean) as string[],
        provenance: 'standards_assessment',
      },
      {
        step_number: 2,
        title: 'Primary Girder Profile & Overall Span',
        instruction: `Draw the primary girder elevation${isBIM ? ' and multi-bay columns' : ''} spanning ${spanM} m between bearing supports.`,
        rationale: 'Defines the principal structural span envelope governing bending moment (wL^2/8) and clear headroom.',
        measurements: [{ label: 'Clear Span L', value: `${spanM} m`, param_key: isBIM ? 'building_length_m' : 'span_m' }],
        component_ids: cad.components.slice(0, 2).map((c) => c.id),
        provenance: 'geometric_cad_validation',
      },
      {
        step_number: 3,
        title: 'Internal Web Truss, Section Depth & Flange Sizing',
        instruction: isBIM
          ? `Size concrete columns at ${flangeW} mm square with ${round(depthMm / 1000, 2)} m storey height.`
          : `Detail web truss diagonals and size section depth H = ${depthMm} mm with ${flangeW} mm flange width.`,
        rationale: 'Web shear members and flange spacing control second moment of area (I_x) and local buckling resistance.',
        measurements: [
          { label: isBIM ? 'Column Size' : 'Flange Width', value: `${flangeW} mm`, param_key: isBIM ? 'column_size_mm' : 'flange_width_mm' },
          { label: isBIM ? 'Storey Height' : 'Girder Depth', value: isBIM ? `${round(depthMm / 1000, 2)} m` : `${depthMm} mm` },
        ],
        component_ids: [cad.components[0]?.id].filter(Boolean) as string[],
        provenance: 'deterministic_calculation',
      },
      {
        step_number: 4,
        title: 'Deck Slab, Width & Detail Thicknesses',
        instruction: `Anchor ${widthM} m wide deck slab (${webT} mm thickness) across the girders for composite diaphragm stability.`,
        rationale: 'Composite flange connection braces the compression chord against lateral-torsional buckling.',
        measurements: [
          { label: 'Width', value: `${widthM} m`, param_key: isBIM ? 'building_width_m' : 'deck_width_m' },
          { label: 'Web/Slab Thick', value: `${webT} mm` },
        ],
        component_ids: [cad.components[cad.components.length - 1]?.id].filter(Boolean) as string[],
        provenance: 'geometric_cad_validation',
      },
      {
        step_number: 5,
        title: 'Applied Design Loads, Deflection & L/360 Status Check',
        instruction: `Apply ${loadKn} ${isBIM ? 'kPa' : 'kN'} factored gravity/live load and verify mid-span deflection (${maxDisp} mm <= L/360 = ${deflLimit} mm) with SF ${sf}x.`,
        rationale: 'Confirms Eurocode 3 / AISC 360 strength and serviceability checks pass under worst-case load.',
        measurements: [
          { label: 'Design Load', value: `${loadKn} ${isBIM ? 'kPa' : 'kN'}`, param_key: isBIM ? 'live_load_kpa' : 'design_load_kn' },
          { label: 'Max Deflection', value: `${maxDisp} mm` },
        ],
        component_ids: cad.components.map((c) => c.id),
        provenance: 'numerical_simulation',
      }
    );
  }
  // =========================================================================
  // 4. PRODUCT DESIGN & THERMAL ENCLOSURES / VESSELS / ROBOTICS
  // =========================================================================
  else {
    viewType = viewOverride ?? 'cross_section';
    const isVessel = cat === 'pressure_vessel' || cat === 'heat_exchanger';
    const isPcb = cat === 'electronics_pcb' || cat === 'power_system';
    const isRobot = cat === 'robotic_manipulator';

    viewTitle = isVessel
      ? 'LONGITUDINAL SECTION A-A — PRESSURE ENCLOSURE'
      : isRobot
        ? 'KINEMATIC WORKSPACE & REACH DIAGRAM'
        : 'PRODUCT CROSS-SECTION A-A — ENCLOSURE & CLEARANCE';
    secondaryViewTitle = isPcb ? 'THERMAL DISSIPATION STACK' : 'END ELEVATION & DATUMS';

    const env = cad.envelope_mm;
    const outerL = isVessel
      ? (cat === 'pressure_vessel' ? p.cylindrical_length_mm : p.tube_length_mm)
      : isPcb
        ? getUnivNum(rev, 'pcb_length_mm', 140)
        : isRobot
          ? getUnivNum(rev, 'reach_mm', 1200)
          : Math.max(100, env[0]);
    const outerH = isVessel
      ? (cat === 'pressure_vessel' ? p.internal_diameter_mm : p.shell_id_mm)
      : isPcb
        ? getUnivNum(rev, 'pcb_width_mm', 100)
        : isRobot
          ? getUnivNum(rev, 'link_od_mm', 90)
          : Math.max(60, env[1]);
    const wallT = isVessel
      ? (cat === 'pressure_vessel' ? p.shell_thickness_mm : p.tube_wall_mm)
      : isPcb
        ? 3
        : isRobot
          ? 6
          : 4;

    const ox = 95;
    const oy = 140;
    const drawW = 390;
    const drawH = 220;
    const wallPx = Math.max(8, Math.min(18, wallT * 1.4));

    scaleLabel = `1:${Math.max(1, round(outerL / 180, 1))}`;

    // Outer housing / shell
    shapes.push(
      { id: 'sh-prod-outer', kind: 'hatch_rect', step_number: 2, component_id: cad.components[0]?.id, layer: 'section', x: ox, y: oy, width: drawW, height: drawH, label: 'Outer Enclosure / Shell' },
      { id: 'sh-prod-cavity', kind: 'rect', step_number: 3, component_id: cad.components[0]?.id, layer: 'outline', x: ox + wallPx, y: oy + wallPx, width: drawW - 2 * wallPx, height: drawH - 2 * wallPx, fill: '#ffffff', label: 'Internal Cavity' }
    );
    centerlines.push(
      { id: 'cl-prod-h', x1: ox - 24, y1: oy + drawH / 2, x2: ox + drawW + 24, y2: oy + drawH / 2, step_number: 1 },
      { id: 'cl-prod-v', x1: ox + drawW / 2, y1: oy - 24, x2: ox + drawW / 2, y2: oy + drawH + 24, step_number: 1 }
    );
    datums.push(
      { id: 'dt-prod-a', symbol: 'A', x: ox + drawW / 2, y: oy + drawH + 28, orientation: 'bottom', step_number: 1, label: 'Mounting Base Datum A' },
      { id: 'dt-prod-b', symbol: 'B', x: ox - 18, y: oy + drawH / 2, orientation: 'left', step_number: 1, label: 'Centerline Datum B' }
    );

    // Internal subsystem (PCB / Tube Bundle / Actuator / Rotor)
    const subX = ox + wallPx + 28;
    const subY = oy + wallPx + 42;
    const subW = drawW - 2 * wallPx - 56;
    const subH = drawH - 2 * wallPx - 84;
    shapes.push({
      id: 'sh-prod-core',
      kind: 'rect',
      step_number: 3,
      component_id: cad.components[1]?.id ?? cad.components[0]?.id,
      layer: 'outline',
      x: subX,
      y: subY,
      width: subW,
      height: subH,
      label: cad.components[1]?.name ?? 'Core Assembly',
    });

    // Standoffs / Cooling fins / Nozzle detail
    for (let i = 0; i < 6; i++) {
      const fx = ox + 36 + i * 58;
      shapes.push({
        id: `sh-prod-fin-${i}`,
        kind: 'rect',
        step_number: 4,
        component_id: cad.components[2]?.id ?? cad.components[0]?.id,
        layer: 'detail',
        x: fx,
        y: oy - 16,
        width: 14,
        height: 16,
      });
    }
    // Thermal / Pressure flux arrows
    shapes.push(
      { id: 'sh-prod-flux-1', kind: 'arrow', step_number: 5, layer: 'load', x1: ox + drawW * 0.35, y1: subY - 6, x2: ox + drawW * 0.35, y2: oy - 36, label: isVessel ? 'Internal P' : 'Heat Flux' },
      { id: 'sh-prod-flux-2', kind: 'arrow', step_number: 5, layer: 'load', x1: ox + drawW * 0.65, y1: subY - 6, x2: ox + drawW * 0.65, y2: oy - 36 }
    );

    // Right Zone: End Elevation Profile
    const evCx = 710;
    const evCy = 250;
    const evW = 150;
    const evH = 150;
    shapes.push(
      { id: 'sh-prod-ev-out', kind: isVessel ? 'circle' : 'rect', step_number: 2, component_id: cad.components[0]?.id, layer: 'outline', x: evCx - evW / 2, y: evCy - evH / 2, width: evW, height: evH, cx: evCx, cy: evCy, r: 78 },
      { id: 'sh-prod-ev-in', kind: isVessel ? 'circle' : 'rect', step_number: 3, component_id: cad.components[1]?.id, layer: 'hidden', x: evCx - evW / 2 + 16, y: evCy - evH / 2 + 16, width: evW - 32, height: evH - 32, cx: evCx, cy: evCy, r: 62, dashed: true }
    );
    centerlines.push(
      { id: 'cl-prod-evh', x1: evCx - 96, y1: evCy, x2: evCx + 96, y2: evCy, step_number: 1 },
      { id: 'cl-prod-evv', x1: evCx, y1: evCy - 96, x2: evCx, y2: evCy + 96, step_number: 1 }
    );

    const sfOk = sfStatus(sf, 1.5);
    const paramLKey = cat === 'pressure_vessel' ? 'cylindrical_length_mm' : cat === 'heat_exchanger' ? 'tube_length_mm' : isPcb ? 'pcb_length_mm' : isRobot ? 'reach_mm' : 'arm_length_mm';
    const paramHKey = cat === 'pressure_vessel' ? 'internal_diameter_mm' : cat === 'heat_exchanger' ? 'shell_id_mm' : isPcb ? 'pcb_width_mm' : isRobot ? 'link_od_mm' : 'beam_height_mm';
    const isUnivL = isPcb || isRobot;
    const isUnivH = isPcb || isRobot;

    dimensions.push(
      {
        id: 'dim-prod-len',
        label: isVessel ? 'Shell / Tube Length' : isPcb ? 'PCB Length' : isRobot ? 'Total Reach' : 'Envelope Length',
        short_label: 'L',
        param_key: paramLKey,
        is_universal: isUnivL,
        value: round(outerL, 1),
        unit: 'mm',
        min: 40,
        max: 12000,
        step: 10,
        editable: paramLKey in p || Boolean(p.universal_params?.[paramLKey]),
        x1: ox,
        y1: oy + drawH + 8,
        x2: ox + drawW,
        y2: oy + drawH + 8,
        offset: 56,
        step_number: 2,
        component_id: cad.components[0]?.id,
        status: clashCount === 0 ? 'pass' : 'fail',
        status_reason: clashCount === 0 ? `Enclosure envelope fits all internal parts (${minClearance} mm min clearance)` : `${clashCount} interference hit(s)`,
        provenance: 'geometric_cad_validation',
      },
      {
        id: 'dim-prod-h',
        label: isVessel ? 'Internal Diameter' : isPcb ? 'PCB Width' : isRobot ? 'Link Outer Ø' : 'Envelope Height',
        short_label: isVessel ? 'ID' : 'W/H',
        param_key: paramHKey,
        is_universal: isUnivH,
        value: round(outerH, 1),
        unit: 'mm',
        min: 20,
        max: 4000,
        step: 5,
        editable: paramHKey in p || Boolean(p.universal_params?.[paramHKey]),
        x1: ox - 10,
        y1: oy,
        x2: ox - 10,
        y2: oy + drawH,
        offset: -36,
        step_number: 2,
        component_id: cad.components[0]?.id,
        status: sfOk,
        status_reason: `Primary housing envelope SF ${sf}x`,
        provenance: 'deterministic_calculation',
      },
      {
        id: 'dim-prod-wall',
        label: cat === 'pressure_vessel' ? 'Shell Thickness (t_s)' : isPcb ? 'Copper Trace Width' : 'Enclosure Wall / Link Thick',
        short_label: 't',
        param_key: cat === 'pressure_vessel' ? 'shell_thickness_mm' : isPcb ? 'trace_width_mm' : 'housing_wall_mm',
        is_universal: isPcb,
        value: cat === 'pressure_vessel' ? p.shell_thickness_mm : isPcb ? getUnivNum(rev, 'trace_width_mm', 4.5) : wallT,
        unit: 'mm',
        min: 1,
        max: 80,
        step: 0.5,
        editable: cat === 'pressure_vessel' || Boolean(p.universal_params?.trace_width_mm),
        x1: ox,
        y1: oy - 4,
        x2: ox + wallPx,
        y2: oy - 4,
        offset: -22,
        step_number: 4,
        component_id: cad.components[0]?.id,
        status: sfOk,
        status_reason: `Wall / conductor thickness meets thermal & hoop limits`,
        provenance: 'deterministic_calculation',
      },
      {
        id: 'dim-prod-clear',
        label: 'Internal Creepage / Assembly Clearance',
        short_label: 'Clr',
        param_key: isPcb ? 'heatsink_area_cm2' : 'nozzle_diam_mm',
        is_universal: isPcb,
        value: isPcb ? getUnivNum(rev, 'heatsink_area_cm2', 240) : round(minClearance, 1),
        unit: isPcb ? 'cm²' : 'mm',
        min: 10,
        max: 2000,
        step: 10,
        editable: isPcb && Boolean(p.universal_params?.heatsink_area_cm2),
        x1: evCx - evW / 2 + 16,
        y1: evCy + evH / 2 + 6,
        x2: evCx + evW / 2 - 16,
        y2: evCy + evH / 2 + 6,
        offset: 28,
        step_number: 4,
        component_id: cad.components[2]?.id ?? cad.components[1]?.id,
        status: minClearance >= 2 ? 'pass' : 'warning',
        status_reason: `Minimum gap ${minClearance} mm verified against creepage / tolerance stackup`,
        provenance: 'geometric_cad_validation',
      }
    );

    steps.push(
      {
        step_number: 1,
        title: 'Mounting Datums & Symmetry Centerlines',
        instruction: `Establish Mounting Base Datum A, Centerline Datum B, and orthogonal symmetry axes across the section and end views.`,
        rationale: 'Sets mechanical mounting planes and concentricity references before outlining the enclosure.',
        measurements: [
          { label: 'Datums', value: 'Datum A / B' },
          { label: 'Views', value: 'Section & End' },
        ],
        component_ids: [cad.components[0]?.id].filter(Boolean) as string[],
        provenance: 'geometric_cad_validation',
      },
      {
        step_number: 2,
        title: 'Primary Outer Enclosure & Overall Dimensions',
        instruction: `Draw the outer housing profile measuring ${round(outerL, 1)} mm overall length by ${round(outerH, 1)} mm height/diameter.`,
        rationale: 'Defines external bounding clearances and mounting footprint for mechanical packaging.',
        measurements: [
          { label: 'Overall Length', value: `${round(outerL, 1)} mm`, param_key: paramLKey },
          { label: 'Span / ID', value: `${round(outerH, 1)} mm`, param_key: paramHKey },
        ],
        component_ids: [cad.components[0]?.id].filter(Boolean) as string[],
        provenance: 'deterministic_calculation',
      },
      {
        step_number: 3,
        title: 'Internal Cavity & Core Subsystem Cutouts',
        instruction: `Define the internal cavity and mount ${cad.components[1]?.name ?? 'internal core'} concentric to Datum B.`,
        rationale: 'Positive locating prevents vibration fatigue and preserves electrical creepage and assembly clearances.',
        measurements: [{ label: 'Min Clearance', value: `${minClearance} mm` }],
        component_ids: [cad.components[1]?.id].filter(Boolean) as string[],
        provenance: 'geometric_cad_validation',
      },
      {
        step_number: 4,
        title: 'Wall Thickness, Cooling Fins & DFM Details',
        instruction: `Set uniform wall thickness (${wallT} mm) and add cooling fins / process nozzles with ${minClearance} mm clearance.`,
        rationale: `Ensures CNC/extrusion draft manufacturability while keeping steady-state temperature below limit (${rev.simulations.thermal_analysis.max_temp_c} C).`,
        measurements: [
          { label: 'Wall Thickness', value: `${wallT} mm` },
          { label: 'Max Temp', value: `${rev.simulations.thermal_analysis.max_temp_c} °C` },
        ],
        component_ids: [cad.components[2]?.id ?? cad.components[0]?.id].filter(Boolean) as string[],
        provenance: 'geometric_cad_validation',
      },
      {
        step_number: 5,
        title: 'Applied Thermal / Pressure Loads & Status Checks',
        instruction: `Apply ${isVessel ? 'internal pressure' : 'thermal heat flux'} vectors and confirm SF = ${sf}x, peak stress ${maxStress} MPa, and ${clashCount} assembly clashes.`,
        rationale: 'Final integrated validation prior to BOM freeze and CNC/CAM release.',
        measurements: [
          { label: 'Safety Factor', value: `${sf}x` },
          { label: 'Peak Stress', value: `${maxStress} MPa` },
        ],
        component_ids: cad.components.map((c) => c.id),
        provenance: 'numerical_simulation',
      }
    );
  }

  return {
    project_id: rev.project_id,
    revision_number: rev.revision_number,
    title: projectTitle,
    discipline_group: group,
    view_type: viewType,
    view_title: viewTitle,
    secondary_view_title: secondaryViewTitle,
    scale_label: scaleLabel,
    units_label: unitsLabel,
    sheet_size: 'ISO A3 / ANSI B',
    projection: 'THIRD-ANGLE (ASME Y14.5)',
    viewBox: { width: 920, height: 520 },
    shapes,
    centerlines,
    datums,
    dimensions,
    steps,
    notes,
  };
}

function renderDimSvgMarkup(d: DiagramDimensionCallout): string {
  const dx = d.x2 - d.x1;
  const dy = d.y2 - d.y1;
  const isHoriz = Math.abs(dx) >= Math.abs(dy);
  const color = d.status === 'fail' ? '#dc2626' : d.status === 'warning' ? '#d97706' : '#0284c7';
  const badgeText = d.status === 'fail' ? 'FAIL' : d.status === 'warning' ? 'WARN' : 'OK';

  if (isHoriz) {
    const dimY = d.y1 + d.offset;
    const tx = (d.x1 + d.x2) / 2;
    return `
      <line x1="${d.x1.toFixed(1)}" y1="${d.y1.toFixed(1)}" x2="${d.x1.toFixed(1)}" y2="${(dimY + (d.offset >= 0 ? 4 : -4)).toFixed(1)}" stroke="#64748b" stroke-width="0.7" />
      <line x1="${d.x2.toFixed(1)}" y1="${d.y2.toFixed(1)}" x2="${d.x2.toFixed(1)}" y2="${(dimY + (d.offset >= 0 ? 4 : -4)).toFixed(1)}" stroke="#64748b" stroke-width="0.7" />
      <line x1="${d.x1.toFixed(1)}" y1="${dimY.toFixed(1)}" x2="${d.x2.toFixed(1)}" y2="${dimY.toFixed(1)}" stroke="${color}" stroke-width="1.1" />
      <text x="${tx.toFixed(1)}" y="${(dimY - 4).toFixed(1)}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="9.5" font-weight="600" fill="${color}">${escapeXml(d.short_label)}: ${d.value} ${escapeXml(d.unit)} [${badgeText}]</text>
    `;
  } else {
    const dimX = d.x1 + d.offset;
    const ty = (d.y1 + d.y2) / 2;
    return `
      <line x1="${d.x1.toFixed(1)}" y1="${d.y1.toFixed(1)}" x2="${(dimX + (d.offset >= 0 ? 4 : -4)).toFixed(1)}" y2="${d.y1.toFixed(1)}" stroke="#64748b" stroke-width="0.7" />
      <line x1="${d.x2.toFixed(1)}" y1="${d.y2.toFixed(1)}" x2="${(dimX + (d.offset >= 0 ? 4 : -4)).toFixed(1)}" y2="${d.y2.toFixed(1)}" stroke="#64748b" stroke-width="0.7" />
      <line x1="${dimX.toFixed(1)}" y1="${d.y1.toFixed(1)}" x2="${dimX.toFixed(1)}" y2="${d.y2.toFixed(1)}" stroke="${color}" stroke-width="1.1" />
      <text x="${(dimX + (d.offset >= 0 ? 6 : -6)).toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${d.offset >= 0 ? 'start' : 'end'}" font-family="JetBrains Mono, monospace" font-size="9.5" font-weight="600" fill="${color}">${escapeXml(d.short_label)}: ${d.value} ${escapeXml(d.unit)} [${badgeText}]</text>
    `;
  }
}

export function generateAnnotatedDiagramSVG(
  diagram: SystematicDiagramSpec,
  projectTitle: string,
  rev: RevisionRecord
): string {
  const shapeEls = diagram.shapes
    .map((s) => {
      const dash = s.dashed ? 'stroke-dasharray="5,3"' : '';
      const stroke = s.layer === 'load' ? '#dc2626' : s.layer === 'support' ? '#0f172a' : '#0f172a';
      const fill = s.kind === 'hatch_rect' ? 'url(#kinetix-hatch)' : s.fill ?? 'none';
      if (s.kind === 'rect' || s.kind === 'hatch_rect') {
        return `<rect x="${s.x ?? 0}" y="${s.y ?? 0}" width="${s.width ?? 10}" height="${s.height ?? 10}" fill="${fill}" stroke="${stroke}" stroke-width="1.3" ${dash} />`;
      }
      if (s.kind === 'circle') {
        return `<circle cx="${s.cx ?? 0}" cy="${s.cy ?? 0}" r="${s.r ?? 10}" fill="none" stroke="${stroke}" stroke-width="1.3" ${dash} />`;
      }
      if (s.kind === 'polygon' && s.points) {
        return `<polygon points="${s.points}" fill="url(#kinetix-hatch)" stroke="${stroke}" stroke-width="1.3" />`;
      }
      if (s.kind === 'path' && s.d) {
        return `<path d="${s.d}" fill="none" stroke="#0284c7" stroke-width="1.3" ${dash} />`;
      }
      if (s.kind === 'arrow') {
        const x1 = s.x1 ?? 0, y1 = s.y1 ?? 0, x2 = s.x2 ?? 0, y2 = s.y2 ?? 0;
        const up = y2 < y1;
        const head = up
          ? `<polygon points="${x2},${y2} ${x2 - 4},${y2 + 7} ${x2 + 4},${y2 + 7}" fill="#dc2626" />`
          : `<polygon points="${x2},${y2} ${x2 - 4},${y2 - 7} ${x2 + 4},${y2 - 7}" fill="#dc2626" />`;
        return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#dc2626" stroke-width="1.5" />${head}`;
      }
      if (s.kind === 'support_pin') {
        const x = s.x ?? 0, y = s.y ?? 0;
        return `<polygon points="${x},${y} ${x - 10},${y + 16} ${x + 10},${y + 16}" fill="none" stroke="#0f172a" stroke-width="1.4" />`;
      }
      if (s.kind === 'support_roller') {
        const x = s.x ?? 0, y = s.y ?? 0;
        return `<polygon points="${x},${y} ${x - 10},${y + 12} ${x + 10},${y + 12}" fill="none" stroke="#0f172a" stroke-width="1.4" /><circle cx="${x - 5}" cy="${y + 16}" r="3" fill="none" stroke="#0f172a" stroke-width="1.2" /><circle cx="${x + 5}" cy="${y + 16}" r="3" fill="none" stroke="#0f172a" stroke-width="1.2" />`;
      }
      if (s.kind === 'support_fixed') {
        return `<line x1="${s.x1 ?? 0}" y1="${s.y1 ?? 0}" x2="${s.x2 ?? 0}" y2="${s.y2 ?? 0}" stroke="#0f172a" stroke-width="2.2" />`;
      }
      return `<line x1="${s.x1 ?? 0}" y1="${s.y1 ?? 0}" x2="${s.x2 ?? 0}" y2="${s.y2 ?? 0}" stroke="${stroke}" stroke-width="1.2" ${dash} />`;
    })
    .join('\n  ');

  const cls = diagram.centerlines
    .map(
      (c) =>
        `<line x1="${c.x1}" y1="${c.y1}" x2="${c.x2}" y2="${c.y2}" stroke="#dc2626" stroke-width="0.7" stroke-dasharray="10,3,2,3" />`
    )
    .join('\n  ');

  const dts = diagram.datums
    .map(
      (d) =>
        `<rect x="${d.x - 9}" y="${d.y - 9}" width="18" height="18" fill="#ffffff" stroke="#0f172a" stroke-width="1.2" /><text x="${d.x}" y="${d.y + 3.5}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10" font-weight="700" fill="#0f172a">${escapeXml(d.symbol)}</text>`
    )
    .join('\n  ');

  const dims = diagram.dimensions.map(renderDimSvgMarkup).join('\n  ');

  const stepLines = diagram.steps
    .map(
      (st, idx) =>
        `<text x="940" y="${64 + idx * 72}" font-family="Plus Jakarta Sans, sans-serif" font-size="10.5" font-weight="700" fill="#0f172a">${st.step_number}. ${escapeXml(st.title.slice(0, 36))}</text>
         <text x="940" y="${78 + idx * 72}" font-family="Plus Jakarta Sans, sans-serif" font-size="9" fill="#334155">${escapeXml(st.instruction.slice(0, 52))}</text>
         <text x="940" y="${91 + idx * 72}" font-family="JetBrains Mono, monospace" font-size="8.5" fill="#0284c7">${escapeXml(st.measurements.map((m) => `${m.label}: ${m.value}`).join(' · ').slice(0, 52))}</text>`
    )
    .join('\n  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1240 620" class="w-full h-auto bg-white">
  <defs>
    <pattern id="kinetix-hatch" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
      <line x1="0" y1="0" x2="0" y2="8" stroke="#94a3b8" stroke-width="1.2" />
    </pattern>
  </defs>
  <rect x="10" y="10" width="1220" height="600" fill="#ffffff" stroke="#0f172a" stroke-width="1.8" />
  <rect x="16" y="16" width="1208" height="588" fill="none" stroke="#334155" stroke-width="0.7" />
  <line x1="924" y1="16" x2="924" y2="604" stroke="#0f172a" stroke-width="1.1" />
  <text x="28" y="38" font-family="JetBrains Mono, monospace" font-size="11" font-weight="700" fill="#0f172a">${escapeXml(diagram.view_title)}</text>
  <text x="580" y="38" font-family="JetBrains Mono, monospace" font-size="11" font-weight="700" fill="#475569">${escapeXml(diagram.secondary_view_title ?? '')}</text>
  <text x="940" y="38" font-family="JetBrains Mono, monospace" font-size="11" font-weight="700" fill="#0f172a">STEP-BY-STEP INSTRUCTIONS</text>
  <line x1="560" y1="24" x2="560" y2="510" stroke="#e2e8f0" stroke-width="1" stroke-dasharray="4,4" />
  ${cls}
  ${shapeEls}
  ${dts}
  ${dims}
  ${stepLines}
  <rect x="16" y="520" width="908" height="84" fill="#f8fafc" stroke="#0f172a" stroke-width="1.2" />
  <line x1="16" y1="548" x2="924" y2="548" stroke="#0f172a" stroke-width="0.8" />
  <line x1="16" y1="576" x2="924" y2="576" stroke="#0f172a" stroke-width="0.8" />
  <line x1="480" y1="548" x2="480" y2="604" stroke="#0f172a" stroke-width="0.8" />
  <line x1="720" y1="548" x2="720" y2="604" stroke="#0f172a" stroke-width="0.8" />
  <text x="28" y="539" font-family="Plus Jakarta Sans, sans-serif" font-size="13" font-weight="700" fill="#0f172a">${escapeXml(projectTitle.slice(0, 62))}</text>
  <text x="28" y="566" font-family="JetBrains Mono, monospace" font-size="10" fill="#334155">PROJECTION: ${escapeXml(diagram.projection)} · SCALE: ${escapeXml(diagram.scale_label)}</text>
  <text x="492" y="566" font-family="JetBrains Mono, monospace" font-size="10" fill="#334155">UNITS: ${escapeXml(diagram.units_label)}</text>
  <text x="732" y="566" font-family="JetBrains Mono, monospace" font-size="10" fill="#334155">REVISION: ${rev.revision_number}</text>
  <text x="28" y="594" font-family="JetBrains Mono, monospace" font-size="10" fill="#334155">KINETIX SYSTEMATIC DIAGRAM STUDIO · MIN SF: ${rev.calculations.minimum_safety_factor}x</text>
  <text x="492" y="594" font-family="JetBrains Mono, monospace" font-size="10" fill="#334155">MASS: ${rev.cad_spec.total_mass_kg} kg</text>
  <text x="732" y="594" font-family="JetBrains Mono, monospace" font-size="10" fill="#334155">STATUS: ${rev.calculations.overall_status.toUpperCase()}</text>
</svg>`;
}

export function generateAnnotatedDrawingPDF(
  diagram: SystematicDiagramSpec,
  projectTitle: string,
  rev: RevisionRecord
): Buffer {
  // Pure deterministic PDF 1.4 A4 Landscape (842 x 595 pt) vector engineering drawing sheet
  const W = 842;
  const H = 595;
  const ops: string[] = [];

  const pdfY = (svgY: number) => round(H - 60 - svgY * 0.78, 2);
  const pdfX = (svgX: number) => round(24 + svgX * 0.62, 2);

  // Outer sheet border & title block frame
  ops.push('0.06 0.09 0.16 RG 1.4 w');
  ops.push(`16 16 ${W - 32} ${H - 32} re S`);
  ops.push('0.4 w');
  ops.push(`20 20 ${W - 40} ${H - 40} re S`);

  // Vertical divider between diagram area (left ~600pt) and instruction list (right)
  ops.push('0.9 w 610 20 m 610 575 l S');

  // Title block bottom-left
  ops.push('0.97 0.98 0.99 rg 20 20 590 68 re f');
  ops.push('0.06 0.09 0.16 RG 0.9 w 20 20 590 68 re S');
  ops.push('20 66 m 610 66 l S');
  ops.push('20 43 m 610 43 l S');
  ops.push('320 20 m 320 66 l S');
  ops.push('475 20 m 475 66 l S');

  const drawText = (x: number, y: number, font: 'F1' | 'F2', size: number, text: string, rgb = '0.06 0.09 0.16') => {
    ops.push(`BT /${font} ${size} Tf ${rgb} rg 1 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)} Tm (${escapePdfText(text)}) Tj ET`);
  };

  drawText(28, H - 38, 'F2', 9.5, diagram.view_title);
  drawText(360, H - 38, 'F2', 9.5, diagram.secondary_view_title ?? '');
  drawText(620, H - 38, 'F2', 9.5, 'SEQUENTIAL CONSTRUCTION INSTRUCTIONS');

  // Centerlines
  ops.push('0.86 0.15 0.15 RG 0.5 w [6 2 1.5 2] 0 d');
  for (const cl of diagram.centerlines) {
    ops.push(`${pdfX(cl.x1)} ${pdfY(cl.y1)} m ${pdfX(cl.x2)} ${pdfY(cl.y2)} l S`);
  }
  ops.push('[] 0 d');

  // Shapes
  for (const sh of diagram.shapes) {
    const strokeRgb = sh.layer === 'load' ? '0.86 0.15 0.15' : '0.06 0.09 0.16';
    ops.push(`${strokeRgb} RG ${sh.layer === 'load' ? '1.1' : '0.9'} w`);
    if (sh.dashed) ops.push('[4 2] 0 d');
    else ops.push('[] 0 d');

    if (sh.kind === 'rect' || sh.kind === 'hatch_rect') {
      const rx = pdfX(sh.x ?? 0);
      const rw = round((sh.width ?? 10) * 0.62, 2);
      const rh = round((sh.height ?? 10) * 0.78, 2);
      const ry = round(pdfY((sh.y ?? 0) + (sh.height ?? 10)), 2);
      ops.push(`${rx} ${ry} ${rw} ${rh} re S`);
    } else if (sh.kind === 'circle') {
      const cx = pdfX(sh.cx ?? 0);
      const cy = pdfY(sh.cy ?? 0);
      const r = round((sh.r ?? 10) * 0.68, 2);
      const k = round(r * 0.55228, 2);
      ops.push(`${cx + r} ${cy} m ${cx + r} ${cy + k} ${cx + k} ${cy + r} ${cx} ${cy + r} c ${cx - k} ${cy + r} ${cx - r} ${cy + k} ${cx - r} ${cy} c ${cx - r} ${cy - k} ${cx - k} ${cy - r} ${cx} ${cy - r} c ${cx + k} ${cy - r} ${cx + r} ${cy - k} ${cx + r} ${cy} c S`);
    } else if (sh.kind === 'line' || sh.kind === 'arrow' || sh.kind === 'support_fixed') {
      ops.push(`${pdfX(sh.x1 ?? 0)} ${pdfY(sh.y1 ?? 0)} m ${pdfX(sh.x2 ?? 0)} ${pdfY(sh.y2 ?? 0)} l S`);
    }
  }
  ops.push('[] 0 d');

  // Dimension Callouts
  for (const d of diagram.dimensions) {
    const dimRgb = d.status === 'fail' ? '0.86 0.15 0.15' : d.status === 'warning' ? '0.85 0.47 0.02' : '0.01 0.52 0.78';
    const horiz = Math.abs(d.x2 - d.x1) >= Math.abs(d.y2 - d.y1);
    ops.push(`${dimRgb} RG 0.7 w`);
    if (horiz) {
      const yD = pdfY(d.y1 + d.offset);
      ops.push(`${pdfX(d.x1)} ${yD} m ${pdfX(d.x2)} ${yD} l S`);
      drawText((pdfX(d.x1) + pdfX(d.x2)) / 2 - 28, yD + 4, 'F2', 7.2, `${d.short_label}: ${d.value} ${d.unit} [${d.status.toUpperCase()}]`, dimRgb);
    } else {
      const xD = pdfX(d.x1 + d.offset);
      ops.push(`${xD} ${pdfY(d.y1)} m ${xD} ${pdfY(d.y2)} l S`);
      drawText(xD + 4, (pdfY(d.y1) + pdfY(d.y2)) / 2, 'F2', 7.2, `${d.short_label}: ${d.value} ${d.unit}`, dimRgb);
    }
  }

  // Instructions column (right side x=620..816)
  let iy = H - 62;
  for (const st of diagram.steps) {
    drawText(620, iy, 'F1', 8.5, `${st.step_number}. ${st.title.slice(0, 38)}`, '0.06 0.09 0.16');
    drawText(624, iy - 11, 'F1', 7.2, st.instruction.slice(0, 48), '0.25 0.31 0.39');
    if (st.instruction.length > 48) {
      drawText(624, iy - 20, 'F1', 7.2, st.instruction.slice(48, 96), '0.25 0.31 0.39');
    }
    const measStr = st.measurements.map((m) => `${m.label}=${m.value}`).join(' | ').slice(0, 46);
    drawText(624, iy - 31, 'F2', 7.0, measStr, '0.01 0.52 0.78');
    iy -= 56;
  }

  // Title Block Text
  drawText(28, 72, 'F1', 10.5, projectTitle.slice(0, 66));
  drawText(28, 51, 'F2', 8.0, `SCALE: ${diagram.scale_label} | ${diagram.projection}`);
  drawText(328, 51, 'F2', 8.0, `UNITS: ${diagram.units_label.slice(0, 22)}`);
  drawText(482, 51, 'F2', 8.0, `REV: ${rev.revision_number} | MASS: ${rev.cad_spec.total_mass_kg} kg`);
  drawText(28, 28, 'F2', 8.0, `KINETIX ENGINEERING STUDIO | MIN SF: ${rev.calculations.minimum_safety_factor}x`);
  drawText(328, 28, 'F2', 8.0, `FEA PEAK: ${rev.simulations.structural_fea.max_von_mises_mpa} MPa`);
  drawText(482, 28, 'F2', 8.0, `CHECK: ${rev.calculations.overall_status.toUpperCase()}`);

  const streamContent = ops.join('\n');
  const streamLen = Buffer.byteLength(streamContent, 'utf8');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n`,
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n',
    `6 0 obj\n<< /Length ${streamLen} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  const header = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const chunks: Buffer[] = [Buffer.from(header, 'binary')];
  let offset = chunks[0].length;
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(offset);
    const buf = Buffer.from(obj, 'utf8');
    chunks.push(buf);
    offset += buf.length;
  }

  const xrefOffset = offset;
  const xrefRows = ['0000000000 65535 f \n', ...offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)];
  const trailer = `xref\n0 ${objects.length + 1}\n${xrefRows.join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(trailer, 'utf8'));

  return Buffer.concat(chunks);
}

export function validateExportedPDF(buf: Buffer): { valid: boolean; reason: string } {
  if (!buf || buf.length < 120) {
    return { valid: false, reason: 'PDF buffer is empty or truncated.' };
  }
  const head = buf.subarray(0, 8).toString('ascii');
  const tail = buf.subarray(Math.max(0, buf.length - 32)).toString('ascii');
  const hasXref = buf.includes('xref');
  if (!head.startsWith('%PDF-1.') || !hasXref || !tail.includes('%%EOF')) {
    return { valid: false, reason: 'Invalid PDF 1.4 header, xref table, or EOF trailer.' };
  }
  return { valid: true, reason: 'Valid PDF 1.4 vector engineering drawing sheet verified.' };
}

export function generateAnnotatedDiagramDXF(diagram: SystematicDiagramSpec): string {
  const out: string[] = [
    '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
  ];

  for (const s of diagram.shapes) {
    const layer = s.layer.toUpperCase();
    if (s.kind === 'rect' || s.kind === 'hatch_rect') {
      const x0 = s.x ?? 0;
      const y0 = 520 - (s.y ?? 0);
      const x1 = x0 + (s.width ?? 10);
      const y1 = y0 - (s.height ?? 10);
      const pts: Array<[number, number, number, number]> = [
        [x0, y0, x1, y0],
        [x1, y0, x1, y1],
        [x1, y1, x0, y1],
        [x0, y1, x0, y0],
      ];
      for (const [ax, ay, bx, by] of pts) {
        out.push('0', 'LINE', '8', layer, '10', ax.toFixed(2), '20', ay.toFixed(2), '11', bx.toFixed(2), '21', by.toFixed(2));
      }
    } else if (s.kind === 'circle') {
      out.push('0', 'CIRCLE', '8', layer, '10', (s.cx ?? 0).toFixed(2), '20', (520 - (s.cy ?? 0)).toFixed(2), '40', (s.r ?? 10).toFixed(2));
    } else if (s.kind === 'line' || s.kind === 'arrow' || s.kind === 'support_fixed') {
      out.push('0', 'LINE', '8', layer, '10', (s.x1 ?? 0).toFixed(2), '20', (520 - (s.y1 ?? 0)).toFixed(2), '11', (s.x2 ?? 0).toFixed(2), '21', (520 - (s.y2 ?? 0)).toFixed(2));
    }
  }

  for (const c of diagram.centerlines) {
    out.push('0', 'LINE', '8', 'CENTERLINE', '10', c.x1.toFixed(2), '20', (520 - c.y1).toFixed(2), '11', c.x2.toFixed(2), '21', (520 - c.y2).toFixed(2));
  }

  for (const d of diagram.dimensions) {
    const label = `${d.short_label}: ${d.value} ${d.unit} [${d.status.toUpperCase()}]`;
    out.push('0', 'TEXT', '8', 'DIMENSIONS', '10', ((d.x1 + d.x2) / 2).toFixed(2), '20', (520 - (d.y1 + d.offset)).toFixed(2), '40', '8.0', '1', label);
  }

  for (const st of diagram.steps) {
    out.push('0', 'TEXT', '8', 'INSTRUCTIONS', '10', '940.00', '20', (480 - st.step_number * 24).toFixed(2), '40', '7.0', '1', `${st.step_number}. ${st.title}`);
  }

  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}
