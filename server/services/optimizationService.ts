import type {
  DesignParameters,
  OptimizationIteration,
} from '../../src/types/engineering.js';
import { runInterferenceDetection } from './assemblyInterferenceService.js';
import { generateParametricCAD } from './cadGenerationService.js';
import { getUniversalDefaultParameters } from './materialLibrary.js';
import { runDeterministicCalculations, snapStandardModule } from './mechanicalCalculationService.js';
import { runNumericalSimulations } from './simulationService.js';

export type OptimizationObjective = 'balanced_safety' | 'min_mass' | 'min_cost' | 'thermal_efficiency';

export function runAutonomousOptimization(
  projectId: string,
  initialParams: DesignParameters,
  maxIterations = 6,
  objective: OptimizationObjective = 'balanced_safety'
): {
  optimizedParams: DesignParameters;
  iterations: OptimizationIteration[];
} {
  let current: DesignParameters = {
    ...initialParams,
    universal_params: initialParams.universal_params
      ? structuredClone(initialParams.universal_params)
      : undefined,
  };
  const iterations: OptimizationIteration[] = [];
  const category = current.project_category || current.domain_type;

  const setUnivNum = (key: string, val: number, fallback: number) => {
    if (!current.universal_params) {
      current.universal_params = getUniversalDefaultParameters(category);
    }
    if (current.universal_params[key]) {
      current.universal_params[key] = {
        ...current.universal_params[key],
        value: val,
        provenance: 'simulation_derived',
      };
    } else {
      current.universal_params[key] = {
        key,
        label: key,
        value: val,
        unit: '',
        discipline: 'structural',
        provenance: 'simulation_derived',
        editable: true,
      };
    }
    return fallback;
  };

  const getUnivNum = (key: string, fallback: number): number => {
    const v = current.universal_params?.[key]?.value;
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  };

  for (let iter = 1; iter <= maxIterations; iter++) {
    const calcs = runDeterministicCalculations(current);
    const cad = generateParametricCAD(projectId, iter, current, calcs);
    const sims = runNumericalSimulations(current, calcs, cad);
    const interf = runInterferenceDetection(cad);

    const calcOk = calcs.overall_status === 'pass';
    const feaOk = sims.structural_fea.status !== 'fail';
    const thermalOk = sims.thermal_analysis.status === 'pass';
    const interfOk = interf.collision_count === 0;

    // If safety/thermal/interference all pass, optionally do 1 min-mass trim if objective === 'min_mass' and high safety factor
    if (calcOk && feaOk && thermalOk && interfOk) {
      if (objective === 'min_mass' && iter === 1 && calcs.minimum_safety_factor > 2.6 && category === 'cantilever_bracket') {
        const oldW = current.web_thickness_mm;
        if (oldW > 8) {
          current.web_thickness_mm = Math.max(8, Math.round(oldW * 0.85));
          iterations.push({
            iteration: iter,
            objective,
            trigger_failure: 'Excess structural mass with high SF > 2.6',
            parameter_changed: 'web_thickness_mm',
            old_value: oldW,
            new_value: current.web_thickness_mm,
            rationale: 'Minimized web mass while preserving AISC 360 safety factor >= 1.67.',
            resulting_min_sf: calcs.minimum_safety_factor,
            mass_kg: cad.total_mass_kg,
            status: 'converged',
          });
          continue;
        }
      }
      if (iterations.length > 0) {
        iterations[iterations.length - 1].status = 'converged';
      }
      break;
    }

    let changed = false;
    const prevParams = structuredClone(current);

    if (category === 'gearbox_reducer') {
      const bendEntry = calcs.entries.find((e) => e.id === 'calc-gear-bend');
      const contactEntry = calcs.entries.find((e) => e.id === 'calc-gear-contact');
      const shaftInEntry = calcs.entries.find((e) => e.id === 'calc-shaft-in');
      const shaftOutEntry = calcs.entries.find((e) => e.id === 'calc-shaft-out');
      const brgInEntry = calcs.entries.find((e) => e.id === 'calc-bearing-in');

      if ((bendEntry && bendEntry.status === 'fail') || (contactEntry && contactEntry.status === 'fail')) {
        const oldMod = current.module_mm;
        const nextMod = snapStandardModule(oldMod + 0.5);
        if (nextMod > oldMod) {
          current.module_mm = nextMod;
          current.face_width_mm = Math.round(current.face_width_mm * 1.15);
          iterations.push({
            iteration: iter,
            objective,
            trigger_failure: `Gear stress SF below standard (${bendEntry?.safety_factor} / ${contactEntry?.safety_factor})`,
            parameter_changed: 'module_mm & face_width_mm',
            old_value: oldMod,
            new_value: nextMod,
            rationale: 'Stepped gear module to next DIN 780 standard size and widened face width +15% to lower root bending & Hertzian stress.',
            resulting_min_sf: calcs.minimum_safety_factor,
            mass_kg: cad.total_mass_kg,
            status: 'improved',
          });
          changed = true;
        } else {
          const oldW = current.face_width_mm;
          current.face_width_mm = Math.round(oldW * 1.25);
          iterations.push({
            iteration: iter,
            objective,
            trigger_failure: `Gear contact/bending SF marginal (${calcs.minimum_safety_factor})`,
            parameter_changed: 'face_width_mm',
            old_value: oldW,
            new_value: current.face_width_mm,
            rationale: 'Widened gear face width by 25% to increase tooth load distribution area.',
            resulting_min_sf: calcs.minimum_safety_factor,
            mass_kg: cad.total_mass_kg,
            status: 'improved',
          });
          changed = true;
        }
      } else if ((shaftInEntry && shaftInEntry.status === 'fail') || sims.structural_fea.status === 'fail') {
        const oldD = current.input_shaft_diam_mm;
        current.input_shaft_diam_mm = Math.round(oldD + 5);
        iterations.push({
          iteration: iter,
          objective,
          trigger_failure: `Input shaft fatigue/FEA stress exceeded allowable (SF=${Math.min(shaftInEntry?.safety_factor ?? 2, sims.structural_fea.safety_factor)})`,
          parameter_changed: 'input_shaft_diam_mm',
          old_value: oldD,
          new_value: current.input_shaft_diam_mm,
          rationale: 'Increased input shaft diameter by 5 mm (cubic section modulus gain d³) to satisfy DIN 743 endurance limit.',
          resulting_min_sf: calcs.minimum_safety_factor,
          mass_kg: cad.total_mass_kg,
          status: 'improved',
        });
        changed = true;
      } else if (shaftOutEntry && shaftOutEntry.status === 'fail') {
        const oldD = current.output_shaft_diam_mm;
        current.output_shaft_diam_mm = Math.round(oldD + 6);
        iterations.push({
          iteration: iter,
          objective,
          trigger_failure: `Output shaft fatigue SF (${shaftOutEntry.safety_factor}) < 1.60`,
          parameter_changed: 'output_shaft_diam_mm',
          old_value: oldD,
          new_value: current.output_shaft_diam_mm,
          rationale: 'Increased output shaft diameter by 6 mm to handle full multiplied output torque.',
          resulting_min_sf: calcs.minimum_safety_factor,
          mass_kg: cad.total_mass_kg,
          status: 'improved',
        });
        changed = true;
      } else if (brgInEntry && brgInEntry.status === 'fail') {
        const oldD = current.input_shaft_diam_mm;
        current.input_shaft_diam_mm = Math.round(oldD + 5);
        iterations.push({
          iteration: iter,
          objective,
          trigger_failure: `Bearing L10h (${brgInEntry.value} hrs) < target ${current.target_life_hours} hrs`,
          parameter_changed: 'input_shaft_diam_mm (bearing series upgrade)',
          old_value: oldD,
          new_value: current.input_shaft_diam_mm,
          rationale: 'Stepped shaft journal diameter to qualify higher-capacity rolling bearing series.',
          resulting_min_sf: calcs.minimum_safety_factor,
          mass_kg: cad.total_mass_kg,
          status: 'improved',
        });
        changed = true;
      } else if (!interfOk) {
        const oldSpan = current.bearing_span_mm;
        current.bearing_span_mm = oldSpan + 20;
        iterations.push({
          iteration: iter,
          objective,
          trigger_failure: `Geometric clearance collision (${interf.collision_count} detected)`,
          parameter_changed: 'bearing_span_mm',
          old_value: oldSpan,
          new_value: current.bearing_span_mm,
          rationale: 'Expanded bearing span to eliminate axial/radial assembly interference.',
          resulting_min_sf: calcs.minimum_safety_factor,
          mass_kg: cad.total_mass_kg,
          status: 'improved',
        });
        changed = true;
      }
    } else if (category === 'cantilever_bracket') {
      const oldH = current.beam_height_mm;
      current.beam_height_mm = Math.round(oldH * 1.18);
      current.flange_thickness_mm = Math.round(current.flange_thickness_mm + 2);
      current.bolt_diam_mm = Math.max(current.bolt_diam_mm, 16);
      iterations.push({
        iteration: iter,
        objective,
        trigger_failure: calcs.critical_failure_reasons[0] ?? 'FEA stress/deflection exceeded limit',
        parameter_changed: 'beam_height_mm & flange_thickness_mm',
        old_value: oldH,
        new_value: current.beam_height_mm,
        rationale: 'Increased I-beam section depth (+18%) and flange thickness to boost bending inertia I_xx.',
        resulting_min_sf: calcs.minimum_safety_factor,
        mass_kg: cad.total_mass_kg,
        status: 'improved',
      });
      changed = true;
    } else if (category === 'pressure_vessel') {
      const oldT = current.shell_thickness_mm;
      current.shell_thickness_mm = Math.ceil(oldT + 3);
      current.head_thickness_mm = Math.ceil(current.head_thickness_mm + 3);
      iterations.push({
        iteration: iter,
        objective,
        trigger_failure: calcs.critical_failure_reasons[0] ?? 'ASME BPVC required wall thickness shortfall',
        parameter_changed: 'shell_thickness_mm & head_thickness_mm',
        old_value: oldT,
        new_value: current.shell_thickness_mm,
        rationale: 'Incremented shell & ellipsoidal head plate thickness by 3 mm to satisfy ASME UG-27/UG-32 + corrosion allowance.',
        resulting_min_sf: calcs.minimum_safety_factor,
        mass_kg: cad.total_mass_kg,
        status: 'improved',
      });
      changed = true;
    } else if (category === 'heat_exchanger') {
      const oldCount = current.tube_count;
      current.tube_count = Math.round(oldCount * 1.18);
      current.shell_id_mm = Math.round(current.shell_id_mm * 1.08);
      iterations.push({
        iteration: iter,
        objective,
        trigger_failure: calcs.critical_failure_reasons[0] ?? 'Heat transfer area margin < 1.10',
        parameter_changed: 'tube_count & shell_id_mm',
        old_value: oldCount,
        new_value: current.tube_count,
        rationale: 'Added 18% more tubes and scaled shell ID to meet TEMA 10% over-surface margin.',
        resulting_min_sf: calcs.minimum_safety_factor,
        mass_kg: cad.total_mass_kg,
        status: 'improved',
      });
      changed = true;
    } else if (category === 'building_bim' || category === 'industrial_facility') {
      const oldCol = getUnivNum('column_size_mm', 400);
      const oldSlab = getUnivNum('slab_thickness_mm', 220);
      const nextCol = Math.round(oldCol + 50);
      const nextSlab = Math.round(oldSlab + 20);
      setUnivNum('column_size_mm', nextCol, oldCol);
      setUnivNum('slab_thickness_mm', nextSlab, oldSlab);
      iterations.push({
        iteration: iter,
        objective,
        trigger_failure: calcs.critical_failure_reasons[0] ?? 'BIM Structural Column/Slab Utilization',
        parameter_changed: 'column_size_mm & slab_thickness_mm',
        old_value: oldCol,
        new_value: nextCol,
        rationale: 'Upsized RC column cross-section +50 mm and slab thickness +20 mm per Eurocode 2 ULS/SLS limits.',
        resulting_min_sf: calcs.minimum_safety_factor,
        mass_kg: cad.total_mass_kg,
        status: 'improved',
      });
      changed = true;
    } else if (category === 'bridge_structural' || category === 'structural_steel_warehouse' || category === 'universal_structural') {
      const oldH = getUnivNum('girder_depth_mm', 800);
      const nextH = Math.round(oldH * 1.15);
      setUnivNum('girder_depth_mm', nextH, oldH);
      iterations.push({
        iteration: iter,
        objective,
        trigger_failure: calcs.critical_failure_reasons[0] ?? 'Girder Bending / Deflection Limit',
        parameter_changed: 'girder_depth_mm',
        old_value: oldH,
        new_value: nextH,
        rationale: 'Increased primary plate girder depth (+15%) to satisfy Eurocode 3 bending & L/360 deflection.',
        resulting_min_sf: calcs.minimum_safety_factor,
        mass_kg: cad.total_mass_kg,
        status: 'improved',
      });
      changed = true;
    } else if (category === 'electronics_pcb' || category === 'power_system') {
      const oldTrace = getUnivNum('trace_width_mm', 4.5);
      const oldSink = getUnivNum('heatsink_area_cm2', 420);
      const nextTrace = Math.round((oldTrace + 2.0) * 10) / 10;
      setUnivNum('trace_width_mm', nextTrace, oldTrace);
      setUnivNum('heatsink_area_cm2', Math.round(oldSink * 1.25), oldSink);
      iterations.push({
        iteration: iter,
        objective,
        trigger_failure: calcs.critical_failure_reasons[0] ?? 'IPC-2221 Trace Rise / Thermal Limit',
        parameter_changed: 'trace_width_mm & heatsink_area_cm2',
        old_value: oldTrace,
        new_value: nextTrace,
        rationale: 'Widened 2oz copper power trace and expanded heatsink convection area by 25%.',
        resulting_min_sf: calcs.minimum_safety_factor,
        mass_kg: cad.total_mass_kg,
        status: 'improved',
      });
      changed = true;
    } else if (category === 'piping_network' || category === 'hydraulic_system' || category === 'water_treatment_plant') {
      const oldWall = getUnivNum('pipe_wall_mm', 7.1);
      const nextWall = Math.round((oldWall + 2.0) * 10) / 10;
      setUnivNum('pipe_wall_mm', nextWall, oldWall);
      iterations.push({
        iteration: iter,
        objective,
        trigger_failure: calcs.critical_failure_reasons[0] ?? 'ASME B31.3 Pipe Wall Thickness',
        parameter_changed: 'pipe_wall_mm',
        old_value: oldWall,
        new_value: nextWall,
        rationale: 'Stepped pipe schedule wall thickness +2.0 mm to satisfy internal design pressure.',
        resulting_min_sf: calcs.minimum_safety_factor,
        mass_kg: cad.total_mass_kg,
        status: 'improved',
      });
      changed = true;
    } else if (category === 'robotic_manipulator') {
      const oldOd = getUnivNum('link_od_mm', 110);
      const nextOd = Math.round(oldOd + 15);
      setUnivNum('link_od_mm', nextOd, oldOd);
      iterations.push({
        iteration: iter,
        objective,
        trigger_failure: calcs.critical_failure_reasons[0] ?? 'Robotic Arm Link Bending / Deflection',
        parameter_changed: 'link_od_mm',
        old_value: oldOd,
        new_value: nextOd,
        rationale: 'Increased hollow boom tube OD +15 mm to boost bending stiffness and pose repeatability.',
        resulting_min_sf: calcs.minimum_safety_factor,
        mass_kg: cad.total_mass_kg,
        status: 'improved',
      });
      changed = true;
    } else {
      const oldWall = getUnivNum('wall_thickness_mm', 10);
      const nextWall = Math.round(oldWall + 3);
      setUnivNum('wall_thickness_mm', nextWall, oldWall);
      iterations.push({
        iteration: iter,
        objective,
        trigger_failure: calcs.critical_failure_reasons[0] ?? 'Envelope Structural/FEA Margin Below Floor',
        parameter_changed: 'wall_thickness_mm',
        old_value: oldWall,
        new_value: nextWall,
        rationale: 'Increased primary structural section thickness by 3 mm to satisfy yield safety margin.',
        resulting_min_sf: calcs.minimum_safety_factor,
        mass_kg: cad.total_mass_kg,
        status: 'improved',
      });
      changed = true;
    }

    if (!changed) {
      current = prevParams;
      break;
    }
  }

  if (iterations.length > 0) {
    const finalCalcs = runDeterministicCalculations(current);
    const finalCad = generateParametricCAD(projectId, iterations.length + 1, current, finalCalcs);
    iterations[iterations.length - 1].resulting_min_sf = finalCalcs.minimum_safety_factor;
    iterations[iterations.length - 1].mass_kg = finalCad.total_mass_kg;
    if (finalCalcs.overall_status === 'pass') {
      iterations[iterations.length - 1].status = 'converged';
    }
  }

  return { optimizedParams: current, iterations };
}
