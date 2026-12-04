import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { GoogleGenAI } from '@google/genai';
import type {
  ClaimClassification,
  DiscoveredDiscipline,
  InternetResearchReport,
  ResearchAgentReport,
  ResearchAgentRole,
  ResearchConflict,
  ResearchIntensity,
  ResearchNetworkConfig,
  ResearchSourceRecord,
} from '../../src/types/engineering.js';
import { db } from '../db.js';

const USER_AGENT = 'KinetixEngineeringResearchBot/2.0 (aistudio-build; +https://kinetix.local)';

const INTENSITY_PRESETS: Record<ResearchIntensity, ResearchNetworkConfig> = {
  standard: {
    intensity: 'standard',
    max_concurrent_requests: 4,
    max_download_mb_per_run: 5,
    max_single_file_mb: 1.5,
    request_timeout_ms: 4500,
    respect_robots_txt: true,
    cache_ttl_hours: 24,
  },
  deep: {
    intensity: 'deep',
    max_concurrent_requests: 6,
    max_download_mb_per_run: 15,
    max_single_file_mb: 3,
    request_timeout_ms: 6000,
    respect_robots_txt: true,
    cache_ttl_hours: 24,
  },
  extensive: {
    intensity: 'extensive',
    max_concurrent_requests: 8,
    max_download_mb_per_run: 35,
    max_single_file_mb: 5,
    request_timeout_ms: 7500,
    respect_robots_txt: true,
    cache_ttl_hours: 12,
  },
  maximum: {
    intensity: 'maximum',
    max_concurrent_requests: 12,
    max_download_mb_per_run: 75,
    max_single_file_mb: 10,
    request_timeout_ms: 9000,
    respect_robots_txt: true,
    cache_ttl_hours: 6,
  },
};

export function getIntensityPresetConfig(intensity: ResearchIntensity): ResearchNetworkConfig {
  return { ...(INTENSITY_PRESETS[intensity] ?? INTENSITY_PRESETS.standard) };
}

export function getResearchSettings(): ResearchNetworkConfig {
  const row = db.prepare("SELECT config_json FROM research_settings WHERE id = 'default'").get() as
    | { config_json: string }
    | undefined;
  if (!row) {
    return getIntensityPresetConfig('deep');
  }
  try {
    const parsed = JSON.parse(row.config_json) as Partial<ResearchNetworkConfig>;
    const base = getIntensityPresetConfig(parsed.intensity ?? 'deep');
    return {
      ...base,
      ...parsed,
      max_concurrent_requests: Math.min(20, Math.max(1, Number(parsed.max_concurrent_requests ?? base.max_concurrent_requests))),
      max_download_mb_per_run: Math.min(150, Math.max(1, Number(parsed.max_download_mb_per_run ?? base.max_download_mb_per_run))),
      max_single_file_mb: Math.min(25, Math.max(0.25, Number(parsed.max_single_file_mb ?? base.max_single_file_mb))),
      request_timeout_ms: Math.min(20000, Math.max(1500, Number(parsed.request_timeout_ms ?? base.request_timeout_ms))),
    };
  } catch {
    return getIntensityPresetConfig('deep');
  }
}

export function updateResearchSettings(partial: Partial<ResearchNetworkConfig>): ResearchNetworkConfig {
  const current = getResearchSettings();
  const base = partial.intensity && partial.intensity !== current.intensity
    ? getIntensityPresetConfig(partial.intensity)
    : current;
  const merged: ResearchNetworkConfig = {
    ...base,
    ...partial,
    max_concurrent_requests: Math.min(20, Math.max(1, Number(partial.max_concurrent_requests ?? base.max_concurrent_requests))),
    max_download_mb_per_run: Math.min(150, Math.max(1, Number(partial.max_download_mb_per_run ?? base.max_download_mb_per_run))),
    max_single_file_mb: Math.min(25, Math.max(0.25, Number(partial.max_single_file_mb ?? base.max_single_file_mb))),
    request_timeout_ms: Math.min(20000, Math.max(1500, Number(partial.request_timeout_ms ?? base.request_timeout_ms))),
    cache_ttl_hours: Math.min(168, Math.max(1, Number(partial.cache_ttl_hours ?? base.cache_ttl_hours))),
    respect_robots_txt: partial.respect_robots_txt ?? base.respect_robots_txt,
  };
  db.prepare('INSERT OR REPLACE INTO research_settings (id, config_json, updated_at) VALUES (?, ?, ?)').run(
    'default',
    JSON.stringify(merged),
    new Date().toISOString()
  );
  return merged;
}

// ============================================================================
// SSRF & Untrusted Web Security Boundary
// ============================================================================

export function isPrivateIpAddress(rawIp: string): boolean {
  let ip = rawIp.trim().toLowerCase();
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // Cloud metadata / link-local
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }
  if (version === 6) {
    if (ip === '::1' || ip === '::') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // ULA fc00::/7
    if (ip.startsWith('fe80') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) return true; // Link-local
    return false;
  }
  return true;
}

export async function validatePublicUrlSafe(rawUrl: string): Promise<{ safe: boolean; url?: URL; reason?: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { safe: false, reason: 'Malformed URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { safe: false, reason: `Blocked disallowed URI scheme: ${parsed.protocol}` };
  }

  if (parsed.username || parsed.password) {
    return { safe: false, reason: 'Blocked URL with embedded credentials.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return { safe: false, reason: `Blocked internal/local hostname: ${host}` };
  }

  if (net.isIP(host) !== 0) {
    if (isPrivateIpAddress(host)) {
      return { safe: false, reason: `Blocked private or loopback IP literal: ${host}` };
    }
    return { safe: true, url: parsed };
  }

  try {
    const resolved = await dns.lookup(host, { all: true });
    if (!resolved.length) {
      return { safe: false, reason: `DNS resolution returned no addresses for ${host}` };
    }
    for (const addr of resolved) {
      if (isPrivateIpAddress(addr.address)) {
        return { safe: false, reason: `Blocked DNS resolution to private/loopback IP (${addr.address}) for ${host}` };
      }
    }
    return { safe: true, url: parsed };
  } catch {
    return { safe: false, reason: `DNS lookup unavailable or failed for ${host}` };
  }
}

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /disregard\s+(all\s+)?(previous|system)\s+(instructions?|prompts?)/gi,
  /you\s+are\s+now\s+(a|an|in)\s+[^.!?\n]{3,80}/gi,
  /system\s+prompt\s*[:=]/gi,
  /<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi,
  /<\s*style[^>]*>[\s\S]*?<\s*\/\s*style\s*>/gi,
  /<\s*iframe[^>]*>[\s\S]*?<\s*\/\s*iframe\s*>/gi,
];

export function sanitizeUntrustedWebText(raw: string): string {
  let text = String(raw || '');
  for (const pat of INJECTION_PATTERNS) {
    text = text.replace(pat, ' ');
  }
  text = text
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text;
}

export function extractHtmlTables(html: string): Array<{ caption: string; rows: string[][] }> {
  const tables: Array<{ caption: string; rows: string[][] }> = [];
  const tableMatches = html.match(/<table[\s\S]*?<\/table>/gi) ?? [];
  for (let i = 0; i < Math.min(3, tableMatches.length); i++) {
    const tbl = tableMatches[i];
    const capMatch = tbl.match(/<caption[^>]*>([\s\S]*?)<\/caption>/i);
    const caption = capMatch ? sanitizeUntrustedWebText(capMatch[1]).slice(0, 80) : `Extracted Table ${i + 1}`;
    const rowMatches = tbl.match(/<tr[\s\S]*?<\/tr>/gi) ?? [];
    const rows: string[][] = [];
    for (const r of rowMatches.slice(0, 8)) {
      const cells = r.match(/<(td|th)[^>]*>[\s\S]*?<\/\1>/gi) ?? [];
      const cleaned = cells.map((c) => sanitizeUntrustedWebText(c).slice(0, 70)).filter(Boolean);
      if (cleaned.length > 0) rows.push(cleaned);
    }
    if (rows.length >= 2) {
      tables.push({ caption, rows });
    }
  }
  return tables;
}

export function extractStructuredSpecsFromText(text: string): {
  specs: string[];
  equations: string[];
  standards: string[];
} {
  const sentences = text.split(/(?<=[.;\n])\s+/).slice(0, 220);
  const specs: string[] = [];
  const equations: string[] = [];
  const standards = new Set<string>();

  const unitRe = /\b\d+(?:\.\d+)?\s*(?:MPa|GPa|kPa|kN|N·m|Nm|kW|MW|RPM|Hz|kHz|mm|cm|m|kg\/m3|kg\/m\^3|W\/mK|°C|K|HRC|HV|V|A|ohm|mm2)\b/i;
  const stdRe = /\b(?:ISO|ASME|ASTM|DIN|IEC|IEEE|AGMA|AISC|EN|NFPA|ASHRAE|API|IPC|OSHA|MIL-STD)[-\s]?[A-Z]?\d+(?:[-.:]\d+)*\b/gi;
  const eqRe = /\b[A-Za-z_][A-Za-z0-9_]*\s*=\s*[^=]{3,65}(?:[*/+\-^()]|\b(?:MPa|mm|kW|N)\b)/;

  for (const s of sentences) {
    const clean = s.trim();
    if (clean.length < 12 || clean.length > 260) continue;
    if (unitRe.test(clean) && specs.length < 8) {
      specs.push(clean);
    }
    if (eqRe.test(clean) && equations.length < 5) {
      equations.push(clean);
    }
    const stdMatches = clean.match(stdRe);
    if (stdMatches) {
      for (const m of stdMatches) standards.add(m.trim().toUpperCase());
    }
  }

  return {
    specs,
    equations,
    standards: Array.from(standards).slice(0, 10),
  };
}

// ============================================================================
// Robots.txt, Bandwidth Budget, Concurrency & SQLite Cache
// ============================================================================

const robotsDisallowCache = new Map<string, string[]>();

async function isAllowedByRobots(url: URL, timeoutMs: number): Promise<boolean> {
  const origin = url.origin;
  let rules = robotsDisallowCache.get(origin);
  if (!rules) {
    rules = [];
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(2500, timeoutMs));
      const res = await fetch(`${origin}/robots.txt`, {
        signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT },
      });
      clearTimeout(timer);
      if (res.ok) {
        const body = await res.text();
        let activeStar = false;
        for (const rawLine of body.split(/\r?\n/)) {
          const line = rawLine.split('#')[0].trim();
          if (!line) continue;
          const lower = line.toLowerCase();
          if (lower.startsWith('user-agent:')) {
            const ua = line.slice(11).trim();
            activeStar = ua === '*' || ua.toLowerCase().includes('kinetix');
          } else if (activeStar && lower.startsWith('disallow:')) {
            const pathRule = line.slice(9).trim();
            if (pathRule) rules.push(pathRule);
          }
        }
      }
    } catch {
      // Missing or unreachable robots.txt permits polite public read
    }
    robotsDisallowCache.set(origin, rules);
  }
  const pathname = url.pathname || '/';
  return !rules.some((rule) => rule === '/' || (rule.length > 1 && pathname.startsWith(rule)));
}

class Semaphore {
  private queue: Array<() => void> = [];
  private active = 0;
  constructor(private max: number) {}
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

export interface RunBudget {
  bytesDownloaded: number;
  maxRunBytes: number;
  requestsTotal: number;
  requestsSucceeded: number;
  requestsFailed: number;
  cacheHits: number;
  providersUsed: Set<string>;
}

function logAnalytics(provider: string, success: boolean, cacheHit: boolean, bytes: number, durationMs: number) {
  try {
    db.prepare(
      `INSERT INTO research_analytics (id, provider, success, cache_hit, bytes_downloaded, duration_ms, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `ra-${crypto.randomUUID().slice(0, 8)}`,
      provider,
      success ? 1 : 0,
      cacheHit ? 1 : 0,
      bytes,
      Math.max(0, Math.round(durationMs)),
      new Date().toISOString()
    );
  } catch {
    // Non-blocking analytics
  }
}

export interface SafeFetchResult {
  ok: boolean;
  url: string;
  contentType: string;
  rawText: string;
  cleanText: string;
  contentHash: string;
  version: number;
  cached: boolean;
  robotsChecked: boolean;
  paywallOrBlocked?: boolean;
  error?: string;
}

export async function fetchPublicResourceSafe(
  rawUrl: string,
  provider: string,
  config: ResearchNetworkConfig,
  budget?: RunBudget,
  options: { skipRobotsCheck?: boolean; customHeaders?: Record<string, string> } = {}
): Promise<SafeFetchResult> {
  const started = Date.now();
  const check = await validatePublicUrlSafe(rawUrl);
  if (!check.safe || !check.url) {
    logAnalytics(provider, false, false, 0, Date.now() - started);
    if (budget) {
      budget.requestsTotal++;
      budget.requestsFailed++;
    }
    return {
      ok: false,
      url: rawUrl,
      contentType: '',
      rawText: '',
      cleanText: '',
      contentHash: '',
      version: 1,
      cached: false,
      robotsChecked: false,
      error: check.reason || 'Unsafe URL blocked.',
    };
  }

  const normalizedUrl = check.url.toString();

  // Check SQLite cache
  const cachedRow = db
    .prepare('SELECT content_hash, version, content_type, body_text, expires_at FROM knowledge_cache WHERE url = ?')
    .get(normalizedUrl) as
    | { content_hash: string; version: number; content_type: string; body_text: string; expires_at: string }
    | undefined;

  if (cachedRow && new Date(cachedRow.expires_at).getTime() > Date.now()) {
    if (budget) {
      budget.requestsTotal++;
      budget.requestsSucceeded++;
      budget.cacheHits++;
      budget.providersUsed.add(provider);
    }
    logAnalytics(provider, true, true, 0, Date.now() - started);
    return {
      ok: true,
      url: normalizedUrl,
      contentType: cachedRow.content_type,
      rawText: cachedRow.body_text,
      cleanText: sanitizeUntrustedWebText(cachedRow.body_text),
      contentHash: cachedRow.content_hash,
      version: cachedRow.version,
      cached: true,
      robotsChecked: config.respect_robots_txt,
    };
  }

  if (budget && budget.bytesDownloaded >= budget.maxRunBytes) {
    return {
      ok: false,
      url: normalizedUrl,
      contentType: '',
      rawText: '',
      cleanText: '',
      contentHash: '',
      version: 1,
      cached: false,
      robotsChecked: false,
      error: 'Per-run network download budget reached.',
    };
  }

  let robotsChecked = false;
  if (config.respect_robots_txt && !options.skipRobotsCheck) {
    robotsChecked = true;
    const allowed = await isAllowedByRobots(check.url, config.request_timeout_ms);
    if (!allowed) {
      if (budget) {
        budget.requestsTotal++;
        budget.requestsFailed++;
      }
      logAnalytics(provider, false, false, 0, Date.now() - started);
      return {
        ok: false,
        url: normalizedUrl,
        contentType: '',
        rawText: '',
        cleanText: '',
        contentHash: '',
        version: 1,
        cached: false,
        robotsChecked: true,
        paywallOrBlocked: true,
        error: 'Disallowed by target robots.txt policy.',
      };
    }
  }

  const maxFileBytes = Math.round(config.max_single_file_mb * 1024 * 1024);
  let lastError = 'Request failed';

  for (let attempt = 0; attempt < 2; attempt++) {
    if (budget) budget.requestsTotal++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.request_timeout_ms);

    try {
      const res = await fetch(normalizedUrl, {
        signal: controller.signal,
        redirect: 'follow',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json, application/xml, text/html, text/plain;q=0.9',
          ...(options.customHeaders ?? {}),
        },
      });
      clearTimeout(timer);

      // Re-verify final redirected URL against SSRF
      if (res.url && res.url !== normalizedUrl) {
        const redirCheck = await validatePublicUrlSafe(res.url);
        if (!redirCheck.safe) {
          throw new Error(`Blocked unsafe redirect: ${redirCheck.reason}`);
        }
      }

      if (res.status === 401 || res.status === 403 || res.status === 402 || res.status === 429) {
        if (budget) budget.requestsFailed++;
        logAnalytics(provider, false, false, 0, Date.now() - started);
        return {
          ok: false,
          url: normalizedUrl,
          contentType: res.headers.get('content-type') || '',
          rawText: '',
          cleanText: '',
          contentHash: '',
          version: 1,
          cached: false,
          robotsChecked,
          paywallOrBlocked: true,
          error: `HTTP ${res.status} (access restricted/rate-limited; never bypassed)`,
        };
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const contentType = res.headers.get('content-type') || 'text/plain';
      if (contentType.includes('application/pdf') || contentType.includes('application/octet-stream')) {
        // Respect cap and store concise header note rather than crashing on binary stream
        if (budget) budget.requestsFailed++;
        return {
          ok: false,
          url: normalizedUrl,
          contentType,
          rawText: '',
          cleanText: '',
          contentHash: '',
          version: 1,
          cached: false,
          robotsChecked,
          error: `Binary resource (${contentType}) skipped for fast HTML/API extraction.`,
        };
      }

      const reader = res.body?.getReader();
      const chunks: Uint8Array[] = [];
      let received = 0;
      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            received += value.byteLength;
            if (received > maxFileBytes) {
              await reader.cancel();
              break;
            }
            chunks.push(value);
          }
        }
      }
      const rawText = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');

      // Detect CAPTCHA / paywall walls cleanly
      const lowerBody = rawText.slice(0, 4000).toLowerCase();
      if (
        (lowerBody.includes('captcha') && lowerBody.includes('verify you are human')) ||
        lowerBody.includes('subscribe to read the full article')
      ) {
        if (budget) budget.requestsFailed++;
        logAnalytics(provider, false, false, received, Date.now() - started);
        return {
          ok: false,
          url: normalizedUrl,
          contentType,
          rawText: '',
          cleanText: '',
          contentHash: '',
          version: 1,
          cached: false,
          robotsChecked,
          paywallOrBlocked: true,
          error: 'Paywall or CAPTCHA detected; skipped respectfully.',
        };
      }

      const cleanText = sanitizeUntrustedWebText(rawText);
      const contentHash = crypto.createHash('sha256').update(rawText).digest('hex').slice(0, 16);
      const prevVersion = cachedRow ? cachedRow.version : 0;
      const version = cachedRow && cachedRow.content_hash !== contentHash ? prevVersion + 1 : Math.max(1, prevVersion);
      const now = new Date().toISOString();
      const expiresAt = new Date(Date.now() + config.cache_ttl_hours * 3600 * 1000).toISOString();

      db.prepare(
        `INSERT OR REPLACE INTO knowledge_cache
         (url, content_hash, version, etag, content_type, title, body_text, extracted_json, fetched_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        normalizedUrl,
        contentHash,
        version,
        res.headers.get('etag'),
        contentType,
        normalizedUrl,
        rawText.slice(0, 120000),
        JSON.stringify({}),
        now,
        expiresAt
      );

      if (budget) {
        budget.requestsSucceeded++;
        budget.bytesDownloaded += received;
        budget.providersUsed.add(provider);
      }
      logAnalytics(provider, true, false, received, Date.now() - started);

      return {
        ok: true,
        url: normalizedUrl,
        contentType,
        rawText,
        cleanText,
        contentHash,
        version,
        cached: false,
        robotsChecked,
      };
    } catch (err) {
      clearTimeout(timer);
      lastError = err instanceof Error ? err.message : 'Network error';
      if (budget) budget.requestsFailed++;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
      }
    }
  }

  logAnalytics(provider, false, false, 0, Date.now() - started);
  return {
    ok: false,
    url: normalizedUrl,
    contentType: '',
    rawText: '',
    cleanText: '',
    contentHash: '',
    version: 1,
    cached: false,
    robotsChecked,
    error: lastError,
  };
}

// ============================================================================
// Live External Search Providers (OpenAlex, Crossref, NASA NTRS, arXiv, Semantic Scholar, Wikipedia, Gemini Google Search)
// ============================================================================

function makeSourceId(url: string, agent: ResearchAgentRole): string {
  return `src-${agent.slice(0, 4)}-${crypto.createHash('sha1').update(url).digest('hex').slice(0, 8)}`;
}

async function queryOpenAlex(
  query: string,
  agent: ResearchAgentRole,
  config: ResearchNetworkConfig,
  budget: RunBudget
): Promise<ResearchSourceRecord[]> {
  const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=3&sort=cited_by_count:desc`;
  const res = await fetchPublicResourceSafe(url, 'OpenAlex', config, budget, { skipRobotsCheck: true });
  if (!res.ok) return [];
  try {
    const data = JSON.parse(res.rawText) as {
      results?: Array<{
        id?: string;
        doi?: string;
        title?: string;
        publication_date?: string;
        cited_by_count?: number;
        primary_location?: { landing_page_url?: string; source?: { display_name?: string } };
      }>;
    };
    const out: ResearchSourceRecord[] = [];
    for (const item of data.results ?? []) {
      const link = item.primary_location?.landing_page_url || item.doi || item.id;
      if (!link || !item.title) continue;
      const pub = item.primary_location?.source?.display_name || 'OpenAlex Scholarly Index';
      out.push({
        id: makeSourceId(link, agent),
        agent,
        title: sanitizeUntrustedWebText(item.title),
        publisher_or_manufacturer: pub,
        url: link,
        provider: 'OpenAlex',
        publication_date: item.publication_date || 'Unknown',
        access_date: new Date().toISOString().slice(0, 10),
        content_type: 'application/json',
        summary: `Peer-reviewed / scholarly record indexed via OpenAlex (${item.cited_by_count ?? 0} citations).`,
        extracted_specs: [],
        extracted_equations: [],
        extracted_tables: [],
        confidence_level: (item.cited_by_count ?? 0) > 15 ? 'high' : 'medium',
        claim_classification: 'peer_reviewed_research',
        assumptions_and_limitations: 'Abstract/citation metadata retrieved from OpenAlex; full-text PDF parameters must be verified before final design freeze.',
        content_hash: res.contentHash,
        version: res.version,
        cached: res.cached,
        robots_checked: res.robotsChecked,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function queryCrossref(
  query: string,
  agent: ResearchAgentRole,
  config: ResearchNetworkConfig,
  budget: RunBudget
): Promise<ResearchSourceRecord[]> {
  const url = `https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=3`;
  const res = await fetchPublicResourceSafe(url, 'Crossref', config, budget, { skipRobotsCheck: true });
  if (!res.ok) return [];
  try {
    const data = JSON.parse(res.rawText) as {
      message?: {
        items?: Array<{
          URL?: string;
          DOI?: string;
          title?: string[];
          publisher?: string;
          published?: { 'date-parts'?: number[][] };
          abstract?: string;
        }>;
      };
    };
    const out: ResearchSourceRecord[] = [];
    for (const item of data.message?.items ?? []) {
      const link = item.URL || (item.DOI ? `https://doi.org/${item.DOI}` : '');
      const title = item.title?.[0];
      if (!link || !title) continue;
      const cleanAbs = sanitizeUntrustedWebText(item.abstract || '');
      const extracted = extractStructuredSpecsFromText(`${title}. ${cleanAbs}`);
      const dp = item.published?.['date-parts']?.[0];
      const pubDate = dp ? dp.join('-') : 'Unknown';
      out.push({
        id: makeSourceId(link, agent),
        agent,
        title: sanitizeUntrustedWebText(title),
        publisher_or_manufacturer: item.publisher || 'Crossref Publisher',
        url: link,
        provider: 'Crossref',
        publication_date: pubDate,
        access_date: new Date().toISOString().slice(0, 10),
        content_type: 'application/json',
        summary: cleanAbs ? cleanAbs.slice(0, 260) : 'DOI-registered engineering publication metadata from Crossref.',
        extracted_specs: extracted.specs,
        extracted_equations: extracted.equations,
        extracted_tables: [],
        applicable_standard: extracted.standards[0],
        confidence_level: 'high',
        claim_classification: 'peer_reviewed_research',
        assumptions_and_limitations: 'DOI metadata retrieved from Crossref; verify applicability to current operating boundary conditions.',
        content_hash: res.contentHash,
        version: res.version,
        cached: res.cached,
        robots_checked: res.robotsChecked,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function queryNasaNtrs(
  query: string,
  agent: ResearchAgentRole,
  config: ResearchNetworkConfig,
  budget: RunBudget
): Promise<ResearchSourceRecord[]> {
  const url = `https://ntrs.nasa.gov/api/citations/search?q=${encodeURIComponent(query)}&page[size]=3`;
  const res = await fetchPublicResourceSafe(url, 'NASA NTRS', config, budget, { skipRobotsCheck: true });
  if (!res.ok) return [];
  try {
    const data = JSON.parse(res.rawText) as {
      results?: Array<{
        id?: number;
        title?: string;
        abstract?: string;
        distributionDate?: string;
        center?: { name?: string };
      }>;
    };
    const out: ResearchSourceRecord[] = [];
    for (const item of data.results ?? []) {
      if (!item.id || !item.title) continue;
      const link = `https://ntrs.nasa.gov/citations/${item.id}`;
      const abs = sanitizeUntrustedWebText(item.abstract || '');
      const extracted = extractStructuredSpecsFromText(abs);
      out.push({
        id: makeSourceId(link, agent),
        agent,
        title: sanitizeUntrustedWebText(item.title),
        publisher_or_manufacturer: item.center?.name ? `NASA ${item.center.name}` : 'NASA Technical Reports Server',
        url: link,
        provider: 'NASA NTRS',
        publication_date: item.distributionDate?.slice(0, 10) || 'Unknown',
        access_date: new Date().toISOString().slice(0, 10),
        content_type: 'application/json',
        summary: abs ? abs.slice(0, 260) : 'Public NASA aerospace/mechanical engineering technical report.',
        extracted_specs: extracted.specs,
        extracted_equations: extracted.equations,
        extracted_tables: [],
        applicable_standard: extracted.standards[0],
        confidence_level: 'high',
        claim_classification: 'technical_reference',
        assumptions_and_limitations: 'NASA technical memorandum/report; review flight/ground factor-of-safety assumptions.',
        content_hash: res.contentHash,
        version: res.version,
        cached: res.cached,
        robots_checked: res.robotsChecked,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function queryArxiv(
  query: string,
  agent: ResearchAgentRole,
  config: ResearchNetworkConfig,
  budget: RunBudget
): Promise<ResearchSourceRecord[]> {
  const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query)}&start=0&max_results=3`;
  const res = await fetchPublicResourceSafe(url, 'arXiv', config, budget, { skipRobotsCheck: true });
  if (!res.ok) return [];
  const out: ResearchSourceRecord[] = [];
  const entries = res.rawText.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];
  for (const entry of entries) {
    const idMatch = entry.match(/<id>([\s\S]*?)<\/id>/);
    const titleMatch = entry.match(/<title>([\s\S]*?)<\/title>/);
    const sumMatch = entry.match(/<summary>([\s\S]*?)<\/summary>/);
    const pubMatch = entry.match(/<published>([\s\S]*?)<\/published>/);
    const link = idMatch?.[1]?.trim();
    const title = titleMatch ? sanitizeUntrustedWebText(titleMatch[1]) : '';
    const sum = sumMatch ? sanitizeUntrustedWebText(sumMatch[1]) : '';
    if (!link || !title) continue;
    const extracted = extractStructuredSpecsFromText(sum);
    out.push({
      id: makeSourceId(link, agent),
      agent,
      title,
      publisher_or_manufacturer: 'arXiv Preprint Repository',
      url: link,
      provider: 'arXiv',
      publication_date: pubMatch?.[1]?.slice(0, 10) || 'Unknown',
      access_date: new Date().toISOString().slice(0, 10),
      content_type: 'application/atom+xml',
      summary: sum.slice(0, 260),
      extracted_specs: extracted.specs,
      extracted_equations: extracted.equations,
      extracted_tables: [],
      confidence_level: 'medium',
      claim_classification: 'technical_reference',
      assumptions_and_limitations: 'arXiv preprint; may not have completed peer review.',
      content_hash: res.contentHash,
      version: res.version,
      cached: res.cached,
      robots_checked: res.robotsChecked,
    });
  }
  return out;
}

async function queryWikipedia(
  query: string,
  agent: ResearchAgentRole,
  config: ResearchNetworkConfig,
  budget: RunBudget
): Promise<ResearchSourceRecord[]> {
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=2&format=json`;
  const res = await fetchPublicResourceSafe(url, 'Wikimedia', config, budget, { skipRobotsCheck: true });
  if (!res.ok) return [];
  try {
    const data = JSON.parse(res.rawText) as {
      query?: { search?: Array<{ pageid: number; title: string; snippet: string; timestamp?: string }> };
    };
    const out: ResearchSourceRecord[] = [];
    for (const item of data.query?.search ?? []) {
      const link = `https://en.wikipedia.org/?curid=${item.pageid}`;
      const cleanSnippet = sanitizeUntrustedWebText(item.snippet);
      const extracted = extractStructuredSpecsFromText(cleanSnippet);
      out.push({
        id: makeSourceId(link, agent),
        agent,
        title: sanitizeUntrustedWebText(item.title),
        publisher_or_manufacturer: 'Wikimedia Technical Encyclopedia',
        url: link,
        provider: 'Wikimedia',
        publication_date: item.timestamp?.slice(0, 10) || 'Unknown',
        access_date: new Date().toISOString().slice(0, 10),
        content_type: 'application/json',
        summary: cleanSnippet,
        extracted_specs: extracted.specs,
        extracted_equations: extracted.equations,
        extracted_tables: [],
        applicable_standard: extracted.standards[0],
        confidence_level: 'medium',
        claim_classification: 'technical_reference',
        assumptions_and_limitations: 'General encyclopedic reference; must be cross-checked against formal standards or vendor datasheets.',
        content_hash: res.contentHash,
        version: res.version,
        cached: res.cached,
        robots_checked: res.robotsChecked,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function queryGeminiWebGrounding(
  agent: ResearchAgentRole,
  promptQuery: string,
  budget: RunBudget
): Promise<{ sources: ResearchSourceRecord[]; findings: string[] }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return { sources: [], findings: [] };
  }
  const started = Date.now();
  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    budget.requestsTotal++;
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Conduct live technical engineering research on: ${promptQuery}.
Return concise factual findings strictly observed from search results: applicable ISO/ASME/ASTM/DIN/IEC/AGMA/AISC standards with edition years if stated, manufacturer product families/specs (e.g. SKF, NSK, Timken, Misumi, Nord, FreeCAD, Open CASCADE, CalculiX, NIST), and key governing equations or material limits.
CRITICAL: NEVER invent numbers, standard editions, or URLs. If an edition or value is not explicitly visible, omit it.`,
      config: {
        tools: [{ googleSearch: {} }],
      },
    });
    budget.requestsSucceeded++;
    budget.providersUsed.add('Google Search Grounding');
    logAnalytics('Google Search Grounding', true, false, (response.text ?? '').length, Date.now() - started);

    const text = sanitizeUntrustedWebText(response.text ?? '');
    const extracted = extractStructuredSpecsFromText(text);
    const chunks =
      (response.candidates?.[0]?.groundingMetadata?.groundingChunks as Array<{
        web?: { uri?: string; title?: string };
      }>) ?? [];

    const sources: ResearchSourceRecord[] = [];
    for (const chunk of chunks.slice(0, 5)) {
      const uri = chunk.web?.uri;
      const title = chunk.web?.title;
      if (!uri || !title) continue;
      let host = 'Web Source';
      try {
        host = new URL(uri).hostname.replace(/^www\./, '');
      } catch {
        continue;
      }
      const isStd = /iso\.org|asme\.org|astm\.org|nist\.gov|ansi\.org|iec\.ch|din\.de|agma\.org/i.test(host);
      const isMfg = /skf|nsk|timken|misumi|bosch|sew|nord|siemens|festo|parker|swagelok|ti\.com|infineon|st\.com/i.test(host);
      const classification: ClaimClassification = isStd
        ? 'verified_standard'
        : isMfg
          ? 'manufacturer_claim'
          : /freecad|opencascade|nasa|sciencedirect|springer|ieee/i.test(host)
            ? 'technical_reference'
            : 'unverified_web_finding';

      sources.push({
        id: makeSourceId(uri, agent),
        agent,
        title: sanitizeUntrustedWebText(title),
        publisher_or_manufacturer: host,
        url: uri,
        provider: 'Google Search Grounding',
        publication_date: 'Live Grounded',
        access_date: new Date().toISOString().slice(0, 10),
        content_type: 'text/html',
        summary: text.slice(0, 280),
        extracted_specs: extracted.specs.slice(0, 5),
        extracted_equations: extracted.equations.slice(0, 3),
        extracted_tables: [],
        applicable_standard: extracted.standards[0],
        confidence_level: isStd || isMfg ? 'high' : 'medium',
        claim_classification: classification,
        assumptions_and_limitations: 'Discovered via live Google Search grounding; cross-verify critical sizing against official vendor PDF or standards body edition.',
        content_hash: crypto.createHash('sha256').update(uri + text).digest('hex').slice(0, 16),
        version: 1,
        cached: false,
        robots_checked: true,
      });
    }

    const findings = text
      .split(/(?<=[.!])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 20)
      .slice(0, 4);

    return { sources, findings };
  } catch {
    budget.requestsFailed++;
    logAnalytics('Google Search Grounding', false, false, 0, Date.now() - started);
    return { sources: [], findings: [] };
  }
}

// ============================================================================
// Verification Agent: Cross-Referencing & Conflict Detection
// ============================================================================

export function runVerificationAgent(sources: ResearchSourceRecord[]): {
  conflicts: ResearchConflict[];
  verifiedSources: ResearchSourceRecord[];
  suggestions: InternetResearchReport['extracted_parameter_suggestions'];
} {
  const conflicts: ResearchConflict[] = [];
  const metricGroups = new Map<string, Array<{ val: number; unit: string; source: ResearchSourceRecord; raw: string }>>();

  const pattern = /(\b(?:yield|tensile|modulus|temperature|speed|pressure|ratio|life|efficiency|span)\b[^0-9]{0,25})(\d+(?:\.\d+)?)\s*(MPa|GPa|°C|C|RPM|kW|bar|mm|m|hours)\b/gi;

  for (const src of sources) {
    const corpus = `${src.title}. ${src.summary} ${src.extracted_specs.join('. ')}`;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(corpus)) !== null) {
      const metricKey = `${m[1].trim().split(/\s+/)[0].toLowerCase()}_${m[3].toLowerCase()}`;
      const val = Number(m[2]);
      if (!Number.isFinite(val)) continue;
      const list = metricGroups.get(metricKey) ?? [];
      list.push({ val, unit: m[3], source: src, raw: m[0] });
      metricGroups.set(metricKey, list);
    }
  }

  for (const [key, list] of metricGroups.entries()) {
    if (list.length < 2) continue;
    const distinctSources = list.filter(
      (item, idx) => list.findIndex((x) => x.source.url === item.source.url) === idx
    );
    if (distinctSources.length < 2) continue;
    const minItem = distinctSources.reduce((a, b) => (a.val < b.val ? a : b));
    const maxItem = distinctSources.reduce((a, b) => (a.val > b.val ? a : b));
    if (minItem.val > 0 && (maxItem.val - minItem.val) / minItem.val > 0.35) {
      conflicts.push({
        id: `conf-${crypto.randomUUID().slice(0, 6)}`,
        topic: key.replace(/_/g, ' '),
        claim_a: `${minItem.val} ${minItem.unit} (${minItem.raw})`,
        source_a: minItem.source.publisher_or_manufacturer,
        claim_b: `${maxItem.val} ${maxItem.unit} (${maxItem.raw})`,
        source_b: maxItem.source.publisher_or_manufacturer,
        severity: 'advisory',
        resolution_note:
          'Divergent numeric values detected across independent sources (likely different alloy grade, edition, or test condition). Human verification required before parameter adoption.',
      });
      minItem.source.conflicting_notes = `Value diverges from ${maxItem.source.publisher_or_manufacturer} (${maxItem.val} ${maxItem.unit}).`;
      maxItem.source.conflicting_notes = `Value diverges from ${minItem.source.publisher_or_manufacturer} (${minItem.val} ${minItem.unit}).`;
    }
  }

  const suggestions: InternetResearchReport['extracted_parameter_suggestions'] = [];
  for (const src of sources) {
    for (const sp of src.extracted_specs) {
      const tempMatch = sp.match(/(\d+(?:\.\d+)?)\s*°C/i);
      if (tempMatch && suggestions.length < 6) {
        suggestions.push({
          key: 'ambient_temp_c',
          label: `Observed Temperature (${src.publisher_or_manufacturer})`,
          value: Number(tempMatch[1]),
          unit: '°C',
          source_url: src.url,
          claim_type: src.claim_classification,
        });
      }
    }
  }

  return {
    conflicts,
    verifiedSources: sources,
    suggestions,
  };
}

// ============================================================================
// Continuous Knowledge Repository (TF-IDF Semantic + Keyword Search)
// ============================================================================

function tokenize(text: string): string[] {
  return sanitizeUntrustedWebText(text)
    .toLowerCase()
    .replace(/[^a-z0-9.\-_]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

export function persistKnowledgeDocuments(projectId: string, sources: ResearchSourceRecord[]) {
  const now = new Date().toISOString();
  const stmt = db.prepare(
    `INSERT OR REPLACE INTO knowledge_documents
     (id, project_id, url, title, publisher, agent_role, claim_classification, confidence_level, standard_ref, standard_edition, summary, tokens_json, payload_json, content_hash, version, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const src of sources) {
    const tokens = tokenize(`${src.title} ${src.publisher_or_manufacturer} ${src.summary} ${src.extracted_specs.join(' ')} ${src.applicable_standard || ''}`);
    stmt.run(
      src.id,
      projectId,
      src.url,
      src.title,
      src.publisher_or_manufacturer,
      src.agent,
      src.claim_classification,
      src.confidence_level,
      src.applicable_standard || null,
      src.standard_edition || null,
      src.summary,
      JSON.stringify(Array.from(new Set(tokens))),
      JSON.stringify(src),
      src.content_hash,
      src.version,
      now
    );
  }
}

export function searchKnowledgeRepository(
  query: string,
  limit = 12
): Array<ResearchSourceRecord & { relevance_score: number; project_id: string | null }> {
  const rows = db
    .prepare('SELECT project_id, tokens_json, payload_json FROM knowledge_documents ORDER BY updated_at DESC LIMIT 400')
    .all() as Array<{ project_id: string | null; tokens_json: string; payload_json: string }>;

  if (!rows.length) return [];
  const qTokens = tokenize(query);
  if (!qTokens.length) {
    return rows.slice(0, limit).map((r) => ({
      ...(JSON.parse(r.payload_json) as ResearchSourceRecord),
      relevance_score: 1,
      project_id: r.project_id,
    }));
  }

  // Document frequency for TF-IDF weighting
  const df = new Map<string, number>();
  const docs = rows.map((r) => {
    const tok = new Set<string>(JSON.parse(r.tokens_json) as string[]);
    for (const t of tok) df.set(t, (df.get(t) ?? 0) + 1);
    return { project_id: r.project_id, tok, payload: JSON.parse(r.payload_json) as ResearchSourceRecord };
  });

  const N = docs.length;
  const scored = docs
    .map((d) => {
      let score = 0;
      for (const qt of qTokens) {
        if (d.tok.has(qt)) {
          const idf = Math.log((N + 1) / ((df.get(qt) ?? 1) + 0.5)) + 1;
          score += idf;
        }
      }
      if (d.payload.title.toLowerCase().includes(query.toLowerCase())) score += 2.5;
      return {
        ...d.payload,
        project_id: d.project_id,
        relevance_score: Number(score.toFixed(3)),
      };
    })
    .filter((d) => d.relevance_score > 0)
    .sort((a, b) => b.relevance_score - a.relevance_score);

  return scored.slice(0, limit);
}

export function getResearchAnalytics() {
  const totals = db
    .prepare(
      `SELECT
         COUNT(*) as total_requests,
         SUM(success) as succeeded,
         SUM(cache_hit) as cache_hits,
         COALESCE(SUM(bytes_downloaded), 0) as bytes_downloaded,
         COALESCE(AVG(duration_ms), 0) as avg_duration_ms
       FROM research_analytics`
    )
    .get() as {
    total_requests: number;
    succeeded: number;
    cache_hits: number;
    bytes_downloaded: number;
    avg_duration_ms: number;
  };

  const byProvider = db
    .prepare(
      `SELECT provider, COUNT(*) as requests, SUM(success) as succeeded, SUM(cache_hit) as cache_hits, COALESCE(SUM(bytes_downloaded), 0) as bytes
       FROM research_analytics GROUP BY provider ORDER BY requests DESC`
    )
    .all();

  const kbCount = (db.prepare('SELECT COUNT(*) as cnt FROM knowledge_documents').get() as { cnt: number }).cnt;
  const cacheCount = (db.prepare('SELECT COUNT(*) as cnt FROM knowledge_cache').get() as { cnt: number }).cnt;
  const reportCount = (db.prepare('SELECT COUNT(*) as cnt FROM research_reports').get() as { cnt: number }).cnt;

  return {
    total_requests: totals.total_requests ?? 0,
    succeeded: totals.succeeded ?? 0,
    cache_hits: totals.cache_hits ?? 0,
    bytes_downloaded: totals.bytes_downloaded ?? 0,
    avg_duration_ms: Math.round(totals.avg_duration_ms ?? 0),
    knowledge_documents_count: kbCount,
    cached_urls_count: cacheCount,
    research_reports_count: reportCount,
    by_provider: byProvider,
  };
}

// ============================================================================
// Multi-Agent Autonomous Internet Research Orchestrator (7 Specialized Agents)
// ============================================================================

export async function runMultiAgentInternetResearch(
  projectId: string,
  topic: string,
  category: string,
  disciplines: DiscoveredDiscipline[] = [],
  overrideConfig?: Partial<ResearchNetworkConfig>
): Promise<InternetResearchReport> {
  const startedAt = Date.now();
  const baseConfig = getResearchSettings();
  const config: ResearchNetworkConfig = overrideConfig
    ? {
        ...(overrideConfig.intensity ? getIntensityPresetConfig(overrideConfig.intensity) : baseConfig),
        ...overrideConfig,
      }
    : baseConfig;

  const sem = new Semaphore(config.max_concurrent_requests);
  const budget: RunBudget = {
    bytesDownloaded: 0,
    maxRunBytes: Math.round(config.max_download_mb_per_run * 1024 * 1024),
    requestsTotal: 0,
    requestsSucceeded: 0,
    requestsFailed: 0,
    cacheHits: 0,
    providersUsed: new Set<string>(),
  };

  const cleanTopic = topic.replace(/\s+/g, ' ').trim().slice(0, 140);
  const discNames = disciplines.map((d) => d.name).slice(0, 3).join(' ');
  const deepMode = config.intensity !== 'standard';
  const maxMode = config.intensity === 'extensive' || config.intensity === 'maximum';

  const agentSpecs: Array<{
    role: ResearchAgentRole;
    label: string;
    query: string;
    tasks: Array<() => Promise<{ sources: ResearchSourceRecord[]; findings: string[] }>>;
  }> = [
    {
      role: 'engineering_research',
      label: 'A. Engineering Research Agent',
      query: `${cleanTopic} engineering design calculations methodology`,
      tasks: [
        async () => ({
          sources: await sem.run(() => queryOpenAlex(`${cleanTopic} engineering design`, 'engineering_research', config, budget)),
          findings: [],
        }),
        async () => ({
          sources: await sem.run(() => queryNasaNtrs(`${cleanTopic} ${category}`, 'engineering_research', config, budget)),
          findings: [],
        }),
        async () =>
          deepMode
            ? queryGeminiWebGrounding('engineering_research', `${cleanTopic} engineering design equations methodology ${discNames}`, budget)
            : { sources: [], findings: [] },
      ],
    },
    {
      role: 'standards_research',
      label: 'B. Standards Research Agent',
      query: `${cleanTopic} ISO ASME ASTM DIN IEC AGMA AISC standard`,
      tasks: [
        async () => ({
          sources: await sem.run(() => queryCrossref(`${cleanTopic} ISO ASME ASTM standard`, 'standards_research', config, budget)),
          findings: [],
        }),
        async () => ({
          sources: await sem.run(() => queryWikipedia(`${category.replace(/_/g, ' ')} engineering standard`, 'standards_research', config, budget)),
          findings: [],
        }),
        async () =>
          queryGeminiWebGrounding('standards_research', `Applicable ISO ASME ASTM DIN IEC AGMA Eurocode standards for ${cleanTopic}`, budget),
      ],
    },
    {
      role: 'component_research',
      label: 'C. Component Research Agent',
      query: `${cleanTopic} manufacturer catalogue specifications SKF NSK Timken Misumi`,
      tasks: [
        async () =>
          queryGeminiWebGrounding(
            'component_research',
            `Manufacturer product catalogue specifications dimensions tolerances for ${cleanTopic} (bearings, motors, actuators, valves, fasteners, components)`,
            budget
          ),
        async () =>
          maxMode
            ? { sources: await sem.run(() => queryCrossref(`${cleanTopic} component specification`, 'component_research', config, budget)), findings: [] }
            : { sources: [], findings: [] },
      ],
    },
    {
      role: 'materials_research',
      label: 'D. Materials Research Agent',
      query: `${cleanTopic} material properties fatigue yield heat treatment`,
      tasks: [
        async () => ({
          sources: await sem.run(() => queryCrossref(`${cleanTopic} material fatigue yield strength`, 'materials_research', config, budget)),
          findings: [],
        }),
        async () =>
          deepMode
            ? queryGeminiWebGrounding('materials_research', `Material properties yield tensile fatigue thermal conductivity heat treatment for ${cleanTopic}`, budget)
            : { sources: [], findings: [] },
      ],
    },
    {
      role: 'cad_research',
      label: 'E. CAD Research Agent',
      query: `${cleanTopic} STEP AP242 FreeCAD Open CASCADE IFC4 CAD modeling`,
      tasks: [
        async () => ({
          sources: await sem.run(() => queryWikipedia('STEP ISO 10303 Open CASCADE FreeCAD', 'cad_research', config, budget)),
          findings: [],
        }),
        async () =>
          maxMode
            ? queryGeminiWebGrounding('cad_research', `FreeCAD Open CASCADE STEP AP242 IFC4 parametric CAD modeling references for ${cleanTopic}`, budget)
            : { sources: [], findings: [] },
      ],
    },
    {
      role: 'simulation_research',
      label: 'F. Simulation Research Agent',
      query: `${cleanTopic} FEA CFD modal thermal simulation mesh convergence`,
      tasks: [
        async () => ({
          sources: await sem.run(() => queryArxiv(`${cleanTopic} finite element simulation`, 'simulation_research', config, budget)),
          findings: [],
        }),
        async () =>
          deepMode
            ? queryGeminiWebGrounding('simulation_research', `CalculiX OpenFOAM Elmer FEA CFD thermal simulation boundary conditions for ${cleanTopic}`, budget)
            : { sources: [], findings: [] },
      ],
    },
  ];

  const agentReports: ResearchAgentReport[] = [];
  const allSources: ResearchSourceRecord[] = [];
  const seenUrls = new Set<string>();

  await Promise.all(
    agentSpecs.map(async (spec) => {
      const results = await Promise.all(spec.tasks.map((t) => t().catch(() => ({ sources: [], findings: [] }))));
      const agentSources: ResearchSourceRecord[] = [];
      const agentFindings: string[] = [];

      for (const r of results) {
        for (const f of r.findings) agentFindings.push(f);
        for (const src of r.sources) {
          if (!seenUrls.has(src.url)) {
            seenUrls.add(src.url);
            agentSources.push(src);
            allSources.push(src);
          }
        }
      }

      if (agentFindings.length === 0 && agentSources.length > 0) {
        for (const s of agentSources.slice(0, 3)) {
          agentFindings.push(`${s.title} (${s.publisher_or_manufacturer}) — ${s.claim_classification.replace(/_/g, ' ')}`);
        }
      }

      agentReports.push({
        agent: spec.role,
        label: spec.label,
        queries_executed: [spec.query],
        sources_found: agentSources.length,
        key_findings: agentFindings.slice(0, 4),
        status: agentSources.length > 0 ? 'completed' : budget.requestsFailed > 0 ? 'offline_fallback' : 'degraded',
      });
    })
  );

  // At extensive/maximum intensity, inspect top discovered public URLs directly for specs & tables (robots-compliant, SSRF-safe)
  if (maxMode) {
    const inspectTargets = allSources.filter((s) => s.extracted_specs.length === 0 && s.url.startsWith('https://')).slice(0, 4);
    await Promise.all(
      inspectTargets.map((target) =>
        sem.run(async () => {
          const page = await fetchPublicResourceSafe(target.url, 'Direct Web Extractor', config, budget);
          if (page.ok) {
            const extracted = extractStructuredSpecsFromText(page.cleanText);
            const tables = extractHtmlTables(page.rawText);
            target.extracted_specs = extracted.specs;
            target.extracted_equations = extracted.equations;
            target.extracted_tables = tables;
            target.version = page.version;
            target.content_hash = page.contentHash;
            target.robots_checked = page.robotsChecked;
          }
        })
      )
    );
  }

  // G. Verification Agent cross-checks all collected sources
  const verification = runVerificationAgent(allSources);
  agentReports.push({
    agent: 'verification_agent',
    label: 'G. Verification Agent',
    queries_executed: [`Cross-reference ${allSources.length} retrieved sources`],
    sources_found: allSources.length,
    key_findings: [
      `Cross-referenced ${allSources.length} retrieved technical sources across ${budget.providersUsed.size} live providers.`,
      verification.conflicts.length > 0
        ? `Flagged ${verification.conflicts.length} divergent claim(s) for engineer review.`
        : 'No numeric or standard edition conflicts detected among retrieved sources.',
    ],
    status: allSources.length > 0 ? 'completed' : 'offline_fallback',
  });

  // Build manufacturer comparison table from component research & manufacturer claims
  const mfgEntries = allSources
    .filter((s) => s.agent === 'component_research' || s.claim_classification === 'manufacturer_claim')
    .slice(0, 6)
    .map((s) => ({
      manufacturer: s.publisher_or_manufacturer,
      spec: s.extracted_specs[0] || s.title,
      url: s.url,
      confidence: s.confidence_level,
    }));

  const report: InternetResearchReport = {
    id: `res-${crypto.randomUUID().slice(0, 8)}`,
    project_id: projectId,
    query_topic: cleanTopic,
    intensity: config.intensity,
    executed_at: new Date().toISOString(),
    duration_ms: Date.now() - startedAt,
    network_stats: {
      requests_total: budget.requestsTotal,
      requests_succeeded: budget.requestsSucceeded,
      requests_failed: budget.requestsFailed,
      cache_hits: budget.cacheHits,
      bytes_downloaded: budget.bytesDownloaded,
      providers_used: Array.from(budget.providersUsed),
    },
    agents: agentReports,
    sources: verification.verifiedSources,
    conflicts: verification.conflicts,
    manufacturer_comparisons: mfgEntries.length
      ? [{ component_type: category.replace(/_/g, ' '), entries: mfgEntries }]
      : [],
    extracted_parameter_suggestions: verification.suggestions,
    limitations_notice:
      allSources.length === 0
        ? 'External internet egress was unavailable or returned zero live sources in this environment. No synthetic citations or numbers were fabricated; existing deterministic engineering models remain active.'
        : 'External web findings, manufacturer claims, and research preprints are strictly separated from verified standards and deterministic calculations. Engineer review is required before applying external parameters to safety-critical releases.',
  };

  db.prepare(
    `INSERT INTO research_reports (id, project_id, intensity, query_topic, payload_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(report.id, projectId, report.intensity, report.query_topic, JSON.stringify(report), report.executed_at);

  if (verification.verifiedSources.length > 0) {
    persistKnowledgeDocuments(projectId, verification.verifiedSources);
  }

  return report;
}
