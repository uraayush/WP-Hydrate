import * as fs from 'fs/promises';
import * as path from 'path';
import extractZip from 'extract-zip';
import { withSiteLock } from './site-lock';

export type PluginInstallStage = 'download' | 'validate' | 'preflight' | 'extract';

export class PluginInstallError extends Error {
  constructor(public stage: PluginInstallStage, message: string) {
    super(`[${stage}] ${message}`);
  }
}

export interface PluginInstallOptions {
  fetch: typeof fetch;
  tmpRoot: string;
  onProgress?: (msg: string) => void;
  maxBytes?: number;
}

export interface PluginInstallResult {
  installed: string[];
  skipped: string[];
  filesExtracted: number;
}

const DEFAULT_MAX_BYTES = 64 * 1024 * 1024;
const PLUGIN_INFO_API = 'https://api.wordpress.org/plugins/info/1.2/';

/** Latest plugin zip from the WordPress.org plugin directory. */
export function pluginZipUrl(slug: string): string {
  return `https://downloads.wordpress.org/plugin/${slug}.zip`;
}

function isSafePluginDownloadUrl(candidate: unknown, slug: string): candidate is string {
  if (typeof candidate !== 'string') return false;
  try {
    const url = new URL(candidate);
    if (url.protocol !== 'https:' || url.host !== 'downloads.wordpress.org' || url.search || url.hash) return false;
    const expectedLatest = `/plugin/${slug}.zip`;
    const versioned = new RegExp(`^/plugin/${slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.[A-Za-z0-9._-]+\\.zip$`);
    return url.pathname === expectedLatest || versioned.test(url.pathname);
  } catch {
    return false;
  }
}

/**
 * Resolve download candidates for a slug. WordPress.org's unversioned zip is a fallback:
 * some plugins (e.g. bunnycdn) have a broken latest zip while the API's stable download link is valid.
 */
async function pluginDownloadUrls(slug: string, fetchPlugin: typeof fetch): Promise<string[]> {
  const urls: string[] = [];
  try {
    const requestUrl = `${PLUGIN_INFO_API}?action=plugin_information&request%5Bslug%5D=${encodeURIComponent(slug)}`;
    const res = await fetchPlugin(requestUrl);
    if (res.ok) {
      const info = (await (res as { json?: () => Promise<unknown> }).json?.()) as
        | { slug?: unknown; download_link?: unknown; version?: unknown }
        | null;
      if (info && (!('slug' in info) || info.slug === slug) && isSafePluginDownloadUrl(info.download_link, slug)) {
        urls.push(info.download_link);
      }
    }
  } catch {
    // The unversioned fallback below preserves the previous behavior.
  }

  const fallback = pluginZipUrl(slug);
  if (!urls.includes(fallback)) urls.push(fallback);
  return urls;
}

async function walkFiles(root: string, dir: string = root): Promise<string[]> {
  const out: string[] = [];
  for (const ent of await fs.readdir(dir, { withFileTypes: true })) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...(await walkFiles(root, abs)));
    else if (ent.isFile()) out.push(path.relative(root, abs).split(path.sep).join('/'));
  }
  return out;
}

async function exists(target: string): Promise<boolean> {
  try {
    await fs.stat(target);
    return true;
  } catch {
    return false;
  }
}

async function stageFromUrl(
  slug: string,
  url: string,
  opts: PluginInstallOptions,
  workDir: string,
  maxBytes: number,
  attempt: number,
): Promise<string> {
  const onProgress = opts.onProgress ?? (() => {});
  onProgress(`Downloading ${slug}…`);
  const res = await opts.fetch(url).catch((e) => {
    throw new PluginInstallError('download', `Network error fetching ${url}: ${(e as Error).message}`);
  });
  if (!res.ok) throw new PluginInstallError('download', `HTTP ${res.status} fetching ${url}`);

  const declared = res.headers?.get?.('content-length');
  if (declared && Number(declared) > maxBytes) {
    throw new PluginInstallError('download', `Plugin ${slug} is larger than the ${maxBytes}-byte limit`);
  }
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > maxBytes) {
    throw new PluginInstallError('download', `Plugin ${slug} exceeds the ${maxBytes}-byte limit`);
  }

  const zipPath = path.join(workDir, `${slug}-${attempt}.zip`);
  await fs.writeFile(zipPath, body);

  onProgress(`Validating ${slug}…`);
  const staging = path.join(workDir, `stage-${slug}-${attempt}`);
  try {
    // extract-zip materializes symlink entries as real symlinks; reject them
    // before extraction, exactly as the core installer does.
    await extractZip(zipPath, {
      dir: staging,
      onEntry: (entry) => {
        const mode = (entry.externalFileAttributes >> 16) & 0o170000;
        if (mode === 0o120000) throw new Error('symlink entry rejected');
      },
    });
  } catch (e) {
    throw new PluginInstallError('validate', `${slug}: not a valid zip: ${(e as Error).message}`);
  }

  const topLevel = (await fs.readdir(staging, { withFileTypes: true })).filter((e) => e.isDirectory());
  if (topLevel.length !== 1) {
    throw new PluginInstallError('validate', `${slug}: zip must contain exactly one plugin directory`);
  }
  const pluginRoot = path.join(staging, topLevel[0].name);
  const files = await walkFiles(pluginRoot);
  if (files.length === 0) {
    throw new PluginInstallError('validate', `${slug}: plugin directory is empty`);
  }
  for (const rel of files) {
    const parts = rel.split('/');
    if (rel.startsWith('/') || /^[a-zA-Z]:/.test(rel) || parts.includes('..')) {
      throw new PluginInstallError('validate', `${slug}: unsafe path in zip: ${rel}`);
    }
  }
  let hasHeader = false;
  for (const rel of files) {
    if (!rel.toLowerCase().endsWith('.php')) continue;
    const content = await fs.readFile(path.join(pluginRoot, rel), 'utf8');
    if (/Plugin Name:/i.test(content)) {
      hasHeader = true;
      break;
    }
  }
  if (!hasHeader) {
    throw new PluginInstallError('validate', `${slug}: no PHP file with a Plugin Name header`);
  }
  return pluginRoot;
}

/** Download one plugin and stage it in a validated temp directory. */
async function stagePlugin(
  slug: string,
  opts: PluginInstallOptions,
  workDir: string,
  maxBytes: number,
): Promise<string> {
  const urls = await pluginDownloadUrls(slug, opts.fetch);
  let lastError: PluginInstallError | undefined;

  for (let attempt = 0; attempt < urls.length; attempt++) {
    const staging = path.join(workDir, `stage-${slug}-${attempt}`);
    try {
      return await stageFromUrl(slug, urls[attempt], opts, workDir, maxBytes, attempt);
    } catch (e) {
      lastError = e instanceof PluginInstallError ? e : new PluginInstallError('validate', `${slug}: ${e}`);
      await fs.rm(staging, { recursive: true, force: true });
    }
  }

  throw lastError ?? new PluginInstallError('download', `${slug}: no download URL available`);
}

/**
 * Download and validate every requested plugin before writing any of them.
 * Only the listed slug directories are created; existing ones are skipped.
 */
export async function installPlugins(
  webRoot: string,
  slugs: string[],
  opts: PluginInstallOptions,
): Promise<PluginInstallResult> {
  return withSiteLock(webRoot, async () => {
    const onProgress = opts.onProgress ?? (() => {});
    const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
    let workDir = '';
    try {
      onProgress('Checking target directory…');
      const wpContent = path.join(webRoot, 'wp-content');
      try {
        const st = await fs.stat(wpContent);
        if (!st.isDirectory()) throw new Error('wp-content is not a directory');
      } catch (e) {
        throw new PluginInstallError('preflight', `${webRoot} is not a WordPress webroot: ${(e as Error).message}`);
      }

      workDir = await fs.mkdtemp(path.join(opts.tmpRoot, 'wp-plugins-'));
      const staged = new Map<string, string>();
      for (const slug of slugs) {
        staged.set(slug, await stagePlugin(slug, opts, workDir, maxBytes));
      }

      onProgress(`Installing ${slugs.length} plugin(s)…`);
      const pluginsDir = path.join(wpContent, 'plugins');
      await fs.mkdir(pluginsDir, { recursive: true });
      const installed: string[] = [];
      const skipped: string[] = [];
      let filesExtracted = 0;
      for (const [slug, src] of staged) {
        const dest = path.join(pluginsDir, slug);
        if (await exists(dest)) {
          skipped.push(slug);
          onProgress(`${slug}: already installed, skipped.`);
          continue;
        }
        await fs.cp(src, dest, { recursive: true });
        filesExtracted += (await walkFiles(dest)).length;
        installed.push(slug);
        onProgress(`${slug}: installed.`);
      }
      return { installed, skipped, filesExtracted };
    } finally {
      if (workDir) await fs.rm(workDir, { recursive: true, force: true });
    }
  });
}
