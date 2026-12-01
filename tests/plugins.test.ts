import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { installPlugins, PluginInstallError } from '../src/plugins';
import { installVersion } from '../src/installer';
import { InstallInProgressError } from '../src/site-lock';

const FIXTURES = path.join(__dirname, 'fixtures');

function ab(body: Buffer): ArrayBuffer {
  return body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer;
}

function fakeFetch(body: Buffer, init: { status?: number; contentLength?: string } = {}): typeof fetch {
  return jest.fn().mockResolvedValue({
    ok: (init.status ?? 200) < 400,
    status: init.status ?? 200,
    headers: { get: (name: string) => name.toLowerCase() === 'content-length' ? init.contentLength ?? null : null },
    arrayBuffer: async () => ab(body),
  }) as unknown as typeof fetch;
}

async function mkWebroot(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wp-plugin-webroot-'));
  await fs.mkdir(path.join(root, 'wp-content/mu-plugins'), { recursive: true });
  await fs.writeFile(path.join(root, 'wp-content/mu-plugins/seed.php'), '<?php // keep');
  await fs.writeFile(path.join(root, 'wp-config.php'), '<?php // keep');
  return root;
}

async function zip(name: string): Promise<Buffer> {
  return fs.readFile(path.join(FIXTURES, name));
}

describe('installPlugins', () => {
  let tmpRoot: string;
  beforeEach(async () => { tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'wp-plugin-tmp-')); });

  it('installs a validated plugin zip into wp-content/plugins/<slug>', async () => {
    const webRoot = await mkWebroot();
    const result = await installPlugins(webRoot, ['contact-form-7'], {
      fetch: fakeFetch(await zip('contact-form-7.zip')),
      tmpRoot,
    });

    expect(result.installed).toEqual(['contact-form-7']);
    expect(result.skipped).toEqual([]);
    await expect(
      fs.readFile(path.join(webRoot, 'wp-content/plugins/contact-form-7/contact-form-7.php'), 'utf8'),
    ).resolves.toContain('Plugin Name: Contact Form 7');
    await expect(
      fs.readFile(path.join(webRoot, 'wp-content/mu-plugins/seed.php'), 'utf8'),
    ).resolves.toBe('<?php // keep');
  });

  it('skips an existing plugin directory without changing its files', async () => {
    const webRoot = await mkWebroot();
    const existing = path.join(webRoot, 'wp-content/plugins/contact-form-7');
    await fs.mkdir(existing, { recursive: true });
    await fs.writeFile(path.join(existing, 'custom.php'), '<?php // my changes');

    const result = await installPlugins(webRoot, ['contact-form-7', 'other-plugin'], {
      fetch: fakeFetch(await zip('contact-form-7.zip')),
      tmpRoot,
    });

    expect(result.skipped).toEqual(['contact-form-7']);
    expect(result.installed).toEqual(['other-plugin']);
    await expect(fs.readFile(path.join(existing, 'custom.php'), 'utf8'))
      .resolves.toBe('<?php // my changes');
  });

  it('uses the API stable download link when the unversioned latest zip has no plugin files', async () => {
    const webRoot = await mkWebroot();
    const apiUrl = 'https://api.wordpress.org/plugins/info/1.2/?action=plugin_information&request%5Bslug%5D=bunnycdn';
    const stableUrl = 'https://downloads.wordpress.org/plugin/bunnycdn.3.1.1.zip';
    const latestUrl = 'https://downloads.wordpress.org/plugin/bunnycdn.zip';

    const fetchPlugin = jest.fn(async (input: unknown) => {
      const url = String(input);
      const ok = { ok: true, status: 200, headers: { get: () => null } };
      if (url === apiUrl) {
        return { ...ok, json: async () => ({ slug: 'bunnycdn', version: '3.1.1', download_link: stableUrl }) };
      }
      if (url === stableUrl) {
        return { ...ok, arrayBuffer: async () => ab(await zip('bunnycdn-stable.zip')) };
      }
      if (url === latestUrl) {
        return { ...ok, arrayBuffer: async () => ab(await zip('bunnycdn-latest.zip')) };
      }
      throw new Error(`unexpected URL ${url}`);
    }) as unknown as typeof fetch;

    const result = await installPlugins(webRoot, ['bunnycdn'], { fetch: fetchPlugin, tmpRoot });

    expect(result.installed).toEqual(['bunnycdn']);
    await expect(
      fs.readFile(path.join(webRoot, 'wp-content/plugins/bunnycdn/bunnycdn.php'), 'utf8'),
    ).resolves.toContain('Plugin Name:');
    expect(jest.mocked(fetchPlugin).mock.calls.map(([input]) => String(input))).toEqual([apiUrl, stableUrl]);
  });

  it('reports a download-stage error and writes nothing on HTTP failure', async () => {
    const webRoot = await mkWebroot();
    await expect(installPlugins(webRoot, ['contact-form-7'], {
      fetch: fakeFetch(Buffer.from(''), { status: 404 }),
      tmpRoot,
    })).rejects.toMatchObject({ stage: 'download' });

    await expect(fs.access(path.join(webRoot, 'wp-content/plugins/contact-form-7'))).rejects.toThrow();
  });

  it('reports a validate-stage error and writes nothing for a corrupt zip', async () => {
    const webRoot = await mkWebroot();
    await expect(installPlugins(webRoot, ['contact-form-7'], {
      fetch: fakeFetch(Buffer.from('not a zip')),
      tmpRoot,
    })).rejects.toMatchObject({ stage: 'validate' });

    await expect(fs.access(path.join(webRoot, 'wp-content/plugins/contact-form-7'))).rejects.toThrow();
  });

  it('rejects a zip containing a symlink entry', async () => {
    const webRoot = await mkWebroot();
    await expect(installPlugins(webRoot, ['evil-plugin'], {
      fetch: fakeFetch(await zip('evil-plugin.zip')),
      tmpRoot,
    })).rejects.toBeInstanceOf(PluginInstallError);

    await expect(fs.access(path.join(webRoot, 'wp-content/plugins/evil-plugin'))).rejects.toThrow();
  });

  it('rejects a zip with no Plugin Name header', async () => {
    const webRoot = await mkWebroot();
    await expect(installPlugins(webRoot, ['no-header'], {
      fetch: fakeFetch(await zip('no-header.zip')),
      tmpRoot,
    })).rejects.toMatchObject({ stage: 'validate' });
  });

  it('rejects an oversized download before writing anything', async () => {
    const webRoot = await mkWebroot();
    await expect(installPlugins(webRoot, ['contact-form-7'], {
      fetch: fakeFetch(await zip('contact-form-7.zip'), { contentLength: '999999999' }),
      tmpRoot,
      maxBytes: 1024,
    })).rejects.toMatchObject({ stage: 'download' });

    await expect(fs.access(path.join(webRoot, 'wp-content/plugins/contact-form-7'))).rejects.toThrow();
  });

  it('cleans up temporary files after success and failure', async () => {
    const webRoot = await mkWebroot();
    await installPlugins(webRoot, ['contact-form-7'], {
      fetch: fakeFetch(await zip('contact-form-7.zip')),
      tmpRoot,
    });
    await expect(installPlugins(webRoot, ['no-header'], {
      fetch: fakeFetch(await zip('no-header.zip')),
      tmpRoot,
    })).rejects.toBeInstanceOf(PluginInstallError);
    expect(await fs.readdir(tmpRoot)).toEqual([]);
  });

  it('shares the per-site lock with core installs', async () => {
    const webRoot = await mkWebroot();
    await fs.mkdir(path.join(webRoot, 'wp-admin'), { recursive: true });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const core = installVersion(webRoot, '6.8.3', {
      fetch: jest.fn().mockImplementation(async () => {
        await gate;
        return {
          ok: true, status: 200, headers: { get: () => null },
          arrayBuffer: async () => ab(await zip('core.zip')),
        };
      }) as unknown as typeof fetch,
      tmpRoot,
    });

    await expect(installPlugins(webRoot, ['contact-form-7'], {
      fetch: fakeFetch(await zip('contact-form-7.zip')),
      tmpRoot,
    })).rejects.toBeInstanceOf(InstallInProgressError);

    release();
    await core;
  });
});
