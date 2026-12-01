import * as os from 'os';
import * as path from 'path';

export interface SiteRef {
  id?: string;
  name?: string;
  path?: string;
  paths?: { webRoot?: string };
  status?: string;
  webRoot?: string;
}

interface SdkSite {
  paths?: { webRoot?: string };
}

interface SiteDataLike {
  getSite?: (id: string) => SdkSite | null;
}

export interface SitePathDeps {
  /** Overridable for tests; defaults to Local's runtime siteData service. */
  getSdkSite?: (id: string) => SdkSite | null;
  homedir?: () => string;
}

/** Resolve the full SDK site by id. Local provides this module to add-ons at runtime. */
function defaultGetSdkSite(id: string): SdkSite | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const LocalMain = require('@getflywheel/local/main') as {
      getServiceContainer?: () => { cradle?: { siteData?: SiteDataLike } };
    };
    const siteData = LocalMain?.getServiceContainer?.()?.cradle?.siteData;
    return siteData?.getSite?.(id) ?? null;
  } catch {
    return null;
  }
}

/** Local's Site model computes webRoot as `join(longPath, 'app', 'public')`. */
function deriveWebRoot(sitePath: string | undefined, homedir: () => string): string | null {
  if (typeof sitePath !== 'string' || sitePath.length === 0) return null;
  const expanded = sitePath.replace(/^~(?=$|\/|\\)/, homedir());
  return path.join(expanded, 'app', 'public');
}

/**
 * Resolve the web root from SDK data only. The renderer's SiteJSON omits
 * `paths.webRoot`, so prefer the full SDK site looked up by id, then fall back
 * to the renderer's SDK-derived fields using Local's own webRoot formula.
 */
export function resolveWebRoot(site: SiteRef | undefined, deps: SitePathDeps = {}): string | null {
  const getSdkSite = deps.getSdkSite ?? defaultGetSdkSite;
  const sdkSite = typeof site?.id === 'string' && site.id ? getSdkSite(site.id) : null;
  const expanded = sdkSite?.paths?.webRoot;
  return (
    (typeof expanded === 'string' && expanded) ||
    (typeof site?.webRoot === 'string' && site.webRoot) ||
    (typeof site?.paths?.webRoot === 'string' && site.paths.webRoot) ||
    deriveWebRoot(site?.path, deps.homedir ?? os.homedir) ||
    null
  );
}
