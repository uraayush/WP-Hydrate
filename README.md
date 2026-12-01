# WP Hydrate

A [Local](https://localwp.com) add-on to install or switch any WordPress core version (stable, beta, RC, or `nightly`) and install git-excluded plugins from a manifest — without ever touching `wp-content/`.

## Why WP Hydrate?

Many WordPress teams keep Git repositories clean by tracking only custom themes/plugins and excluding WordPress core (`wp-admin/`, `wp-includes/`, root core files) and WordPress.org plugins. When you clone a repo into Local—or need to test an older release, beta, RC, or nightly—hydrating the site manually is tedious and error-prone.

**WP Hydrate** adds a dedicated **Tools → WP Hydrate** panel to every Local site so you can:

- **Install or switch WordPress core** to any recent stable, beta, RC, or `nightly` build directly from [wordpress.org](https://wordpress.org).
- **Install missing WordPress.org plugins** listed in a committed `wordpress-plugins.json` (or `wordpress-plugins.txt`) manifest in the site's webroot.
- **Keep your custom files untouched** — `wp-content/`, `wp-config.php`, `.htaccess`, `uploads/`, and `mu-plugins/` are strictly protected.

## Requirements

- [Local](https://localwp.com) `>= 9.0.0` (macOS, Windows, or Linux)

## Installation

### From a GitHub Release (recommended)

1. Open the [**Releases**](https://github.com/uraayush/WP-Hydrate/releases) page and expand **Assets** on the latest release.
2. Download `local-addon-wp-hydrate-<version>.tgz` *(do **not** download GitHub's auto-generated "Source code" zip/tar.gz — those do not include compiled files or bundled dependencies)*.
3. Open **Local** → **Add-ons** → **Installed**.
4. Click **Install from disk** and select the downloaded `local-addon-wp-hydrate-<version>.tgz` file.
5. Enable **WP Hydrate** in the add-ons list, then quit and relaunch Local if prompted.

### From Source

```bash
git clone https://github.com/uraayush/WP-Hydrate.git
cd WP-Hydrate
npm install
npm run package   # builds dist/local-addon-wp-hydrate-<version>.tgz
```

Then install the generated `.tgz` via **Add-ons → Installed → Install from disk** in Local.

## Usage

Open any site in Local and go to **Tools → WP Hydrate**.

### 1. Install or switch WordPress core

1. Click **Choose WordPress version…**.
2. Pick a version from the dialog (displays the 12 newest versions across stable, beta, RC, and `nightly`, along with your currently installed core version).
3. Review the confirmation prompt and click **Install**.

Progress streams directly in the **WP Hydrate** panel until completion.

### 2. Install plugins from a manifest

Commit a manifest file to your site's webroot (the directory containing `wp-config.php`), then click **Install plugins**.

#### `wordpress-plugins.json` (recommended)

```json
{
  "plugins": ["woocommerce", "contact-form-7", "advanced-custom-fields"],
  "premium": [
    "My Premium Plugin — install manually",
    "https://vendor.example/private-plugin.zip"
  ]
}
```

- A bare JSON array (`["woocommerce", "contact-form-7"]`) is also supported.
- Use WordPress.org **slugs** (the last segment of `https://wordpress.org/plugins/<slug>/`), not display titles.
- Entries under `premium` (or `premiumPlugins`) are acknowledged in the panel status and skipped, so you can still document paid/private plugins alongside free ones.

#### `wordpress-plugins.txt` (fallback)

Used only when `wordpress-plugins.json` is not present. Supports comma- or newline-separated slugs and `#` comments:

```txt
# plugins required by this site
woocommerce,
contact-form-7
advanced-custom-fields
```

Ready-to-copy sample manifests live in [`examples/`](examples/) (see [`examples/README.md`](examples/README.md)), and the full manifest specification is in [`docs/plugin-install.md`](docs/plugin-install.md).

## Safety Guarantees

WP Hydrate is built to be safe on real project sites:

- **Allowlist-only core replacement:** Core installs only remove canonical core paths (`wp-admin/`, `wp-includes/`, and known root core files). Custom root files, `wp-config.php`, and `.htaccess` are never deleted.
- **Hard `wp-content/` exclusion:** Core installs drop any delete or extract path touching `wp-content/`. Your themes, uploads, `mu-plugins/`, and custom plugins stay intact.
- **Existing plugins are never overwritten:** Plugin installs only add missing `wp-content/plugins/<slug>/` directories and skip any plugin that is already present.
- **Download & verify before writing:** Core and plugin zips are downloaded to a temp folder and validated (readable archive, expected structure, plugin header check) before anything in your site is modified. A bad or failed download aborts cleanly.
- **Zip-slip & symlink defense:** Archive entries with path traversal (`..`), absolute paths, or symlink entries are rejected before extraction.
- **SDK-resolved paths & per-site lock:** Target paths always come from Local's site metadata (never user text input), and core/plugin installs share a per-site lock so operations cannot collide.

## Good to Know

- **Files only:** WP Hydrate only places files — it does not modify your database, run WP database upgrades, restart services, or activate plugins. Activate newly installed plugins from `/wp-admin` (or WP-CLI) as usual.
- **Plugin versions:** Manifest installs fetch the latest stable release for each slug from the WordPress.org Plugin API. Version pinning and private/premium plugin downloads are not yet supported.
- **Manifest persistence:** `wordpress-plugins.json` and `wordpress-plugins.txt` are outside the core allowlist, so they survive WordPress core reinstalls.

## Development & Contributing

See [docs/development.md](docs/development.md) for the local dev setup, symlinking into Local, packaging `.tgz` releases, running unit tests, and the manual QA checklist.

## Author

Created by **Aayush**.
