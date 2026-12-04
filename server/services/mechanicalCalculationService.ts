import type {
  CalculationEntry,
  CalculationSuite,
  DesignParameters,
  UnitSystem,
} from '../../src/types/engineering.js';
import { convertUnit, getMaterial, getUniversalDefaultParameters } from './materialLibrary.js';

const STANDARD_MODULES = [1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 8, 10, 12];

export function snapStandardModule(m: number): number {
  let best = STANDARD_MODULES[0];
  let minDiff = Math.abs(m - best);
  for (const cand of STANDARD_MODULES) {
    const d = Math.abs(m - cand);
    if (d < minDiff) {
      minDiff = d;
      best = cand;
    }
  }
  return best;
}

const BEARING_CATALOG = [
  { designation: '6205', bore_mm: 25, od_mm: 52, width_mm: 15, C_n: 14800, C0_n: 7800 },
  { designation: '6206', bore_mm: 30, od_mm: 62, width_mm: 16, C_n: 20300, C0_n: 11200 },
  { designation: '6207', bore_mm: 35, od_mm: 72, width_mm: 17, C_n: 27000, C0_n: 15300 },
  { designation: '6208', bore_mm: 40, od_mm: 80, width_mm: 18, C_n: 30700, C0_n: 19000 },
  { designation: '6308', bore_mm: 40, od_mm: 90, width_mm: 23, C_n: 42300, C0_n: 24000 },
  { designation: '6209', bore_mm: 45, od_mm: 85, width_mm: 19, C_n: 33200, C0_n: 21600 },
  { designation: '6309', bore_mm: 45, od_mm: 100, width_mm: 25, C_n: 55300, C0_n: 31500 },
  { designation: '6210', bore_mm: 50, od_mm: 90, width_mm: 20, C_n: 37100, C0_n: 23200 },
  { designation: '6310', bore_mm: 50, od_mm: 110, width_mm: 27, C_n: 65000, C0_n: 38000 },
  { designation: '6311', bore_mm: 55, od_mm: 120, width_mm: 29, C_n: 74100, C0_n: 45000 },
  { designation: '6312', bore_mm: 60, od_mm: 130, width_mm: 31, C_n: 85200, C0_n: 52000 },
  { designation: '6314', bore_mm: 70, od_mm: 150, width_mm: 35, C_n: 104000, C0_n: 68000 },
  { designation: '6316', bore_mm: 80, od_mm: 170, width_mm: 39, C_n: 124000, C0_n: 86500 },
];

export function selectBearingForShaft(shaftDiamMm: number, radialLoadN: number, axialLoadN: number, rpm: number, targetHours: number) {
  const candidates = BEARING_CATALOG.filter((b) => b.bore_mm >= shaftDiamMm - 3);
  const pool = candidates.length > 0 ? candidates : [BEARING_CATALOG[BEARING_CATALOG.length - 1]];
  const P = 0.56 * radialLoadN + 1.4 * axialLoadN;
  const equivLoad = Math.max(P, radialLoadN, 100);

  for (const b of pool) {
    const l10_revs = Math.pow(b.C_n / equivLoad, 3) * 1e6;
    const l10h = l10_revs / (60 * Math.max(rpm, 1));
    if (l10h >= targetHours) {
      return { bearing: b, equivLoadN: equivLoad, l10h };
    }
  }
  const last = pool[pool.length - 1];
  const l10h = (Math.pow(last.C_n / equivLoad, 3) * 1e6) / (60 * Math.max(rpm, 1));
  return { bearing: last, equivLoadN: equivLoad, l10h };
}

function round(v: number, digits = 2): number {
  const f = Math.pow(10, digits);
  return Math.round(v * f) / f;
}

function numParam(params: DesignParameters, key: string, fallback: number): number {
  const up = params.universal_params?.[key]?.value;
  if (typeof up === 'number' && Number.isFinite(up)) return up;
  if (typeof up === 'string' && !Number.isNaN(Number(up))) return Number(up);
  return fallback;
}

function enrichEntries(entries: CalculationEntry[]): CalculationEntry[] {
  return entries.map((e) => {
    const imp = convertUnit(e.value, e.unit, 'Imperial');
    const imperialStr = imp.unit !== e.unit ? `${imp.value} ${imp.unit}` : undefined;
    return {
      ...e,
      imperial_value: e.imperial_value ?? imperialStr,
      sensitivity_pct_per_10pct_change: e.sensitivity_pct_per_10pct_change ?? (e.safety_factor !== null ? 10 : 5),
    };
  });
}

export function runDeterministicCalculations(params: DesignParameters): CalculationSuite {
  const mat = getMaterial(params.material_id);
  const housingMat = getMaterial(params.housing_material_id);
  const unitSystem: UnitSystem = params.unit_system ?? 'SI';
  const entries: CalculationEntry[] = [];
  const criticalFailures: string[] = [];
  const category = params.project_category || params.domain_type;

  // 1. LEGACY GEARBOX REDUCER (PRESERVED VERBATIM)
  if (category === 'gearbox_reducer') {
    const P_kw = Math.max(0.1, params.power_kw);
    const n1 = Math.max(10, params.input_rpm);
    const ratio = Math.max(1.1, params.gear_ratio);
    const z1 = Math.max(14, Math.round(params.pinion_teeth));
    const z2 = Math.max(z1 + 2, Math.round(z1 * ratio));
    const actualRatio = z2 / z1;
    const n2 = n1 / actualRatio;
    const m_n = Math.max(1.25, params.module_mm);
    const betaRad = (params.helix_angle_deg * Math.PI) / 180;
    const alphaRad = (params.pressure_angle_deg * Math.PI) / 180;
    const m_t = m_n / Math.cos(betaRad);

    const d1 = m_t * z1;
    const d2 = m_t * z2;
    const centerDist = 0.5 * (d1 + d2);
    const b = Math.max(10, params.face_width_mm);

    const T1_nm = (9549.3 * P_kw) / n1;
    const T2_nm = T1_nm * actualRatio * 0.98;
    const Ft = (2000 * T1_nm) / d1;
    const Fr = (Ft * Math.tan(alphaRad)) / Math.cos(betaRad);
    const Fa = Ft * Math.tan(betaRad);
    const v_ms = (Math.PI * d1 * n1) / 60000;

    const Ka = 1.25;
    const Kv = 1 + (v_ms * 0.045);
    const Km = 1.15 + 0.002 * b;
    const Y_j = 0.32 + 0.003 * Math.min(z1, 40);
    const sigma_b = ((Ft * Ka * Kv * Km) / (b * m_n * Y_j));
    const allowable_b = mat.endurance_limit_mpa * 0.85;
    const sf_bending = allowable_b / Math.max(sigma_b, 0.1);

    const E_eff = mat.youngs_modulus_mpa / (2 * (1 - Math.pow(mat.poissons_ratio, 2)));
    const Ze = Math.sqrt(E_eff / Math.PI);
    const Z_i = (Math.cos(alphaRad) * Math.sin(alphaRad) / 2) * (actualRatio / (actualRatio + 1));
    const sigma_H = Ze * Math.sqrt(((Ft * Ka * Kv * Km) / (b * d1 * Z_i)));
    const allowable_H = mat.category === 'steel' && mat.id === '20mncr5' ? 1450 : mat.ultimate_strength_mpa * 1.05;
    const sf_contact = allowable_H / Math.max(sigma_H, 0.1);

    const span = Math.max(80, params.bearing_span_mm);
    const F_res_in = Math.sqrt(Ft * Ft + Fr * Fr);
    const M_in_nmm = (F_res_in * span) / 4;
    const d_in = Math.max(12, params.input_shaft_diam_mm);
    const sigma_bend_in = (32 * M_in_nmm) / (Math.PI * Math.pow(d_in, 3));
    const tau_tor_in = (16 * T1_nm * 1000) / (Math.PI * Math.pow(d_in, 3));
    const kf_keyway = 1.65;
    const sigma_vm_in = Math.sqrt(Math.pow(kf_keyway * sigma_bend_in, 2) + 3 * Math.pow(tau_tor_in, 2));
    const sf_shaft_in = mat.endurance_limit_mpa / Math.max(sigma_vm_in, 0.1);

    const M_out_nmm = (F_res_in * span) / 4;
    const d_out = Math.max(16, params.output_shaft_diam_mm);
    const sigma_bend_out = (32 * M_out_nmm) / (Math.PI * Math.pow(d_out, 3));
    const tau_tor_out = (16 * T2_nm * 1000) / (Math.PI * Math.pow(d_out, 3));
    const sigma_vm_out = Math.sqrt(Math.pow(kf_keyway * sigma_bend_out, 2) + 3 * Math.pow(tau_tor_out, 2));
    const sf_shaft_out = mat.endurance_limit_mpa / Math.max(sigma_vm_out, 0.1);

    const G_mpa = mat.youngs_modulus_mpa / (2 * (1 + mat.poissons_ratio));
    const J_in = (Math.PI * Math.pow(d_in, 4)) / 32;
    const theta_in_deg_m = ((T1_nm * 1000 * 1000) / (G_mpa * J_in)) * (180 / Math.PI);
    const I_in = (Math.PI * Math.pow(d_in, 4)) / 64;
    const m_pinion_kg = (Math.PI * Math.pow(d1 / 2000, 2) * (b / 1000)) * mat.density_kg_m3;
    const k_shaft = (48 * mat.youngs_modulus_mpa * I_in) / Math.pow(span, 3);
    const delta_stat_m = (Math.max(m_pinion_kg, 0.5) * 9.81) / (k_shaft * 1000);
    const n_crit_rpm = (30 / Math.PI) * Math.sqrt(9.81 / Math.max(delta_stat_m, 1e-9));

    const bearingReactionIn = F_res_in / 2;
    const bearingIn = selectBearingForShaft(d_in, bearingReactionIn, Fa * 0.5, n1, params.target_life_hours);
    const bearingOut = selectBearingForShaft(d_out, bearingReactionIn, Fa * 0.5, n2, params.target_life_hours);

    const meshLossW = P_kw * 1000 * 0.018;
    const bearingLossW = 4 * 0.0015 * bearingReactionIn * (Math.PI * d_in * n1 / 60000);
    const totalHeatW = meshLossW + bearingLossW;
    const isoVg = v_ms > 10 ? 150 : v_ms > 4 ? 220 : 320;

    entries.push(
      { id: 'calc-t1', discipline: 'power_transmission', module: 'Gear Design', name: 'Input Pinion Torque (T1)', equation: 'T1 = 9549.3 × P / n1', inputs_summary: `P=${P_kw} kW, n1=${n1} rpm`, value: round(T1_nm, 2), unit: 'N·m', allowable: null, safety_factor: null, sensitivity_pct_per_10pct_change: 10, status: 'pass', standard_ref: 'ISO 6336 / Basic Mechanics', provenance: 'deterministic_calculation' },
      { id: 'calc-cd', discipline: 'power_transmission', module: 'Gear Design', name: 'Gear Pair Center Distance (a)', equation: 'a = m_t × (z1 + z2) / 2', inputs_summary: `m_n=${m_n} mm, β=${params.helix_angle_deg}°, z1=${z1}, z2=${z2}`, value: round(centerDist, 2), unit: 'mm', allowable: null, safety_factor: null, sensitivity_pct_per_10pct_change: 10, status: 'pass', standard_ref: 'ISO 53 / ISO 21771', provenance: 'deterministic_calculation' },
      { id: 'calc-gear-bend', discipline: 'power_transmission', module: 'Gear Design', name: 'Pinion Root Bending Stress (σ_F)', equation: 'σ_F = (Ft × Ka × Kv × Km) / (b × m_n × J)', inputs_summary: `Ft=${round(Ft, 0)} N, b=${b} mm, m_n=${m_n} mm`, value: round(sigma_b, 1), unit: 'MPa', allowable: round(allowable_b, 1), safety_factor: round(sf_bending, 2), sensitivity_pct_per_10pct_change: -18, status: sf_bending >= 1.5 ? 'pass' : sf_bending >= 1.2 ? 'warning' : 'fail', standard_ref: 'AGMA 2001-D04 / ISO 6336-3', provenance: 'deterministic_calculation' },
      { id: 'calc-gear-contact', discipline: 'power_transmission', module: 'Gear Design', name: 'Hertzian Pitting Contact Stress (σ_H)', equation: 'σ_H = Ze × √((Ft × Ka × Kv × Km) / (b × d1 × I))', inputs_summary: `d1=${round(d1, 1)} mm, E=${mat.youngs_modulus_mpa} MPa`, value: round(sigma_H, 1), unit: 'MPa', allowable: round(allowable_H, 1), safety_factor: round(sf_contact, 2), sensitivity_pct_per_10pct_change: -9, status: sf_contact >= 1.25 ? 'pass' : sf_contact >= 1.05 ? 'warning' : 'fail', standard_ref: 'AGMA 2001-D04 / ISO 6336-2', provenance: 'deterministic_calculation' },
      { id: 'calc-shaft-in', discipline: 'machine_design', module: 'Shaft Design', name: 'Input Shaft Fatigue Stress (σ_vM)', equation: 'σ_vM = √((Kf·σ_b)² + 3·τ²)', inputs_summary: `d_in=${d_in} mm, span=${span} mm, Kf=${kf_keyway}`, value: round(sigma_vm_in, 1), unit: 'MPa', allowable: round(mat.endurance_limit_mpa, 1), safety_factor: round(sf_shaft_in, 2), sensitivity_pct_per_10pct_change: 30, status: sf_shaft_in >= 1.6 ? 'pass' : sf_shaft_in >= 1.25 ? 'warning' : 'fail', standard_ref: 'DIN 743 / ASME B106.1M', provenance: 'deterministic_calculation' },
      { id: 'calc-shaft-out', discipline: 'machine_design', module: 'Shaft Design', name: 'Output Shaft Fatigue Stress (σ_vM)', equation: 'σ_vM = √((Kf·σ_b)² + 3·τ²)', inputs_summary: `d_out=${d_out} mm, T2=${round(T2_nm, 1)} N·m`, value: round(sigma_vm_out, 1), unit: 'MPa', allowable: round(mat.endurance_limit_mpa, 1), safety_factor: round(sf_shaft_out, 2), sensitivity_pct_per_10pct_change: 30, status: sf_shaft_out >= 1.6 ? 'pass' : sf_shaft_out >= 1.25 ? 'warning' : 'fail', standard_ref: 'DIN 743 / ASME B106.1M', provenance: 'deterministic_calculation' },
      { id: 'calc-shaft-crit', discipline: 'machine_design', module: 'Shaft Design', name: 'Input Shaft First Critical Speed (n_cr)', equation: 'n_cr = (30/π) × √(g / δ_static)', inputs_summary: `n_op=${n1} rpm, k=${round(k_shaft, 0)} N/mm`, value: round(n_crit_rpm, 0), unit: 'rpm', allowable: round(n1 * 1.25, 0), safety_factor: round(n_crit_rpm / n1, 2), sensitivity_pct_per_10pct_change: 20, status: n_crit_rpm >= n1 * 1.25 ? 'pass' : 'fail', standard_ref: 'DIN 743 / Rotor Dynamics', provenance: 'deterministic_calculation' },
      { id: 'calc-bearing-in', discipline: 'tribology', module: 'Bearing Selection', name: `Input Bearing ${bearingIn.bearing.designation} Rating Life (L10h)`, equation: 'L10h = (10⁶ / 60n) × (C / P)³', inputs_summary: `C=${bearingIn.bearing.C_n} N, P=${round(bearingIn.equivLoadN, 0)} N`, value: round(bearingIn.l10h, 0), unit: 'hrs', allowable: params.target_life_hours, safety_factor: round(bearingIn.l10h / params.target_life_hours, 2), sensitivity_pct_per_10pct_change: 30, status: bearingIn.l10h >= params.target_life_hours ? 'pass' : bearingIn.l10h >= params.target_life_hours * 0.8 ? 'warning' : 'fail', standard_ref: 'ISO 281:2007', provenance: 'deterministic_calculation' },
      { id: 'calc-bearing-out', discipline: 'tribology', module: 'Bearing Selection', name: `Output Bearing ${bearingOut.bearing.designation} Rating Life (L10h)`, equation: 'L10h = (10⁶ / 60n) × (C / P)³', inputs_summary: `C=${bearingOut.bearing.C_n} N, n2=${round(n2, 0)} rpm`, value: round(bearingOut.l10h, 0), unit: 'hrs', allowable: params.target_life_hours, safety_factor: round(bearingOut.l10h / params.target_life_hours, 2), sensitivity_pct_per_10pct_change: 30, status: bearingOut.l10h >= params.target_life_hours ? 'pass' : 'warning', standard_ref: 'ISO 281:2007', provenance: 'deterministic_calculation' },
      { id: 'calc-lube', discipline: 'tribology', module: 'Lubrication', name: 'Thermal Churning & Mesh Power Loss', equation: 'Q_loss = P_mesh + P_bearing', inputs_summary: `v_pitch=${round(v_ms, 2)} m/s, Rec. Oil ISO VG ${isoVg}`, value: round(totalHeatW, 1), unit: 'W', allowable: null, safety_factor: null, sensitivity_pct_per_10pct_change: 10, status: 'pass', standard_ref: 'ISO 3448 / AGMA 925', provenance: 'deterministic_calculation' }
    );

    if (sf_bending < 1.5) criticalFailures.push(`Gear bending SF (${round(sf_bending, 2)}) < 1.50`);
    if (sf_contact < 1.25) criticalFailures.push(`Gear contact pitting SF (${round(sf_contact, 2)}) < 1.25`);
    if (sf_shaft_in < 1.6) criticalFailures.push(`Input shaft fatigue SF (${round(sf_shaft_in, 2)}) < 1.60`);
    if (sf_shaft_out < 1.6) criticalFailures.push(`Output shaft fatigue SF (${round(sf_shaft_out, 2)}) < 1.60`);
    if (bearingIn.l10h < params.target_life_hours) criticalFailures.push(`Input bearing L10h (${round(bearingIn.l10h, 0)}h) < ${params.target_life_hours}h`);

    const minSf = Math.min(sf_bending, sf_contact, sf_shaft_in, sf_shaft_out);
    return {
      domain_type: params.domain_type,
      disciplines_evaluated: ['power_transmission', 'machine_design', 'tribology', 'thermal'],
      unit_system: unitSystem,
      overall_status: criticalFailures.length > 0 ? 'fail' : minSf < 1.75 ? 'warning' : 'pass',
      minimum_safety_factor: round(minSf, 2),
      critical_failure_reasons: criticalFailures,
      entries: enrichEntries(entries),
      summary_metrics: {
        input_torque_nm: round(T1_nm, 2),
        output_torque_nm: round(T2_nm, 2),
        actual_ratio: round(actualRatio, 3),
        center_distance_mm: round(centerDist, 2),
        pitch_velocity_m_s: round(v_ms, 2),
        pinion_pitch_diam_mm: round(d1, 2),
        gear_pitch_diam_mm: round(d2, 2),
        z1,
        z2,
        input_bearing: bearingIn.bearing.designation,
        output_bearing: bearingOut.bearing.designation,
        recommended_iso_vg: `ISO VG ${isoVg}`,
        shaft_twist_deg_m: round(theta_in_deg_m, 3),
        heat_loss_w: round(totalHeatW, 1),
        housing_material: housingMat.name,
      },
      uncertainty_notes: ['AGMA application factor Ka=1.25 assumes uniform-to-moderate shock; verify driven machine shock spectrum before release.'],
      provenance: 'deterministic_calculation',
    };
  }

  // 2. LEGACY CANTILEVER BRACKET (PRESERVED VERBATIM)
  if (category === 'cantilever_bracket') {
    const F = Math.max(100, params.load_n);
    const L = Math.max(50, params.arm_length_mm);
    const H = Math.max(40, params.beam_height_mm);
    const B = Math.max(30, params.beam_width_mm);
    const tw = Math.max(4, params.web_thickness_mm);
    const tf = Math.max(4, params.flange_thickness_mm);
    const r_f = Math.max(2, params.fillet_radius_mm);

    const hw = Math.max(10, H - 2 * tf);
    const I_xx = (B * Math.pow(H, 3) - (B - tw) * Math.pow(hw, 3)) / 12;
    const M_max = F * L;
    const Kt = 1 + 0.5 * Math.sqrt(tf / Math.max(r_f, 1));
    const sigma_bend = ((M_max * (H / 2)) / Math.max(I_xx, 1)) * Kt;
    const tau_shear = F / (hw * tw);
    const sigma_vm = Math.sqrt(sigma_bend * sigma_bend + 3 * tau_shear * tau_shear);
    const sf_yield = mat.yield_strength_mpa / Math.max(sigma_vm, 0.1);
    const tip_deflection = (F * Math.pow(L, 3)) / (3 * mat.youngs_modulus_mpa * Math.max(I_xx, 1));
    const max_allow_defl = L / 300;

    const nBolts = Math.max(2, params.bolt_count);
    const dBolt = Math.max(6, params.bolt_diam_mm);
    const A_bolt = (Math.PI * Math.pow(dBolt * 0.85, 2)) / 4;
    const F_shear_bolt = F / nBolts;
    const F_tens_bolt = M_max / (Math.max(nBolts / 2, 1) * (H * 1.15));
    const sigma_bolt_eq = Math.sqrt(Math.pow(F_tens_bolt / A_bolt, 2) + 3 * Math.pow(F_shear_bolt / A_bolt, 2));
    const boltAllowable = 640;
    const sf_bolt = boltAllowable / Math.max(sigma_bolt_eq, 0.1);

    entries.push(
      { id: 'calc-brk-bend', discipline: 'structural', module: 'Structural Mechanics', name: 'Root Bending + Fillet Stress Concentration (σ_vM)', equation: 'σ_vM = √((Kt·M·c / I_xx)² + 3·τ²)', inputs_summary: `F=${F} N, L=${L} mm, H=${H} mm, Kt=${round(Kt, 2)}`, value: round(sigma_vm, 1), unit: 'MPa', allowable: round(mat.yield_strength_mpa / 1.67, 1), safety_factor: round(sf_yield, 2), sensitivity_pct_per_10pct_change: 22, status: sf_yield >= 1.67 ? 'pass' : sf_yield >= 1.25 ? 'warning' : 'fail', standard_ref: 'AISC 360 / Roark Formulas', provenance: 'deterministic_calculation' },
      { id: 'calc-brk-defl', discipline: 'structural', module: 'Structural Mechanics', name: 'Cantilever Tip Deflection (δ_max)', equation: 'δ = F·L³ / (3·E·I_xx)', inputs_summary: `E=${mat.youngs_modulus_mpa} MPa, I_xx=${round(I_xx / 1e4, 1)} cm⁴`, value: round(tip_deflection, 3), unit: 'mm', allowable: round(max_allow_defl, 3), safety_factor: round(max_allow_defl / Math.max(tip_deflection, 1e-4), 2), sensitivity_pct_per_10pct_change: 30, status: tip_deflection <= max_allow_defl ? 'pass' : 'fail', standard_ref: 'Eurocode 3 Serviceability (L/300)', provenance: 'deterministic_calculation' },
      { id: 'calc-brk-bolt', discipline: 'mechanical', module: 'Fastener Mechanics', name: `Mounting Bolt Combined Stress (${nBolts}× M${dBolt} Cl.8.8)`, equation: 'σ_eq = √(σ_t² + 3·τ_s²)', inputs_summary: `Ft=${round(F_tens_bolt, 0)} N/bolt, Fs=${round(F_shear_bolt, 0)} N/bolt`, value: round(sigma_bolt_eq, 1), unit: 'MPa', allowable: boltAllowable, safety_factor: round(sf_bolt, 2), sensitivity_pct_per_10pct_change: 20, status: sf_bolt >= 1.5 ? 'pass' : 'fail', standard_ref: 'VDI 2230 / ISO 898-1', provenance: 'deterministic_calculation' }
    );

    if (sf_yield < 1.67) criticalFailures.push(`Bracket yield SF (${round(sf_yield, 2)}) < 1.67`);
    if (tip_deflection > max_allow_defl) criticalFailures.push(`Tip deflection (${round(tip_deflection, 2)} mm) > L/300 (${round(max_allow_defl, 2)} mm)`);
    if (sf_bolt < 1.5) criticalFailures.push(`Mounting bolt SF (${round(sf_bolt, 2)}) < 1.50`);

    const minSf = Math.min(sf_yield, sf_bolt);
    return {
      domain_type: params.domain_type,
      disciplines_evaluated: ['structural', 'mechanical', 'materials'],
      unit_system: unitSystem,
      overall_status: criticalFailures.length > 0 ? 'fail' : 'pass',
      minimum_safety_factor: round(minSf, 2),
      critical_failure_reasons: criticalFailures,
      entries: enrichEntries(entries),
      summary_metrics: {
        bending_moment_nm: round(M_max / 1000, 1),
        moment_of_inertia_cm4: round(I_xx / 1e4, 2),
        tip_deflection_mm: round(tip_deflection, 3),
        stress_concentration_kt: round(Kt, 2),
      },
      provenance: 'deterministic_calculation',
    };
  }

  // 3. LEGACY PRESSURE VESSEL (PRESERVED VERBATIM)
  if (category === 'pressure_vessel') {
    const P = Math.max(0.1, params.design_pressure_mpa);
    const R = Math.max(100, params.internal_diameter_mm / 2);
    const E = Math.min(1.0, Math.max(0.6, params.weld_efficiency));
    const CA = Math.max(0, params.corrosion_allowance_mm);
    const S_allow = Math.min(mat.ultimate_strength_mpa / 3.5, (2 * mat.yield_strength_mpa) / 3);
    const t_req_shell = (P * R) / (S_allow * E - 0.6 * P) + CA;
    const t_req_head = (P * params.internal_diameter_mm) / (2 * S_allow * E - 0.2 * P) + CA;
    const t_eff = Math.max(1, params.shell_thickness_mm - CA);
    const sigma_hoop = (P * (R + 0.6 * t_eff)) / (t_eff * E);
    const mawp = (S_allow * E * t_eff) / (R + 0.6 * t_eff);
    const hydro_test = 1.3 * P;
    const sf_shell = mat.yield_strength_mpa / Math.max(sigma_hoop, 0.1);

    entries.push(
      { id: 'calc-pv-shell', discipline: 'chemical_process', module: 'ASME BPVC Shell', name: 'Required Cylindrical Shell Thickness (t_req)', equation: 't = P·R / (S·E - 0.6·P) + CA', inputs_summary: `P=${P} MPa, R=${R} mm, S=${round(S_allow, 1)} MPa, E=${E}`, value: round(t_req_shell, 2), unit: 'mm', allowable: params.shell_thickness_mm, safety_factor: round(params.shell_thickness_mm / Math.max(t_req_shell, 0.1), 2), status: params.shell_thickness_mm >= t_req_shell ? 'pass' : 'fail', standard_ref: 'ASME BPVC Sec VIII Div 1 UG-27', provenance: 'deterministic_calculation' },
      { id: 'calc-pv-head', discipline: 'chemical_process', module: 'ASME BPVC Head', name: 'Required 2:1 Ellipsoidal Head Thickness', equation: 't_h = P·D / (2·S·E - 0.2·P) + CA', inputs_summary: `D=${params.internal_diameter_mm} mm, CA=${CA} mm`, value: round(t_req_head, 2), unit: 'mm', allowable: params.head_thickness_mm, safety_factor: round(params.head_thickness_mm / Math.max(t_req_head, 0.1), 2), status: params.head_thickness_mm >= t_req_head ? 'pass' : 'fail', standard_ref: 'ASME BPVC Sec VIII Div 1 UG-32', provenance: 'deterministic_calculation' },
      { id: 'calc-pv-mawp', discipline: 'chemical_process', module: 'ASME BPVC MAWP', name: 'Max Allowable Working Pressure (MAWP)', equation: 'MAWP = S·E·t_corroded / (R + 0.6·t_corroded)', inputs_summary: `t_corroded=${round(t_eff, 2)} mm, Design P=${P} MPa`, value: round(mawp, 2), unit: 'MPa', allowable: P, safety_factor: round(mawp / P, 2), status: mawp >= P ? 'pass' : 'fail', standard_ref: 'ASME BPVC UG-98', provenance: 'deterministic_calculation' }
    );

    if (params.shell_thickness_mm < t_req_shell) criticalFailures.push(`Shell thickness (${params.shell_thickness_mm} mm) < required (${round(t_req_shell, 2)} mm)`);
    if (params.head_thickness_mm < t_req_head) criticalFailures.push(`Head thickness (${params.head_thickness_mm} mm) < required (${round(t_req_head, 2)} mm)`);

    return {
      domain_type: params.domain_type,
      disciplines_evaluated: ['chemical_process', 'mechanical', 'materials'],
      unit_system: unitSystem,
      overall_status: criticalFailures.length > 0 ? 'fail' : 'pass',
      minimum_safety_factor: round(sf_shell, 2),
      critical_failure_reasons: criticalFailures,
      entries: enrichEntries(entries),
      summary_metrics: {
        allowable_stress_mpa: round(S_allow, 1),
        hoop_stress_mpa: round(sigma_hoop, 1),
        mawp_mpa: round(mawp, 2),
        hydro_test_mpa: round(hydro_test, 2),
        required_shell_mm: round(t_req_shell, 2),
      },
      uncertainty_notes: ['Safety-critical pressure equipment: independent Authorized Inspector & ASME Section VIII Div 1 stamping required.'],
      provenance: 'deterministic_calculation',
    };
  }

  // 4. LEGACY HEAT EXCHANGER (PRESERVED VERBATIM)
  if (category === 'heat_exchanger') {
    const Q_w = Math.max(1000, params.heat_duty_kw * 1000);
    const dT1 = Math.max(2, params.hot_inlet_c - params.cold_outlet_c);
    const dT2 = Math.max(2, params.hot_outlet_c - params.cold_inlet_c);
    const lmtd = Math.abs(dT1 - dT2) < 0.1 ? dT1 : (dT1 - dT2) / Math.log(dT1 / dT2);
    const F_corr = 0.92;
    const d_i_m = Math.max(0.006, (params.tube_od_mm - 2 * params.tube_wall_mm) / 1000);
    const d_o_m = params.tube_od_mm / 1000;
    const N_t = Math.max(8, params.tube_count);
    const L_m = Math.max(0.5, params.tube_length_mm / 1000);
    const A_flow = N_t * ((Math.PI * d_i_m * d_i_m) / 4);
    const rho_w = 990;
    const mu_w = 0.00055;
    const k_w = 0.63;
    const pr_w = 3.6;
    const v_tube = params.mass_flow_kg_s / (rho_w * A_flow);
    const Re = (rho_w * v_tube * d_i_m) / mu_w;
    const Nu = 0.023 * Math.pow(Math.max(Re, 2300), 0.8) * Math.pow(pr_w, 0.4);
    const h_i = (Nu * k_w) / d_i_m;
    const h_o = 2200;
    const R_wall = (d_o_m * Math.log(d_o_m / d_i_m)) / (2 * mat.thermal_conductivity_w_mk);
    const U = 1 / (1 / h_o + R_wall + d_o_m / (d_i_m * h_i) + 0.00025);
    const A_provided = N_t * Math.PI * d_o_m * L_m;
    const A_required = Q_w / (U * F_corr * lmtd);
    const margin = A_provided / Math.max(A_required, 0.01);

    entries.push(
      { id: 'calc-hx-lmtd', discipline: 'thermal', module: 'Thermal Hydraulics', name: 'Corrected Log Mean Temp Difference (F·LMTD)', equation: 'LMTD = (ΔT1 - ΔT2) / ln(ΔT1 / ΔT2)', inputs_summary: `ΔT1=${round(dT1, 1)}°C, ΔT2=${round(dT2, 1)}°C, F=${F_corr}`, value: round(lmtd * F_corr, 2), unit: '°C', allowable: null, safety_factor: null, status: 'pass', standard_ref: 'TEMA / Kern Process Heat Transfer', provenance: 'deterministic_calculation' },
      { id: 'calc-hx-u', discipline: 'thermal', module: 'Thermal Hydraulics', name: 'Overall Heat Transfer Coefficient (U)', equation: '1/U = 1/ho + R_wall + (do/(di·hi)) + R_foul', inputs_summary: `Re=${round(Re, 0)}, Nu=${round(Nu, 1)}, v=${round(v_tube, 2)} m/s`, value: round(U, 1), unit: 'W/m²·K', allowable: null, safety_factor: null, status: v_tube >= 0.8 && v_tube <= 3.5 ? 'pass' : 'warning', standard_ref: 'Dittus-Boelter / TEMA Class R', provenance: 'deterministic_calculation' },
      { id: 'calc-hx-area', discipline: 'thermal', module: 'Thermal Design', name: 'Heat Transfer Surface Area Margin', equation: 'A_req = Q / (U · F · LMTD)', inputs_summary: `A_provided=${round(A_provided, 2)} m², A_req=${round(A_required, 2)} m²`, value: round(A_provided, 2), unit: 'm²', allowable: round(A_required, 2), safety_factor: round(margin, 2), status: margin >= 1.1 ? 'pass' : margin >= 1.0 ? 'warning' : 'fail', standard_ref: 'TEMA 10% Over-Surface Guideline', provenance: 'deterministic_calculation' }
    );

    if (margin < 1.0) criticalFailures.push(`Heat transfer area (${round(A_provided, 2)} m²) < required (${round(A_required, 2)} m²)`);

    return {
      domain_type: params.domain_type,
      disciplines_evaluated: ['thermal', 'fluid_mechanics', 'materials'],
      unit_system: unitSystem,
      overall_status: criticalFailures.length > 0 ? 'fail' : margin < 1.1 ? 'warning' : 'pass',
      minimum_safety_factor: round(margin, 2),
      critical_failure_reasons: criticalFailures,
      entries: enrichEntries(entries),
      summary_metrics: {
        lmtd_c: round(lmtd * F_corr, 2),
        overall_u_w_m2k: round(U, 1),
        tube_velocity_m_s: round(v_tube, 2),
        reynolds_number: round(Re, 0),
        area_provided_m2: round(A_provided, 2),
        area_required_m2: round(A_required, 2),
      },
      provenance: 'deterministic_calculation',
    };
  }

  // 5. UNIVERSAL BUILDING / BIM / INDUSTRIAL FACILITY
  if (category === 'building_bim' || category === 'industrial_facility') {
    const defaults = getUniversalDefaultParameters(category);
    const floors = Math.max(1, Math.round(numParam(params, 'floors', Number(defaults.floors.value))));
    const widthM = Math.max(5, numParam(params, 'building_width_m', Number(defaults.building_width_m.value)));
    const lengthM = Math.max(5, numParam(params, 'building_length_m', Number(defaults.building_length_m.value)));
    const storeyH = Math.max(2.6, numParam(params, 'storey_height_m', Number(defaults.storey_height_m.value)));
    const spanM = Math.max(3, numParam(params, 'bay_span_m', Number(defaults.bay_span_m.value)));
    const liveKpa = Math.max(1.5, numParam(params, 'live_load_kpa', Number(defaults.live_load_kpa.value)));
    const slabMm = Math.max(120, numParam(params, 'slab_thickness_mm', Number(defaults.slab_thickness_mm.value)));
    const colMm = Math.max(220, numParam(params, 'column_size_mm', Number(defaults.column_size_mm.value)));

    const footprintM2 = widthM * lengthM;
    const gfaM2 = footprintM2 * floors;
    const deadKpa = (slabMm / 1000) * 24.5 + 1.5; // RC self-weight + finishes/partitions
    const factoredLoadKpa = 1.35 * deadKpa + 1.5 * liveKpa; // Eurocode 0 ULS
    const tributaryAreaM2 = spanM * spanM;
    const colAxialPerFloorKn = factoredLoadKpa * tributaryAreaM2;
    const totalColAxialKn = colAxialPerFloorKn * floors;
    const fcdMpa = (mat.yield_strength_mpa > 50 ? 30 : mat.yield_strength_mpa) * 0.85 / 1.5; // Eurocode 2 concrete design strength
    const colAreaMm2 = colMm * colMm;
    const colCapacityKn = (fcdMpa * colAreaMm2) / 1000 * 0.85;
    const sfCol = colCapacityKn / Math.max(totalColAxialKn, 1);

    // Slab deflection span/depth ratio check (Eurocode 2)
    const spanDepthRatio = (spanM * 1000) / slabMm;
    const limitSpanDepth = 28;
    const sfSlab = limitSpanDepth / spanDepthRatio;

    // MEP Cooling, Electrical & Footing sizing
    const hvacCoolingKw = round(gfaM2 * 0.125, 1);
    const elecDemandKva = round(gfaM2 * 0.085, 1);
    const footingAreaM2 = totalColAxialKn / 250; // 250 kPa assumed medium dense bearing capacity

    entries.push(
      { id: 'calc-bim-gfa', discipline: 'architectural', module: 'BIM Spatial Sizing', name: 'Gross Floor Area (GFA)', equation: 'GFA = W × L × Storeys', inputs_summary: `${widthM}m × ${lengthM}m × ${floors} storeys`, value: round(gfaM2, 1), unit: 'm²', allowable: null, safety_factor: null, status: 'pass', standard_ref: 'ISO 9836 Building Area', provenance: 'deterministic_calculation' },
      { id: 'calc-bim-col', discipline: 'structural', module: 'Structural RC Framing', name: 'Ground Column Axial Utilization (ULS)', equation: 'N_Ed = (1.35·G + 1.5·Q) × A_trib × Floors', inputs_summary: `N_Ed=${round(totalColAxialKn, 0)} kN, Col=${colMm}×${colMm} mm`, value: round(totalColAxialKn, 1), unit: 'kN', allowable: round(colCapacityKn, 1), safety_factor: round(sfCol, 2), sensitivity_pct_per_10pct_change: 20, status: sfCol >= 1.25 ? 'pass' : sfCol >= 1.0 ? 'warning' : 'fail', standard_ref: 'Eurocode 2 EN 1992-1-1', provenance: 'deterministic_calculation' },
      { id: 'calc-bim-slab', discipline: 'structural', module: 'Slab Serviceability', name: 'Two-Way Slab Span-to-Depth Ratio (L/d)', equation: 'Ratio = Span_mm / Slab_t_mm', inputs_summary: `Span=${spanM}m, Slab=${slabMm}mm`, value: round(spanDepthRatio, 1), unit: 'ratio', allowable: limitSpanDepth, safety_factor: round(sfSlab, 2), status: sfSlab >= 1.0 ? 'pass' : 'fail', standard_ref: 'Eurocode 2 Cl. 7.4.2', provenance: 'deterministic_calculation' },
      { id: 'calc-bim-hvac', discipline: 'building_services', module: 'MEP HVAC', name: 'Estimated Peak HVAC Cooling Load', equation: 'Q_cool = 0.125 kW/m² × GFA', inputs_summary: `GFA=${round(gfaM2, 0)} m²`, value: hvacCoolingKw, unit: 'kW', allowable: null, safety_factor: null, status: 'pass', standard_ref: 'ASHRAE 90.1 / CIBSE', provenance: 'deterministic_calculation' },
      { id: 'calc-bim-elec', discipline: 'electrical', module: 'MEP Electrical', name: 'Estimated Connected Electrical Demand', equation: 'S_elec = 0.085 kVA/m² × GFA', inputs_summary: `GFA=${round(gfaM2, 0)} m²`, value: elecDemandKva, unit: 'kVA', allowable: null, safety_factor: null, status: 'pass', standard_ref: 'IEC 60364 / NEC Art. 220', provenance: 'deterministic_calculation' }
    );

    if (sfCol < 1.0) criticalFailures.push(`Column axial capacity (${round(colCapacityKn, 0)} kN) < factored load (${round(totalColAxialKn, 0)} kN)`);
    if (sfSlab < 1.0) criticalFailures.push(`Slab span/depth ratio (${round(spanDepthRatio, 1)}) > limit (${limitSpanDepth})`);

    const minSf = Math.min(sfCol, sfSlab);
    return {
      domain_type: params.domain_type,
      disciplines_evaluated: ['architectural', 'structural', 'building_services', 'electrical', 'geotechnical', 'construction'],
      unit_system: unitSystem,
      overall_status: criticalFailures.length > 0 ? 'fail' : minSf < 1.25 ? 'warning' : 'pass',
      minimum_safety_factor: round(minSf, 2),
      critical_failure_reasons: criticalFailures,
      entries: enrichEntries(entries),
      summary_metrics: {
        gross_floor_area_m2: round(gfaM2, 1),
        total_height_m: round(floors * storeyH, 1),
        column_axial_load_kn: round(totalColAxialKn, 1),
        hvac_cooling_kw: hvacCoolingKw,
        electrical_demand_kva: elecDemandKva,
        min_footing_area_m2: round(footingAreaM2, 2),
      },
      uncertainty_notes: [
        'Geotechnical soil bearing capacity assumed at 250 kPa preliminary; site borehole SPT investigation required.',
        'Building design requires licensed Structural/Architect/MEP engineer sign-off prior to permitting.',
      ],
      provenance: 'deterministic_calculation',
    };
  }

  // 6. CIVIL BRIDGE / STEEL WAREHOUSE / UNIVERSAL STRUCTURAL
  if (category === 'bridge_structural' || category === 'structural_steel_warehouse' || category === 'universal_structural') {
    const defaults = getUniversalDefaultParameters(category);
    const spanMm = numParam(params, 'span_m', Number(defaults.span_m.value)) * 1000;
    const loadN = numParam(params, 'design_load_kn', Number(defaults.design_load_kn.value)) * 1000;
    const H = numParam(params, 'girder_depth_mm', Number(defaults.girder_depth_mm.value));
    const B = numParam(params, 'flange_width_mm', Number(defaults.flange_width_mm.value));
    const tf = numParam(params, 'flange_thick_mm', Number(defaults.flange_thick_mm.value));
    const tw = numParam(params, 'web_thick_mm', Number(defaults.web_thick_mm.value));

    const hw = Math.max(40, H - 2 * tf);
    const I_xx = (B * Math.pow(H, 3) - (B - tw) * Math.pow(hw, 3)) / 12;
    const M_max = (loadN * spanMm) / 8; // Uniform distributed equivalent simply supported M = wL²/8 = W*L/8
    const sigma_b = (M_max * (H / 2)) / Math.max(I_xx, 1);
    const tau_v = (loadN / 2) / (hw * tw);
    const sigma_vm = Math.sqrt(sigma_b * sigma_b + 3 * tau_v * tau_v);
    const sf_yield = mat.yield_strength_mpa / Math.max(sigma_vm, 0.1);
    const defl_mm = (5 * loadN * Math.pow(spanMm, 3)) / (384 * mat.youngs_modulus_mpa * Math.max(I_xx, 1));
    const allowDefl = spanMm / 360;
    const sf_defl = allowDefl / Math.max(defl_mm, 0.01);

    entries.push(
      { id: 'calc-str-bend', discipline: 'structural', module: 'Primary Girder Flexure', name: 'Midspan Bending & Shear Von Mises Stress', equation: 'σ = (W·L/8)·(H/2) / I_xx', inputs_summary: `Span=${round(spanMm / 1000, 1)}m, Load=${round(loadN / 1000, 0)}kN, H=${H}mm`, value: round(sigma_vm, 1), unit: 'MPa', allowable: round(mat.yield_strength_mpa / 1.67, 1), safety_factor: round(sf_yield, 2), status: sf_yield >= 1.67 ? 'pass' : sf_yield >= 1.25 ? 'warning' : 'fail', standard_ref: 'Eurocode 3 / AISC 360 Ch. F', provenance: 'deterministic_calculation' },
      { id: 'calc-str-defl', discipline: 'structural', module: 'Serviceability', name: 'Midspan Vertical Deflection (δ_max)', equation: 'δ = 5·W·L³ / (384·E·I_xx)', inputs_summary: `E=${mat.youngs_modulus_mpa} MPa, Limit=L/360`, value: round(defl_mm, 2), unit: 'mm', allowable: round(allowDefl, 2), safety_factor: round(sf_defl, 2), status: sf_defl >= 1.0 ? 'pass' : 'fail', standard_ref: 'AISC Serviceability L/360', provenance: 'deterministic_calculation' }
    );

    if (sf_yield < 1.67) criticalFailures.push(`Girder bending SF (${round(sf_yield, 2)}) < 1.67`);
    if (sf_defl < 1.0) criticalFailures.push(`Midspan deflection (${round(defl_mm, 1)} mm) > L/360 (${round(allowDefl, 1)} mm)`);

    const minSf = Math.min(sf_yield, sf_defl);
    return {
      domain_type: params.domain_type,
      disciplines_evaluated: ['structural', 'civil', 'materials'],
      unit_system: unitSystem,
      overall_status: criticalFailures.length > 0 ? 'fail' : minSf < 1.67 ? 'warning' : 'pass',
      minimum_safety_factor: round(minSf, 2),
      critical_failure_reasons: criticalFailures,
      entries: enrichEntries(entries),
      summary_metrics: {
        span_m: round(spanMm / 1000, 2),
        max_moment_knm: round(M_max / 1e6, 1),
        moment_of_inertia_cm4: round(I_xx / 1e4, 0),
        midspan_deflection_mm: round(defl_mm, 2),
      },
      uncertainty_notes: ['Preliminary primary girder sizing; lateral-torsional bracing and seismic load combinations require full structural code review.'],
      provenance: 'deterministic_calculation',
    };
  }

  // 7. ELECTRONICS PCB & ELECTRICAL POWER SYSTEM
  if (category === 'electronics_pcb' || category === 'power_system') {
    const defaults = getUniversalDefaultParameters(category);
    const V = Math.max(1, numParam(params, 'bus_voltage_v', Number(defaults.bus_voltage_v.value)));
    const I = Math.max(0.1, numParam(params, 'max_current_a', Number(defaults.max_current_a.value)));
    const wMm = Math.max(0.2, numParam(params, 'trace_width_mm', Number(defaults.trace_width_mm.value)));
    const cableM = Math.max(0.1, numParam(params, 'cable_length_m', Number(defaults.cable_length_m.value)));
    const sinkCm2 = Math.max(10, numParam(params, 'heatsink_area_cm2', Number(defaults.heatsink_area_cm2.value)));

    // IPC-2221 external 2oz copper (thickness 0.070 mm) ampacity & temp rise: I = k * dT^0.44 * A_mil2^0.725
    const areaMm2 = wMm * 0.070;
    const areaMil2 = areaMm2 * 1550.0;
    const dT_trace = Math.pow(I / (0.048 * Math.pow(Math.max(areaMil2, 1), 0.725)), 1 / 0.44);
    const sf_trace = 20 / Math.max(dT_trace, 0.1);

    // DC bus feeder voltage drop (2 * L * rho * I / A_wire assuming 4 mm² feeder)
    const wireAreaMm2 = Math.max(2.5, I * 0.25);
    const vDrop = (2 * cableM * 0.0172 * I) / wireAreaMm2;
    const vDropPct = (vDrop / V) * 100;
    const sf_drop = 3.0 / Math.max(vDropPct, 0.05);

    // Enclosure / heatsink thermal dissipation assuming 4% converter switching loss
    const totalPowerW = V * I;
    const heatLossW = Math.max(3, totalPowerW * 0.045);
    const hConv = 11.5; // Natural convection W/m2K
    const sinkM2 = sinkCm2 / 10000;
    const tempRiseC = heatLossW / (hConv * sinkM2);
    const junctionCaseC = (params.ambient_temp_c ?? 28) + tempRiseC;
    const sf_thermal = 85 / Math.max(junctionCaseC, 1);

    entries.push(
      { id: 'calc-elec-power', discipline: 'electrical', module: 'Power Budget', name: 'Nominal DC Bus Power (P = V·I)', equation: 'P = V_bus × I_load', inputs_summary: `V=${V} V, I=${I} A`, value: round(totalPowerW, 1), unit: 'W', allowable: null, safety_factor: null, status: 'pass', standard_ref: 'IEC 60364 / IEEE 141', provenance: 'deterministic_calculation' },
      { id: 'calc-elec-trace', discipline: 'electronics', module: 'IPC-2221 PCB Sizing', name: '2oz Copper Power Trace Temp Rise (ΔT)', equation: 'I = 0.048 · ΔT^0.44 · A_mil²^0.725', inputs_summary: `Trace=${wMm} mm (2oz Cu), I=${I} A`, value: round(dT_trace, 1), unit: '°C', allowable: 20, safety_factor: round(sf_trace, 2), status: dT_trace <= 20 ? 'pass' : dT_trace <= 30 ? 'warning' : 'fail', standard_ref: 'IPC-2221A External Layer', provenance: 'deterministic_calculation' },
      { id: 'calc-elec-drop', discipline: 'electrical', module: 'Feeder Distribution', name: 'DC Feeder Voltage Drop (%)', equation: 'ΔV% = (2·L·ρ·I / A) / V × 100', inputs_summary: `L=${cableM}m, Wire=${round(wireAreaMm2, 1)} mm²`, value: round(vDropPct, 2), unit: '%', allowable: 3.0, safety_factor: round(sf_drop, 2), status: vDropPct <= 3.0 ? 'pass' : 'fail', standard_ref: 'IEEE 141 / NEC 3% Drop', provenance: 'deterministic_calculation' },
      { id: 'calc-elec-therm', discipline: 'thermal', module: 'Thermal Management', name: 'Enclosure / Heatsink Steady Temp', equation: 'T_sink = T_amb + P_loss / (h·A_sink)', inputs_summary: `P_loss=${round(heatLossW, 1)}W, A=${sinkCm2} cm²`, value: round(junctionCaseC, 1), unit: '°C', allowable: 85, safety_factor: round(sf_thermal, 2), status: junctionCaseC <= 85 ? 'pass' : 'fail', standard_ref: 'JEDEC / Enclosure Thermal Limit', provenance: 'deterministic_calculation' }
    );

    if (dT_trace > 20) criticalFailures.push(`PCB trace temp rise (${round(dT_trace, 1)}°C) > 20°C IPC-2221 target`);
    if (vDropPct > 3.0) criticalFailures.push(`DC bus voltage drop (${round(vDropPct, 2)}%) > 3.0%`);
    if (junctionCaseC > 85) criticalFailures.push(`Heatsink temperature (${round(junctionCaseC, 1)}°C) > 85°C`);

    const minSf = Math.min(sf_trace, sf_drop, sf_thermal);
    return {
      domain_type: params.domain_type,
      disciplines_evaluated: ['electrical', 'electronics', 'thermal', 'product_design'],
      unit_system: unitSystem,
      overall_status: criticalFailures.length > 0 ? 'fail' : minSf < 1.25 ? 'warning' : 'pass',
      minimum_safety_factor: round(minSf, 2),
      critical_failure_reasons: criticalFailures,
      entries: enrichEntries(entries),
      summary_metrics: {
        bus_power_w: round(totalPowerW, 1),
        trace_temp_rise_c: round(dT_trace, 1),
        voltage_drop_pct: round(vDropPct, 2),
        heat_loss_w: round(heatLossW, 1),
        heatsink_temp_c: round(junctionCaseC, 1),
      },
      uncertainty_notes: ['Gerber copper auto-routing and transient SPICE waveform simulation are external (KiCad / ngspice not installed).'],
      provenance: 'deterministic_calculation',
    };
  }

  // 8. PIPING NETWORK / HYDRAULIC SYSTEM / WATER TREATMENT PLANT
  if (category === 'piping_network' || category === 'hydraulic_system' || category === 'water_treatment_plant') {
    const defaults = getUniversalDefaultParameters(category);
    const Q_m3h = Math.max(0.5, numParam(params, 'flow_rate_m3_h', Number(defaults.flow_rate_m3_h.value)));
    const dnMm = Math.max(15, numParam(params, 'pipe_dn_mm', Number(defaults.pipe_dn_mm.value)));
    const wallMm = Math.max(1.5, numParam(params, 'pipe_wall_mm', Number(defaults.pipe_wall_mm.value)));
    const runM = Math.max(1, numParam(params, 'run_length_m', Number(defaults.run_length_m.value)));
    const elevM = numParam(params, 'elevation_head_m', Number(defaults.elevation_head_m.value));
    const pMpa = Math.max(0.1, numParam(params, 'design_pressure_mpa', Number(defaults.design_pressure_mpa.value)));

    const Q_m3s = Q_m3h / 3600;
    const dM = dnMm / 1000;
    const area = (Math.PI * dM * dM) / 4;
    const vel = Q_m3s / area;
    const Re = (1000 * vel * dM) / 0.001;
    const f = Re < 2300 ? 64 / Math.max(Re, 1) : 0.3164 / Math.pow(Re, 0.25);
    const hfM = f * (runM / dM) * ((vel * vel) / (2 * 9.81));
    const dpKpa = (hfM + elevM) * 9.81;
    const pumpKw = (Q_m3s * dpKpa) / 0.75; // 75% pump efficiency

    const S_allow = Math.min(mat.ultimate_strength_mpa / 3, (2 * mat.yield_strength_mpa) / 3);
    const t_req = (pMpa * (dnMm + 2 * wallMm)) / (2 * (S_allow * 0.85 + pMpa * 0.4)) + 1.0;
    const sf_wall = wallMm / Math.max(t_req, 0.1);
    const sf_vel = vel <= 3.5 ? 3.5 / Math.max(vel, 0.1) : 0.8;

    entries.push(
      { id: 'calc-pipe-vel', discipline: 'fluid_mechanics', module: 'Pipe Hydraulics', name: 'Mean Fluid Velocity (v)', equation: 'v = Q / (π·D²/4)', inputs_summary: `Q=${Q_m3h} m³/h, ID=${dnMm} mm, Re=${round(Re, 0)}`, value: round(vel, 2), unit: 'm/s', allowable: 3.5, safety_factor: round(sf_vel, 2), status: vel >= 0.5 && vel <= 3.5 ? 'pass' : 'warning', standard_ref: 'ASME B31.3 / Crane TP-410', provenance: 'deterministic_calculation' },
      { id: 'calc-pipe-dp', discipline: 'fluid_mechanics', module: 'Head Loss', name: 'Total System Pressure Drop (Friction + Static)', equation: 'ΔP = ρg(f·(L/D)·v²/2g + Δz)', inputs_summary: `L=${runM}m, Δz=${elevM}m, f=${round(f, 4)}`, value: round(dpKpa, 1), unit: 'kPa', allowable: null, safety_factor: null, status: 'pass', standard_ref: 'Darcy-Weisbach Equation', provenance: 'deterministic_calculation' },
      { id: 'calc-pipe-pump', discipline: 'hydraulic', module: 'Pumping Power', name: 'Required Hydraulic Shaft Power (η=75%)', equation: 'P = Q · ΔP / η', inputs_summary: `Q=${round(Q_m3s, 4)} m³/s, ΔP=${round(dpKpa, 1)} kPa`, value: round(pumpKw, 2), unit: 'kW', allowable: null, safety_factor: null, status: 'pass', standard_ref: 'Hydraulic Institute HI 9.6', provenance: 'deterministic_calculation' },
      { id: 'calc-pipe-wall', discipline: 'mechanical', module: 'Pressure Containment', name: 'ASME B31.3 Required Pipe Wall Thickness', equation: 't_m = P·D / (2·(S·E + P·Y)) + c', inputs_summary: `P=${pMpa} MPa, S=${round(S_allow, 0)} MPa`, value: round(t_req, 2), unit: 'mm', allowable: wallMm, safety_factor: round(sf_wall, 2), status: wallMm >= t_req ? 'pass' : 'fail', standard_ref: 'ASME B31.3 Cl. 304.1.2', provenance: 'deterministic_calculation' }
    );

    if (wallMm < t_req) criticalFailures.push(`Pipe wall thickness (${wallMm} mm) < ASME B31.3 required (${round(t_req, 2)} mm)`);

    return {
      domain_type: params.domain_type,
      disciplines_evaluated: ['fluid_mechanics', 'hydraulic', 'mechanical', 'chemical_process'],
      unit_system: unitSystem,
      overall_status: criticalFailures.length > 0 ? 'fail' : vel > 3.5 ? 'warning' : 'pass',
      minimum_safety_factor: round(Math.min(sf_wall, sf_vel), 2),
      critical_failure_reasons: criticalFailures,
      entries: enrichEntries(entries),
      summary_metrics: {
        fluid_velocity_m_s: round(vel, 2),
        reynolds_number: round(Re, 0),
        pressure_drop_kpa: round(dpKpa, 1),
        pump_power_kw: round(pumpKw, 2),
        required_wall_mm: round(t_req, 2),
      },
      provenance: 'deterministic_calculation',
    };
  }

  // 9. ROBOTIC MANIPULATOR
  if (category === 'robotic_manipulator') {
    const defaults = getUniversalDefaultParameters(category);
    const reachMm = Math.max(200, numParam(params, 'reach_mm', Number(defaults.reach_mm.value)));
    const payloadKg = Math.max(0.5, numParam(params, 'payload_kg', Number(defaults.payload_kg.value)));
    const odMm = Math.max(25, numParam(params, 'link_od_mm', Number(defaults.link_od_mm.value)));
    const wallMm = Math.max(2, numParam(params, 'link_wall_mm', Number(defaults.link_wall_mm.value)));

    const idMm = Math.max(8, odMm - 2 * wallMm);
    const I_mm4 = (Math.PI * (Math.pow(odMm, 4) - Math.pow(idMm, 4))) / 64;
    const armAreaMm2 = (Math.PI * (odMm * odMm - idMm * idMm)) / 4;
    const armMassKg = (armAreaMm2 * 1e-6) * (reachMm / 1000) * mat.density_kg_m3;
    const W_pay = payloadKg * 9.81 * 1.5; // 1.5g dynamic peak accel
    const W_arm = armMassKg * 9.81;
    const M_base_nm = (W_pay * (reachMm / 1000)) + (W_arm * (reachMm / 2000));
    const sigma_bend = ((M_base_nm * 1000) * (odMm / 2)) / Math.max(I_mm4, 1);
    const sf_yield = mat.yield_strength_mpa / Math.max(sigma_bend, 0.1);
    const tip_defl = (W_pay * Math.pow(reachMm, 3)) / (3 * mat.youngs_modulus_mpa * Math.max(I_mm4, 1));
    const sf_defl = 1.5 / Math.max(tip_defl, 0.01);

    entries.push(
      { id: 'calc-rob-torque', discipline: 'robotics', module: 'Kinematics & Actuation', name: 'Base Shoulder Peak Dynamic Torque', equation: 'τ_base = 1.5g·m_pay·R + m_arm·g·(R/2)', inputs_summary: `Reach=${reachMm}mm, Payload=${payloadKg}kg, Arm=${round(armMassKg, 1)}kg`, value: round(M_base_nm, 1), unit: 'N·m', allowable: null, safety_factor: null, status: 'pass', standard_ref: 'ISO 10218-1 Robot Mechanics', provenance: 'deterministic_calculation' },
      { id: 'calc-rob-stress', discipline: 'mechanical', module: 'Arm Tube Bending', name: 'Hollow Link Root Bending Stress', equation: 'σ = M·c / I', inputs_summary: `OD=${odMm}mm, t=${wallMm}mm`, value: round(sigma_bend, 1), unit: 'MPa', allowable: round(mat.yield_strength_mpa / 2.0, 1), safety_factor: round(sf_yield, 2), status: sf_yield >= 2.0 ? 'pass' : 'fail', standard_ref: 'DIN 743 / Robot Structural', provenance: 'deterministic_calculation' },
      { id: 'calc-rob-defl', discipline: 'robotics', module: 'Repeatability Stiffness', name: 'Full-Reach Static Payload Deflection', equation: 'δ = F·R³ / (3·E·I)', inputs_summary: `E=${mat.youngs_modulus_mpa} MPa`, value: round(tip_defl, 3), unit: 'mm', allowable: 1.5, safety_factor: round(sf_defl, 2), status: tip_defl <= 1.5 ? 'pass' : 'warning', standard_ref: 'ISO 9283 Pose Accuracy', provenance: 'deterministic_calculation' }
    );
    if (sf_yield < 2.0) criticalFailures.push(`Link bending SF (${round(sf_yield, 2)}) < 2.0`);

    const minSf = Math.min(sf_yield, sf_defl);
    return {
      domain_type: params.domain_type,
      disciplines_evaluated: ['robotics', 'mechatronics', 'mechanical', 'control'],
      unit_system: unitSystem,
      overall_status: criticalFailures.length > 0 ? 'fail' : tip_defl > 1.5 ? 'warning' : 'pass',
      minimum_safety_factor: round(minSf, 2),
      critical_failure_reasons: criticalFailures,
      entries: enrichEntries(entries),
      summary_metrics: { base_torque_nm: round(M_base_nm, 1), arm_mass_kg: round(armMassKg, 2), tip_deflection_mm: round(tip_defl, 3) },
      provenance: 'deterministic_calculation',
    };
  }

  // 10. SOLAR / WIND RENEWABLE ENERGY, AEROSPACE/MARINE & UNIVERSAL PARAMETRIC FALLBACK
  const isRenewable = category === 'solar_wind_energy';
  const isAeroMarine = category === 'aerospace_marine' || category === 'automotive_chassis';
  const defaults = getUniversalDefaultParameters(category);

  if (isRenewable) {
    const ratedKw = numParam(params, 'rated_power_kw', Number(defaults.rated_power_kw.value));
    const spanM = numParam(params, 'rotor_or_array_span_m', Number(defaults.rotor_or_array_span_m.value));
    const windMs = numParam(params, 'wind_speed_m_s', Number(defaults.wind_speed_m_s.value));
    const mastH = numParam(params, 'mast_height_m', Number(defaults.mast_height_m.value));

    const qDynPa = 0.5 * 1.225 * windMs * windMs;
    const areaM2 = spanM * 2.2;
    const windForceN = qDynPa * areaM2 * 1.3; // Cd=1.3
    const baseMomentNm = windForceN * (mastH * 0.7);
    const mastOdMm = Math.max(160, mastH * 35);
    const I_mast = (Math.PI * (Math.pow(mastOdMm, 4) - Math.pow(mastOdMm - 16, 4))) / 64;
    const sigmaMast = ((baseMomentNm * 1000) * (mastOdMm / 2)) / I_mast;
    const sfMast = mat.yield_strength_mpa / Math.max(sigmaMast, 0.1);
    const betzMaxKw = (0.593 * 0.5 * 1.225 * (Math.PI * Math.pow(spanM / 2, 2)) * Math.pow(Math.min(windMs, 14), 3)) / 1000;

    entries.push(
      { id: 'calc-ren-wind', discipline: 'structural', module: 'Wind Loading', name: 'Gust Wind Overturning Bending Stress', equation: 'σ = (0.5·ρ·V²·A·Cd·H_eff)·c / I', inputs_summary: `V=${windMs} m/s, Area=${round(areaM2, 1)} m², Mast H=${mastH}m`, value: round(sigmaMast, 1), unit: 'MPa', allowable: round(mat.yield_strength_mpa / 1.67, 1), safety_factor: round(sfMast, 2), status: sfMast >= 1.67 ? 'pass' : 'fail', standard_ref: 'ASCE 7-22 / IEC 61400', provenance: 'deterministic_calculation' },
      { id: 'calc-ren-yield', discipline: 'power_systems', module: 'Energy Yield', name: 'Theoretical Wind / Array Peak Capacity', equation: 'P_rated / Betz Limit Check', inputs_summary: `Rated=${ratedKw} kW, Swept Span=${spanM}m`, value: round(Math.max(ratedKw, betzMaxKw), 1), unit: 'kW', allowable: null, safety_factor: null, status: 'pass', standard_ref: 'IEC 61400 / IEC 61215', provenance: 'deterministic_calculation' }
    );
    if (sfMast < 1.67) criticalFailures.push(`Mast wind bending SF (${round(sfMast, 2)}) < 1.67`);
    return {
      domain_type: params.domain_type,
      disciplines_evaluated: ['power_systems', 'structural', 'electrical'],
      unit_system: unitSystem,
      overall_status: criticalFailures.length > 0 ? 'fail' : 'pass',
      minimum_safety_factor: round(sfMast, 2),
      critical_failure_reasons: criticalFailures,
      entries: enrichEntries(entries),
      summary_metrics: { design_wind_force_kn: round(windForceN / 1000, 2), mast_stress_mpa: round(sigmaMast, 1), rated_power_kw: ratedKw },
      provenance: 'deterministic_calculation',
    };
  }

  if (isAeroMarine) {
    const spanMm = numParam(params, 'span_mm', Number(defaults.span_mm.value));
    const chordMm = numParam(params, 'chord_mm', Number(defaults.chord_mm.value));
    const loadN = numParam(params, 'design_load_kn', Number(defaults.design_load_kn.value)) * 1000;
    const sparH = numParam(params, 'spar_depth_mm', Number(defaults.spar_depth_mm.value));
    const I_spar = (45 * Math.pow(sparH, 3) - 35 * Math.pow(Math.max(10, sparH - 16), 3)) / 12;
    const M_root = (loadN * (spanMm / 2)) / 2;
    const sigmaRoot = (M_root * (sparH / 2)) / Math.max(I_spar, 1);
    const sfSpar = mat.yield_strength_mpa / Math.max(sigmaRoot, 0.1);
    const tipDefl = (loadN * Math.pow(spanMm / 2, 3)) / (8 * mat.youngs_modulus_mpa * Math.max(I_spar, 1));

    entries.push(
      { id: 'calc-aero-spar', discipline: 'structural', module: 'Primary Spar / Frame', name: 'Root Spar Bending Stress', equation: 'σ = (L_half·F/2)·(h/2) / I_spar', inputs_summary: `Span=${spanMm}mm, Chord=${chordMm}mm, Load=${round(loadN / 1000, 1)}kN`, value: round(sigmaRoot, 1), unit: 'MPa', allowable: round(mat.yield_strength_mpa / 1.5, 1), safety_factor: round(sfSpar, 2), status: sfSpar >= 1.5 ? 'pass' : 'fail', standard_ref: 'FAR 23 / Structural Margin 1.5', provenance: 'deterministic_calculation' },
      { id: 'calc-aero-defl', discipline: 'aerospace', module: 'Elasticity', name: 'Wingtip / Frame Elastic Deflection', equation: 'δ = w·L⁴ / 8EI', inputs_summary: `Spar depth=${sparH}mm`, value: round(tipDefl, 2), unit: 'mm', allowable: round(spanMm / 80, 1), safety_factor: round((spanMm / 80) / Math.max(tipDefl, 0.1), 2), status: tipDefl <= spanMm / 80 ? 'pass' : 'warning', standard_ref: 'Aeroelastic Stiffness Guideline', provenance: 'deterministic_calculation' }
    );
    if (sfSpar < 1.5) criticalFailures.push(`Primary spar SF (${round(sfSpar, 2)}) < 1.50`);
    return {
      domain_type: params.domain_type,
      disciplines_evaluated: ['aerospace', 'structural', 'materials'],
      unit_system: unitSystem,
      overall_status: criticalFailures.length > 0 ? 'fail' : 'pass',
      minimum_safety_factor: round(sfSpar, 2),
      critical_failure_reasons: criticalFailures,
      entries: enrichEntries(entries),
      summary_metrics: { root_moment_knm: round(M_root / 1e6, 2), tip_deflection_mm: round(tipDefl, 2), wing_area_m2: round((spanMm * chordMm) / 1e6, 2) },
      uncertainty_notes: ['Compressible 3D CFD aerodynamics and flutter aeroelasticity require external OpenFOAM/NASTRAN solver.'],
      provenance: 'deterministic_calculation',
    };
  }

  // UNIVERSAL PARAMETRIC PRELIMINARY CALCULATIONS (for novel / unfamiliar assignments)
  const L_mm = Math.max(50, numParam(params, 'envelope_length_mm', Number(defaults.envelope_length_mm.value)));
  const W_mm = Math.max(50, numParam(params, 'envelope_width_mm', Number(defaults.envelope_width_mm.value)));
  const H_mm = Math.max(50, numParam(params, 'envelope_height_mm', Number(defaults.envelope_height_mm.value)));
  const F_n = Math.max(50, numParam(params, 'design_load_n', Number(defaults.design_load_n.value)));
  const P_kw = Math.max(0.05, numParam(params, 'rated_power_kw', Number(defaults.rated_power_kw.value)));
  const t_mm = Math.max(2, numParam(params, 'wall_thickness_mm', Number(defaults.wall_thickness_mm.value)));

  // Hollow rectangular structural envelope inertia & bending check
  const I_env = (W_mm * Math.pow(H_mm, 3) - Math.max(1, W_mm - 2 * t_mm) * Math.pow(Math.max(10, H_mm - 2 * t_mm), 3)) / 12;
  const M_env = (F_n * L_mm) / 4;
  const sigmaEnv = (M_env * (H_mm / 2)) / Math.max(I_env, 1);
  const sfEnv = mat.yield_strength_mpa / Math.max(sigmaEnv, 0.1);
  const deflEnv = (F_n * Math.pow(L_mm, 3)) / (48 * mat.youngs_modulus_mpa * Math.max(I_env, 1));
  const surfaceM2 = (2 * (L_mm * W_mm + L_mm * H_mm + W_mm * H_mm)) / 1e6;
  const dT_thermal = (P_kw * 1000 * 0.08) / (12 * Math.max(surfaceM2, 0.05));

  entries.push(
    { id: 'calc-univ-stress', discipline: 'structural', module: 'Preliminary Envelope Mechanics', name: 'Primary Frame Equivalent Bending Stress', equation: 'σ = (F·L/4)·(H/2) / I_box', inputs_summary: `L=${L_mm}mm, W=${W_mm}mm, H=${H_mm}mm, t=${t_mm}mm, F=${F_n}N`, value: round(sigmaEnv, 2), unit: 'MPa', allowable: round(mat.yield_strength_mpa / 1.67, 1), safety_factor: round(sfEnv, 2), status: sfEnv >= 1.67 ? 'pass' : sfEnv >= 1.2 ? 'warning' : 'fail', standard_ref: 'Preliminary Box-Frame Roark Formula', provenance: 'deterministic_calculation' },
    { id: 'calc-univ-defl', discipline: 'mechanical', module: 'Stiffness Check', name: 'Midspan Elastic Deflection', equation: 'δ = F·L³ / (48·E·I_box)', inputs_summary: `E=${mat.youngs_modulus_mpa} MPa`, value: round(deflEnv, 3), unit: 'mm', allowable: round(L_mm / 300, 2), safety_factor: round((L_mm / 300) / Math.max(deflEnv, 1e-4), 2), status: deflEnv <= L_mm / 300 ? 'pass' : 'fail', standard_ref: 'L/300 Stiffness Guideline', provenance: 'deterministic_calculation' },
    { id: 'calc-univ-therm', discipline: 'thermal', module: 'Thermal Balance', name: 'Steady-State Enclosure Temperature Rise (8% Loss)', equation: 'ΔT = Q_loss / (h_nat · A_surf)', inputs_summary: `P=${P_kw} kW, Surface=${round(surfaceM2, 2)} m²`, value: round(dT_thermal, 1), unit: '°C', allowable: 45, safety_factor: round(45 / Math.max(dT_thermal, 0.5), 2), status: dT_thermal <= 45 ? 'pass' : 'warning', standard_ref: 'Natural Convection Energy Balance', provenance: 'deterministic_calculation' }
  );

  if (sfEnv < 1.67) criticalFailures.push(`Envelope structural SF (${round(sfEnv, 2)}) < 1.67`);

  return {
    domain_type: params.domain_type,
    disciplines_evaluated: ['mechanical', 'structural', 'materials', 'thermal'],
    unit_system: unitSystem,
    overall_status: criticalFailures.length > 0 ? 'fail' : 'pass',
    minimum_safety_factor: round(sfEnv, 2),
    critical_failure_reasons: criticalFailures,
    entries: enrichEntries(entries),
    summary_metrics: {
      envelope_stress_mpa: round(sigmaEnv, 2),
      midspan_deflection_mm: round(deflEnv, 3),
      surface_area_m2: round(surfaceM2, 2),
      thermal_rise_c: round(dT_thermal, 1),
    },
    uncertainty_notes: ['Calculated using Universal Parametric Preliminary Solver; specialized domain norms must be verified before production release.'],
    provenance: 'deterministic_calculation',
  };
}
