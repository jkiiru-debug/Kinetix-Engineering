import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Cpu, Database, Download, Globe, Layers, Plus, Upload } from 'lucide-react';
import { api } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type {
  MaterialFamily,
  ResearchIntensity,
  ResearchNetworkConfig,
  UserRole,
} from '../types/engineering';
import { ProvenanceTag } from './ProvenanceBadge';

interface AdminPanelProps {
  mode?: 'admin' | 'plugins';
}

export function AdminPanel({ mode = 'admin' }: AdminPanelProps) {
  const currentUser = useWorkspaceStore((s) => s.currentUser);
  const queryClient = useQueryClient();

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Custom Material form
  const [matName, setMatName] = useState('');
  const [matStd, setMatStd] = useState('ASTM / Custom');
  const [matFamily, setMatFamily] = useState<MaterialFamily>('composite');
  const [matE, setMatE] = useState(72000);
  const [matYield, setMatYield] = useState(480);
  const [matDensity, setMatDensity] = useState(1600);
  const [matCost, setMatCost] = useState(28);

  // Custom Plugin form
  const [plugId, setPlugId] = useState('');
  const [plugName, setPlugName] = useState('');
  const [plugDisc, setPlugDisc] = useState('Biomedical Engineering');
  const [plugCat, setPlugCat] = useState('biomedical_device');

  // Custom Discipline form
  const [discId, setDiscId] = useState('');
  const [discName, setDiscName] = useState('');
  const [discKeywords, setDiscKeywords] = useState('implant, prosthetic, titanium lattice');

  // Research Network Config form
  const [netCfg, setNetCfg] = useState<ResearchNetworkConfig | null>(null);
  const [restoreJson, setRestoreJson] = useState('');

  const standardsQuery = useQuery({ queryKey: ['standards-catalog'], queryFn: api.listStandards });
  const pluginsQuery = useQuery({ queryKey: ['plugins-registry'], queryFn: api.listPlugins });
  const disciplinesQuery = useQuery({ queryKey: ['disciplines-registry'], queryFn: api.listDisciplines });
  const researchSettingsQuery = useQuery({ queryKey: ['research-settings'], queryFn: api.getResearchSettings });
  const researchAnalyticsQuery = useQuery({ queryKey: ['research-analytics'], queryFn: api.getResearchAnalytics });

  const adminQuery = useQuery({
    queryKey: ['admin-overview'],
    queryFn: api.adminOverview,
    enabled: currentUser?.role === 'admin' || currentUser?.role === 'principal_engineer',
  });

  useEffect(() => {
    if (researchSettingsQuery.data && !netCfg) {
      setNetCfg(researchSettingsQuery.data);
    }
  }, [researchSettingsQuery.data, netCfg]);

  const canConfigure = currentUser?.role === 'admin' || currentUser?.role === 'principal_engineer';
  const canEditMaterials = Boolean(
    currentUser && ['admin', 'principal_engineer', 'mechanical_engineer'].includes(currentUser.role)
  );

  const handleRoleChange = async (userId: string, role: UserRole) => {
    await api.updateUserRole(userId, role);
    queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
  };

  const handleTogglePlugin = async (pluginId: string, active: boolean) => {
    setErrorMsg(null);
    try {
      await api.togglePlugin(pluginId, active);
      queryClient.invalidateQueries({ queryKey: ['plugins-registry'] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to toggle plugin.');
    }
  };

  const handleCreatePlugin = async () => {
    if (!plugId.trim() || !plugName.trim()) return;
    setErrorMsg(null);
    try {
      await api.registerPlugin({
        plugin_id: plugId.trim(),
        name: plugName.trim(),
        discipline: plugDisc,
        supported_categories: [plugCat.trim()],
        capabilities: ['Parametric Modeling', 'Deterministic Sizing'],
      });
      setPlugId('');
      setPlugName('');
      setStatusMsg('Registered new engineering plugin dynamically.');
      queryClient.invalidateQueries({ queryKey: ['plugins-registry'] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Plugin registration failed.');
    }
  };

  const handleCreateDiscipline = async () => {
    if (!discId.trim() || !discName.trim()) return;
    setErrorMsg(null);
    try {
      await api.registerCustomDiscipline({
        id: discId.trim(),
        name: discName.trim(),
        cluster: 'custom',
        keywords: discKeywords.split(',').map((k) => k.trim()).filter(Boolean),
        dependencies: ['structural'],
      });
      setDiscId('');
      setDiscName('');
      setStatusMsg('Registered custom engineering discipline.');
      queryClient.invalidateQueries({ queryKey: ['disciplines-registry'] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Discipline registration failed.');
    }
  };

  const handleCreateMaterial = async () => {
    if (!matName.trim()) return;
    setErrorMsg(null);
    try {
      await api.registerCustomMaterial({
        name: matName.trim(),
        standard: matStd,
        category: matFamily,
        youngs_modulus_mpa: matE,
        poissons_ratio: 0.3,
        yield_strength_mpa: matYield,
        ultimate_strength_mpa: Math.round(matYield * 1.2),
        endurance_limit_mpa: Math.round(matYield * 0.42),
        density_kg_m3: matDensity,
        thermal_conductivity_w_mk: 18,
        thermal_expansion_1e6_k: 8.5,
        cost_per_kg_usd: matCost,
      });
      setMatName('');
      setStatusMsg('Registered custom material specification in SQLite library.');
      queryClient.invalidateQueries({ queryKey: ['materials'] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Material registration failed.');
    }
  };

  const handleSaveResearchConfig = async () => {
    if (!netCfg) return;
    setErrorMsg(null);
    try {
      const updated = await api.updateResearchSettings(netCfg);
      setNetCfg(updated);
      setStatusMsg('Updated Internet Intelligence network limits & intensity defaults.');
      queryClient.invalidateQueries({ queryKey: ['research-settings'] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save network config.');
    }
  };

  const handleExportBackup = async () => {
    setErrorMsg(null);
    try {
      const bkp = await api.createBackup();
      const blob = new Blob([JSON.stringify(bkp.snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kinetix_backup_${bkp.backupId}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg(`Exported database backup snapshot (${bkp.backupId}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Backup export failed.');
    }
  };

  const handleRestoreBackup = async () => {
    if (!restoreJson.trim()) return;
    setErrorMsg(null);
    try {
      const parsed = JSON.parse(restoreJson);
      const res = await api.restoreBackup(parsed);
      setRestoreJson('');
      setStatusMsg(`Restored ${res.restoredProjects} project(s) non-destructively.`);
      queryClient.invalidateQueries({ queryKey: ['projects'] });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Backup restore failed.');
    }
  };

  return (
    <div className="space-y-6">
      {statusMsg && <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded p-3">{statusMsg}</div>}
      {errorMsg && <div className="text-xs text-red-800 bg-red-50 border border-red-200 rounded p-3">{errorMsg}</div>}

      {mode === 'plugins' ? (
        <>
          {/* Universal Engineering Plugin Ecosystem */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-sky-600" />
                <h2 className="text-base font-semibold text-slate-900">
                  Universal Engineering Plugin Ecosystem ({pluginsQuery.data?.length ?? 0})
                </h2>
              </div>
              <ProvenanceTag provenance="standards_assessment" />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {(pluginsQuery.data ?? []).map((p) => (
                <div key={p.plugin_id} className="border border-slate-200 rounded p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{p.name}</span>
                    <button
                      type="button"
                      disabled={!canConfigure}
                      onClick={() => handleTogglePlugin(p.plugin_id, !p.active)}
                      className={`font-mono text-[11px] px-2 py-0.5 rounded border ${
                        p.active
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          : 'border-slate-300 bg-slate-100 text-slate-500'
                      }`}
                    >
                      {p.active ? 'active' : 'disabled'}
                    </button>
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    {p.plugin_id} · v{p.version} · {p.discipline}
                  </div>
                  <div className="text-[11px] text-slate-700">
                    Categories: {p.supported_categories.join(', ')}
                  </div>
                  {p.limitations && <div className="text-[11px] text-amber-700">{p.limitations}</div>}
                </div>
              ))}
            </div>

            {canConfigure && (
              <div className="pt-3 border-t border-slate-200 grid grid-cols-1 md:grid-cols-5 gap-2 text-xs items-end">
                <input
                  value={plugId}
                  onChange={(e) => setPlugId(e.target.value)}
                  placeholder="plugin-id (e.g. bio-implant)"
                  className="px-2.5 py-1.5 border border-slate-300 rounded font-mono"
                />
                <input
                  value={plugName}
                  onChange={(e) => setPlugName(e.target.value)}
                  placeholder="Plugin Name"
                  className="px-2.5 py-1.5 border border-slate-300 rounded"
                />
                <input
                  value={plugDisc}
                  onChange={(e) => setPlugDisc(e.target.value)}
                  placeholder="Discipline"
                  className="px-2.5 py-1.5 border border-slate-300 rounded"
                />
                <input
                  value={plugCat}
                  onChange={(e) => setPlugCat(e.target.value)}
                  placeholder="Category ID"
                  className="px-2.5 py-1.5 border border-slate-300 rounded font-mono"
                />
                <button
                  type="button"
                  onClick={handleCreatePlugin}
                  className="inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-slate-900 text-white rounded font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Register Plugin</span>
                </button>
              </div>
            )}
          </div>

          {/* Dynamic Engineering Discipline Ontology */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-sky-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Registered Engineering Disciplines ({disciplinesQuery.data?.length ?? 0})
              </h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
              {(disciplinesQuery.data ?? []).map((d) => (
                <div key={d.id} className="border border-slate-200 rounded p-2.5">
                  <div className="font-semibold text-slate-900">{d.name}</div>
                  <div className="font-mono text-[10px] text-slate-500">{d.cluster.replace(/_/g, ' ')}</div>
                </div>
              ))}
            </div>

            {canConfigure && (
              <div className="pt-3 border-t border-slate-200 grid grid-cols-1 md:grid-cols-4 gap-2 text-xs">
                <input
                  value={discId}
                  onChange={(e) => setDiscId(e.target.value)}
                  placeholder="discipline_id"
                  className="px-2.5 py-1.5 border border-slate-300 rounded font-mono"
                />
                <input
                  value={discName}
                  onChange={(e) => setDiscName(e.target.value)}
                  placeholder="Discipline Name"
                  className="px-2.5 py-1.5 border border-slate-300 rounded"
                />
                <input
                  value={discKeywords}
                  onChange={(e) => setDiscKeywords(e.target.value)}
                  placeholder="Comma-separated keywords"
                  className="px-2.5 py-1.5 border border-slate-300 rounded"
                />
                <button
                  type="button"
                  onClick={handleCreateDiscipline}
                  className="inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-slate-900 text-white rounded font-medium"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Discipline</span>
                </button>
              </div>
            )}
          </div>

          {/* Custom Material Creator (All 13 Material Families) */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Register Custom Material Specification (Metals, Polymers, Ceramics, Composites, Timber, Concrete, Electronic)
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2 text-xs items-end">
              <label className="block col-span-2">
                <span className="text-[11px] text-slate-600">Material Name</span>
                <input value={matName} onChange={(e) => setMatName(e.target.value)} placeholder="Carbon/Epoxy Quasi-Iso" className="mt-1 w-full px-2.5 py-1.5 border border-slate-300 rounded" />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-600">Family</span>
                <select value={matFamily} onChange={(e) => setMatFamily(e.target.value as MaterialFamily)} className="mt-1 w-full px-2 py-1.5 border border-slate-300 rounded bg-white">
                  <option value="steel">steel</option>
                  <option value="aluminum">aluminum</option>
                  <option value="titanium">titanium</option>
                  <option value="stainless">stainless</option>
                  <option value="cast_iron">cast_iron</option>
                  <option value="polymer">polymer</option>
                  <option value="ceramic">ceramic</option>
                  <option value="composite">composite</option>
                  <option value="elastomer">elastomer</option>
                  <option value="timber">timber</option>
                  <option value="concrete">concrete</option>
                  <option value="glass">glass</option>
                  <option value="electronic">electronic</option>
                </select>
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-600">E (MPa)</span>
                <input type="number" value={matE} onChange={(e) => setMatE(Number(e.target.value))} className="mt-1 w-full px-2 py-1.5 border border-slate-300 rounded font-mono" />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-600">Yield (MPa)</span>
                <input type="number" value={matYield} onChange={(e) => setMatYield(Number(e.target.value))} className="mt-1 w-full px-2 py-1.5 border border-slate-300 rounded font-mono" />
              </label>
              <label className="block">
                <span className="text-[11px] text-slate-600">Density (kg/m3)</span>
                <input type="number" value={matDensity} onChange={(e) => setMatDensity(Number(e.target.value))} className="mt-1 w-full px-2 py-1.5 border border-slate-300 rounded font-mono" />
              </label>
              <button
                type="button"
                disabled={!canEditMaterials || !matName.trim()}
                onClick={handleCreateMaterial}
                className="px-3 py-1.5 bg-slate-900 disabled:opacity-45 text-white rounded font-medium"
              >
                Save Material
              </button>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
              <input value={matStd} onChange={(e) => setMatStd(e.target.value)} placeholder="Standard / Datasheet Ref" className="px-2.5 py-1.5 border border-slate-300 rounded" />
              <input type="number" value={matCost} onChange={(e) => setMatCost(Number(e.target.value))} placeholder="Cost $/kg" className="px-2.5 py-1.5 border border-slate-300 rounded font-mono" />
            </div>
          </div>

          {/* Standards Reference Catalog */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Engineering Standards &amp; Codes Repository</h2>
                <p className="text-xs text-slate-500">Authoritative design limits enforced across calculation, CAD, BIM, and simulation services.</p>
              </div>
              <ProvenanceTag provenance="standards_assessment" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-4">Standard Code</th>
                    <th className="py-2.5 px-4">Title</th>
                    <th className="py-2.5 px-4">Domain</th>
                    <th className="py-2.5 px-4">Key Compliance Limits</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {(standardsQuery.data ?? []).map((st) => (
                    <tr key={st.code}>
                      <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">{st.code}</td>
                      <td className="py-2.5 px-4 text-slate-800">{st.title}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-500">{st.domain}</td>
                      <td className="py-2.5 px-4 text-slate-700">{st.key_limits}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* Internet Intelligence Network Management & Telemetry */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-sky-600" />
                <h2 className="text-base font-semibold text-slate-900">
                  Internet Intelligence Network Policy &amp; Knowledge Health
                </h2>
              </div>
              {researchAnalyticsQuery.data && (
                <div className="font-mono text-xs text-slate-600 tabular-nums">
                  KB Docs: {researchAnalyticsQuery.data.knowledge_documents_count} · Cached URLs: {researchAnalyticsQuery.data.cached_urls_count} · Reports: {researchAnalyticsQuery.data.research_reports_count} · Cache Hits: {researchAnalyticsQuery.data.cache_hits}
                </div>
              )}
            </div>

            {netCfg && (
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3 text-xs items-end">
                <label className="block">
                  <span className="text-[11px] text-slate-600">Default Intensity</span>
                  <select
                    value={netCfg.intensity}
                    onChange={(e) => setNetCfg({ ...netCfg, intensity: e.target.value as ResearchIntensity })}
                    className="mt-1 w-full px-2 py-1.5 border border-slate-300 rounded bg-white"
                  >
                    <option value="standard">standard</option>
                    <option value="deep">deep</option>
                    <option value="extensive">extensive</option>
                    <option value="maximum">maximum</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-[11px] text-slate-600">Max Concurrency</span>
                  <input
                    type="number"
                    value={netCfg.max_concurrent_requests}
                    onChange={(e) => setNetCfg({ ...netCfg, max_concurrent_requests: Number(e.target.value) })}
                    className="mt-1 w-full px-2 py-1.5 border border-slate-300 rounded font-mono"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-slate-600">Run Cap (MB)</span>
                  <input
                    type="number"
                    value={netCfg.max_download_mb_per_run}
                    onChange={(e) => setNetCfg({ ...netCfg, max_download_mb_per_run: Number(e.target.value) })}
                    className="mt-1 w-full px-2 py-1.5 border border-slate-300 rounded font-mono"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-slate-600">File Cap (MB)</span>
                  <input
                    type="number"
                    step="0.5"
                    value={netCfg.max_single_file_mb}
                    onChange={(e) => setNetCfg({ ...netCfg, max_single_file_mb: Number(e.target.value) })}
                    className="mt-1 w-full px-2 py-1.5 border border-slate-300 rounded font-mono"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-slate-600">Timeout (ms)</span>
                  <input
                    type="number"
                    step="500"
                    value={netCfg.request_timeout_ms}
                    onChange={(e) => setNetCfg({ ...netCfg, request_timeout_ms: Number(e.target.value) })}
                    className="mt-1 w-full px-2 py-1.5 border border-slate-300 rounded font-mono"
                  />
                </label>
                <label className="flex items-center gap-1.5 pb-1.5">
                  <input
                    type="checkbox"
                    checked={netCfg.respect_robots_txt}
                    onChange={(e) => setNetCfg({ ...netCfg, respect_robots_txt: e.target.checked })}
                    className="accent-sky-600"
                  />
                  <span>Respect robots.txt</span>
                </label>
                <button
                  type="button"
                  disabled={!canEditMaterials}
                  onClick={handleSaveResearchConfig}
                  className="px-3 py-1.5 bg-slate-900 disabled:opacity-45 text-white rounded font-medium"
                >
                  Save Policy
                </button>
              </div>
            )}
          </div>

          {/* RBAC User Management, Backup/Restore & System Audit */}
          {canConfigure ? (
            <>
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Database className="w-4 h-4 text-sky-600" />
                    <h3 className="text-sm font-semibold text-slate-900">SQLite Workspace Backup &amp; Non-Destructive Restore</h3>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportBackup}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white hover:bg-slate-50 rounded text-xs font-medium"
                  >
                    <Download className="w-3.5 h-3.5 text-sky-600" />
                    <span>Export Full DB Snapshot</span>
                  </button>
                </div>
                {currentUser?.role === 'admin' && (
                  <div className="flex gap-2">
                    <input
                      value={restoreJson}
                      onChange={(e) => setRestoreJson(e.target.value)}
                      placeholder="Paste backup snapshot JSON to restore missing projects/revisions..."
                      className="flex-1 px-3 py-1.5 border border-slate-300 rounded text-xs font-mono"
                    />
                    <button
                      type="button"
                      onClick={handleRestoreBackup}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white rounded text-xs font-medium"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Restore Snapshot</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">User &amp; Role Management (RBAC)</h3>
                    <span className="font-mono text-xs text-slate-500">
                      Projects: {adminQuery.data?.stats.projectCount ?? 0} · Revisions: {adminQuery.data?.stats.revisionCount ?? 0}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <th className="py-2 px-3">Engineer</th>
                          <th className="py-2 px-3">Email</th>
                          <th className="py-2 px-3">Role</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {(adminQuery.data?.users ?? []).map((u) => (
                          <tr key={u.id}>
                            <td className="py-2 px-3 font-medium text-slate-900">{u.name}</td>
                            <td className="py-2 px-3 font-mono text-slate-600">{u.email}</td>
                            <td className="py-2 px-3">
                              <select
                                value={u.role}
                                disabled={currentUser?.role !== 'admin' || u.id === currentUser.id}
                                onChange={(e) => handleRoleChange(u.id, e.target.value as UserRole)}
                                className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                              >
                                <option value="admin">admin</option>
                                <option value="principal_engineer">principal_engineer</option>
                                <option value="mechanical_engineer">mechanical_engineer</option>
                                <option value="reviewer">reviewer</option>
                                <option value="viewer">viewer</option>
                              </select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900">Global Platform Audit Trail</h3>
                  <div className="space-y-2 max-h-80 overflow-y-auto">
                    {(adminQuery.data?.recentAudit ?? []).map((a) => (
                      <div key={a.id} className="border border-slate-200 rounded p-2.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-medium text-slate-900">{a.action}</span>
                          <span className="font-mono text-[11px] text-slate-500">{new Date(a.created_at).toLocaleString()}</span>
                        </div>
                        <div className="text-[11px] text-slate-600 font-mono">{a.user_email}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="bg-white border border-slate-200 rounded-lg p-5 text-xs text-slate-600">
              Sign in with an <span className="font-mono font-medium text-slate-900">admin</span> or{' '}
              <span className="font-mono font-medium text-slate-900">principal_engineer</span> account to manage user roles, run database backups, and view global audit logs.
            </div>
          )}
        </>
      )}
    </div>
  );
}
