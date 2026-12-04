import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  ExternalLink,
  Globe,
  Play,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../lib/api';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import type {
  ClaimClassification,
  InternetResearchReport,
  ResearchIntensity,
  ResearchSourceRecord,
} from '../types/engineering';
import { ProvenanceTag } from './ProvenanceBadge';

interface InternetResearchPanelProps {
  projectId: string;
  defaultTopic: string;
  latestResearch: InternetResearchReport | null;
  history: InternetResearchReport[];
  canEdit: boolean;
}

const CLAIM_LABELS: Record<ClaimClassification, { label: string; cls: string }> = {
  verified_standard: { label: 'Verified Standard', cls: 'text-emerald-700' },
  manufacturer_claim: { label: 'Manufacturer Claim', cls: 'text-sky-700' },
  peer_reviewed_research: { label: 'Peer-Reviewed Research', cls: 'text-indigo-700' },
  technical_reference: { label: 'Technical Reference', cls: 'text-slate-700' },
  unverified_web_finding: { label: 'Unverified Web Finding', cls: 'text-amber-700' },
};

export function InternetResearchPanel({
  projectId,
  defaultTopic,
  latestResearch,
  history,
  canEdit,
}: InternetResearchPanelProps) {
  const queryClient = useQueryClient();
  const currentUser = useWorkspaceStore((s) => s.currentUser);
  const setAuthModalOpen = useWorkspaceStore((s) => s.setAuthModalOpen);

  const [intensity, setIntensity] = useState<ResearchIntensity>(latestResearch?.intensity ?? 'deep');
  const [customTopic, setCustomTopic] = useState('');
  const [running, setRunning] = useState(false);
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [agentFilter, setAgentFilter] = useState<string>('all');

  const [kbQuery, setKbQuery] = useState('');
  const [kbResults, setKbResults] = useState<Array<ResearchSourceRecord & { relevance_score: number; project_id: string | null }>>([]);
  const [kbSearching, setKbSearching] = useState(false);

  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const activeReport =
    history.find((h) => h.id === selectedReportId) ?? latestResearch ?? history[0] ?? null;

  const handleRunResearch = async () => {
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }
    setError(null);
    setRunning(true);
    try {
      const report = await api.runProjectResearch(projectId, intensity, customTopic.trim() || defaultTopic);
      setSelectedReportId(report.id);
      await queryClient.invalidateQueries({ queryKey: ['project', projectId] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Internet research run failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleApplySuggestion = async (s: InternetResearchReport['extracted_parameter_suggestions'][number]) => {
    if (!currentUser) {
      setAuthModalOpen(true);
      return;
    }
    setError(null);
    setApplyingKey(s.key + s.source_url);
    try {
      await api.applyResearchParameter(projectId, s);
      await queryClient.invalidateQueries({ queryKey: ['project', projectId] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply parameter.');
    } finally {
      setApplyingKey(null);
    }
  };

  const handleKbSearch = async () => {
    if (!kbQuery.trim()) return;
    setKbSearching(true);
    try {
      const res = await api.searchKnowledge(kbQuery.trim());
      setKbResults(res.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Knowledge search failed.');
    } finally {
      setKbSearching(false);
    }
  };

  const filteredSources = (activeReport?.sources ?? []).filter((s) =>
    agentFilter === 'all' ? true : s.agent === agentFilter
  );

  return (
    <div className="space-y-6">
      {/* Control Header */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-3xl">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-sky-600" />
                <h2 className="text-base font-semibold text-slate-900">
                  Autonomous Internet Intelligence &amp; Multi-Agent Engineering Research
                </h2>
              </div>
              <ProvenanceTag provenance="web_research" />
            </div>
            <p className="text-xs text-slate-600">
              Executes 7 specialized parallel research agents across live scholarly, NASA/NIST, standards, CAD, and grounded manufacturer sources with SSRF safety, robots.txt respect, SQLite caching, and conflict verification.
            </p>
          </div>

          {history.length > 1 && (
            <select
              value={activeReport?.id ?? ''}
              onChange={(e) => setSelectedReportId(e.target.value)}
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white font-mono"
            >
              {history.map((h) => (
                <option key={h.id} value={h.id}>
                  {new Date(h.executed_at).toLocaleString()} · {h.intensity} ({h.sources.length} sources)
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_220px_auto] gap-3 items-end">
          <label className="block text-xs">
            <span className="font-medium text-slate-700">Research Query Topic (Defaults to Project Specification)</span>
            <input
              type="text"
              value={customTopic}
              onChange={(e) => setCustomTopic(e.target.value)}
              placeholder={defaultTopic.slice(0, 110)}
              className="mt-1 w-full px-3 py-2 border border-slate-300 rounded text-xs"
            />
          </label>

          <label className="block text-xs">
            <span className="font-medium text-slate-700">Internet Research Intensity</span>
            <select
              value={intensity}
              onChange={(e) => setIntensity(e.target.value as ResearchIntensity)}
              className="mt-1 w-full px-3 py-2 border border-slate-300 rounded bg-white text-xs"
            >
              <option value="standard">Standard (Fast, 5 MB cap)</option>
              <option value="deep">Deep (Multi-provider + Grounding, 15 MB)</option>
              <option value="extensive">Extensive (+ Direct Extraction, 35 MB)</option>
              <option value="maximum">Maximum Available (All Providers, 75 MB)</option>
            </select>
          </label>

          <button
            type="button"
            onClick={handleRunResearch}
            disabled={running}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-medium rounded"
          >
            <Play className="w-3.5 h-3.5" />
            <span>{running ? 'Running 7 Research Agents...' : 'Run Multi-Agent Research'}</span>
          </button>
        </div>

        {error && (
          <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2.5">{error}</div>
        )}
      </div>

      {/* Active Research Report */}
      {activeReport ? (
        <>
          {/* Telemetry & Honest Limitations */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs">
              <div>
                <div className="text-[11px] text-slate-500">Retrieved Sources</div>
                <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
                  {activeReport.sources.length}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Network Requests</div>
                <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
                  {activeReport.network_stats.requests_succeeded} / {activeReport.network_stats.requests_total}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Cache Hits</div>
                <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
                  {activeReport.network_stats.cache_hits}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Downloaded Volume</div>
                <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
                  {(activeReport.network_stats.bytes_downloaded / 1024).toFixed(1)} KB
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Execution Time</div>
                <div className="font-mono text-base font-semibold tabular-nums text-slate-900">
                  {(activeReport.duration_ms / 1000).toFixed(2)} s
                </div>
              </div>
            </div>

            <div className="text-[11px] text-slate-600 pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Providers Used:</strong>{' '}
                {activeReport.network_stats.providers_used.length > 0
                  ? activeReport.network_stats.providers_used.join(' · ')
                  : 'None reachable'}
              </span>
              <span className="font-mono text-slate-500">
                Intensity: {activeReport.intensity.toUpperCase()} · {new Date(activeReport.executed_at).toLocaleString()}
              </span>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded p-3 text-xs text-slate-700 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
              <span>{activeReport.limitations_notice}</span>
            </div>
          </div>

          {/* 7 Specialized Research Agents */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Specialized Parallel Research Agents (7 Agents)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {activeReport.agents.map((ag) => (
                <div key={ag.agent} className="border border-slate-200 rounded p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{ag.label}</span>
                    <span
                      className={`font-mono text-[11px] ${
                        ag.status === 'completed'
                          ? 'text-emerald-700'
                          : ag.status === 'degraded'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                      }`}
                    >
                      {ag.sources_found} src · {ag.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono truncate">{ag.queries_executed[0]}</div>
                  <ul className="space-y-1 text-[11px] text-slate-700 pt-1">
                    {ag.key_findings.length > 0 ? (
                      ag.key_findings.map((f, i) => <li key={i}>• {f}</li>)
                    ) : (
                      <li className="text-slate-400">No external findings recorded for this agent.</li>
                    )}
                  </ul>
                </div>
              ))}
            </div>
          </div>

          {/* Verification Conflicts */}
          {activeReport.conflicts.length > 0 && (
            <div className="bg-white border border-amber-300 rounded-lg p-5 space-y-3">
              <div className="flex items-center gap-2 text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <h3 className="text-sm font-semibold">
                  Verification Agent Conflict &amp; Divergence Register ({activeReport.conflicts.length})
                </h3>
              </div>
              <div className="space-y-2">
                {activeReport.conflicts.map((c) => (
                  <div key={c.id} className="border border-amber-200 bg-amber-50/50 rounded p-3 text-xs space-y-1">
                    <div className="font-semibold text-slate-900">
                      Topic: {c.topic} <span className="font-mono text-[11px] text-amber-700">[{c.severity}]</span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <strong>{c.source_a}:</strong> {c.claim_a}
                      </div>
                      <div>
                        <strong>{c.source_b}:</strong> {c.claim_b}
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-600">{c.resolution_note}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Extracted Parameter Suggestions (Human-Confirmed Application) */}
          {activeReport.extracted_parameter_suggestions.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Extracted External Parameter Hints (Engineer Confirmation Required)
              </h3>
              <div className="divide-y divide-slate-200 border border-slate-200 rounded">
                {activeReport.extracted_parameter_suggestions.map((s, idx) => (
                  <div key={idx} className="p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-medium text-slate-900">
                        {s.label}: <span className="font-mono text-sky-700">{s.value} {s.unit}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        Classification: {s.claim_type.replace(/_/g, ' ')} · Source: {s.source_url}
                      </div>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        disabled={applyingKey === s.key + s.source_url}
                        onClick={() => handleApplySuggestion(s)}
                        className="px-3 py-1.5 bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white rounded text-[11px] font-medium"
                      >
                        {applyingKey === s.key + s.source_url ? 'Applying...' : 'Apply & Recalculate'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Manufacturer Specification Comparisons */}
          {activeReport.manufacturer_comparisons.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="p-4 border-b border-slate-200">
                <h3 className="text-sm font-semibold text-slate-900">Manufacturer Specification Comparison</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <th className="py-2 px-4">Manufacturer / Vendor</th>
                      <th className="py-2 px-4">Extracted Specification</th>
                      <th className="py-2 px-4">Confidence</th>
                      <th className="py-2 px-4">Source URL</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {activeReport.manufacturer_comparisons.flatMap((g) =>
                      g.entries.map((entry, idx) => (
                        <tr key={idx}>
                          <td className="py-2.5 px-4 font-medium text-slate-900">{entry.manufacturer}</td>
                          <td className="py-2.5 px-4 text-slate-700">{entry.spec}</td>
                          <td className="py-2.5 px-4 font-mono text-slate-600">{entry.confidence}</td>
                          <td className="py-2.5 px-4">
                            <a
                              href={entry.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-sky-700 hover:underline font-mono text-[11px]"
                            >
                              <span>Open</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Evidence-Based Source Cards */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Evidence-Based Retrieved Sources ({filteredSources.length})
              </h3>
              <select
                value={agentFilter}
                onChange={(e) => setAgentFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
              >
                <option value="all">All Research Agents</option>
                <option value="engineering_research">A. Engineering Research</option>
                <option value="standards_research">B. Standards Research</option>
                <option value="component_research">C. Component Research</option>
                <option value="materials_research">D. Materials Research</option>
                <option value="cad_research">E. CAD Research</option>
                <option value="simulation_research">F. Simulation Research</option>
              </select>
            </div>

            {filteredSources.length === 0 ? (
              <div className="text-xs text-slate-500 py-4">
                No external web sources returned for this filter.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredSources.map((src) => {
                  const claimMeta = CLAIM_LABELS[src.claim_classification];
                  return (
                    <div key={src.id} className="border border-slate-200 rounded p-4 text-xs space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-slate-900">{src.title}</div>
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                            {src.publisher_or_manufacturer} · Provider: {src.provider} · Pub: {src.publication_date} · Accessed: {src.access_date} · v{src.version} {src.cached ? '(Cached)' : ''}
                          </div>
                        </div>
                        <div className="text-right font-mono text-[11px] space-y-0.5">
                          <div className={`font-semibold ${claimMeta.cls}`}>{claimMeta.label}</div>
                          <div className="text-slate-500">Confidence: {src.confidence_level.toUpperCase()}</div>
                          <ProvenanceTag provenance="web_research" />
                        </div>
                      </div>

                      <p className="text-slate-700 leading-relaxed">{src.summary}</p>

                      {src.applicable_standard && (
                        <div className="text-[11px] font-mono text-emerald-700 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            Referenced Standard: {src.applicable_standard}{' '}
                            {src.standard_edition ? `(Edition: ${src.standard_edition})` : ''}
                          </span>
                        </div>
                      )}

                      {src.extracted_specs.length > 0 && (
                        <div className="bg-slate-50 border border-slate-200 rounded p-2.5 space-y-1">
                          <div className="text-[11px] font-semibold text-slate-800">Extracted Specifications:</div>
                          <ul className="space-y-0.5 text-[11px] text-slate-700 font-mono">
                            {src.extracted_specs.map((sp, i) => (
                              <li key={i}>• {sp}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {src.extracted_equations.length > 0 && (
                        <div className="bg-slate-50 border border-slate-200 rounded p-2.5 space-y-1">
                          <div className="text-[11px] font-semibold text-slate-800">Extracted Equations:</div>
                          <ul className="space-y-0.5 text-[11px] text-slate-700 font-mono">
                            {src.extracted_equations.map((eq, i) => (
                              <li key={i}>{eq}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {src.extracted_tables.length > 0 && (
                        <div className="overflow-x-auto border border-slate-200 rounded">
                          <table className="w-full text-left border-collapse text-[11px]">
                            <tbody>
                              {src.extracted_tables[0].rows.map((row, ri) => (
                                <tr key={ri} className={ri === 0 ? 'bg-slate-100 font-semibold' : 'border-t border-slate-200'}>
                                  {row.map((cell, ci) => (
                                    <td key={ci} className="px-2 py-1">{cell}</td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {src.conflicting_notes && (
                        <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                          <strong>Conflict Alert:</strong> {src.conflicting_notes}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
                        <span>Limitations: {src.assumptions_and_limitations}</span>
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-sky-700 hover:underline font-mono shrink-0"
                        >
                          <span>{src.url.slice(0, 60)}{src.url.length > 60 ? '...' : ''}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-xs text-slate-600 space-y-2">
          <p className="font-medium text-slate-800">No internet research report has been executed for this project yet.</p>
          <p>Select an intensity tier above and click Run Multi-Agent Research to gather live standards, material properties, component catalogues, and academic references.</p>
        </div>
      )}

      {/* Cross-Project Persistent Knowledge Repository Search */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-sky-600" />
          <h3 className="text-sm font-semibold text-slate-900">
            Persistent Engineering Knowledge Repository (TF-IDF Semantic Search)
          </h3>
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={kbQuery}
            onChange={(e) => setKbQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleKbSearch()}
            placeholder="Search accumulated standards, materials, bearing data, equations across all projects..."
            className="flex-1 px-3 py-2 border border-slate-300 rounded text-xs"
          />
          <button
            type="button"
            onClick={handleKbSearch}
            disabled={kbSearching}
            className="inline-flex items-center gap-1.5 px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 rounded text-xs font-medium"
          >
            <Search className="w-3.5 h-3.5" />
            <span>{kbSearching ? 'Searching...' : 'Search Knowledge Base'}</span>
          </button>
        </div>

        {kbResults.length > 0 && (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded">
            {kbResults.map((r) => (
              <div key={r.id} className="p-3 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{r.title}</span>
                  <span className="font-mono text-[11px] text-sky-700">Score: {r.relevance_score}</span>
                </div>
                <div className="text-[11px] text-slate-500 font-mono">
                  {r.publisher_or_manufacturer} · {r.claim_classification.replace(/_/g, ' ')}
                </div>
                <p className="text-slate-700">{r.summary}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
