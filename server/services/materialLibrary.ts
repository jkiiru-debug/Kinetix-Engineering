import type {
  DesignParameters,
  DomainType,
  MaterialSpec,
  TypedParameter,
  UnitSystem,
} from '../../src/types/engineering.js';

export const MATERIAL_LIBRARY: Record<string, MaterialSpec> = {
  aisi_4140: {
    id: 'aisi_4140',
    name: 'AISI 4140 Alloy Steel (QT)',
    standard: 'ASTM A29 / SAE J404',
    category: 'steel',
    youngs_modulus_mpa: 205000,
    poissons_ratio: 0.29,
    yield_strength_mpa: 655,
    ultimate_strength_mpa: 1020,
    endurance_limit_mpa: 410,
    density_kg_m3: 7850,
    thermal_conductivity_w_mk: 42.6,
    specific_heat_j_kgk: 473,
    thermal_expansion_1e6_k: 12.3,
    hardness: '28–34 HRC',
    corrosion_resistance: 'Low',
    manufacturing_compatibility: ['CNC Turning', 'Milling', 'Forging', 'Induction Hardening'],
    source_reference: 'ASM Handbook Vol. 1 / SAE J404',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 4.8,
    color_hex: '#7B8694',
    roughness: 0.28,
    metalness: 0.88,
  },
  '20mncr5': {
    id: '20mncr5',
    name: '20MnCr5 Case-Hardened Steel',
    standard: 'EN 10084 / ISO 683-3',
    category: 'steel',
    youngs_modulus_mpa: 210000,
    poissons_ratio: 0.29,
    yield_strength_mpa: 850,
    ultimate_strength_mpa: 1180,
    endurance_limit_mpa: 520,
    density_kg_m3: 7830,
    thermal_conductivity_w_mk: 41.0,
    specific_heat_j_kgk: 460,
    thermal_expansion_1e6_k: 11.8,
    hardness: '58–62 HRC (case)',
    corrosion_resistance: 'Low',
    manufacturing_compatibility: ['Gear Hobbing', 'Carburizing', 'Profile Grinding'],
    source_reference: 'EN 10084 / ISO 6336-5 MQ',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 6.2,
    color_hex: '#8C97A6',
    roughness: 0.22,
    metalness: 0.92,
  },
  en_gjl_250: {
    id: 'en_gjl_250',
    name: 'EN-GJL-250 Gray Cast Iron',
    standard: 'EN 1561 / ASTM A48 Class 35',
    category: 'cast_iron',
    youngs_modulus_mpa: 115000,
    poissons_ratio: 0.26,
    yield_strength_mpa: 195,
    ultimate_strength_mpa: 250,
    endurance_limit_mpa: 110,
    density_kg_m3: 7200,
    thermal_conductivity_w_mk: 48.0,
    specific_heat_j_kgk: 490,
    thermal_expansion_1e6_k: 10.5,
    hardness: '180–220 HB',
    corrosion_resistance: 'Moderate',
    manufacturing_compatibility: ['Sand Casting', 'Horizontal Boring', 'Face Milling'],
    source_reference: 'EN 1561 / MatWeb Verified',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 2.9,
    color_hex: '#4A5568',
    roughness: 0.62,
    metalness: 0.45,
  },
  s355_structural_steel: {
    id: 's355_structural_steel',
    name: 'S355JR / ASTM A992 Structural Steel',
    standard: 'EN 10025-2 / ASTM A992',
    category: 'steel',
    youngs_modulus_mpa: 210000,
    poissons_ratio: 0.30,
    yield_strength_mpa: 355,
    ultimate_strength_mpa: 510,
    endurance_limit_mpa: 225,
    density_kg_m3: 7850,
    thermal_conductivity_w_mk: 50.0,
    specific_heat_j_kgk: 470,
    thermal_expansion_1e6_k: 12.0,
    hardness: '150–190 HB',
    corrosion_resistance: 'Low',
    manufacturing_compatibility: ['Hot Rolled Sections', 'SMAW/GMAW Welding', 'Plasma Cutting'],
    source_reference: 'Eurocode 3 EN 1993-1-1',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 2.1,
    color_hex: '#475569',
    roughness: 0.45,
    metalness: 0.72,
  },
  al_7075_t6: {
    id: 'al_7075_t6',
    name: 'Aluminum 7075-T6',
    standard: 'AMS 4045 / ASTM B209',
    category: 'aluminum',
    youngs_modulus_mpa: 71700,
    poissons_ratio: 0.33,
    yield_strength_mpa: 503,
    ultimate_strength_mpa: 572,
    endurance_limit_mpa: 159,
    density_kg_m3: 2810,
    thermal_conductivity_w_mk: 130.0,
    specific_heat_j_kgk: 960,
    thermal_expansion_1e6_k: 23.6,
    hardness: '150 HB',
    corrosion_resistance: 'Moderate',
    manufacturing_compatibility: ['5-Axis CNC Milling', 'Anodizing'],
    source_reference: 'MMPDS-14 / ASM Aerospace',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 9.4,
    color_hex: '#CBD5E1',
    roughness: 0.25,
    metalness: 0.85,
  },
  al_6061_t6: {
    id: 'al_6061_t6',
    name: 'Aluminum 6061-T6',
    standard: 'ASTM B221 / AMS 4027',
    category: 'aluminum',
    youngs_modulus_mpa: 68900,
    poissons_ratio: 0.33,
    yield_strength_mpa: 276,
    ultimate_strength_mpa: 310,
    endurance_limit_mpa: 96.5,
    density_kg_m3: 2700,
    thermal_conductivity_w_mk: 167.0,
    specific_heat_j_kgk: 896,
    thermal_expansion_1e6_k: 23.6,
    hardness: '95 HB',
    corrosion_resistance: 'High',
    manufacturing_compatibility: ['CNC Milling', 'Extrusion', 'TIG Welding'],
    source_reference: 'Aluminum Design Manual',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 5.5,
    color_hex: '#D8E1EB',
    roughness: 0.30,
    metalness: 0.82,
  },
  aisi_316l: {
    id: 'aisi_316l',
    name: 'AISI 316L Stainless Steel',
    standard: 'ASTM A240 / ASME SA-240',
    category: 'stainless',
    youngs_modulus_mpa: 193000,
    poissons_ratio: 0.29,
    yield_strength_mpa: 290,
    ultimate_strength_mpa: 580,
    endurance_limit_mpa: 240,
    density_kg_m3: 8000,
    thermal_conductivity_w_mk: 16.2,
    specific_heat_j_kgk: 500,
    thermal_expansion_1e6_k: 16.0,
    hardness: '79 HRB',
    corrosion_resistance: 'Excellent',
    manufacturing_compatibility: ['Plate Rolling', 'TIG/SAW Welding', 'Passivation'],
    source_reference: 'ASME BPVC Section II Part D',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 8.6,
    color_hex: '#B8C2CC',
    roughness: 0.20,
    metalness: 0.94,
  },
  astm_a516_gr70: {
    id: 'astm_a516_gr70',
    name: 'ASTM A516 Grade 70 Carbon Steel',
    standard: 'ASME SA-516 Gr. 70',
    category: 'steel',
    youngs_modulus_mpa: 200000,
    poissons_ratio: 0.29,
    yield_strength_mpa: 260,
    ultimate_strength_mpa: 485,
    endurance_limit_mpa: 210,
    density_kg_m3: 7850,
    thermal_conductivity_w_mk: 51.0,
    specific_heat_j_kgk: 470,
    thermal_expansion_1e6_k: 12.0,
    hardness: '140 HB',
    corrosion_resistance: 'Low',
    manufacturing_compatibility: ['Plate Rolling', 'Submerged Arc Welding', 'PWHT'],
    source_reference: 'ASME BPVC Section II Part A',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 3.4,
    color_hex: '#64748B',
    roughness: 0.48,
    metalness: 0.65,
  },
  ti_6al_4v: {
    id: 'ti_6al_4v',
    name: 'Ti-6Al-4V Grade 5 Titanium',
    standard: 'ASTM B348 / AMS 4928',
    category: 'titanium',
    youngs_modulus_mpa: 113800,
    poissons_ratio: 0.34,
    yield_strength_mpa: 880,
    ultimate_strength_mpa: 950,
    endurance_limit_mpa: 510,
    density_kg_m3: 4430,
    thermal_conductivity_w_mk: 6.7,
    specific_heat_j_kgk: 526,
    thermal_expansion_1e6_k: 8.6,
    hardness: '36 HRC',
    corrosion_resistance: 'Excellent',
    manufacturing_compatibility: ['5-Axis CNC Milling', 'DMLS Additive', 'Electron Beam Welding'],
    source_reference: 'ASM Titanium Handbook / ISO 5832-3',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 42.0,
    color_hex: '#9CA3AF',
    roughness: 0.26,
    metalness: 0.86,
  },
  // Polymer Family
  peek_polymer: {
    id: 'peek_polymer',
    name: 'PEEK (Polyetheretherketone) Unfilled',
    standard: 'ASTM D6262 / ISO 10993',
    category: 'polymer',
    youngs_modulus_mpa: 3600,
    poissons_ratio: 0.38,
    yield_strength_mpa: 98,
    ultimate_strength_mpa: 100,
    endurance_limit_mpa: 45,
    density_kg_m3: 1320,
    thermal_conductivity_w_mk: 0.25,
    specific_heat_j_kgk: 1340,
    thermal_expansion_1e6_k: 47.0,
    hardness: '85 Shore D',
    corrosion_resistance: 'Excellent',
    manufacturing_compatibility: ['Injection Molding', 'CNC Machining', 'FDM High-Temp 3D Print'],
    source_reference: 'Victrex PEEK 450G Datasheet',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 88.0,
    color_hex: '#D6B88D',
    roughness: 0.42,
    metalness: 0.05,
  },
  abs_nylon_pa12: {
    id: 'abs_nylon_pa12',
    name: 'Polyamide PA12 / Industrial Nylon',
    standard: 'ISO 1874 / ASTM D4066',
    category: 'polymer',
    youngs_modulus_mpa: 1850,
    poissons_ratio: 0.40,
    yield_strength_mpa: 48,
    ultimate_strength_mpa: 52,
    endurance_limit_mpa: 22,
    density_kg_m3: 1020,
    thermal_conductivity_w_mk: 0.24,
    specific_heat_j_kgk: 1700,
    thermal_expansion_1e6_k: 95.0,
    hardness: '74 Shore D',
    corrosion_resistance: 'High',
    manufacturing_compatibility: ['SLS 3D Printing', 'Injection Molding', 'CNC Routing'],
    source_reference: 'EOS PA2200 / ISO 1874',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 14.0,
    color_hex: '#E2E8F0',
    roughness: 0.55,
    metalness: 0.04,
  },
  // Composite Family
  cfrp_quasi_isotropic: {
    id: 'cfrp_quasi_isotropic',
    name: 'Carbon Fiber Epoxy Laminate (CFRP QI)',
    standard: 'ASTM D3039 / CMH-17',
    category: 'composite',
    youngs_modulus_mpa: 68000,
    poissons_ratio: 0.30,
    yield_strength_mpa: 580,
    ultimate_strength_mpa: 650,
    endurance_limit_mpa: 360,
    density_kg_m3: 1580,
    thermal_conductivity_w_mk: 6.5,
    specific_heat_j_kgk: 920,
    thermal_expansion_1e6_k: 2.1,
    hardness: '75 Barcol',
    corrosion_resistance: 'Excellent',
    manufacturing_compatibility: ['Autoclave Prepreg Layup', 'Resin Transfer Molding', 'Waterjet Trim'],
    source_reference: 'CMH-17 Composite Materials Handbook',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 54.0,
    color_hex: '#1E293B',
    roughness: 0.32,
    metalness: 0.22,
  },
  // Ceramic Family
  alumina_995: {
    id: 'alumina_995',
    name: 'Alumina 99.5% Technical Ceramic (Al2O3)',
    standard: 'ASTM F603 / IEC 60672',
    category: 'ceramic',
    youngs_modulus_mpa: 370000,
    poissons_ratio: 0.22,
    yield_strength_mpa: 260,
    ultimate_strength_mpa: 260,
    endurance_limit_mpa: 140,
    density_kg_m3: 3890,
    thermal_conductivity_w_mk: 30.0,
    specific_heat_j_kgk: 880,
    thermal_expansion_1e6_k: 8.2,
    hardness: '1440 HV',
    corrosion_resistance: 'Excellent',
    manufacturing_compatibility: ['Isostatic Pressing', 'Sintering', 'Diamond Grinding'],
    source_reference: 'CoorsTek AD-995 Technical Spec',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 65.0,
    color_hex: '#F8FAFC',
    roughness: 0.30,
    metalness: 0.02,
  },
  // Elastomer Family
  viton_fkm_elastomer: {
    id: 'viton_fkm_elastomer',
    name: 'FKM Fluoroelastomer (Viton 75A)',
    standard: 'ASTM D2000 HK',
    category: 'elastomer',
    youngs_modulus_mpa: 12,
    poissons_ratio: 0.49,
    yield_strength_mpa: 10,
    ultimate_strength_mpa: 14,
    endurance_limit_mpa: 5,
    density_kg_m3: 1850,
    thermal_conductivity_w_mk: 0.21,
    specific_heat_j_kgk: 1200,
    thermal_expansion_1e6_k: 160.0,
    hardness: '75 Shore A',
    corrosion_resistance: 'Excellent',
    manufacturing_compatibility: ['Compression Molding', 'Die Cutting'],
    source_reference: 'Parker O-Ring Handbook ORD 5700',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 38.0,
    color_hex: '#0F172A',
    roughness: 0.78,
    metalness: 0.0,
  },
  // Concrete Family (Civil / BIM)
  concrete_c30_37: {
    id: 'concrete_c30_37',
    name: 'Reinforced Concrete C30/37',
    standard: 'EN 206 / Eurocode 2 / ACI 318',
    category: 'concrete',
    youngs_modulus_mpa: 33000,
    poissons_ratio: 0.20,
    yield_strength_mpa: 30,
    ultimate_strength_mpa: 37,
    endurance_limit_mpa: 15,
    density_kg_m3: 2450,
    thermal_conductivity_w_mk: 1.7,
    specific_heat_j_kgk: 880,
    thermal_expansion_1e6_k: 10.0,
    hardness: '30 MPa f_ck',
    corrosion_resistance: 'High',
    manufacturing_compatibility: ['Cast-in-Place Formwork', 'Precast Prestressed', 'Rebar Cage'],
    source_reference: 'Eurocode 2 EN 1992-1-1 Table 3.1',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 0.14,
    color_hex: '#94A3B8',
    roughness: 0.85,
    metalness: 0.02,
  },
  // Structural Timber Family (Civil / Architectural)
  glulam_gl28h_timber: {
    id: 'glulam_gl28h_timber',
    name: 'Glulam Structural Timber GL28h (Spruce)',
    standard: 'EN 14080 / Eurocode 5',
    category: 'timber',
    youngs_modulus_mpa: 12600,
    poissons_ratio: 0.35,
    yield_strength_mpa: 28,
    ultimate_strength_mpa: 35,
    endurance_limit_mpa: 16,
    density_kg_m3: 460,
    thermal_conductivity_w_mk: 0.13,
    specific_heat_j_kgk: 1600,
    thermal_expansion_1e6_k: 4.5,
    hardness: 'Janka 2.2 kN',
    corrosion_resistance: 'Moderate',
    manufacturing_compatibility: ['CNC Timber Joinery', 'Lamination', 'Kiln Drying'],
    source_reference: 'Eurocode 5 EN 1995-1-1 / EN 14080',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 1.85,
    color_hex: '#C2935B',
    roughness: 0.75,
    metalness: 0.0,
  },
  // Glass / Glazing Family
  tempered_borosilicate_glass: {
    id: 'tempered_borosilicate_glass',
    name: 'Tempered Architectural / Borosilicate Glass',
    standard: 'EN 12150 / ASTM C1048',
    category: 'glass',
    youngs_modulus_mpa: 64000,
    poissons_ratio: 0.21,
    yield_strength_mpa: 70,
    ultimate_strength_mpa: 120,
    endurance_limit_mpa: 40,
    density_kg_m3: 2230,
    thermal_conductivity_w_mk: 1.14,
    specific_heat_j_kgk: 830,
    thermal_expansion_1e6_k: 3.3,
    hardness: '6.5 Mohs',
    corrosion_resistance: 'Excellent',
    manufacturing_compatibility: ['Float Tempering', 'Waterjet Cutting', 'IGU Sealing'],
    source_reference: 'EN 572 / Schott Borofloat 33',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 6.2,
    color_hex: '#93C5FD',
    roughness: 0.08,
    metalness: 0.15,
  },
  // Electronic Substrate / Conductor Family
  fr4_copper_pcb: {
    id: 'fr4_copper_pcb',
    name: 'FR-4 Epoxy Laminate + 2oz Electrolytic Copper',
    standard: 'IPC-4101/21 / UL 94V-0',
    category: 'electronic',
    youngs_modulus_mpa: 22000,
    poissons_ratio: 0.19,
    yield_strength_mpa: 280,
    ultimate_strength_mpa: 310,
    endurance_limit_mpa: 110,
    density_kg_m3: 1850,
    thermal_conductivity_w_mk: 0.35,
    specific_heat_j_kgk: 1150,
    thermal_expansion_1e6_k: 14.5,
    hardness: '110 Rockwell M',
    corrosion_resistance: 'High',
    manufacturing_compatibility: ['SMT Reflow', 'Photolithography Etch', 'V-Score Routing'],
    source_reference: 'IPC-2221A / IPC-4101',
    verification_status: 'standard_handbook',
    cost_per_kg_usd: 28.0,
    color_hex: '#166534',
    roughness: 0.35,
    metalness: 0.25,
  },
};

const CUSTOM_MATERIALS: Record<string, MaterialSpec> = {};

export function registerCustomMaterial(spec: MaterialSpec): MaterialSpec {
  const safeSpec: MaterialSpec = {
    ...spec,
    verification_status: spec.verification_status ?? 'user_custom_unverified',
    source_reference: spec.source_reference || 'User-defined custom specification (requires test verification)',
  };
  CUSTOM_MATERIALS[safeSpec.id] = safeSpec;
  return safeSpec;
}

export function listAllMaterials(): MaterialSpec[] {
  return [...Object.values(MATERIAL_LIBRARY), ...Object.values(CUSTOM_MATERIALS)];
}

export function getMaterial(id: string): MaterialSpec {
  return CUSTOM_MATERIALS[id] ?? MATERIAL_LIBRARY[id] ?? MATERIAL_LIBRARY.aisi_4140;
}

export function convertUnit(
  value: number,
  fromUnit: string,
  targetSystem: UnitSystem
): { value: number; unit: string } {
  if (targetSystem === 'SI') {
    return { value, unit: fromUnit };
  }
  switch (fromUnit) {
    case 'mm':
      return { value: Math.round((value / 25.4) * 1000) / 1000, unit: 'in' };
    case 'm':
      return { value: Math.round((value * 3.28084) * 100) / 100, unit: 'ft' };
    case 'm²':
      return { value: Math.round((value * 10.7639) * 100) / 100, unit: 'ft²' };
    case 'kg':
      return { value: Math.round((value * 2.20462) * 100) / 100, unit: 'lb' };
    case 'N':
      return { value: Math.round((value * 0.224809) * 100) / 100, unit: 'lbf' };
    case 'kN':
      return { value: Math.round((value * 0.224809) * 100) / 100, unit: 'kip' };
    case 'N·m':
      return { value: Math.round((value * 0.737562) * 100) / 100, unit: 'lb·ft' };
    case 'MPa':
      return { value: Math.round((value * 145.038) * 10) / 10, unit: 'psi' };
    case 'kPa':
      return { value: Math.round((value * 0.145038) * 100) / 100, unit: 'psi' };
    case '°C':
      return { value: Math.round(((value * 9) / 5 + 32) * 10) / 10, unit: '°F' };
    case 'kW':
      return { value: Math.round((value * 1.34102) * 100) / 100, unit: 'hp' };
    case 'm/s':
      return { value: Math.round((value * 3.28084) * 100) / 100, unit: 'ft/s' };
    default:
      return { value, unit: fromUnit };
  }
}

export function getUniversalDefaultParameters(
  category: string,
  hints: Record<string, number> = {}
): Record<string, TypedParameter> {
  if (category === 'building_bim' || category === 'industrial_facility') {
    return {
      floors: { key: 'floors', label: 'Number of Storeys', value: hints.floors ?? 3, unit: 'levels', discipline: 'architectural', provenance: 'preliminary_assumption', min: 1, max: 30, step: 1, editable: true },
      building_width_m: { key: 'building_width_m', label: 'Building Footprint Width', value: hints.building_width_m ?? 24, unit: 'm', discipline: 'architectural', provenance: 'preliminary_assumption', min: 6, max: 120, step: 1, editable: true },
      building_length_m: { key: 'building_length_m', label: 'Building Footprint Length', value: hints.building_length_m ?? 36, unit: 'm', discipline: 'architectural', provenance: 'preliminary_assumption', min: 8, max: 150, step: 1, editable: true },
      storey_height_m: { key: 'storey_height_m', label: 'Floor-to-Floor Height', value: 3.6, unit: 'm', discipline: 'architectural', provenance: 'preliminary_assumption', min: 2.8, max: 8, step: 0.2, editable: true },
      bay_span_m: { key: 'bay_span_m', label: 'Structural Column Bay Span', value: 6.0, unit: 'm', discipline: 'structural', provenance: 'preliminary_assumption', min: 3.5, max: 18, step: 0.5, editable: true },
      live_load_kpa: { key: 'live_load_kpa', label: 'Floor Imposed Live Load', value: 4.0, unit: 'kPa', discipline: 'structural', provenance: 'preliminary_assumption', min: 1.5, max: 15, step: 0.5, editable: true },
      slab_thickness_mm: { key: 'slab_thickness_mm', label: 'RC Slab Thickness', value: 220, unit: 'mm', discipline: 'structural', provenance: 'preliminary_assumption', min: 140, max: 450, step: 10, editable: true },
      column_size_mm: { key: 'column_size_mm', label: 'RC Column Square Section', value: 400, unit: 'mm', discipline: 'structural', provenance: 'preliminary_assumption', min: 250, max: 900, step: 25, editable: true },
    };
  }

  if (category === 'bridge_structural' || category === 'structural_steel_warehouse' || category === 'universal_structural') {
    const isBridge = category === 'bridge_structural';
    return {
      span_m: { key: 'span_m', label: 'Clear Structural Span', value: hints.span_m ?? (isBridge ? 24 : 18), unit: 'm', discipline: 'structural', provenance: 'preliminary_assumption', min: 4, max: 120, step: 1, editable: true },
      deck_width_m: { key: 'deck_width_m', label: isBridge ? 'Deck / Bridge Width' : 'Bay Spacing Width', value: isBridge ? 8.5 : 6.0, unit: 'm', discipline: 'structural', provenance: 'preliminary_assumption', min: 2, max: 30, step: 0.5, editable: true },
      design_load_kn: { key: 'design_load_kn', label: 'Factored Total Applied Load', value: hints.load_kn ?? 380, unit: 'kN', discipline: 'structural', provenance: 'preliminary_assumption', min: 10, max: 5000, step: 10, editable: true },
      girder_depth_mm: { key: 'girder_depth_mm', label: 'Primary Girder / Truss Depth', value: isBridge ? 1100 : 650, unit: 'mm', discipline: 'structural', provenance: 'preliminary_assumption', min: 200, max: 3000, step: 25, editable: true },
      flange_width_mm: { key: 'flange_width_mm', label: 'Girder Flange Width', value: 320, unit: 'mm', discipline: 'structural', provenance: 'preliminary_assumption', min: 100, max: 800, step: 10, editable: true },
      flange_thick_mm: { key: 'flange_thick_mm', label: 'Girder Flange Thickness', value: 24, unit: 'mm', discipline: 'structural', provenance: 'preliminary_assumption', min: 8, max: 80, step: 2, editable: true },
      web_thick_mm: { key: 'web_thick_mm', label: 'Girder Web Thickness', value: 14, unit: 'mm', discipline: 'structural', provenance: 'preliminary_assumption', min: 6, max: 50, step: 1, editable: true },
    };
  }

  if (category === 'electronics_pcb' || category === 'power_system') {
    return {
      bus_voltage_v: { key: 'bus_voltage_v', label: 'Nominal Bus Voltage', value: hints.voltage_v ?? 48, unit: 'V', discipline: 'electrical', provenance: 'preliminary_assumption', min: 3.3, max: 1500, step: 1, editable: true },
      max_current_a: { key: 'max_current_a', label: 'Continuous Load Current', value: hints.current_a ?? 18, unit: 'A', discipline: 'electrical', provenance: 'preliminary_assumption', min: 0.2, max: 400, step: 0.5, editable: true },
      trace_width_mm: { key: 'trace_width_mm', label: 'Power Trace Width (2oz Cu)', value: 4.5, unit: 'mm', discipline: 'electronics', provenance: 'preliminary_assumption', min: 0.3, max: 25, step: 0.2, editable: true },
      pcb_length_mm: { key: 'pcb_length_mm', label: 'PCB Board Length', value: 160, unit: 'mm', discipline: 'electronics', provenance: 'preliminary_assumption', min: 30, max: 500, step: 5, editable: true },
      pcb_width_mm: { key: 'pcb_width_mm', label: 'PCB Board Width', value: 110, unit: 'mm', discipline: 'electronics', provenance: 'preliminary_assumption', min: 25, max: 400, step: 5, editable: true },
      cable_length_m: { key: 'cable_length_m', label: 'DC Feeder Length', value: 3.5, unit: 'm', discipline: 'electrical', provenance: 'preliminary_assumption', min: 0.2, max: 100, step: 0.5, editable: true },
      heatsink_area_cm2: { key: 'heatsink_area_cm2', label: 'Heatsink Surface Area', value: 420, unit: 'cm²', discipline: 'thermal', provenance: 'preliminary_assumption', min: 40, max: 4000, step: 20, editable: true },
    };
  }

  if (category === 'piping_network' || category === 'hydraulic_system' || category === 'water_treatment_plant') {
    return {
      flow_rate_m3_h: { key: 'flow_rate_m3_h', label: 'Volumetric Flow Rate', value: hints.flow_rate_m3_h ?? 120, unit: 'm³/h', discipline: 'fluid_mechanics', provenance: 'preliminary_assumption', min: 1, max: 5000, step: 5, editable: true },
      pipe_dn_mm: { key: 'pipe_dn_mm', label: 'Nominal Pipe ID', value: 150, unit: 'mm', discipline: 'fluid_mechanics', provenance: 'preliminary_assumption', min: 20, max: 1200, step: 10, editable: true },
      pipe_wall_mm: { key: 'pipe_wall_mm', label: 'Pipe Wall Thickness', value: 7.1, unit: 'mm', discipline: 'mechanical', provenance: 'preliminary_assumption', min: 2, max: 40, step: 0.5, editable: true },
      run_length_m: { key: 'run_length_m', label: 'Equivalent Piping Run Length', value: 85, unit: 'm', discipline: 'fluid_mechanics', provenance: 'preliminary_assumption', min: 5, max: 2000, step: 5, editable: true },
      elevation_head_m: { key: 'elevation_head_m', label: 'Static Elevation Head', value: 12, unit: 'm', discipline: 'hydraulic', provenance: 'preliminary_assumption', min: 0, max: 150, step: 1, editable: true },
      design_pressure_mpa: { key: 'design_pressure_mpa', label: 'Line Design Pressure', value: hints.pressure_mpa ?? 1.6, unit: 'MPa', discipline: 'chemical_process', provenance: 'preliminary_assumption', min: 0.2, max: 25, step: 0.1, editable: true },
    };
  }

  if (category === 'robotic_manipulator') {
    return {
      reach_mm: { key: 'reach_mm', label: 'Horizontal Arm Reach', value: 1250, unit: 'mm', discipline: 'robotics', provenance: 'preliminary_assumption', min: 250, max: 4000, step: 50, editable: true },
      payload_kg: { key: 'payload_kg', label: 'End-Effector Payload Mass', value: 15, unit: 'kg', discipline: 'robotics', provenance: 'preliminary_assumption', min: 0.5, max: 500, step: 1, editable: true },
      dof_count: { key: 'dof_count', label: 'Articulated Axes (DOF)', value: 6, unit: 'axes', discipline: 'mechatronics', provenance: 'preliminary_assumption', min: 2, max: 7, step: 1, editable: true },
      link_od_mm: { key: 'link_od_mm', label: 'Primary Arm Tube OD', value: 110, unit: 'mm', discipline: 'mechanical', provenance: 'preliminary_assumption', min: 30, max: 300, step: 5, editable: true },
      link_wall_mm: { key: 'link_wall_mm', label: 'Arm Tube Wall Thickness', value: 6, unit: 'mm', discipline: 'mechanical', provenance: 'preliminary_assumption', min: 2, max: 25, step: 0.5, editable: true },
      joint_speed_deg_s: { key: 'joint_speed_deg_s', label: 'Max Joint Angular Rate', value: 140, unit: 'deg/s', discipline: 'control', provenance: 'preliminary_assumption', min: 20, max: 400, step: 10, editable: true },
    };
  }

  if (category === 'solar_wind_energy') {
    return {
      rated_power_kw: { key: 'rated_power_kw', label: 'Rated Array / Turbine Power', value: hints.power_kw ?? 50, unit: 'kW', discipline: 'power_systems', provenance: 'preliminary_assumption', min: 1, max: 5000, step: 5, editable: true },
      rotor_or_array_span_m: { key: 'rotor_or_array_span_m', label: 'Array Span / Rotor Diameter', value: 14, unit: 'm', discipline: 'structural', provenance: 'preliminary_assumption', min: 2, max: 120, step: 1, editable: true },
      wind_speed_m_s: { key: 'wind_speed_m_s', label: 'Design Gust / Rated Wind Speed', value: 32, unit: 'm/s', discipline: 'structural', provenance: 'preliminary_assumption', min: 5, max: 65, step: 1, editable: true },
      mast_height_m: { key: 'mast_height_m', label: 'Support Mast / Rack Height', value: 6.5, unit: 'm', discipline: 'structural', provenance: 'preliminary_assumption', min: 1, max: 110, step: 0.5, editable: true },
    };
  }

  if (category === 'aerospace_marine' || category === 'automotive_chassis') {
    const isAero = category === 'aerospace_marine';
    return {
      span_mm: { key: 'span_mm', label: isAero ? 'Wing / Hull Span' : 'Chassis Wheelbase', value: isAero ? 3200 : 2750, unit: 'mm', discipline: isAero ? 'aerospace' : 'automotive', provenance: 'preliminary_assumption', min: 500, max: 30000, step: 50, editable: true },
      chord_mm: { key: 'chord_mm', label: isAero ? 'Mean Aerodynamic Chord / Beam' : 'Chassis Track Width', value: isAero ? 620 : 1550, unit: 'mm', discipline: isAero ? 'aerospace' : 'automotive', provenance: 'preliminary_assumption', min: 150, max: 6000, step: 25, editable: true },
      design_load_kn: { key: 'design_load_kn', label: isAero ? 'Peak Lift / Hydrostatic Load' : 'Peak Cornering/Bump Load', value: hints.load_kn ?? 18, unit: 'kN', discipline: 'structural', provenance: 'preliminary_assumption', min: 0.5, max: 2000, step: 1, editable: true },
      spar_depth_mm: { key: 'spar_depth_mm', label: 'Primary Spar / Rail Depth', value: 95, unit: 'mm', discipline: 'structural', provenance: 'preliminary_assumption', min: 20, max: 600, step: 5, editable: true },
      speed_m_s: { key: 'speed_m_s', label: 'Design Cruise Speed', value: 42, unit: 'm/s', discipline: 'fluid_mechanics', provenance: 'preliminary_assumption', min: 2, max: 300, step: 2, editable: true },
    };
  }

  // Universal parametric fallback (for novel / unfamiliar domains like agricultural harvester, magnetic bearing, drone dock, etc.)
  return {
    envelope_length_mm: { key: 'envelope_length_mm', label: 'Primary System Length', value: 950, unit: 'mm', discipline: 'mechanical', provenance: 'preliminary_assumption', min: 50, max: 50000, step: 25, editable: true },
    envelope_width_mm: { key: 'envelope_width_mm', label: 'Primary System Width', value: 620, unit: 'mm', discipline: 'mechanical', provenance: 'preliminary_assumption', min: 50, max: 50000, step: 25, editable: true },
    envelope_height_mm: { key: 'envelope_height_mm', label: 'Primary System Height', value: 480, unit: 'mm', discipline: 'mechanical', provenance: 'preliminary_assumption', min: 50, max: 50000, step: 25, editable: true },
    design_load_n: { key: 'design_load_n', label: 'Primary Design Load', value: (hints.load_kn ?? 6.5) * 1000, unit: 'N', discipline: 'structural', provenance: 'preliminary_assumption', min: 50, max: 5000000, step: 100, editable: true },
    rated_power_kw: { key: 'rated_power_kw', label: 'Auxiliary / Drive Power', value: hints.power_kw ?? 4.5, unit: 'kW', discipline: 'electrical', provenance: 'preliminary_assumption', min: 0.05, max: 5000, step: 0.5, editable: true },
    wall_thickness_mm: { key: 'wall_thickness_mm', label: 'Primary Structural Wall Thickness', value: 10, unit: 'mm', discipline: 'mechanical', provenance: 'preliminary_assumption', min: 2, max: 200, step: 1, editable: true },
  };
}

export function getDefaultParameters(domain: DomainType): DesignParameters {
  const defaultMaterial =
    domain === 'pressure_vessel'
      ? 'astm_a516_gr70'
      : domain === 'heat_exchanger' || domain === 'piping_network' || domain === 'water_treatment_plant'
        ? 'aisi_316l'
        : domain === 'cantilever_bracket' || domain === 'robotic_manipulator' || domain === 'aerospace_marine'
          ? 'al_7075_t6'
          : domain === 'building_bim'
            ? 'concrete_c30_37'
            : domain === 'bridge_structural' || domain === 'structural_steel_warehouse' || domain === 'solar_wind_energy'
              ? 's355_structural_steel'
              : domain === 'electronics_pcb' || domain === 'power_system'
                ? 'fr4_copper_pcb'
                : domain === 'gearbox_reducer'
                  ? '20mncr5'
                  : 'aisi_4140';

  const base: DesignParameters = {
    domain_type: domain,
    project_category: domain,
    unit_system: 'SI',
    material_id: defaultMaterial,
    housing_material_id:
      domain === 'gearbox_reducer'
        ? 'en_gjl_250'
        : domain === 'building_bim'
          ? 's355_structural_steel'
          : domain === 'electronics_pcb'
            ? 'al_6061_t6'
            : 'astm_a516_gr70',
    // Gearbox defaults (15 kW, 1450 RPM, 3.6:1 reducer)
    power_kw: 15,
    input_rpm: 1450,
    gear_ratio: 3.6,
    module_mm: 3.5,
    pinion_teeth: 20,
    face_width_mm: 48,
    helix_angle_deg: 12,
    pressure_angle_deg: 20,
    input_shaft_diam_mm: 38,
    output_shaft_diam_mm: 52,
    bearing_span_mm: 165,
    housing_wall_mm: 14,
    target_life_hours: 20000,
    ambient_temp_c: 28,
    // Bracket defaults
    load_n: 18500,
    arm_length_mm: 320,
    beam_height_mm: 110,
    beam_width_mm: 75,
    web_thickness_mm: 12,
    flange_thickness_mm: 14,
    bolt_count: 4,
    bolt_diam_mm: 14,
    fillet_radius_mm: 12,
    // Pressure vessel defaults
    design_pressure_mpa: 2.4,
    internal_diameter_mm: 760,
    cylindrical_length_mm: 1600,
    shell_thickness_mm: 14,
    head_thickness_mm: 14,
    corrosion_allowance_mm: 2.0,
    weld_efficiency: 0.85,
    design_temp_c: 150,
    nozzle_diam_mm: 110,
    // Heat exchanger defaults
    heat_duty_kw: 180,
    hot_inlet_c: 115,
    hot_outlet_c: 68,
    cold_inlet_c: 22,
    cold_outlet_c: 48,
    mass_flow_kg_s: 2.8,
    tube_od_mm: 19.05,
    tube_wall_mm: 1.65,
    tube_length_mm: 2200,
    tube_count: 52,
    shell_id_mm: 340,
    baffle_spacing_mm: 220,
  };

  if (!['gearbox_reducer', 'cantilever_bracket', 'pressure_vessel', 'heat_exchanger'].includes(domain)) {
    base.universal_params = getUniversalDefaultParameters(domain);
  }
  return base;
}

export const STANDARDS_CATALOG = [
  { code: 'ISO 6336 / AGMA 2001-D04', title: 'Calculation of Load Capacity of Spur and Helical Gears', domain: 'gearbox_reducer', key_limits: 'Bending SF >= 1.50, Contact/Pitting SF >= 1.25' },
  { code: 'DIN 743 / ASME B106.1M', title: 'Calculation of Load Capacity of Shafts and Axles', domain: 'gearbox_reducer', key_limits: 'Fatigue SF >= 1.60, Critical speed margin >= 25%' },
  { code: 'ISO 281:2007', title: 'Rolling Bearings — Dynamic Load Ratings and Rating Life', domain: 'gearbox_reducer', key_limits: 'Industrial continuous duty L10h >= Target Design Life' },
  { code: 'ISO 286-1 / ASME Y14.5-2018', title: 'Limits, Fits and Geometric Dimensioning & Tolerancing', domain: 'all', key_limits: 'Datum reference frame A|B|C; RSS stackup within assembly envelope' },
  { code: 'ASME BPVC Section VIII Div. 1', title: 'Rules for Construction of Pressure Vessels', domain: 'pressure_vessel', key_limits: 'Allowable membrane stress S = min(Su/3.5, 2*Sy/3); t >= t_req + CA' },
  { code: 'TEMA Class R / ASME Sec VIII', title: 'Standards of the Tubular Exchanger Manufacturers Association', domain: 'heat_exchanger', key_limits: 'Tube velocity 0.8–3.5 m/s, Shell ΔP <= 70 kPa, Thermal margin >= 10%' },
  { code: 'Eurocode 3 (EN 1993) / AISC 360', title: 'Design of Steel Structures, Bridges & Brackets', domain: 'structural', key_limits: 'Von Mises yield SF >= 1.67, Deflection <= L/300, Buckling SF >= 2.0' },
  { code: 'Eurocode 2 (EN 1992) / ACI 318', title: 'Design of Reinforced Concrete Structures & Foundations', domain: 'building_bim', key_limits: 'Concrete slab & column utilization <= 100%, Bearing pressure <= 250 kPa' },
  { code: 'ASHRAE 90.1 / CIBSE / NFPA 13', title: 'Building MEP HVAC Sizing, Electrical Demand & Sprinkler Spacing', domain: 'building_bim', key_limits: 'Cooling >= 110 W/m², Sprinkler coverage <= 12 m²/head' },
  { code: 'IPC-2221A / IEC 60364 / IEEE 141', title: 'PCB Conductor Sizing, Trace Temp Rise & Electrical Drop', domain: 'electronics_pcb', key_limits: 'DC voltage drop <= 3%, Trace ΔT <= 20°C' },
  { code: 'ASME B31.3 / Darcy-Weisbach', title: 'Process Piping Wall Thickness & Hydraulic Velocity Limits', domain: 'piping_network', key_limits: 'Pipe wall t >= t_req, Fluid velocity 0.6–3.5 m/s' },
  { code: 'ISO 10218-1 / ISO 13849', title: 'Industrial Robots & Manipulator Safety Requirements', domain: 'robotic_manipulator', key_limits: 'Link deflection <= 0.5 mm, Actuator torque margin >= 1.50' },
  { code: 'IEC 61400 / ASCE 7-22', title: 'Wind & Solar Support Structure Wind Loading', domain: 'solar_wind_energy', key_limits: 'Wind overturning & mast bending SF >= 1.67' },
];
