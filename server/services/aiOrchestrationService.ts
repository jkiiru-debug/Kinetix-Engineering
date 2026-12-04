import { GoogleGenAI, Type } from '@google/genai';
import type {
  DesignParameters,
  EngineeringRequirement,
  ExecutionPlanStep,
  MissingInformationItem,
  TypedParameter,
  UniversalClassification,
} from '../../src/types/engineering.js';
import {
  buildDisciplineDependencyGraph,
  discoverDisciplinesDeterministic,
  evaluateCapabilitiesForAssignment,
} from './disciplineRegistry.js';
import type { ParsedUploadedFile } from './documentParserService.js';
import { getDefaultParameters, getUniversalDefaultParameters } from './materialLibrary.js';
import { resolvePluginForCategory } from './pluginRegistry.js';

function getClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface ParsedAssignmentResult {
  title: string;
  domain_type: string;
  discipline: string;
  classification: UniversalClassification;
  discipline_dependency_graph: Array<{ from: string; to: string; relation: string }>;
  parameters: DesignParameters;
  requirements: Array<Omit<EngineeringRequirement, 'id' | 'project_id' | 'status'>>;
  ai_recommendations: Array<{
    title: string;
    detail: string;
    confidence: string;
    provenance: 'ai_recommendation';
  }>;
  intake_mode: 'gemini_ai' | 'deterministic_intake';
}

export function classifyCategoryDeterministic(text: string): {
  category: string;
  archetype: string;
  isSafetyCritical: boolean;
  safetyNotice: string;
} {
  const lower = text.toLowerCase();

  if (/gearbox|speed reducer|helical gear|spur gear|pinion|planetary gear|transmission/i.test(lower)) {
    return { category: 'gearbox_reducer', archetype: 'gearbox_reducer', isSafetyCritical: false, safetyNotice: 'Standard industrial mechanical review recommended.' };
  }
  if (/cantilever|mounting bracket|gusset bracket|actuator bracket/i.test(lower)) {
    return { category: 'cantilever_bracket', archetype: 'cantilever_bracket', isSafetyCritical: false, safetyNotice: 'Standard structural fastener & yield verification required.' };
  }
  if (/pressure vessel|autoclave|air receiver|asme.*vessel|pressurized tank/i.test(lower)) {
    return { category: 'pressure_vessel', archetype: 'pressure_vessel', isSafetyCritical: true, safetyNotice: 'Safety-critical pressure equipment: Authorized Inspector & ASME BPVC Section VIII Div 1 sign-off mandatory.' };
  }
  if (/heat exchanger|shell.and.tube|condenser|cooler|recuperator/i.test(lower)) {
    return { category: 'heat_exchanger', archetype: 'heat_exchanger', isSafetyCritical: false, safetyNotice: 'TEMA / pressure boundary review required prior to fabrication.' };
  }
  if (/building|house|hospital|residential|office|storey|story|bim|floor plan|facility|factory|plant/i.test(lower)) {
    const isIndustrial = /factory|plant|manufacturing facility/i.test(lower);
    return {
      category: isIndustrial ? 'industrial_facility' : 'building_bim',
      archetype: 'building_bim',
      isSafetyCritical: true,
      safetyNotice: 'Building / Life-safety critical: licensed Structural Engineer, Architect, and MEP Professional Engineer review mandatory before construction permitting.',
    };
  }
  if (/bridge|truss|warehouse|steel frame|footbridge|portal frame|girder/i.test(lower)) {
    const cat = /bridge|footbridge/i.test(lower) ? 'bridge_structural' : /warehouse|portal/i.test(lower) ? 'structural_steel_warehouse' : 'universal_structural';
    return {
      category: cat,
      archetype: cat,
      isSafetyCritical: true,
      safetyNotice: 'Civil/Structural life-safety asset: licensed PE structural & geotechnical review required prior to release.',
    };
  }
  if (/pcb|circuit board|control board|electronics|microcontroller|mosfet|power supply|inverter|switchgear|substation|electrical panel/i.test(lower)) {
    const cat = /pcb|circuit board|control board|electronics/i.test(lower) ? 'electronics_pcb' : 'power_system';
    return {
      category: cat,
      archetype: cat,
      isSafetyCritical: /high voltage|substation|medical/i.test(lower),
      safetyNotice: 'Electrical safety & creepage/clearance (UL/IEC) verification required; Gerber/SPICE tools external.',
    };
  }
  if (/water treatment|filtration|piping|pipeline|manifold|pump|hydraulic|valve/i.test(lower)) {
    const cat = /water treatment|filtration/i.test(lower) ? 'water_treatment_plant' : /hydraulic/i.test(lower) ? 'hydraulic_system' : 'piping_network';
    return {
      category: cat,
      archetype: cat,
      isSafetyCritical: /high pressure|chemical/i.test(lower),
      safetyNotice: 'Piping stress, water hammer, and pressure rating verification required.',
    };
  }
  if (/robot|manipulator|cobot|gantry|robotic arm|gripper/i.test(lower)) {
    return {
      category: 'robotic_manipulator',
      archetype: 'robotic_manipulator',
      isSafetyCritical: true,
      safetyNotice: 'ISO 10218 / ISO 13849 functional safety & safeguarding review required before deployment.',
    };
  }
  if (/solar|pv array|wind turbine|photovoltaic|microgrid/i.test(lower)) {
    return {
      category: 'solar_wind_energy',
      archetype: 'solar_wind_energy',
      isSafetyCritical: false,
      safetyNotice: 'Site wind-load ASCE 7 / grid interconnection review required.',
    };
  }
  if (/aircraft|wing|airfoil|drone|uav|marine|hull|boat|ship|vehicle|ev chassis|automotive|suspension/i.test(lower)) {
    const isAuto = /vehicle|ev chassis|automotive|suspension/i.test(lower);
    return {
      category: isAuto ? 'automotive_chassis' : 'aerospace_marine',
      archetype: isAuto ? 'automotive_chassis' : 'aerospace_marine',
      isSafetyCritical: true,
      safetyNotice: 'Aerospace / Vehicle / Marine critical structure: certified airworthiness, crashworthiness, or classification society review mandatory.',
    };
  }
  if (/medical|implant|prosthetic|nuclear|radiation/i.test(lower)) {
    return {
      category: 'universal_parametric',
      archetype: 'universal_parametric',
      isSafetyCritical: true,
      safetyNotice: 'High-consequence regulated domain (Biomedical/Nuclear): independent regulatory & PE certification strictly mandatory.',
    };
  }

  return {
    category: 'universal_parametric',
    archetype: 'universal_parametric',
    isSafetyCritical: false,
    safetyNotice: 'Conceptual universal parametric sizing; verify domain-specific engineering standards before production.',
  };
}

function buildExecutionPlan(
  category: string,
  disciplines: ReturnType<typeof discoverDisciplinesDeterministic>
): ExecutionPlanStep[] {
  const plugin = resolvePluginForCategory(category);
  const steps: ExecutionPlanStep[] = [
    {
      step_id: 'step-intake',
      order: 1,
      title: 'Requirements Structuring & Parameter Extraction',
      discipline: disciplines[0]?.id ?? 'mechanical',
      plugin_id: 'core-intake',
      operation: 'extract_requirements',
      depends_on: [],
      supported: true,
      status: 'completed',
    },
    {
      step_id: 'step-calc',
      order: 2,
      title: `Deterministic Engineering Calculations (${plugin.name})`,
      discipline: disciplines[0]?.id ?? 'mechanical',
      plugin_id: plugin.plugin_id,
      operation: 'calculate',
      depends_on: ['step-intake'],
      supported: true,
      status: 'pending',
    },
    {
      step_id: 'step-cad',
      order: 3,
      title: 'Parametric 3D Geometry, Joints & DOF Assembly',
      discipline: 'mechanical',
      plugin_id: plugin.plugin_id,
      operation: 'generate_cad',
      depends_on: ['step-calc'],
      supported: true,
      status: 'pending',
      limitation_note: category === 'universal_parametric' ? 'Generates conceptual validated primitives (FreeCAD/OCCT external).' : undefined,
    },
  ];

  if (category === 'building_bim' || category === 'industrial_facility') {
    steps.push({
      step_id: 'step-bim',
      order: 4,
      title: 'BIM Multi-Storey Spatial Coordination, MEP Sizing & IFC4 Prep',
      discipline: 'architectural',
      plugin_id: 'plugin-bim-building',
      operation: 'bim_coordination',
      depends_on: ['step-cad'],
      supported: true,
      status: 'pending',
    });
  }

  steps.push(
    {
      step_id: 'step-clash',
      order: steps.length + 1,
      title: '3D Interference & Multidisciplinary Clash Detection',
      discipline: 'mechanical',
      plugin_id: 'core-interference',
      operation: 'clash_detect',
      depends_on: ['step-cad'],
      supported: true,
      status: 'pending',
    },
    {
      step_id: 'step-sim',
      order: steps.length + 2,
      title: 'Direct Stiffness Structural FEA, Modal & Thermal Simulation',
      discipline: 'structural',
      plugin_id: 'core-simulation',
      operation: 'simulate',
      depends_on: ['step-cad'],
      supported: true,
      status: 'pending',
      limitation_note: 'External CalculiX/OpenFOAM/ngspice solvers not installed; built-in verified solvers execute honestly.',
    },
    {
      step_id: 'step-mfg',
      order: steps.length + 3,
      title: 'Standards Assessment, DFM, BOM, Costing & Inspection Plan',
      discipline: 'manufacturing',
      plugin_id: 'core-manufacturing',
      operation: 'manufacturing_docs',
      depends_on: ['step-sim', 'step-clash'],
      supported: true,
      status: 'pending',
    }
  );

  return steps;
}

export function interpretAssignmentDeterministically(
  assignmentText: string,
  extractedDocumentText = '',
  cadSummary?: ParsedUploadedFile['cadSummary'],
  numericHints: Record<string, number> = {}
): ParsedAssignmentResult {
  const combined = `${assignmentText}\n${extractedDocumentText}`.trim();
  const { category, archetype, isSafetyCritical, safetyNotice } = classifyCategoryDeterministic(combined);
  const disciplines = discoverDisciplinesDeterministic(combined);
  const depGraph = buildDisciplineDependencyGraph(disciplines);
  const capabilities = evaluateCapabilitiesForAssignment(disciplines, archetype);
  const plugin = resolvePluginForCategory(category);
  const defaults = getDefaultParameters(category);

  // Extract inline numbers from natural language to populate parameters
  const kwMatch = combined.match(/(\d+(?:\.\d+)?)\s*kW/i);
  const rpmMatch = combined.match(/(\d+(?:\.\d+)?)\s*rpm/i);
  const ratioMatch = combined.match(/(\d+(?:\.\d+)?)\s*:\s*1/);
  const knMatch = combined.match(/(\d+(?:\.\d+)?)\s*kN/i);
  const mpaMatch = combined.match(/(\d+(?:\.\d+)?)\s*MPa/i);
  const floorMatch = combined.match(/(\d+)\s*[- ]?(?:storey|story|floor|level)s?/i);
  const spanMatch = combined.match(/(\d+(?:\.\d+)?)\s*m\s+(?:span|bridge|long|length)/i);
  const voltMatch = combined.match(/(\d+(?:\.\d+)?)\s*V(?:DC|AC)?\b/i);
  const ampMatch = combined.match(/(\d+(?:\.\d+)?)\s*A(?:mp)?\b/i);
  const flowMatch = combined.match(/(\d+(?:\.\d+)?)\s*(?:m3\/h|m³\/h|L\/min)/i);

  const hints: Record<string, number> = { ...numericHints };
  if (kwMatch) hints.power_kw = Number(kwMatch[1]);
  if (rpmMatch) hints.rpm = Number(rpmMatch[1]);
  if (knMatch) hints.load_kn = Number(knMatch[1]);
  if (mpaMatch) hints.pressure_mpa = Number(mpaMatch[1]);
  if (floorMatch) hints.floors = Number(floorMatch[1]);
  if (spanMatch) hints.span_m = Number(spanMatch[1]);
  if (voltMatch) hints.voltage_v = Number(voltMatch[1]);
  if (ampMatch) hints.current_a = Number(ampMatch[1]);
  if (flowMatch) hints.flow_rate_m3_h = Number(flowMatch[1]);

  if (category === 'gearbox_reducer') {
    if (hints.power_kw) defaults.power_kw = hints.power_kw;
    if (hints.rpm) defaults.input_rpm = hints.rpm;
    if (ratioMatch) defaults.gear_ratio = Number(ratioMatch[1]);
  } else if (category === 'cantilever_bracket') {
    if (hints.load_kn) defaults.load_n = hints.load_kn * 1000;
  } else if (category === 'pressure_vessel') {
    if (hints.pressure_mpa) defaults.design_pressure_mpa = hints.pressure_mpa;
  } else if (category === 'heat_exchanger') {
    if (hints.power_kw) defaults.heat_duty_kw = hints.power_kw;
  } else {
    const univ = getUniversalDefaultParameters(category, hints);
    for (const [k, v] of Object.entries(univ)) {
      if (k in hints && typeof v.value === 'number') {
        v.provenance = 'user_provided';
      }
    }
    defaults.universal_params = univ;
  }

  if (cadSummary) {
    defaults.imported_geometry_summary = {
      filename: cadSummary.filename,
      format: cadSummary.format,
      bbox_mm: cadSummary.bbox_mm,
      triangle_count: cadSummary.triangle_count,
      entity_count: cadSummary.entity_count,
      preview_triangles: cadSummary.preview_triangles,
    };
  }

  const missingInfo: MissingInformationItem[] = [];
  if (category === 'building_bim' && !floorMatch) {
    missingInfo.push({ id: 'miss-1', parameter: 'Number of Storeys & Occupancy Class', discipline: 'architectural', severity: 'recommended', question: 'Confirm exact storey count, floor-to-floor height, and local seismic/wind zone.', preliminary_assumption: '3 storeys at 3.6 m height, 4.0 kPa imposed load' });
  }
  if (isSafetyCritical) {
    missingInfo.push({ id: 'miss-2', parameter: 'Site Environmental & Regulatory Code Jurisdiction', discipline: disciplines[0]?.id ?? 'structural', severity: 'critical', question: 'Specify applicable national code edition (ASME/Eurocode/IBC) and operating environment.', preliminary_assumption: 'International baseline industrial code margins applied' });
  }
  if (missingInfo.length === 0) {
    missingInfo.push({ id: 'miss-3', parameter: 'Manufacturing Batch Volume & Surface Finish', discipline: 'manufacturing', severity: 'optional', question: 'Confirm annual production quantity for tooling & finish optimization.', preliminary_assumption: 'Small-to-medium industrial batch (ISO 2768-mK)' });
  }

  const executionPlan = buildExecutionPlan(category, disciplines);
  const titleWords = assignmentText.trim().replace(/\s+/g, ' ').split(' ').slice(0, 9).join(' ');
  const title = titleWords.length > 6 ? titleWords : `Universal Engineering Project (${category})`;

  const classification: UniversalClassification = {
    project_category: category,
    archetype,
    summary_interpretation: `Classified as "${category.replace(/_/g, ' ')}" across ${disciplines.length} active engineering disciplines (${disciplines.map((d) => d.name).join(', ')}). Executed with plugin "${plugin.name}".`,
    design_stage: category === 'universal_parametric' ? 'conceptual_design' : 'preliminary_design',
    is_safety_critical: isSafetyCritical,
    safety_review_notice: safetyNotice,
    discovered_disciplines: disciplines,
    missing_information: missingInfo,
    execution_plan: executionPlan,
    capabilities,
    active_plugins: [plugin.plugin_id],
    assumptions: [
      ...missingInfo.map((m) => `${m.parameter}: ${m.preliminary_assumption}`),
      'All numerical inputs normalized to SI units internally (convertible to Imperial in UI).',
    ],
  };

  const primaryDisc = disciplines.find((d) => d.role_in_project === 'primary') ?? disciplines[0];
  const reqs: ParsedAssignmentResult['requirements'] = [
    {
      code: 'REQ-SYS-01',
      category: primaryDisc?.name ?? 'Core Engineering',
      title: 'Primary Functional Capacity & Structural Safety Factor',
      target_value: isSafetyCritical ? '>= 1.67' : '>= 1.50',
      unit: 'SF',
      tolerance: 'min',
      priority: 'critical',
      source_type: extractedDocumentText ? 'document_extraction' : 'natural_language',
      verification_method: 'deterministic_calculation',
    },
    {
      code: 'REQ-SYS-02',
      category: 'Numerical Verification',
      title: 'Direct Stiffness FEA & Modal Resonance Separation',
      target_value: '>= 20',
      unit: '% margin',
      tolerance: 'min',
      priority: 'high',
      source_type: 'standards_derived',
      verification_method: 'numerical_simulation',
    },
    {
      code: 'REQ-SYS-03',
      category: 'Geometry & Spatial',
      title: 'Zero Hard Geometric Interference / Clash',
      target_value: '0',
      unit: 'clashes',
      tolerance: 'exact',
      priority: 'critical',
      source_type: 'standards_derived',
      verification_method: 'geometric_cad_validation',
    },
  ];

  return {
    title,
    domain_type: category,
    discipline: disciplines.slice(0, 3).map((d) => d.name).join(' · '),
    classification,
    discipline_dependency_graph: depGraph,
    parameters: defaults,
    requirements: reqs,
    ai_recommendations: [
      {
        title: `Multidisciplinary Scope: ${disciplines.map((d) => d.name).join(', ')}`,
        detail: `Discovered ${disciplines.length} interconnected disciplines and routed synthesis through ${plugin.name}. ${safetyNotice}`,
        confidence: 'High',
        provenance: 'ai_recommendation',
      },
    ],
    intake_mode: 'deterministic_intake',
  };
}

export async function parseAssignmentWithAI(
  assignmentText: string,
  extractedDocumentText = '',
  cadSummary?: ParsedUploadedFile['cadSummary'],
  numericHints: Record<string, number> = {}
): Promise<ParsedAssignmentResult> {
  const baseline = interpretAssignmentDeterministically(assignmentText, extractedDocumentText, cadSummary, numericHints);
  const ai = getClient();

  if (!ai) {
    return baseline;
  }

  try {
    const combinedInput = extractedDocumentText
      ? `${assignmentText}\n\n--- ATTACHED TECHNICAL DOCUMENT / CAD METADATA ---\n${extractedDocumentText.slice(0, 12000)}`
      : assignmentText;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Analyze this multidisciplinary engineering assignment. DO NOT restrict to only 4 mechanical domains—identify the exact real engineering project category across mechanical, civil/BIM, structural, architectural, electrical/PCB, piping/hydraulic, robotics, aerospace, renewable energy, biomedical, or novel universal systems.\n\nASSIGNMENT:\n${combinedInput}`,
      config: {
        systemInstruction: `You are Kinetix Principal Multidisciplinary Systems Architect.
Classify into the best matching project_category from:
"gearbox_reducer", "cantilever_bracket", "pressure_vessel", "heat_exchanger", "building_bim", "industrial_facility", "bridge_structural", "structural_steel_warehouse", "universal_structural", "electronics_pcb", "power_system", "piping_network", "hydraulic_system", "water_treatment_plant", "robotic_manipulator", "solar_wind_energy", "aerospace_marine", "automotive_chassis", or "universal_parametric" (use "universal_parametric" for any novel/unfamiliar domain—NEVER force an unrelated design into gearbox_reducer!).
Extract key numeric parameters in SI units, missing information items, formal requirements, and AI recommendations. Never claim calculations or FEA have already executed.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            project_category: { type: Type.STRING },
            primary_disciplines: { type: Type.ARRAY, items: { type: Type.STRING } },
            summary_interpretation: { type: Type.STRING },
            is_safety_critical: { type: Type.BOOLEAN },
            material_id: { type: Type.STRING },
            extracted_si_params: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  key: { type: Type.STRING },
                  label: { type: Type.STRING },
                  value: { type: Type.NUMBER },
                  unit: { type: Type.STRING },
                  discipline: { type: Type.STRING },
                },
                required: ['key', 'label', 'value', 'unit'],
              },
            },
            missing_information: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  parameter: { type: Type.STRING },
                  discipline: { type: Type.STRING },
                  severity: { type: Type.STRING, enum: ['critical', 'recommended', 'optional'] },
                  question: { type: Type.STRING },
                  preliminary_assumption: { type: Type.STRING },
                },
                required: ['parameter', 'discipline', 'severity', 'question', 'preliminary_assumption'],
              },
            },
            requirements: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  code: { type: Type.STRING },
                  category: { type: Type.STRING },
                  title: { type: Type.STRING },
                  target_value: { type: Type.STRING },
                  unit: { type: Type.STRING },
                  tolerance: { type: Type.STRING },
                  priority: { type: Type.STRING, enum: ['critical', 'high', 'standard'] },
                  verification_method: {
                    type: Type.STRING,
                    enum: ['deterministic_calculation', 'numerical_simulation', 'geometric_cad_validation', 'inspection'],
                  },
                },
                required: ['code', 'category', 'title', 'target_value', 'unit', 'priority', 'verification_method'],
              },
            },
            ai_recommendations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  detail: { type: Type.STRING },
                  confidence: { type: Type.STRING },
                },
                required: ['title', 'detail', 'confidence'],
              },
            },
          },
          required: ['title', 'project_category', 'requirements', 'ai_recommendations'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim());
    const category = parsed.project_category || baseline.domain_type;
    const disciplines = discoverDisciplinesDeterministic(combinedInput, parsed.primary_disciplines ?? []);
    const depGraph = buildDisciplineDependencyGraph(disciplines);
    const capabilities = evaluateCapabilitiesForAssignment(disciplines, category);
    const plugin = resolvePluginForCategory(category);
    const params = getDefaultParameters(category);

    // Apply legacy numeric parameter fields if Gemini extracted them
    const legacyKeys = new Set(Object.keys(params));
    const customUniversal: Record<string, TypedParameter> = params.universal_params ? { ...params.universal_params } : {};

    for (const item of parsed.extracted_si_params ?? []) {
      if (legacyKeys.has(item.key) && typeof item.value === 'number' && Number.isFinite(item.value)) {
        (params as unknown as Record<string, unknown>)[item.key] = item.value;
      } else if (typeof item.value === 'number' && Number.isFinite(item.value)) {
        customUniversal[item.key] = {
          key: item.key,
          label: item.label || item.key,
          value: item.value,
          unit: item.unit || '-',
          discipline: item.discipline || disciplines[0]?.id || 'mechanical',
          provenance: 'ai_inferred',
          editable: true,
        };
      }
    }
    if (Object.keys(customUniversal).length > 0) {
      params.universal_params = customUniversal;
    }
    if (parsed.material_id) {
      params.material_id = parsed.material_id;
    }
    if (cadSummary) {
      params.imported_geometry_summary = baseline.parameters.imported_geometry_summary;
    }

    const missingInfo: MissingInformationItem[] = (parsed.missing_information ?? []).map((m: Record<string, string>, idx: number) => ({
      id: `miss-ai-${idx + 1}`,
      parameter: m.parameter,
      discipline: m.discipline,
      severity: (m.severity as MissingInformationItem['severity']) || 'recommended',
      question: m.question,
      preliminary_assumption: m.preliminary_assumption,
    }));

    return {
      title: parsed.title || baseline.title,
      domain_type: category,
      discipline: disciplines.slice(0, 3).map((d) => d.name).join(' · '),
      classification: {
        project_category: category,
        archetype: category,
        summary_interpretation: parsed.summary_interpretation || baseline.classification.summary_interpretation,
        design_stage: category === 'universal_parametric' ? 'conceptual_design' : 'preliminary_design',
        is_safety_critical: Boolean(parsed.is_safety_critical ?? baseline.classification.is_safety_critical),
        safety_review_notice: baseline.classification.safety_review_notice,
        discovered_disciplines: disciplines,
        missing_information: missingInfo.length > 0 ? missingInfo : baseline.classification.missing_information,
        execution_plan: buildExecutionPlan(category, disciplines),
        capabilities,
        active_plugins: [plugin.plugin_id],
        assumptions: baseline.classification.assumptions,
      },
      discipline_dependency_graph: depGraph,
      parameters: params,
      requirements: (parsed.requirements || []).map((r: Record<string, string>) => ({
        code: r.code || 'REQ-001',
        category: r.category || 'Performance',
        title: r.title || 'Engineering Requirement',
        target_value: r.target_value || '1.5',
        unit: r.unit || '-',
        tolerance: r.tolerance || '±5%',
        priority: (r.priority as 'critical' | 'high' | 'standard') || 'high',
        source_type: extractedDocumentText ? 'document_extraction' : 'natural_language',
        verification_method: (r.verification_method as EngineeringRequirement['verification_method']) || 'deterministic_calculation',
      })),
      ai_recommendations: (parsed.ai_recommendations || []).map((rec: Record<string, string>) => ({
        title: rec.title || 'Engineering Recommendation',
        detail: rec.detail || '',
        confidence: rec.confidence || 'High',
        provenance: 'ai_recommendation' as const,
      })),
      intake_mode: 'gemini_ai',
    };
  } catch (err) {
    // Graceful transparent fallback if AI call fails transiently, noting error in recommendation
    baseline.ai_recommendations.unshift({
      title: 'Deterministic Universal Intake Active',
      detail: `AI model call unavailable (${err instanceof Error ? err.message : 'network error'}); universal deterministic classifier & parameter extractor used safely.`,
      confidence: 'Deterministic',
      provenance: 'ai_recommendation',
    });
    return baseline;
  }
}

export async function extractDocumentParametersWithAI(
  filename: string,
  mimeType: string,
  textContent: string,
  base64Image?: string
): Promise<{ extractedText: string; extractedParams: Record<string, unknown> }> {
  const ai = getClient();
  if (!ai) {
    return {
      extractedText: textContent.slice(0, 2000),
      extractedParams: { note: 'GEMINI_API_KEY not configured; deterministic file parser summary preserved.' },
    };
  }

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (base64Image && mimeType.startsWith('image/')) {
    parts.push({ inlineData: { mimeType, data: base64Image } });
    parts.push({ text: `Extract all engineering dimensions, loads, operating speeds, pressures, temperatures, materials, electrical ratings, or building dimensions visible in this drawing/image (${filename}).` });
  } else {
    parts.push({ text: `Extract all structured engineering parameters, operating limits, materials, and tolerances from this uploaded file (${filename}):\n\n${textContent.slice(0, 15000)}` });
  }

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary_text: { type: Type.STRING },
          detected_domain: { type: Type.STRING },
          key_parameters: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                value: { type: Type.STRING },
                unit: { type: Type.STRING },
              },
            },
          },
        },
        required: ['summary_text', 'key_parameters'],
      },
    },
  });

  const data = JSON.parse((response.text ?? '{}').trim());
  return {
    extractedText: data.summary_text || textContent.slice(0, 1000),
    extractedParams: data,
  };
}

export async function askEngineeringAssistant(
  projectContextJson: string,
  question: string,
  history: Array<{ role: 'user' | 'model'; text: string }>
): Promise<string> {
  const ai = getClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }

  const chat = ai.chats.create({
    model: 'gemini-4-hydrogen',
    config: {
      systemInstruction: `You are Kinetix Principal Multidisciplinary Engineering Advisor (covering Mechanical, Structural, Civil/BIM, Electrical/PCB, Thermal/Fluid, Aerospace, Robotics, and Manufacturing).
Answer the engineer's question grounded strictly in the provided project data (deterministic calculations, FEA/modal/thermal/CFD/electrical simulations, CAD geometry, BIM coordination, standards compliance, DFM, and BOM).
CRITICAL RULE: Always clearly label what comes from:
- [AI Recommendation] (your advisory suggestions)
- [Deterministic Calculation] (exact values from the project's calculation suite)
- [Numerical Simulation] (values from the FEA/CFD/Thermal/Modal/Electrical solver)
- [Standards Assessment] (ISO/AGMA/DIN/ASME/Eurocode/ASHRAE/IPC checks)
- [Capability Boundary] (any limitation where external CalculiX/OpenFOAM/KiCad/Revit tools are unavailable)
Never invent numbers that contradict the project context. Keep answers crisp, structured, and actionable.

PROJECT ENGINEERING CONTEXT:
${projectContextJson.slice(0, 20000)}`,
    },
    history: history.map((h) => ({
      role: h.role,
      parts: [{ text: h.text }],
    })),
  });

  const result = await chat.sendMessage({ message: question });
  return result.text ?? 'No response generated.';
}
