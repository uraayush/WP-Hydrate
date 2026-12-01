import * as fs from 'fs/promises';
import * as path from 'path';
import extractZip from 'extract-zip';
import { CORE_DIRS, isDeletableCoreEntry } from './core-files';
import { decideZipEntry } from './zip-safety';
import { withSiteLock, InstallInProgressError } from './site-lock';

export { InstallInProgressError };
export type InstallStage = 'download' | 'validate' | 'preflight' | 'clean' | 'extract';

export class InstallError extends Error {
  constructor(public stage: InstallStage, message: string) {
    super(`[${stage}] ${message}`);
  }
}

const VERSION_RE = /^\d+\.\d+(\.\d+)?(-beta\d+|-rc\d+)?$/;

export function zipUrlFor(version: string): string {
  if (version === 'nightly') {
    return 'https://wordpress.org/nightly-builds/wordpress-latest.zip';
  }
  if (!VERSION_RE.test(version)) {
    throw new InstallError('validate', `Invalid version string: ${version}`);
  }
  return `https://wordpress.org/wordpress-${version}.zip`;
}

export async function assertWordPressRoot(webRoot: string): Promise<void> {
  try {
    const st = await fs.stat(path.join(webRoot, 'wp-content'));
    if (!st.isDirectory()) throw new Error('wp-content is not a directory');
  } catch (e) {
    throw new InstallError(
      'preflight',
      `${webRoot} does not look like a WordPress webroot (no wp-content/ directory)`,
    );
  }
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

export interface InstallOptions {
  fetch: typeof fetch;
  tmpRoot: string;
  onProgress?: (msg: string) => void;
}

export async function installVersion(
  webRoot: string,
  version: string,
  opts: InstallOptions,
): Promise<{ filesExtracted: number }> {
  async function run(): Promise<{ filesExtracted: number }> {
    const onProgress = opts.onProgress ?? (() => {});
    let workDir = '';
    try {
      // 1. Download FIRST — no deletion until the zip is on disk.
      onProgress(`Downloading WordPress ${version}…`);
      const url = zipUrlFor(version);
      const res = await opts.fetch(url).catch((e) => {
        // Network-level failures (offline, DNS) reject the promise — surface as a named download stage.
        throw new InstallError('download', `Network error fetching ${url}: ${(e as Error).message}`);
      });
      if (!res.ok) throw new InstallError('download', `HTTP ${res.status} fetching ${url}`);
      const buf = Buffer.from(await res.arrayBuffer());
  
      workDir = await fs.mkdtemp(path.join(opts.tmpRoot, 'wp-hydrate-'));
      const zipPath = path.join(workDir, 'core.zip');
      await fs.writeFile(zipPath, buf);
  
      // 2. Validate: valid zip containing wordpress/wp-settings.php.
      onProgress('Verifying download…');
      const staging = path.join(workDir, 'staging');
      try {
        // Spec-mandated rail: extract-zip 2.0.1 materializes symlink entries as REAL
        // symlinks (fs.symlink) during extraction. Reject symlink entries up front via
        // the onEntry hook so a malicious zip can never plant a link inside staging.
        await extractZip(zipPath, {
          dir: staging,
          onEntry: (entry) => {
            const mode = (entry.externalFileAttributes >> 16) & 0o170000;
            if (mode === 0o120000) throw new Error('symlink entry rejected');
          },
        }); // throws on non-zip / zip-slip / symlink entries
      } catch (e) {
        throw new InstallError('validate', `Downloaded file is not a valid zip: ${(e as Error).message}`);
      }
      const wpRoot = path.join(staging, 'wordpress');
      try {
        await fs.access(path.join(wpRoot, 'wp-settings.php'));
      } catch {
        throw new InstallError('validate', 'Zip does not contain wordpress/wp-settings.php');
      }
  
      // 3. Preflight target.
      onProgress('Checking target directory…');
      await assertWordPressRoot(webRoot);
  
      // 4. Clean: allowlisted core only.
      onProgress('Removing old core files…');
      try {
        for (const dir of CORE_DIRS) {
          await fs.rm(path.join(webRoot, dir), { recursive: true, force: true });
        }
        for (const name of await fs.readdir(webRoot)) {
          if (isDeletableCoreEntry(name)) {
            // recursive: an allowlisted name may be a stray directory (e.g. a directory
            // named index.php), which plain fs.rm cannot remove (ERR_FS_EISDIR).
            await fs.rm(path.join(webRoot, name), { recursive: true, force: true });
          }
        }
      } catch (e) {
        throw new InstallError('clean', (e as Error).message);
      }
  
      // 5. Extract allowed entries from staging.
      onProgress(`Installing WordPress ${version}…`);
      let count = 0;
      for (const rel of await walkFiles(wpRoot)) {
        const decision = decideZipEntry(`wordpress/${rel}`);
        if (!decision.keep) continue;
        const src = path.join(wpRoot, rel);
        // Extract-zip advisory mitigation: copy only regular files; skip
        // directories/symlinks/other types that made it through staging.
        const st = await fs.lstat(src);
        if (!st.isFile()) continue;
        const dest = path.join(webRoot, decision.relPath);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.copyFile(src, dest);
        count++;
      }
      if (count < 5) {
        throw new InstallError('extract', `Only ${count} core files copied — something is wrong with the zip`);
      }
      onProgress(`WordPress ${version} installed (${count} files).`);
      return { filesExtracted: count };
    } finally {
      if (workDir) await fs.rm(workDir, { recursive: true, force: true });
    }
  }
  return withSiteLock(webRoot, run);
}
