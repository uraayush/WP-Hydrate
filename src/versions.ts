export interface VersionInfo {
  version: string;
  channel: 'stable' | 'beta' | 'rc' | 'nightly';
}

export interface VersionDeps {
  fetch: typeof fetch;
  now: () => number;
}

const STABLE_CHECK_URL = 'https://api.wordpress.org/core/stable-check/1.0/';
const DEV_CHECK_URL = 'https://api.wordpress.org/core/version-check/1.7/?channel=development';
const CACHE_TTL_MS = 3_600_000;

let cache: { versions: VersionInfo[]; fetchedAt: number } | null = null;

/** Test-only hook: clears the module-level cache. Not used by add-on code. */
export function __clearVersionCache(): void {
  cache = null;
}

export function parseStableCheck(json: Record<string, string>): string[] {
  return Object.entries(json)
    .filter(([, status]) => status !== 'unregistered')
    .map(([version]) => version);
}

export function parseVersionCheckDevelopment(json: {
  offers: Array<{ version: string }>;
}): string[] {
  return (json.offers ?? []).map((o) => o.version);
}

export function classifyVersion(v: string): 'stable' | 'beta' | 'rc' {
  if (/-beta\d*$/i.test(v)) return 'beta';
  if (/-rc\d*$/i.test(v)) return 'rc';
  return 'stable';
}

function parseNumeric(v: string): { n: number[]; stage: number; num: number } {
  const [corePart, prePart] = v.split(/-(.+)/);
  const n = corePart.split('.').map((x) => parseInt(x, 10) || 0);
  while (n.length < 3) n.push(0);
  return { n, ...preReleaseRank(prePart) };
}

// Descending rank: release > rc > beta > alpha.
function preReleaseRank(prePart: string | undefined): { stage: number; num: number } {
  if (!prePart) return { stage: 3, num: 0 };
  const m = /^(rc|beta|alpha)[.\-]?(\d+)?/i.exec(prePart);
  if (!m) return { stage: 0, num: 0 };
  const label = m[1].toLowerCase();
  const stage = label === 'rc' ? 2 : label === 'beta' ? 1 : 0;
  return { stage, num: m[2] ? parseInt(m[2], 10) : 0 };
}

export function compareVersionsDesc(a: string, b: string): number {
  const pa = parseNumeric(a);
  const pb = parseNumeric(b);
  for (let i = 0; i < 3; i++) {
    if (pa.n[i] !== pb.n[i]) return pb.n[i] - pa.n[i];
  }
  // Same core numbers: release above rc above beta, then higher pre-release number first.
  if (pa.stage !== pb.stage) return pb.stage - pa.stage;
  return pb.num - pa.num;
}

export async function getVersions(deps: VersionDeps): Promise<VersionInfo[]> {
  if (cache && deps.now() - cache.fetchedAt < CACHE_TTL_MS) return cache.versions;
  try {
    const [stableJson, devJson] = await Promise.all([
      deps.fetch(STABLE_CHECK_URL).then((r) => r.json()),
      deps.fetch(DEV_CHECK_URL).then((r) => r.json()),
    ]);
    const all = new Set<string>([
      ...parseStableCheck(stableJson),
      ...parseVersionCheckDevelopment(devJson),
    ]);
    const versions: VersionInfo[] = [...all]
      .map((version) => ({ version, channel: classifyVersion(version) }))
      .sort((a, b) => compareVersionsDesc(a.version, b.version));
    versions.unshift({ version: 'nightly', channel: 'nightly' });
    cache = { versions, fetchedAt: deps.now() };
    return versions;
  } catch (err) {
    if (cache) return cache.versions; // stale-on-error
    throw err;
  }
}

export async function readCurrentVersion(
  webRoot: string,
  readFile: (p: string) => Promise<string>,
): Promise<string | null> {
  try {
    const content = await readFile(`${webRoot}/wp-includes/version.php`);
    const m = content.match(/\$wp_version\s*=\s*['"]([^'"]+)['"]/);
    return m ? m[1] : null;
  } catch {
    return null; // no core files installed (fresh git clone) — that's fine
  }
}
