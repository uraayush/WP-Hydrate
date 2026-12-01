import * as path from 'path';
import { ManifestError, readPluginManifest } from '../src/plugin-manifest';

function deps(files: Record<string, string>) {
  return {
    readFile: jest.fn(async (p: string) => {
      if (!(p in files)) {
        const err = new Error('ENOENT') as NodeJS.ErrnoException;
        err.code = 'ENOENT';
        throw err;
      }
      return files[p];
    }),
  };
}

describe('readPluginManifest', () => {
  it('reads slugs from a JSON object manifest in the webroot', async () => {
    const result = await readPluginManifest('/sites/demo/app/public', deps({
      [path.join('/sites/demo/app/public', 'wordpress-plugins.json')]:
        '{"plugins":["woocommerce","contact-form-7"]}',
    }));

    expect(result).toEqual({
      source: 'wordpress-plugins.json',
      slugs: ['woocommerce', 'contact-form-7'],
      premium: [],
    });
  });

  it('accepts a bare JSON array', async () => {
    const result = await readPluginManifest('/site', deps({
      [path.join('/site', 'wordpress-plugins.json')]: '["woocommerce"]',
    }));
    expect(result.slugs).toEqual(['woocommerce']);
  });

  it('falls back to a comma/newline separated TXT manifest with comments', async () => {
    const result = await readPluginManifest('/site', deps({
      [path.join('/site', 'wordpress-plugins.txt')]:
        '# required plugins\nwoocommerce,\ncontact-form-7\n  advanced-custom-fields  \n',
    }));

    expect(result).toEqual({
      source: 'wordpress-plugins.txt',
      slugs: ['woocommerce', 'contact-form-7', 'advanced-custom-fields'],
      premium: [],
    });
  });

  it('de-duplicates slugs while preserving order', async () => {
    const result = await readPluginManifest('/site', deps({
      [path.join('/site', 'wordpress-plugins.json')]:
        '{"plugins":["woocommerce","contact-form-7","woocommerce"]}',
    }));
    expect(result.slugs).toEqual(['woocommerce', 'contact-form-7']);
  });

  it('rejects unsafe or malformed slugs before any install', async () => {
    await expect(readPluginManifest('/site', deps({
      [path.join('/site', 'wordpress-plugins.json')]:
        '{"plugins":["valid-slug","../evil","foo/bar","bad slug"]}',
    }))).rejects.toBeInstanceOf(ManifestError);
  });

  it('throws a named error when no manifest exists', async () => {
    await expect(readPluginManifest('/site', deps({}))).rejects.toThrow(/wordpress-plugins/);
  });

  it('throws a named error when the JSON is malformed', async () => {
    await expect(readPluginManifest('/site', deps({
      [path.join('/site', 'wordpress-plugins.json')]: '{nope',
    }))).rejects.toBeInstanceOf(ManifestError);
  });

  it('caps the number of plugins at 50', async () => {
    const slugs = Array.from({ length: 51 }, (_, i) => `plugin-${i}`);
    await expect(readPluginManifest('/site', deps({
      [path.join('/site', 'wordpress-plugins.json')]: JSON.stringify({ plugins: slugs }),
    }))).rejects.toThrow(/50/);
  });

  it('keeps premium entries separate and does not validate them as slugs', async () => {
    const result = await readPluginManifest('/site', deps({
      [path.join('/site', 'wordpress-plugins.json')]: JSON.stringify({
        plugins: ['contact-form-7'],
        premium: ['My Premium Plugin', 'https://vendor.example/plugin.zip', '../not-a-slug'],
      }),
    }));

    expect(result.slugs).toEqual(['contact-form-7']);
    expect(result.premium).toEqual([
      'My Premium Plugin',
      'https://vendor.example/plugin.zip',
      '../not-a-slug',
    ]);
  });

  it('accepts premiumPlugins as an alias for the ignored premium array', async () => {
    const result = await readPluginManifest('/site', deps({
      [path.join('/site', 'wordpress-plugins.json')]:
        '{"plugins":["woocommerce"],"premiumPlugins":["paid-addon"]}',
    }));

    expect(result.premium).toEqual(['paid-addon']);
    expect(result.slugs).toEqual(['woocommerce']);
  });

  it('reports a clear error when the manifest only lists premium plugins', async () => {
    await expect(readPluginManifest('/site', deps({
      [path.join('/site', 'wordpress-plugins.json')]: '{"premium":["paid-addon"]}',
    }))).rejects.toThrow(/premium/i);
  });
});
