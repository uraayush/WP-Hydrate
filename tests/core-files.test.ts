import { CORE_DIRS, CORE_ROOT_FILES, isDeletableCoreEntry } from '../src/core-files';

describe('isDeletableCoreEntry', () => {
  it('allows core dirs and their contents', () => {
    expect(isDeletableCoreEntry('wp-admin')).toBe(true);
    expect(isDeletableCoreEntry('wp-includes')).toBe(true);
    expect(isDeletableCoreEntry('wp-admin/css/restore.css')).toBe(true);
    expect(isDeletableCoreEntry('wp-includes/version.php')).toBe(true);
  });

  it('allows canonical core root files', () => {
    for (const f of ['index.php', 'wp-login.php', 'wp-cron.php', 'wp-settings.php',
      'wp-blog-header.php', 'wp-load.php', 'wp-config-sample.php', 'wp-activate.php',
      'xmlrpc.php', 'wp-trackback.php', 'wp-signup.php', 'wp-mail.php',
      'wp-comments-post.php', 'wp-links-opml.php', 'license.txt', 'readme.html']) {
      expect(isDeletableCoreEntry(f)).toBe(true);
      expect(CORE_ROOT_FILES).toContain(f);
    }
  });

  it('NEVER allows wp-content, wp-config.php, .htaccess or unknown files', () => {
    expect(isDeletableCoreEntry('wp-content')).toBe(false);
    expect(isDeletableCoreEntry('wp-content/mu-plugins/seed.php')).toBe(false);
    expect(isDeletableCoreEntry('wp-content/uploads/2026/01/x.png')).toBe(false);
    expect(isDeletableCoreEntry('wp-config.php')).toBe(false);
    expect(isDeletableCoreEntry('.htaccess')).toBe(false);
    expect(isDeletableCoreEntry('my-custom-file.php')).toBe(false);
    expect(isDeletableCoreEntry('vendor/autoload.php')).toBe(false);
  });

  it('rejects traversal, absolute paths, and empty', () => {
    expect(isDeletableCoreEntry('')).toBe(false);
    expect(isDeletableCoreEntry('/wp-admin')).toBe(false);
    expect(isDeletableCoreEntry('../wp-admin')).toBe(false);
    expect(isDeletableCoreEntry('wp-admin/../../etc/passwd')).toBe(false);
    expect(isDeletableCoreEntry('C:\\wp-admin')).toBe(false);
  });

  it('NEVER allows protected names nested inside an allowed core dir', () => {
    expect(isDeletableCoreEntry('wp-admin/wp-content/mu-plugins/seed.php')).toBe(false);
    expect(isDeletableCoreEntry('wp-includes/uploads/x.png')).toBe(false);
    expect(isDeletableCoreEntry('wp-admin/wp-config.php')).toBe(false);
    expect(isDeletableCoreEntry('wp-admin/.htaccess')).toBe(false);
    expect(isDeletableCoreEntry('wp-includes/.user.ini')).toBe(false);
    expect(isDeletableCoreEntry('wp-includes/uploads')).toBe(false);
  });

  it('never lists protected entries in the allowlists', () => {
    for (const bad of ['wp-content', 'wp-config.php', '.htaccess', '.user.ini', 'uploads']) {
      expect(CORE_ROOT_FILES).not.toContain(bad);
      expect(CORE_DIRS).not.toContain(bad);
    }
  });
});
