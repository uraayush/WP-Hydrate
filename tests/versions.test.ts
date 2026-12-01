import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  parseStableCheck, parseVersionCheckDevelopment, classifyVersion,
  compareVersionsDesc, readCurrentVersion, getVersions, __clearVersionCache,
} from '../src/versions';

// The module-level cache is intentional (one Local main process). Reset it so
// each test starts from a known state.
beforeEach(() => __clearVersionCache());

const stableFixture = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures/stable-check.json'), 'utf8'));
const devFixture = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures/version-check-development.json'), 'utf8'));

describe('parseStableCheck', () => {
  it('keeps outdated+latest, drops unregistered', () => {
    const v = parseStableCheck(stableFixture);
    expect(v).toContain('6.8.3');
    expect(v).toContain('5.9.10');
    expect(v).not.toContain('4.5');
  });
});

describe('parseVersionCheckDevelopment', () => {
  it('extracts all offer versions', () => {
    expect(parseVersionCheckDevelopment(devFixture)).toEqual(
      expect.arrayContaining(['6.9-beta1', '6.8.3', '6.9-RC1']));
  });
});

describe('classifyVersion', () => {
  it('classifies beta/rc/stable', () => {
    expect(classifyVersion('6.9-beta1')).toBe('beta');
    expect(classifyVersion('6.9-RC1')).toBe('rc');
    expect(classifyVersion('6.8.3')).toBe('stable');
  });
});

describe('compareVersionsDesc', () => {
  it('sorts newest first, releases above pre-releases', () => {
    const list = ['6.7.2', '6.9-beta1', '6.8.3', '6.9', '6.9-RC1'];
    expect([...list].sort(compareVersionsDesc)).toEqual(
      ['6.9', '6.9-RC1', '6.9-beta1', '6.8.3', '6.7.2']);
  });
});

describe('readCurrentVersion', () => {
  it('parses $wp_version from version.php', async () => {
    const readFile = jest.fn().mockResolvedValue(
      "<?php\n$wp_version = '6.7.2';\n");
    expect(await readCurrentVersion('/tmp/site', readFile)).toBe('6.7.2');
  });
  it('returns null when file missing', async () => {
    const readFile = jest.fn().mockRejectedValue(new Error('ENOENT'));
    expect(await readCurrentVersion('/tmp/site', readFile)).toBeNull();
  });
});

describe('getVersions', () => {
  const mkFetch = () => jest.fn()
    .mockResolvedValueOnce({ json: async () => stableFixture })  // stable-check
    .mockResolvedValueOnce({ json: async () => devFixture });    // development

  it('merges, dedupes, sorts, prepends nightly', async () => {
    const deps = { fetch: mkFetch() as unknown as typeof fetch, now: () => 0 };
    const v = await getVersions(deps);
    expect(v[0].version).toBe('nightly');
    expect(v.some(x => x.version === '6.8.3')).toBe(true);
    expect(v.filter(x => x.version === '6.8.3').length).toBe(1);
    expect(v.find(x => x.version === '6.9-beta1')?.channel).toBe('beta');
  });

  it('caches for 1h: second call does not refetch', async () => {
    const fetchMock = mkFetch();
    const deps = { fetch: fetchMock as unknown as typeof fetch, now: () => 0 };
    await getVersions(deps);
    await getVersions(deps);
    expect(fetchMock).toHaveBeenCalledTimes(2); // both endpoints, once
  });

  it('serves stale cache on fetch failure after TTL', async () => {
    const deps1 = { fetch: mkFetch() as unknown as typeof fetch, now: () => 0 };
    await getVersions(deps1);
    const failing = jest.fn().mockRejectedValue(new Error('offline'));
    const deps2 = { fetch: failing as unknown as typeof fetch, now: () => 3_600_001 };
    const v = await getVersions(deps2);
    expect(v.some(x => x.version === '6.8.3')).toBe(true); // stale served
  });

  it('propagates error when no cache exists', async () => {
    const failing = jest.fn().mockRejectedValue(new Error('offline'));
    await expect(getVersions({ fetch: failing as unknown as typeof fetch, now: () => 0 }))
      .rejects.toThrow('offline');
  });
});
