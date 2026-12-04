import assert from 'node:assert/strict';
import { runInterferenceDetection } from '../services/assemblyInterferenceService.js';
import { generateDXF, generateParametricCAD, generateSTL, generateStepAP242, generateTechnicalDrawingSVG } from '../services/cadGenerationService.js';
import { getDefaultParameters } from '../services/materialLibrary.js';
import { runDeterministicCalculations } from '../services/mechanicalCalculationService.js';
import { runAutonomousOptimization } from '../services/optimizationService.js';
import { runNumericalSimulations } from '../services/simulationService.js';

// 1. Test Gearbox Deterministic Calculations + Optimization Convergence
const weakGearbox = getDefaultParameters('gearbox_reducer');
weakGearbox.module_mm = 2.0;
weakGearbox.face_width_mm = 26;
weakGearbox.input_shaft_diam_mm = 26;

const initialCalcs = runDeterministicCalculations(weakGearbox);
assert.equal(initialCalcs.overall_status, 'fail', 'Undersized gearbox should fail AGMA/DIN checks');

const opt = runAutonomousOptimization('test-gbx', weakGearbox, 6);
assert.ok(opt.iterations.length > 0, 'Optimization loop should record parameter adjustments');
const optCalcs = runDeterministicCalculations(opt.optimizedParams);
assert.ok(optCalcs.minimum_safety_factor > initialCalcs.minimum_safety_factor, 'Safety factor must improve after optimization');

// 2. Test Parametric CAD + STEP/DXF/STL/SVG Generators
const cad = generateParametricCAD('test-gbx', 2, opt.optimizedParams, optCalcs);
assert.ok(cad.components.length >= 6, 'Gearbox CAD must contain shafts, gears, bearings, and housing');
assert.ok(cad.total_mass_kg > 5, 'Gearbox mass should be physically realistic');

const stepText = generateStepAP242(cad, 'Test Gearbox');
assert.ok(stepText.startsWith('ISO-10303-21;'), 'STEP AP242 must have valid ISO-10303-21 header');
assert.ok(stepText.includes('CYLINDRICAL_SURFACE'), 'STEP AP242 must contain B-Rep entities');

const dxfText = generateDXF(cad);
assert.ok(dxfText.includes('ENTITIES') && dxfText.includes('EOF'), 'DXF must contain valid ENTITIES and EOF');

const stlText = generateSTL(cad);
assert.ok(stlText.includes('facet normal'), 'STL must contain triangulated facets');

const svgText = generateTechnicalDrawingSVG(cad, 'Test Gearbox');
assert.ok(svgText.includes('<svg') && svgText.includes('THIRD-ANGLE PROJECTION'), 'SVG drawing must include ISO title block');

// 3. Test Interference & Numerical FEA/Modal/Thermal/CFD Solvers
const interf = runInterferenceDetection(cad);
assert.equal(interf.collision_count, 0, 'Optimized gearbox should have zero interference collisions');

const sims = runNumericalSimulations(opt.optimizedParams, optCalcs, cad);
assert.ok(sims.structural_fea.max_von_mises_mpa > 0, 'FEA solver must compute positive Von Mises stress');
assert.ok(sims.structural_fea.stress_profile_stations.length === 17, 'FEA solver must populate 17 nodal stations');
assert.ok(sims.modal_analysis.modes.length === 3, 'Modal solver must return 3 natural frequencies');
assert.ok(sims.cfd_flow.reynolds_number > 0, 'CFD solver must compute positive Reynolds number');

console.log('ALL DETERMINISTIC ENGINEERING, CAD, FEA & OPTIMIZATION TESTS PASSED');
