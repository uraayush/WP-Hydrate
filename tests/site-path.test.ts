import * as os from 'os';
import * as path from 'path';
import { resolveWebRoot } from '../src/site-path';

describe('resolveWebRoot', () => {
  it('prefers the full SDK site webRoot lookup by site id', () => {
    const getSdkSite = jest.fn().mockReturnValue({
      paths: { webRoot: '/sdk/sites/demo/app/public' },
    });

    const result = resolveWebRoot(
      { id: 'site-1', path: '~/Local Sites/old', webRoot: '/renderer/webroot' },
      { getSdkSite },
    );

    expect(getSdkSite).toHaveBeenCalledWith('site-1');
    expect(result).toBe('/sdk/sites/demo/app/public');
  });

  it('falls back to the SDK-derived site path using Local’s webRoot formula', () => {
    const result = resolveWebRoot(
      { id: 'site-2', path: '~/Local Sites/my-site' },
      { getSdkSite: () => null, homedir: () => '/Users/tester' },
    );

    expect(result).toBe(path.join('/Users/tester', 'Local Sites/my-site/app/public'));
  });

  it('uses a renderer-provided webRoot when the SDK lookup has none', () => {
    expect(resolveWebRoot(
      { id: 'site-3', webRoot: '/sites/test/app/public' },
      { getSdkSite: () => null, homedir: () => os.homedir() },
    )).toBe('/sites/test/app/public');
  });

  it('returns null when no SDK data can produce a webroot', () => {
    expect(resolveWebRoot({}, { getSdkSite: () => null })).toBeNull();
  });
});
