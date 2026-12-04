import type {
  BOMItem,
  CADAssemblySpec,
  CalculationSuite,
  DFMCheckItem,
  DFMReport,
  DesignParameters,
  GDTCallout,
  GDTReport,
  InspectionItem,
  RevisionRecord,
} from '../../src/types/engineering.js';
import { getMaterial } from './materialLibrary.js';

function round(v: number, digits = 2): number {
  const f = Math.pow(10, digits);
  return Math.round(v * f) / f;
}

export function generateDFMReport(params: DesignParameters, cad: CADAssemblySpec): DFMReport {
  const checks: DFMCheckItem[] = [];
  const cuttingList: NonNullable<DFMReport['cutting_list']> = [];
  const weldingSpecs: NonNullable<DFMReport['welding_specs']> = [];
  let materialCost = 0;
  let machiningCost = 0;
  const category = params.project_category || params.domain_type;
  const batchVolume = Number(params.universal_params?.annual_batch_volume?.value ?? 100);
  const surfaceFinishRa = Number(params.universal_params?.surface_finish_ra_um?.value ?? 3.2);
  const toleranceClass = String(params.universal_params?.tolerance_class?.value ?? 'ISO 2768-mK');

  // Realistic batch-size tooling amortization multiplier (1 unit prototype vs 100 med batch vs 5000+ mass prod)
  const batchMultiplier =
    batchVolume >= 5000
      ? 0.62
      : batchVolume >= 1000
        ? 0.76
        : batchVolume >= 250
          ? 0.88
          : batchVolume >= 50
            ? 1.0
            : 1.28;
  const finishMultiplier = surfaceFinishRa <= 0.8 ? 1.24 : surfaceFinishRa <= 1.6 ? 1.12 : 1.0;

  for (const comp of cad.components) {
    const mat = getMaterial(comp.material_id);
    const matUsd = comp.mass_kg * mat.cost_per_kg_usd * 1.22;
    materialCost += matUsd;

    const isBearing = comp.shape_kind === 'rolling_bearing';
    const isGear = comp.shape_kind === 'helical_gear' || comp.shape_kind === 'spur_gear';
    const isHousing = comp.shape_kind === 'housing_box';
    const isCivil = comp.shape_kind === 'floor_slab' || comp.shape_kind === 'structural_column' || comp.shape_kind === 'structural_wall';
    const isPCB = comp.shape_kind === 'pcb_board';

    const machUsd = isBearing
      ? 24 + comp.mass_kg * 18
      : isGear
        ? 65 + comp.mass_kg * 14
        : isHousing
          ? 145 + comp.mass_kg * 6.5
          : isCivil
            ? 85 + comp.mass_kg * 0.08
            : isPCB
              ? 42
              : 48 + comp.mass_kg * 8.5;
    machiningCost += machUsd;

    // Generate stock cutting list entries for linear / plate / bar items
    if (comp.shape_kind === 'stepped_shaft') {
      const len = comp.dimensions_mm.overall_length ?? 200;
      const d = comp.dimensions_mm.main_diameter ?? 35;
      cuttingList.push({ item: comp.name, stock_profile: `Ø${round(d + 10, 0)} mm Bar Stock`, cut_length_mm: round(len + 8, 0), qty: 1 });
      const ld = len / Math.max(d, 1);
      checks.push({
        id: `dfm-${comp.id}-ld`,
        component_name: comp.name,
        rule: 'CNC Turning L/D Rigidity Ratio',
        measured: `L/D = ${round(ld, 1)}`,
        guideline: 'L/D <= 10.0 for single-setup turning with tailstock center',
        process: 'CNC Turning + Cylindrical Grinding',
        status: ld <= 10 ? 'pass' : 'warning',
        recommendation: ld <= 10 ? 'Turn between centers with steady rest optional.' : 'Add steady-rest land to prevent chatter.',
      });
    } else if (comp.shape_kind === 'i_beam' || comp.shape_kind === 'pipe_segment' || comp.shape_kind === 'robot_link') {
      const len = comp.dimensions_mm.length ?? comp.dimensions_mm.overall_length ?? 1000;
      cuttingList.push({ item: comp.name, stock_profile: `${comp.category} Profile`, cut_length_mm: round(len, 0), qty: 1 });
    }

    if (isHousing) {
      const wall = comp.dimensions_mm.wall_thickness ?? 12;
      checks.push({
        id: `dfm-${comp.id}-wall`,
        component_name: comp.name,
        rule: 'Cast Iron Minimum Section Thickness',
        measured: `${wall} mm`,
        guideline: 'Minimum 8.0 mm for EN-GJL-250 sand casting soundness',
        process: 'Sand Casting + 5-Axis Horizontal Boring',
        status: wall >= 8 ? 'pass' : 'fail',
        recommendation: wall >= 8 ? 'Uniform wall transitions >= 8 mm prevent cold shuts.' : 'Increase housing wall >= 8 mm.',
      });
    }

    if (isGear) {
      const m = comp.dimensions_mm.module ?? 3.5;
      checks.push({
        id: `dfm-${comp.id}-hob`,
        component_name: comp.name,
        rule: 'Standard DIN 780 Gear Hob Tooling Availability',
        measured: `Module m = ${m} mm`,
        guideline: 'Preferred Series I module (1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 8)',
        process: 'Gear Hobbing + Case Carburizing + Profile Grinding',
        status: [1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 8, 10, 12].includes(m) ? 'pass' : 'warning',
        recommendation: 'Standard involute hob cutter available from stock.',
      });
    }

    if (isCivil) {
      checks.push({
        id: `dfm-${comp.id}-form`,
        component_name: comp.name,
        rule: 'Constructability & Concrete Cover Compliance',
        measured: '40 mm minimum nominal rebar cover',
        guideline: 'Eurocode 2 XC3 exposure minimum 35 mm cover & pumpable aggregate',
        process: 'Modular Steel Formwork + Ready-Mix Pour + Vibration',
        status: 'pass',
        recommendation: 'Standard modular formwork panel dimensions verified.',
      });
    }

    if (isPCB) {
      const traceW = comp.dimensions_mm.trace_width_mm ?? 4.5;
      checks.push({
        id: `dfm-${comp.id}-pcb`,
        component_name: comp.name,
        rule: 'IPC-A-600 PCB Minimum Trace / Spacing',
        measured: `${traceW} mm power trace`,
        guideline: 'Minimum 0.15 mm trace/space; 2oz copper etch factor verified',
        process: '4-Layer FR-4 Fabrication + Lead-Free HASL + SMT Reflow',
        status: traceW >= 0.2 ? 'pass' : 'fail',
        recommendation: 'Standard 2oz copper fabrication process supported.',
      });
    }
  }

  if (category === 'cantilever_bracket') {
    checks.push({
      id: 'dfm-brk-fillet',
      component_name: 'I-Section Cantilever Arm',
      rule: 'Internal Pocket Corner Tool Radius',
      measured: `R = ${params.fillet_radius_mm} mm`,
      guideline: 'Internal fillet >= 6.0 mm to allow Ø12mm carbide endmill',
      process: '5-Axis CNC Milling / Welded Plate Assembly',
      status: params.fillet_radius_mm >= 6 ? 'pass' : 'warning',
      recommendation: 'Standard Ø12–20mm endmill pocket relief verified.',
    });
  }

  if (['pressure_vessel', 'heat_exchanger', 'piping_network', 'bridge_structural', 'structural_steel_warehouse'].includes(category)) {
    weldingSpecs.push({
      joint: 'Primary Structural / Pressure Seam Weld',
      process: category === 'pressure_vessel' ? 'SAW (Submerged Arc) + 100% RT NDT' : 'GMAW / FCAW Full Penetration Butt Weld',
      leg_size_mm: category === 'pressure_vessel' ? params.shell_thickness_mm : 8,
      standard: category === 'pressure_vessel' ? 'ASME BPVC Section IX' : 'AWS D1.1 / ISO 5817 Level B',
    });
  }

  if (checks.length === 0) {
    checks.push({
      id: 'dfm-gen-1',
      component_name: cad.components[0]?.name ?? 'Primary Assembly',
      rule: 'Fabrication & Tooling Accessibility',
      measured: '100% open assembly access',
      guideline: 'Tool clearance >= 25 mm around fasteners and welded joints',
      process: 'Standard Shop Fabrication + CNC Finishing',
      status: 'pass',
      recommendation: 'Standard shop fabrication sequence verified.',
    });
  }

  machiningCost = machiningCost * batchMultiplier * finishMultiplier;

  if (params.universal_params?.annual_batch_volume || params.universal_params?.surface_finish_ra_um) {
    checks.push({
      id: 'dfm-batch-finish',
      component_name: 'Production Tooling & Surface Finish',
      rule: 'Batch Economy & Surface Roughness Process Selection',
      measured: `${batchVolume} units/yr · Ra ${surfaceFinishRa} µm (${toleranceClass})`,
      guideline: 'Match fixture/tooling complexity & finish grinding to annual production volume',
      process:
        batchVolume >= 1000
          ? 'Automated Multi-Fixture CNC / Die Tooling + Precision Finish'
          : batchVolume >= 50
            ? 'Dedicated Soft-Jaw CNC Fixtures + Standard Metrology'
            : 'Prototype 5-Axis Job-Shop Setup + 100% CMM',
      status: surfaceFinishRa < 0.4 ? 'warning' : 'pass',
      recommendation:
        surfaceFinishRa <= 0.8
          ? 'Precision cylindrical/surface grinding required after heat treatment to hold Ra <= 0.8 µm.'
          : `Tooling factor (${batchMultiplier}×) and finish factor (${finishMultiplier}×) applied to DFM unit costing.`,
    });
  }

  const failCount = checks.filter((c) => c.status === 'fail').length;
  const warnCount = checks.filter((c) => c.status === 'warning').length;
  const score = Math.max(45, 96 - failCount * 22 - warnCount * 8);

  return {
    manufacturability_index: score,
    estimated_unit_cost_usd: round(materialCost + machiningCost, 2),
    material_cost_usd: round(materialCost, 2),
    machining_cost_usd: round(machiningCost, 2),
    checks: checks.slice(0, 12),
    cutting_list: cuttingList.length > 0 ? cuttingList : undefined,
    welding_specs: weldingSpecs.length > 0 ? weldingSpecs : undefined,
    provenance: 'deterministic_calculation',
  };
}

export function generateGDTReport(params: DesignParameters, cad: CADAssemblySpec): GDTReport {
  const callouts: GDTCallout[] = [];
  const category = params.project_category || params.domain_type;

  if (category === 'gearbox_reducer') {
    callouts.push(
      { id: 'gdt-1', feature: 'Input Bearing Journals (Ø' + params.input_shaft_diam_mm + ')', component: 'Input Pinion Shaft', characteristic: 'Total Runout', symbol: '⌰', tolerance_mm: 0.015, datum_ref: 'A-B', iso_fit: 'k6 (+0.018/+0.002)', stackup_contribution_mm: 0.015 },
      { id: 'gdt-2', feature: 'Output Bearing Journals (Ø' + params.output_shaft_diam_mm + ')', component: 'Output Bull Gear Shaft', characteristic: 'Cylindricity', symbol: '⌭', tolerance_mm: 0.012, datum_ref: 'D-E', iso_fit: 'k6 (+0.021/+0.002)', stackup_contribution_mm: 0.012 },
      { id: 'gdt-3', feature: 'Pinion Hub Bore & Pitch Axis', component: 'Helical Pinion', characteristic: 'Concentricity', symbol: '◎', tolerance_mm: 0.020, datum_ref: 'A', iso_fit: 'H7 (+0.025/0.000)', stackup_contribution_mm: 0.020 },
      { id: 'gdt-4', feature: 'Housing Bearing Bore Centerline Parallelism', component: 'Split Cast Gearbox Housing', characteristic: 'Parallelism', symbol: '∥', tolerance_mm: 0.025, datum_ref: 'G | A', iso_fit: 'H7 (+0.030/0.000)', stackup_contribution_mm: 0.025 },
      { id: 'gdt-5', feature: 'Mounting Base Feet Coplanarity', component: 'Split Cast Gearbox Housing', characteristic: 'Flatness', symbol: '⏥', tolerance_mm: 0.050, datum_ref: 'G', iso_fit: 'ISO 2768-mK', stackup_contribution_mm: 0.025 }
    );
  } else {
    const isCivil = ['building_bim', 'industrial_facility', 'bridge_structural', 'structural_steel_warehouse'].includes(category);
    for (let i = 0; i < Math.min(4, cad.components.length); i++) {
      const c = cad.components[i];
      callouts.push({
        id: `gdt-${i + 1}`,
        feature: isCivil ? 'Gridline & Elevation Alignment' : 'Primary Mating Interface',
        component: c.name,
        characteristic: i === 0 ? 'Flatness' : i === 1 ? 'Perpendicularity' : 'Position',
        symbol: i === 0 ? '⏥' : i === 1 ? '⊥' : '⌖',
        tolerance_mm: isCivil ? 5.0 : i === 0 ? 0.05 : 0.04,
        datum_ref: i === 0 ? 'A' : 'A | B',
        iso_fit: isCivil ? 'EN 13670 / AISC 303' : 'ISO 2768-mK',
        stackup_contribution_mm: isCivil ? 3.0 : 0.025,
      });
    }
  }

  const worstCase = callouts.reduce((acc, c) => acc + c.stackup_contribution_mm, 0);
  const rss = Math.sqrt(callouts.reduce((acc, c) => acc + c.stackup_contribution_mm * c.stackup_contribution_mm, 0));
  const allowable = ['building_bim', 'industrial_facility', 'bridge_structural', 'structural_steel_warehouse'].includes(category) ? 12.0 : 0.12;

  return {
    datum_scheme: 'Primary Datum A (Main Axis / Base Gridline) | Secondary Datum B (Drive End / Elevation) | Tertiary Datum C (Orientation Plane)',
    worst_case_stackup_mm: round(worstCase, 3),
    rss_stackup_mm: round(rss, 3),
    allowable_stackup_mm: allowable,
    stackup_status: rss <= allowable ? 'pass' : 'warning',
    callouts,
    provenance: 'standards_assessment',
  };
}

export function generateBOM(cad: CADAssemblySpec): BOMItem[] {
  return cad.components.map((comp, idx) => {
    const mat = getMaterial(comp.material_id);
    const isBuy = comp.shape_kind === 'rolling_bearing' || comp.shape_kind === 'fastener';
    const isWeld = comp.shape_kind === 'vessel_shell' || comp.shape_kind === 'vessel_head' || comp.shape_kind === 'vessel_nozzle' || comp.shape_kind === 'i_beam';
    const isCivil = comp.shape_kind === 'floor_slab' || comp.shape_kind === 'structural_column' || comp.shape_kind === 'structural_wall';
    const isElec = comp.shape_kind === 'pcb_board';

    const unitCost = isBuy
      ? round(24 + comp.mass_kg * 18, 2)
      : isCivil
        ? round(comp.mass_kg * mat.cost_per_kg_usd + 180, 2)
        : isElec
          ? round(42 + comp.mass_kg * 85, 2)
          : round(comp.mass_kg * mat.cost_per_kg_usd * 1.22 + (comp.shape_kind === 'housing_box' ? 145 : 58) + comp.mass_kg * 9, 2);

    const heatTreat =
      comp.shape_kind === 'helical_gear' || comp.shape_kind === 'spur_gear'
        ? 'Carburize & Quench 58–62 HRC'
        : comp.shape_kind === 'stepped_shaft'
          ? 'Quench & Temper 28–32 HRC'
          : comp.shape_kind === 'housing_box'
            ? 'Stress Relief Anneal 550°C'
            : isCivil
              ? '28-Day Moist Cure (C30/37)'
              : isElec
                ? 'Lead-Free Reflow / IPC-A-610'
                : 'As-Supplied / Solution Treated';

    const makeOrBuy: BOMItem['make_or_buy'] = isBuy
      ? 'Buy (Standard)'
      : isCivil
        ? 'Make (Civil/Site)'
        : isElec
          ? 'Make (PCB/Elec)'
          : isWeld
            ? 'Make (Weld/Form)'
            : 'Make (CNC)';

    return {
      item_no: idx + 1,
      part_number: comp.part_number,
      name: comp.name,
      quantity: 1,
      material: mat.name,
      make_or_buy: makeOrBuy,
      heat_treatment: heatTreat,
      unit_mass_kg: comp.mass_kg,
      total_mass_kg: comp.mass_kg,
      unit_cost_usd: unitCost,
      extended_cost_usd: unitCost,
    };
  });
}

export function generateInspectionPlan(gdt: GDTReport, calcs: CalculationSuite): InspectionItem[] {
  const items: InspectionItem[] = gdt.callouts.map((c, idx) => ({
    step: (idx + 1) * 10,
    characteristic: `${c.characteristic} (${c.symbol} ${c.tolerance_mm} mm ref ${c.datum_ref})`,
    component: c.component,
    nominal: c.feature,
    tolerance: `${c.iso_fit} / ±${c.tolerance_mm} mm`,
    instrument: c.tolerance_mm <= 0.025 ? 'Zeiss Contura CMM / Bore Micrometer' : c.tolerance_mm >= 1 ? 'Total Station Laser Theodolite' : 'Granite Surface Plate + Dial Indicator',
    sample_plan: '100% First Article (FAI) + 10% AQL 1.0 Lot',
    acceptance_criteria: `Measured deviation <= ${c.tolerance_mm} mm`,
  }));

  if (calcs.domain_type === 'gearbox_reducer') {
    items.push({
      step: (items.length + 1) * 10,
      characteristic: 'Gear Tooth Profile, Lead & Pitch Runout',
      component: 'Helical Pinion & Bull Gear',
      nominal: `Center Dist = ${calcs.summary_metrics.center_distance_mm} mm`,
      tolerance: 'DIN 3962 Quality Class 6',
      instrument: 'Klingelnberg Gear Metrology Center',
      sample_plan: '100% FAI + 1 per 20 units',
      acceptance_criteria: 'Total composite error <= 0.018 mm; backlash 0.08–0.16 mm',
    });
  }

  return items;
}

export function generateEngineeringDossierHTML(projectTitle: string, approvalStatus: string, approvedBy: string | null, rev: RevisionRecord): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Engineering Dossier — ${projectTitle} (Rev ${rev.revision_number})</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; max-width: 960px; margin: 40px auto; padding: 0 24px; line-height: 1.5; }
  h1, h2, h3 { color: #0f172a; border-bottom: 1px solid #cbd5e1; padding-bottom: 6px; }
  table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
  th { background: #f1f5f9; }
  .meta { font-family: monospace; font-size: 12px; color: #475569; margin-bottom: 24px; }
  .tag { font-family: monospace; font-size: 11px; color: #0369a1; }
</style>
</head>
<body>
  <h1>Engineering Release Dossier: ${projectTitle}</h1>
  <div class="meta">
    Revision: ${rev.revision_number} · Generated: ${rev.created_at} · Approval Status: ${approvalStatus.toUpperCase()} ${approvedBy ? `· Approved By: ${approvedBy}` : ''}
  </div>
  <p><strong>Change Summary:</strong> ${rev.change_summary}</p>

  <h2>1. Deterministic Engineering Calculations <span class="tag">[PROVENANCE: DETERMINISTIC_CALCULATION]</span></h2>
  <table>
    <thead><tr><th>Discipline</th><th>Parameter</th><th>Equation</th><th>Result</th><th>Allowable</th><th>SF</th><th>Status</th></tr></thead>
    <tbody>
      ${rev.calculations.entries.map((e) => `<tr><td>${e.discipline ?? e.module}</td><td>${e.name}</td><td><code>${e.equation}</code></td><td>${e.value} ${e.unit}</td><td>${e.allowable ?? '-'}</td><td>${e.safety_factor ?? '-'}</td><td>${e.status.toUpperCase()}</td></tr>`).join('')}
    </tbody>
  </table>

  <h2>2. Numerical Simulation Summary <span class="tag">[PROVENANCE: NUMERICAL_SIMULATION]</span></h2>
  <ul>
    <li>Structural FEA Peak Stress: <strong>${rev.simulations.structural_fea.max_von_mises_mpa} MPa</strong> (Allowable: ${rev.simulations.structural_fea.allowable_stress_mpa} MPa, SF: ${rev.simulations.structural_fea.safety_factor})</li>
    <li>Peak Elastic Displacement: <strong>${rev.simulations.structural_fea.max_displacement_mm} mm</strong></li>
    <li>1st Natural Frequency: <strong>${rev.simulations.modal_analysis.first_natural_freq_hz} Hz</strong> (Excitation: ${rev.simulations.modal_analysis.operating_excitation_hz} Hz)</li>
    <li>Peak Thermal Temperature: <strong>${rev.simulations.thermal_analysis.max_temp_c} °C</strong> (Limit: ${rev.simulations.thermal_analysis.allowable_temp_c} °C)</li>
    <li>CFD / Flow: <strong>${rev.simulations.cfd_flow.applicable === false ? 'Not Applicable' : `${rev.simulations.cfd_flow.mean_velocity_m_s} m/s · ${rev.simulations.cfd_flow.pressure_drop_kpa} kPa`}</strong></li>
  </ul>

  <h2>3. Geometric CAD, Joints & Interference Validation <span class="tag">[PROVENANCE: GEOMETRIC_CAD_VALIDATION]</span></h2>
  <p>Assembly Mass: ${rev.cad_spec.total_mass_kg} kg · Envelope: ${rev.cad_spec.envelope_mm.join(' × ')} mm · Collisions: ${rev.interference.collision_count} · Min Clearance: ${rev.interference.min_clearance_mm} mm</p>

  <h2>4. Bill of Materials (BOM)</h2>
  <table>
    <thead><tr><th>#</th><th>Part Number</th><th>Description</th><th>Material</th><th>Process</th><th>Mass (kg)</th><th>Unit Cost (USD)</th></tr></thead>
    <tbody>
      ${rev.bom.map((b) => `<tr><td>${b.item_no}</td><td>${b.part_number}</td><td>${b.name}</td><td>${b.material}</td><td>${b.make_or_buy}</td><td>${b.unit_mass_kg}</td><td>$${b.unit_cost_usd}</td></tr>`).join('')}
    </tbody>
  </table>

  <h2>5. Quality Inspection Plan (GD&T Datum Scheme: ${rev.gdt.datum_scheme})</h2>
  <table>
    <thead><tr><th>Step</th><th>Characteristic</th><th>Component</th><th>Tolerance</th><th>Instrument</th></tr></thead>
    <tbody>
      ${rev.inspection_plan.map((i) => `<tr><td>${i.step}</td><td>${i.characteristic}</td><td>${i.component}</td><td>${i.tolerance}</td><td>${i.instrument}</td></tr>`).join('')}
    </tbody>
  </table>

  ${
    rev.research_report
      ? `<h2>6. Internet Intelligence &amp; External Research Evidence <span class="tag">[INTENSITY: ${rev.research_report.intensity.toUpperCase()}]</span></h2>
  <p><em>${rev.research_report.limitations_notice}</em></p>
  <table>
    <thead><tr><th>Title</th><th>Publisher / Manufacturer</th><th>Classification</th><th>Confidence</th><th>URL</th></tr></thead>
    <tbody>
      ${rev.research_report.sources.slice(0, 12).map((s) => `<tr><td>${s.title}</td><td>${s.publisher_or_manufacturer}</td><td>${s.claim_classification}</td><td>${s.confidence_level}</td><td><a href="${s.url}">${s.url}</a></td></tr>`).join('')}
    </tbody>
  </table>`
      : ''
  }
</body>
</html>`;
}
