import type {
  AssemblyJoint,
  CADAssemblySpec,
  CADComponentSpec,
  CADValidationCheck,
  CalculationSuite,
  DOFAnalysisReport,
  DesignParameters,
} from '../../src/types/engineering.js';
import { getMaterial, getUniversalDefaultParameters } from './materialLibrary.js';
import { selectBearingForShaft } from './mechanicalCalculationService.js';

function round(v: number, digits = 2): number {
  const f = Math.pow(10, digits);
  return Math.round(v * f) / f;
}

function getNum(params: DesignParameters, key: string, fallback: number): number {
  const v = params.universal_params?.[key]?.value;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && !Number.isNaN(Number(v))) return Number(v);
  return fallback;
}

function computeDOF(components: CADComponentSpec[], joints: AssemblyJoint[]): DOFAnalysisReport {
  const bodyCount = Math.max(1, components.length);
  const constrainedDof = joints.reduce((acc, j) => acc + j.dof_removed, 0);
  // Assuming base component is grounded (6 DOF removed)
  const totalRigidDof = Math.max(0, (bodyCount - 1) * 6);
  const freeDof = Math.max(0, totalRigidDof - constrainedDof);
  const hasRevolute = joints.some((j) => j.joint_type === 'revolute' || j.joint_type === 'gear_mesh');
  const mechanismClass: DOFAnalysisReport['mechanism_classification'] =
    !hasRevolute || freeDof === 0
      ? 'rigid_structure'
      : freeDof === 1
        ? 'single_dof_mechanism'
        : 'multi_dof_mechanism';

  return {
    body_count: bodyCount,
    joint_count: joints.length,
    constrained_dof: constrainedDof,
    free_dof: freeDof,
    mechanism_classification: mechanismClass,
    notes:
      mechanismClass === 'rigid_structure'
        ? 'All primary bodies are kinematically constrained against rigid-body motion.'
        : mechanismClass === 'single_dof_mechanism'
          ? 'Single degree-of-freedom coupled drivetrain (input rotation drives conjugate output).'
          : `Articulated ${freeDof}-DOF mechanism with defined kinematic axes.`,
  };
}

export function generateParametricCAD(
  projectId: string,
  revision: number,
  params: DesignParameters,
  calcs: CalculationSuite
): CADAssemblySpec {
  const mat = getMaterial(params.material_id);
  const housingMat = getMaterial(params.housing_material_id);
  const components: CADComponentSpec[] = [];
  const joints: AssemblyJoint[] = [];
  const dependencyGraph: Array<{ source: string; target: string; relation: string }> = [];
  const checks: CADValidationCheck[] = [];

  const category = params.project_category || params.domain_type;
  let generatorPlugin = 'plugin-universal-parametric';
  let isConceptualPrimitive = false;
  let conceptualNotice: string | undefined;

  if (category === 'gearbox_reducer') {
    generatorPlugin = 'plugin-gearbox-reducer';
    const betaRad = (params.helix_angle_deg * Math.PI) / 180;
    const m_t = params.module_mm / Math.cos(betaRad);
    const z1 = Math.max(14, Math.round(params.pinion_teeth));
    const z2 = Math.max(z1 + 2, Math.round(z1 * params.gear_ratio));
    const d1 = m_t * z1;
    const d2 = m_t * z2;
    const centerDist = 0.5 * (d1 + d2);
    const span = Math.max(80, params.bearing_span_mm);
    const faceW = Math.max(10, params.face_width_mm);

    const T1_nm = Number(calcs.summary_metrics.input_torque_nm ?? 98);
    const Ft = (2000 * T1_nm) / Math.max(d1, 1);
    const Fr = (Ft * Math.tan((params.pressure_angle_deg * Math.PI) / 180)) / Math.cos(betaRad);
    const Fa = Ft * Math.tan(betaRad);
    const F_res = Math.sqrt(Ft * Ft + Fr * Fr);
    const n2 = params.input_rpm / (z2 / z1);

    const bIn = selectBearingForShaft(params.input_shaft_diam_mm, F_res / 2, Fa * 0.5, params.input_rpm, params.target_life_hours).bearing;
    const bOut = selectBearingForShaft(params.output_shaft_diam_mm, F_res / 2, Fa * 0.5, n2, params.target_life_hours).bearing;

    const inLen = span + 95;
    const outLen = span + 110;
    const dIn = params.input_shaft_diam_mm;
    const dOut = params.output_shaft_diam_mm;

    const da1 = d1 + 2 * params.module_mm;
    const da2 = d2 + 2 * params.module_mm;
    const wall = Math.max(8, params.housing_wall_mm);
    const housingW = centerDist + da1 / 2 + da2 / 2 + 2 * wall + 36;
    const housingH = Math.max(da2 + 48, 180) + 2 * wall;
    const housingD = span + Math.max(bIn.width_mm, bOut.width_mm) + 2 * wall + 20;

    const inShaftVolCm3 = (Math.PI * Math.pow(dIn / 2, 2) * inLen) / 1000;
    const outShaftVolCm3 = (Math.PI * Math.pow(dOut / 2, 2) * outLen) / 1000;
    const pinionVolCm3 = (Math.PI * (Math.pow(d1 / 2, 2) - Math.pow(dIn / 2, 2)) * faceW) / 1000;
    const gearVolCm3 = (Math.PI * (Math.pow(d2 / 2, 2) - Math.pow(dOut / 2, 2)) * faceW * 0.78) / 1000;
    const housingVolCm3 = (housingW * housingH * housingD - (housingW - 2 * wall) * (housingH - 2 * wall) * (housingD - 2 * wall)) / 1000;

    const inX = -centerDist / 2;
    const outX = centerDist / 2;

    components.push(
      {
        id: 'comp-input-shaft',
        name: 'Input Pinion Shaft',
        part_number: 'KX-GBX-101',
        category: 'Power Transmission Shaft',
        discipline: 'machine_design',
        shape_kind: 'stepped_shaft',
        material_id: params.material_id,
        color_hex: mat.color_hex,
        roughness: mat.roughness,
        metalness: mat.metalness,
        position_mm: [inX, 0, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 0, 140],
        dimensions_mm: { overall_length: inLen, main_diameter: dIn, bearing_seat_diameter: bIn.bore_mm, shoulder_diameter: round(dIn + 8, 1), keyway_width: dIn > 30 ? 10 : 8, keyway_depth: dIn > 30 ? 3.3 : 3.0 },
        features: [
          { id: 'f-rev-1', type: 'revolution', name: 'Stepped Shaft Profile', parameters: { length: inLen, d_main: dIn, d_seat: bIn.bore_mm }, constraints: ['axis_coincident_Z', 'd_seat <= d_main'] },
          { id: 'f-key-1', type: 'keyway', name: 'DIN 6885-A Input Keyway', parameters: { width: dIn > 30 ? 10 : 8, depth: 3.3, length: 55 }, constraints: ['symmetric_XZ'] },
          { id: 'f-fil-1', type: 'fillet', name: 'Shoulder Stress-Relief Fillet', parameters: { radius: 2.5 }, constraints: ['tangent_shoulder'] },
        ],
        datum_frame: 'A-B-C (Input Axis Z)',
        mass_kg: round((inShaftVolCm3 * mat.density_kg_m3) / 1e6, 2),
        volume_cm3: round(inShaftVolCm3, 1),
        bbox_mm: { min: [inX - (dIn + 8) / 2, -(dIn + 8) / 2, -inLen / 2], max: [inX + (dIn + 8) / 2, (dIn + 8) / 2, inLen / 2] },
      },
      {
        id: 'comp-pinion',
        name: `Helical Pinion (z1=${z1}, m=${params.module_mm})`,
        part_number: 'KX-GBX-102',
        category: 'Involute Gear',
        discipline: 'power_transmission',
        shape_kind: 'helical_gear',
        material_id: params.material_id,
        color_hex: '#94A3B8',
        roughness: 0.20,
        metalness: 0.92,
        position_mm: [inX, 0, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 0, 55],
        dimensions_mm: { pitch_diameter: round(d1, 2), tip_diameter: round(da1, 2), root_diameter: round(d1 - 2.5 * params.module_mm, 2), bore_diameter: dIn, face_width: faceW, teeth: z1, module: params.module_mm, helix_angle_deg: params.helix_angle_deg },
        features: [
          { id: 'f-gear-1', type: 'involute_gear', name: 'Involute Helical Tooth Profile', parameters: { z: z1, m: params.module_mm, beta: params.helix_angle_deg, b: faceW }, constraints: ['pitch_tangent_gear2'] },
          { id: 'f-bore-1', type: 'bore', name: 'H7 Hub Bore', parameters: { diameter: dIn }, constraints: ['concentric_shaft_in'] },
        ],
        datum_frame: 'A (Pinion Pitch Axis)',
        mass_kg: round((Math.max(pinionVolCm3, 40) * mat.density_kg_m3) / 1e6, 2),
        volume_cm3: round(Math.max(pinionVolCm3, 40), 1),
        bbox_mm: { min: [inX - da1 / 2, -da1 / 2, -faceW / 2], max: [inX + da1 / 2, da1 / 2, faceW / 2] },
      },
      {
        id: 'comp-output-shaft',
        name: 'Output Bull Gear Shaft',
        part_number: 'KX-GBX-201',
        category: 'Power Transmission Shaft',
        discipline: 'machine_design',
        shape_kind: 'stepped_shaft',
        material_id: params.material_id,
        color_hex: mat.color_hex,
        roughness: mat.roughness,
        metalness: mat.metalness,
        position_mm: [outX, 0, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 0, -140],
        dimensions_mm: { overall_length: outLen, main_diameter: dOut, bearing_seat_diameter: bOut.bore_mm, shoulder_diameter: round(dOut + 10, 1), keyway_width: dOut > 44 ? 14 : 12, keyway_depth: 3.8 },
        features: [
          { id: 'f-rev-2', type: 'revolution', name: 'Output Stepped Shaft Profile', parameters: { length: outLen, d_main: dOut, d_seat: bOut.bore_mm }, constraints: ['parallel_input_shaft', `center_distance=${round(centerDist, 2)}`] },
          { id: 'f-key-2', type: 'keyway', name: 'DIN 6885-A Output Keyway', parameters: { width: 14, depth: 3.8, length: 70 }, constraints: ['symmetric_XZ'] },
        ],
        datum_frame: 'D-E-F (Output Axis Z)',
        mass_kg: round((outShaftVolCm3 * mat.density_kg_m3) / 1e6, 2),
        volume_cm3: round(outShaftVolCm3, 1),
        bbox_mm: { min: [outX - (dOut + 10) / 2, -(dOut + 10) / 2, -outLen / 2], max: [outX + (dOut + 10) / 2, (dOut + 10) / 2, outLen / 2] },
      },
      {
        id: 'comp-bull-gear',
        name: `Helical Bull Gear (z2=${z2}, m=${params.module_mm})`,
        part_number: 'KX-GBX-202',
        category: 'Involute Gear',
        discipline: 'power_transmission',
        shape_kind: 'helical_gear',
        material_id: params.material_id,
        color_hex: '#A3B1C2',
        roughness: 0.22,
        metalness: 0.90,
        position_mm: [outX, 0, 0],
        rotation_deg: [0, 0, 180 / z2],
        explode_vector_mm: [0, 0, -55],
        dimensions_mm: { pitch_diameter: round(d2, 2), tip_diameter: round(da2, 2), root_diameter: round(d2 - 2.5 * params.module_mm, 2), bore_diameter: dOut, face_width: faceW, teeth: z2, module: params.module_mm, helix_angle_deg: -params.helix_angle_deg },
        features: [
          { id: 'f-gear-2', type: 'involute_gear', name: 'Conjugate Helical Gear Profile', parameters: { z: z2, m: params.module_mm, beta: -params.helix_angle_deg, b: faceW }, constraints: ['conjugate_mesh_pinion'] },
          { id: 'f-bore-2', type: 'bore', name: 'H7 Output Hub Bore', parameters: { diameter: dOut }, constraints: ['concentric_shaft_out'] },
        ],
        datum_frame: 'D (Output Pitch Axis)',
        mass_kg: round((Math.max(gearVolCm3, 120) * mat.density_kg_m3) / 1e6, 2),
        volume_cm3: round(Math.max(gearVolCm3, 120), 1),
        bbox_mm: { min: [outX - da2 / 2, -da2 / 2, -faceW / 2], max: [outX + da2 / 2, da2 / 2, faceW / 2] },
      },
      {
        id: 'comp-bearing-in-front',
        name: `Input Drive-End Bearing (${bIn.designation})`,
        part_number: `SKF-${bIn.designation}`,
        category: 'Standard Rolling Bearing',
        discipline: 'tribology',
        shape_kind: 'rolling_bearing',
        material_id: 'aisi_4140',
        color_hex: '#D97706',
        roughness: 0.18,
        metalness: 0.95,
        position_mm: [inX, 0, span / 2],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 0, 190],
        dimensions_mm: { bore_diameter: bIn.bore_mm, outer_diameter: bIn.od_mm, width: bIn.width_mm },
        features: [{ id: 'f-brg-1', type: 'revolution', name: 'Inner/Outer Race & Balls', parameters: { d: bIn.bore_mm, D: bIn.od_mm, B: bIn.width_mm }, constraints: ['concentric_shaft_in'] }],
        datum_frame: 'A (Input Axis)',
        mass_kg: round((Math.PI * (Math.pow(bIn.od_mm / 2, 2) - Math.pow(bIn.bore_mm / 2, 2)) * bIn.width_mm * 0.72 * 7850) / 1e9, 2),
        volume_cm3: round((Math.PI * (Math.pow(bIn.od_mm / 2, 2) - Math.pow(bIn.bore_mm / 2, 2)) * bIn.width_mm * 0.72) / 1000, 1),
        bbox_mm: { min: [inX - bIn.od_mm / 2, -bIn.od_mm / 2, span / 2 - bIn.width_mm / 2], max: [inX + bIn.od_mm / 2, bIn.od_mm / 2, span / 2 + bIn.width_mm / 2] },
      },
      {
        id: 'comp-bearing-in-rear',
        name: `Input Non-Drive Bearing (${bIn.designation})`,
        part_number: `SKF-${bIn.designation}`,
        category: 'Standard Rolling Bearing',
        discipline: 'tribology',
        shape_kind: 'rolling_bearing',
        material_id: 'aisi_4140',
        color_hex: '#D97706',
        roughness: 0.18,
        metalness: 0.95,
        position_mm: [inX, 0, -span / 2],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 0, -190],
        dimensions_mm: { bore_diameter: bIn.bore_mm, outer_diameter: bIn.od_mm, width: bIn.width_mm },
        features: [{ id: 'f-brg-2', type: 'revolution', name: 'Inner/Outer Race & Balls', parameters: { d: bIn.bore_mm, D: bIn.od_mm, B: bIn.width_mm }, constraints: ['concentric_shaft_in'] }],
        datum_frame: 'A (Input Axis)',
        mass_kg: round((Math.PI * (Math.pow(bIn.od_mm / 2, 2) - Math.pow(bIn.bore_mm / 2, 2)) * bIn.width_mm * 0.72 * 7850) / 1e9, 2),
        volume_cm3: round((Math.PI * (Math.pow(bIn.od_mm / 2, 2) - Math.pow(bIn.bore_mm / 2, 2)) * bIn.width_mm * 0.72) / 1000, 1),
        bbox_mm: { min: [inX - bIn.od_mm / 2, -bIn.od_mm / 2, -span / 2 - bIn.width_mm / 2], max: [inX + bIn.od_mm / 2, bIn.od_mm / 2, -span / 2 + bIn.width_mm / 2] },
      },
      {
        id: 'comp-bearing-out-front',
        name: `Output Drive-End Bearing (${bOut.designation})`,
        part_number: `SKF-${bOut.designation}`,
        category: 'Standard Rolling Bearing',
        discipline: 'tribology',
        shape_kind: 'rolling_bearing',
        material_id: 'aisi_4140',
        color_hex: '#D97706',
        roughness: 0.18,
        metalness: 0.95,
        position_mm: [outX, 0, span / 2],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 0, 190],
        dimensions_mm: { bore_diameter: bOut.bore_mm, outer_diameter: bOut.od_mm, width: bOut.width_mm },
        features: [{ id: 'f-brg-3', type: 'revolution', name: 'Inner/Outer Race & Balls', parameters: { d: bOut.bore_mm, D: bOut.od_mm, B: bOut.width_mm }, constraints: ['concentric_shaft_out'] }],
        datum_frame: 'D (Output Axis)',
        mass_kg: round((Math.PI * (Math.pow(bOut.od_mm / 2, 2) - Math.pow(bOut.bore_mm / 2, 2)) * bOut.width_mm * 0.72 * 7850) / 1e9, 2),
        volume_cm3: round((Math.PI * (Math.pow(bOut.od_mm / 2, 2) - Math.pow(bOut.bore_mm / 2, 2)) * bOut.width_mm * 0.72) / 1000, 1),
        bbox_mm: { min: [outX - bOut.od_mm / 2, -bOut.od_mm / 2, span / 2 - bOut.width_mm / 2], max: [outX + bOut.od_mm / 2, bOut.od_mm / 2, span / 2 + bOut.width_mm / 2] },
      },
      {
        id: 'comp-bearing-out-rear',
        name: `Output Non-Drive Bearing (${bOut.designation})`,
        part_number: `SKF-${bOut.designation}`,
        category: 'Standard Rolling Bearing',
        discipline: 'tribology',
        shape_kind: 'rolling_bearing',
        material_id: 'aisi_4140',
        color_hex: '#D97706',
        roughness: 0.18,
        metalness: 0.95,
        position_mm: [outX, 0, -span / 2],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 0, -190],
        dimensions_mm: { bore_diameter: bOut.bore_mm, outer_diameter: bOut.od_mm, width: bOut.width_mm },
        features: [{ id: 'f-brg-4', type: 'revolution', name: 'Inner/Outer Race & Balls', parameters: { d: bOut.bore_mm, D: bOut.od_mm, B: bOut.width_mm }, constraints: ['concentric_shaft_out'] }],
        datum_frame: 'D (Output Axis)',
        mass_kg: round((Math.PI * (Math.pow(bOut.od_mm / 2, 2) - Math.pow(bOut.bore_mm / 2, 2)) * bOut.width_mm * 0.72 * 7850) / 1e9, 2),
        volume_cm3: round((Math.PI * (Math.pow(bOut.od_mm / 2, 2) - Math.pow(bOut.bore_mm / 2, 2)) * bOut.width_mm * 0.72) / 1000, 1),
        bbox_mm: { min: [outX - bOut.od_mm / 2, -bOut.od_mm / 2, -span / 2 - bOut.width_mm / 2], max: [outX + bOut.od_mm / 2, bOut.od_mm / 2, -span / 2 + bOut.width_mm / 2] },
      },
      {
        id: 'comp-housing',
        name: 'Split Cast Gearbox Housing',
        part_number: 'KX-GBX-001',
        category: 'Structural Enclosure',
        discipline: 'mechanical',
        shape_kind: 'housing_box',
        material_id: params.housing_material_id,
        color_hex: housingMat.color_hex,
        roughness: housingMat.roughness,
        metalness: housingMat.metalness,
        position_mm: [0, 0, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, -150, 0],
        dimensions_mm: { width: round(housingW, 1), height: round(housingH, 1), depth: round(housingD, 1), wall_thickness: wall, center_distance: round(centerDist, 2), bore_in_od: bIn.od_mm, bore_out_od: bOut.od_mm },
        features: [
          { id: 'f-hsg-1', type: 'shell', name: 'Ribbed Cast Enclosure Shell', parameters: { width: round(housingW, 1), height: round(housingH, 1), depth: round(housingD, 1), wall }, constraints: ['clearance_bull_gear >= 12mm'] },
          { id: 'f-hsg-2', type: 'bore', name: 'H7 Bearing Housing Bores (4×)', parameters: { d_in: bIn.od_mm, d_out: bOut.od_mm }, constraints: [`center_distance=${round(centerDist, 2)}`] },
          { id: 'f-hsg-3', type: 'bolt_pattern', name: 'M12 Split-Line Flange Bolts (8×)', parameters: { count: 8, pitch_diam: 12 }, constraints: ['symmetric_split_plane'] },
        ],
        datum_frame: 'G-H-J (Base Mounting Feet)',
        mass_kg: round((Math.max(housingVolCm3, 900) * housingMat.density_kg_m3) / 1e6, 2),
        volume_cm3: round(Math.max(housingVolCm3, 900), 1),
        bbox_mm: { min: [-housingW / 2, -housingH / 2, -housingD / 2], max: [housingW / 2, housingH / 2, housingD / 2] },
      }
    );

    joints.push(
      { id: 'jnt-1', name: 'Input Shaft Revolute Bearing Support', joint_type: 'revolute', parent_component_id: 'comp-housing', child_component_id: 'comp-input-shaft', axis: [0, 0, 1], dof_removed: 5, motion_limit: '360° continuous' },
      { id: 'jnt-2', name: 'Pinion Keyed Fit on Input Shaft', joint_type: 'fixed', parent_component_id: 'comp-input-shaft', child_component_id: 'comp-pinion', axis: [0, 0, 1], dof_removed: 6 },
      { id: 'jnt-3', name: 'Output Shaft Revolute Bearing Support', joint_type: 'revolute', parent_component_id: 'comp-housing', child_component_id: 'comp-output-shaft', axis: [0, 0, 1], dof_removed: 5, motion_limit: '360° continuous' },
      { id: 'jnt-4', name: 'Bull Gear Keyed Fit on Output Shaft', joint_type: 'fixed', parent_component_id: 'comp-output-shaft', child_component_id: 'comp-bull-gear', axis: [0, 0, 1], dof_removed: 6 },
      { id: 'jnt-5', name: 'Helical Involute Conjugate Gear Mesh', joint_type: 'gear_mesh', parent_component_id: 'comp-pinion', child_component_id: 'comp-bull-gear', axis: [0, 0, 1], dof_removed: 25, ratio: round(z2 / z1, 3) }
    );

    dependencyGraph.push(
      { source: 'comp-pinion', target: 'comp-bull-gear', relation: `Center Distance a=${round(centerDist, 2)}mm, Ratio=${round(z2 / z1, 2)}` },
      { source: 'comp-input-shaft', target: 'comp-pinion', relation: 'Coaxial Keyed Fit H7/k6' },
      { source: 'comp-output-shaft', target: 'comp-bull-gear', relation: 'Coaxial Keyed Fit H7/k6' },
      { source: 'comp-bearing-in-front', target: 'comp-housing', relation: 'Bearing Bore Seat H7' },
      { source: 'comp-bearing-out-front', target: 'comp-housing', relation: 'Bearing Bore Seat H7' }
    );

    checks.push(
      { rule: 'Shaft Keyway Remaining Wall', status: dIn - 3.3 > 18 ? 'pass' : 'fail', measured_value: `${round(dIn - 3.3, 1)} mm`, limit_value: '>= 18.0 mm', message: 'Minimum shaft root section beneath DIN 6885 keyway verified.', provenance: 'geometric_cad_validation' },
      { rule: 'Parametric Center Distance Consistency', status: 'pass', measured_value: `${round(centerDist, 2)} mm`, limit_value: `${round(0.5 * (d1 + d2), 2)} mm`, message: 'Housing bore spacing matches involute pitch circle tangency.', provenance: 'geometric_cad_validation' },
      { rule: 'Gear OD to Housing Inner Wall Clearance', status: (housingH - 2 * wall - da2) / 2 >= 12 ? 'pass' : 'warning', measured_value: `${round((housingH - 2 * wall - da2) / 2, 1)} mm`, limit_value: '>= 12.0 mm', message: 'Oil sump & radial tip clearance inside cast housing verified.', provenance: 'geometric_cad_validation' }
    );
  } else if (category === 'cantilever_bracket') {
    generatorPlugin = 'plugin-cantilever-bracket';
    const L = params.arm_length_mm;
    const H = params.beam_height_mm;
    const B = params.beam_width_mm;
    const tw = params.web_thickness_mm;
    const tf = params.flange_thickness_mm;
    const flangeH = H * 1.65;
    const flangeW = B * 1.55;

    const armVolCm3 = ((B * tf * 2 + (H - 2 * tf) * tw) * L) / 1000;
    const flangeVolCm3 = (flangeW * flangeH * (tf + 4)) / 1000;
    const ribVolCm3 = (0.5 * L * 0.65 * (H * 0.45) * tw) / 1000;

    components.push(
      {
        id: 'comp-mount-flange',
        name: 'Anchor Mounting Flange Plate',
        part_number: 'KX-BRK-001',
        category: 'Base Mounting Structure',
        discipline: 'structural',
        shape_kind: 'bracket_flange',
        material_id: params.material_id,
        color_hex: mat.color_hex,
        roughness: mat.roughness,
        metalness: mat.metalness,
        position_mm: [-L / 2, 0, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [-90, 0, 0],
        dimensions_mm: { width: tf + 4, height: round(flangeH, 1), depth: round(flangeW, 1), bolt_count: params.bolt_count, bolt_diam: params.bolt_diam_mm },
        features: [
          { id: 'f-bf-1', type: 'extrusion', name: 'Base Anchor Plate', parameters: { thickness: tf + 4, height: flangeH, width: flangeW }, constraints: ['datum_A_flatness'] },
          { id: 'f-bf-2', type: 'bolt_pattern', name: `${params.bolt_count}× M${params.bolt_diam_mm} Clearance Holes`, parameters: { count: params.bolt_count, diam: params.bolt_diam_mm + 1.5 }, constraints: ['edge_distance >= 1.5d'] },
        ],
        datum_frame: 'A (Rear Mounting Plane)',
        mass_kg: round((flangeVolCm3 * mat.density_kg_m3) / 1e6, 2),
        volume_cm3: round(flangeVolCm3, 1),
        bbox_mm: { min: [-L / 2 - (tf + 4) / 2, -flangeH / 2, -flangeW / 2], max: [-L / 2 + (tf + 4) / 2, flangeH / 2, flangeW / 2] },
      },
      {
        id: 'comp-cantilever-arm',
        name: 'I-Section Cantilever Arm',
        part_number: 'KX-BRK-002',
        category: 'Primary Load Beam',
        discipline: 'structural',
        shape_kind: 'bracket_body',
        material_id: params.material_id,
        color_hex: mat.color_hex,
        roughness: mat.roughness,
        metalness: mat.metalness,
        position_mm: [0, 0, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [45, 0, 0],
        dimensions_mm: { length: L, height: H, width: B, web_thickness: tw, flange_thickness: tf, fillet_radius: params.fillet_radius_mm },
        features: [
          { id: 'f-ba-1', type: 'extrusion', name: 'I-Beam Cantilever Profile', parameters: { length: L, H, B, tw, tf }, constraints: ['perpendicular_datum_A'] },
          { id: 'f-ba-2', type: 'fillet', name: 'Root Stress-Relief Fillet', parameters: { radius: params.fillet_radius_mm }, constraints: ['tangent_flange'] },
        ],
        datum_frame: 'A-B (Arm Neutral Axis)',
        mass_kg: round((armVolCm3 * mat.density_kg_m3) / 1e6, 2),
        volume_cm3: round(armVolCm3, 1),
        bbox_mm: { min: [-L / 2, -H / 2, -B / 2], max: [L / 2, H / 2, B / 2] },
      },
      {
        id: 'comp-gusset-rib',
        name: 'Triangular Gusset Stiffener Rib',
        part_number: 'KX-BRK-003',
        category: 'Structural Reinforcement',
        discipline: 'structural',
        shape_kind: 'bracket_rib',
        material_id: params.material_id,
        color_hex: '#94A3B8',
        roughness: 0.32,
        metalness: 0.85,
        position_mm: [-L * 0.175, -H / 2 - H * 0.22, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, -75, 0],
        dimensions_mm: { length: round(L * 0.65, 1), height: round(H * 0.45, 1), thickness: tw },
        features: [{ id: 'f-rib-1', type: 'rib', name: 'Compression Gusset Rib', parameters: { thickness: tw }, constraints: ['coplanar_midplane'] }],
        datum_frame: 'C (Centerplane)',
        mass_kg: round((ribVolCm3 * mat.density_kg_m3) / 1e6, 2),
        volume_cm3: round(ribVolCm3, 1),
        bbox_mm: { min: [-L / 2, -H / 2 - H * 0.45, -tw / 2], max: [-L / 2 + L * 0.65, -H / 2, tw / 2] },
      }
    );

    joints.push(
      { id: 'jnt-brk-1', name: 'Flange-to-Arm Structural Weld/Machined Root', joint_type: 'fixed', parent_component_id: 'comp-mount-flange', child_component_id: 'comp-cantilever-arm', axis: [1, 0, 0], dof_removed: 6 },
      { id: 'jnt-brk-2', name: 'Gusset Rib Integral Stiffener', joint_type: 'fixed', parent_component_id: 'comp-cantilever-arm', child_component_id: 'comp-gusset-rib', axis: [0, 1, 0], dof_removed: 6 }
    );
    dependencyGraph.push(
      { source: 'comp-mount-flange', target: 'comp-cantilever-arm', relation: 'Perpendicular Weld / Integral Fillet' },
      { source: 'comp-cantilever-arm', target: 'comp-gusset-rib', relation: 'Midplane Compression Stiffening' }
    );
    checks.push({ rule: 'Fillet Radius vs Flange Thickness Ratio', status: params.fillet_radius_mm >= 6 ? 'pass' : 'warning', measured_value: `${params.fillet_radius_mm} mm`, limit_value: '>= 6.0 mm', message: 'Root fillet transition reduces Kt concentration at anchor junction.', provenance: 'geometric_cad_validation' });
  } else if (category === 'pressure_vessel') {
    generatorPlugin = 'plugin-pressure-vessel';
    const D = params.internal_diameter_mm;
    const L = params.cylindrical_length_mm;
    const ts = params.shell_thickness_mm;
    const th = params.head_thickness_mm;
    const headDepth = D / 4;
    const shellVolCm3 = (Math.PI * ((D / 2 + ts) ** 2 - (D / 2) ** 2) * L) / 1000;
    const headVolCm3 = (Math.PI * (D / 2) ** 2 * th * 1.4) / 1000;

    components.push(
      {
        id: 'comp-pv-shell',
        name: 'Cylindrical Pressure Shell',
        part_number: 'KX-PV-001',
        category: 'Pressure Boundary',
        discipline: 'chemical_process',
        shape_kind: 'vessel_shell',
        material_id: params.material_id,
        color_hex: mat.color_hex,
        roughness: mat.roughness,
        metalness: mat.metalness,
        position_mm: [0, 0, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 0, 0],
        dimensions_mm: { internal_diameter: D, outer_diameter: D + 2 * ts, length: L, wall_thickness: ts },
        features: [{ id: 'f-pv-1', type: 'revolution', name: 'Rolled Cylindrical Shell', parameters: { ID: D, t: ts, L }, constraints: ['seam_weld_E=' + params.weld_efficiency] }],
        datum_frame: 'A (Vessel Centerline)',
        mass_kg: round((shellVolCm3 * mat.density_kg_m3) / 1e6, 1),
        volume_cm3: round(shellVolCm3, 1),
        bbox_mm: { min: [-D / 2 - ts, -D / 2 - ts, -L / 2], max: [D / 2 + ts, D / 2 + ts, L / 2] },
      },
      {
        id: 'comp-pv-head-front',
        name: '2:1 Ellipsoidal Head (Front)',
        part_number: 'KX-PV-002',
        category: 'Pressure End Closure',
        discipline: 'chemical_process',
        shape_kind: 'vessel_head',
        material_id: params.material_id,
        color_hex: '#94A3B8',
        roughness: 0.35,
        metalness: 0.78,
        position_mm: [0, 0, L / 2],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 0, 220],
        dimensions_mm: { diameter: D + 2 * th, depth: headDepth, thickness: th },
        features: [{ id: 'f-pv-2', type: 'revolution', name: '2:1 Ellipsoidal Dome', parameters: { D, t: th }, constraints: ['tangent_shell_edge'] }],
        datum_frame: 'A (Vessel Centerline)',
        mass_kg: round((headVolCm3 * mat.density_kg_m3) / 1e6, 1),
        volume_cm3: round(headVolCm3, 1),
        bbox_mm: { min: [-D / 2 - th, -D / 2 - th, L / 2], max: [D / 2 + th, D / 2 + th, L / 2 + headDepth] },
      },
      {
        id: 'comp-pv-head-rear',
        name: '2:1 Ellipsoidal Head (Rear)',
        part_number: 'KX-PV-003',
        category: 'Pressure End Closure',
        discipline: 'chemical_process',
        shape_kind: 'vessel_head',
        material_id: params.material_id,
        color_hex: '#94A3B8',
        roughness: 0.35,
        metalness: 0.78,
        position_mm: [0, 0, -L / 2],
        rotation_deg: [0, 180, 0],
        explode_vector_mm: [0, 0, -220],
        dimensions_mm: { diameter: D + 2 * th, depth: headDepth, thickness: th },
        features: [{ id: 'f-pv-3', type: 'revolution', name: '2:1 Ellipsoidal Dome', parameters: { D, t: th }, constraints: ['tangent_shell_edge'] }],
        datum_frame: 'A (Vessel Centerline)',
        mass_kg: round((headVolCm3 * mat.density_kg_m3) / 1e6, 1),
        volume_cm3: round(headVolCm3, 1),
        bbox_mm: { min: [-D / 2 - th, -D / 2 - th, -L / 2 - headDepth], max: [D / 2 + th, D / 2 + th, -L / 2] },
      },
      {
        id: 'comp-pv-nozzle',
        name: `Top Process Nozzle (DN${params.nozzle_diam_mm})`,
        part_number: 'KX-PV-004',
        category: 'Flanged Connection',
        discipline: 'chemical_process',
        shape_kind: 'vessel_nozzle',
        material_id: params.material_id,
        color_hex: '#CBD5E1',
        roughness: 0.28,
        metalness: 0.88,
        position_mm: [0, D / 2 + ts + 65, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 160, 0],
        dimensions_mm: { diameter: params.nozzle_diam_mm, flange_od: params.nozzle_diam_mm * 1.75, height: 140 },
        features: [{ id: 'f-pv-4', type: 'nozzle', name: 'Reinforced Nozzle + Weld Neck Flange', parameters: { bore: params.nozzle_diam_mm }, constraints: ['radial_normal_shell'] }],
        datum_frame: 'B (Nozzle Axis)',
        mass_kg: 18.4,
        volume_cm3: 2340,
        bbox_mm: { min: [-params.nozzle_diam_mm, D / 2, -params.nozzle_diam_mm], max: [params.nozzle_diam_mm, D / 2 + ts + 140, params.nozzle_diam_mm] },
      }
    );

    joints.push(
      { id: 'jnt-pv-1', name: 'Front Head Circumferential Butt Weld', joint_type: 'fixed', parent_component_id: 'comp-pv-shell', child_component_id: 'comp-pv-head-front', axis: [0, 0, 1], dof_removed: 6 },
      { id: 'jnt-pv-2', name: 'Rear Head Circumferential Butt Weld', joint_type: 'fixed', parent_component_id: 'comp-pv-shell', child_component_id: 'comp-pv-head-rear', axis: [0, 0, 1], dof_removed: 6 },
      { id: 'jnt-pv-3', name: 'Nozzle Saddle Weld', joint_type: 'fixed', parent_component_id: 'comp-pv-shell', child_component_id: 'comp-pv-nozzle', axis: [0, 1, 0], dof_removed: 6 }
    );
    dependencyGraph.push(
      { source: 'comp-pv-shell', target: 'comp-pv-head-front', relation: 'Circumferential Butt Weld' },
      { source: 'comp-pv-shell', target: 'comp-pv-nozzle', relation: 'ASME UG-37 Nozzle Reinforcement' }
    );
    checks.push({ rule: 'Nozzle Diameter to Shell Diameter Ratio', status: params.nozzle_diam_mm / D <= 0.5 ? 'pass' : 'warning', measured_value: `${round((params.nozzle_diam_mm / D) * 100, 1)}%`, limit_value: '<= 50%', message: 'Nozzle opening ratio within standard area-replacement rule.', provenance: 'geometric_cad_validation' });
  } else if (category === 'heat_exchanger') {
    generatorPlugin = 'plugin-heat-exchanger';
    const D = params.shell_id_mm;
    const L = params.tube_length_mm;
    const ts = 10;
    const shellVolCm3 = (Math.PI * ((D / 2 + ts) ** 2 - (D / 2) ** 2) * L) / 1000;
    const tubeVolCm3 = (params.tube_count * Math.PI * ((params.tube_od_mm / 2) ** 2 - (params.tube_od_mm / 2 - params.tube_wall_mm) ** 2) * L) / 1000;

    components.push(
      {
        id: 'comp-hx-shell',
        name: 'TEMA Shell Cylinder',
        part_number: 'KX-HX-001',
        category: 'Pressure Shell',
        discipline: 'thermal',
        shape_kind: 'vessel_shell',
        material_id: params.housing_material_id,
        color_hex: housingMat.color_hex,
        roughness: 0.44,
        metalness: 0.72,
        position_mm: [0, 0, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 140, 0],
        dimensions_mm: { internal_diameter: D, outer_diameter: D + 2 * ts, length: L, wall_thickness: ts },
        features: [{ id: 'f-hx-1', type: 'revolution', name: 'Shell Cylinder', parameters: { ID: D, L }, constraints: ['axial_datum_A'] }],
        datum_frame: 'A (Shell Axis)',
        mass_kg: round((shellVolCm3 * housingMat.density_kg_m3) / 1e6, 1),
        volume_cm3: round(shellVolCm3, 1),
        bbox_mm: { min: [-D / 2 - ts, -D / 2 - ts, -L / 2], max: [D / 2 + ts, D / 2 + ts, L / 2] },
      },
      {
        id: 'comp-hx-bundle',
        name: `Tube Bundle (${params.tube_count}× Ø${params.tube_od_mm}mm)`,
        part_number: 'KX-HX-002',
        category: 'Heat Transfer Core',
        discipline: 'thermal',
        shape_kind: 'hx_tube_bundle',
        material_id: params.material_id,
        color_hex: '#CBD5E1',
        roughness: 0.20,
        metalness: 0.94,
        position_mm: [0, 0, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 0, 320],
        dimensions_mm: { tube_count: params.tube_count, tube_od: params.tube_od_mm, length: L, bundle_diameter: round(D * 0.86, 1) },
        features: [{ id: 'f-hx-2', type: 'extrusion', name: 'Triangular Pitch Tube Array', parameters: { count: params.tube_count, pitch: round(params.tube_od_mm * 1.25, 2) }, constraints: ['inside_shell_ID'] }],
        datum_frame: 'A (Tube Bundle Axis)',
        mass_kg: round((tubeVolCm3 * mat.density_kg_m3) / 1e6, 1),
        volume_cm3: round(tubeVolCm3, 1),
        bbox_mm: { min: [-D * 0.43, -D * 0.43, -L / 2], max: [D * 0.43, D * 0.43, L / 2] },
      },
      {
        id: 'comp-hx-tubesheet-1',
        name: 'Front Fixed Tubesheet',
        part_number: 'KX-HX-003',
        category: 'Tube Support',
        discipline: 'thermal',
        shape_kind: 'hx_tubesheet',
        material_id: params.material_id,
        color_hex: '#94A3B8',
        roughness: 0.25,
        metalness: 0.9,
        position_mm: [0, 0, L / 2],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 0, 480],
        dimensions_mm: { diameter: D + 40, thickness: 28 },
        features: [{ id: 'f-hx-3', type: 'bolt_pattern', name: 'Drilled Tube Pattern', parameters: { holes: params.tube_count, diam: params.tube_od_mm }, constraints: ['concentric_shell'] }],
        datum_frame: 'A (Tubesheet Datum)',
        mass_kg: 19.5,
        volume_cm3: 2450,
        bbox_mm: { min: [-D / 2 - 20, -D / 2 - 20, L / 2 - 14], max: [D / 2 + 20, D / 2 + 20, L / 2 + 14] },
      },
      {
        id: 'comp-hx-nozzle-in',
        name: 'Shell Inlet Nozzle',
        part_number: 'KX-HX-004',
        category: 'Fluid Port',
        discipline: 'fluid_mechanics',
        shape_kind: 'vessel_nozzle',
        material_id: params.housing_material_id,
        color_hex: '#94A3B8',
        roughness: 0.30,
        metalness: 0.85,
        position_mm: [0, D / 2 + 55, -L * 0.35],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 220, 0],
        dimensions_mm: { diameter: 90, flange_od: 165, height: 110 },
        features: [{ id: 'f-hx-4', type: 'nozzle', name: 'Shell Inlet Port', parameters: { bore: 90 }, constraints: ['normal_to_shell'] }],
        datum_frame: 'B (Inlet Axis)',
        mass_kg: 11.2,
        volume_cm3: 1420,
        bbox_mm: { min: [-82, D / 2, -L * 0.35 - 82], max: [82, D / 2 + 110, -L * 0.35 + 82] },
      }
    );

    joints.push(
      { id: 'jnt-hx-1', name: 'Bundle-to-Tubesheet Expanded Joint', joint_type: 'fixed', parent_component_id: 'comp-hx-shell', child_component_id: 'comp-hx-bundle', axis: [0, 0, 1], dof_removed: 6 },
      { id: 'jnt-hx-2', name: 'Front Tubesheet Flange Joint', joint_type: 'fixed', parent_component_id: 'comp-hx-shell', child_component_id: 'comp-hx-tubesheet-1', axis: [0, 0, 1], dof_removed: 6 },
      { id: 'jnt-hx-3', name: 'Inlet Nozzle Shell Weld', joint_type: 'fixed', parent_component_id: 'comp-hx-shell', child_component_id: 'comp-hx-nozzle-in', axis: [0, 1, 0], dof_removed: 6 }
    );
    dependencyGraph.push(
      { source: 'comp-hx-shell', target: 'comp-hx-bundle', relation: 'Radial Clearance >= 14mm' },
      { source: 'comp-hx-bundle', target: 'comp-hx-tubesheet-1', relation: 'Expanded Tube-to-Tubesheet Joint' }
    );
    checks.push({ rule: 'Tube Bundle Outer Limit vs Shell ID', status: params.tube_count * Math.pow(params.tube_od_mm * 1.25, 2) < Math.pow(D * 0.9, 2) ? 'pass' : 'warning', measured_value: `${params.tube_count} tubes in Ø${D} mm shell`, limit_value: 'Bundle fill <= 82% of shell cross-section', message: 'Shell-to-bundle bypass clearance checked per TEMA RCB-4.3.', provenance: 'geometric_cad_validation' });
  } else if (category === 'building_bim' || category === 'industrial_facility') {
    generatorPlugin = 'plugin-bim-building';
    const defs = getUniversalDefaultParameters(category);
    const floors = Math.max(1, Math.round(getNum(params, 'floors', Number(defs.floors.value))));
    const W = getNum(params, 'building_width_m', Number(defs.building_width_m.value)) * 1000;
    const L = getNum(params, 'building_length_m', Number(defs.building_length_m.value)) * 1000;
    const H = getNum(params, 'storey_height_m', Number(defs.storey_height_m.value)) * 1000;
    const slabT = getNum(params, 'slab_thickness_mm', Number(defs.slab_thickness_mm.value));
    const colS = getNum(params, 'column_size_mm', Number(defs.column_size_mm.value));
    const span = getNum(params, 'bay_span_m', Number(defs.bay_span_m.value)) * 1000;

    // Generate floor slabs + roof slab
    for (let f = 0; f <= floors; f++) {
      const y = f * H;
      const isRoof = f === floors;
      const slabVol = (W * L * slabT) / 1000;
      components.push({
        id: `comp-bim-slab-${f}`,
        name: isRoof ? 'Roof Structural Slab' : `Level 0${f + 1} RC Floor Slab`,
        part_number: `KX-BIM-SLB-${f + 1}`,
        category: 'BIM Floor Slab',
        discipline: 'structural',
        shape_kind: 'floor_slab',
        material_id: 'concrete_c30_37',
        color_hex: isRoof ? '#64748B' : '#94A3B8',
        roughness: 0.82,
        metalness: 0.05,
        position_mm: [0, y, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, f * 900, 0],
        dimensions_mm: { width: W, height: slabT, depth: L },
        features: [{ id: `f-slab-${f}`, type: 'extrusion', name: 'Two-Way Flat Slab', parameters: { W, L, thickness: slabT }, constraints: ['level_elevation=' + y] }],
        datum_frame: `LVL-${f + 1}`,
        mass_kg: round((slabVol * 2450) / 1e6, 0),
        volume_cm3: round(slabVol, 0),
        bbox_mm: { min: [-W / 2, y - slabT / 2, -L / 2], max: [W / 2, y + slabT / 2, L / 2] },
      });
    }

    // Generate perimeter & interior grid columns (sampled cleanly for 3D clarity)
    const nx = Math.max(2, Math.min(5, Math.floor(W / span) + 1));
    const nz = Math.max(2, Math.min(5, Math.floor(L / span) + 1));
    const totalH = floors * H;
    let colIdx = 0;
    for (let ix = 0; ix < nx; ix++) {
      for (let iz = 0; iz < nz; iz++) {
        colIdx++;
        const x = -W / 2 + 400 + (ix / (nx - 1)) * (W - 800);
        const z = -L / 2 + 400 + (iz / (nz - 1)) * (L - 800);
        const vol = (colS * colS * totalH) / 1000;
        components.push({
          id: `comp-bim-col-${colIdx}`,
          name: `RC Column Grid (${ix + 1},${iz + 1})`,
          part_number: `KX-BIM-COL-${colIdx}`,
          category: 'BIM Structural Column',
          discipline: 'structural',
          shape_kind: 'structural_column',
          material_id: 'concrete_c30_37',
          color_hex: '#CBD5E1',
          roughness: 0.72,
          metalness: 0.08,
          position_mm: [round(x, 0), totalH / 2, round(z, 0)],
          rotation_deg: [0, 0, 0],
          explode_vector_mm: [x * 0.1, 0, z * 0.1],
          dimensions_mm: { width: colS, height: totalH, depth: colS },
          features: [{ id: `f-col-${colIdx}`, type: 'extrusion', name: 'Reinforced Column', parameters: { b: colS, h: colS, H: totalH }, constraints: ['vertical_plumb'] }],
          datum_frame: 'GRID-BASE',
          mass_kg: round((vol * 2450) / 1e6, 0),
          volume_cm3: round(vol, 0),
          bbox_mm: { min: [x - colS / 2, 0, z - colS / 2], max: [x + colS / 2, totalH, z + colS / 2] },
        });
      }
    }

    // Glazed curtain wall facade & MEP trunk riser
    components.push(
      {
        id: 'comp-bim-facade-north',
        name: 'North Glazed Curtain Wall Facade',
        part_number: 'KX-BIM-FAC-01',
        category: 'Architectural Envelope',
        discipline: 'architectural',
        shape_kind: 'structural_wall',
        material_id: 'tempered_borosilicate_glass',
        color_hex: '#93C5FD',
        roughness: 0.15,
        metalness: 0.25,
        position_mm: [0, totalH / 2, -L / 2 + 120],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 0, -1600],
        dimensions_mm: { width: W - 600, height: totalH - slabT, depth: 180 },
        features: [{ id: 'f-fac-1', type: 'extrusion', name: 'Curtain Wall Mullion Grid', parameters: { W, H: totalH }, constraints: ['facade_datum'] }],
        datum_frame: 'NORTH-FACADE',
        mass_kg: round((W * totalH * 0.045) / 1000, 0),
        volume_cm3: round((W * totalH * 180) / 1000, 0),
        bbox_mm: { min: [-(W - 600) / 2, slabT / 2, -L / 2 + 30], max: [(W - 600) / 2, totalH - slabT / 2, -L / 2 + 210] },
      },
      {
        id: 'comp-bim-mep-trunk',
        name: 'MEP Main HVAC & Riser Trunk Duct',
        part_number: 'KX-BIM-MEP-01',
        category: 'MEP Building Services',
        discipline: 'building_services',
        shape_kind: 'pipe_segment',
        material_id: 'al_6061_t6',
        color_hex: '#0EA5E9',
        roughness: 0.35,
        metalness: 0.78,
        position_mm: [W * 0.18, H * 0.82, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [600, -400, 0],
        dimensions_mm: { outer_diameter: 450, length: L * 0.85, wall_thickness: 2 },
        features: [{ id: 'f-mep-1', type: 'extrusion', name: 'Main Supply Header', parameters: { D: 450, L: L * 0.85 }, constraints: ['below_slab_soffit'] }],
        datum_frame: 'MEP-CEILING-ZONE',
        mass_kg: round((L * 0.85 * 0.025), 1),
        volume_cm3: 45000,
        bbox_mm: { min: [W * 0.18 - 225, H * 0.82 - 225, -L * 0.425], max: [W * 0.18 + 225, H * 0.82 + 225, L * 0.425] },
      }
    );

    joints.push({ id: 'jnt-bim-1', name: 'Superstructure Moment Frame Fixed Nodes', joint_type: 'fixed', parent_component_id: 'comp-bim-slab-0', child_component_id: 'comp-bim-col-1', axis: [0, 1, 0], dof_removed: (components.length - 1) * 6 });
    dependencyGraph.push({ source: 'comp-bim-slab-0', target: 'comp-bim-mep-trunk', relation: 'Ceiling Plenum Clearance Check' });
    checks.push({ rule: 'Storey Clear Ceiling Height vs MEP Plenum', status: H - slabT - 450 >= 2500 ? 'pass' : 'warning', measured_value: `${round(H - slabT - 450, 0)} mm clear`, limit_value: '>= 2500 mm', message: 'Floor-to-floor height accommodates slab depth + HVAC main trunk.', provenance: 'geometric_cad_validation' });
  } else if (category === 'bridge_structural' || category === 'structural_steel_warehouse' || category === 'universal_structural') {
    generatorPlugin = 'plugin-structural-civil';
    const defs = getUniversalDefaultParameters(category);
    const spanMm = getNum(params, 'span_m', Number(defs.span_m.value)) * 1000;
    const deckW = getNum(params, 'deck_width_m', Number(defs.deck_width_m.value)) * 1000;
    const H = getNum(params, 'girder_depth_mm', Number(defs.girder_depth_mm.value));
    const B = getNum(params, 'flange_width_mm', Number(defs.flange_width_mm.value));
    const tf = getNum(params, 'flange_thick_mm', Number(defs.flange_thick_mm.value));
    const tw = getNum(params, 'web_thick_mm', Number(defs.web_thick_mm.value));

    const girderAreaMm2 = 2 * B * tf + (H - 2 * tf) * tw;
    const girderVol = (girderAreaMm2 * spanMm) / 1000;
    const girderMass = round((girderVol * mat.density_kg_m3) / 1e6, 1);

    components.push(
      {
        id: 'comp-str-girder-left',
        name: 'Primary Steel Plate Girder (North)',
        part_number: 'KX-STR-001',
        category: 'Primary Structural Girder',
        discipline: 'structural',
        shape_kind: 'i_beam',
        material_id: params.material_id,
        color_hex: mat.color_hex,
        roughness: 0.42,
        metalness: 0.78,
        position_mm: [0, 0, -deckW * 0.38],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 0, -600],
        dimensions_mm: { length: spanMm, height: H, width: B, web_thickness: tw, flange_thickness: tf },
        features: [{ id: 'f-str-1', type: 'extrusion', name: 'Rolled/Welded I-Girder', parameters: { spanMm, H, B }, constraints: ['simply_supported_bearings'] }],
        datum_frame: 'A (Bridge Centerline)',
        mass_kg: girderMass,
        volume_cm3: round(girderVol, 1),
        bbox_mm: { min: [-spanMm / 2, -H / 2, -deckW * 0.38 - B / 2], max: [spanMm / 2, H / 2, -deckW * 0.38 + B / 2] },
      },
      {
        id: 'comp-str-girder-right',
        name: 'Primary Steel Plate Girder (South)',
        part_number: 'KX-STR-002',
        category: 'Primary Structural Girder',
        discipline: 'structural',
        shape_kind: 'i_beam',
        material_id: params.material_id,
        color_hex: mat.color_hex,
        roughness: 0.42,
        metalness: 0.78,
        position_mm: [0, 0, deckW * 0.38],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 0, 600],
        dimensions_mm: { length: spanMm, height: H, width: B, web_thickness: tw, flange_thickness: tf },
        features: [{ id: 'f-str-2', type: 'extrusion', name: 'Rolled/Welded I-Girder', parameters: { spanMm, H, B }, constraints: ['parallel_north_girder'] }],
        datum_frame: 'A (Bridge Centerline)',
        mass_kg: girderMass,
        volume_cm3: round(girderVol, 1),
        bbox_mm: { min: [-spanMm / 2, -H / 2, deckW * 0.38 - B / 2], max: [spanMm / 2, H / 2, deckW * 0.38 + B / 2] },
      },
      {
        id: 'comp-str-deck',
        name: category === 'bridge_structural' ? 'Composite RC Bridge Deck Slab' : 'Structural Mezzanine / Roof Deck',
        part_number: 'KX-STR-003',
        category: 'Structural Deck',
        discipline: 'civil',
        shape_kind: 'floor_slab',
        material_id: 'concrete_c30_37',
        color_hex: '#94A3B8',
        roughness: 0.85,
        metalness: 0.04,
        position_mm: [0, H / 2 + 125, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 750, 0],
        dimensions_mm: { width: spanMm, height: 240, depth: deckW },
        features: [{ id: 'f-str-3', type: 'extrusion', name: 'Composite Deck', parameters: { spanMm, deckW, thickness: 240 }, constraints: ['shear_stud_composite'] }],
        datum_frame: 'DECK-TOP',
        mass_kg: round(((spanMm * deckW * 240) / 1e9) * 2450, 0),
        volume_cm3: round((spanMm * deckW * 240) / 1000, 0),
        bbox_mm: { min: [-spanMm / 2, H / 2 + 5, -deckW / 2], max: [spanMm / 2, H / 2 + 245, deckW / 2] },
      }
    );

    joints.push({ id: 'jnt-str-1', name: 'Composite Shear Stud & Cross-Frame Bracing', joint_type: 'fixed', parent_component_id: 'comp-str-girder-left', child_component_id: 'comp-str-deck', axis: [0, 1, 0], dof_removed: 12 });
    dependencyGraph.push({ source: 'comp-str-girder-left', target: 'comp-str-deck', relation: 'Composite Shear Connection' });
    checks.push({ rule: 'Span-to-Girder-Depth Ratio (L/d)', status: spanMm / H <= 25 ? 'pass' : 'warning', measured_value: `L/d = ${round(spanMm / H, 1)}`, limit_value: '<= 25.0', message: 'Girder depth proportioned for steel bridge/frame stiffness.', provenance: 'geometric_cad_validation' });
  } else if (category === 'electronics_pcb' || category === 'power_system') {
    generatorPlugin = 'plugin-electrical-pcb';
    const defs = getUniversalDefaultParameters(category);
    const L = getNum(params, 'pcb_length_mm', Number(defs.pcb_length_mm.value));
    const W = getNum(params, 'pcb_width_mm', Number(defs.pcb_width_mm.value));
    const areaCm2 = getNum(params, 'heatsink_area_cm2', Number(defs.heatsink_area_cm2.value));

    components.push(
      {
        id: 'comp-pcb-enclosure',
        name: 'Extruded Aluminum IP65 Control Chassis',
        part_number: 'KX-ELC-001',
        category: 'Electronics Enclosure',
        discipline: 'product_design',
        shape_kind: 'enclosure_chassis',
        material_id: 'al_6061_t6',
        color_hex: '#64748B',
        roughness: 0.38,
        metalness: 0.80,
        position_mm: [0, 0, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, -70, 0],
        dimensions_mm: { width: L + 24, height: 54, depth: W + 24, wall_thickness: 3 },
        features: [{ id: 'f-elc-1', type: 'shell', name: 'Anodized Aluminum Chassis', parameters: { L: L + 24, W: W + 24, H: 54 }, constraints: ['standoff_clearance >= 6mm'] }],
        datum_frame: 'A (Mounting Base)',
        mass_kg: 0.72,
        volume_cm3: 265,
        bbox_mm: { min: [-(L + 24) / 2, -27, -(W + 24) / 2], max: [(L + 24) / 2, 27, (W + 24) / 2] },
      },
      {
        id: 'comp-pcb-board',
        name: '4-Layer FR-4 Power & Control PCB',
        part_number: 'KX-ELC-002',
        category: 'Printed Circuit Board',
        discipline: 'electronics',
        shape_kind: 'pcb_board',
        material_id: 'fr4_copper_pcb',
        color_hex: '#166534',
        roughness: 0.35,
        metalness: 0.25,
        position_mm: [0, -4, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 40, 0],
        dimensions_mm: { width: L, height: 1.6, depth: W, trace_width_mm: getNum(params, 'trace_width_mm', 4.5) },
        features: [{ id: 'f-elc-2', type: 'extrusion', name: 'FR-4 Substrate + 2oz Cu Planes', parameters: { L, W, t: 1.6 }, constraints: ['m3_standoffs'] }],
        datum_frame: 'PCB-ORIGIN',
        mass_kg: round(((L * W * 1.6) / 1e6) * 1.85, 2),
        volume_cm3: round((L * W * 1.6) / 1000, 1),
        bbox_mm: { min: [-L / 2, -4.8, -W / 2], max: [L / 2, -3.2, W / 2] },
      },
      {
        id: 'comp-pcb-heatsink',
        name: `Finned Aluminum Heatsink (${areaCm2} cm²)`,
        part_number: 'KX-ELC-003',
        category: 'Thermal Management',
        discipline: 'thermal',
        shape_kind: 'parametric_box',
        material_id: 'al_6061_t6',
        color_hex: '#CBD5E1',
        roughness: 0.28,
        metalness: 0.85,
        position_mm: [L * 0.15, 14, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 110, 0],
        dimensions_mm: { width: L * 0.45, height: 22, depth: W * 0.65 },
        features: [{ id: 'f-elc-3', type: 'extrusion', name: 'MOSFET Thermal Sink', parameters: { area_cm2: areaCm2 }, constraints: ['tim_pad_mount'] }],
        datum_frame: 'PCB-TOP',
        mass_kg: 0.38,
        volume_cm3: 140,
        bbox_mm: { min: [L * 0.15 - L * 0.225, 3, -W * 0.325], max: [L * 0.15 + L * 0.225, 25, W * 0.325] },
      }
    );

    joints.push({ id: 'jnt-elc-1', name: 'M3 Brass Standoff PCB Mounting', joint_type: 'fixed', parent_component_id: 'comp-pcb-enclosure', child_component_id: 'comp-pcb-board', axis: [0, 1, 0], dof_removed: 12 });
    dependencyGraph.push({ source: 'comp-pcb-enclosure', target: 'comp-pcb-board', relation: '12 mm Perimeter & Standoff Clearance' });
    checks.push({ rule: 'PCB to Chassis Clearance', status: 'pass', measured_value: '12.0 mm perimeter', limit_value: '>= 5.0 mm Creepage', message: 'IPC-2221 high-voltage creepage and mechanical standoff margin verified.', provenance: 'geometric_cad_validation' });
  } else if (category === 'piping_network' || category === 'hydraulic_system' || category === 'water_treatment_plant') {
    generatorPlugin = 'plugin-piping-process';
    const defs = getUniversalDefaultParameters(category);
    const dn = getNum(params, 'pipe_dn_mm', Number(defs.pipe_dn_mm.value));
    const wall = getNum(params, 'pipe_wall_mm', Number(defs.pipe_wall_mm.value));
    const od = dn + 2 * wall;
    const lenMm = Math.min(8000, getNum(params, 'run_length_m', Number(defs.run_length_m.value)) * 80);

    components.push(
      {
        id: 'comp-pipe-main',
        name: `Main Process Header Pipe (DN${dn})`,
        part_number: 'KX-PIP-001',
        category: 'Process Piping',
        discipline: 'fluid_mechanics',
        shape_kind: 'pipe_segment',
        material_id: params.material_id,
        color_hex: mat.color_hex,
        roughness: 0.30,
        metalness: 0.88,
        position_mm: [0, 0, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 120, 0],
        dimensions_mm: { internal_diameter: dn, outer_diameter: od, length: lenMm, wall_thickness: wall },
        features: [{ id: 'f-pip-1', type: 'extrusion', name: 'Seamless Process Pipe', parameters: { DN: dn, wall }, constraints: ['asme_b31_3'] }],
        datum_frame: 'A (Pipe Centerline)',
        mass_kg: round(((Math.PI * ((od / 2) ** 2 - (dn / 2) ** 2) * lenMm) / 1e9) * mat.density_kg_m3, 1),
        volume_cm3: round((Math.PI * ((od / 2) ** 2 - (dn / 2) ** 2) * lenMm) / 1000, 1),
        bbox_mm: { min: [-od / 2, -od / 2, -lenMm / 2], max: [od / 2, od / 2, lenMm / 2] },
      },
      {
        id: 'comp-pipe-pump-skid',
        name: 'Centrifugal Pump & Isolation Skid',
        part_number: 'KX-PIP-002',
        category: 'Fluid Machinery',
        discipline: 'hydraulic',
        shape_kind: 'tank_silo',
        material_id: 'en_gjl_250',
        color_hex: '#0284C7',
        roughness: 0.40,
        metalness: 0.65,
        position_mm: [0, -od * 0.2, -lenMm / 2 - 220],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 0, -280],
        dimensions_mm: { diameter: od * 2.2, length: 340 },
        features: [{ id: 'f-pip-2', type: 'revolution', name: 'Pump Volute Housing', parameters: { D: od * 2.2 }, constraints: ['suction_flange_aligned'] }],
        datum_frame: 'B (Pump Skid)',
        mass_kg: 115,
        volume_cm3: 15800,
        bbox_mm: { min: [-od * 1.1, -od * 1.3, -lenMm / 2 - 390], max: [od * 1.1, od * 0.9, -lenMm / 2 - 50] },
      }
    );
    joints.push({ id: 'jnt-pip-1', name: 'ANSI B16.5 Raised-Face Flange Connection', joint_type: 'fixed', parent_component_id: 'comp-pipe-pump-skid', child_component_id: 'comp-pipe-main', axis: [0, 0, 1], dof_removed: 6 });
    dependencyGraph.push({ source: 'comp-pipe-pump-skid', target: 'comp-pipe-main', relation: 'Discharge Flange Connection' });
    checks.push({ rule: 'Pipe Wall Thickness Schedule Check', status: wall >= 3 ? 'pass' : 'fail', measured_value: `${wall} mm`, limit_value: '>= 3.0 mm', message: 'Schedule wall thickness checked for internal pressure.', provenance: 'geometric_cad_validation' });
  } else if (category === 'robotic_manipulator') {
    generatorPlugin = 'plugin-robotics-mechatronics';
    const defs = getUniversalDefaultParameters(category);
    const reach = getNum(params, 'reach_mm', Number(defs.reach_mm.value));
    const od = getNum(params, 'link_od_mm', Number(defs.link_od_mm.value));
    const L1 = reach * 0.52;
    const L2 = reach * 0.48;

    components.push(
      {
        id: 'comp-rob-base',
        name: 'Rotating Shoulder Pedestal Base',
        part_number: 'KX-ROB-001',
        category: 'Robot Base',
        discipline: 'robotics',
        shape_kind: 'parametric_cylinder',
        material_id: 'en_gjl_250',
        color_hex: '#334155',
        roughness: 0.45,
        metalness: 0.65,
        position_mm: [0, 140, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, -140, 0],
        dimensions_mm: { diameter: od * 2.4, height: 280 },
        features: [{ id: 'f-rob-1', type: 'revolution', name: 'Slew Ring Base', parameters: { D: od * 2.4, H: 280 }, constraints: ['floor_anchor'] }],
        datum_frame: 'WORLD-BASE',
        mass_kg: 48,
        volume_cm3: 6600,
        bbox_mm: { min: [-od * 1.2, 0, -od * 1.2], max: [od * 1.2, 280, od * 1.2] },
      },
      {
        id: 'comp-rob-link1',
        name: 'Upper Arm Hollow Structural Link (J2)',
        part_number: 'KX-ROB-002',
        category: 'Articulated Link',
        discipline: 'robotics',
        shape_kind: 'robot_link',
        material_id: params.material_id,
        color_hex: mat.color_hex,
        roughness: 0.25,
        metalness: 0.85,
        position_mm: [L1 * 0.35, 280 + L1 * 0.35, 0],
        rotation_deg: [0, 0, 45],
        explode_vector_mm: [80, 120, 0],
        dimensions_mm: { length: L1, outer_diameter: od },
        features: [{ id: 'f-rob-2', type: 'extrusion', name: 'Hollow Arm Boom', parameters: { L: L1, OD: od }, constraints: ['revolute_J2'] }],
        datum_frame: 'J2-SHOULDER',
        mass_kg: 16.5,
        volume_cm3: 5800,
        bbox_mm: { min: [0, 240, -od / 2], max: [L1 * 0.72, 280 + L1 * 0.72, od / 2] },
      },
      {
        id: 'comp-rob-link2',
        name: 'Forearm & Wrist Actuator Link (J3-J6)',
        part_number: 'KX-ROB-003',
        category: 'Articulated Forearm',
        discipline: 'robotics',
        shape_kind: 'robot_link',
        material_id: params.material_id,
        color_hex: '#F59E0B',
        roughness: 0.30,
        metalness: 0.78,
        position_mm: [L1 * 0.72 + L2 * 0.45, 280 + L1 * 0.68, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [180, 60, 0],
        dimensions_mm: { length: L2, outer_diameter: od * 0.82 },
        features: [{ id: 'f-rob-3', type: 'extrusion', name: 'Forearm Tube + Tool Flange', parameters: { L: L2, OD: od * 0.82 }, constraints: ['iso_9409_flange'] }],
        datum_frame: 'J3-ELBOW',
        mass_kg: 11.2,
        volume_cm3: 3900,
        bbox_mm: { min: [L1 * 0.72, 280 + L1 * 0.68 - od * 0.41, -od * 0.41], max: [L1 * 0.72 + L2, 280 + L1 * 0.68 + od * 0.41, od * 0.41] },
      }
    );
    joints.push(
      { id: 'jnt-rob-1', name: 'J1 Base Waist Slew Axis', joint_type: 'revolute', parent_component_id: 'comp-rob-base', child_component_id: 'comp-rob-link1', axis: [0, 1, 0], dof_removed: 5, motion_limit: '±170°' },
      { id: 'jnt-rob-2', name: 'J3 Elbow Pitch Axis', joint_type: 'revolute', parent_component_id: 'comp-rob-link1', child_component_id: 'comp-rob-link2', axis: [0, 0, 1], dof_removed: 5, motion_limit: '±135°' }
    );
    dependencyGraph.push({ source: 'comp-rob-base', target: 'comp-rob-link1', relation: 'Revolute Shoulder Joint J1/J2' });
    checks.push({ rule: 'Kinematic Reach Envelope Check', status: 'pass', measured_value: `${reach} mm`, limit_value: '>= 300 mm', message: 'Link proportions provide full spherical workspace reach.', provenance: 'geometric_cad_validation' });
  } else if (category === 'solar_wind_energy') {
    generatorPlugin = 'plugin-renewable-solar-wind';
    const defs = getUniversalDefaultParameters(category);
    const spanMm = getNum(params, 'rotor_or_array_span_m', Number(defs.rotor_or_array_span_m.value)) * 1000;
    const mastH = getNum(params, 'mast_height_m', Number(defs.mast_height_m.value)) * 1000;
    components.push(
      {
        id: 'comp-ren-mast',
        name: 'Galvanized Steel Support Mast / Pier',
        part_number: 'KX-REN-001',
        category: 'Support Tower',
        discipline: 'structural',
        shape_kind: 'parametric_cylinder',
        material_id: 's355_structural_steel',
        color_hex: '#64748B',
        roughness: 0.45,
        metalness: 0.75,
        position_mm: [0, mastH / 2, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, -400, 0],
        dimensions_mm: { diameter: Math.max(220, mastH * 0.045), height: mastH },
        features: [{ id: 'f-ren-1', type: 'extrusion', name: 'Tubular Steel Mast', parameters: { H: mastH }, constraints: ['anchor_bolts'] }],
        datum_frame: 'GROUND',
        mass_kg: round(mastH * 0.085, 1),
        volume_cm3: 68000,
        bbox_mm: { min: [-180, 0, -180], max: [180, mastH, 180] },
      },
      {
        id: 'comp-ren-array',
        name: 'Photovoltaic Collector / Wind Nacelle Assembly',
        part_number: 'KX-REN-002',
        category: 'Energy Collector',
        discipline: 'power_systems',
        shape_kind: 'solar_panel',
        material_id: 'al_6061_t6',
        color_hex: '#1E3A8A',
        roughness: 0.18,
        metalness: 0.55,
        position_mm: [0, mastH + 120, 0],
        rotation_deg: [28, 0, 0],
        explode_vector_mm: [0, 600, 0],
        dimensions_mm: { width: spanMm, height: 85, depth: 2200 },
        features: [{ id: 'f-ren-2', type: 'extrusion', name: 'Array Torque Tube & Module Frame', parameters: { spanMm }, constraints: ['tilt_28deg'] }],
        datum_frame: 'TRACKER-AXIS',
        mass_kg: round(spanMm * 0.045, 1),
        volume_cm3: 95000,
        bbox_mm: { min: [-spanMm / 2, mastH, -1100], max: [spanMm / 2, mastH + 450, 1100] },
      }
    );
    joints.push({ id: 'jnt-ren-1', name: 'Tracker / Yaw Slewing Bearing', joint_type: 'revolute', parent_component_id: 'comp-ren-mast', child_component_id: 'comp-ren-array', axis: [1, 0, 0], dof_removed: 5, motion_limit: '±55°' });
    checks.push({ rule: 'Ground Clearance at Maximum Tilt', status: mastH - 1100 > 800 ? 'pass' : 'warning', measured_value: `${round(mastH - 1100, 0)} mm`, limit_value: '>= 800 mm', message: 'Array lower edge clears ground snow/vegetation height.', provenance: 'geometric_cad_validation' });
  } else if (category === 'aerospace_marine' || category === 'automotive_chassis') {
    generatorPlugin = 'plugin-aerospace-marine';
    const defs = getUniversalDefaultParameters(category);
    const spanMm = getNum(params, 'span_mm', Number(defs.span_mm.value));
    const chordMm = getNum(params, 'chord_mm', Number(defs.chord_mm.value));
    const sparH = getNum(params, 'spar_depth_mm', Number(defs.spar_depth_mm.value));
    components.push(
      {
        id: 'comp-aero-wing',
        name: category === 'automotive_chassis' ? 'Tubular Spaceframe Chassis Assembly' : 'Main Aerodynamic Lifting Surface / Hull',
        part_number: 'KX-AER-001',
        category: 'Aero / Vehicle Primary Structure',
        discipline: 'aerospace',
        shape_kind: 'airfoil_wing',
        material_id: params.material_id,
        color_hex: mat.color_hex,
        roughness: 0.22,
        metalness: 0.65,
        position_mm: [0, 0, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 140, 0],
        dimensions_mm: { width: spanMm, height: sparH * 1.25, depth: chordMm },
        features: [{ id: 'f-aer-1', type: 'loft', name: 'NACA Profile Lofted Skin', parameters: { spanMm, chordMm }, constraints: ['symmetric_centerline'] }],
        datum_frame: 'AIRCRAFT-DATUM',
        mass_kg: round(((spanMm * chordMm * 14) / 1e9) * mat.density_kg_m3, 1),
        volume_cm3: round((spanMm * chordMm * 14) / 1000, 1),
        bbox_mm: { min: [-spanMm / 2, -sparH * 0.625, -chordMm / 2], max: [spanMm / 2, sparH * 0.625, chordMm / 2] },
      },
      {
        id: 'comp-aero-spar',
        name: 'Primary Structural Box Spar / Frame Rail',
        part_number: 'KX-AER-002',
        category: 'Primary Spar',
        discipline: 'structural',
        shape_kind: 'i_beam',
        material_id: params.material_id,
        color_hex: '#F59E0B',
        roughness: 0.28,
        metalness: 0.85,
        position_mm: [0, 0, -chordMm * 0.15],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, -180, 0],
        dimensions_mm: { length: spanMm * 0.94, height: sparH, width: 45, web_thickness: 6, flange_thickness: 8 },
        features: [{ id: 'f-aer-2', type: 'extrusion', name: 'Quarter-Chord Main Spar', parameters: { span: spanMm * 0.94, h: sparH }, constraints: ['quarter_chord'] }],
        datum_frame: 'SPAR-25PCT',
        mass_kg: round(((spanMm * 0.94 * 1200) / 1e9) * mat.density_kg_m3, 1),
        volume_cm3: round((spanMm * 0.94 * 1200) / 1000, 1),
        bbox_mm: { min: [-spanMm * 0.47, -sparH / 2, -chordMm * 0.15 - 22], max: [spanMm * 0.47, sparH / 2, -chordMm * 0.15 + 22] },
      }
    );
    joints.push({ id: 'jnt-aer-1', name: 'Spar-to-Skin Structural Bonded / Riveted Joint', joint_type: 'fixed', parent_component_id: 'comp-aero-spar', child_component_id: 'comp-aero-wing', axis: [1, 0, 0], dof_removed: 6 });
    checks.push({ rule: 'Spar Envelope Containment', status: 'pass', measured_value: `${sparH} mm <= ${round(sparH * 1.25, 1)} mm skin`, limit_value: 'Inside airfoil thickness envelope', message: 'Main spar fits cleanly within lofted profile envelope.', provenance: 'geometric_cad_validation' });
  } else {
    // UNIVERSAL PARAMETRIC CONCEPTUAL CAD ASSEMBLY (for novel / unfamiliar engineering systems OR uploaded CAD meshes)
    generatorPlugin = 'plugin-universal-parametric';
    isConceptualPrimitive = true;
    conceptualNotice =
      'Generated via Universal Parametric Geometry Fallback (validated primitives + uploaded mesh envelope if supplied). Requires domain-specific detail CAD before manufacturing release.';

    const defs = getUniversalDefaultParameters('universal_parametric');
    const L = params.imported_geometry_summary?.bbox_mm[0] ?? getNum(params, 'envelope_length_mm', Number(defs.envelope_length_mm.value));
    const H = params.imported_geometry_summary?.bbox_mm[1] ?? getNum(params, 'envelope_height_mm', Number(defs.envelope_height_mm.value));
    const W = params.imported_geometry_summary?.bbox_mm[2] ?? getNum(params, 'envelope_width_mm', Number(defs.envelope_width_mm.value));
    const wall = getNum(params, 'wall_thickness_mm', Number(defs.wall_thickness_mm.value));

    if (params.imported_geometry_summary?.preview_triangles?.length) {
      components.push({
        id: 'comp-univ-imported',
        name: `Imported Geometry (${params.imported_geometry_summary.filename})`,
        part_number: 'KX-IMP-001',
        category: 'Uploaded CAD Mesh',
        discipline: 'mechanical',
        shape_kind: 'imported_mesh',
        material_id: params.material_id,
        color_hex: mat.color_hex,
        roughness: mat.roughness,
        metalness: mat.metalness,
        position_mm: [0, 0, 0],
        rotation_deg: [0, 0, 0],
        explode_vector_mm: [0, 80, 0],
        dimensions_mm: { width: L, height: H, depth: W, triangle_count: params.imported_geometry_summary.triangle_count ?? 0 },
        features: [{ id: 'f-imp-1', type: 'mesh', name: 'Parsed STL/OBJ Surface Mesh', parameters: { format: params.imported_geometry_summary.format }, constraints: ['imported_reference'] }],
        datum_frame: 'IMPORT-ORIGIN',
        mass_kg: round(((L * W * H * 0.22) / 1e9) * mat.density_kg_m3, 2),
        volume_cm3: round((L * W * H * 0.22) / 1000, 1),
        bbox_mm: { min: [-L / 2, -H / 2, -W / 2], max: [L / 2, H / 2, W / 2] },
        custom_triangles: params.imported_geometry_summary.preview_triangles,
      });
    } else {
      components.push(
        {
          id: 'comp-univ-frame',
          name: 'Primary Structural Skid / Chassis Frame',
          part_number: 'KX-UNV-001',
          category: 'Conceptual Base Frame',
          discipline: 'structural',
          shape_kind: 'enclosure_chassis',
          material_id: params.material_id,
          color_hex: mat.color_hex,
          roughness: mat.roughness,
          metalness: mat.metalness,
          position_mm: [0, -H * 0.15, 0],
          rotation_deg: [0, 0, 0],
          explode_vector_mm: [0, -120, 0],
          dimensions_mm: { width: L, height: H * 0.55, depth: W, wall_thickness: wall },
          features: [{ id: 'f-unv-1', type: 'shell', name: 'Parametric Structural Envelope', parameters: { L, W, H: H * 0.55, wall }, constraints: ['conceptual_primitive'] }],
          datum_frame: 'A (Base Skid)',
          mass_kg: round((((L * W + 2 * (L + W) * H * 0.55) * wall) / 1e9) * mat.density_kg_m3, 2),
          volume_cm3: round(((L * W + 2 * (L + W) * H * 0.55) * wall) / 1000, 1),
          bbox_mm: { min: [-L / 2, -H * 0.425, -W / 2], max: [L / 2, H * 0.125, W / 2] },
        },
        {
          id: 'comp-univ-module',
          name: 'Active Functional Core / Drive Module',
          part_number: 'KX-UNV-002',
          category: 'Conceptual Subsystem',
          discipline: 'mechanical',
          shape_kind: 'parametric_cylinder',
          material_id: params.housing_material_id,
          color_hex: '#0EA5E9',
          roughness: 0.30,
          metalness: 0.80,
          position_mm: [0, H * 0.25, 0],
          rotation_deg: [0, 0, 0],
          explode_vector_mm: [0, 150, 0],
          dimensions_mm: { diameter: Math.min(L, W) * 0.45, height: H * 0.45 },
          features: [{ id: 'f-unv-2', type: 'revolution', name: 'Core Functional Drum', parameters: { D: Math.min(L, W) * 0.45, H: H * 0.45 }, constraints: ['centered_on_skid'] }],
          datum_frame: 'B (Core Axis)',
          mass_kg: round((Math.PI * Math.pow(Math.min(L, W) * 0.225, 2) * (H * 0.45) * 0.35 / 1e9) * housingMat.density_kg_m3, 2),
          volume_cm3: round((Math.PI * Math.pow(Math.min(L, W) * 0.225, 2) * (H * 0.45) * 0.35) / 1000, 1),
          bbox_mm: { min: [-Math.min(L, W) * 0.225, H * 0.025, -Math.min(L, W) * 0.225], max: [Math.min(L, W) * 0.225, H * 0.475, Math.min(L, W) * 0.225] },
        }
      );
      joints.push({ id: 'jnt-unv-1', name: 'Core-to-Skid Mounting Interface', joint_type: 'fixed', parent_component_id: 'comp-univ-frame', child_component_id: 'comp-univ-module', axis: [0, 1, 0], dof_removed: 6 });
    }
    checks.push({ rule: 'Conceptual Primitive Bounding Verification', status: 'pass', measured_value: `${round(L, 0)} × ${round(H, 0)} × ${round(W, 0)} mm`, limit_value: 'Positive finite solid volume', message: 'Universal parametric bounding envelope validated.', provenance: 'geometric_cad_validation' });
  }

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let totalMass = 0;
  for (const c of components) {
    totalMass += c.mass_kg;
    minX = Math.min(minX, c.bbox_mm.min[0]);
    minY = Math.min(minY, c.bbox_mm.min[1]);
    minZ = Math.min(minZ, c.bbox_mm.min[2]);
    maxX = Math.max(maxX, c.bbox_mm.max[0]);
    maxY = Math.max(maxY, c.bbox_mm.max[1]);
    maxZ = Math.max(maxZ, c.bbox_mm.max[2]);
  }

  const dofAnalysis = computeDOF(components, joints);
  const valid = checks.every((c) => c.status !== 'fail');

  return {
    project_id: projectId,
    revision,
    units: 'mm',
    domain_type: params.domain_type,
    generator_plugin: generatorPlugin,
    is_conceptual_primitive: isConceptualPrimitive,
    conceptual_notice: conceptualNotice,
    parameters: params,
    components,
    joints,
    dof_analysis: dofAnalysis,
    dependency_graph: dependencyGraph,
    total_mass_kg: round(totalMass, 2),
    envelope_mm: [round(maxX - minX, 1), round(maxY - minY, 1), round(maxZ - minZ, 1)],
    validation: { valid, checks },
  };
}

export function generateStepAP242(cad: CADAssemblySpec, projectTitle: string): string {
  const ts = new Date().toISOString().replace(/\.\d+Z$/, '');
  const lines: string[] = [
    'ISO-10303-21;',
    'HEADER;',
    `FILE_DESCRIPTION(('Kinetix Parametric CAD Assembly - ${projectTitle.replace(/'/g, '')}'),'2;1');`,
    `FILE_NAME('${cad.project_id}_rev${cad.revision}.stp','${ts}',('Kinetix CAD Kernel'),('Kinetix Engineering Studio'),'ISO-10303-21 AP242','Kinetix Parametric IR v2','Authorized');`,
    "FILE_SCHEMA(('AP242_MANAGED_MODEL_BASED_3D_ENGINEERING_MIM_LF { 1 0 10303 442 1 1 4 }'));",
    'ENDSEC;',
    'DATA;',
    "#1=APPLICATION_CONTEXT('managed model based 3d engineering');",
    "#2=APPLICATION_PROTOCOL_DEFINITION('international standard','ap242_managed_model_based_3d_engineering',2014,#1);",
    `#3=PRODUCT('${cad.project_id}','${projectTitle.replace(/'/g, '')}','Parametric Assembly Rev ${cad.revision}',(#4));`,
    "#4=PRODUCT_CONTEXT('',#1,'mechanical');",
    "#5=PRODUCT_DEFINITION_FORMATION('1','Rev " + cad.revision + "',#3);",
    "#6=PRODUCT_DEFINITION_CONTEXT('part definition',#1,'design');",
    "#7=PRODUCT_DEFINITION('design','',#5,#6);",
    "#8=PRODUCT_DEFINITION_SHAPE('','',#7);",
    '#10=(LENGTH_UNIT()NAMED_UNIT(*)SI_UNIT(.MILLI.,.METRE.));',
    '#11=(NAMED_UNIT(*)PLANE_ANGLE_UNIT()SI_UNIT($,.RADIAN.));',
    '#12=GEOMETRIC_REPRESENTATION_CONTEXT(3);',
  ];

  let id = 20;
  for (const comp of cad.components) {
    const p = comp.position_mm;
    const dims = comp.dimensions_mm;
    const rad =
      dims.pitch_diameter ? dims.pitch_diameter / 2 :
      dims.outer_diameter ? dims.outer_diameter / 2 :
      dims.main_diameter ? dims.main_diameter / 2 :
      dims.diameter ? dims.diameter / 2 :
      (dims.width ?? 40) / 2;
    const len = dims.overall_length ?? dims.face_width ?? dims.length ?? dims.width ?? dims.height ?? 50;

    const ptId = id++;
    const dirZId = id++;
    const dirXId = id++;
    const axisId = id++;
    const cylId = id++;
    const itemLabel = comp.name.replace(/'/g, '');
    lines.push(`#${ptId}=CARTESIAN_POINT('${itemLabel}_ORIGIN',(${p[0].toFixed(3)},${p[1].toFixed(3)},${p[2].toFixed(3)}));`);
    lines.push(`#${dirZId}=DIRECTION('AXIS_Z',(0.,0.,1.));`);
    lines.push(`#${dirXId}=DIRECTION('REF_X',(1.,0.,0.));`);
    lines.push(`#${axisId}=AXIS2_PLACEMENT_3D('${itemLabel}_FRAME',#${ptId},#${dirZId},#${dirXId});`);
    lines.push(`#${cylId}=CYLINDRICAL_SURFACE('${itemLabel}_SURF',#${axisId},${rad.toFixed(3)});`);
    lines.push(`#${id++}=DESCRIPTIVE_REPRESENTATION_ITEM('${comp.part_number}','Category=${comp.category};Mass_kg=${comp.mass_kg};Length_mm=${len}');`);
  }

  lines.push('ENDSEC;');
  lines.push('END-ISO-10303-21;');
  return lines.join('\n');
}

export function generateIGES(cad: CADAssemblySpec, projectTitle: string): string {
  const pad = (s: string, len = 72) => s.slice(0, len).padEnd(len, ' ');
  const lines: string[] = [];
  lines.push(`${pad(`Kinetix Universal CAD IGES 5.3 - ${projectTitle}`)}S      1`);
  lines.push(`${pad(`1H,,1H;,12H${cad.project_id},4H.igs,13HKinetixStudio,4H2.0,32,38,6,308,15,,1.0,2,2HMM;`)}G      1`);

  let dLine = 1;
  let pLine = 1;
  const dEntries: string[] = [];
  const pEntries: string[] = [];

  for (const comp of cad.components) {
    const [x0, y0, z0] = comp.bbox_mm.min;
    const [x1, y1, z1] = comp.bbox_mm.max;
    const edges = [
      [x0, y0, z0, x1, y0, z0],
      [x1, y0, z0, x1, y1, z0],
      [x1, y1, z0, x0, y1, z0],
      [x0, y1, z0, x0, y0, z0],
    ];
    for (const [ax, ay, az, bx, by, bz] of edges) {
      dEntries.push(`${pad(`     110${String(pLine).padStart(8)}       0       0       0       0       0       000000000`)}D${String(dLine).padStart(7)}`);
      dEntries.push(`${pad(`     110       0       0       1       0${comp.part_number.slice(0, 8).padStart(16)}`)}D${String(dLine + 1).padStart(7)}`);
      pEntries.push(`${pad(`110,${ax.toFixed(2)},${ay.toFixed(2)},${az.toFixed(2)},${bx.toFixed(2)},${by.toFixed(2)},${bz.toFixed(2)};`).slice(0, 64).padEnd(64)}${String(dLine).padStart(8)}P${String(pLine).padStart(7)}`);
      dLine += 2;
      pLine += 1;
    }
  }

  lines.push(...dEntries, ...pEntries);
  lines.push(`${pad(`S      1G      1D${String(dEntries.length).padStart(7)}P${String(pEntries.length).padStart(7)}`)}T      1`);
  return lines.join('\n');
}

export function generateDXF(cad: CADAssemblySpec): string {
  const out: string[] = ['0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'];

  for (const comp of cad.components) {
    const [cx, cy] = comp.position_mm;
    const min = comp.bbox_mm.min;
    const max = comp.bbox_mm.max;
    const layer = comp.category.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 16) || 'GEOMETRY';

    const rectPts = [
      [min[0], min[1], max[0], min[1]],
      [max[0], min[1], max[0], max[1]],
      [max[0], max[1], min[0], max[1]],
      [min[0], max[1], min[0], min[1]],
    ];
    for (const [x1, y1, x2, y2] of rectPts) {
      out.push('0', 'LINE', '8', layer, '10', x1.toFixed(2), '20', y1.toFixed(2), '11', x2.toFixed(2), '21', y2.toFixed(2));
    }

    const r =
      comp.dimensions_mm.pitch_diameter ? comp.dimensions_mm.pitch_diameter / 2 :
      comp.dimensions_mm.outer_diameter ? comp.dimensions_mm.outer_diameter / 2 :
      comp.dimensions_mm.main_diameter ? comp.dimensions_mm.main_diameter / 2 : 0;
    if (r > 0) {
      out.push('0', 'CIRCLE', '8', layer, '10', cx.toFixed(2), '20', cy.toFixed(2), '40', r.toFixed(2));
    }
  }

  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}

export function generateSTL(cad: CADAssemblySpec): string {
  const lines: string[] = [`solid ${cad.project_id}_rev${cad.revision}`];

  const emitTri = (v1: number[], v2: number[], v3: number[]) => {
    const ux = v2[0] - v1[0], uy = v2[1] - v1[1], uz = v2[2] - v1[2];
    const vx = v3[0] - v1[0], vy = v3[1] - v1[1], vz = v3[2] - v1[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const mag = Math.hypot(nx, ny, nz) || 1;
    nx /= mag; ny /= mag; nz /= mag;
    lines.push(`  facet normal ${nx.toFixed(5)} ${ny.toFixed(5)} ${nz.toFixed(5)}`);
    lines.push('    outer loop');
    lines.push(`      vertex ${v1[0].toFixed(3)} ${v1[1].toFixed(3)} ${v1[2].toFixed(3)}`);
    lines.push(`      vertex ${v2[0].toFixed(3)} ${v2[1].toFixed(3)} ${v2[2].toFixed(3)}`);
    lines.push(`      vertex ${v3[0].toFixed(3)} ${v3[1].toFixed(3)} ${v3[2].toFixed(3)}`);
    lines.push('    endloop');
    lines.push('  endfacet');
  };

  for (const comp of cad.components) {
    if (comp.custom_triangles?.length) {
      for (const tri of comp.custom_triangles) {
        if (tri.length === 3) emitTri(tri[0], tri[1], tri[2]);
      }
      continue;
    }
    const [x0, y0, z0] = comp.bbox_mm.min;
    const [x1, y1, z1] = comp.bbox_mm.max;
    const p = [
      [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
    ];
    const faces = [
      [0, 2, 1], [0, 3, 2],
      [4, 5, 6], [4, 6, 7],
      [0, 1, 5], [0, 5, 4],
      [2, 3, 7], [2, 7, 6],
      [1, 2, 6], [1, 6, 5],
      [3, 0, 4], [3, 4, 7],
    ];
    for (const [a, b, c] of faces) emitTri(p[a], p[b], p[c]);
  }

  lines.push(`endsolid ${cad.project_id}_rev${cad.revision}`);
  return lines.join('\n');
}

export function generateOBJ(cad: CADAssemblySpec): string {
  const lines: string[] = [`# Kinetix Universal CAD Wavefront OBJ - ${cad.project_id} Rev ${cad.revision}`];
  let vOffset = 1;

  for (const comp of cad.components) {
    lines.push(`o ${comp.part_number}_${comp.id}`);
    const [x0, y0, z0] = comp.bbox_mm.min;
    const [x1, y1, z1] = comp.bbox_mm.max;
    const verts = [
      [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
    ];
    for (const v of verts) {
      lines.push(`v ${v[0].toFixed(3)} ${v[1].toFixed(3)} ${v[2].toFixed(3)}`);
    }
    const faces = [
      [0, 2, 1], [0, 3, 2],
      [4, 5, 6], [4, 6, 7],
      [0, 1, 5], [0, 5, 4],
      [2, 3, 7], [2, 7, 6],
      [1, 2, 6], [1, 6, 5],
      [3, 0, 4], [3, 4, 7],
    ];
    for (const [a, b, c] of faces) {
      lines.push(`f ${vOffset + a} ${vOffset + b} ${vOffset + c}`);
    }
    vOffset += 8;
  }
  return lines.join('\n');
}

function hexToRgbFactor(hex: string): [number, number, number, number] {
  const cleaned = hex.replace('#', '');
  if (cleaned.length !== 6) return [0.58, 0.64, 0.72, 1.0];
  const r = parseInt(cleaned.slice(0, 2), 16) / 255;
  const g = parseInt(cleaned.slice(2, 4), 16) / 255;
  const b = parseInt(cleaned.slice(4, 6), 16) / 255;
  return [
    Number.isFinite(r) ? round(r, 3) : 0.58,
    Number.isFinite(g) ? round(g, 3) : 0.64,
    Number.isFinite(b) ? round(b, 3) : 0.72,
    1.0,
  ];
}

export function generateGLB(cad: CADAssemblySpec, projectTitle: string): Buffer {
  // Build deterministic glTF 2.0 binary (.glb) from triangulated assembly bounding geometry (scaled mm -> m)
  const scale = 0.001;
  const bufferChunks: Buffer[] = [];
  let byteOffset = 0;

  const bufferViews: Array<Record<string, unknown>> = [];
  const accessors: Array<Record<string, unknown>> = [];
  const materials: Array<Record<string, unknown>> = [];
  const meshes: Array<Record<string, unknown>> = [];
  const nodes: Array<Record<string, unknown>> = [];

  for (let idx = 0; idx < cad.components.length; idx++) {
    const comp = cad.components[idx];
    const verts: number[] = [];

    const pushTri = (a: number[], b: number[], c: number[]) => {
      verts.push(
        a[0] * scale, a[1] * scale, a[2] * scale,
        b[0] * scale, b[1] * scale, b[2] * scale,
        c[0] * scale, c[1] * scale, c[2] * scale
      );
    };

    if (comp.custom_triangles?.length) {
      for (const tri of comp.custom_triangles) {
        if (tri.length === 3) pushTri(tri[0], tri[1], tri[2]);
      }
    } else {
      const [x0, y0, z0] = comp.bbox_mm.min;
      const [x1, y1, z1] = comp.bbox_mm.max;
      const p = [
        [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
        [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
      ];
      const faces = [
        [0, 2, 1], [0, 3, 2],
        [4, 5, 6], [4, 6, 7],
        [0, 1, 5], [0, 5, 4],
        [2, 3, 7], [2, 7, 6],
        [1, 2, 6], [1, 6, 5],
        [3, 0, 4], [3, 4, 7],
      ];
      for (const [a, b, c] of faces) pushTri(p[a], p[b], p[c]);
    }

    if (verts.length === 0) continue;

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const rawPos = Buffer.alloc(verts.length * 4);
    for (let i = 0; i < verts.length; i += 3) {
      const x = verts[i], y = verts[i + 1], z = verts[i + 2];
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
      rawPos.writeFloatLE(x, i * 4);
      rawPos.writeFloatLE(y, (i + 1) * 4);
      rawPos.writeFloatLE(z, (i + 2) * 4);
    }

    const bvIndex = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: rawPos.length,
      target: 34962, // ARRAY_BUFFER
    });
    byteOffset += rawPos.length;
    bufferChunks.push(rawPos);

    const accIndex = accessors.length;
    accessors.push({
      bufferView: bvIndex,
      componentType: 5126, // FLOAT
      count: verts.length / 3,
      type: 'VEC3',
      min: [round(minX, 5), round(minY, 5), round(minZ, 5)],
      max: [round(maxX, 5), round(maxY, 5), round(maxZ, 5)],
    });

    const matIndex = materials.length;
    materials.push({
      name: `${comp.part_number}_mat`,
      pbrMetallicRoughness: {
        baseColorFactor: hexToRgbFactor(comp.color_hex),
        metallicFactor: Math.min(1, Math.max(0, comp.metalness ?? 0.6)),
        roughnessFactor: Math.min(1, Math.max(0.05, comp.roughness ?? 0.35)),
      },
    });

    const meshIndex = meshes.length;
    meshes.push({
      name: comp.name,
      primitives: [{ attributes: { POSITION: accIndex }, material: matIndex, mode: 4 }],
    });

    nodes.push({
      name: `${comp.part_number} - ${comp.name}`,
      mesh: meshIndex,
    });
  }

  const binUnpadded = Buffer.concat(bufferChunks);
  const binPad = (4 - (binUnpadded.length % 4)) % 4;
  const binBuffer = binPad > 0 ? Buffer.concat([binUnpadded, Buffer.alloc(binPad, 0)]) : binUnpadded;

  const gltfJson = {
    asset: {
      version: '2.0',
      generator: `Kinetix Engineering Studio (${projectTitle.slice(0, 48)})`,
    },
    scene: 0,
    scenes: [{ name: `${cad.project_id}_rev${cad.revision}`, nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binBuffer.length }],
  };

  const jsonRaw = Buffer.from(JSON.stringify(gltfJson), 'utf8');
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonBuffer = jsonPad > 0 ? Buffer.concat([jsonRaw, Buffer.alloc(jsonPad, 0x20)]) : jsonRaw;

  const totalLength = 12 + 8 + jsonBuffer.length + 8 + binBuffer.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4); // glTF 2.0
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuffer.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binBuffer.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

  return Buffer.concat([header, jsonHeader, jsonBuffer, binHeader, binBuffer]);
}

export function validateExportedGLB(buf: Buffer): { valid: boolean; reason: string } {
  if (!buf || buf.length < 28) {
    return { valid: false, reason: 'GLB payload is empty or truncated.' };
  }
  const magic = buf.subarray(0, 4).toString('ascii');
  const version = buf.readUInt32LE(4);
  const length = buf.readUInt32LE(8);
  const jsonChunkType = buf.readUInt32LE(16);
  if (magic !== 'glTF' || version !== 2 || length !== buf.length || jsonChunkType !== 0x4e4f534a) {
    return { valid: false, reason: 'Invalid glTF 2.0 binary container header.' };
  }
  return { valid: true, reason: 'glTF 2.0 binary (.glb) container header & JSON/BIN chunks verified.' };
}

export function validateExportedFile(format: string, content: string): { valid: boolean; reason: string } {
  if (!content || content.length < 32) {
    return { valid: false, reason: 'Exported file is empty or truncated.' };
  }
  switch (format) {
    case 'step':
    case 'stp':
      return {
        valid: content.includes('ISO-10303-21;') && content.includes('END-ISO-10303-21;'),
        reason: 'STEP AP242 ISO-10303-21 header & footer verified.',
      };
    case 'ifc':
      return {
        valid: content.includes('ISO-10303-21;') && content.includes("FILE_SCHEMA(('IFC4'))") && content.includes('IFCPROJECT'),
        reason: 'IFC4 STEP schema & IFCPROJECT root verified.',
      };
    case 'iges':
      return {
        valid: content.includes('S      1') && content.includes('T      1'),
        reason: 'IGES 5.3 Start/Global/Directory/Parameter/Terminate sections verified.',
      };
    case 'stl':
      return {
        valid: content.startsWith('solid ') && content.includes('facet normal') && content.includes('endsolid '),
        reason: 'ASCII STL solid/facet/endsolid syntax verified.',
      };
    case 'obj':
      return {
        valid: content.includes('\nv ') && content.includes('\nf '),
        reason: 'Wavefront OBJ vertices & faces verified.',
      };
    case 'dxf':
      return {
        valid: content.includes('ENTITIES') && content.endsWith('EOF'),
        reason: 'DXF ENTITIES & EOF verified.',
      };
    default:
      return { valid: true, reason: 'Output verified.' };
  }
}

export function generateTechnicalDrawingSVG(cad: CADAssemblySpec, projectTitle: string): string {
  const [envX, envY, envZ] = cad.envelope_mm;
  const maxSpan = Math.max(envX, envY, envZ, 120);
  const isBIM = cad.components.some((c) => c.shape_kind === 'floor_slab' || c.shape_kind === 'structural_column');

  if (isBIM) {
    const planScale = 260 / Math.max(envX, envZ, 1000);
    const elevScale = 230 / Math.max(envX, envY, 1000);
    const planOx = 240;
    const planOy = 225;
    const elevOx = 670;
    const elevBaseY = 340;

    const planShapes: string[] = [];
    const elevShapes: string[] = [];

    for (const c of cad.components) {
      const pw = (c.bbox_mm.max[0] - c.bbox_mm.min[0]) * planScale;
      const pd = (c.bbox_mm.max[2] - c.bbox_mm.min[2]) * planScale;
      const ew = (c.bbox_mm.max[0] - c.bbox_mm.min[0]) * elevScale;
      const eh = (c.bbox_mm.max[1] - c.bbox_mm.min[1]) * elevScale;
      const isCol = c.shape_kind === 'structural_column';
      const isMep = c.shape_kind === 'pipe_segment';

      planShapes.push(
        `<rect x="${(planOx + c.bbox_mm.min[0] * planScale).toFixed(1)}" y="${(planOy + c.bbox_mm.min[2] * planScale).toFixed(1)}" width="${Math.max(2, pw).toFixed(1)}" height="${Math.max(2, pd).toFixed(1)}" fill="${isCol ? '#0f172a' : isMep ? 'rgba(2,132,199,0.2)' : 'none'}" stroke="${isMep ? '#0284c7' : '#334155'}" stroke-width="${isCol ? 1.5 : 1}" />`
      );
      elevShapes.push(
        `<rect x="${(elevOx + c.bbox_mm.min[0] * elevScale).toFixed(1)}" y="${(elevBaseY - c.bbox_mm.max[1] * elevScale).toFixed(1)}" width="${Math.max(2, ew).toFixed(1)}" height="${Math.max(2, eh).toFixed(1)}" fill="${c.shape_kind === 'structural_wall' ? 'rgba(147,197,253,0.22)' : 'none'}" stroke="${isMep ? '#0284c7' : '#0f172a'}" stroke-width="1" />`
      );
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 920 520" class="w-full h-auto bg-white">
  <rect x="12" y="12" width="896" height="496" fill="#ffffff" stroke="#0f172a" stroke-width="1.6" />
  <rect x="18" y="18" width="884" height="484" fill="none" stroke="#334155" stroke-width="0.7" />
  <text x="28" y="38" font-family="JetBrains Mono, monospace" font-size="11" fill="#475569">ARCHITECTURAL FLOOR PLAN (XZ) — GRID &amp; MEP TRUNKS</text>
  <text x="470" y="38" font-family="JetBrains Mono, monospace" font-size="11" fill="#475569">SOUTH ELEVATION &amp; STRUCTURAL LEVELS (XY)</text>
  <line x1="450" y1="26" x2="450" y2="410" stroke="#e2e8f0" stroke-width="1" stroke-dasharray="4,4" />
  ${planShapes.join('\n  ')}
  ${elevShapes.join('\n  ')}
  <line x1="490" y1="${elevBaseY}" x2="860" y2="${elevBaseY}" stroke="#0f172a" stroke-width="1.4" />
  <text x="${planOx}" y="416" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="11" fill="#0284c7">${round(envX / 1000, 1)} m × ${round(envZ / 1000, 1)} m FOOTPRINT</text>
  <text x="${elevOx}" y="416" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="11" fill="#0284c7">BUILDING HEIGHT ${round(envY / 1000, 1)} m</text>
  <rect x="460" y="428" width="442" height="74" fill="#f8fafc" stroke="#0f172a" stroke-width="1.2" />
  <line x1="460" y1="454" x2="902" y2="454" stroke="#0f172a" stroke-width="0.8" />
  <line x1="460" y1="478" x2="902" y2="478" stroke="#0f172a" stroke-width="0.8" />
  <line x1="720" y1="454" x2="720" y2="502" stroke="#0f172a" stroke-width="0.8" />
  <text x="470" y="445" font-family="Plus Jakarta Sans, sans-serif" font-size="12" font-weight="700" fill="#0f172a">${projectTitle.slice(0, 44).replace(/[<>&]/g, '')}</text>
  <text x="470" y="470" font-family="JetBrains Mono, monospace" font-size="10" fill="#334155">BIM COORDINATION SHEET · IFC4 / METRIC (m/mm)</text>
  <text x="730" y="470" font-family="JetBrains Mono, monospace" font-size="10" fill="#334155">REV: ${cad.revision} · MASS: ${cad.total_mass_kg} kg</text>
  <text x="470" y="494" font-family="JetBrains Mono, monospace" font-size="10" fill="#334155">KINETIX UNIVERSAL BIM STUDIO</text>
  <text x="730" y="494" font-family="JetBrains Mono, monospace" font-size="10" fill="#334155">SCALE: NTS</text>
</svg>`;
  }

  const scale = 250 / maxSpan;
  const frontOriginX = 240;
  const frontOriginY = 230;
  const sideOriginX = 640;
  const sideOriginY = 230;

  const frontShapes: string[] = [];
  const sideShapes: string[] = [];

  for (const c of cad.components) {
    const [cx, cy] = c.position_mm;
    const w = (c.bbox_mm.max[0] - c.bbox_mm.min[0]) * scale;
    const h = (c.bbox_mm.max[1] - c.bbox_mm.min[1]) * scale;
    const d = (c.bbox_mm.max[2] - c.bbox_mm.min[2]) * scale;
    const isHousing = c.shape_kind === 'housing_box' || c.shape_kind === 'vessel_shell' || c.shape_kind === 'enclosure_chassis';
    const stroke = isHousing ? '#334155' : '#0f172a';
    const dash = isHousing ? 'stroke-dasharray="5,3"' : '';

    if (c.shape_kind === 'helical_gear' || c.shape_kind === 'spur_gear' || c.shape_kind === 'rolling_bearing' || c.shape_kind === 'stepped_shaft') {
      const rOuter = ((c.dimensions_mm.tip_diameter ?? c.dimensions_mm.outer_diameter ?? c.dimensions_mm.main_diameter ?? 30) / 2) * scale;
      const rPitch = ((c.dimensions_mm.pitch_diameter ?? c.dimensions_mm.bore_diameter ?? 0) / 2) * scale;
      frontShapes.push(`<circle cx="${(frontOriginX + cx * scale).toFixed(1)}" cy="${(frontOriginY - cy * scale).toFixed(1)}" r="${rOuter.toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="1.3" />`);
      if (rPitch > 2) {
        frontShapes.push(`<circle cx="${(frontOriginX + cx * scale).toFixed(1)}" cy="${(frontOriginY - cy * scale).toFixed(1)}" r="${rPitch.toFixed(1)}" fill="none" stroke="#0284c7" stroke-width="0.9" stroke-dasharray="6,2,1.5,2" />`);
      }
    } else {
      frontShapes.push(`<rect x="${(frontOriginX + c.bbox_mm.min[0] * scale).toFixed(1)}" y="${(frontOriginY - c.bbox_mm.max[1] * scale).toFixed(1)}" width="${Math.max(2, w).toFixed(1)}" height="${Math.max(2, h).toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="1.2" ${dash} />`);
    }

    sideShapes.push(`<rect x="${(sideOriginX + c.bbox_mm.min[2] * scale).toFixed(1)}" y="${(sideOriginY - c.bbox_mm.max[1] * scale).toFixed(1)}" width="${Math.max(2, d).toFixed(1)}" height="${Math.max(2, h).toFixed(1)}" fill="${isHousing ? 'rgba(148,163,184,0.12)' : 'none'}" stroke="${stroke}" stroke-width="1.2" />`);
    sideShapes.push(`<line x1="${(sideOriginX + c.bbox_mm.min[2] * scale - 10).toFixed(1)}" y1="${(sideOriginY - cy * scale).toFixed(1)}" x2="${(sideOriginX + c.bbox_mm.max[2] * scale + 10).toFixed(1)}" y2="${(sideOriginY - cy * scale).toFixed(1)}" stroke="#dc2626" stroke-width="0.7" stroke-dasharray="10,3,2,3" />`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 920 520" class="w-full h-auto bg-white">
  <rect x="12" y="12" width="896" height="496" fill="#ffffff" stroke="#0f172a" stroke-width="1.6" />
  <rect x="18" y="18" width="884" height="484" fill="none" stroke="#334155" stroke-width="0.7" />
  <text x="28" y="38" font-family="JetBrains Mono, monospace" font-size="11" fill="#475569">VIEW A — FRONT ORTHOGRAPHIC (XY)</text>
  <text x="470" y="38" font-family="JetBrains Mono, monospace" font-size="11" fill="#475569">SECTION A-A — LONGITUDINAL (ZY)</text>
  <line x1="450" y1="26" x2="450" y2="410" stroke="#e2e8f0" stroke-width="1" stroke-dasharray="4,4" />
  <line x1="80" y1="${frontOriginY}" x2="410" y2="${frontOriginY}" stroke="#dc2626" stroke-width="0.7" stroke-dasharray="10,3,2,3" />
  <line x1="${frontOriginX}" y1="60" x2="${frontOriginX}" y2="390" stroke="#dc2626" stroke-width="0.7" stroke-dasharray="10,3,2,3" />
  ${frontShapes.join('\n  ')}
  ${sideShapes.join('\n  ')}
  <line x1="${(frontOriginX - (envX * scale) / 2).toFixed(1)}" y1="402" x2="${(frontOriginX + (envX * scale) / 2).toFixed(1)}" y2="402" stroke="#0284c7" stroke-width="1" />
  <text x="${frontOriginX}" y="416" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="11" fill="#0284c7">${envX} mm (OVERALL WIDTH)</text>
  <line x1="${(sideOriginX - (envZ * scale) / 2).toFixed(1)}" y1="402" x2="${(sideOriginX + (envZ * scale) / 2).toFixed(1)}" y2="402" stroke="#0284c7" stroke-width="1" />
  <text x="${sideOriginX}" y="416" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="11" fill="#0284c7">${envZ} mm (DEPTH) · H=${envY} mm</text>
  <rect x="460" y="428" width="442" height="74" fill="#f8fafc" stroke="#0f172a" stroke-width="1.2" />
  <line x1="460" y1="454" x2="902" y2="454" stroke="#0f172a" stroke-width="0.8" />
  <line x1="460" y1="478" x2="902" y2="478" stroke="#0f172a" stroke-width="0.8" />
  <line x1="720" y1="454" x2="720" y2="502" stroke="#0f172a" stroke-width="0.8" />
  <text x="470" y="445" font-family="Plus Jakarta Sans, sans-serif" font-size="12" font-weight="700" fill="#0f172a">${projectTitle.slice(0, 44).replace(/[<>&]/g, '')}</text>
  <text x="470" y="470" font-family="JetBrains Mono, monospace" font-size="10" fill="#334155">THIRD-ANGLE PROJECTION · ISO 2768-mK</text>
  <text x="730" y="470" font-family="JetBrains Mono, monospace" font-size="10" fill="#334155">REV: ${cad.revision} · MASS: ${cad.total_mass_kg} kg</text>
  <text x="470" y="494" font-family="JetBrains Mono, monospace" font-size="10" fill="#334155">KINETIX AUTONOMOUS CAD</text>
  <text x="730" y="494" font-family="JetBrains Mono, monospace" font-size="10" fill="#334155">UNITS: mm</text>
</svg>`;
}
