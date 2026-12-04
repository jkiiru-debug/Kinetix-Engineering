import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AuditLogEntry,
  DesignParameters,
  EngineeringPluginManifest,
  EngineeringRequirement,
  ExecutionPlanStep,
  InternetResearchReport,
  MaterialSpec,
  ProjectComment,
  ProjectDocument,
  ProjectSummary,
  ProjectTask,
  ProvenanceType,
  RevisionRecord,
  UnitSystem,
  UniversalClassification,
  UserProfile,
  UserRole,
  WorkflowJob,
} from '../src/types/engineering.js';
import { interpretAssignmentDeterministically } from './services/aiOrchestrationService.js';
import { runInterferenceDetection } from './services/assemblyInterferenceService.js';
import { generateBIMModel } from './services/bimService.js';
import { generateParametricCAD } from './services/cadGenerationService.js';
import { registerCustomDiscipline, type DisciplineDefinition } from './services/disciplineRegistry.js';
import {
  generateBOM,
  generateDFMReport,
  generateGDTReport,
  generateInspectionPlan,
} from './services/manufacturingService.js';
import { getDefaultParameters, registerCustomMaterial } from './services/materialLibrary.js';
import { runDeterministicCalculations } from './services/mechanicalCalculationService.js';
import { runAutonomousOptimization } from './services/optimizationService.js';
import { registerCustomPlugin, togglePluginActive } from './services/pluginRegistry.js';
import { runNumericalSimulations } from './services/simulationService.js';
import { evaluateStandardsCompliance } from './services/standardsService.js';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const db = new DatabaseSync(path.join(DATA_DIR, 'kinetix.db'));

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  discipline TEXT NOT NULL,
  domain_type TEXT NOT NULL,
  status TEXT NOT NULL,
  workflow_stage TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  active_revision INTEGER NOT NULL DEFAULT 1,
  approval_status TEXT NOT NULL DEFAULT 'draft',
  approved_by TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS requirements (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  code TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  target_value TEXT NOT NULL,
  unit TEXT NOT NULL,
  tolerance TEXT NOT NULL,
  priority TEXT NOT NULL,
  source_type TEXT NOT NULL,
  verification_method TEXT NOT NULL,
  status TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  extracted_text TEXT NOT NULL,
  extracted_params_json TEXT NOT NULL,
  uploaded_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS revisions (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  revision_number INTEGER NOT NULL,
  parent_revision INTEGER,
  change_summary TEXT NOT NULL,
  provenance TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS workflow_jobs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  job_type TEXT NOT NULL,
  status TEXT NOT NULL,
  progress INTEGER NOT NULL,
  current_step TEXT NOT NULL,
  provenance_class TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  error_message TEXT,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS workflow_tasks (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  step_order INTEGER NOT NULL,
  title TEXT NOT NULL,
  discipline TEXT NOT NULL,
  plugin_id TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT,
  completed_at TEXT,
  FOREIGN KEY (job_id) REFERENCES workflow_jobs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  user_id TEXT NOT NULL,
  user_email TEXT NOT NULL,
  action TEXT NOT NULL,
  provenance_type TEXT NOT NULL,
  details_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_materials (
  id TEXT PRIMARY KEY,
  spec_json TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS registered_plugins (
  plugin_id TEXT PRIMARY KEY,
  manifest_json TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_disciplines (
  id TEXT PRIMARY KEY,
  definition_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_comments (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  revision_number INTEGER NOT NULL,
  author_email TEXT NOT NULL,
  author_name TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS project_tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  discipline TEXT NOT NULL,
  assignee_email TEXT NOT NULL,
  status TEXT NOT NULL,
  priority TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS project_backups (
  id TEXT PRIMARY KEY,
  created_by TEXT NOT NULL,
  snapshot_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS knowledge_cache (
  url TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  etag TEXT,
  content_type TEXT NOT NULL,
  title TEXT,
  body_text TEXT NOT NULL,
  extracted_json TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS knowledge_documents (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  publisher TEXT NOT NULL,
  agent_role TEXT NOT NULL,
  claim_classification TEXT NOT NULL,
  confidence_level TEXT NOT NULL,
  standard_ref TEXT,
  standard_edition TEXT,
  summary TEXT NOT NULL,
  tokens_json TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS research_reports (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  intensity TEXT NOT NULL,
  query_topic TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS research_settings (
  id TEXT PRIMARY KEY,
  config_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS research_analytics (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  success INTEGER NOT NULL,
  cache_hit INTEGER NOT NULL,
  bytes_downloaded INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS design_history_events (
  operation_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  revision_id INTEGER NOT NULL,
  sequence_index INTEGER NOT NULL,
  component_id TEXT NOT NULL,
  operation_type TEXT NOT NULL,
  history_origin TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_design_history_proj_rev
  ON design_history_events (project_id, revision_id, sequence_index);

CREATE TABLE IF NOT EXISTS design_history_snapshots (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  revision_id INTEGER NOT NULL,
  sequence_index INTEGER NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);
`);

// Non-destructive idempotent column migrations for existing data/kinetix.db files
function runIdempotentMigrations() {
  const cols = db.prepare('PRAGMA table_info(projects)').all() as Array<{ name: string }>;
  const existing = new Set(cols.map((c) => c.name));
  const now = new Date().toISOString();

  const ensureColumn = (colName: string, sqlType: string, version: number) => {
    if (!existing.has(colName)) {
      db.exec(`ALTER TABLE projects ADD COLUMN ${colName} ${sqlType}`);
      db.prepare('INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(
        version,
        `add_projects_${colName}`,
        now
      );
    }
  };

  ensureColumn('classification_json', 'TEXT', 201);
  ensureColumn('design_stage', "TEXT DEFAULT 'validated_design'", 202);
  ensureColumn('unit_system', "TEXT DEFAULT 'SI'", 203);
  ensureColumn('archived', 'INTEGER NOT NULL DEFAULT 0', 204);
}
runIdempotentMigrations();

export function loadPersistedCustomRegistries() {
  const mats = db.prepare('SELECT spec_json FROM custom_materials').all() as Array<{ spec_json: string }>;
  for (const m of mats) {
    try {
      registerCustomMaterial(JSON.parse(m.spec_json) as MaterialSpec);
    } catch {
      // Ignore malformed custom row
    }
  }

  const discs = db.prepare('SELECT definition_json FROM custom_disciplines').all() as Array<{ definition_json: string }>;
  for (const d of discs) {
    try {
      registerCustomDiscipline(JSON.parse(d.definition_json) as DisciplineDefinition);
    } catch {
      // Ignore malformed custom row
    }
  }

  const plugins = db.prepare('SELECT plugin_id, manifest_json, active FROM registered_plugins').all() as Array<{
    plugin_id: string;
    manifest_json: string;
    active: number;
  }>;
  for (const p of plugins) {
    try {
      const manifest = JSON.parse(p.manifest_json) as EngineeringPluginManifest;
      if (manifest.builtin) {
        togglePluginActive(p.plugin_id, p.active === 1);
      } else {
        registerCustomPlugin({
          ...manifest,
          active: p.active === 1,
          dependencies: [],
          input_schema_summary: 'universal_params',
          output_schema_summary: 'CalculationSuite',
        });
      }
    } catch {
      // Ignore malformed plugin row
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, key] = storedHash.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function createSession(userId: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expiresAt);
  return token;
}

export function getUserByToken(token: string | undefined): UserProfile | null {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.email, u.name, u.role, u.created_at, s.expires_at
       FROM sessions s JOIN users u ON s.user_id = u.id
       WHERE s.token = ?`
    )
    .get(token) as (UserProfile & { expires_at: string }) | undefined;
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role as UserRole,
    created_at: row.created_at,
  };
}

export function hasAdminClaimed(): boolean {
  const row = db.prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'admin'").get() as { cnt: number };
  return row.cnt > 0;
}

export function recordAudit(
  projectId: string | null,
  userId: string,
  userEmail: string,
  action: string,
  provenance: ProvenanceType,
  details: Record<string, unknown>
) {
  db.prepare(
    `INSERT INTO audit_logs (id, project_id, user_id, user_email, action, provenance_type, details_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `aud-${crypto.randomUUID().slice(0, 8)}`,
    projectId,
    userId,
    userEmail,
    action,
    provenance,
    JSON.stringify(details),
    new Date().toISOString()
  );
}

export function buildFullRevisionPayload(
  projectId: string,
  revisionNumber: number,
  parentRevision: number | null,
  changeSummary: string,
  provenance: ProvenanceType,
  params: DesignParameters,
  createdBy: string,
  optimizationLog: RevisionRecord['optimization_log'] = [],
  aiRecommendations: RevisionRecord['ai_recommendations'] = []
): RevisionRecord {
  const calculations = runDeterministicCalculations(params);
  const cad_spec = generateParametricCAD(projectId, revisionNumber, params, calculations);
  const interference = runInterferenceDetection(cad_spec);
  const simulations = runNumericalSimulations(params, calculations, cad_spec);
  const bim_data = generateBIMModel(params, calculations);
  const dfm = generateDFMReport(params, cad_spec);
  const gdt = generateGDTReport(params, cad_spec);
  const bom = generateBOM(cad_spec);
  const inspection_plan = generateInspectionPlan(gdt, calculations);
  const standards_compliance = evaluateStandardsCompliance(params, calculations, simulations);

  const category = params.project_category || params.domain_type;
  const design_stage: RevisionRecord['design_stage'] =
    category === 'universal_parametric' ? 'conceptual_design' : 'validated_design';

  return {
    id: `rev-${projectId}-${revisionNumber}-${Date.now()}`,
    project_id: projectId,
    revision_number: revisionNumber,
    parent_revision: parentRevision,
    change_summary: changeSummary,
    design_stage,
    provenance,
    cad_spec,
    calculations,
    simulations,
    interference,
    bim_data,
    dfm,
    gdt,
    bom,
    inspection_plan,
    standards_compliance,
    optimization_log: optimizationLog,
    ai_recommendations: aiRecommendations,
    created_by: createdBy,
    created_at: new Date().toISOString(),
  };
}

export function saveRevision(rev: RevisionRecord) {
  db.prepare(
    `INSERT INTO revisions (id, project_id, revision_number, parent_revision, change_summary, provenance, payload_json, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    rev.id,
    rev.project_id,
    rev.revision_number,
    rev.parent_revision,
    rev.change_summary,
    rev.provenance,
    JSON.stringify(rev),
    rev.created_by,
    rev.created_at
  );

  db.prepare('UPDATE projects SET active_revision = ?, updated_at = ? WHERE id = ?').run(
    rev.revision_number,
    rev.created_at,
    rev.project_id
  );
}

export function seedInitialEngineeringProjects() {
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM projects').get() as { cnt: number };
  if (countRow.cnt > 0) {
    // Non-destructive backfill for pre-upgrade seeded projects missing classification_json
    const rows = db
      .prepare('SELECT id, description FROM projects WHERE classification_json IS NULL')
      .all() as Array<{ id: string; description: string }>;
    for (const r of rows) {
      const interpreted = interpretAssignmentDeterministically(r.description);
      db.prepare('UPDATE projects SET classification_json = ? WHERE id = ?').run(
        JSON.stringify(interpreted.classification),
        r.id
      );
    }
    return;
  }

  const now = new Date().toISOString();

  // Project 1: 15 kW Helical Industrial Gearbox Reducer
  const gbxId = 'proj-helical-gearbox-15kw';
  const gbxDesc =
    'Single-stage parallel-shaft helical speed reducer rated for 15 kW continuous duty at 1450 RPM input, 20,000 hr L10h bearing life, EN-GJL-250 cast housing, and 20MnCr5 case-hardened gearing.';
  const gbxClass = interpretAssignmentDeterministically(gbxDesc).classification;
  db.prepare(
    `INSERT INTO projects (id, title, description, discipline, domain_type, classification_json, design_stage, unit_system, status, workflow_stage, owner_id, active_revision, approval_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    gbxId,
    '15 kW Helical Industrial Speed Reducer (3.6:1)',
    gbxDesc,
    'Power Transmission & Rotating Machinery',
    'gearbox_reducer',
    JSON.stringify(gbxClass),
    'validated_design',
    'SI',
    'Verification Complete',
    'independent_review',
    'system-seed',
    2,
    'independent_review',
    now,
    now
  );

  const gbxReqs: Array<Omit<EngineeringRequirement, 'id' | 'project_id'>> = [
    { code: 'REQ-GBX-01', category: 'Power Rating', title: 'Continuous Input Power Transmission', target_value: '15.0', unit: 'kW', tolerance: '±0%', priority: 'critical', source_type: 'natural_language', verification_method: 'deterministic_calculation', status: 'verified' },
    { code: 'REQ-GBX-02', category: 'Kinematics', title: 'Nominal Speed Reduction Ratio', target_value: '3.6', unit: ':1', tolerance: '±3%', priority: 'critical', source_type: 'natural_language', verification_method: 'deterministic_calculation', status: 'verified' },
    { code: 'REQ-GBX-03', category: 'Durability', title: 'AGMA/ISO 6336 Tooth Bending & Pitting SF', target_value: '>= 1.50 / 1.25', unit: 'SF', tolerance: 'min', priority: 'critical', source_type: 'standards_derived', verification_method: 'deterministic_calculation', status: 'verified' },
    { code: 'REQ-GBX-04', category: 'Bearings', title: 'ISO 281 Rolling Bearing Rating Life', target_value: '20000', unit: 'hours', tolerance: 'min', priority: 'high', source_type: 'standards_derived', verification_method: 'deterministic_calculation', status: 'verified' },
    { code: 'REQ-GBX-05', category: 'Thermal', title: 'Bulk Sump Oil Operating Temperature', target_value: '<= 95', unit: '°C', tolerance: 'max', priority: 'high', source_type: 'standards_derived', verification_method: 'numerical_simulation', status: 'verified' },
  ];

  for (let i = 0; i < gbxReqs.length; i++) {
    const r = gbxReqs[i];
    db.prepare(
      `INSERT INTO requirements (id, project_id, code, category, title, target_value, unit, tolerance, priority, source_type, verification_method, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(`req-${gbxId}-${i + 1}`, gbxId, r.code, r.category, r.title, r.target_value, r.unit, r.tolerance, r.priority, r.source_type, r.verification_method, r.status);
  }

  const gbxInitial = getDefaultParameters('gearbox_reducer');
  gbxInitial.module_mm = 2.5;
  gbxInitial.face_width_mm = 34;
  gbxInitial.input_shaft_diam_mm = 30;
  const rev1 = buildFullRevisionPayload(
    gbxId,
    1,
    null,
    'Initial parametric synthesis from engineering assignment.',
    'deterministic_calculation',
    gbxInitial,
    'system-seed',
    [],
    [
      {
        title: 'Helical Gearset with 12° Helix Angle',
        detail: 'Select 12° helix angle to balance contact ratio improvement (>1.6 overlap) while keeping axial thrust loads within deep-groove/angular bearing capability.',
        confidence: 'High',
        provenance: 'ai_recommendation',
      },
      {
        title: '20MnCr5 Carburized Gearing + EN-GJL-250 Housing',
        detail: 'Case-hardened 20MnCr5 (58–62 HRC) recommended for high Hertzian pitting resistance inside a vibration-damping gray cast iron enclosure.',
        confidence: 'High',
        provenance: 'ai_recommendation',
      },
    ]
  );
  saveRevision(rev1);

  const opt = runAutonomousOptimization(gbxId, gbxInitial, 6, 'balanced_safety');
  const rev2 = buildFullRevisionPayload(
    gbxId,
    2,
    1,
    'Autonomous optimization loop resolved initial gear tooth bending & shaft fatigue shortfalls.',
    'deterministic_calculation',
    opt.optimizedParams,
    'system-seed',
    opt.iterations,
    rev1.ai_recommendations
  );
  saveRevision(rev2);

  // Project 2: Cantilever Structural Mounting Bracket
  const brkId = 'proj-cantilever-bracket-18kn';
  const brkDesc =
    'CNC-machined Aluminum 7075-T6 I-section cantilever mounting bracket supporting 18.5 kN actuator load at 320 mm moment arm with gusset reinforcement and 4-bolt anchor flange.';
  const brkClass = interpretAssignmentDeterministically(brkDesc).classification;
  db.prepare(
    `INSERT INTO projects (id, title, description, discipline, domain_type, classification_json, design_stage, unit_system, status, workflow_stage, owner_id, active_revision, approval_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    brkId,
    '18.5 kN Aerospace Actuator Cantilever Bracket',
    brkDesc,
    'Structural & Airframe Mechanisms',
    'cantilever_bracket',
    JSON.stringify(brkClass),
    'validated_design',
    'SI',
    'Verification Complete',
    'manufacturing_ready',
    'system-seed',
    1,
    'draft',
    now,
    now
  );

  const brkParams = getDefaultParameters('cantilever_bracket');
  const brkRev1 = buildFullRevisionPayload(
    brkId,
    1,
    null,
    'Baseline parametric I-section bracket with root fillet Kt relief and 4× M14 Class 8.8 flange bolts.',
    'deterministic_calculation',
    brkParams,
    'system-seed',
    [],
    [
      {
        title: '12 mm Root Fillet & Triangular Compression Gusset',
        detail: 'Add R12 root fillet at flange transition to keep stress concentration Kt < 1.55 and prevent localized yielding under 18.5 kN tip load.',
        confidence: 'High',
        provenance: 'ai_recommendation',
      },
    ]
  );
  saveRevision(brkRev1);

  db.prepare(
    `INSERT INTO requirements (id, project_id, code, category, title, target_value, unit, tolerance, priority, source_type, verification_method, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(`req-${brkId}-1`, brkId, 'REQ-BRK-01', 'Structural', 'Tip Load Capacity without Yield (SF >= 1.67)', '18500', 'N', '+10%', 'critical', 'natural_language', 'numerical_simulation', 'verified');

  // Project 3: Shell-and-Tube Heat Exchanger
  const hxId = 'proj-shell-tube-hx-180kw';
  const hxDesc =
    'Counter-flow stainless steel 316L shell-and-tube heat exchanger transferring 180 kW thermal duty from 115°C process stream to 22°C cooling water.';
  const hxClass = interpretAssignmentDeterministically(hxDesc).classification;
  db.prepare(
    `INSERT INTO projects (id, title, description, discipline, domain_type, classification_json, design_stage, unit_system, status, workflow_stage, owner_id, active_revision, approval_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    hxId,
    '180 kW TEMA Class R Shell-and-Tube Cooler',
    hxDesc,
    'Thermal & Fluid Systems',
    'heat_exchanger',
    JSON.stringify(hxClass),
    'validated_design',
    'SI',
    'Verification Complete',
    'independent_review',
    'system-seed',
    1,
    'draft',
    now,
    now
  );

  const hxParams = getDefaultParameters('heat_exchanger');
  const hxRev1 = buildFullRevisionPayload(
    hxId,
    1,
    null,
    'Initial Kern thermal-hydraulic sizing and TEMA tube bundle CAD generation.',
    'deterministic_calculation',
    hxParams,
    'system-seed',
    [],
    [
      {
        title: '52-Tube Triangular Pitch Bundle (19.05 mm OD 316L)',
        detail: 'Maintains tube-side velocity in the 1.2–2.2 m/s turbulent range for high convective heat transfer without erosion.',
        confidence: 'High',
        provenance: 'ai_recommendation',
      },
    ]
  );
  saveRevision(hxRev1);

  recordAudit(gbxId, 'system-seed', 'system@kinetix.local', 'INITIALIZED_REFERENCE_WORKSPACE', 'deterministic_calculation', {
    seeded_projects: [gbxId, brkId, hxId],
  });
}

function hydrateProjectRow(row: Record<string, unknown>): ProjectSummary {
  let classification: UniversalClassification | null = null;
  if (typeof row.classification_json === 'string' && row.classification_json.trim()) {
    try {
      classification = JSON.parse(row.classification_json) as UniversalClassification;
    } catch {
      classification = null;
    }
  }
  const { classification_json: _ignored, ...rest } = row;
  return {
    ...(rest as unknown as ProjectSummary),
    classification,
    unit_system: (row.unit_system as UnitSystem) || 'SI',
    archived: Number(row.archived ?? 0),
  };
}

export function listProjects(includeArchived = false): ProjectSummary[] {
  const rows = db
    .prepare(
      includeArchived
        ? 'SELECT * FROM projects ORDER BY updated_at DESC'
        : 'SELECT * FROM projects WHERE COALESCE(archived, 0) = 0 ORDER BY updated_at DESC'
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map(hydrateProjectRow);
}

export function getProjectDetail(projectId: string) {
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId) as Record<string, unknown> | undefined;
  if (!row) return null;
  const project = hydrateProjectRow(row);

  const requirements = db
    .prepare('SELECT * FROM requirements WHERE project_id = ? ORDER BY code ASC')
    .all(projectId) as unknown as EngineeringRequirement[];

  const documents = db
    .prepare('SELECT * FROM documents WHERE project_id = ? ORDER BY created_at DESC')
    .all(projectId)
    .map((d: Record<string, unknown>) => ({
      ...d,
      extracted_params: JSON.parse(String(d.extracted_params_json || '{}')),
    })) as ProjectDocument[];

  const revisions = db
    .prepare('SELECT payload_json FROM revisions WHERE project_id = ? ORDER BY revision_number DESC')
    .all(projectId)
    .map((r: Record<string, unknown>) => JSON.parse(String(r.payload_json))) as RevisionRecord[];

  const jobsRaw = db
    .prepare('SELECT * FROM workflow_jobs WHERE project_id = ? ORDER BY started_at DESC LIMIT 20')
    .all(projectId) as unknown as WorkflowJob[];

  const jobs = jobsRaw.map((j) => {
    const taskRows = db
      .prepare('SELECT step_order, title, discipline, plugin_id, status FROM workflow_tasks WHERE job_id = ? ORDER BY step_order ASC')
      .all(j.id) as Array<{
      step_order: number;
      title: string;
      discipline: string;
      plugin_id: string;
      status: ExecutionPlanStep['status'];
    }>;
    const tasks: ExecutionPlanStep[] = taskRows.map((t, idx) => ({
      step_id: `task-${idx + 1}`,
      order: t.step_order,
      title: t.title,
      discipline: t.discipline,
      plugin_id: t.plugin_id,
      operation: 'execute',
      depends_on: [],
      supported: true,
      status: t.status,
    }));
    return { ...j, tasks };
  });

  const auditLogs = db
    .prepare('SELECT * FROM audit_logs WHERE project_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(projectId)
    .map((a: Record<string, unknown>) => ({
      ...a,
      details: JSON.parse(String(a.details_json || '{}')),
    })) as AuditLogEntry[];

  const comments = db
    .prepare('SELECT * FROM project_comments WHERE project_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(projectId) as unknown as ProjectComment[];

  const tasks = db
    .prepare('SELECT * FROM project_tasks WHERE project_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(projectId) as unknown as ProjectTask[];

  const researchReports = db
    .prepare('SELECT payload_json FROM research_reports WHERE project_id = ? ORDER BY created_at DESC LIMIT 15')
    .all(projectId)
    .map((r: Record<string, unknown>) => JSON.parse(String(r.payload_json))) as InternetResearchReport[];

  return {
    project,
    requirements,
    documents,
    revisions,
    activeRevision: revisions.find((r) => r.revision_number === project.active_revision) ?? revisions[0] ?? null,
    jobs,
    auditLogs,
    comments,
    tasks,
    latestResearch: researchReports[0] ?? null,
    researchHistory: researchReports,
  };
}

export function addProjectComment(
  projectId: string,
  revisionNumber: number,
  authorEmail: string,
  authorName: string,
  body: string
): ProjectComment {
  const comment: ProjectComment = {
    id: `cmt-${crypto.randomUUID().slice(0, 8)}`,
    project_id: projectId,
    revision_number: revisionNumber,
    author_email: authorEmail,
    author_name: authorName,
    body,
    created_at: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO project_comments (id, project_id, revision_number, author_email, author_name, body, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(comment.id, comment.project_id, comment.revision_number, comment.author_email, comment.author_name, comment.body, comment.created_at);
  return comment;
}

export function addProjectTask(
  projectId: string,
  title: string,
  discipline: string,
  assigneeEmail: string,
  priority: ProjectTask['priority']
): ProjectTask {
  const task: ProjectTask = {
    id: `ptsk-${crypto.randomUUID().slice(0, 8)}`,
    project_id: projectId,
    title,
    discipline,
    assignee_email: assigneeEmail,
    status: 'open',
    priority,
    created_at: new Date().toISOString(),
  };
  db.prepare(
    `INSERT INTO project_tasks (id, project_id, title, discipline, assignee_email, status, priority, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(task.id, task.project_id, task.title, task.discipline, task.assignee_email, task.status, task.priority, task.created_at);
  return task;
}

export function updateProjectTaskStatus(projectId: string, taskId: string, status: ProjectTask['status']) {
  db.prepare('UPDATE project_tasks SET status = ? WHERE id = ? AND project_id = ?').run(status, taskId, projectId);
}

export function setProjectArchived(projectId: string, archived: boolean) {
  db.prepare('UPDATE projects SET archived = ?, updated_at = ? WHERE id = ?').run(
    archived ? 1 : 0,
    new Date().toISOString(),
    projectId
  );
}

export function persistCustomMaterial(spec: MaterialSpec, userEmail: string) {
  db.prepare('INSERT OR REPLACE INTO custom_materials (id, spec_json, created_by, created_at) VALUES (?, ?, ?, ?)').run(
    spec.id,
    JSON.stringify(spec),
    userEmail,
    new Date().toISOString()
  );
}

export function persistPluginManifest(manifest: EngineeringPluginManifest) {
  db.prepare('INSERT OR REPLACE INTO registered_plugins (plugin_id, manifest_json, active, updated_at) VALUES (?, ?, ?, ?)').run(
    manifest.plugin_id,
    JSON.stringify(manifest),
    manifest.active ? 1 : 0,
    new Date().toISOString()
  );
}

export function persistCustomDiscipline(def: DisciplineDefinition) {
  db.prepare('INSERT OR REPLACE INTO custom_disciplines (id, definition_json, created_at) VALUES (?, ?, ?)').run(
    def.id,
    JSON.stringify(def),
    new Date().toISOString()
  );
}

export function exportWorkspaceBackup(userEmail: string) {
  const snapshot = {
    exported_at: new Date().toISOString(),
    exported_by: userEmail,
    projects: db.prepare('SELECT * FROM projects').all(),
    requirements: db.prepare('SELECT * FROM requirements').all(),
    revisions: db.prepare('SELECT * FROM revisions').all(),
    custom_materials: db.prepare('SELECT * FROM custom_materials').all(),
    registered_plugins: db.prepare('SELECT * FROM registered_plugins').all(),
    custom_disciplines: db.prepare('SELECT * FROM custom_disciplines').all(),
    project_comments: db.prepare('SELECT * FROM project_comments').all(),
    project_tasks: db.prepare('SELECT * FROM project_tasks').all(),
  };
  const backupId = `bkp-${crypto.randomUUID().slice(0, 8)}`;
  db.prepare('INSERT INTO project_backups (id, created_by, snapshot_json, created_at) VALUES (?, ?, ?, ?)').run(
    backupId,
    userEmail,
    JSON.stringify(snapshot),
    snapshot.exported_at
  );
  return { backupId, snapshot };
}

export function importWorkspaceBackup(snapshot: {
  projects?: Array<Record<string, unknown>>;
  requirements?: Array<Record<string, unknown>>;
  revisions?: Array<Record<string, unknown>>;
  custom_materials?: Array<{ id: string; spec_json: string; created_by: string; created_at: string }>;
}) {
  let restoredProjects = 0;
  for (const p of snapshot.projects ?? []) {
    db.prepare(
      `INSERT OR IGNORE INTO projects (id, title, description, discipline, domain_type, classification_json, design_stage, unit_system, archived, status, workflow_stage, owner_id, active_revision, approval_status, approved_by, approved_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      String(p.id),
      String(p.title),
      String(p.description),
      String(p.discipline),
      String(p.domain_type),
      p.classification_json ? String(p.classification_json) : null,
      String(p.design_stage || 'validated_design'),
      String(p.unit_system || 'SI'),
      Number(p.archived ?? 0),
      String(p.status || 'Verification Complete'),
      String(p.workflow_stage || 'completed'),
      String(p.owner_id || 'backup-restore'),
      Number(p.active_revision ?? 1),
      String(p.approval_status || 'draft'),
      p.approved_by ? String(p.approved_by) : null,
      p.approved_at ? String(p.approved_at) : null,
      String(p.created_at || new Date().toISOString()),
      String(p.updated_at || new Date().toISOString())
    );
    restoredProjects++;
  }

  for (const r of snapshot.requirements ?? []) {
    db.prepare(
      `INSERT OR IGNORE INTO requirements (id, project_id, code, category, title, target_value, unit, tolerance, priority, source_type, verification_method, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      String(r.id),
      String(r.project_id),
      String(r.code),
      String(r.category),
      String(r.title),
      String(r.target_value),
      String(r.unit),
      String(r.tolerance || '±5%'),
      String(r.priority || 'high'),
      String(r.source_type || 'natural_language'),
      String(r.verification_method || 'deterministic_calculation'),
      String(r.status || 'pending')
    );
  }

  for (const rev of snapshot.revisions ?? []) {
    db.prepare(
      `INSERT OR IGNORE INTO revisions (id, project_id, revision_number, parent_revision, change_summary, provenance, payload_json, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      String(rev.id),
      String(rev.project_id),
      Number(rev.revision_number),
      rev.parent_revision !== null && rev.parent_revision !== undefined ? Number(rev.parent_revision) : null,
      String(rev.change_summary),
      String(rev.provenance),
      String(rev.payload_json),
      String(rev.created_by),
      String(rev.created_at)
    );
  }

  for (const m of snapshot.custom_materials ?? []) {
    db.prepare('INSERT OR IGNORE INTO custom_materials (id, spec_json, created_by, created_at) VALUES (?, ?, ?, ?)').run(
      m.id,
      m.spec_json,
      m.created_by,
      m.created_at
    );
  }

  loadPersistedCustomRegistries();
  return { restoredProjects };
}
