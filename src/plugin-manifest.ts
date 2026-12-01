import * as fs from 'fs/promises';
import * as path from 'path';

const JSON_FILE = 'wordpress-plugins.json';
const TXT_FILE = 'wordpress-plugins.txt';
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,100}$/i;
const MAX_PLUGINS = 50;

export class ManifestError extends Error {}

export interface ManifestDeps {
  readFile?: (p: string) => Promise<string>;
}

export interface ManifestResult {
  source: string;
  slugs: string[];
  /** Premium/private entries are acknowledged but not installed yet. */
  premium: string[];
}

function isNotFound(e: unknown): boolean {
  return (e as NodeJS.ErrnoException)?.code === 'ENOENT';
}

function splitTxt(content: string): string[] {
  return content
    .split(/[\n,]/)
    .map((line) => line.replace(/#.*$/, '').trim())
    .filter(Boolean);
}

function parseManifest(content: string, source: string): { slugs: string[]; premium: string[] } {
  let raw: unknown;
  let premium: string[] = [];
  if (source === TXT_FILE) {
    raw = splitTxt(content);
  } else {
    try {
      raw = JSON.parse(content);
    } catch (e) {
      throw new ManifestError(`Invalid JSON in ${source}: ${(e as Error).message}`);
    }
    if (raw && !Array.isArray(raw) && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      const ignored = obj.premium ?? obj.premiumPlugins;
      if (Array.isArray(ignored)) {
        premium = ignored.filter((v): v is string => typeof v === 'string');
      }
      raw = obj.plugins;
      if (!Array.isArray(raw) && premium.length > 0) {
        throw new ManifestError(
          `${source} lists only premium plugins; premium entries are ignored for now`,
        );
      }
    }
    if (!Array.isArray(raw) || raw.some((v) => typeof v !== 'string')) {
      throw new ManifestError(`${source} must contain an array of plugin slugs`);
    }
  }

  const invalid = (raw as string[]).filter((slug) => !SLUG_RE.test(slug));
  if (invalid.length > 0) {
    throw new ManifestError(`Invalid plugin slug(s) in ${source}: ${invalid.join(', ')}`);
  }

  const slugs = [...new Set(raw as string[])];
  if (slugs.length > MAX_PLUGINS) {
    throw new ManifestError(`${source} lists ${slugs.length} plugins; at most ${MAX_PLUGINS} are supported`);
  }
  if (slugs.length === 0) {
    throw new ManifestError(`${source} does not list any plugins`);
  }
  return { slugs, premium };
}

/** Read the plugin manifest from the webroot. JSON wins over TXT. */
export async function readPluginManifest(
  webRoot: string,
  deps: ManifestDeps = {},
): Promise<ManifestResult> {
  const readFile = deps.readFile ?? ((p: string) => fs.readFile(p, 'utf8'));
  for (const file of [JSON_FILE, TXT_FILE]) {
    let content: string;
    try {
      content = await readFile(path.join(webRoot, file));
    } catch (e) {
      if (isNotFound(e)) continue;
      throw new ManifestError(`Could not read ${file}: ${(e as Error).message}`);
    }
    return { source: file, ...parseManifest(content, file) };
  }
  throw new ManifestError(
    `No plugin manifest found. Create ${JSON_FILE} (or ${TXT_FILE}) in the webroot.`,
  );
}
