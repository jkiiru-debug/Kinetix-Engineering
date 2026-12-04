# Kinetix Universal Engineering Studio — Architecture Documentation

## 1. Core Architectural Principle
**The user defines what to engineer; the platform discovers how to engineer it.**
Kinetix replaces restrictive hardcoded domain templates with an open, plugin-driven multidisciplinary engineering architecture while preserving full backward compatibility for legacy `gearbox_reducer`, `cantilever_bracket`, `pressure_vessel`, and `heat_exchanger` modules.

## 2. Layered System Architecture
- **Intake & AI Intelligence (`server/services/aiOrchestrationService.ts`, `documentParserService.ts`)**:
  - Accepts natural language assignments plus multi-file attachments (`STEP`, `IGES`, `STL`, `OBJ`, `DXF`, `IFC`, `PDF`, `DOCX`, `XLSX`, `CSV`, `JSON`, `PNG/JPG`).
  - Enforces strict file size limits, extension checks, and binary/script malware guards.
  - Discovers disciplines dynamically (`disciplineRegistry.ts`), builds a discipline dependency graph, detects missing information, creates a dynamic `ExecutionPlanStep[]`, and evaluates capability availability (`supported_builtin | conceptual_only | external_engine_required`).
- **Advanced Internet Intelligence & Knowledge Acquisition (`server/services/internetResearchService.ts`)**:
  - Runs 7 parallel specialized agents (`Engineering`, `Standards`, `Component`, `Materials`, `CAD`, `Simulation`, `Verification`) across OpenAlex, Crossref, NASA NTRS, arXiv, Wikimedia, Direct Web Extraction, and live Gemini `googleSearch` grounding.
  - Enforces SSRF protection (blocking loopback, RFC1918 private networks, link-local metadata endpoints via IP + DNS checks), `robots.txt` policies, paywall/CAPTCHA respect, byte download budgets, SQLite cache versioning, prompt-injection sanitization, cross-source conflict detection, and TF-IDF semantic knowledge repository search.
- **Parametric CAD, Assembly & BIM (`cadGenerationService.ts`, `assemblyInterferenceService.ts`, `bimService.ts`)**:
  - Generates real triangular/parametric meshes, joints & DOF kinematics, AABB/OBB interference & BIM MEP clash registers, and validates exported `STEP AP242`, `IGES`, `STL`, `OBJ`, `DXF`, `IFC4`, `SVG`, and `.kcad.json` files.
- **Deterministic Calculations, Simulations & Optimization (`mechanicalCalculationService.ts`, `simulationService.ts`, `optimizationService.ts`)**:
  - Evaluates SI & Imperial quantities with sensitivity & uncertainty notes across mechanical, structural, civil/BIM, electrical/PCB, piping/fluid, robotics, aerospace, and universal systems.
  - Probes external solvers (`CalculiX ccx`, `OpenFOAM simpleFoam`, `ElmerSolver`, `ngspice`) honestly and clearly labels built-in 1D/beam/plate stiffness FEA, modal, thermal, and nodal electrical solvers.
  - Executes multi-objective optimization (`balanced_safety`, `min_mass`, `min_cost`, `thermal_efficiency`) without silently relaxing safety factors.
- **Persistence & Security (`server/db.ts`, `server.ts`)**:
  - Node.js built-in SQLite (`node:sqlite`) with WAL mode, idempotent `schema_migrations`, RBAC (`admin`, `principal_engineer`, `mechanical_engineer`, `reviewer`, `viewer`), scrypt password hashing, rate limiting, full audit trail, and workspace backup/restore.
