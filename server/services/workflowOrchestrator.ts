import crypto from 'node:crypto';
import type {
  DesignParameters,
  ExecutionPlanStep,
  InternetResearchReport,
  ProvenanceType,
  ResearchIntensity,
} from '../../src/types/engineering.js';
import { buildFullRevisionPayload, db, recordAudit, saveRevision } from '../db.js';
import { getDesignHistoryForRevision } from './designHistoryService.js';
import { runMultiAgentInternetResearch } from './internetResearchService.js';
import { runAutonomousOptimization, type OptimizationObjective } from './optimizationService.js';
import { resolvePluginForCategory, runPluginSafely } from './pluginRegistry.js';

export type BroadcastFn = (projectId: string, event: Record<string, unknown>) => void;

const cancelledJobs = new Set<string>();

export function cancelWorkflowJob(jobId: string): boolean {
  cancelledJobs.add(jobId);
  const existing = db.prepare('SELECT id, project_id, status FROM workflow_jobs WHERE id = ?').get(jobId) as
    | { id: string; project_id: string; status: string }
    | undefined;
  if (!existing) return false;
  if (existing.status === 'running' || existing.status === 'queued') {
    const now = new Date().toISOString();
    db.prepare(
      `UPDATE workflow_jobs SET status = 'cancelled', current_step = 'Cancelled by Engineer', completed_at = ? WHERE id = ?`
    ).run(now, jobId);
    db.prepare(`UPDATE workflow_tasks SET status = 'skipped' WHERE job_id = ? AND status IN ('pending', 'running')`).run(jobId);
    db.prepare(`UPDATE projects SET status = 'Pipeline Cancelled', updated_at = ? WHERE id = ?`).run(now, existing.project_id);
  }
  return true;
}

function defaultExecutionSteps(category: string, pluginId: string): ExecutionPlanStep[] {
  return [
    {
      step_id: 'step-calc',
      order: 1,
      title: 'Deterministic Engineering Calculations',
      discipline: 'primary',
      plugin_id: pluginId,
      operation: 'calculate',
      depends_on: [],
      supported: true,
      status: 'pending',
    },
    {
      step_id: 'step-opt',
      order: 2,
      title: 'Closed-Loop Design Optimization',
      discipline: 'primary',
      plugin_id: pluginId,
      operation: 'optimize',
      depends_on: ['step-calc'],
      supported: true,
      status: 'pending',
    },
    {
      step_id: 'step-cad',
      order: 3,
      title: 'Parametric CAD, Joints & Interference Check',
      discipline: 'mechanical',
      plugin_id: pluginId,
      operation: 'generate_cad',
      depends_on: ['step-opt'],
      supported: true,
      status: 'pending',
    },
    {
      step_id: 'step-sim',
      order: 4,
      title: 'Structural FEA, Modal, Thermal & CFD/Electrical Solvers',
      discipline: 'structural',
      plugin_id: 'core-simulation',
      operation: 'simulate',
      depends_on: ['step-cad'],
      supported: true,
      status: 'pending',
    },
    {
      step_id: 'step-mfg',
      order: 5,
      title: `Standards, BIM (${category}), DFM, GD&T & BOM`,
      discipline: 'manufacturing',
      plugin_id: 'core-manufacturing',
      operation: 'manufacturing_docs',
      depends_on: ['step-sim'],
      supported: true,
      status: 'pending',
    },
  ];
}

export interface WorkflowOptions {
  objective?: OptimizationObjective;
  executionPlan?: ExecutionPlanStep[];
  runInternetResearch?: boolean;
  researchIntensity?: ResearchIntensity;
  topicPrompt?: string;
}

export async function executeAutonomousWorkflow(
  projectId: string,
  baseParams: DesignParameters,
  userId: string,
  userEmail: string,
  autoOptimize: boolean,
  changeSummary: string,
  aiRecommendations: Array<{ title: string; detail: string; confidence: string; provenance: 'ai_recommendation' }>,
  broadcast: BroadcastFn,
  options: WorkflowOptions = {}
) {
  const jobId = `job-${crypto.randomUUID().slice(0, 8)}`;
  const startedAt = new Date().toISOString();
  const category = baseParams.project_category || baseParams.domain_type;
  const plugin = resolvePluginForCategory(category);
  const objective: OptimizationObjective = options.objective ?? 'balanced_safety';

  const steps = options.executionPlan?.length
    ? options.executionPlan
    : defaultExecutionSteps(category, plugin.plugin_id);

  db.prepare(
    `INSERT INTO workflow_jobs (id, project_id, job_type, status, progress, current_step, provenance_class, started_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    jobId,
    projectId,
    autoOptimize ? `autonomous_design_${objective}` : 'parametric_recalculation',
    'running',
    5,
    'Initializing Universal Engineering Pipeline',
    'deterministic_calculation',
    startedAt
  );

  const insertTask = db.prepare(
    `INSERT INTO workflow_tasks (id, job_id, project_id, step_order, title, discipline, plugin_id, status, started_at, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const s of steps) {
    insertTask.run(
      `tsk-${crypto.randomUUID().slice(0, 8)}`,
      jobId,
      projectId,
      s.order,
      s.title,
      s.discipline,
      s.plugin_id,
      s.status === 'completed' ? 'completed' : 'pending',
      s.status === 'completed' ? startedAt : null,
      s.status === 'completed' ? startedAt : null
    );
  }

  const markTask = (orderThreshold: number, newStatus: 'running' | 'completed' | 'failed') => {
    const now = new Date().toISOString();
    if (newStatus === 'running') {
      db.prepare(`UPDATE workflow_tasks SET status = 'running', started_at = ? WHERE job_id = ? AND step_order = ?`).run(now, jobId, orderThreshold);
    } else {
      db.prepare(`UPDATE workflow_tasks SET status = ?, completed_at = ? WHERE job_id = ? AND step_order <= ? AND status IN ('pending', 'running')`).run(
        newStatus,
        now,
        jobId,
        orderThreshold
      );
    }
  };

  const updateJob = (
    status: 'running' | 'completed' | 'failed' | 'cancelled',
    progress: number,
    step: string,
    provenance: ProvenanceType,
    errorMsg: string | null = null
  ) => {
    const completedAt = status === 'completed' || status === 'failed' || status === 'cancelled' ? new Date().toISOString() : null;
    db.prepare(
      `UPDATE workflow_jobs SET status = ?, progress = ?, current_step = ?, provenance_class = ?, completed_at = ?, error_message = ? WHERE id = ?`
    ).run(status, progress, step, provenance, completedAt, errorMsg, jobId);

    db.prepare('UPDATE projects SET workflow_stage = ?, status = ?, updated_at = ? WHERE id = ?').run(
      step,
      status === 'completed'
        ? 'Verification Complete'
        : status === 'failed'
          ? 'Verification Failed'
          : status === 'cancelled'
            ? 'Pipeline Cancelled'
            : 'Running Autonomous Pipeline',
      new Date().toISOString(),
      projectId
    );

    broadcast(projectId, {
      type: 'workflow_progress',
      jobId,
      projectId,
      status,
      progress,
      step,
      provenance,
      errorMsg,
    });
  };

  const ensureNotCancelled = () => {
    if (cancelledJobs.has(jobId)) {
      cancelledJobs.delete(jobId);
      updateJob('cancelled', 100, 'Cancelled by Engineer', 'deterministic_calculation');
      throw new Error('Workflow job was cancelled by user.');
    }
  };

  try {
    const revRow = db
      .prepare('SELECT COALESCE(MAX(revision_number), 0) as max_rev FROM revisions WHERE project_id = ?')
      .get(projectId) as { max_rev: number };
    const nextRev = (revRow?.max_rev ?? 0) + 1;
    const parentRev = nextRev > 1 ? nextRev - 1 : null;

    await new Promise((r) => setTimeout(r, 80));
    ensureNotCancelled();
    markTask(2, 'running');
    updateJob('running', 22, `Running Deterministic Calculations (${plugin.name})`, 'deterministic_calculation');

    let finalParams = { ...baseParams };
    let optimizationLog: ReturnType<typeof runAutonomousOptimization>['iterations'] = [];

    if (autoOptimize) {
      await new Promise((r) => setTimeout(r, 90));
      ensureNotCancelled();
      updateJob('running', 45, `Executing Closed-Loop Optimization (${objective.replace(/_/g, ' ')})`, 'deterministic_calculation');
      const safeOpt = await runPluginSafely(plugin.plugin_id, () =>
        runAutonomousOptimization(projectId, baseParams, 6, objective)
      );
      if (safeOpt.ok) {
        finalParams = safeOpt.data.optimizedParams;
        optimizationLog = safeOpt.data.iterations;
      }
    }
    markTask(2, 'completed');

    await new Promise((r) => setTimeout(r, 80));
    ensureNotCancelled();
    markTask(3, 'running');
    updateJob('running', 64, 'Building Parametric CAD, Assembly Joints & Clash Checks', 'geometric_cad_validation');
    markTask(3, 'completed');

    await new Promise((r) => setTimeout(r, 80));
    ensureNotCancelled();
    markTask(4, 'running');
    updateJob('running', 80, 'Solving Direct Stiffness FEA, Modal, Thermal & Physics Adapters', 'numerical_simulation');

    const safePayload = await runPluginSafely(plugin.plugin_id, () =>
      buildFullRevisionPayload(
        projectId,
        nextRev,
        parentRev,
        changeSummary,
        'deterministic_calculation',
        finalParams,
        userEmail,
        optimizationLog,
        aiRecommendations
      )
    );
    if (!safePayload.ok) {
      throw new Error(safePayload.error);
    }
    const revRecord = safePayload.data;
    markTask(4, 'completed');

    let attachedResearch: InternetResearchReport | undefined;
    if (options.runInternetResearch) {
      updateJob('running', 87, `Running Multi-Agent Internet Research (${options.researchIntensity ?? 'standard'})`, 'standards_assessment');
      try {
        attachedResearch = await runMultiAgentInternetResearch(
          projectId,
          options.topicPrompt || changeSummary || category,
          category,
          [],
          options.researchIntensity ? { intensity: options.researchIntensity } : undefined
        );
        revRecord.research_report = attachedResearch;
      } catch {
        // Research failure never aborts deterministic CAD/FEA revision
      }
    }

    await new Promise((r) => setTimeout(r, 70));
    ensureNotCancelled();
    markTask(5, 'running');
    updateJob('running', 93, 'Generating Standards Matrix, BIM/IFC4, DFM, BOM & Inspection Plan', 'standards_assessment');

    saveRevision(revRecord);
    getDesignHistoryForRevision(projectId, revRecord, userEmail);

    const reqStatus =
      revRecord.calculations.overall_status === 'fail' || revRecord.simulations.structural_fea.status === 'fail'
        ? 'failed'
        : 'verified';
    db.prepare('UPDATE requirements SET status = ? WHERE project_id = ?').run(reqStatus, projectId);
    db.prepare('UPDATE projects SET design_stage = ? WHERE id = ?').run(
      revRecord.design_stage ?? 'validated_design',
      projectId
    );

    db.prepare(
      "UPDATE projects SET approval_status = 'draft', approved_by = NULL, approved_at = NULL WHERE id = ? AND approval_status = 'approved_for_production'"
    ).run(projectId);

    recordAudit(
      projectId,
      userId,
      userEmail,
      autoOptimize ? 'EXECUTED_AUTONOMOUS_OPTIMIZATION' : 'GENERATED_PARAMETRIC_REVISION',
      'deterministic_calculation',
      {
        revision: nextRev,
        category,
        objective,
        min_safety_factor: revRecord.calculations.minimum_safety_factor,
        fea_peak_mpa: revRecord.simulations.structural_fea.max_von_mises_mpa,
        optimization_steps: optimizationLog.length,
      }
    );

    markTask(steps.length, 'completed');
    updateJob('completed', 100, `Revision ${nextRev} Verified & Ready for Review`, 'deterministic_calculation');
    return { jobId, revision: revRecord };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Workflow execution error';
    if (!msg.includes('cancelled by user')) {
      db.prepare(`UPDATE workflow_tasks SET status = 'failed' WHERE job_id = ? AND status = 'running'`).run(jobId);
      updateJob('failed', 100, 'Pipeline Execution Failed', 'deterministic_calculation', msg);
    }
    throw err;
  }
}
