import type {
  BIMModelData,
  CADAssemblySpec,
  CalculationSuite,
  DesignParameters,
} from '../../src/types/engineering.js';
import { getUniversalDefaultParameters } from './materialLibrary.js';

function round(v: number, digits = 2): number {
  const f = Math.pow(10, digits);
  return Math.round(v * f) / f;
}

function getNum(params: DesignParameters, key: string, fallback: number): number {
  const v = params.universal_params?.[key]?.value;
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function isBIMCategory(category: string): boolean {
  return ['building_bim', 'industrial_facility'].includes(category);
}

export function generateBIMModel(
  params: DesignParameters,
  calcs: CalculationSuite
): BIMModelData {
  const category = params.project_category || params.domain_type;
  if (!isBIMCategory(category)) {
    return {
      applicable: false,
      building_type: 'N/A (Non-Building Engineering System)',
      levels: [],
      gross_floor_area_m2: 0,
      structural_system: 'N/A',
      mep_systems: {
        hvac_cooling_kw: 0,
        hvac_airflow_m3_h: 0,
        electrical_demand_kva: 0,
        plumbing_supply_l_min: 0,
        fire_protection_sprinklers_qty: 0,
      },
      quantity_takeoff: [],
      construction_schedule: [],
      ifc_support_note: 'BIM spatial coordination applies to architectural, structural building, and industrial facility projects.',
    };
  }

  const defaults = getUniversalDefaultParameters(category);
  const floors = Math.max(1, Math.round(getNum(params, 'floors', Number(defaults.floors.value))));
  const widthM = Math.max(6, getNum(params, 'building_width_m', Number(defaults.building_width_m.value)));
  const lengthM = Math.max(8, getNum(params, 'building_length_m', Number(defaults.building_length_m.value)));
  const storeyH = Math.max(2.6, getNum(params, 'storey_height_m', Number(defaults.storey_height_m.value)));
  const spanM = Math.max(3.5, getNum(params, 'bay_span_m', Number(defaults.bay_span_m.value)));
  const slabMm = Math.max(120, getNum(params, 'slab_thickness_mm', Number(defaults.slab_thickness_mm.value)));
  const colMm = Math.max(240, getNum(params, 'column_size_mm', Number(defaults.column_size_mm.value)));

  const footprintM2 = widthM * lengthM;
  const gfaM2 = footprintM2 * floors;
  const nxCols = Math.max(2, Math.floor(widthM / spanM) + 1);
  const nzCols = Math.max(2, Math.floor(lengthM / spanM) + 1);
  const totalCols = nxCols * nzCols * floors;

  const levels = Array.from({ length: floors }, (_, i) => ({
    level_index: i + 1,
    name: i === 0 ? 'Level 01 — Ground Floor' : `Level 0${i + 1} — Typical Floor`,
    elevation_m: round(i * storeyH, 2),
    floor_area_m2: round(footprintM2, 1),
    height_m: round(storeyH, 2),
  }));

  const hvacKw = Number(calcs.summary_metrics.hvac_cooling_kw ?? round(gfaM2 * 0.125, 1));
  const elecKva = Number(calcs.summary_metrics.electrical_demand_kva ?? round(gfaM2 * 0.085, 1));
  const airflowM3h = round(hvacKw * 185, 0);
  const plumbingLmin = round(gfaM2 * 0.22, 1);
  const sprinklerQty = Math.ceil(gfaM2 / 11.5);

  const concreteSlabVolM3 = round(footprintM2 * (slabMm / 1000) * (floors + 1), 1);
  const concreteColVolM3 = round(totalCols * (colMm / 1000) * (colMm / 1000) * storeyH, 1);
  const rebarTonnes = round((concreteSlabVolM3 + concreteColVolM3) * 0.135, 1);
  const facadeM2 = round(2 * (widthM + lengthM) * floors * storeyH, 1);
  const ductKg = round(gfaM2 * 3.8, 0);

  return {
    applicable: true,
    building_type: category === 'industrial_facility' ? 'Industrial Process Facility (BIM)' : 'Multi-Storey Commercial / Institutional Building',
    levels,
    gross_floor_area_m2: round(gfaM2, 1),
    structural_system: `Reinforced Concrete Frame (${colMm}×${colMm} mm columns on ${spanM} m grid, ${slabMm} mm flat slab)`,
    mep_systems: {
      hvac_cooling_kw: hvacKw,
      hvac_airflow_m3_h: airflowM3h,
      electrical_demand_kva: elecKva,
      plumbing_supply_l_min: plumbingLmin,
      fire_protection_sprinklers_qty: sprinklerQty,
    },
    quantity_takeoff: [
      { item: 'Structural Concrete C30/37 (Slabs & Roof)', discipline: 'Structural', quantity: concreteSlabVolM3, unit: 'm³', estimated_cost_usd: round(concreteSlabVolM3 * 165, 0) },
      { item: 'Structural Concrete C30/37 (Columns & Shear Cores)', discipline: 'Structural', quantity: concreteColVolM3, unit: 'm³', estimated_cost_usd: round(concreteColVolM3 * 195, 0) },
      { item: 'Deformed Steel Reinforcement B500B', discipline: 'Structural', quantity: rebarTonnes, unit: 't', estimated_cost_usd: round(rebarTonnes * 1150, 0) },
      { item: 'Insulated Curtain Wall & Architectural Facade', discipline: 'Architectural', quantity: facadeM2, unit: 'm²', estimated_cost_usd: round(facadeM2 * 340, 0) },
      { item: 'Galvanized HVAC Supply/Return Ductwork', discipline: 'MEP / HVAC', quantity: ductKg, unit: 'kg', estimated_cost_usd: round(ductKg * 14, 0) },
      { item: 'NFPA 13 Fire Sprinkler Heads & Risers', discipline: 'Fire Protection', quantity: sprinklerQty, unit: 'heads', estimated_cost_usd: round(sprinklerQty * 185, 0) },
      { item: 'Main Electrical Switchboard & Riser Busbar', discipline: 'Electrical', quantity: elecKva, unit: 'kVA', estimated_cost_usd: round(elecKva * 280, 0) },
    ],
    construction_schedule: [
      { phase: 'Phase 1: Excavation, Geotechnical Verification & Footings', duration_weeks: Math.max(4, Math.ceil(floors * 1.5)), disciplines: ['Civil', 'Geotechnical'] },
      { phase: 'Phase 2: RC Superstructure Frame & Floor Slabs', duration_weeks: Math.max(6, floors * 3), disciplines: ['Structural', 'Construction'] },
      { phase: 'Phase 3: Envelope, Glazing & Roof Weatherproofing', duration_weeks: Math.max(4, floors * 2), disciplines: ['Architectural'] },
      { phase: 'Phase 4: MEP Rough-In (HVAC, Plumbing, Electrical, Fire)', duration_weeks: Math.max(5, floors * 2.5), disciplines: ['Building Services', 'Electrical'] },
      { phase: 'Phase 5: Commissioning, TAB & Final Handover', duration_weeks: 3, disciplines: ['Building Services', 'Reviewer'] },
    ],
    ifc_support_note: 'IFC4 STEP coordination schema exported for structural slabs, columns, walls, and MEP trunk risers. Full interactive Revit family editing requires external BIM authoring software.',
  };
}

export function generateIFC4(cad: CADAssemblySpec, bim: BIMModelData | undefined, projectTitle: string): string {
  const ts = new Date().toISOString().replace(/\.\d+Z$/, '');
  const cleanTitle = projectTitle.replace(/'/g, '');
  const lines: string[] = [
    'ISO-10303-21;',
    'HEADER;',
    `FILE_DESCRIPTION(('ViewDefinition [CoordinationView_V2.0]','Kinetix BIM Coordination Scope'),'2;1');`,
    `FILE_NAME('${cad.project_id}_rev${cad.revision}.ifc','${ts}',('Kinetix BIM Kernel'),('Kinetix Engineering Studio'),'IFC4 Exporter v1.0','Kinetix Universal Platform','Authorized');`,
    `FILE_SCHEMA(('IFC4'));`,
    'ENDSEC;',
    'DATA;',
    "#1=IFCPERSON($,$,'Kinetix Engineer',$,$,$,$,$);",
    "#2=IFCORGANIZATION($,'Kinetix Engineering Studio',$,$,$);",
    '#3=IFCPERSONANDORGANIZATION(#1,#2,$);',
    "#4=IFCAPPLICATION(#2,'2.0','Kinetix Universal Engineering Platform','KINETIX');",
    `#5=IFCOWNERHISTORY(#3,#4,$,.NOCHANGE.,$,$,$,${Math.floor(Date.now() / 1000)});`,
    "#6=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);",
    "#7=IFCUNITASSIGNMENT((#6));",
    "#8=IFCCARTESIANPOINT((0.,0.,0.));",
    "#9=IFCDIRECTION((0.,0.,1.));",
    "#10=IFCDIRECTION((1.,0.,0.));",
    "#11=IFCAXIS2PLACEMENT3D(#8,#9,#10);",
    "#12=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#11,$);",
    `#13=IFCPROJECT('0KINETIXPROJ0000000001',#5,'${cleanTitle}',$,$,$,$,(#12),#7);`,
    `#14=IFCSITE('0KINETIXSITE0000000002',#5,'Project Site',$,$,$,$,$,.ELEMENT.,$,$,$,$,$);`,
    `#15=IFCBUILDING('0KINETIXBLDG0000000003',#5,'${cleanTitle} Building',$,$,$,$,$,.ELEMENT.,$,$,$);`,
    "#16=IFCRELAGGREGATES('0RELPROJ01',#5,$,$,#13,(#14));",
    "#17=IFCRELAGGREGATES('0RELBLDG01',#5,$,$,#14,(#15));",
  ];

  let nextId = 20;
  const storeyIds: string[] = [];
  const levels = bim?.levels?.length
    ? bim.levels
    : [{ level_index: 1, name: 'Level 01', elevation_m: 0, floor_area_m2: 100, height_m: 3.5 }];

  for (const lvl of levels) {
    const sid = `#${nextId++}`;
    storeyIds.push(sid);
    lines.push(`${sid}=IFCBUILDINGSTOREY('0STOREY${lvl.level_index}',#5,'${lvl.name.replace(/'/g, '')}',$,$,$,$,$,.ELEMENT.,${(lvl.elevation_m * 1000).toFixed(1)});`);
  }
  lines.push(`#${nextId++}=IFCRELAGGREGATES('0RELSTOREYS',#5,$,$,#15,(${storeyIds.join(',')}));`);

  const elementRefs: string[] = [];
  for (let i = 0; i < cad.components.length; i++) {
    const comp = cad.components[i];
    const ptId = `#${nextId++}`;
    const plId = `#${nextId++}`;
    const lpId = `#${nextId++}`;
    const rectId = `#${nextId++}`;
    const extId = `#${nextId++}`;
    const repId = `#${nextId++}`;
    const prodRepId = `#${nextId++}`;
    const elemId = `#${nextId++}`;

    const dx = Math.max(10, comp.bbox_mm.max[0] - comp.bbox_mm.min[0]);
    const dy = Math.max(10, comp.bbox_mm.max[1] - comp.bbox_mm.min[1]);
    const dz = Math.max(10, comp.bbox_mm.max[2] - comp.bbox_mm.min[2]);
    const [cx, cy, cz] = comp.position_mm;

    lines.push(`${ptId}=IFCCARTESIANPOINT((${cx.toFixed(1)},${cz.toFixed(1)},${cy.toFixed(1)}));`);
    lines.push(`${plId}=IFCAXIS2PLACEMENT3D(${ptId},#9,#10);`);
    lines.push(`${lpId}=IFCLOCALPLACEMENT($,${plId});`);
    lines.push(`${rectId}=IFCRECTANGLEPROFILEDEF(.AREA.,'${comp.part_number}',$,${dx.toFixed(1)},${dz.toFixed(1)});`);
    lines.push(`${extId}=IFCEXTRUDEDAREASOLID(${rectId},#11,#9,${dy.toFixed(1)});`);
    lines.push(`${repId}=IFCSHAPEREPRESENTATION(#12,'Body','SweptSolid',(${extId}));`);
    lines.push(`${prodRepId}=IFCPRODUCTDEFINITIONSHAPE($,$,(${repId}));`);

    const ifcClass =
      comp.shape_kind === 'floor_slab'
        ? 'IFCSLAB'
        : comp.shape_kind === 'structural_column'
          ? 'IFCCOLUMN'
          : comp.shape_kind === 'structural_wall'
            ? 'IFCWALLSTANDARDCASE'
            : comp.shape_kind === 'i_beam' || comp.shape_kind === 'roof_truss'
              ? 'IFCBEAM'
              : comp.shape_kind === 'pipe_segment'
                ? 'IFCPIPESEGMENT'
                : 'IFCBUILDINGELEMENTPROXY';

    const cleanName = comp.name.replace(/'/g, '');
    lines.push(`${elemId}=${ifcClass}('0ELEM${i + 1}',#5,'${cleanName}',$,'${comp.part_number}',${lpId},${prodRepId},$,$);`);
    elementRefs.push(elemId);
  }

  if (elementRefs.length > 0) {
    lines.push(`#${nextId++}=IFCRELCONTAINEDINSPATIALSTRUCTURE('0RELCONT01',#5,$,$,(${elementRefs.join(',')}),${storeyIds[0]});`);
  }

  lines.push('ENDSEC;');
  lines.push('END-ISO-10303-21;');
  return lines.join('\n');
}
