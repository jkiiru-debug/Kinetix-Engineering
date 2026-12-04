export type ProvenanceType =
  | 'ai_recommendation'
  | 'deterministic_calculation'
  | 'geometric_cad_validation'
  | 'numerical_simulation'
  | 'standards_assessment'
  | 'material_table'
  | 'document_extraction'
  | 'web_research'
  | 'independent_review'
  | 'production_approval';

export type ValueProvenance =
  | 'user_provided'
  | 'ai_inferred'
  | 'preliminary_assumption'
  | 'deterministic_calculation'
  | 'simulation_derived'
  | 'independently_verified';

export type DesignMaturityStage =
  | 'conceptual_design'
  | 'preliminary_design'
  | 'calculated_design'
  | 'simulated_design'
  | 'validated_design'
  | 'approved_design';

export type LegacyMechanicalDomain =
  | 'gearbox_reducer'
  | 'cantilever_bracket'
  | 'pressure_vessel'
  | 'heat_exchanger';

// Open extensible engineering category identifier (preserves legacy 4 mechanical modules + supports any engineering field)
export type DomainType = string;

export type UnitSystem = 'SI' | 'Imperial';

export type UserRole =
  | 'admin'
  | 'principal_engineer'
  | 'mechanical_engineer'
  | 'reviewer'
  | 'viewer';

export type ApprovalStatus =
  | 'draft'
  | 'independent_review'
  | 'approved_for_production'
  | 'rejected';

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  created_at: string;
}

export type MaterialFamily =
  | 'steel'
  | 'aluminum'
  | 'titanium'
  | 'stainless'
  | 'cast_iron'
  | 'polymer'
  | 'ceramic'
  | 'composite'
  | 'elastomer'
  | 'timber'
  | 'concrete'
  | 'glass'
  | 'electronic';

export interface MaterialSpec {
  id: string;
  name: string;
  standard: string;
  category: MaterialFamily;
  youngs_modulus_mpa: number;
  poissons_ratio: number;
  yield_strength_mpa: number;
  ultimate_strength_mpa: number;
  endurance_limit_mpa: number;
  density_kg_m3: number;
  thermal_conductivity_w_mk: number;
  specific_heat_j_kgk?: number;
  thermal_expansion_1e6_k: number;
  hardness?: string;
  corrosion_resistance?: 'Low' | 'Moderate' | 'High' | 'Excellent';
  manufacturing_compatibility?: string[];
  source_reference?: string;
  verification_status?: 'standard_handbook' | 'user_custom_unverified' | 'certified_mill_test';
  cost_per_kg_usd: number;
  color_hex: string;
  roughness: number;
  metalness: number;
}

export interface TypedParameter {
  key: string;
  label: string;
  value: number | string;
  unit: string;
  discipline: string;
  provenance: ValueProvenance;
  min?: number;
  max?: number;
  step?: number;
  editable?: boolean;
}

export interface DiscoveredDiscipline {
  id: string;
  name: string;
  cluster: 'mechanical_manufacturing' | 'civil_built_environment' | 'electrical_electronics' | 'advanced_engineering' | 'custom';
  role_in_project: 'primary' | 'supporting' | 'interface';
  rationale: string;
  dependencies: string[];
  supported_capabilities: string[];
  unsupported_capabilities: string[];
}

export interface MissingInformationItem {
  id: string;
  parameter: string;
  discipline: string;
  severity: 'critical' | 'recommended' | 'optional';
  question: string;
  preliminary_assumption: string;
  resolved?: boolean;
  resolved_value?: string;
  resolved_by?: string;
  resolved_at?: string;
}

export interface ExecutionPlanStep {
  step_id: string;
  order: number;
  title: string;
  discipline: string;
  plugin_id: string;
  operation: string;
  depends_on: string[];
  supported: boolean;
  limitation_note?: string;
  status?: 'pending' | 'running' | 'completed' | 'skipped' | 'failed';
}

export interface CapabilityAvailability {
  capability: string;
  status: 'supported_builtin' | 'conceptual_only' | 'external_engine_required';
  engine_name: string;
  notes: string;
}

export interface UniversalClassification {
  project_category: string;
  archetype: string;
  summary_interpretation: string;
  design_stage: DesignMaturityStage;
  is_safety_critical: boolean;
  safety_review_notice: string;
  discovered_disciplines: DiscoveredDiscipline[];
  missing_information: MissingInformationItem[];
  execution_plan: ExecutionPlanStep[];
  capabilities: CapabilityAvailability[];
  active_plugins: string[];
  assumptions: string[];
}

export interface DesignParameters {
  domain_type: DomainType;
  project_category?: string;
  unit_system?: UnitSystem;
  material_id: string;
  housing_material_id: string;
  // Gearbox parameters
  power_kw: number;
  input_rpm: number;
  gear_ratio: number;
  module_mm: number;
  pinion_teeth: number;
  face_width_mm: number;
  helix_angle_deg: number;
  pressure_angle_deg: number;
  input_shaft_diam_mm: number;
  output_shaft_diam_mm: number;
  bearing_span_mm: number;
  housing_wall_mm: number;
  target_life_hours: number;
  ambient_temp_c: number;
  // Cantilever bracket parameters
  load_n: number;
  arm_length_mm: number;
  beam_height_mm: number;
  beam_width_mm: number;
  web_thickness_mm: number;
  flange_thickness_mm: number;
  bolt_count: number;
  bolt_diam_mm: number;
  fillet_radius_mm: number;
  // Pressure vessel parameters
  design_pressure_mpa: number;
  internal_diameter_mm: number;
  cylindrical_length_mm: number;
  shell_thickness_mm: number;
  head_thickness_mm: number;
  corrosion_allowance_mm: number;
  weld_efficiency: number;
  design_temp_c: number;
  nozzle_diam_mm: number;
  // Heat exchanger parameters
  heat_duty_kw: number;
  hot_inlet_c: number;
  hot_outlet_c: number;
  cold_inlet_c: number;
  cold_outlet_c: number;
  mass_flow_kg_s: number;
  tube_od_mm: number;
  tube_wall_mm: number;
  tube_length_mm: number;
  tube_count: number;
  shell_id_mm: number;
  baffle_spacing_mm: number;
  // Universal multidisciplinary & BIM / Civil / Electrical / Robotics / Piping / Aero parameters
  universal_params?: Record<string, TypedParameter>;
  // Imported CAD mesh hints (when user uploads STL/OBJ/STEP/DXF)
  imported_geometry_summary?: {
    filename: string;
    format: string;
    bbox_mm: [number, number, number];
    triangle_count?: number;
    entity_count?: number;
    preview_triangles?: number[][][];
  };
}

export interface CADFeature {
  id: string;
  type:
    | 'revolution'
    | 'extrusion'
    | 'sweep'
    | 'loft'
    | 'boolean_union'
    | 'boolean_subtract'
    | 'boolean_intersect'
    | 'involute_gear'
    | 'bore'
    | 'keyway'
    | 'fillet'
    | 'chamfer'
    | 'bolt_pattern'
    | 'linear_array'
    | 'circular_array'
    | 'hole'
    | 'thread'
    | 'shell'
    | 'nozzle'
    | 'rib'
    | 'surface'
    | 'mesh'
    | 'sketch_constraint'
    | 'reference_plane'
    | 'transform';
  name: string;
  parameters: Record<string, number | string>;
  constraints: string[];
}

export type CADShapeKind =
  | 'stepped_shaft'
  | 'spur_gear'
  | 'helical_gear'
  | 'rolling_bearing'
  | 'housing_box'
  | 'end_cover'
  | 'bracket_body'
  | 'bracket_flange'
  | 'bracket_rib'
  | 'fastener'
  | 'vessel_shell'
  | 'vessel_head'
  | 'vessel_nozzle'
  | 'hx_tube_bundle'
  | 'hx_baffle'
  | 'hx_tubesheet'
  // Universal CAD & BIM geometry kinds
  | 'parametric_box'
  | 'parametric_cylinder'
  | 'parametric_cone'
  | 'i_beam'
  | 'truss_member'
  | 'floor_slab'
  | 'structural_wall'
  | 'structural_column'
  | 'roof_truss'
  | 'pipe_segment'
  | 'pcb_board'
  | 'enclosure_chassis'
  | 'airfoil_wing'
  | 'solar_panel'
  | 'robot_link'
  | 'tank_silo'
  | 'imported_mesh';

export interface CADComponentSpec {
  id: string;
  name: string;
  part_number: string;
  category: string;
  discipline?: string;
  shape_kind: CADShapeKind;
  material_id: string;
  material_name?: string;
  color_hex: string;
  roughness: number;
  metalness: number;
  position_mm: [number, number, number];
  rotation_deg: [number, number, number];
  explode_vector_mm: [number, number, number];
  dimensions_mm: Record<string, number>;
  features: CADFeature[];
  datum_frame: string;
  mass_kg: number;
  volume_cm3: number;
  bbox_mm: {
    min: [number, number, number];
    max: [number, number, number];
  };
  custom_triangles?: number[][][];
}

export interface AssemblyJoint {
  id: string;
  name: string;
  joint_type: 'fixed' | 'revolute' | 'slider' | 'cylindrical' | 'ball' | 'gear_mesh' | 'belt_pulley' | 'linkage';
  parent_component_id: string;
  child_component_id: string;
  axis: [number, number, number];
  dof_removed: number;
  motion_limit?: string;
  ratio?: number;
}

export interface DOFAnalysisReport {
  body_count: number;
  joint_count: number;
  constrained_dof: number;
  free_dof: number;
  mechanism_classification: 'rigid_structure' | 'single_dof_mechanism' | 'multi_dof_mechanism' | 'overconstrained';
  notes: string;
}

export interface CADValidationCheck {
  rule: string;
  status: 'pass' | 'warning' | 'fail';
  measured_value: string;
  limit_value: string;
  message: string;
  provenance: ProvenanceType;
}

export interface CADAssemblySpec {
  project_id: string;
  revision: number;
  units: 'mm';
  domain_type: DomainType;
  generator_plugin?: string;
  is_conceptual_primitive?: boolean;
  conceptual_notice?: string;
  parameters: DesignParameters;
  components: CADComponentSpec[];
  joints?: AssemblyJoint[];
  dof_analysis?: DOFAnalysisReport;
  dependency_graph: Array<{
    source: string;
    target: string;
    relation: string;
  }>;
  total_mass_kg: number;
  envelope_mm: [number, number, number];
  validation: {
    valid: boolean;
    checks: CADValidationCheck[];
  };
}

export interface CalculationEntry {
  id: string;
  discipline?: string;
  module: string;
  name: string;
  equation: string;
  inputs_summary: string;
  assumptions?: string[];
  value: number;
  unit: string;
  imperial_value?: string;
  allowable: number | null;
  safety_factor: number | null;
  sensitivity_pct_per_10pct_change?: number;
  status: 'pass' | 'warning' | 'fail';
  standard_ref: string;
  provenance: ProvenanceType;
}

export interface CalculationSuite {
  domain_type: DomainType;
  disciplines_evaluated?: string[];
  unit_system?: UnitSystem;
  overall_status: 'pass' | 'warning' | 'fail';
  minimum_safety_factor: number;
  critical_failure_reasons: string[];
  entries: CalculationEntry[];
  summary_metrics: Record<string, number | string>;
  uncertainty_notes?: string[];
  provenance: ProvenanceType;
}

export interface InterferencePair {
  component_a: string;
  component_b: string;
  clearance_mm: number;
  required_clearance_mm: number;
  interference_volume_mm3: number;
  check_type:
    | 'radial_clearance'
    | 'axial_clearance'
    | 'gear_mesh_backlash'
    | 'obb_separation'
    | 'bolt_clearance'
    | 'bim_mep_clash'
    | 'maintenance_access';
  status: 'pass' | 'warning' | 'fail';
  notes: string;
}

export interface ClashRecord {
  clash_id: string;
  component_ids: string[];
  component_names: string[];
  location_mm: [number, number, number];
  severity: 'critical_hard_clash' | 'clearance_warning' | 'access_advisory';
  affected_disciplines: string[];
  proposed_resolution: string;
  resolution_status: 'open' | 'acknowledged' | 'resolved';
  verification_evidence: string;
}

export interface InterferenceReport {
  collision_count: number;
  warning_count: number;
  min_clearance_mm: number;
  pairs: InterferencePair[];
  clash_register?: ClashRecord[];
  provenance: ProvenanceType;
}

export interface ModalModeResult {
  mode: number;
  frequency_hz: number;
  excitation_hz: number;
  separation_margin_pct: number;
  mode_shape: string;
  status: 'pass' | 'warning' | 'fail';
}

export interface SimulationAdapterStatus {
  adapter_id: string;
  category: 'structural' | 'modal' | 'thermal' | 'cfd' | 'electrical' | 'multibody' | 'process';
  engine_name: string;
  availability: 'builtin_executed' | 'external_installed' | 'external_not_installed';
  executed: boolean;
  reason: string;
}

export interface SimulationSuite {
  adapters?: SimulationAdapterStatus[];
  structural_fea: {
    solver: string;
    executed?: boolean;
    element_type: string;
    node_count: number;
    element_count: number;
    dof_count: number;
    min_jacobian: number;
    max_aspect_ratio: number;
    max_von_mises_mpa: number;
    allowable_stress_mpa: number;
    safety_factor: number;
    max_displacement_mm: number;
    buckling_load_factor?: number;
    solver_iterations: number;
    convergence_residual: number;
    status: 'pass' | 'warning' | 'fail';
    component_stress_map: Record<string, { peak_mpa: number; avg_mpa: number; max_disp_mm: number }>;
    stress_profile_stations: Array<{ station_pct: number; bending_mpa: number; torsion_mpa: number; von_mises_mpa: number; disp_mm: number }>;
    provenance: ProvenanceType;
  };
  modal_analysis: {
    executed?: boolean;
    first_natural_freq_hz: number;
    operating_excitation_hz: number;
    modes: ModalModeResult[];
    status: 'pass' | 'warning' | 'fail';
    provenance: ProvenanceType;
  };
  thermal_analysis: {
    executed?: boolean;
    heat_load_w: number;
    max_temp_c: number;
    min_temp_c: number;
    bulk_fluid_temp_c: number;
    ambient_temp_c: number;
    convection_coeff_w_m2k: number;
    allowable_temp_c: number;
    status: 'pass' | 'warning' | 'fail';
    thermal_nodes: Array<{ label: string; temp_c: number }>;
    provenance: ProvenanceType;
  };
  cfd_flow: {
    executed?: boolean;
    applicable?: boolean;
    fluid_medium: string;
    reynolds_number: number;
    flow_regime: 'Laminar' | 'Transitional' | 'Turbulent';
    mean_velocity_m_s: number;
    max_velocity_m_s: number;
    pressure_drop_kpa: number;
    nusselt_number: number;
    status: 'pass' | 'warning' | 'fail';
    stations: Array<{ position_pct: number; velocity_m_s: number; pressure_kpa: number; temp_c: number }>;
    provenance: ProvenanceType;
  };
  electrical_analysis?: {
    executed: boolean;
    applicable: boolean;
    bus_voltage_v: number;
    load_current_a: number;
    total_power_w: number;
    voltage_drop_pct: number;
    pcb_trace_temp_rise_c: number;
    efficiency_pct: number;
    status: 'pass' | 'warning' | 'fail' | 'not_applicable';
    notes: string;
  };
}

export interface BIMModelData {
  applicable: boolean;
  building_type: string;
  levels: Array<{
    level_index: number;
    name: string;
    elevation_m: number;
    floor_area_m2: number;
    height_m: number;
  }>;
  gross_floor_area_m2: number;
  structural_system: string;
  mep_systems: {
    hvac_cooling_kw: number;
    hvac_airflow_m3_h: number;
    electrical_demand_kva: number;
    plumbing_supply_l_min: number;
    fire_protection_sprinklers_qty: number;
  };
  quantity_takeoff: Array<{
    item: string;
    discipline: string;
    quantity: number;
    unit: string;
    estimated_cost_usd: number;
  }>;
  construction_schedule: Array<{
    phase: string;
    duration_weeks: number;
    disciplines: string[];
  }>;
  ifc_support_note: string;
}

export interface DFMCheckItem {
  id: string;
  component_name: string;
  rule: string;
  measured: string;
  guideline: string;
  process: string;
  status: 'pass' | 'warning' | 'fail';
  recommendation: string;
}

export interface DFMReport {
  manufacturability_index: number;
  estimated_unit_cost_usd: number;
  material_cost_usd: number;
  machining_cost_usd: number;
  checks: DFMCheckItem[];
  cutting_list?: Array<{ item: string; stock_profile: string; cut_length_mm: number; qty: number }>;
  welding_specs?: Array<{ joint: string; process: string; leg_size_mm: number; standard: string }>;
  provenance: ProvenanceType;
}

export interface GDTCallout {
  id: string;
  feature: string;
  component: string;
  characteristic: 'Concentricity' | 'Perpendicularity' | 'Flatness' | 'Cylindricity' | 'Position' | 'Total Runout' | 'Parallelism';
  symbol: string;
  tolerance_mm: number;
  datum_ref: string;
  iso_fit: string;
  stackup_contribution_mm: number;
}

export interface GDTReport {
  datum_scheme: string;
  worst_case_stackup_mm: number;
  rss_stackup_mm: number;
  allowable_stackup_mm: number;
  stackup_status: 'pass' | 'warning' | 'fail';
  callouts: GDTCallout[];
  provenance: ProvenanceType;
}

export interface BOMItem {
  item_no: number;
  part_number: string;
  name: string;
  quantity: number;
  material: string;
  make_or_buy: 'Make (CNC)' | 'Make (Weld/Form)' | 'Make (Civil/Site)' | 'Make (PCB/Elec)' | 'Buy (Standard)';
  heat_treatment: string;
  unit_mass_kg: number;
  total_mass_kg: number;
  unit_cost_usd: number;
  extended_cost_usd: number;
}

export interface InspectionItem {
  step: number;
  characteristic: string;
  component: string;
  nominal: string;
  tolerance: string;
  instrument: string;
  sample_plan: string;
  acceptance_criteria: string;
}

export interface StandardComplianceItem {
  standard_code: string;
  title: string;
  discipline?: string;
  edition?: string;
  clause: string;
  requirement: string;
  actual_result: string;
  verification_tier?: 'preliminary_check' | 'automated_check' | 'professionally_verified';
  status: 'compliant' | 'marginal' | 'non_compliant';
  provenance: ProvenanceType;
}

export interface OptimizationIteration {
  iteration: number;
  objective?: string;
  trigger_failure: string;
  parameter_changed: string;
  old_value: number;
  new_value: number;
  rationale: string;
  resulting_min_sf: number;
  mass_kg?: number;
  status: 'improved' | 'converged' | 'limit_reached';
}

export interface EngineeringRequirement {
  id: string;
  project_id: string;
  code: string;
  category: string;
  title: string;
  target_value: string;
  unit: string;
  tolerance: string;
  priority: 'critical' | 'high' | 'standard';
  source_type: 'natural_language' | 'document_extraction' | 'standards_derived' | 'manual';
  verification_method: 'deterministic_calculation' | 'numerical_simulation' | 'geometric_cad_validation' | 'inspection';
  status: 'pending' | 'verified' | 'failed';
}

export interface ProjectDocument {
  id: string;
  project_id: string;
  filename: string;
  mime_type: string;
  size_bytes: number;
  extracted_text: string;
  extracted_params: Record<string, unknown>;
  uploaded_by: string;
  created_at: string;
}

export type ResearchIntensity = 'standard' | 'deep' | 'extensive' | 'maximum';

export type ResearchAgentRole =
  | 'engineering_research'
  | 'standards_research'
  | 'component_research'
  | 'materials_research'
  | 'cad_research'
  | 'simulation_research'
  | 'verification_agent';

export type ClaimClassification =
  | 'verified_standard'
  | 'manufacturer_claim'
  | 'peer_reviewed_research'
  | 'technical_reference'
  | 'unverified_web_finding';

export interface ResearchNetworkConfig {
  intensity: ResearchIntensity;
  max_concurrent_requests: number;
  max_download_mb_per_run: number;
  max_single_file_mb: number;
  request_timeout_ms: number;
  respect_robots_txt: boolean;
  cache_ttl_hours: number;
}

export interface ResearchSourceRecord {
  id: string;
  agent: ResearchAgentRole;
  title: string;
  publisher_or_manufacturer: string;
  url: string;
  provider: string;
  publication_date: string;
  access_date: string;
  content_type: string;
  summary: string;
  extracted_specs: string[];
  extracted_equations: string[];
  extracted_tables: Array<{ caption: string; rows: string[][] }>;
  applicable_standard?: string;
  standard_edition?: string;
  confidence_level: 'high' | 'medium' | 'low';
  claim_classification: ClaimClassification;
  conflicting_notes?: string;
  assumptions_and_limitations: string;
  content_hash: string;
  version: number;
  cached: boolean;
  robots_checked: boolean;
}

export interface ResearchConflict {
  id: string;
  topic: string;
  claim_a: string;
  source_a: string;
  claim_b: string;
  source_b: string;
  severity: 'critical' | 'advisory';
  resolution_note: string;
}

export interface ResearchAgentReport {
  agent: ResearchAgentRole;
  label: string;
  queries_executed: string[];
  sources_found: number;
  key_findings: string[];
  status: 'completed' | 'degraded' | 'offline_fallback';
}

export interface InternetResearchReport {
  id: string;
  project_id: string;
  query_topic: string;
  intensity: ResearchIntensity;
  executed_at: string;
  duration_ms: number;
  network_stats: {
    requests_total: number;
    requests_succeeded: number;
    requests_failed: number;
    cache_hits: number;
    bytes_downloaded: number;
    providers_used: string[];
  };
  agents: ResearchAgentReport[];
  sources: ResearchSourceRecord[];
  conflicts: ResearchConflict[];
  manufacturer_comparisons: Array<{
    component_type: string;
    entries: Array<{ manufacturer: string; spec: string; url: string; confidence: string }>;
  }>;
  extracted_parameter_suggestions: Array<{
    key: string;
    label: string;
    value: number | string;
    unit: string;
    source_url: string;
    claim_type: ClaimClassification;
  }>;
  limitations_notice: string;
}

export interface RevisionRecord {
  id: string;
  project_id: string;
  revision_number: number;
  parent_revision: number | null;
  change_summary: string;
  design_stage?: DesignMaturityStage;
  provenance: ProvenanceType;
  cad_spec: CADAssemblySpec;
  calculations: CalculationSuite;
  simulations: SimulationSuite;
  interference: InterferenceReport;
  bim_data?: BIMModelData;
  dfm: DFMReport;
  gdt: GDTReport;
  bom: BOMItem[];
  inspection_plan: InspectionItem[];
  standards_compliance: StandardComplianceItem[];
  optimization_log: OptimizationIteration[];
  research_report?: InternetResearchReport;
  ai_recommendations: Array<{
    title: string;
    detail: string;
    confidence: string;
    provenance: 'ai_recommendation';
  }>;
  created_by: string;
  created_at: string;
}

export interface ProjectSummary {
  id: string;
  title: string;
  description: string;
  discipline: string;
  domain_type: DomainType;
  classification?: UniversalClassification | null;
  design_stage?: DesignMaturityStage;
  unit_system?: UnitSystem;
  archived?: number;
  status: string;
  workflow_stage: string;
  owner_id: string;
  active_revision: number;
  approval_status: ApprovalStatus;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectComment {
  id: string;
  project_id: string;
  revision_number: number;
  author_email: string;
  author_name: string;
  body: string;
  created_at: string;
}

export interface ProjectTask {
  id: string;
  project_id: string;
  title: string;
  discipline: string;
  assignee_email: string;
  status: 'open' | 'in_progress' | 'done';
  priority: 'critical' | 'high' | 'standard';
  created_at: string;
}

export interface EngineeringPluginManifest {
  plugin_id: string;
  name: string;
  version: string;
  discipline: string;
  supported_categories: string[];
  capabilities: string[];
  supported_operations: string[];
  required_engines: string[];
  active: boolean;
  builtin: boolean;
  health_status: 'healthy' | 'degraded' | 'disabled';
  limitations?: string;
}

export interface AuditLogEntry {
  id: string;
  project_id: string | null;
  user_id: string;
  user_email: string;
  action: string;
  provenance_type: ProvenanceType;
  details: Record<string, unknown>;
  created_at: string;
}

export interface WorkflowJob {
  id: string;
  project_id: string;
  job_type: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  current_step: string;
  provenance_class: ProvenanceType;
  started_at: string;
  completed_at: string | null;
  error_message: string | null;
  tasks?: ExecutionPlanStep[];
}

// ============================================================================
// PART 3-6: 2D SKETCHING, CAD KERNEL FEATURES, EVENT-SOURCED DESIGN HISTORY & ALTERNATIVES
// ============================================================================

export type SketchPlane = 'XY' | 'XZ' | 'YZ';

export type SketchEntityType =
  | 'line'
  | 'circle'
  | 'arc'
  | 'rectangle'
  | 'polygon'
  | 'spline'
  | 'ellipse';

export type SketchConstraintType =
  | 'horizontal'
  | 'vertical'
  | 'coincident'
  | 'tangent'
  | 'parallel'
  | 'perpendicular'
  | 'concentric'
  | 'equal_length'
  | 'symmetry'
  | 'distance'
  | 'angle'
  | 'radius';

export interface SketchEntity {
  id: string;
  type: SketchEntityType;
  construction: boolean;
  points: Array<{ x: number; y: number }>;
  radius_mm?: number;
  rx_mm?: number;
  ry_mm?: number;
  sides?: number;
  start_angle_deg?: number;
  end_angle_deg?: number;
}

export interface SketchConstraint {
  id: string;
  type: SketchConstraintType;
  entity_ids: string[];
  value?: number;
  unit?: string;
}

export interface SketchProfile {
  id: string;
  name: string;
  plane: SketchPlane;
  entities: SketchEntity[];
  constraints: SketchConstraint[];
  dof_remaining: number;
  constraint_status: 'under_constrained' | 'fully_constrained' | 'over_constrained';
}

export type CADFeatureOperationType =
  | 'create_sketch_plane'
  | 'sketch_geometry'
  | 'apply_constraint'
  | 'extrude'
  | 'revolve'
  | 'sweep'
  | 'loft'
  | 'boolean_union'
  | 'boolean_cut'
  | 'boolean_intersect'
  | 'fillet'
  | 'chamfer'
  | 'shell'
  | 'thickness'
  | 'draft'
  | 'rib'
  | 'hole'
  | 'thread'
  | 'pattern'
  | 'mirror'
  | 'sheet_metal_bend'
  | 'assign_material'
  | 'validate_geometry'
  | 'assembly_mate'
  | 'simulation_study'
  | 'manufacturing_op';

export type DesignHistoryOrigin = 'ORIGINAL_DESIGN_HISTORY' | 'AI_RECONSTRUCTED_DESIGN_HISTORY';

export type HistoryVisualTreatment = 'created' | 'modified' | 'removed' | 'reference' | 'failed';

export type HistoryTreeCategory =
  | 'sketch'
  | 'feature'
  | 'body'
  | 'component'
  | 'assembly'
  | 'material'
  | 'constraint'
  | 'reference'
  | 'simulation'
  | 'manufacturing';

export interface DesignOperationNarration {
  operation_name: string;
  purpose: string;
  engineering_explanation: string;
  relevant_formulas: string[];
  expected_result: string;
  validation_status: string;
}

export interface DesignHistoryEvent {
  operation_id: string;
  sequence_index: number;
  project_id: string;
  component_id: string;
  component_name: string;
  operation_type: CADFeatureOperationType;
  operation_label: string;
  category: HistoryTreeCategory;
  parameters: Record<string, number | string | boolean>;
  input_geometry_refs: string[];
  output_geometry_refs: string[];
  parent_operations: string[];
  dependency_ids: string[];
  timestamp: string;
  actor: string;
  actor_type: 'user' | 'ai_agent';
  tool_used: string;
  status: 'completed' | 'failed' | 'rolled_back';
  validation_results: string;
  execution_duration_ms: number;
  error_info: string | null;
  revision_id: number;
  history_origin: DesignHistoryOrigin;
  visual_treatment: HistoryVisualTreatment;
  narration: DesignOperationNarration;
  sketch_data?: SketchProfile;
}

export interface DesignHistorySnapshot {
  id: string;
  project_id: string;
  revision_id: number;
  sequence_index: number;
  component_ids_visible: string[];
  total_mass_kg: number;
  created_at: string;
}

export interface DesignHistoryResponse {
  project_id: string;
  revision_number: number;
  history_origin: DesignHistoryOrigin;
  events: DesignHistoryEvent[];
  snapshots: DesignHistorySnapshot[];
  kernel_boundaries: {
    geometry_creation: string;
    geometry_visualization: string;
    parametric_feature_modeling: string;
    engineering_simulation: string;
    manufacturing_toolpath_prep: string;
  };
}

export interface DesignAlternative {
  id: string;
  name: string;
  strategy: 'balanced_industrial' | 'lightweight_mass_optimized' | 'cost_effective_dfm';
  summary: string;
  material_id: string;
  material_name: string;
  envelope_mm: [number, number, number];
  estimated_mass_kg: number;
  safety_factor: number;
  max_stress_mpa: number;
  estimated_unit_cost_usd: number;
  manufacturing_approach: string;
  assumptions: string[];
  advantages: string[];
  parameters: DesignParameters;
}

export type DiagramViewType = 'orthographic' | 'structural_load' | 'cross_section' | 'schematic';

export interface DiagramShapeElement {
  id: string;
  kind:
    | 'rect'
    | 'circle'
    | 'line'
    | 'polygon'
    | 'path'
    | 'arrow'
    | 'support_pin'
    | 'support_roller'
    | 'support_fixed'
    | 'hatch_rect';
  step_number: number;
  component_id?: string;
  label?: string;
  layer: 'outline' | 'hidden' | 'section' | 'load' | 'support' | 'detail';
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  cx?: number;
  cy?: number;
  r?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  points?: string;
  d?: string;
  stroke?: string;
  fill?: string;
  dashed?: boolean;
  stroke_width?: number;
}

export interface DiagramCenterline {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  step_number: number;
  label?: string;
}

export interface DiagramDatumMarker {
  id: string;
  symbol: string;
  x: number;
  y: number;
  orientation: 'bottom' | 'left' | 'right' | 'top';
  step_number: number;
  label: string;
}

export interface DiagramDimensionCallout {
  id: string;
  label: string;
  short_label: string;
  param_key: string;
  is_universal?: boolean;
  value: number;
  unit: string;
  min?: number;
  max?: number;
  step?: number;
  editable: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  offset: number;
  step_number: number;
  component_id?: string;
  status: 'pass' | 'warning' | 'fail';
  status_reason: string;
  provenance: ProvenanceType;
}

export interface DiagramConstructionStep {
  step_number: number;
  title: string;
  instruction: string;
  rationale: string;
  measurements: Array<{ label: string; value: string; param_key?: string }>;
  component_ids: string[];
  provenance: ProvenanceType;
}

export interface SystematicDiagramSpec {
  project_id: string;
  revision_number: number;
  title: string;
  discipline_group: 'mechanical' | 'structural' | 'product';
  view_type: DiagramViewType;
  view_title: string;
  secondary_view_title?: string;
  scale_label: string;
  units_label: string;
  sheet_size: string;
  projection: string;
  viewBox: { width: number; height: number };
  shapes: DiagramShapeElement[];
  centerlines: DiagramCenterline[];
  datums: DiagramDatumMarker[];
  dimensions: DiagramDimensionCallout[];
  steps: DiagramConstructionStep[];
  notes: string[];
}


