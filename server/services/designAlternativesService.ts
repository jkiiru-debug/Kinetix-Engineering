import { GoogleGenAI } from '@google/genai';
import type { DesignAlternative, DesignParameters } from '../../src/types/engineering.js';
import { generateParametricCAD } from './cadGenerationService.js';
import { generateDFMReport } from './manufacturingService.js';
import { getMaterial } from './materialLibrary.js';
import { runDeterministicCalculations } from './mechanicalCalculationService.js';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function buildVariantParams(
  base: DesignParameters,
  variant: 'balanced_industrial' | 'lightweight_mass_optimized' | 'cost_effective_dfm'
): { params: DesignParameters; materialId: string; mfgApproach: string; assumptions: string[]; advantages: string[] } {
  const next: DesignParameters = {
    ...base,
    universal_params: base.universal_params ? { ...base.universal_params } : undefined,
  };

  if (variant === 'balanced_industrial') {
    return {
      params: next,
      materialId: next.material_id,
      mfgApproach: 'Standard CNC + Heat Treatment / Commercial Grade Fabrication (ISO 2768-mK)',
      assumptions: [
        'Balanced industrial factor of safety >= 1.5x under steady nominal service load.',
        'Standard batch tooling (100 units/yr) with conventional finish allowances.',
      ],
      advantages: [
        'Proven reliability and broad supplier availability.',
        'Balanced ratio between structural stiffness, service life, and unit manufacturing cost.',
      ],
    };
  }

  if (variant === 'lightweight_mass_optimized') {
    const lightMat = ['concrete-c30', 'timber-gl24h'].includes(base.material_id)
      ? 'structural-steel-s355'
      : base.material_id === 'stainless-316l'
        ? 'titanium-ti6al4v'
        : 'aluminum-7075';

    next.material_id = lightMat;
    next.face_width_mm = Math.max(24, Math.round(base.face_width_mm * 0.86));
    next.housing_wall_mm = Math.max(8, Math.round(base.housing_wall_mm * 0.85));
    next.web_thickness_mm = Math.max(6, Math.round(base.web_thickness_mm * 0.85));
    next.shell_thickness_mm = Math.max(6, Math.round(base.shell_thickness_mm * 0.88));
    next.universal_params = {
      ...(next.universal_params ?? {}),
      annual_batch_volume: {
        key: 'annual_batch_volume',
        label: 'Annual Production Batch Volume',
        value: 250,
        unit: 'units/yr',
        discipline: 'manufacturing',
        provenance: 'ai_inferred',
        editable: true,
      },
      surface_finish_ra_um: {
        key: 'surface_finish_ra_um',
        label: 'Target Surface Roughness (Ra)',
        value: 1.6,
        unit: 'µm',
        discipline: 'manufacturing',
        provenance: 'ai_inferred',
        editable: true,
      },
    };

    return {
      params: next,
      materialId: lightMat,
      mfgApproach: '5-Axis High-Speed Pocket Milling + Precision Anodize / Surface Polish (Ra 1.6 µm)',
      assumptions: [
        'Weight reduction prioritized over raw stock material cost.',
        'Tighter pocket fillet control (Ra 1.6 µm) to preserve fatigue endurance in lighter alloy.',
      ],
      advantages: [
        'Substantially lower moving/inertial mass and higher payload-to-weight ratio.',
        'Superior corrosion resistance and reduced shipping/handling load.',
      ],
    };
  }

  // Cost-Effective / High-Manufacturability DFM variant
  const econMat = ['titanium-ti6al4v', 'aluminum-7075'].includes(base.material_id)
    ? 'steel-1045'
    : base.material_id;
  next.material_id = econMat;
  next.fillet_radius_mm = Math.max(8, Math.round(base.fillet_radius_mm * 1.25));
  next.universal_params = {
    ...(next.universal_params ?? {}),
    annual_batch_volume: {
      key: 'annual_batch_volume',
      label: 'Annual Production Batch Volume',
      value: 2500,
      unit: 'units/yr',
      discipline: 'manufacturing',
      provenance: 'ai_inferred',
      editable: true,
    },
    surface_finish_ra_um: {
      key: 'surface_finish_ra_um',
      label: 'Target Surface Roughness (Ra)',
      value: 3.2,
      unit: 'µm',
      discipline: 'manufacturing',
      provenance: 'ai_inferred',
      editable: true,
    },
  };

  return {
    params: next,
    materialId: econMat,
    mfgApproach: 'Multi-Fixture Batch Production + Automated Tooling + ISO 2768-mK General Tolerance',
    assumptions: [
      'Annual production volume amortized across 2,500 units/yr with standard carbide cutters.',
      'Slightly larger fillet radii eliminate custom micro-endmill passes.',
    ],
    advantages: [
      'Lowest per-unit manufacturing cost and fastest cycle time.',
      'Zero exotic alloy procurement lead times.',
    ],
  };
}

export async function generateDesignAlternatives(
  projectId: string,
  baseParams: DesignParameters,
  assignmentSummary: string
): Promise<DesignAlternative[]> {
  const strategies: Array<{
    strategy: DesignAlternative['strategy'];
    id: string;
    name: string;
  }> = [
    { strategy: 'balanced_industrial', id: 'alt-balanced', name: 'Alternative A: Balanced Industrial Baseline' },
    { strategy: 'lightweight_mass_optimized', id: 'alt-lightweight', name: 'Alternative B: Lightweight High-Specific-Strength' },
    { strategy: 'cost_effective_dfm', id: 'alt-cost', name: 'Alternative C: High-Volume DFM Cost Leader' },
  ];

  const alternatives: DesignAlternative[] = [];

  for (const st of strategies) {
    const { params, materialId, mfgApproach, assumptions, advantages } = buildVariantParams(baseParams, st.strategy);
    const calcs = runDeterministicCalculations(params);
    const cad = generateParametricCAD(projectId, 1, params, calcs);
    const dfm = generateDFMReport(params, cad);
    const mat = getMaterial(materialId);
    const stressEntry = calcs.entries.find((e) => /stress/i.test(e.name));
    const maxStress = stressEntry ? stressEntry.value : Math.round((mat.yield_strength_mpa / Math.max(calcs.minimum_safety_factor, 0.5)) * 10) / 10;

    alternatives.push({
      id: st.id,
      name: st.name,
      strategy: st.strategy,
      summary: `${mat.name} architecture sized with ${calcs.minimum_safety_factor}× deterministic SF, ${cad.total_mass_kg} kg total mass, and $${dfm.estimated_unit_cost_usd} DFM unit cost.`,
      material_id: mat.id,
      material_name: mat.name,
      envelope_mm: cad.envelope_mm,
      estimated_mass_kg: cad.total_mass_kg,
      safety_factor: calcs.minimum_safety_factor,
      max_stress_mpa: maxStress,
      estimated_unit_cost_usd: dfm.estimated_unit_cost_usd,
      manufacturing_approach: mfgApproach,
      assumptions,
      advantages,
      parameters: params,
    });
  }

  // Optional Gemini architectural trade-off enrichment grounded on the computed metrics
  const ai = getGeminiClient();
  if (ai) {
    try {
      const prompt = `Summarize the engineering trade-offs in 1 crisp sentence per alternative (keep numbers exact):\nAssignment: ${assignmentSummary}\nAlternatives:\n${alternatives
        .map(
          (a) =>
            `- ${a.id} (${a.name}): Material=${a.material_name}, Mass=${a.estimated_mass_kg}kg, SF=${a.safety_factor}x, UnitCost=$${a.estimated_unit_cost_usd}`
        )
        .join('\n')}\nReturn JSON array of { "id": string, "summary": string }.`;
      const resp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: { responseMimeType: 'application/json' },
      });
      const parsed = JSON.parse((resp.text ?? '[]').trim()) as Array<{ id: string; summary: string }>;
      for (const item of parsed) {
        const target = alternatives.find((a) => a.id === item.id);
        if (target && typeof item.summary === 'string' && item.summary.trim().length > 10) {
          target.summary = item.summary.trim();
        }
      }
    } catch {
      // Keep deterministic summaries on fallback
    }
  }

  return alternatives;
}
