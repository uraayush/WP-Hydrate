import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import {
  zipUrlFor, assertWordPressRoot, installVersion,
  InstallError, InstallInProgressError,
} from '../src/installer';

const fixtureZip = path.join(__dirname, 'fixtures/core.zip');
const symlinkFixtureZip = path.join(__dirname, 'fixtures/symlink-core.zip');

async function mkWebroot(): Promise<string> {
  const webRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wp-webroot-'));
  await fs.mkdir(path.join(webRoot, 'wp-content/mu-plugins'), { recursive: true });
  await fs.mkdir(path.join(webRoot, 'wp-admin'), { recursive: true });
  await fs.writeFile(path.join(webRoot, 'wp-content/mu-plugins/seed.php'), '<?php // mine');
  await fs.writeFile(path.join(webRoot, 'wp-content/uploads.txt'), 'uploads note');
  await fs.writeFile(path.join(webRoot, 'wp-admin/stale-from-6.9.php'), '<?php // stale');
  await fs.writeFile(path.join(webRoot, 'wp-config.php'), '<?php // do not touch');
  await fs.writeFile(path.join(webRoot, 'my-custom-file.php'), '<?php // mine');
  return webRoot;
}

function fakeFetch(body: Buffer): typeof fetch {
  return jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength),
  }) as unknown as typeof fetch;
}

describe('zipUrlFor', () => {
  it('builds release and nightly urls', () => {
    expect(zipUrlFor('6.8.3')).toBe('https://wordpress.org/wordpress-6.8.3.zip');
    expect(zipUrlFor('6.9-beta1')).toBe('https://wordpress.org/wordpress-6.9-beta1.zip');
    expect(zipUrlFor('nightly')).toBe('https://wordpress.org/nightly-builds/wordpress-latest.zip');
  });
  it('rejects malformed versions', () => {
    expect(() => zipUrlFor('../../etc/passwd')).toThrow(InstallError);
    expect(() => zipUrlFor('6.8')).not.toThrow();
  });
});

describe('assertWordPressRoot', () => {
  it('passes for a webroot with wp-content dir', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wp-root-'));
    await fs.mkdir(path.join(dir, 'wp-content'));
    await expect(assertWordPressRoot(dir)).resolves.toBeUndefined();
  });
  it('throws preflight error when wp-content missing', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wp-root-'));
    await expect(assertWordPressRoot(dir)).rejects.toThrow(/wp-content/);
  });
});

describe('installVersion', () => {
  let tmpRoot: string;
  beforeEach(async () => { tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wp-tmp-')); });

  it('installs core files, preserves wp-content and non-core files', async () => {
    const webRoot = await mkWebroot();
    const zip = await fs.readFile(fixtureZip);
    const result = await installVersion(webRoot, '6.8.3', {
      fetch: fakeFetch(zip), tmpRoot,
    });
    expect(result.filesExtracted).toBeGreaterThanOrEqual(5);
    // installed
    await expect(fs.readFile(path.join(webRoot, 'wp-admin/install.php'), 'utf8'))
      .resolves.toContain('install');
    await expect(fs.readFile(path.join(webRoot, 'wp-includes/version.php'), 'utf8'))
      .resolves.toContain('6.8.3');
    // stale file from previous core is gone
    await expect(fs.access(path.join(webRoot, 'wp-admin/stale-from-6.9.php')))
      .rejects.toThrow();
    // untouched: wp-content, wp-config.php, custom file
    expect(await fs.readFile(path.join(webRoot, 'wp-content/mu-plugins/seed.php'), 'utf8'))
      .toBe('<?php // mine');
    expect(await fs.readFile(path.join(webRoot, 'wp-config.php'), 'utf8'))
      .toBe('<?php // do not touch');
    expect(await fs.readFile(path.join(webRoot, 'my-custom-file.php'), 'utf8'))
      .toBe('<?php // mine');
    // zip's wp-content entry was NOT extracted
    await expect(fs.access(path.join(webRoot, 'wp-content/plugins/hello/hello.php')))
      .rejects.toThrow();
  });

  it('fresh-clone case: installs into a webroot with zero core files', async () => {
    const webRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wp-clone-'));
    await fs.mkdir(path.join(webRoot, 'wp-content'), { recursive: true });
    const zip = await fs.readFile(fixtureZip);
    const r = await installVersion(webRoot, '6.8.3', { fetch: fakeFetch(zip), tmpRoot });
    expect(r.filesExtracted).toBeGreaterThanOrEqual(5);
  });

  it('download HTTP failure deletes nothing and reports stage=download', async () => {
    const webRoot = await mkWebroot();
    const failing = jest.fn().mockResolvedValue({ ok: false, status: 404 }) as unknown as typeof fetch;
    await expect(installVersion(webRoot, '9.9.9', { fetch: failing, tmpRoot }))
      .rejects.toMatchObject({ stage: 'download' });
    await expect(fs.readFile(path.join(webRoot, 'wp-admin/stale-from-6.9.php'), 'utf8'))
      .resolves.toContain('stale'); // original core intact
  });

  it('network-level fetch failure rejects with stage=download and keeps webroot intact', async () => {
    const webRoot = await mkWebroot();
    const failing = jest.fn().mockRejectedValue(new TypeError('fetch failed')) as unknown as typeof fetch;
    await expect(installVersion(webRoot, '6.8.3', { fetch: failing, tmpRoot }))
      .rejects.toMatchObject({ stage: 'download' });
    // Nothing was deleted before the download completed — original core intact.
    await expect(fs.readFile(path.join(webRoot, 'wp-admin/stale-from-6.9.php'), 'utf8'))
      .resolves.toContain('stale');
  });

  it('corrupt zip aborts at stage=validate, original core intact', async () => {
    const webRoot = await mkWebroot();
    await expect(installVersion(webRoot, '6.8.3', {
      fetch: fakeFetch(Buffer.from('not a zip')), tmpRoot,
    })).rejects.toMatchObject({ stage: 'validate' });
    await expect(fs.readFile(path.join(webRoot, 'wp-admin/stale-from-6.9.php'), 'utf8'))
      .resolves.toContain('stale');
  });

  it('rejects the second concurrent install for the same webroot', async () => {
    const webRoot = await mkWebroot();
    const zip = await fs.readFile(fixtureZip);
    let release!: () => void;
    const gate = new Promise<void>((res) => { release = res; });
    const slowFetch = jest.fn().mockImplementation(async () => {
      await gate;
      return { ok: true, status: 200, arrayBuffer: async () =>
        zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) };
    }) as unknown as typeof fetch;
    const first = installVersion(webRoot, '6.8.3', { fetch: slowFetch, tmpRoot });
    // Lexical variant of the same webroot must hit the same lock key (path.resolve).
    await expect(installVersion(webRoot + '/', '6.8.3', {
      fetch: fakeFetch(zip), tmpRoot,
    })).rejects.toThrow(InstallInProgressError);
    release();
    await first;
  });

  it('cleans up temp dir after success', async () => {
    const webRoot = await mkWebroot();
    const zip = await fs.readFile(fixtureZip);
    await installVersion(webRoot, '6.8.3', { fetch: fakeFetch(zip), tmpRoot });
    const leftovers = await fs.readdir(tmpRoot);
    expect(leftovers).toEqual([]);
  });

  it('rejects a zip containing a symlink entry at stage=validate and keeps webroot intact', async () => {
    const webRoot = await mkWebroot();
    const symlinkZip = await fs.readFile(symlinkFixtureZip);
    await expect(installVersion(webRoot, '6.8.3', {
      fetch: fakeFetch(symlinkZip), tmpRoot,
    })).rejects.toMatchObject({ stage: 'validate' });
    // Nothing was cleaned or extracted — original core intact.
    await expect(fs.readFile(path.join(webRoot, 'wp-admin/stale-from-6.9.php'), 'utf8'))
      .resolves.toContain('stale');
    await expect(fs.access(path.join(webRoot, 'wp-admin/install.php'))).rejects.toThrow();
  });

  it('succeeds when an allowlisted core root name is a directory (EISDIR clean regression)', async () => {
    const webRoot = await mkWebroot();
    // Stray directory masquerading as an allowlisted core root file (e.g. index.php).
    await fs.mkdir(path.join(webRoot, 'index.php'));
    const zip = await fs.readFile(fixtureZip);
    const result = await installVersion(webRoot, '6.8.3', { fetch: fakeFetch(zip), tmpRoot });
    expect(result.filesExtracted).toBeGreaterThanOrEqual(5);
    await expect(fs.readFile(path.join(webRoot, 'wp-admin/install.php'), 'utf8'))
      .resolves.toContain('install');
    // Stray dir was cleaned via recursive rm; the path no longer exists as a directory.
    await expect(fs.access(path.join(webRoot, 'index.php'))).rejects.toThrow();
  });

  it('rejects with stage=clean when allowlisted cleanup fails', async () => {
    const webRoot = await mkWebroot();
    await fs.mkdir(path.join(webRoot, 'index.php'));
    // Remove write permission so the allowlisted cleanup cannot proceed.
    await fs.chmod(webRoot, 0o500);
    try {
      const zip = await fs.readFile(fixtureZip);
      await expect(installVersion(webRoot, '6.8.3', { fetch: fakeFetch(zip), tmpRoot }))
        .rejects.toMatchObject({ stage: 'clean' });
    } finally {
      await fs.chmod(webRoot, 0o700);
      await fs.rm(webRoot, { recursive: true, force: true });
    }
  });
});
