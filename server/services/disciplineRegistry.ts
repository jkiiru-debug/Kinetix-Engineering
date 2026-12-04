import type {
  CapabilityAvailability,
  DiscoveredDiscipline,
} from '../../src/types/engineering.js';

export interface DisciplineDefinition {
  id: string;
  name: string;
  cluster: DiscoveredDiscipline['cluster'];
  keywords: string[];
  dependencies: string[];
  supported_capabilities: string[];
  unsupported_capabilities: string[];
}

const DISCIPLINE_REGISTRY: Map<string, DisciplineDefinition> = new Map();

const INITIAL_DISCIPLINES: DisciplineDefinition[] = [
  // Mechanical and Manufacturing
  {
    id: 'mechanical',
    name: 'Mechanical Engineering',
    cluster: 'mechanical_manufacturing',
    keywords: ['mechanical', 'machine', 'shaft', 'mechanism', 'actuator', 'linkage', 'bracket', 'fixture', 'press', 'compressor'],
    dependencies: ['materials', 'manufacturing'],
    supported_capabilities: ['Parametric 3D CAD', 'Direct Stiffness Structural FEA', 'Modal Vibration', 'GD&T & DFM'],
    unsupported_capabilities: ['Physical prototype lab testing'],
  },
  {
    id: 'machine_design',
    name: 'Machine Design',
    cluster: 'mechanical_manufacturing',
    keywords: ['machine design', 'gearbox', 'reducer', 'transmission', 'bearing', 'spindle', 'conveyor', 'crane', 'winch', 'agricultural machine'],
    dependencies: ['mechanical', 'power_transmission', 'tribology', 'manufacturing'],
    supported_capabilities: ['DIN 743 Shaft Fatigue', 'ISO 281 Bearing Life', 'STEP/DXF/STL Export'],
    unsupported_capabilities: ['Explicit dynamic impact solver (LS-DYNA)'],
  },
  {
    id: 'manufacturing',
    name: 'Manufacturing Engineering',
    cluster: 'mechanical_manufacturing',
    keywords: ['cnc', 'machining', 'sheet metal', 'welding', 'fabrication', 'casting', 'molding', 'production line', 'factory'],
    dependencies: ['materials'],
    supported_capabilities: ['DFM Checklists', 'Cutting Lists', 'BOM Costing', 'Quality Inspection Plans'],
    unsupported_capabilities: ['5-axis G-code CAM post-processing'],
  },
  {
    id: 'product_design',
    name: 'Product Design',
    cluster: 'mechanical_manufacturing',
    keywords: ['product', 'enclosure', 'consumer', 'ergonomic', 'housing', 'casing'],
    dependencies: ['mechanical', 'materials', 'manufacturing'],
    supported_capabilities: ['Parametric Enclosure CAD', 'Drop/Stiffness Sizing', 'DFM Assessment'],
    unsupported_capabilities: ['Photorealistic marketing raytracing'],
  },
  {
    id: 'industrial_equipment',
    name: 'Industrial Equipment',
    cluster: 'mechanical_manufacturing',
    keywords: ['industrial', 'plant', 'skid', 'equipment', 'processing', 'hopper', 'silo', 'mixer', 'agricultural'],
    dependencies: ['mechanical', 'structural', 'electrical', 'manufacturing'],
    supported_capabilities: ['Parametric Skid & Tank Geometry', 'Structural Frame Sizing', 'BOM & Schedule'],
    unsupported_capabilities: ['Discrete-event plant throughput simulation'],
  },
  {
    id: 'power_transmission',
    name: 'Power Transmission',
    cluster: 'mechanical_manufacturing',
    keywords: ['gear', 'gearbox', 'reducer', 'pinion', 'helical', 'spur', 'belt', 'pulley', 'drivetrain', 'torque', 'rpm'],
    dependencies: ['mechanical', 'tribology', 'thermal'],
    supported_capabilities: ['AGMA 2001 / ISO 6336 Gear Stress', 'Involute 3D Helical CAD', 'Autonomous Module Optimization'],
    unsupported_capabilities: ['Elastohydrodynamic contact CFD'],
  },
  {
    id: 'thermal',
    name: 'Thermal Engineering',
    cluster: 'mechanical_manufacturing',
    keywords: ['heat exchanger', 'thermal', 'cooling', 'heating', 'radiator', 'heatsink', 'boiler', 'condenser', 'temperature', 'hvac'],
    dependencies: ['fluid_mechanics', 'materials'],
    supported_capabilities: ['LMTD / Kern Sizing', 'Steady-State Thermal Resistance Network', 'Temperature Field Overlay'],
    unsupported_capabilities: ['Transient radiative Monte Carlo solver'],
  },
  {
    id: 'fluid_mechanics',
    name: 'Fluid Mechanics & Hydraulics',
    cluster: 'mechanical_manufacturing',
    keywords: ['fluid', 'cfd', 'flow', 'pipe', 'piping', 'pump', 'hydraulic', 'valve', 'pressure drop', 'water', 'manifold', 'nozzle'],
    dependencies: ['thermal', 'mechanical'],
    supported_capabilities: ['Darcy-Weisbach 1D CFD', 'Reynolds/Nusselt Solver', 'ASME B31.3 Pipe Sizing'],
    unsupported_capabilities: ['3D RANS/LES turbulence meshing (OpenFOAM uninstalled)'],
  },
  {
    id: 'materials',
    name: 'Materials Engineering',
    cluster: 'mechanical_manufacturing',
    keywords: ['material', 'alloy', 'steel', 'aluminum', 'titanium', 'composite', 'polymer', 'concrete', 'timber', 'ceramic'],
    dependencies: [],
    supported_capabilities: ['9-Family Verified Material Library', 'Custom Material Registration', 'Fatigue & Thermal Properties'],
    unsupported_capabilities: ['Microstructural crystal plasticity FEA'],
  },
  {
    id: 'tribology',
    name: 'Tribology & Lubrication',
    cluster: 'mechanical_manufacturing',
    keywords: ['lubrication', 'oil', 'iso vg', 'wear', 'friction', 'bearing', 'seal'],
    dependencies: ['mechanical', 'thermal'],
    supported_capabilities: ['ISO 3448 Oil Grade Selection', 'Churning & Bearing Heat Loss'],
    unsupported_capabilities: ['Molecular EHL film thickness solver'],
  },
  {
    id: 'mechatronics',
    name: 'Mechatronics',
    cluster: 'mechanical_manufacturing',
    keywords: ['mechatronics', 'actuator', 'servo', 'stepper', 'sensor', 'automation'],
    dependencies: ['mechanical', 'electrical', 'control'],
    supported_capabilities: ['Actuator Torque & Link Sizing', 'DOF Kinematic Analysis'],
    unsupported_capabilities: ['Real-time HIL firmware execution'],
  },

  // Civil & Built Environment
  {
    id: 'civil',
    name: 'Civil Engineering',
    cluster: 'civil_built_environment',
    keywords: ['civil', 'site', 'road', 'drainage', 'culvert', 'grading', 'bridge', 'infrastructure', 'treatment plant'],
    dependencies: ['geotechnical', 'structural', 'hydraulic'],
    supported_capabilities: ['Site Layout Primitives', 'Quantity Take-offs', 'Preliminary Hydraulic/Drainage Sizing'],
    unsupported_capabilities: ['GIS topographic DEM watershed raster solver'],
  },
  {
    id: 'structural',
    name: 'Structural Engineering',
    cluster: 'civil_built_environment',
    keywords: ['structural', 'beam', 'column', 'truss', 'warehouse', 'bridge', 'frame', 'cantilever', 'slab', 'foundation', 'steel', 'reinforced concrete'],
    dependencies: ['materials', 'geotechnical'],
    supported_capabilities: ['Euler-Bernoulli Beam FEA', 'Buckling & Deflection Limits (L/300)', 'AISC 360 / Eurocode 2/3 Checks'],
    unsupported_capabilities: ['Non-linear seismic time-history solver'],
  },
  {
    id: 'architectural',
    name: 'Architectural Engineering',
    cluster: 'civil_built_environment',
    keywords: ['building', 'house', 'residential', 'hospital', 'office', 'warehouse', 'storey', 'floor plan', 'bim', 'facade', 'elevation', 'roof'],
    dependencies: ['structural', 'building_services'],
    supported_capabilities: ['Multi-Storey BIM 3D Layout', 'Floor Plan SVG & Elevation', 'IFC4 STEP Export', 'Gross Area & Schedules'],
    unsupported_capabilities: ['Full interactive Revit/IfcOpenShell BIM authoring'],
  },
  {
    id: 'geotechnical',
    name: 'Geotechnical Engineering',
    cluster: 'civil_built_environment',
    keywords: ['soil', 'foundation', 'footing', 'pile', 'retaining wall', 'bearing capacity', 'geotechnical'],
    dependencies: ['civil'],
    supported_capabilities: ['Footing Bearing Pressure Sizing'],
    unsupported_capabilities: ['Plaxis 3D elastoplastic soil consolidation'],
  },
  {
    id: 'transportation',
    name: 'Transportation Engineering',
    cluster: 'civil_built_environment',
    keywords: ['road', 'highway', 'rail', 'bridge', 'traffic', 'runway', 'pavement'],
    dependencies: ['civil', 'geotechnical'],
    supported_capabilities: ['Span & Axle Load Preliminary Sizing'],
    unsupported_capabilities: ['Microscopic traffic simulation'],
  },
  {
    id: 'hydraulic',
    name: 'Hydraulic & Water Resources',
    cluster: 'civil_built_environment',
    keywords: ['water treatment', 'dam', 'spillway', 'channel', 'drainage', 'stormwater', 'reservoir', 'sewer', 'filtration'],
    dependencies: ['fluid_mechanics', 'civil', 'environmental'],
    supported_capabilities: ['Pipe/Channel Flow & Residence Time Sizing', 'Tank Geometry'],
    unsupported_capabilities: ['HEC-RAS 2D unsteady flood routing'],
  },
  {
    id: 'construction',
    name: 'Construction Engineering',
    cluster: 'civil_built_environment',
    keywords: ['construction', 'schedule', 'quantity takeoff', 'rebar', 'formwork', 'erection'],
    dependencies: ['structural', 'architectural'],
    supported_capabilities: ['Quantity Take-Offs', 'Construction Phase Schedule'],
    unsupported_capabilities: ['4D Primavera P6 critical path leveling'],
  },
  {
    id: 'building_services',
    name: 'Building Services (MEP / HVAC / Plumbing / Fire)',
    cluster: 'civil_built_environment',
    keywords: ['hvac', 'mep', 'plumbing', 'fire protection', 'sprinkler', 'chiller', 'duct', 'ventilation', 'hospital'],
    dependencies: ['architectural', 'electrical', 'thermal', 'fluid_mechanics'],
    supported_capabilities: ['HVAC Cooling/Airflow Sizing', 'MEP Clash Register vs Structure', 'Plumbing/Fire Estimates'],
    unsupported_capabilities: ['EnergyPlus hourly annual building simulation'],
  },

  // Electrical & Electronics
  {
    id: 'electrical',
    name: 'Electrical Engineering',
    cluster: 'electrical_electronics',
    keywords: ['electrical', 'voltage', 'current', 'circuit', 'panel', 'switchgear', 'transformer', 'motor', 'cable', 'power'],
    dependencies: ['thermal'],
    supported_capabilities: ['Ohm/Power Law & Voltage Drop', 'Demand kVA Sizing', 'Thermal Dissipation Check'],
    unsupported_capabilities: ['Three-phase short-circuit arc-flash transient solver'],
  },
  {
    id: 'power_systems',
    name: 'Power Systems & Renewable Energy',
    cluster: 'electrical_electronics',
    keywords: ['solar', 'pv', 'photovoltaic', 'wind turbine', 'substation', 'grid', 'inverter', 'battery', 'microgrid'],
    dependencies: ['electrical', 'structural'],
    supported_capabilities: ['PV / Wind Power Yield Sizing', 'Racking/Tower Structural Checks'],
    unsupported_capabilities: ['PSS/E grid transient stability solver'],
  },
  {
    id: 'electronics',
    name: 'Electronics & PCB Design',
    cluster: 'electrical_electronics',
    keywords: ['pcb', 'board', 'control board', 'electronics', 'microcontroller', 'mosfet', 'trace', 'enclosure', 'sensor'],
    dependencies: ['electrical', 'thermal', 'product_design'],
    supported_capabilities: ['IPC-2221 Trace Width & Temp Rise', 'Enclosure + PCB 3D CAD', 'Heatsink Thermal Check'],
    unsupported_capabilities: ['Gerber/KiCad auto-routing & SPICE transient waveform solver (ngspice uninstalled)'],
  },
  {
    id: 'embedded_systems',
    name: 'Embedded Systems',
    cluster: 'electrical_electronics',
    keywords: ['embedded', 'firmware', 'mcu', 'stm32', 'fpga', 'can bus', 'uart'],
    dependencies: ['electronics', 'control'],
    supported_capabilities: ['Power Budget & Enclosure I/O Sizing'],
    unsupported_capabilities: ['Firmware compilation & RTOS timing trace'],
  },
  {
    id: 'control',
    name: 'Control Engineering',
    cluster: 'electrical_electronics',
    keywords: ['control', 'pid', 'plc', 'scada', 'feedback', 'servo', 'loop'],
    dependencies: ['electrical', 'mechatronics'],
    supported_capabilities: ['Actuator Bandwidth & Loop Requirements'],
    unsupported_capabilities: ['Simulink nonlinear state-space simulation'],
  },
  {
    id: 'instrumentation',
    name: 'Instrumentation & Telecom',
    cluster: 'electrical_electronics',
    keywords: ['instrumentation', 'telemetry', 'transducer', 'antenna', 'rf', 'telecom', 'flowmeter'],
    dependencies: ['electronics'],
    supported_capabilities: ['Loop Budget & Mounting Geometry'],
    unsupported_capabilities: ['Full-wave Maxwell HFSS electromagnetic solver'],
  },

  // Advanced Engineering
  {
    id: 'aerospace',
    name: 'Aerospace & Aerodynamics',
    cluster: 'advanced_engineering',
    keywords: ['aircraft', 'wing', 'airfoil', 'aerospace', 'drone', 'uav', 'propulsion', 'fuselage', 'rocket', 'aerodynamic'],
    dependencies: ['structural', 'materials', 'fluid_mechanics', 'control'],
    supported_capabilities: ['NACA Airfoil Wing Spar 3D CAD', 'Lift/Drag & Wing Bending Sizing', 'Composite/7075 Material Props'],
    unsupported_capabilities: ['3D compressible Navier-Stokes CFD (SU2/OpenFOAM uninstalled)'],
  },
  {
    id: 'automotive',
    name: 'Automotive & EV Engineering',
    cluster: 'advanced_engineering',
    keywords: ['vehicle', 'ev', 'electric vehicle', 'chassis', 'suspension', 'brake', 'battery pack', 'automotive', 'car'],
    dependencies: ['mechanical', 'structural', 'power_transmission', 'electrical', 'thermal'],
    supported_capabilities: ['Tubular/Ladder Chassis CAD', 'Torsional Stiffness & Crash Member Sizing'],
    unsupported_capabilities: ['Explicit LS-DYNA crashworthiness simulation'],
  },
  {
    id: 'marine',
    name: 'Marine & Naval Architecture',
    cluster: 'advanced_engineering',
    keywords: ['marine', 'ship', 'vessel', 'hull', 'boat', 'propeller', 'buoyancy', 'offshore'],
    dependencies: ['structural', 'fluid_mechanics', 'materials'],
    supported_capabilities: ['Hull Frame CAD Primitives', 'Hydrostatic Displacement & Buoyancy Check'],
    unsupported_capabilities: ['BEM wave seakeeping hydrodynamic solver'],
  },
  {
    id: 'robotics',
    name: 'Robotics Engineering',
    cluster: 'advanced_engineering',
    keywords: ['robot', 'robotic', 'manipulator', 'arm', 'gripper', 'cobot', 'gantry', 'agv', 'dof'],
    dependencies: ['mechanical', 'mechatronics', 'control', 'electronics'],
    supported_capabilities: ['Articulated Link/Joint CAD', 'Joint Static Torque & DOF Analysis', 'Payload/Deflection FEA'],
    unsupported_capabilities: ['ROS2 Gazebo physics closed-loop trajectory replay'],
  },
  {
    id: 'chemical_process',
    name: 'Chemical & Process Engineering',
    cluster: 'advanced_engineering',
    keywords: ['chemical', 'reactor', 'distillation', 'pressure vessel', 'autoclave', 'process', 'petroleum', 'refinery'],
    dependencies: ['fluid_mechanics', 'thermal', 'materials'],
    supported_capabilities: ['ASME BPVC Pressure Vessel Sizing', 'Process Piping & Heat Exchanger Calculations'],
    unsupported_capabilities: ['Aspen Plus rigorous VLE thermodynamic flash solver'],
  },
  {
    id: 'biomedical',
    name: 'Biomedical & Environmental Engineering',
    cluster: 'advanced_engineering',
    keywords: ['biomedical', 'implant', 'prosthetic', 'medical', 'hospital', 'sterile', 'environmental', 'emissions'],
    dependencies: ['materials', 'mechanical'],
    supported_capabilities: ['Ti-6Al-4V / 316L Biocompatible Specs', 'Cleanroom HVAC Sizing'],
    unsupported_capabilities: ['FDA ISO 10993 biological bench testing'],
  },
  {
    id: 'nuclear_mining_systems',
    name: 'Nuclear & Systems Engineering',
    cluster: 'advanced_engineering',
    keywords: ['nuclear', 'radiation', 'systems engineering', 'safety-critical'],
    dependencies: ['structural', 'materials', 'thermal', 'electrical'],
    supported_capabilities: ['Requirements Traceability', 'High-Safety-Factor Checks', 'Mandatory PE Review Flags'],
    unsupported_capabilities: ['Neutronics / MCNP transport simulation'],
  },
  {
    id: 'mining',
    name: 'Mining Engineering',
    cluster: 'advanced_engineering',
    keywords: ['mining', 'ore', 'crusher', 'mine', 'haulage', 'excavation', 'tunnel', 'hoist'],
    dependencies: ['structural', 'geotechnical', 'mechanical'],
    supported_capabilities: ['Heavy Equipment Structural Sizing', 'Conveyor/Hoist Shaft & Torque Checks'],
    unsupported_capabilities: ['3D rock-mass discrete fracture network DEM solver'],
  },
  {
    id: 'petroleum',
    name: 'Petroleum & Energy Process Engineering',
    cluster: 'advanced_engineering',
    keywords: ['petroleum', 'oilfield', 'wellhead', 'pipeline', 'separator', 'flare', 'refinery', 'drilling'],
    dependencies: ['chemical_process', 'fluid_mechanics', 'materials'],
    supported_capabilities: ['ASME B31.3 / VIII Separator & Manifold Sizing', '1D Pipe Pressure Drop'],
    unsupported_capabilities: ['Multiphase black-oil reservoir simulation'],
  },
  {
    id: 'agricultural',
    name: 'Agricultural & Biosystems Engineering',
    cluster: 'advanced_engineering',
    keywords: ['agricultural', 'tractor', 'harvester', 'irrigation', 'grain silo', 'planter', 'tillage'],
    dependencies: ['mechanical', 'hydraulic', 'structural'],
    supported_capabilities: ['Implement Frame & PTO Drivetrain Sizing', 'Irrigation Pipe Flow Sizing'],
    unsupported_capabilities: ['Soil-tool discrete element traction simulation'],
  },
  {
    id: 'nanotechnology',
    name: 'Nanotechnology & Micro-Fabrication Engineering',
    cluster: 'advanced_engineering',
    keywords: ['nano', 'nanotechnology', 'mems', 'microfluidic', 'wafer', 'cleanroom', 'microchannel'],
    dependencies: ['materials', 'electronics', 'fluid_mechanics'],
    supported_capabilities: ['Micro-Channel Laminar Reynolds / Hagen-Poiseuille Sizing', 'Cleanroom HVAC Sizing'],
    unsupported_capabilities: ['Molecular dynamics (LAMMPS) & quantum DFT simulation'],
  },
];

for (const d of INITIAL_DISCIPLINES) {
  DISCIPLINE_REGISTRY.set(d.id, d);
}

export function registerCustomDiscipline(def: DisciplineDefinition): DisciplineDefinition {
  DISCIPLINE_REGISTRY.set(def.id, def);
  return def;
}

export function listRegisteredDisciplines(): DisciplineDefinition[] {
  return Array.from(DISCIPLINE_REGISTRY.values());
}

export function discoverDisciplinesDeterministic(
  assignmentText: string,
  aiSuggestedIds: string[] = []
): DiscoveredDiscipline[] {
  const lower = assignmentText.toLowerCase();
  const matchedIds = new Set<string>();

  for (const id of aiSuggestedIds) {
    const clean = id.toLowerCase().replace(/[\s-]+/g, '_');
    if (DISCIPLINE_REGISTRY.has(clean)) {
      matchedIds.add(clean);
    } else {
      for (const def of DISCIPLINE_REGISTRY.values()) {
        if (def.name.toLowerCase().includes(id.toLowerCase())) {
          matchedIds.add(def.id);
        }
      }
    }
  }

  for (const def of DISCIPLINE_REGISTRY.values()) {
    if (def.keywords.some((kw) => lower.includes(kw))) {
      matchedIds.add(def.id);
    }
  }

  // Fallback if completely unfamiliar terminology — use general systems + structural + materials, NEVER gearbox!
  if (matchedIds.size === 0) {
    matchedIds.add('mechanical');
    matchedIds.add('materials');
  }

  const primaryIds = new Set(matchedIds);
  // Expand immediate dependencies in the discipline dependency graph
  for (const id of Array.from(primaryIds)) {
    const def = DISCIPLINE_REGISTRY.get(id);
    if (!def) continue;
    for (const dep of def.dependencies) {
      if (DISCIPLINE_REGISTRY.has(dep)) {
        matchedIds.add(dep);
      }
    }
  }

  const results: DiscoveredDiscipline[] = [];
  for (const id of matchedIds) {
    const def = DISCIPLINE_REGISTRY.get(id)!;
    results.push({
      id: def.id,
      name: def.name,
      cluster: def.cluster,
      role_in_project: primaryIds.has(id) ? 'primary' : 'supporting',
      rationale: primaryIds.has(id)
        ? 'Directly matched from project requirements and engineering scope.'
        : 'Activated via multidisciplinary dependency graph.',
      dependencies: def.dependencies,
      supported_capabilities: def.supported_capabilities,
      unsupported_capabilities: def.unsupported_capabilities,
    });
  }

  return results;
}

export function buildDisciplineDependencyGraph(disciplines: DiscoveredDiscipline[]) {
  const activeSet = new Set(disciplines.map((d) => d.id));
  const edges: Array<{ from: string; to: string; relation: string }> = [];
  for (const d of disciplines) {
    for (const dep of d.dependencies) {
      if (activeSet.has(dep)) {
        edges.push({
          from: d.id,
          to: dep,
          relation: `${d.name} depends on ${DISCIPLINE_REGISTRY.get(dep)?.name ?? dep}`,
        });
      }
    }
  }
  return edges;
}

export function evaluateCapabilitiesForAssignment(
  disciplines: DiscoveredDiscipline[],
  archetype: string
): CapabilityAvailability[] {
  const caps: CapabilityAvailability[] = [
    {
      capability: 'Parametric CAD Generation & STEP/DXF/STL/OBJ/IGES Export',
      status: ['gearbox_reducer', 'cantilever_bracket', 'pressure_vessel', 'heat_exchanger', 'building_bim', 'bridge_structural', 'piping_network', 'electronics_pcb', 'robotic_manipulator', 'solar_wind_energy', 'aerospace_marine'].includes(archetype)
        ? 'supported_builtin'
        : 'conceptual_only',
      engine_name: 'Kinetix Parametric Geometry Kernel (TypeScript IR + ISO-10303-21)',
      notes: ['gearbox_reducer', 'cantilever_bracket', 'pressure_vessel', 'heat_exchanger'].includes(archetype)
        ? 'Full domain-specific B-Rep parametric assembly with involute/I-section/vessel details.'
        : 'Parametric assembly primitives generated for layout & sizing; FreeCAD/OpenCASCADE native Python binary is not installed in this container.',
    },
    {
      capability: 'Direct Stiffness Structural FEA & Modal Solver',
      status: 'supported_builtin',
      engine_name: 'Kinetix Direct Stiffness Matrix Solver (Gaussian Partial-Pivot)',
      notes: 'Executed deterministically inside backend worker for static beam/frame bending, Von Mises recovery & natural modes.',
    },
    {
      capability: 'High-Fidelity 3D Continuum FEA / RANS CFD (CalculiX / OpenFOAM)',
      status: 'external_engine_required',
      engine_name: 'CalculiX (ccx) / OpenFOAM / Elmer',
      notes: 'External solver binaries are not installed in this runtime container; adapter interface checks availability honestly and never fabricates 3D RANS outputs.',
    },
  ];

  const ids = new Set(disciplines.map((d) => d.id));
  if (ids.has('architectural') || ids.has('building_services')) {
    caps.push({
      capability: 'BIM Coordination, Floor Plan SVG, Quantity Take-Off & IFC4 Export',
      status: 'supported_builtin',
      engine_name: 'Kinetix Universal BIM Coordination Module',
      notes: 'Generates multi-level spatial coordination, MEP load sizing, MEP-vs-Structure clash register, and ISO-10303-21 IFC4 schema geometry (parametric coordination scope, not full Revit authoring).',
    });
  }
  if (ids.has('electronics') || ids.has('electrical')) {
    caps.push({
      capability: 'IPC-2221 PCB Trace / DC Nodal Power Sizing',
      status: 'supported_builtin',
      engine_name: 'Kinetix Electrical & IPC-2221 Calculator',
      notes: 'Calculates voltage drop, trace ampacity/temp rise, and enclosure dissipation. Multi-layer Gerber auto-routing & SPICE transient waveform analysis require external KiCad/ngspice.',
    });
  }
  return caps;
}
