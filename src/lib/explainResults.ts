import type { CalculationEntry, DFMReport, GDTReport, SimulationSuite } from '../types/engineering';

export function explainSafetyFactor(sf: number): string {
  if (!Number.isFinite(sf) || sf <= 0) {
    return 'Safety factor could not be computed cleanly; review load inputs.';
  }
  if (sf < 1.0) {
    const deficit = Math.round((1 - sf) * 100);
    return `Under-designed by ${deficit}%: expected loads exceed material limit. Increase thickness or choose a stronger alloy.`;
  }
  if (sf < 1.5) {
    const pct = Math.round((sf - 1) * 100);
    return `Tight margin (+${pct}% above limit). Safe for static loads, though dynamic shocks leave limited reserve.`;
  }
  const pct = Math.round((sf - 1) * 100);
  return `Healthy design margin (+${pct}% capacity above failure load), meeting typical >= 1.5x industrial targets.`;
}

export function explainPeakStress(peakMpa: number, allowableMpa: number): string {
  if (!Number.isFinite(allowableMpa) || allowableMpa <= 0) {
    return `Peak simulated stress is ${peakMpa} MPa across the loaded geometry.`;
  }
  const utilPct = Math.round((peakMpa / allowableMpa) * 100);
  if (utilPct > 100) {
    return `Uses ${utilPct}% of allowable strength (${allowableMpa} MPa) — localized yielding likely without reinforcement.`;
  }
  if (utilPct > 80) {
    return `Uses ${utilPct}% of allowable strength (${allowableMpa} MPa); approaching upper design limit.`;
  }
  return `Uses ${utilPct}% of allowable strength (${allowableMpa} MPa), leaving comfortable elastic reserve.`;
}

export function explainMassAndCollisions(massKg: number, collisionCount: number, minClearanceMm: number): string {
  if (collisionCount > 0) {
    return `${collisionCount} geometric clash(es) detected — parts overlap and will not assemble without clearance edits.`;
  }
  if (minClearanceMm < 2) {
    return `Parts fit cleanly (${massKg} kg total), though tightest gap (${minClearanceMm} mm) needs close tolerance control.`;
  }
  return `Zero part collisions (${minClearanceMm} mm min clearance) across ${massKg} kg total assembly mass.`;
}

export function explainUnitCost(dfm: DFMReport): string {
  const matPct = dfm.estimated_unit_cost_usd > 0 ? Math.round((dfm.material_cost_usd / dfm.estimated_unit_cost_usd) * 100) : 0;
  return `Raw material accounts for ~${matPct}% ($${dfm.material_cost_usd}) and machining/tooling for $${dfm.machining_cost_usd} at readiness ${dfm.manufacturability_index}/100.`;
}

export function explainCalculationEntry(entry: CalculationEntry): string {
  if (entry.safety_factor !== null && Number.isFinite(entry.safety_factor)) {
    const marginPct = Math.round((entry.safety_factor - 1) * 100);
    if (entry.safety_factor < 1.0) {
      return `Exceeds limit (${entry.safety_factor}x SF). Adjust geometry or material before release.`;
    }
    if (entry.safety_factor < 1.35) {
      return `Passing with slim +${marginPct}% reserve (${entry.safety_factor}x SF).`;
    }
    return `Comfortable +${marginPct}% reserve against ${entry.allowable ?? 'design'} ${entry.unit} limit.`;
  }
  if (entry.allowable !== null && entry.allowable > 0 && Number.isFinite(entry.value)) {
    const ratioPct = Math.round((entry.value / entry.allowable) * 100);
    return entry.status === 'fail'
      ? `At ${ratioPct}% of ${entry.allowable} ${entry.unit} limit — violates target.`
      : `Operating at ${ratioPct}% of ${entry.allowable} ${entry.unit} allowable cap.`;
  }
  return entry.status === 'pass'
    ? 'Meets analytical engineering target within verified model bounds.'
    : 'Review parameter inputs against standard sizing limits.';
}

export function explainSimulationSummary(
  kind: 'structural' | 'modal' | 'thermal' | 'fluid_or_elec',
  sims: SimulationSuite
): string {
  if (kind === 'structural') {
    const fea = sims.structural_fea;
    const util = fea.allowable_stress_mpa > 0 ? Math.round((fea.max_von_mises_mpa / fea.allowable_stress_mpa) * 100) : 0;
    return `Peak deflection is ${fea.max_displacement_mm} mm using ${util}% of allowable material stress.`;
  }
  if (kind === 'modal') {
    const modal = sims.modal_analysis;
    const ratio = modal.operating_excitation_hz > 0
      ? Math.round((modal.first_natural_freq_hz / modal.operating_excitation_hz) * 10) / 10
      : 0;
    if (ratio >= 1.25 || modal.status === 'pass') {
      return `First natural frequency is ${ratio}x operating excitation (${modal.operating_excitation_hz} Hz), avoiding resonance.`;
    }
    return `Natural frequency sits close to operating excitation (${modal.operating_excitation_hz} Hz) — stiffen supports to avoid vibration.`;
  }
  if (kind === 'thermal') {
    const th = sims.thermal_analysis;
    const headroom = Math.round((th.allowable_temp_c - th.max_temp_c) * 10) / 10;
    return headroom >= 0
      ? `Runs ${headroom}°C cooler than the ${th.allowable_temp_c}°C continuous operating limit.`
      : `Exceeds thermal limit by ${Math.abs(headroom)}°C — add cooling surface area or airflow.`;
  }
  if (sims.electrical_analysis?.applicable) {
    const el = sims.electrical_analysis;
    return `Delivers ${el.efficiency_pct}% efficiency with ${el.voltage_drop_pct}% line drop and +${el.pcb_trace_temp_rise_c}°C trace rise.`;
  }
  const cfd = sims.cfd_flow;
  if (cfd.applicable === false) {
    return 'Solid structure without internal fluid flow — CFD skipped intentionally.';
  }
  return `${cfd.flow_regime} flow regime (Re=${cfd.reynolds_number.toLocaleString()}) with ${cfd.pressure_drop_kpa} kPa pressure loss.`;
}

export function explainDFMSummary(dfm: DFMReport, gdt: GDTReport): string {
  const fails = dfm.checks.filter((c) => c.status === 'fail').length;
  const warns = dfm.checks.filter((c) => c.status === 'warning').length;
  const tolMargin = Math.round((gdt.allowable_stackup_mm - gdt.rss_stackup_mm) * 100) / 100;
  if (fails > 0) {
    return `${fails} manufacturability blocker(s) need attention before CNC/fabrication release; RSS tolerance stackup is ${gdt.rss_stackup_mm} mm.`;
  }
  if (warns > 0) {
    return `Manufacturable (${dfm.manufacturability_index}/100) with ${warns} shop advisory note(s) and ${tolMargin} mm stackup margin.`;
  }
  return `Ready for standard shop fabrication (${dfm.manufacturability_index}/100 readiness) with ${gdt.rss_stackup_mm} mm RSS tolerance stackup inside ${gdt.allowable_stackup_mm} mm target.`;
}
