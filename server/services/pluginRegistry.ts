import type {
  CADAssemblySpec,
  CalculationSuite,
  DesignParameters,
  EngineeringPluginManifest,
} from '../../src/types/engineering.js';

export interface EngineeringPluginDefinition extends EngineeringPluginManifest {
  dependencies: string[];
  input_schema_summary: string;
  output_schema_summary: string;
  custom_evaluator?: (params: DesignParameters) => Record<string, unknown>;
}

const PLUGIN_STORE = new Map<string, EngineeringPluginDefinition>();

const BUILTIN_PLUGINS: EngineeringPluginDefinition[] = [
  {
    plugin_id: 'plugin-gearbox-reducer',
    name: 'Helical & Spur Gearbox Reducer Engine',
    version: '2.1.0',
    discipline: 'Power Transmission & Machine Design',
    supported_categories: ['gearbox_reducer'],
    capabilities: ['AGMA 2001 Bending/Pitting', 'DIN 743 Shaft Fatigue', 'ISO 281 Bearing Selection', 'Involute 3D CAD'],
    supported_operations: ['calculate', 'generate_cad', 'simulate', 'optimize'],
    required_engines: ['Kinetix Built-in Solver'],
    dependencies: [],
    input_schema_summary: 'power_kw, input_rpm, gear_ratio, module_mm, pinion_teeth, face_width_mm',
    output_schema_summary: 'CalculationSuite, CADAssemblySpec, SimulationSuite',
    active: true,
    builtin: true,
    health_status: 'healthy',
  },
  {
    plugin_id: 'plugin-cantilever-bracket',
    name: 'Structural Cantilever & Gusset Bracket Engine',
    version: '2.0.0',
    discipline: 'Structural & Mechanical Engineering',
    supported_categories: ['cantilever_bracket'],
    capabilities: ['AISC 360 Flexural Yield', 'L/300 Deflection', 'Bolt Shear-Tension VDI 2230', 'I-Section CAD'],
    supported_operations: ['calculate', 'generate_cad', 'simulate', 'optimize'],
    required_engines: ['Kinetix Built-in Solver'],
    dependencies: [],
    input_schema_summary: 'load_n, arm_length_mm, beam_height_mm, beam_width_mm, bolt_count',
    output_schema_summary: 'CalculationSuite, CADAssemblySpec, SimulationSuite',
    active: true,
    builtin: true,
    health_status: 'healthy',
  },
  {
    plugin_id: 'plugin-pressure-vessel',
    name: 'ASME BPVC Sec VIII Pressure Vessel Engine',
    version: '2.0.0',
    discipline: 'Chemical & Process Equipment',
    supported_categories: ['pressure_vessel'],
    capabilities: ['ASME UG-27 Shell Thickness', 'UG-32 Ellipsoidal Head', 'MAWP & Hydrotest', 'Nozzle CAD'],
    supported_operations: ['calculate', 'generate_cad', 'simulate', 'optimize'],
    required_engines: ['Kinetix Built-in Solver'],
    dependencies: [],
    input_schema_summary: 'design_pressure_mpa, internal_diameter_mm, cylindrical_length_mm, shell_thickness_mm',
    output_schema_summary: 'CalculationSuite, CADAssemblySpec, SimulationSuite',
    active: true,
    builtin: true,
    health_status: 'healthy',
  },
  {
    plugin_id: 'plugin-heat-exchanger',
    name: 'TEMA Shell-and-Tube Heat Exchanger Engine',
    version: '2.0.0',
    discipline: 'Thermal & Fluid Engineering',
    supported_categories: ['heat_exchanger'],
    capabilities: ['LMTD & Kern Sizing', 'Dittus-Boelter Convection', 'Darcy-Weisbach ΔP', 'Tube Bundle CAD'],
    supported_operations: ['calculate', 'generate_cad', 'simulate', 'optimize'],
    required_engines: ['Kinetix Built-in Solver'],
    dependencies: [],
    input_schema_summary: 'heat_duty_kw, hot_inlet_c, hot_outlet_c, cold_inlet_c, tube_count, shell_id_mm',
    output_schema_summary: 'CalculationSuite, CADAssemblySpec, SimulationSuite',
    active: true,
    builtin: true,
    health_status: 'healthy',
  },
  {
    plugin_id: 'plugin-bim-building',
    name: 'Universal BIM & Multidisciplinary Building Engine',
    version: '1.4.0',
    discipline: 'Architectural, Structural & MEP Building Services',
    supported_categories: ['building_bim', 'industrial_facility'],
    capabilities: ['Multi-Storey Framing CAD', 'HVAC/Elec/Plumbing MEP Sizing', 'MEP Clash Detection', 'IFC4 Export', 'Quantity Take-off'],
    supported_operations: ['calculate', 'generate_cad', 'bim_coordination', 'clash_detect', 'optimize'],
    required_engines: ['Kinetix Built-in BIM & Structural Solver'],
    dependencies: ['plugin-structural-civil'],
    input_schema_summary: 'floors, span_m, building_width_m, building_length_m, occupancy_type',
    output_schema_summary: 'BIMModelData, CADAssemblySpec, ClashRegister',
    active: true,
    builtin: true,
    health_status: 'healthy',
    limitations: 'Produces parametric BIM layouts, schedules, and IFC4 STEP geometry; full Revit/IfcOpenShell family authoring is external.',
  },
  {
    plugin_id: 'plugin-structural-civil',
    name: 'Civil & Structural Truss / Bridge / Warehouse Engine',
    version: '1.3.0',
    discipline: 'Civil & Structural Engineering',
    supported_categories: ['bridge_structural', 'structural_steel_warehouse', 'universal_structural'],
    capabilities: ['Eurocode 2/3 & AISC 360 Beam/Column Sizing', 'Euler Buckling', 'Euler-Bernoulli Bridge/Girder FEA'],
    supported_operations: ['calculate', 'generate_cad', 'simulate', 'optimize'],
    required_engines: ['Kinetix Built-in Direct Stiffness FEA'],
    dependencies: [],
    input_schema_summary: 'span_m, design_load_kn, deck_width_m, column_spacing_m',
    output_schema_summary: 'CalculationSuite, CADAssemblySpec, SimulationSuite',
    active: true,
    builtin: true,
    health_status: 'healthy',
  },
  {
    plugin_id: 'plugin-electrical-pcb',
    name: 'Electrical Control Board & Enclosure Engine',
    version: '1.2.0',
    discipline: 'Electrical & Electronics Engineering',
    supported_categories: ['electronics_pcb', 'power_system'],
    capabilities: ['IPC-2221 Trace Width & Temp Rise', 'DC Bus Voltage Drop', 'Enclosure Thermal Dissipation', 'PCB + Chassis 3D CAD'],
    supported_operations: ['calculate', 'generate_cad', 'simulate'],
    required_engines: ['Kinetix Built-in Electrical & Thermal Solver'],
    dependencies: [],
    input_schema_summary: 'bus_voltage_v, max_current_a, pcb_width_mm, pcb_length_mm, ambient_temp_c',
    output_schema_summary: 'CalculationSuite, ElectricalAnalysis, CADAssemblySpec',
    active: true,
    builtin: true,
    health_status: 'healthy',
    limitations: 'Gerber copper routing and SPICE waveform simulation require external KiCad / ngspice installation.',
  },
  {
    plugin_id: 'plugin-piping-process',
    name: 'Hydraulic & Industrial Piping Network Engine',
    version: '1.2.0',
    discipline: 'Fluid Mechanics, Hydraulic & Process Engineering',
    supported_categories: ['piping_network', 'hydraulic_system', 'water_treatment_plant'],
    capabilities: ['Darcy-Weisbach Friction Drop', 'ASME B31.3 Pipe Wall', 'Pump Hydraulic Power', '3D Pipe Manifold CAD'],
    supported_operations: ['calculate', 'generate_cad', 'simulate'],
    required_engines: ['Kinetix Built-in 1D CFD Solver'],
    dependencies: [],
    input_schema_summary: 'flow_rate_m3_h, pipe_dn_mm, run_length_m, design_pressure_mpa',
    output_schema_summary: 'CalculationSuite, SimulationSuite, CADAssemblySpec',
    active: true,
    builtin: true,
    health_status: 'healthy',
  },
  {
    plugin_id: 'plugin-robotics-mechatronics',
    name: 'Robotic Manipulator & Actuator Kinematics Engine',
    version: '1.1.0',
    discipline: 'Robotics & Mechatronics',
    supported_categories: ['robotic_manipulator'],
    capabilities: ['Joint Static Torque & DOF', 'Link Deflection FEA', 'Articulated Arm 3D CAD'],
    supported_operations: ['calculate', 'generate_cad', 'simulate', 'optimize'],
    required_engines: ['Kinetix Built-in Kinematic & FEA Solver'],
    dependencies: [],
    input_schema_summary: 'reach_mm, payload_kg, dof_count, link_od_mm',
    output_schema_summary: 'CalculationSuite, DOFAnalysisReport, CADAssemblySpec',
    active: true,
    builtin: true,
    health_status: 'healthy',
  },
  {
    plugin_id: 'plugin-renewable-solar-wind',
    name: 'Solar PV & Wind Turbine Installation Engine',
    version: '1.1.0',
    discipline: 'Renewable Energy & Power Systems',
    supported_categories: ['solar_wind_energy'],
    capabilities: ['PV Peak kWp / Betz Wind Rotor Power', 'Wind Load Rack/Tower Bending', 'Solar/Turbine 3D CAD'],
    supported_operations: ['calculate', 'generate_cad', 'simulate'],
    required_engines: ['Kinetix Built-in Structural & Energy Solver'],
    dependencies: [],
    input_schema_summary: 'rated_power_kw, rotor_diam_m, panel_count, wind_speed_m_s',
    output_schema_summary: 'CalculationSuite, CADAssemblySpec',
    active: true,
    builtin: true,
    health_status: 'healthy',
  },
  {
    plugin_id: 'plugin-aerospace-marine',
    name: 'Aerospace Wing, EV Chassis & Marine Hull Preliminary Engine',
    version: '1.1.0',
    discipline: 'Aerospace, Automotive & Marine Engineering',
    supported_categories: ['aerospace_marine', 'automotive_chassis'],
    capabilities: ['Wing/Hull/Chassis Preliminary Sizing', 'Spar/Frame Bending FEA', '3D Aerofoil/Frame CAD'],
    supported_operations: ['calculate', 'generate_cad', 'simulate'],
    required_engines: ['Kinetix Built-in Structural FEA'],
    dependencies: [],
    input_schema_summary: 'span_mm, chord_mm, load_n, speed_m_s',
    output_schema_summary: 'CalculationSuite, CADAssemblySpec',
    active: true,
    builtin: true,
    health_status: 'healthy',
    limitations: '3D compressible CFD aerodynamics and crash explicit dynamics require external OpenFOAM / LS-DYNA solvers.',
  },
  {
    plugin_id: 'plugin-universal-parametric',
    name: 'Universal Parametric Primitive & Preliminary Engineering Fallback',
    version: '1.0.0',
    discipline: 'Multidisciplinary General Engineering',
    supported_categories: ['universal_parametric'],
    capabilities: ['Validated Parametric Primitives', 'Envelope & Mass Calculation', 'Basic Beam Stiffness FEA', 'DFM/BOM/STEP Export'],
    supported_operations: ['calculate', 'generate_cad', 'simulate'],
    required_engines: ['Kinetix Built-in Universal Solver'],
    dependencies: [],
    input_schema_summary: 'envelope dimensions, design load, operating temperature, material_id',
    output_schema_summary: 'CalculationSuite, CADAssemblySpec (tagged conceptual_primitive)',
    active: true,
    builtin: true,
    health_status: 'healthy',
    limitations: 'Used for novel or unfamiliar systems without a dedicated domain solver; models generated are labeled conceptual/preliminary until domain-specific verification.',
  },
];

for (const p of BUILTIN_PLUGINS) {
  PLUGIN_STORE.set(p.plugin_id, p);
}

export function listRegisteredPlugins(): EngineeringPluginDefinition[] {
  return Array.from(PLUGIN_STORE.values());
}

export function getPlugin(pluginId: string): EngineeringPluginDefinition | undefined {
  return PLUGIN_STORE.get(pluginId);
}

export function registerCustomPlugin(manifest: Omit<EngineeringPluginDefinition, 'builtin' | 'health_status'>): EngineeringPluginDefinition {
  const full: EngineeringPluginDefinition = {
    ...manifest,
    builtin: false,
    health_status: manifest.active ? 'healthy' : 'disabled',
  };
  PLUGIN_STORE.set(full.plugin_id, full);
  return full;
}

export function togglePluginActive(pluginId: string, active: boolean): EngineeringPluginDefinition | null {
  const p = PLUGIN_STORE.get(pluginId);
  if (!p) return null;
  p.active = active;
  p.health_status = active ? 'healthy' : 'disabled';
  return p;
}

export function resolvePluginForCategory(category: string): EngineeringPluginDefinition {
  for (const p of PLUGIN_STORE.values()) {
    if (p.active && p.supported_categories.includes(category)) {
      return p;
    }
  }
  return PLUGIN_STORE.get('plugin-universal-parametric')!;
}

// Isolated plugin execution wrapper: ensures a failed or slow plugin never crashes the core platform
export async function runPluginSafely<T>(
  pluginId: string,
  fn: () => Promise<T> | T,
  timeoutMs = 15000
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const plugin = PLUGIN_STORE.get(pluginId);
  if (plugin && !plugin.active) {
    return { ok: false, error: `Plugin "${pluginId}" is disabled.` };
  }

  let timer: NodeJS.Timeout | undefined;
  try {
    const result = await Promise.race([
      Promise.resolve().then(fn),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Plugin "${pluginId}" timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
    if (plugin) plugin.health_status = 'healthy';
    return { ok: true, data: result };
  } catch (err) {
    if (plugin) plugin.health_status = 'degraded';
    return { ok: false, error: err instanceof Error ? err.message : 'Plugin execution error' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export type PluginOutputBundle = {
  calculations?: CalculationSuite;
  cad?: CADAssemblySpec;
};
