export const CORE_DIRS: readonly string[] = ['wp-admin', 'wp-includes'];

export const CORE_ROOT_FILES: readonly string[] = [
  'index.php',
  'wp-activate.php',
  'wp-blog-header.php',
  'wp-comments-post.php',
  'wp-config-sample.php',
  'wp-cron.php',
  'wp-links-opml.php',
  'wp-load.php',
  'wp-login.php',
  'wp-mail.php',
  'wp-settings.php',
  'wp-signup.php',
  'wp-trackback.php',
  'xmlrpc.php',
  'license.txt',
  'readme.html',
];

// Belt-and-braces: even if accidentally added to an allowlist above, these
// top-level entries can never be deleted or overwritten.
const NEVER_TOUCH = new Set(['wp-content', 'wp-config.php', '.htaccess', '.user.ini', 'uploads']);

export function isDeletableCoreEntry(relPath: string): boolean {
  if (!relPath || relPath.startsWith('/') || /^[a-zA-Z]:/.test(relPath)) return false;
  const parts = relPath.split('/');
  if (parts.includes('..')) return false;
  if (parts.some((part) => NEVER_TOUCH.has(part))) return false;
  if (parts.length === 1) {
    return CORE_ROOT_FILES.includes(parts[0]) || CORE_DIRS.includes(parts[0]);
  }
  return CORE_DIRS.includes(parts[0]);
}
