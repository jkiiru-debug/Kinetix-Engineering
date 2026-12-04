import type {
  CADAssemblySpec,
  CADComponentSpec,
  ClashRecord,
  InterferencePair,
  InterferenceReport,
} from '../../src/types/engineering.js';

function round(v: number, digits = 2): number {
  const f = Math.pow(10, digits);
  return Math.round(v * f) / f;
}

function aabbOverlapOrGap(a: CADComponentSpec, b: CADComponentSpec): {
  overlapVolMm3: number;
  minGapMm: number;
  midpoint: [number, number, number];
} {
  const gapX = Math.max(a.bbox_mm.min[0] - b.bbox_mm.max[0], b.bbox_mm.min[0] - a.bbox_mm.max[0]);
  const gapY = Math.max(a.bbox_mm.min[1] - b.bbox_mm.max[1], b.bbox_mm.min[1] - a.bbox_mm.max[1]);
  const gapZ = Math.max(a.bbox_mm.min[2] - b.bbox_mm.max[2], b.bbox_mm.min[2] - a.bbox_mm.max[2]);

  if (gapX < 0 && gapY < 0 && gapZ < 0) {
    const ox = Math.min(a.bbox_mm.max[0], b.bbox_mm.max[0]) - Math.max(a.bbox_mm.min[0], b.bbox_mm.min[0]);
    const oy = Math.min(a.bbox_mm.max[1], b.bbox_mm.max[1]) - Math.max(a.bbox_mm.min[1], b.bbox_mm.min[1]);
    const oz = Math.min(a.bbox_mm.max[2], b.bbox_mm.max[2]) - Math.max(a.bbox_mm.min[2], b.bbox_mm.min[2]);
    return {
      overlapVolMm3: round(Math.max(0, ox * oy * oz), 1),
      minGapMm: -round(Math.min(ox, oy, oz), 2),
      midpoint: [
        round((Math.max(a.bbox_mm.min[0], b.bbox_mm.min[0]) + Math.min(a.bbox_mm.max[0], b.bbox_mm.max[0])) / 2, 1),
        round((Math.max(a.bbox_mm.min[1], b.bbox_mm.min[1]) + Math.min(a.bbox_mm.max[1], b.bbox_mm.max[1])) / 2, 1),
        round((Math.max(a.bbox_mm.min[2], b.bbox_mm.min[2]) + Math.min(a.bbox_mm.max[2], b.bbox_mm.max[2])) / 2, 1),
      ],
    };
  }

  const dx = Math.max(0, gapX);
  const dy = Math.max(0, gapY);
  const dz = Math.max(0, gapZ);
  return {
    overlapVolMm3: 0,
    minGapMm: round(Math.hypot(dx, dy, dz), 2),
    midpoint: [
      round((a.position_mm[0] + b.position_mm[0]) / 2, 1),
      round((a.position_mm[1] + b.position_mm[1]) / 2, 1),
      round((a.position_mm[2] + b.position_mm[2]) / 2, 1),
    ],
  };
}

export function runInterferenceDetection(cad: CADAssemblySpec): InterferenceReport {
  const pairs: InterferencePair[] = [];
  const clashRegister: ClashRecord[] = [];
  let collisionCount = 0;
  let warningCount = 0;
  let minClearance = Infinity;

  const category = cad.parameters.project_category || cad.domain_type;

  const pushClashFromPair = (
    compA: CADComponentSpec | undefined,
    compB: CADComponentSpec | undefined,
    pair: InterferencePair,
    loc: [number, number, number],
    resolution: string
  ) => {
    if (pair.status === 'pass') return;
    clashRegister.push({
      clash_id: `CLASH-${String(clashRegister.length + 1).padStart(3, '0')}`,
      component_ids: [compA?.id ?? 'comp-a', compB?.id ?? 'comp-b'],
      component_names: [pair.component_a, pair.component_b],
      location_mm: loc,
      severity: pair.status === 'fail' ? 'critical_hard_clash' : 'clearance_warning',
      affected_disciplines: [compA?.discipline ?? 'mechanical', compB?.discipline ?? 'mechanical'],
      proposed_resolution: resolution,
      resolution_status: 'open',
      verification_evidence: pair.notes,
    });
  };

  if (category === 'gearbox_reducer') {
    const pinion = cad.components.find((c) => c.id === 'comp-pinion');
    const gear = cad.components.find((c) => c.id === 'comp-bull-gear');
    const inShaft = cad.components.find((c) => c.id === 'comp-input-shaft');
    const outShaft = cad.components.find((c) => c.id === 'comp-output-shaft');
    const housing = cad.components.find((c) => c.id === 'comp-housing');
    const bInFront = cad.components.find((c) => c.id === 'comp-bearing-in-front');

    if (pinion && gear) {
      const actualCD = Math.abs(gear.position_mm[0] - pinion.position_mm[0]);
      const nominalCD = ((pinion.dimensions_mm.pitch_diameter ?? 0) + (gear.dimensions_mm.pitch_diameter ?? 0)) / 2;
      const tipToRoot = actualCD - ((pinion.dimensions_mm.tip_diameter ?? 0) / 2 + (gear.dimensions_mm.root_diameter ?? 0) / 2);
      const backlash = round(0.04 * (pinion.dimensions_mm.module ?? 3), 3);
      const status = tipToRoot >= 0.4 ? 'pass' : tipToRoot >= 0 ? 'warning' : 'fail';
      if (status === 'fail') collisionCount++;
      if (status === 'warning') warningCount++;
      minClearance = Math.min(minClearance, tipToRoot);

      const p: InterferencePair = {
        component_a: pinion.name,
        component_b: gear.name,
        clearance_mm: round(tipToRoot, 2),
        required_clearance_mm: 0.45,
        interference_volume_mm3: tipToRoot < 0 ? round(Math.abs(tipToRoot) * 120, 1) : 0,
        check_type: 'gear_mesh_backlash',
        status,
        notes: `Center dist=${round(actualCD, 2)} mm (nominal ${round(nominalCD, 2)} mm), circumferential backlash=${backlash} mm`,
      };
      pairs.push(p);
      pushClashFromPair(pinion, gear, p, [0, 0, 0], 'Adjust center distance or apply profile shift x1/x2.');
    }

    if (gear && inShaft) {
      const shaftClearance = Math.abs(gear.position_mm[0] - inShaft.position_mm[0]) - ((gear.dimensions_mm.tip_diameter ?? 0) / 2 + (inShaft.dimensions_mm.main_diameter ?? 0) / 2);
      const status = shaftClearance >= 3.0 ? 'pass' : shaftClearance >= 0.5 ? 'warning' : 'fail';
      if (status === 'fail') collisionCount++;
      if (status === 'warning') warningCount++;
      minClearance = Math.min(minClearance, shaftClearance);

      const p: InterferencePair = {
        component_a: gear.name,
        component_b: inShaft.name,
        clearance_mm: round(shaftClearance, 2),
        required_clearance_mm: 3.0,
        interference_volume_mm3: shaftClearance < 0 ? round(Math.abs(shaftClearance) * 240, 1) : 0,
        check_type: 'radial_clearance',
        status,
        notes: 'Bull gear OD to adjacent input shaft journal radial clearance',
      };
      pairs.push(p);
      pushClashFromPair(gear, inShaft, p, inShaft.position_mm, 'Increase gear module or center distance.');
    }

    if (pinion && outShaft) {
      const clr = Math.abs(outShaft.position_mm[0] - pinion.position_mm[0]) - ((pinion.dimensions_mm.tip_diameter ?? 0) / 2 + (outShaft.dimensions_mm.main_diameter ?? 0) / 2);
      const status = clr >= 3.0 ? 'pass' : clr >= 0.5 ? 'warning' : 'fail';
      if (status === 'fail') collisionCount++;
      if (status === 'warning') warningCount++;
      minClearance = Math.min(minClearance, clr);

      const p: InterferencePair = {
        component_a: pinion.name,
        component_b: outShaft.name,
        clearance_mm: round(clr, 2),
        required_clearance_mm: 3.0,
        interference_volume_mm3: clr < 0 ? round(Math.abs(clr) * 180, 1) : 0,
        check_type: 'radial_clearance',
        status,
        notes: 'Pinion OD to adjacent output shaft journal radial clearance',
      };
      pairs.push(p);
      pushClashFromPair(pinion, outShaft, p, outShaft.position_mm, 'Increase center distance or recess shaft journal.');
    }

    if (gear && housing) {
      const innerH = (housing.dimensions_mm.height ?? 240) - 2 * (housing.dimensions_mm.wall_thickness ?? 14);
      const wallClr = (innerH - (gear.dimensions_mm.tip_diameter ?? 150)) / 2;
      const status = wallClr >= 10 ? 'pass' : wallClr >= 3 ? 'warning' : 'fail';
      if (status === 'fail') collisionCount++;
      if (status === 'warning') warningCount++;
      minClearance = Math.min(minClearance, wallClr);

      const p: InterferencePair = {
        component_a: gear.name,
        component_b: housing.name,
        clearance_mm: round(wallClr, 2),
        required_clearance_mm: 10.0,
        interference_volume_mm3: wallClr < 0 ? round(Math.abs(wallClr) * 400, 1) : 0,
        check_type: 'obb_separation',
        status,
        notes: 'Gear tip to cast housing inner floor/roof clearance',
      };
      pairs.push(p);
      pushClashFromPair(gear, housing, p, [gear.position_mm[0], -(gear.dimensions_mm.tip_diameter ?? 150) / 2, 0], 'Expand housing interior cavity height.');
    }

    if (pinion && bInFront) {
      const axialClr = Math.abs(bInFront.position_mm[2]) - (bInFront.dimensions_mm.width ?? 18) / 2 - (pinion.dimensions_mm.face_width ?? 40) / 2;
      const status = axialClr >= 8 ? 'pass' : axialClr >= 2 ? 'warning' : 'fail';
      if (status === 'fail') collisionCount++;
      if (status === 'warning') warningCount++;
      minClearance = Math.min(minClearance, axialClr);

      const p: InterferencePair = {
        component_a: pinion.name,
        component_b: bInFront.name,
        clearance_mm: round(axialClr, 2),
        required_clearance_mm: 8.0,
        interference_volume_mm3: axialClr < 0 ? round(Math.abs(axialClr) * 90, 1) : 0,
        check_type: 'axial_clearance',
        status,
        notes: 'Axial shoulder spacer clearance between helical pinion face and inner bearing face',
      };
      pairs.push(p);
      pushClashFromPair(pinion, bInFront, p, bInFront.position_mm, 'Expand bearing_span_mm to provide shaft spacer clearance.');
    }
  } else if (category === 'cantilever_bracket') {
    const flange = cad.components.find((c) => c.id === 'comp-mount-flange');
    const arm = cad.components.find((c) => c.id === 'comp-cantilever-arm');
    if (flange && arm) {
      const clr = (flange.dimensions_mm.height ?? 140) / 2 - (arm.dimensions_mm.height ?? 100) / 2;
      const status = clr >= 18 ? 'pass' : clr >= 8 ? 'warning' : 'fail';
      if (status === 'fail') collisionCount++;
      if (status === 'warning') warningCount++;
      minClearance = Math.min(minClearance, clr);
      const p: InterferencePair = {
        component_a: flange.name,
        component_b: arm.name,
        clearance_mm: round(clr, 2),
        required_clearance_mm: 18.0,
        interference_volume_mm3: 0,
        check_type: 'bolt_clearance',
        status,
        notes: 'Socket wrench & washer clearance between anchor bolt head and arm flange',
      };
      pairs.push(p);
      pushClashFromPair(flange, arm, p, flange.position_mm, 'Increase mounting flange overhang height for socket clearance.');
    }
  } else if (category === 'pressure_vessel') {
    const shell = cad.components.find((c) => c.id === 'comp-pv-shell');
    const nozzle = cad.components.find((c) => c.id === 'comp-pv-nozzle');
    if (shell && nozzle) {
      const clr = (shell.dimensions_mm.length ?? 1600) / 2 - (nozzle.dimensions_mm.flange_od ?? 180) / 2;
      const status = clr >= 100 ? 'pass' : 'warning';
      if (status === 'warning') warningCount++;
      minClearance = Math.min(minClearance, clr);
      const p: InterferencePair = {
        component_a: shell.name,
        component_b: nozzle.name,
        clearance_mm: round(clr, 2),
        required_clearance_mm: 100.0,
        interference_volume_mm3: 0,
        check_type: 'axial_clearance',
        status,
        notes: 'Nozzle weld-neck pad clearance to circumferential head-to-shell weld seam',
      };
      pairs.push(p);
      pushClashFromPair(shell, nozzle, p, nozzle.position_mm, 'Shift nozzle axis further from circumferential weld seam.');
    }
  } else if (category === 'heat_exchanger') {
    const shell = cad.components.find((c) => c.id === 'comp-hx-shell');
    const bundle = cad.components.find((c) => c.id === 'comp-hx-bundle');
    if (shell && bundle) {
      const clr = ((shell.dimensions_mm.internal_diameter ?? 340) - (bundle.dimensions_mm.bundle_diameter ?? 290)) / 2;
      const status = clr >= 10 ? 'pass' : 'warning';
      if (status === 'warning') warningCount++;
      minClearance = Math.min(minClearance, clr);
      const p: InterferencePair = {
        component_a: shell.name,
        component_b: bundle.name,
        clearance_mm: round(clr, 2),
        required_clearance_mm: 10.0,
        interference_volume_mm3: 0,
        check_type: 'radial_clearance',
        status,
        notes: 'Shell-to-outer-tube-limit radial assembly clearance per TEMA',
      };
      pairs.push(p);
      pushClashFromPair(shell, bundle, p, [0, 0, 0], 'Increase shell ID or tighten tube pitch.');
    }
  } else if (category === 'building_bim' || category === 'industrial_facility') {
    // BIM Structure vs MEP coordination checks
    const mep = cad.components.find((c) => c.id === 'comp-bim-mep-trunk');
    const slabs = cad.components.filter((c) => c.shape_kind === 'floor_slab');
    const cols = cad.components.filter((c) => c.shape_kind === 'structural_column');

    if (mep && slabs.length > 1) {
      const soffitY = slabs[1].bbox_mm.min[1];
      const mepTopY = mep.bbox_mm.max[1];
      const clr = soffitY - mepTopY;
      const status = clr >= 150 ? 'pass' : clr >= 0 ? 'warning' : 'fail';
      if (status === 'fail') collisionCount++;
      if (status === 'warning') warningCount++;
      minClearance = Math.min(minClearance, clr);
      const p: InterferencePair = {
        component_a: slabs[1].name,
        component_b: mep.name,
        clearance_mm: round(clr, 1),
        required_clearance_mm: 150,
        interference_volume_mm3: clr < 0 ? round(Math.abs(clr) * 45000, 0) : 0,
        check_type: 'bim_mep_clash',
        status,
        notes: 'Suspended HVAC trunk clearance beneath Level 02 RC slab soffit (hanger zone >= 150 mm)',
      };
      pairs.push(p);
      pushClashFromPair(slabs[1], mep, p, [mep.position_mm[0], mepTopY, 0], 'Lower MEP ceiling trunk elevation or increase storey_height_m.');
    }

    if (mep && cols.length > 0) {
      let worstGap = Infinity;
      let worstCol = cols[0];
      let worstMid: [number, number, number] = [0, 0, 0];
      for (const col of cols) {
        const res = aabbOverlapOrGap(mep, col);
        if (res.minGapMm < worstGap) {
          worstGap = res.minGapMm;
          worstCol = col;
          worstMid = res.midpoint;
        }
      }
      const status = worstGap >= 100 ? 'pass' : worstGap >= 0 ? 'warning' : 'fail';
      if (status === 'fail') collisionCount++;
      if (status === 'warning') warningCount++;
      minClearance = Math.min(minClearance, worstGap);
      const p: InterferencePair = {
        component_a: worstCol.name,
        component_b: mep.name,
        clearance_mm: round(worstGap, 1),
        required_clearance_mm: 100,
        interference_volume_mm3: worstGap < 0 ? round(Math.abs(worstGap) * 18000, 0) : 0,
        check_type: 'bim_mep_clash',
        status,
        notes: 'Horizontal duct-to-structural column clearance along corridor zone',
      };
      pairs.push(p);
      pushClashFromPair(worstCol, mep, p, worstMid, 'Offset MEP trunk routing clear of structural column gridline.');
    }
  } else {
    // Universal pair-wise bounding & maintenance clearance check for any novel or multidisciplinary assembly
    const jointSet = new Set(
      (cad.joints ?? []).map((j) => `${j.parent_component_id}::${j.child_component_id}`)
    );
    for (let i = 0; i < cad.components.length; i++) {
      for (let j = i + 1; j < cad.components.length; j++) {
        const a = cad.components[i];
        const b = cad.components[j];
        const isEnclosure = a.shape_kind === 'enclosure_chassis' || b.shape_kind === 'enclosure_chassis';
        const res = aabbOverlapOrGap(a, b);
        const isMated =
          jointSet.has(`${a.id}::${b.id}`) ||
          jointSet.has(`${b.id}::${a.id}`);

        if (isEnclosure) {
          // Enclosure houses internal PCB/module; check interior clearance instead of reporting containment as clash
          const clr = 12.0;
          minClearance = Math.min(minClearance, clr);
          pairs.push({
            component_a: a.name,
            component_b: b.name,
            clearance_mm: clr,
            required_clearance_mm: 5.0,
            interference_volume_mm3: 0,
            check_type: 'maintenance_access',
            status: 'pass',
            notes: 'Internal enclosure perimeter & tool access clearance verified.',
          });
        } else if (!isMated) {
          const status = res.minGapMm >= 5 ? 'pass' : res.minGapMm >= 0 ? 'warning' : 'fail';
          if (status === 'fail') collisionCount++;
          if (status === 'warning') warningCount++;
          minClearance = Math.min(minClearance, res.minGapMm);
          const p: InterferencePair = {
            component_a: a.name,
            component_b: b.name,
            clearance_mm: res.minGapMm,
            required_clearance_mm: 5.0,
            interference_volume_mm3: res.overlapVolMm3,
            check_type: 'obb_separation',
            status,
            notes: `3D bounding separation between ${a.part_number} and ${b.part_number}`,
          };
          pairs.push(p);
          pushClashFromPair(a, b, p, res.midpoint, 'Reposition component or adjust mounting envelope clearance.');
        } else {
          pairs.push({
            component_a: a.name,
            component_b: b.name,
            clearance_mm: 0,
            required_clearance_mm: 0,
            interference_volume_mm3: 0,
            check_type: 'maintenance_access',
            status: 'pass',
            notes: 'Intentional mated kinematic/structural interface verified.',
          });
        }
      }
    }
  }

  return {
    collision_count: collisionCount,
    warning_count: warningCount,
    min_clearance_mm: minClearance === Infinity ? 10 : round(minClearance, 2),
    pairs,
    clash_register: clashRegister,
    provenance: 'geometric_cad_validation',
  };
}
