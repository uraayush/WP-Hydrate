import { decideZipEntry } from '../src/zip-safety';

describe('decideZipEntry', () => {
  it('keeps core entries and strips the wordpress/ prefix', () => {
    expect(decideZipEntry('wordpress/wp-includes/version.php'))
      .toEqual({ keep: true, relPath: 'wp-includes/version.php' });
    expect(decideZipEntry('wordpress/wp-admin/css/restore.css'))
      .toEqual({ keep: true, relPath: 'wp-admin/css/restore.css' });
    expect(decideZipEntry('wordpress/wp-login.php'))
      .toEqual({ keep: true, relPath: 'wp-login.php' });
    expect(decideZipEntry('wp-includes/load.php'))
      .toEqual({ keep: true, relPath: 'wp-includes/load.php' });
  });

  it('drops wp-content entries even inside the zip', () => {
    expect(decideZipEntry('wordpress/wp-content/index.php').keep).toBe(false);
    expect(decideZipEntry('wordpress/wp-content/plugins/hello.php').keep).toBe(false);
    expect(decideZipEntry('wordpress/wp-content').keep).toBe(false);
  });

  it('drops non-core files', () => {
    expect(decideZipEntry('wordpress/wp-config.php').keep).toBe(false);
    expect(decideZipEntry('wordpress/.htaccess').keep).toBe(false);
    expect(decideZipEntry('wordpress/weird.php').keep).toBe(false);
    expect(decideZipEntry('not-core/readme.md').keep).toBe(false);
  });

  it('rejects zip-slip and malformed entries', () => {
    expect(decideZipEntry('wordpress/wp-admin/../../../etc/passwd').keep).toBe(false);
    expect(decideZipEntry('/etc/passwd').keep).toBe(false);
    expect(decideZipEntry('C:\\Windows\\wp-admin').keep).toBe(false);
    expect(decideZipEntry('').keep).toBe(false);
    expect(decideZipEntry('wordpress/').keep).toBe(false);
  });

  it('normalizes backslashes and trailing slashes', () => {
    expect(decideZipEntry('wordpress\\wp-includes\\x.php'))
      .toEqual({ keep: true, relPath: 'wp-includes/x.php' });
    expect(decideZipEntry('wordpress/wp-admin/').relPath).toBe('wp-admin');
  });

  it('rejects percent-encoded traversal segments', () => {
    expect(decideZipEntry('wordpress/wp-admin/%2e%2e/x.php').keep).toBe(false);
    expect(decideZipEntry('wordpress/%2e%2e/wp-admin/x.php').keep).toBe(false);
    expect(decideZipEntry('wordpress/wp-includes/%2fx.php').keep).toBe(false);
    expect(decideZipEntry('wordpress/wp-admin/%2E%2E/x.php').keep).toBe(false);
    expect(decideZipEntry('wordpress/wp-includes%5Cx.php').keep).toBe(false);
  });

  it('rejects adversarial traversal and doubled-prefix entries', () => {
    expect(decideZipEntry('wordpress/../wp-admin').keep).toBe(false);
    expect(decideZipEntry('wordpress/wordpress/wp-includes/x.php').keep).toBe(false);
    expect(decideZipEntry('./wordpress/wp-includes/x.php').keep).toBe(false);
    expect(decideZipEntry('wordpress//wp-admin/x.php').keep).toBe(false);
  });
});
