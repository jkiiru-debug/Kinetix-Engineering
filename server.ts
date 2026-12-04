import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import {
  addProjectComment,
  addProjectTask,
  buildFullRevisionPayload,
  createSession,
  db,
  exportWorkspaceBackup,
  getProjectDetail,
  getUserByToken,
  hasAdminClaimed,
  hashPassword,
  importWorkspaceBackup,
  listProjects,
  loadPersistedCustomRegistries,
  persistCustomDiscipline,
  persistCustomMaterial,
  persistPluginManifest,
  recordAudit,
  saveRevision,
  seedInitialEngineeringProjects,
  setProjectArchived,
  updateProjectTaskStatus,
  verifyPassword,
} from './server/db.js';
import {
  askEngineeringAssistant,
  extractDocumentParametersWithAI,
  parseAssignmentWithAI,
} from './server/services/aiOrchestrationService.js';
import { generateIFC4 } from './server/services/bimService.js';
import {
  generateDXF,
  generateGLB,
  generateIGES,
  generateOBJ,
  generateSTL,
  generateStepAP242,
  generateTechnicalDrawingSVG,
  validateExportedFile,
  validateExportedGLB,
} from './server/services/cadGenerationService.js';
import { solveSketchConstraints } from './server/services/cadKernelService.js';
import { generateDesignAlternatives } from './server/services/designAlternativesService.js';
import {
  appendFeatureOperationToProject,
  editEarlierDesignOperation,
  getDesignHistoryForRevision,
  narrateRecordedOperation,
  reconstructHistoryFromImportedCAD,
  rollbackDesignHistoryToStep,
} from './server/services/designHistoryService.js';
import {
  generateAnnotatedDiagramDXF,
  generateAnnotatedDiagramSVG,
  generateAnnotatedDrawingPDF,
  generateSystematicDiagram,
  validateExportedPDF,
} from './server/services/diagramService.js';
import {
  listRegisteredDisciplines,
  registerCustomDiscipline,
} from './server/services/disciplineRegistry.js';
import {
  validateAndParseUploadedFile,
  type ParsedUploadedFile,
} from './server/services/documentParserService.js';
import { generateEngineeringDossierHTML } from './server/services/manufacturingService.js';
import {
  STANDARDS_CATALOG,
  getDefaultParameters,
  listAllMaterials,
  registerCustomMaterial,
} from './server/services/materialLibrary.js';
import type { OptimizationObjective } from './server/services/optimizationService.js';
import {
  listRegisteredPlugins,
  registerCustomPlugin,
  togglePluginActive,
} from './server/services/pluginRegistry.js';
import {
  getResearchAnalytics,
  getResearchSettings,
  runMultiAgentInternetResearch,
  searchKnowledgeRepository,
  updateResearchSettings,
} from './server/services/internetResearchService.js';
import {
  cancelWorkflowJob,
  executeAutonomousWorkflow,
} from './server/services/workflowOrchestrator.js';
import type {
  DesignParameters,
  DiagramViewType,
  MaterialSpec,
  ResearchIntensity,
  UnitSystem,
  UniversalClassification,
  UserProfile,
  UserRole,
} from './src/types/engineering.js';

dotenv.config();

seedInitialEngineeringProjects();
loadPersistedCustomRegistries();

const app = express();
app.use(express.json({ limit: '16mb' }));

interface AuthenticatedRequest extends Request {
  user?: UserProfile;
}

function extractBearer(req: Request): string | undefined {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return undefined;
  return auth.slice(7).trim();
}

function attachUser(req: AuthenticatedRequest, _res: Response, next: NextFunction) {
  const token = extractBearer(req);
  req.user = getUserByToken(token) ?? undefined;
  next();
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required. Please sign in or claim workspace access.' });
    return;
  }
  next();
}

function requireRoles(roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: `Role "${req.user.role}" lacks permission for this action.` });
      return;
    }
    next();
  };
}

// Simple sliding-window in-memory rate limiter for auth & intake endpoints
const rateBuckets = new Map<string, number[]>();
function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    const list = (rateBuckets.get(key) ?? []).filter((ts) => now - ts < windowMs);
    if (list.length >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment before retrying.' });
      return;
    }
    list.push(now);
    rateBuckets.set(key, list);
    next();
  };
}

const authLimiter = createRateLimiter(40, 60_000);
const intakeLimiter = createRateLimiter(30, 60_000);

app.use(attachUser);

// WebSocket server for live job and revision updates
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const wsClients = new Set<WebSocket>();

wss.on('connection', (ws) => {
  wsClients.add(ws);
  ws.on('close', () => wsClients.delete(ws));
});

function broadcastProjectEvent(projectId: string, event: Record<string, unknown>) {
  const payload = JSON.stringify({ ...event, projectId, timestamp: new Date().toISOString() });
  for (const client of wsClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

// Health & Auth Status
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', database: 'sqlite', mode: 'universal_engineering', timestamp: new Date().toISOString() });
});

app.get('/api/auth/status', (req: AuthenticatedRequest, res) => {
  res.json({
    adminClaimed: hasAdminClaimed(),
    envPasscodeConfigured: Boolean(process.env.ADMIN_BOOTSTRAP_PASSCODE),
    user: req.user ?? null,
  });
});

const claimAdminSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  bootstrapPasscode: z.string().optional(),
});

app.post('/api/auth/claim-admin', authLimiter, (req, res) => {
  const parsed = claimAdminSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid input. Name, valid email, and password (8+ chars) required.' });
    return;
  }

  const configuredPasscode = process.env.ADMIN_BOOTSTRAP_PASSCODE;
  if (configuredPasscode) {
    if (parsed.data.bootstrapPasscode !== configuredPasscode) {
      res.status(403).json({ error: 'Invalid ADMIN_BOOTSTRAP_PASSCODE.' });
      return;
    }
  } else if (hasAdminClaimed()) {
    res.status(409).json({ error: 'Admin access has already been claimed. Please sign in.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(parsed.data.email.toLowerCase());
  if (existing) {
    res.status(409).json({ error: 'Email already registered.' });
    return;
  }

  const userId = `usr-${crypto.randomUUID().slice(0, 8)}`;
  const now = new Date().toISOString();
  db.prepare('INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    userId,
    parsed.data.email.toLowerCase(),
    parsed.data.name.trim(),
    'admin',
    hashPassword(parsed.data.password),
    now
  );

  const token = createSession(userId);
  const user: UserProfile = {
    id: userId,
    email: parsed.data.email.toLowerCase(),
    name: parsed.data.name.trim(),
    role: 'admin',
    created_at: now,
  };
  recordAudit(null, userId, user.email, 'CLAIMED_ADMIN_ACCESS', 'production_approval', { role: 'admin' });
  res.json({ token, user });
});

const registerSchema = z.object({
  name: z.string().min(2).max(80),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  role: z.enum(['mechanical_engineer', 'reviewer', 'viewer']).optional(),
});

app.post('/api/auth/register', authLimiter, (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid registration details (8+ char password required).' });
    return;
  }
  const email = parsed.data.email.toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const userId = `usr-${crypto.randomUUID().slice(0, 8)}`;
  const role: UserRole = parsed.data.role ?? 'mechanical_engineer';
  const now = new Date().toISOString();
  db.prepare('INSERT INTO users (id, email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    userId,
    email,
    parsed.data.name.trim(),
    role,
    hashPassword(parsed.data.password),
    now
  );
  const token = createSession(userId);
  const user: UserProfile = { id: userId, email, name: parsed.data.name.trim(), role, created_at: now };
  recordAudit(null, userId, email, 'USER_REGISTERED', 'independent_review', { role });
  res.json({ token, user });
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

app.post('/api/auth/login', authLimiter, (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid email and password required.' });
    return;
  }
  const row = db
    .prepare('SELECT id, email, name, role, password_hash, created_at FROM users WHERE email = ?')
    .get(parsed.data.email.toLowerCase()) as (UserProfile & { password_hash: string }) | undefined;

  if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const token = createSession(row.id);
  const user: UserProfile = {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    created_at: row.created_at,
  };
  res.json({ token, user });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractBearer(req);
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }
  res.json({ ok: true });
});

// Materials, Standards, Disciplines & Plugins Registries
app.get('/api/materials', (_req, res) => {
  res.json(listAllMaterials());
});

const customMaterialSchema = z.object({
  id: z.string().min(2).max(60).optional(),
  name: z.string().min(2).max(100),
  standard: z.string().min(1).max(80),
  category: z.enum([
    'steel',
    'aluminum',
    'titanium',
    'stainless',
    'cast_iron',
    'polymer',
    'ceramic',
    'composite',
    'elastomer',
    'timber',
    'concrete',
    'glass',
    'electronic',
  ]),
  youngs_modulus_mpa: z.number().positive(),
  poissons_ratio: z.number().min(0.05).max(0.499),
  yield_strength_mpa: z.number().positive(),
  ultimate_strength_mpa: z.number().positive(),
  endurance_limit_mpa: z.number().nonnegative(),
  density_kg_m3: z.number().positive(),
  thermal_conductivity_w_mk: z.number().positive(),
  specific_heat_j_kgk: z.number().positive().optional(),
  thermal_expansion_1e6_k: z.number().nonnegative(),
  cost_per_kg_usd: z.number().nonnegative(),
  source_reference: z.string().max(120).optional(),
});

app.post(
  '/api/materials/custom',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer']),
  (req: AuthenticatedRequest, res) => {
    const parsed = customMaterialSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid custom material specification.', issues: parsed.error.issues });
      return;
    }
    const id =
      parsed.data.id ||
      `custom_${parsed.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 32)}_${crypto.randomUUID().slice(0, 4)}`;
    const spec: MaterialSpec = {
      id,
      name: parsed.data.name,
      standard: parsed.data.standard,
      category: parsed.data.category,
      youngs_modulus_mpa: parsed.data.youngs_modulus_mpa,
      poissons_ratio: parsed.data.poissons_ratio,
      yield_strength_mpa: parsed.data.yield_strength_mpa,
      ultimate_strength_mpa: parsed.data.ultimate_strength_mpa,
      endurance_limit_mpa: parsed.data.endurance_limit_mpa,
      density_kg_m3: parsed.data.density_kg_m3,
      thermal_conductivity_w_mk: parsed.data.thermal_conductivity_w_mk,
      specific_heat_j_kgk: parsed.data.specific_heat_j_kgk ?? 500,
      thermal_expansion_1e6_k: parsed.data.thermal_expansion_1e6_k,
      source_reference: parsed.data.source_reference || 'User Custom Datasheet',
      verification_status: 'user_custom_unverified',
      cost_per_kg_usd: parsed.data.cost_per_kg_usd,
      color_hex: '#64748b',
      roughness: 0.45,
      metalness: ['polymer', 'ceramic', 'elastomer', 'concrete', 'timber', 'glass'].includes(parsed.data.category)
        ? 0.05
        : 0.78,
    };
    registerCustomMaterial(spec);
    persistCustomMaterial(spec, req.user!.email);
    recordAudit(null, req.user!.id, req.user!.email, 'REGISTERED_CUSTOM_MATERIAL', 'deterministic_calculation', {
      material_id: spec.id,
      name: spec.name,
    });
    res.status(201).json(spec);
  }
);

app.get('/api/standards', (_req, res) => {
  res.json(STANDARDS_CATALOG);
});

app.get('/api/disciplines', (_req, res) => {
  res.json(listRegisteredDisciplines());
});

const customDisciplineSchema = z.object({
  id: z.string().min(2).max(60),
  name: z.string().min(2).max(100),
  cluster: z.enum(['mechanical_manufacturing', 'civil_built_environment', 'electrical_electronics', 'advanced_engineering', 'custom']),
  keywords: z.array(z.string()).min(1),
  dependencies: z.array(z.string()).default([]),
  supported_capabilities: z.array(z.string()).default(['Parametric Layout & Calculations']),
  unsupported_capabilities: z.array(z.string()).default(['External high-fidelity solver']),
});

app.post('/api/disciplines/custom', requireRoles(['admin', 'principal_engineer']), (req: AuthenticatedRequest, res) => {
  const parsed = customDisciplineSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid discipline definition.' });
    return;
  }
  const def = registerCustomDiscipline(parsed.data);
  persistCustomDiscipline(def);
  recordAudit(null, req.user!.id, req.user!.email, 'REGISTERED_CUSTOM_DISCIPLINE', 'standards_assessment', {
    discipline_id: def.id,
  });
  res.status(201).json(def);
});

app.get('/api/plugins', (_req, res) => {
  res.json(
    listRegisteredPlugins().map((p) => ({
      plugin_id: p.plugin_id,
      name: p.name,
      version: p.version,
      discipline: p.discipline,
      supported_categories: p.supported_categories,
      capabilities: p.capabilities,
      supported_operations: p.supported_operations,
      required_engines: p.required_engines,
      active: p.active,
      builtin: p.builtin,
      health_status: p.health_status,
      limitations: p.limitations,
    }))
  );
});

const customPluginSchema = z.object({
  plugin_id: z.string().min(3).max(80),
  name: z.string().min(3).max(120),
  version: z.string().min(1).max(20).default('1.0.0'),
  discipline: z.string().min(2).max(100),
  supported_categories: z.array(z.string()).min(1),
  capabilities: z.array(z.string()).min(1),
  supported_operations: z.array(z.string()).default(['calculate', 'generate_cad']),
  required_engines: z.array(z.string()).default(['Kinetix Universal Solver']),
  active: z.boolean().default(true),
  limitations: z.string().optional(),
});

app.post('/api/plugins', requireRoles(['admin', 'principal_engineer']), (req: AuthenticatedRequest, res) => {
  const parsed = customPluginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid plugin manifest.' });
    return;
  }
  const created = registerCustomPlugin({
    ...parsed.data,
    dependencies: [],
    input_schema_summary: 'universal_params',
    output_schema_summary: 'CalculationSuite, CADAssemblySpec',
  });
  persistPluginManifest(created);
  recordAudit(null, req.user!.id, req.user!.email, 'REGISTERED_PLUGIN', 'standards_assessment', {
    plugin_id: created.plugin_id,
  });
  res.status(201).json(created);
});

app.post('/api/plugins/:id/toggle', requireRoles(['admin', 'principal_engineer']), (req: AuthenticatedRequest, res) => {
  const active = Boolean(req.body?.active);
  const updated = togglePluginActive(req.params.id, active);
  if (!updated) {
    res.status(404).json({ error: 'Plugin not found.' });
    return;
  }
  persistPluginManifest(updated);
  res.json(updated);
});

// Admin & RBAC User Management + Backup/Restore
app.get('/api/admin/overview', requireRoles(['admin', 'principal_engineer']), (_req, res) => {
  const users = db.prepare('SELECT id, email, name, role, created_at FROM users ORDER BY created_at DESC').all();
  const projectCount = (db.prepare('SELECT COUNT(*) as cnt FROM projects').get() as { cnt: number }).cnt;
  const revisionCount = (db.prepare('SELECT COUNT(*) as cnt FROM revisions').get() as { cnt: number }).cnt;
  const jobCount = (db.prepare('SELECT COUNT(*) as cnt FROM workflow_jobs').get() as { cnt: number }).cnt;
  const recentAudit = db
    .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 40')
    .all()
    .map((a: Record<string, unknown>) => ({ ...a, details: JSON.parse(String(a.details_json || '{}')) }));
  res.json({
    users,
    stats: { projectCount, revisionCount, jobCount },
    recentAudit,
  });
});

const roleUpdateSchema = z.object({
  role: z.enum(['admin', 'principal_engineer', 'mechanical_engineer', 'reviewer', 'viewer']),
});

app.patch('/api/admin/users/:id/role', requireRoles(['admin']), (req: AuthenticatedRequest, res) => {
  const parsed = roleUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid role.' });
    return;
  }
  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(parsed.data.role, req.params.id);
  recordAudit(null, req.user!.id, req.user!.email, 'UPDATED_USER_ROLE', 'production_approval', {
    target_user_id: req.params.id,
    new_role: parsed.data.role,
  });
  res.json({ ok: true });
});

app.post('/api/admin/backup', requireRoles(['admin', 'principal_engineer']), (req: AuthenticatedRequest, res) => {
  const backup = exportWorkspaceBackup(req.user!.email);
  recordAudit(null, req.user!.id, req.user!.email, 'EXPORTED_WORKSPACE_BACKUP', 'production_approval', {
    backupId: backup.backupId,
  });
  res.json(backup);
});

app.post('/api/admin/restore', requireRoles(['admin']), (req: AuthenticatedRequest, res) => {
  const snapshot = req.body?.snapshot ?? req.body;
  if (!snapshot || typeof snapshot !== 'object') {
    res.status(400).json({ error: 'Valid backup snapshot JSON required.' });
    return;
  }
  const result = importWorkspaceBackup(snapshot);
  recordAudit(null, req.user!.id, req.user!.email, 'RESTORED_WORKSPACE_BACKUP', 'production_approval', result);
  res.json({ ok: true, ...result });
});

// Projects API
app.get('/api/projects', (req, res) => {
  const includeArchived = req.query.includeArchived === 'true';
  res.json(listProjects(includeArchived));
});

app.get('/api/projects/:id', (req, res) => {
  const detail = getProjectDetail(req.params.id);
  if (!detail) {
    res.status(404).json({ error: 'Engineering project not found.' });
    return;
  }
  res.json(detail);
});

// Multi-file intake & universal assignment parsing
const filePayloadSchema = z.object({
  filename: z.string().min(1).max(200),
  mimeType: z.string().max(120).default('application/octet-stream'),
  textContent: z.string().max(300000).optional(),
  base64Content: z.string().max(12000000).optional(),
});

app.post('/api/intake/parse-files', requireAuth, intakeLimiter, (req, res) => {
  const files = Array.isArray(req.body?.files) ? req.body.files : [];
  if (files.length === 0) {
    res.status(400).json({ error: 'No files provided.' });
    return;
  }
  try {
    const parsedFiles: ParsedUploadedFile[] = [];
    for (const f of files.slice(0, 8)) {
      const check = filePayloadSchema.safeParse(f);
      if (!check.success) {
        res.status(400).json({ error: 'Invalid uploaded file metadata.' });
        return;
      }
      parsedFiles.push(validateAndParseUploadedFile(check.data));
    }
    res.json({ parsedFiles });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'File validation failed.' });
  }
});

const parseAssignmentSchema = z.object({
  prompt: z.string().min(5).max(12000),
  documentText: z.string().max(50000).optional(),
  files: z.array(filePayloadSchema).max(8).optional(),
});

app.post('/api/projects/parse-assignment', requireAuth, intakeLimiter, async (req: AuthenticatedRequest, res) => {
  const parsed = parseAssignmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide an engineering assignment description (5+ characters).' });
    return;
  }
  try {
    let combinedDocText = parsed.data.documentText ?? '';
    let cadSummary: ParsedUploadedFile['cadSummary'];
    const numericHints: Record<string, number> = {};
    const parsedFiles: ParsedUploadedFile[] = [];

    if (parsed.data.files && parsed.data.files.length > 0) {
      for (const f of parsed.data.files) {
        const pf = validateAndParseUploadedFile(f);
        parsedFiles.push(pf);
        combinedDocText += `\n[${pf.filename}]: ${pf.extractedText}`;
        if (pf.cadSummary && !cadSummary) cadSummary = pf.cadSummary;
        Object.assign(numericHints, pf.extractedNumericHints);
      }
    }

    const result = await parseAssignmentWithAI(parsed.data.prompt, combinedDocText, cadSummary, numericHints);
    res.json({ ...result, parsedFiles });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Assignment parsing failed.';
    res.status(400).json({ error: msg });
  }
});

const createProjectSchema = z.object({
  title: z.string().min(3).max(180),
  description: z.string().min(3).max(12000),
  discipline: z.string().min(2).max(160).optional(),
  domain_type: z.string().min(2).max(120),
  unit_system: z.enum(['SI', 'Imperial']).optional(),
  classification: z.record(z.string(), z.unknown()).optional(),
  parameters: z.record(z.string(), z.unknown()).optional(),
  autoOptimize: z.boolean().optional(),
  runInternetResearch: z.boolean().optional(),
  researchIntensity: z.enum(['standard', 'deep', 'extensive', 'maximum']).optional(),
  objective: z.enum(['balanced_safety', 'min_mass', 'min_cost', 'thermal_efficiency']).optional(),
  requirements: z
    .array(
      z.object({
        code: z.string(),
        category: z.string(),
        title: z.string(),
        target_value: z.string(),
        unit: z.string(),
        tolerance: z.string().optional(),
        priority: z.enum(['critical', 'high', 'standard']),
        source_type: z.enum(['natural_language', 'document_extraction', 'standards_derived', 'manual']).optional(),
        verification_method: z.enum(['deterministic_calculation', 'numerical_simulation', 'geometric_cad_validation', 'inspection']),
      })
    )
    .optional(),
  ai_recommendations: z
    .array(
      z.object({
        title: z.string(),
        detail: z.string(),
        confidence: z.string(),
      })
    )
    .optional(),
});

app.post(
  '/api/projects',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer']),
  async (req: AuthenticatedRequest, res) => {
    const parsed = createProjectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid project specification.', issues: parsed.error.issues });
      return;
    }

    const data = parsed.data;
    const projectId = `proj-${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const defaults = getDefaultParameters(data.domain_type);
    const params: DesignParameters = {
      ...defaults,
      ...(data.parameters as Partial<DesignParameters>),
      domain_type: data.domain_type,
      project_category: (data.parameters as Partial<DesignParameters>)?.project_category || data.domain_type,
      unit_system: data.unit_system ?? 'SI',
    };

    const classification = (data.classification as UniversalClassification | undefined) ?? null;

    db.prepare(
      `INSERT INTO projects (id, title, description, discipline, domain_type, classification_json, design_stage, unit_system, archived, status, workflow_stage, owner_id, active_revision, approval_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      projectId,
      data.title.trim(),
      data.description.trim(),
      data.discipline ?? 'Multidisciplinary Engineering',
      data.domain_type,
      classification ? JSON.stringify(classification) : null,
      classification?.design_stage ?? 'preliminary_design',
      data.unit_system ?? 'SI',
      0,
      'Initializing',
      'requirements_intake',
      req.user!.id,
      1,
      'draft',
      now,
      now
    );

    const reqs = data.requirements ?? [];
    for (let i = 0; i < reqs.length; i++) {
      const r = reqs[i];
      db.prepare(
        `INSERT INTO requirements (id, project_id, code, category, title, target_value, unit, tolerance, priority, source_type, verification_method, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `req-${projectId}-${i + 1}`,
        projectId,
        r.code,
        r.category,
        r.title,
        r.target_value,
        r.unit,
        r.tolerance ?? '±5%',
        r.priority,
        r.source_type ?? 'natural_language',
        r.verification_method,
        'pending'
      );
    }

    const aiRecs = (data.ai_recommendations ?? []).map((rec) => ({
      ...rec,
      provenance: 'ai_recommendation' as const,
    }));

    recordAudit(projectId, req.user!.id, req.user!.email, 'CREATED_ENGINEERING_PROJECT', 'ai_recommendation', {
      domain_type: data.domain_type,
      requirements_count: reqs.length,
    });

    try {
      const result = await executeAutonomousWorkflow(
        projectId,
        params,
        req.user!.id,
        req.user!.email,
        data.autoOptimize ?? true,
        'Initial autonomous synthesis, CAD generation, FEA/simulation & optimization.',
        aiRecs,
        broadcastProjectEvent,
        {
          objective: data.objective ?? 'balanced_safety',
          executionPlan: classification?.execution_plan,
          runInternetResearch: data.runInternetResearch ?? false,
          researchIntensity: (data.researchIntensity as ResearchIntensity | undefined) ?? 'standard',
          topicPrompt: `${data.title}: ${data.description}`,
        }
      );
      res.status(201).json({ project: getProjectDetail(projectId), jobId: result.jobId });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Autonomous execution failed.' });
    }
  }
);

// Parametric Edit & Regeneration (supports legacy fields & universal_params)
const updateParamsSchema = z.object({
  parameters: z.record(z.string(), z.unknown()),
  changeSummary: z.string().min(2).max(400).optional(),
  autoOptimize: z.boolean().optional(),
  objective: z.enum(['balanced_safety', 'min_mass', 'min_cost', 'thermal_efficiency']).optional(),
  unit_system: z.enum(['SI', 'Imperial']).optional(),
});

app.post(
  '/api/projects/:id/parameters',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer']),
  async (req: AuthenticatedRequest, res) => {
    const detail = getProjectDetail(req.params.id);
    if (!detail || !detail.activeRevision) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const parsed = updateParamsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid parametric payload.' });
      return;
    }

    const prevParams = detail.activeRevision.cad_spec.parameters;
    const incoming = parsed.data.parameters as Partial<DesignParameters>;
    const mergedUniversal =
      prevParams.universal_params || incoming.universal_params
        ? { ...(prevParams.universal_params ?? {}), ...(incoming.universal_params ?? {}) }
        : undefined;

    const mergedParams: DesignParameters = {
      ...prevParams,
      ...incoming,
      universal_params: mergedUniversal,
      domain_type: detail.project.domain_type,
      unit_system: parsed.data.unit_system ?? incoming.unit_system ?? prevParams.unit_system ?? 'SI',
    };

    if (parsed.data.unit_system) {
      db.prepare('UPDATE projects SET unit_system = ? WHERE id = ?').run(parsed.data.unit_system, req.params.id);
    }

    try {
      const result = await executeAutonomousWorkflow(
        req.params.id,
        mergedParams,
        req.user!.id,
        req.user!.email,
        parsed.data.autoOptimize ?? false,
        parsed.data.changeSummary ?? 'Manual parametric dimension & material update.',
        detail.activeRevision.ai_recommendations,
        broadcastProjectEvent,
        { objective: parsed.data.objective ?? 'balanced_safety' }
      );
      res.json({ detail: getProjectDetail(req.params.id), jobId: result.jobId });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Regeneration failed.' });
    }
  }
);

// Autonomous Optimization Trigger (supports multi-objective optimization)
app.post(
  '/api/projects/:id/optimize',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer']),
  async (req: AuthenticatedRequest, res) => {
    const detail = getProjectDetail(req.params.id);
    if (!detail || !detail.activeRevision) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const obj = (req.body?.objective as OptimizationObjective | undefined) ?? 'balanced_safety';

    try {
      const result = await executeAutonomousWorkflow(
        req.params.id,
        detail.activeRevision.cad_spec.parameters,
        req.user!.id,
        req.user!.email,
        true,
        `Triggered closed-loop autonomous optimization (${obj.replace(/_/g, ' ')}) across structural, life & clearance criteria.`,
        detail.activeRevision.ai_recommendations,
        broadcastProjectEvent,
        { objective: obj }
      );
      res.json({ detail: getProjectDetail(req.params.id), jobId: result.jobId });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Optimization failed.' });
    }
  }
);

const resolveMissingInfoSchema = z.object({
  value: z.string().trim().min(1).max(300),
  annual_batch_volume: z.number().positive().max(10_000_000).optional(),
  surface_finish_ra_um: z.number().positive().max(100).optional(),
  tolerance_class: z.string().trim().min(1).max(80).optional(),
});

app.post(
  '/api/projects/:id/missing-information/:itemId/resolve',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer']),
  async (req: AuthenticatedRequest, res) => {
    const detail = getProjectDetail(req.params.id);
    if (!detail || !detail.activeRevision || !detail.project.classification) {
      res.status(404).json({ error: 'Project, revision, or classification register not found.' });
      return;
    }

    const parsed = resolveMissingInfoSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid missing-information resolution payload.', issues: parsed.error.issues });
      return;
    }

    const items = detail.project.classification.missing_information ?? [];
    const targetItem = items.find((item) => item.id === req.params.itemId);
    if (!targetItem) {
      res.status(404).json({ error: 'Missing-information item not found.' });
      return;
    }

    const now = new Date().toISOString();
    const updatedItems = items.map((item) =>
      item.id === req.params.itemId
        ? {
            ...item,
            resolved: true,
            resolved_value: parsed.data.value,
            resolved_by: req.user!.email,
            resolved_at: now,
          }
        : item
    );

    const updatedClassification: UniversalClassification = {
      ...detail.project.classification,
      missing_information: updatedItems,
    };

    db.prepare('UPDATE projects SET classification_json = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(updatedClassification),
      now,
      req.params.id
    );

    const prevParams = detail.activeRevision.cad_spec.parameters;
    const nextUniversal = { ...(prevParams.universal_params ?? {}) };
    const isBatchFinishItem =
      targetItem.id === 'miss-3' ||
      /batch volume|surface finish/i.test(targetItem.parameter) ||
      parsed.data.annual_batch_volume !== undefined ||
      parsed.data.surface_finish_ra_um !== undefined ||
      parsed.data.tolerance_class !== undefined;

    if (isBatchFinishItem) {
      const batchVol = parsed.data.annual_batch_volume ?? Number(nextUniversal.annual_batch_volume?.value ?? 100);
      const finishRa = parsed.data.surface_finish_ra_um ?? Number(nextUniversal.surface_finish_ra_um?.value ?? 3.2);
      const tolClass = parsed.data.tolerance_class ?? String(nextUniversal.tolerance_class?.value ?? 'ISO 2768-mK');

      nextUniversal.annual_batch_volume = {
        key: 'annual_batch_volume',
        label: 'Annual Production Batch Volume',
        value: batchVol,
        unit: 'units/yr',
        discipline: 'manufacturing',
        provenance: 'user_provided',
        min: 1,
        max: 1000000,
        step: 10,
        editable: true,
      };
      nextUniversal.surface_finish_ra_um = {
        key: 'surface_finish_ra_um',
        label: 'Target Surface Roughness (Ra)',
        value: finishRa,
        unit: 'µm',
        discipline: 'manufacturing',
        provenance: 'user_provided',
        min: 0.2,
        max: 12.5,
        step: 0.2,
        editable: true,
      };
      nextUniversal.tolerance_class = {
        key: 'tolerance_class',
        label: 'General Tolerance Standard',
        value: tolClass,
        unit: 'ISO',
        discipline: 'manufacturing',
        provenance: 'user_provided',
        editable: true,
      };
    } else {
      const paramKey = `assumption_${targetItem.id.replace(/[^a-zA-Z0-9_]/g, '_')}`;
      nextUniversal[paramKey] = {
        key: paramKey,
        label: targetItem.parameter,
        value: parsed.data.value,
        unit: '-',
        discipline: targetItem.discipline || detail.project.discipline,
        provenance: 'user_provided',
        editable: true,
      };
    }

    const updatedParams: DesignParameters = {
      ...prevParams,
      universal_params: nextUniversal,
      domain_type: detail.project.domain_type,
    };

    try {
      const result = await executeAutonomousWorkflow(
        req.params.id,
        updatedParams,
        req.user!.id,
        req.user!.email,
        false,
        `Resolved missing info "${targetItem.parameter}": ${parsed.data.value}`,
        detail.activeRevision.ai_recommendations,
        broadcastProjectEvent
      );

      recordAudit(req.params.id, req.user!.id, req.user!.email, 'RESOLVED_MISSING_INFORMATION', 'independent_review', {
        item_id: targetItem.id,
        parameter: targetItem.parameter,
        resolved_value: parsed.data.value,
        annual_batch_volume: parsed.data.annual_batch_volume,
        surface_finish_ra_um: parsed.data.surface_finish_ra_um,
        tolerance_class: parsed.data.tolerance_class,
      });

      res.json({ detail: getProjectDetail(req.params.id), jobId: result.jobId });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to apply resolved assumption.' });
    }
  }
);

app.post(
  '/api/projects/:id/workflow/:jobId/cancel',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer']),
  (req: AuthenticatedRequest, res) => {
    const ok = cancelWorkflowJob(req.params.jobId);
    if (!ok) {
      res.status(404).json({ error: 'Workflow job not found.' });
      return;
    }
    recordAudit(req.params.id, req.user!.id, req.user!.email, 'CANCELLED_WORKFLOW_JOB', 'independent_review', {
      jobId: req.params.jobId,
    });
    res.json({ ok: true });
  }
);

// Archive / Unarchive project
app.patch(
  '/api/projects/:id/archive',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer']),
  (req: AuthenticatedRequest, res) => {
    const detail = getProjectDetail(req.params.id);
    if (!detail) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const archived = Boolean(req.body?.archived);
    setProjectArchived(req.params.id, archived);
    recordAudit(req.params.id, req.user!.id, req.user!.email, archived ? 'ARCHIVED_PROJECT' : 'RESTORED_ARCHIVED_PROJECT', 'independent_review', {});
    res.json({ ok: true, archived });
  }
);

// Document Upload & Deterministic + AI Extraction
const documentUploadSchema = z.object({
  filename: z.string().min(1).max(200),
  mimeType: z.string().min(1).max(120),
  textContent: z.string().max(300000).optional(),
  base64Content: z.string().max(12000000).optional(),
  runAiExtraction: z.boolean().optional(),
});

app.post(
  '/api/projects/:id/documents',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer']),
  async (req: AuthenticatedRequest, res) => {
    const detail = getProjectDetail(req.params.id);
    if (!detail) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const parsed = documentUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid document payload.' });
      return;
    }

    let parsedUpload: ParsedUploadedFile;
    try {
      parsedUpload = validateAndParseUploadedFile(parsed.data);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Rejected unsafe file.' });
      return;
    }

    let extractedText = parsedUpload.extractedText;
    let extractedParams: Record<string, unknown> = {
      parser_notes: parsedUpload.validationNotes,
      numeric_hints: parsedUpload.extractedNumericHints,
      cad_summary: parsedUpload.cadSummary,
    };

    if (
      (parsed.data.runAiExtraction ?? true) &&
      process.env.GEMINI_API_KEY &&
      process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    ) {
      try {
        const aiRes = await extractDocumentParametersWithAI(
          parsedUpload.filename,
          parsed.data.mimeType,
          extractedText,
          parsed.data.base64Content
        );
        extractedText = `${parsedUpload.extractedText}\n${aiRes.extractedText}`.slice(0, 4000);
        extractedParams = { ...extractedParams, ai_extracted: aiRes.extractedParams };
      } catch {
        // Preserve deterministic extracted text
      }
    }

    const docId = `doc-${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(
      `INSERT INTO documents (id, project_id, filename, mime_type, size_bytes, extracted_text, extracted_params_json, uploaded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      docId,
      req.params.id,
      parsedUpload.filename,
      parsed.data.mimeType,
      parsedUpload.sizeBytes,
      extractedText,
      JSON.stringify(extractedParams),
      req.user!.email,
      new Date().toISOString()
    );

    recordAudit(req.params.id, req.user!.id, req.user!.email, 'UPLOADED_ENGINEERING_DOCUMENT', 'ai_recommendation', {
      filename: parsedUpload.filename,
      mimeType: parsed.data.mimeType,
      sizeBytes: parsedUpload.sizeBytes,
    });

    res.status(201).json(getProjectDetail(req.params.id));
  }
);

// Project Comments & Collaboration Tasks
app.get('/api/projects/:id/comments', (req, res) => {
  const detail = getProjectDetail(req.params.id);
  if (!detail) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.json(detail.comments);
});

app.post('/api/projects/:id/comments', requireAuth, (req: AuthenticatedRequest, res) => {
  const detail = getProjectDetail(req.params.id);
  if (!detail) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const body = String(req.body?.body ?? '').trim();
  if (body.length < 2 || body.length > 2000) {
    res.status(400).json({ error: 'Comment must be 2–2000 characters.' });
    return;
  }
  const revNum = Number(req.body?.revision_number ?? detail.project.active_revision);
  const comment = addProjectComment(req.params.id, revNum, req.user!.email, req.user!.name, body);
  res.status(201).json(comment);
});

app.get('/api/projects/:id/tasks', (req, res) => {
  const detail = getProjectDetail(req.params.id);
  if (!detail) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.json(detail.tasks);
});

app.post(
  '/api/projects/:id/tasks',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer', 'reviewer']),
  (req: AuthenticatedRequest, res) => {
    const detail = getProjectDetail(req.params.id);
    if (!detail) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const title = String(req.body?.title ?? '').trim();
    if (title.length < 3) {
      res.status(400).json({ error: 'Task title (3+ chars) required.' });
      return;
    }
    const task = addProjectTask(
      req.params.id,
      title,
      String(req.body?.discipline || 'General'),
      String(req.body?.assignee_email || req.user!.email),
      (['critical', 'high', 'standard'].includes(req.body?.priority) ? req.body.priority : 'standard')
    );
    res.status(201).json(task);
  }
);

app.patch(
  '/api/projects/:id/tasks/:taskId',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer', 'reviewer']),
  (req, res) => {
    const status = req.body?.status;
    if (!['open', 'in_progress', 'done'].includes(status)) {
      res.status(400).json({ error: 'Invalid task status.' });
      return;
    }
    updateProjectTaskStatus(req.params.id, req.params.taskId, status);
    res.json({ ok: true });
  }
);

// Independent Engineering Review & Production Approval Gate
const reviewSchema = z.object({
  decision: z.enum(['independent_review', 'approved_for_production', 'rejected']),
  notes: z.string().min(4).max(2000),
});

app.post(
  '/api/projects/:id/review',
  requireRoles(['admin', 'principal_engineer', 'reviewer']),
  (req: AuthenticatedRequest, res) => {
    const detail = getProjectDetail(req.params.id);
    if (!detail || !detail.activeRevision) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }

    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Review decision and justification notes (4+ chars) required.' });
      return;
    }

    if (parsed.data.decision === 'approved_for_production') {
      if (!['admin', 'principal_engineer'].includes(req.user!.role)) {
        res.status(403).json({ error: 'Only a Principal Engineer or Admin may grant Production Release approval.' });
        return;
      }
      if (detail.activeRevision.calculations.overall_status === 'fail' || detail.activeRevision.interference.collision_count > 0) {
        res.status(409).json({
          error: 'Cannot approve for production while deterministic calculations or interference checks have unresolved failures.',
        });
        return;
      }
    }

    const now = new Date().toISOString();
    const approvedBy = parsed.data.decision === 'approved_for_production' ? req.user!.email : null;
    const approvedAt = parsed.data.decision === 'approved_for_production' ? now : null;
    const nextStage =
      parsed.data.decision === 'approved_for_production'
        ? 'approved_design'
        : detail.project.design_stage || 'validated_design';

    db.prepare('UPDATE projects SET approval_status = ?, approved_by = ?, approved_at = ?, design_stage = ?, updated_at = ? WHERE id = ?').run(
      parsed.data.decision,
      approvedBy,
      approvedAt,
      nextStage,
      now,
      req.params.id
    );

    const provenance = parsed.data.decision === 'approved_for_production' ? 'production_approval' : 'independent_review';
    recordAudit(req.params.id, req.user!.id, req.user!.email, `WORKFLOW_GATE_${parsed.data.decision.toUpperCase()}`, provenance, {
      revision: detail.activeRevision.revision_number,
      notes: parsed.data.notes,
    });

    broadcastProjectEvent(req.params.id, { type: 'approval_updated', decision: parsed.data.decision });
    res.json(getProjectDetail(req.params.id));
  }
);

// Revision Comparison & Rollback
app.get('/api/projects/:id/revisions/compare', (req, res) => {
  const detail = getProjectDetail(req.params.id);
  if (!detail) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const revA = Number(req.query.revA || (detail.revisions[1]?.revision_number ?? detail.revisions[0]?.revision_number));
  const revB = Number(req.query.revB || detail.revisions[0]?.revision_number);
  const a = detail.revisions.find((r) => r.revision_number === revA);
  const b = detail.revisions.find((r) => r.revision_number === revB);
  if (!a || !b) {
    res.status(404).json({ error: 'Requested revision numbers not found.' });
    return;
  }

  const paramDiffs: Array<{ key: string; revA: unknown; revB: unknown }> = [];
  const allKeys = new Set([...Object.keys(a.cad_spec.parameters), ...Object.keys(b.cad_spec.parameters)]);
  for (const k of allKeys) {
    if (k === 'universal_params' || k === 'imported_geometry_summary') continue;
    const va = (a.cad_spec.parameters as unknown as Record<string, unknown>)[k];
    const vb = (b.cad_spec.parameters as unknown as Record<string, unknown>)[k];
    if (va !== vb) paramDiffs.push({ key: k, revA: va, revB: vb });
  }
  const uKeys = new Set([
    ...Object.keys(a.cad_spec.parameters.universal_params ?? {}),
    ...Object.keys(b.cad_spec.parameters.universal_params ?? {}),
  ]);
  for (const k of uKeys) {
    const va = a.cad_spec.parameters.universal_params?.[k]?.value;
    const vb = b.cad_spec.parameters.universal_params?.[k]?.value;
    if (va !== vb) paramDiffs.push({ key: `universal.${k}`, revA: va, revB: vb });
  }

  res.json({
    revA: a.revision_number,
    revB: b.revision_number,
    metrics: {
      mass_kg: { revA: a.cad_spec.total_mass_kg, revB: b.cad_spec.total_mass_kg, delta: Number((b.cad_spec.total_mass_kg - a.cad_spec.total_mass_kg).toFixed(2)) },
      min_safety_factor: { revA: a.calculations.minimum_safety_factor, revB: b.calculations.minimum_safety_factor, delta: Number((b.calculations.minimum_safety_factor - a.calculations.minimum_safety_factor).toFixed(2)) },
      fea_peak_mpa: { revA: a.simulations.structural_fea.max_von_mises_mpa, revB: b.simulations.structural_fea.max_von_mises_mpa, delta: Number((b.simulations.structural_fea.max_von_mises_mpa - a.simulations.structural_fea.max_von_mises_mpa).toFixed(2)) },
      unit_cost_usd: { revA: a.dfm.estimated_unit_cost_usd, revB: b.dfm.estimated_unit_cost_usd, delta: Number((b.dfm.estimated_unit_cost_usd - a.dfm.estimated_unit_cost_usd).toFixed(2)) },
      collisions: { revA: a.interference.collision_count, revB: b.interference.collision_count },
    },
    paramDiffs,
  });
});

app.post(
  '/api/projects/:id/revisions/:revNum/activate',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer']),
  (req: AuthenticatedRequest, res) => {
    const revNum = Number(req.params.revNum);
    const detail = getProjectDetail(req.params.id);
    if (!detail) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const target = detail.revisions.find((r) => r.revision_number === revNum);
    if (!target) {
      res.status(404).json({ error: 'Revision not found.' });
      return;
    }
    const cloned = buildFullRevisionPayload(
      req.params.id,
      detail.revisions[0].revision_number + 1,
      revNum,
      `Restored parametric state from Revision ${revNum}.`,
      'deterministic_calculation',
      target.cad_spec.parameters,
      req.user!.email,
      target.optimization_log,
      target.ai_recommendations
    );
    saveRevision(cloned);
    recordAudit(req.params.id, req.user!.id, req.user!.email, 'RESTORED_REVISION', 'deterministic_calculation', {
      restored_from: revNum,
      new_revision: cloned.revision_number,
    });
    res.json(getProjectDetail(req.params.id));
  }
);

// AI Engineering Assistant
const assistantSchema = z.object({
  question: z.string().min(2).max(4000),
  history: z.array(z.object({ role: z.enum(['user', 'model']), text: z.string() })).optional(),
});

app.post('/api/projects/:id/assistant', requireAuth, async (req: AuthenticatedRequest, res) => {
  const detail = getProjectDetail(req.params.id);
  if (!detail || !detail.activeRevision) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const parsed = assistantSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid engineering question.' });
    return;
  }
  try {
    const context = JSON.stringify({
      project: detail.project,
      requirements: detail.requirements,
      active_revision: detail.activeRevision.revision_number,
      parameters: detail.activeRevision.cad_spec.parameters,
      calculations: detail.activeRevision.calculations,
      simulations: detail.activeRevision.simulations,
      interference: detail.activeRevision.interference,
      bim_data: detail.activeRevision.bim_data,
      standards_compliance: detail.activeRevision.standards_compliance,
      dfm: detail.activeRevision.dfm,
      gdt: detail.activeRevision.gdt,
    });
    const answer = await askEngineeringAssistant(context, parsed.data.question, parsed.data.history ?? []);
    res.json({ answer, provenance: 'ai_recommendation' });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'AI assistant error.' });
  }
});

// ============================================================================
// Advanced Internet Intelligence, Multi-Agent Research & Knowledge Acquisition
// ============================================================================

app.get('/api/research/settings', (_req, res) => {
  res.json(getResearchSettings());
});

const researchSettingsSchema = z.object({
  intensity: z.enum(['standard', 'deep', 'extensive', 'maximum']).optional(),
  max_concurrent_requests: z.number().int().min(1).max(20).optional(),
  max_download_mb_per_run: z.number().min(1).max(150).optional(),
  max_single_file_mb: z.number().min(0.25).max(25).optional(),
  request_timeout_ms: z.number().int().min(1500).max(20000).optional(),
  respect_robots_txt: z.boolean().optional(),
  cache_ttl_hours: z.number().min(1).max(168).optional(),
});

app.put(
  '/api/research/settings',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer']),
  (req: AuthenticatedRequest, res) => {
    const parsed = researchSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid research network settings.', issues: parsed.error.issues });
      return;
    }
    const updated = updateResearchSettings(parsed.data);
    recordAudit(null, req.user!.id, req.user!.email, 'UPDATED_RESEARCH_NETWORK_CONFIG', 'standards_assessment', updated as unknown as Record<string, unknown>);
    res.json(updated);
  }
);

app.get('/api/research/analytics', (_req, res) => {
  res.json(getResearchAnalytics());
});

app.get('/api/knowledge/search', (req, res) => {
  const q = String(req.query.q ?? '').trim();
  const limit = Math.min(30, Math.max(1, Number(req.query.limit ?? 12)));
  res.json({ query: q, results: searchKnowledgeRepository(q, limit) });
});

app.get('/api/projects/:id/research', (req, res) => {
  const detail = getProjectDetail(req.params.id);
  if (!detail) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.json({
    latest: detail.latestResearch,
    history: detail.researchHistory,
  });
});

app.post(
  '/api/projects/:id/research',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer', 'reviewer']),
  async (req: AuthenticatedRequest, res) => {
    const detail = getProjectDetail(req.params.id);
    if (!detail) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const intensity = req.body?.intensity as ResearchIntensity | undefined;
    const customTopic = String(req.body?.topic ?? '').trim();
    const topic = customTopic || `${detail.project.title} ${detail.project.description}`;

    try {
      const report = await runMultiAgentInternetResearch(
        req.params.id,
        topic,
        detail.project.domain_type,
        detail.project.classification?.discovered_disciplines ?? [],
        intensity ? { intensity } : undefined
      );
      recordAudit(req.params.id, req.user!.id, req.user!.email, 'EXECUTED_INTERNET_RESEARCH', 'standards_assessment', {
        report_id: report.id,
        intensity: report.intensity,
        sources_found: report.sources.length,
        conflicts_found: report.conflicts.length,
        providers_used: report.network_stats.providers_used,
      });
      broadcastProjectEvent(req.params.id, { type: 'research_completed', reportId: report.id });
      res.json(report);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Internet research execution failed.' });
    }
  }
);

app.post(
  '/api/projects/:id/research/apply-parameter',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer']),
  async (req: AuthenticatedRequest, res) => {
    const detail = getProjectDetail(req.params.id);
    if (!detail || !detail.activeRevision) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const key = String(req.body?.key ?? '').trim();
    const rawVal = req.body?.value;
    const sourceUrl = String(req.body?.source_url ?? '').trim();
    const claimType = String(req.body?.claim_type ?? 'technical_reference');
    if (!key || rawVal === undefined || !sourceUrl) {
      res.status(400).json({ error: 'Parameter key, value, and verifiable source_url are required.' });
      return;
    }

    const prevParams = detail.activeRevision.cad_spec.parameters;
    const updatedParams: DesignParameters = { ...prevParams };
    const numVal = Number(rawVal);

    if (key in prevParams && typeof (prevParams as unknown as Record<string, unknown>)[key] === 'number' && Number.isFinite(numVal)) {
      (updatedParams as unknown as Record<string, unknown>)[key] = numVal;
    } else {
      updatedParams.universal_params = {
        ...(prevParams.universal_params ?? {}),
        [key]: {
          key,
          label: String(req.body?.label || key),
          value: Number.isFinite(numVal) ? numVal : String(rawVal),
          unit: String(req.body?.unit || '-'),
          discipline: detail.project.discipline,
          provenance: 'ai_inferred',
          editable: true,
        },
      };
    }

    const result = await executeAutonomousWorkflow(
      req.params.id,
      updatedParams,
      req.user!.id,
      req.user!.email,
      false,
      `Applied verified external research parameter ${key}=${rawVal} (source: ${sourceUrl}, classification: ${claimType}).`,
      detail.activeRevision.ai_recommendations,
      broadcastProjectEvent
    );

    recordAudit(req.params.id, req.user!.id, req.user!.email, 'APPLIED_RESEARCH_PARAMETER', 'standards_assessment', {
      key,
      value: rawVal,
      source_url: sourceUrl,
      claim_type: claimType,
    });

    res.json({ detail: getProjectDetail(req.params.id), jobId: result.jobId });
  }
);

// ============================================================================
// PART 3-6: EVENT-SOURCED DESIGN HISTORY, 2D SKETCH SOLVER, CAD IMPORT & ALTERNATIVES
// ============================================================================

app.get('/api/projects/:id/history', (req, res) => {
  const detail = getProjectDetail(req.params.id);
  if (!detail || !detail.activeRevision) {
    res.status(404).json({ error: 'Project or active revision not found.' });
    return;
  }
  const revNum = req.query.revision ? Number(req.query.revision) : detail.activeRevision.revision_number;
  const targetRev = detail.revisions.find((r) => r.revision_number === revNum) ?? detail.activeRevision;
  res.json(getDesignHistoryForRevision(req.params.id, targetRev));
});

const sketchSolveSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  plane: z.enum(['XY', 'XZ', 'YZ']),
  entities: z.array(
    z.object({
      id: z.string(),
      type: z.enum(['line', 'circle', 'arc', 'rectangle', 'polygon', 'spline', 'ellipse']),
      construction: z.boolean(),
      points: z.array(z.object({ x: z.number(), y: z.number() })),
      radius_mm: z.number().optional(),
      rx_mm: z.number().optional(),
      ry_mm: z.number().optional(),
      sides: z.number().optional(),
      start_angle_deg: z.number().optional(),
      end_angle_deg: z.number().optional(),
    })
  ),
  constraints: z.array(
    z.object({
      id: z.string(),
      type: z.enum([
        'horizontal',
        'vertical',
        'coincident',
        'tangent',
        'parallel',
        'perpendicular',
        'concentric',
        'equal_length',
        'symmetry',
        'distance',
        'angle',
        'radius',
      ]),
      entity_ids: z.array(z.string()),
      value: z.number().optional(),
      unit: z.string().optional(),
    })
  ),
  dof_remaining: z.number().default(0),
  constraint_status: z.enum(['under_constrained', 'fully_constrained', 'over_constrained']).default('under_constrained'),
});

app.post('/api/projects/:id/sketch/solve', (req, res) => {
  const parsed = sketchSolveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid 2D sketch geometry payload.', issues: parsed.error.issues });
    return;
  }
  res.json(solveSketchConstraints(parsed.data));
});

const appendFeatureOpSchema = z.object({
  operation_type: z.enum([
    'extrude',
    'revolve',
    'sweep',
    'loft',
    'boolean_union',
    'boolean_cut',
    'boolean_intersect',
    'fillet',
    'chamfer',
    'shell',
    'thickness',
    'draft',
    'rib',
    'hole',
    'thread',
    'pattern',
    'mirror',
    'sheet_metal_bend',
  ]),
  component_name: z.string().max(120).optional(),
  target_component_id: z.string().max(80).optional(),
  parameters: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])),
  parent_operations: z.array(z.string()).optional(),
  sketch: sketchSolveSchema.optional(),
});

app.post(
  '/api/projects/:id/history/operations',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer']),
  (req: AuthenticatedRequest, res) => {
    const detail = getProjectDetail(req.params.id);
    if (!detail || !detail.activeRevision) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const parsed = appendFeatureOpSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid feature operation payload.', issues: parsed.error.issues });
      return;
    }
    try {
      const out = appendFeatureOperationToProject(req.params.id, detail.activeRevision, parsed.data, req.user!.email);
      broadcastProjectEvent(req.params.id, { type: 'history_updated', revision: out.newRevision.revision_number });
      res.status(201).json({
        detail: getProjectDetail(req.params.id),
        history: out.history,
        newEvent: out.newEvent,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Feature operation failed.' });
    }
  }
);

app.patch(
  '/api/projects/:id/history/operations/:opId',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer']),
  (req: AuthenticatedRequest, res) => {
    const detail = getProjectDetail(req.params.id);
    if (!detail || !detail.activeRevision) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const params = req.body?.parameters;
    if (!params || typeof params !== 'object') {
      res.status(400).json({ error: 'Updated parameters object required.' });
      return;
    }
    try {
      const out = editEarlierDesignOperation(
        req.params.id,
        detail.activeRevision,
        req.params.opId,
        params as Record<string, number | string | boolean>,
        req.user!.email
      );
      broadcastProjectEvent(req.params.id, { type: 'history_updated', revision: out.newRevision.revision_number });
      res.json({
        detail: getProjectDetail(req.params.id),
        history: out.history,
        affectedOpIds: out.affectedOpIds,
        failedOpIds: out.failedOpIds,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to modify operation.' });
    }
  }
);

app.post(
  '/api/projects/:id/history/rollback',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer']),
  (req: AuthenticatedRequest, res) => {
    const detail = getProjectDetail(req.params.id);
    if (!detail || !detail.activeRevision) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const seqIdx = Number(req.body?.sequence_index);
    if (!Number.isInteger(seqIdx) || seqIdx < 1) {
      res.status(400).json({ error: 'Valid positive integer sequence_index required.' });
      return;
    }
    try {
      const out = rollbackDesignHistoryToStep(req.params.id, detail.activeRevision, seqIdx, req.user!.email);
      broadcastProjectEvent(req.params.id, { type: 'history_updated', revision: out.newRevision.revision_number });
      res.json({ detail: getProjectDetail(req.params.id), history: out.history });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Rollback failed.' });
    }
  }
);

app.get('/api/projects/:id/history/narrate/:opId', async (req, res) => {
  const detail = getProjectDetail(req.params.id);
  if (!detail || !detail.activeRevision) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const hist = getDesignHistoryForRevision(req.params.id, detail.activeRevision);
  const ev = hist.events.find((e) => e.operation_id === req.params.opId);
  if (!ev) {
    res.status(404).json({ error: 'Recorded operation not found.' });
    return;
  }
  const narration = await narrateRecordedOperation(ev);
  res.json({ operation_id: ev.operation_id, history_origin: ev.history_origin, narration });
});

app.post('/api/projects/:id/alternatives', async (req, res) => {
  const detail = getProjectDetail(req.params.id);
  if (!detail || !detail.activeRevision) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  try {
    const alts = await generateDesignAlternatives(
      req.params.id,
      detail.activeRevision.cad_spec.parameters,
      `${detail.project.title}: ${detail.project.description}`
    );
    res.json({ alternatives: alts });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to generate design alternatives.' });
  }
});

app.post(
  '/api/projects/:id/alternatives/apply',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer']),
  async (req: AuthenticatedRequest, res) => {
    const detail = getProjectDetail(req.params.id);
    if (!detail || !detail.activeRevision) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const altName = String(req.body?.name ?? 'Selected Alternative');
    const altParams = req.body?.parameters as DesignParameters | undefined;
    if (!altParams || typeof altParams !== 'object') {
      res.status(400).json({ error: 'Alternative parameters payload required.' });
      return;
    }
    try {
      const result = await executeAutonomousWorkflow(
        req.params.id,
        { ...detail.activeRevision.cad_spec.parameters, ...altParams, domain_type: detail.project.domain_type },
        req.user!.id,
        req.user!.email,
        false,
        `Applied Design Alternative: ${altName}`,
        detail.activeRevision.ai_recommendations,
        broadcastProjectEvent
      );
      recordAudit(req.params.id, req.user!.id, req.user!.email, 'APPLIED_DESIGN_ALTERNATIVE', 'ai_recommendation', {
        alternative: altName,
      });
      res.json({ detail: getProjectDetail(req.params.id), jobId: result.jobId });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to apply design alternative.' });
    }
  }
);

app.post(
  '/api/projects/:id/import-cad',
  requireRoles(['admin', 'principal_engineer', 'mechanical_engineer']),
  (req: AuthenticatedRequest, res) => {
    const detail = getProjectDetail(req.params.id);
    if (!detail || !detail.activeRevision) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const parsed = documentUploadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid CAD file payload.' });
      return;
    }
    let upload: ParsedUploadedFile;
    try {
      upload = validateAndParseUploadedFile(parsed.data);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Rejected CAD file.' });
      return;
    }

    const nextRevNum = detail.activeRevision.revision_number + 1;
    const prevParams = detail.activeRevision.cad_spec.parameters;
    const newRev = buildFullRevisionPayload(
      req.params.id,
      nextRevNum,
      detail.activeRevision.revision_number,
      `Imported CAD Geometry (${upload.filename}) + AI-Reconstructed Design History`,
      'geometric_cad_validation',
      prevParams,
      req.user!.email,
      detail.activeRevision.optimization_log,
      detail.activeRevision.ai_recommendations
    );

    if (upload.cadSummary) {
      const s = upload.cadSummary;
      const dx = Math.max(20, s.bbox_mm[0]);
      const dy = Math.max(20, s.bbox_mm[1]);
      const dz = Math.max(20, s.bbox_mm[2]);
      newRev.cad_spec = {
        ...newRev.cad_spec,
        revision: nextRevNum,
        envelope_mm: [dx, dy, dz],
        components: [
          {
            id: `imported-${crypto.randomUUID().slice(0, 6)}`,
            name: s.component_names?.[0] || upload.filename,
            part_number: `IMP-${s.format.toUpperCase()}`,
            category: `Imported ${s.format} Geometry`,
            material_id: prevParams.material_id,
            material_name: newRev.cad_spec.components[0]?.material_name ?? 'AISI 4140 Alloy Steel',
            shape_kind: s.preview_triangles && s.preview_triangles.length > 0 ? 'imported_mesh' : 'parametric_box',
            dimensions_mm: { width: dx, height: dy, depth: dz },
            features: [
              {
                id: 'imp-feat-1',
                type: 'mesh',
                name: `Imported ${s.format} Body`,
                parameters: { entity_count: s.entity_count ?? 0, triangle_count: s.triangle_count ?? 0 },
                constraints: [],
              },
            ],
            datum_frame: 'Imported_Origin',
            position_mm: [0, 0, 0],
            rotation_deg: [0, 0, 0],
            explode_vector_mm: [0, 0, 0],
            mass_kg: Math.round(((dx * dy * dz) / 1e6) * 2.4 * 100) / 100,
            volume_cm3: Math.round(((dx * dy * dz) / 1000) * 100) / 100,
            color_hex: '#38bdf8',
            roughness: 0.38,
            metalness: 0.65,
            bbox_mm: { min: [-dx / 2, -dy / 2, -dz / 2], max: [dx / 2, dy / 2, dz / 2] },
            custom_triangles: s.preview_triangles,
          },
        ],
      };
      newRev.cad_spec.total_mass_kg = newRev.cad_spec.components[0].mass_kg;
    }

    saveRevision(newRev);
    db.prepare('UPDATE projects SET active_revision = ?, updated_at = ? WHERE id = ?').run(
      nextRevNum,
      new Date().toISOString(),
      req.params.id
    );

    const history = reconstructHistoryFromImportedCAD(req.params.id, newRev, upload, req.user!.email);
    recordAudit(req.params.id, req.user!.id, req.user!.email, 'IMPORTED_CAD_RECONSTRUCTED_HISTORY', 'ai_recommendation', {
      filename: upload.filename,
      format: upload.cadSummary?.format ?? upload.extension,
      history_origin: 'AI_RECONSTRUCTED_DESIGN_HISTORY',
    });
    broadcastProjectEvent(req.params.id, { type: 'history_updated', revision: nextRevNum });

    res.status(201).json({ detail: getProjectDetail(req.params.id), history });
  }
);

// Systematic Guided Diagram & Sequential Construction Steps
app.get('/api/projects/:id/diagram', (req, res) => {
  const detail = getProjectDetail(req.params.id);
  if (!detail || !detail.activeRevision) {
    res.status(404).json({ error: 'Project or revision not found.' });
    return;
  }
  const revParam = req.query.revision ? Number(req.query.revision) : detail.activeRevision.revision_number;
  const rev = detail.revisions.find((r) => r.revision_number === revParam) ?? detail.activeRevision;
  const viewRaw = typeof req.query.view === 'string' ? req.query.view : undefined;
  const validViews = new Set(['orthographic', 'structural_load', 'cross_section', 'schematic']);
  const viewOverride = viewRaw && validViews.has(viewRaw) ? (viewRaw as DiagramViewType) : undefined;
  const spec = generateSystematicDiagram(detail.project.title, detail.project.discipline, rev, viewOverride);
  res.json(spec);
});

// CAD, BIM & Manufacturing Deliverable Exports
app.get('/api/projects/:id/export/:format', (req, res) => {
  const detail = getProjectDetail(req.params.id);
  if (!detail || !detail.activeRevision) {
    res.status(404).json({ error: 'Project or revision not found.' });
    return;
  }

  const rev = detail.activeRevision;
  const baseName = `${detail.project.id}_rev${rev.revision_number}`;
  const fmt = req.params.format.toLowerCase();

  if (fmt === 'step' || fmt === 'stp') {
    const content = generateStepAP242(rev.cad_spec, detail.project.title);
    const v = validateExportedFile('step', content);
    if (!v.valid) {
      res.status(500).json({ error: v.reason });
      return;
    }
    res.setHeader('Content-Type', 'application/step');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.stp"`);
    res.send(content);
    return;
  }
  if (fmt === 'iges' || fmt === 'igs') {
    const content = generateIGES(rev.cad_spec, detail.project.title);
    const v = validateExportedFile('iges', content);
    if (!v.valid) {
      res.status(500).json({ error: v.reason });
      return;
    }
    res.setHeader('Content-Type', 'model/iges');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.igs"`);
    res.send(content);
    return;
  }
  if (fmt === 'dxf') {
    const content = generateDXF(rev.cad_spec);
    const v = validateExportedFile('dxf', content);
    if (!v.valid) {
      res.status(500).json({ error: v.reason });
      return;
    }
    res.setHeader('Content-Type', 'application/dxf');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.dxf"`);
    res.send(content);
    return;
  }
  if (fmt === 'stl') {
    const content = generateSTL(rev.cad_spec);
    const v = validateExportedFile('stl', content);
    if (!v.valid) {
      res.status(500).json({ error: v.reason });
      return;
    }
    res.setHeader('Content-Type', 'model/stl');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.stl"`);
    res.send(content);
    return;
  }
  if (fmt === 'obj') {
    const content = generateOBJ(rev.cad_spec);
    const v = validateExportedFile('obj', content);
    if (!v.valid) {
      res.status(500).json({ error: v.reason });
      return;
    }
    res.setHeader('Content-Type', 'text/plain');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.obj"`);
    res.send(content);
    return;
  }
  if (fmt === 'glb' || fmt === 'gltf') {
    const buf = generateGLB(rev.cad_spec, detail.project.title);
    const v = validateExportedGLB(buf);
    if (!v.valid) {
      res.status(500).json({ error: v.reason });
      return;
    }
    res.setHeader('Content-Type', 'model/gltf-binary');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.glb"`);
    res.send(buf);
    return;
  }
  if (fmt === 'ifc') {
    const content = generateIFC4(rev.cad_spec, rev.bim_data, detail.project.title);
    const v = validateExportedFile('ifc', content);
    if (!v.valid) {
      res.status(500).json({ error: v.reason });
      return;
    }
    res.setHeader('Content-Type', 'application/x-step');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.ifc"`);
    res.send(content);
    return;
  }
  if (fmt === 'svg') {
    const content = generateTechnicalDrawingSVG(rev.cad_spec, detail.project.title);
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}_drawing.svg"`);
    res.send(content);
    return;
  }
  if (fmt === 'diagram-svg') {
    const diagram = generateSystematicDiagram(detail.project.title, detail.project.discipline, rev);
    const content = generateAnnotatedDiagramSVG(diagram, detail.project.title, rev);
    res.setHeader('Content-Type', 'image/svg+xml');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}_annotated_sheet.svg"`);
    res.send(content);
    return;
  }
  if (fmt === 'diagram-dxf') {
    const diagram = generateSystematicDiagram(detail.project.title, detail.project.discipline, rev);
    const content = generateAnnotatedDiagramDXF(diagram);
    const v = validateExportedFile('dxf', content);
    if (!v.valid) {
      res.status(500).json({ error: v.reason });
      return;
    }
    res.setHeader('Content-Type', 'application/dxf');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}_annotated_diagram.dxf"`);
    res.send(content);
    return;
  }
  if (fmt === 'pdf') {
    const diagram = generateSystematicDiagram(detail.project.title, detail.project.discipline, rev);
    const pdfBuf = generateAnnotatedDrawingPDF(diagram, detail.project.title, rev);
    const v = validateExportedPDF(pdfBuf);
    if (!v.valid) {
      res.status(500).json({ error: v.reason });
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}_drawing_sheet.pdf"`);
    res.send(pdfBuf);
    return;
  }
  if (fmt === 'bom-csv') {
    const header = 'Item,Part Number,Description,Quantity,Material,Make/Buy,Heat Treatment,Unit Mass (kg),Unit Cost (USD)\n';
    const rows = rev.bom
      .map(
        (b) =>
          `${b.item_no},"${b.part_number}","${b.name}",${b.quantity},"${b.material}","${b.make_or_buy}","${b.heat_treatment}",${b.unit_mass_kg},${b.unit_cost_usd}`
      )
      .join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}_bom.csv"`);
    res.send(header + rows);
    return;
  }
  if (fmt === 'bim-csv') {
    const header = 'Item,Discipline,Quantity,Unit,Estimated Cost (USD)\n';
    const rows = (rev.bim_data?.quantity_takeoff ?? [])
      .map((q) => `"${q.item}","${q.discipline}",${q.quantity},"${q.unit}",${q.estimated_cost_usd}`)
      .join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}_bim_takeoff.csv"`);
    res.send(header + rows);
    return;
  }
  if (fmt === 'dossier') {
    const html = generateEngineeringDossierHTML(
      detail.project.title,
      detail.project.approval_status,
      detail.project.approved_by,
      rev
    );
    res.setHeader('Content-Type', 'text/html');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}_dossier.html"`);
    res.send(html);
    return;
  }
  if (fmt === 'kcad') {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.kcad.json"`);
    res.send(JSON.stringify(rev.cad_spec, null, 2));
    return;
  }

  res.status(400).json({ error: `Unsupported export format: ${fmt}` });
});

app.get('/api/system/export-archive', (_req, res) => {
  const archivePath = path.resolve(process.cwd(), 'public', 'downloads', 'kinetix-engineering-studio-universal.zip');
  if (!fs.existsSync(archivePath)) {
    res.status(404).json({ error: 'Platform archive has not been built yet.' });
    return;
  }
  res.download(archivePath, 'kinetix-engineering-studio-universal.zip');
});

async function start() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found.');
      }
    });
  }

  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`Kinetix Engineering Studio Universal Platform listening on http://0.0.0.0:${port}`);
  });
}

start();
