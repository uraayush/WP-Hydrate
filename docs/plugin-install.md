# Installing Plugins

The **Install plugins** button in the WP Hydrate panel installs the
latest stable versions of the WordPress.org plugins listed in a manifest in the
site's webroot. It first resolves each slug's stable `download_link` through the
WordPress.org plugin API, then falls back to the unversioned `slug.zip` download
if that lookup is unavailable. This is useful when your repository intentionally
excludes `wp-content/plugins/`.

> Want a dummy example to start from? Copy
> [`examples/wordpress-plugins.json`](../examples/wordpress-plugins.json) (or
> [`examples/wordpress-plugins.txt`](../examples/wordpress-plugins.txt)) into the
> webroot and click **Install plugins**. See [`examples/README.md`](../examples/README.md).

## Manifest

Put one of these files in the webroot (the directory containing `wp-config.php`):

### `wordpress-plugins.json` (preferred)

```json
{
  "plugins": ["woocommerce", "contact-form-7", "advanced-custom-fields"]
}
```

A bare array works too:

```json
["woocommerce", "contact-form-7"]
```

Premium/private plugins can be listed separately. They are acknowledged in the
panel status but **ignored for now** — no download, no install, no slug
validation:

```json
{
  "plugins": ["contact-form-7"],
  "premium": [
    "My Premium Plugin — install manually",
    "https://vendor.example/private-plugin.zip"
  ]
}
```

`premiumPlugins` is accepted as an alias for `premium`. If a manifest has only
premium entries, the add-on reports that there are no installable plugins.

### `wordpress-plugins.txt` (fallback)

```txt
# plugins required by this site
woocommerce,
contact-form-7
advanced-custom-fields
```

JSON is read first; TXT is used only if the JSON file is absent.

## Rules

- Use **WordPress.org slugs**, not display titles. The slug is the last part of
  the plugin's wordpress.org URL, e.g. `contact-form-7` for
  `https://wordpress.org/plugins/contact-form-7/`.
- Only the latest version is installed. Version pinning is not supported yet.
- Slugs must match `^[a-z0-9][a-z0-9-]{0,100}$`. Invalid entries abort the
  install with an error naming them.
- Duplicates are removed; at most 50 plugins are supported.
- A missing or malformed manifest is reported in the panel — nothing is changed.

## What the installer does

1. Resolves the webroot from Local's SDK site data (never from user input).
2. Reads and validates the manifest.
3. Downloads every plugin zip into a temporary directory and validates it:
   HTTP success, size limit, readable zip, no symlink entries, one plugin
   directory, and a PHP file with a `Plugin Name:` header.
4. Only after **all** plugins validate, copies each one into
   `wp-content/plugins/<slug>/`.
5. Reports installed and skipped counts and cleans up the temp directory.

Safety guarantees:

- Existing plugin directories are **skipped**, never replaced or deleted.
- `wp-content/mu-plugins/`, uploads, unlisted plugins, `wp-config.php` and
  `.htaccess` are never touched.
- Core installs and plugin installs share a per-site lock and cannot overlap.
- The manifest is not part of the core allowlist, so a core reinstall preserves it.

After installation, activate plugins from the WordPress dashboard as usual —
the add-on only places files.

## Status messages

The panel shows the same spinner/status area for both actions:

- `Reading the plugin manifest…`
- `Downloading <slug>…` / `Validating <slug>…` / `<slug>: installed.`
- `✓ Installed N plugins (N files).` — success
- `⚠ <reason>` — failure, with the failing stage named in the message
