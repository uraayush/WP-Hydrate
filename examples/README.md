# Dummy plugin manifest examples

These are ready-to-copy examples for the **Install plugins** action. They use
real WordPress.org slugs so the example works as-is; replace them with the
slugs your site needs.

- [`wordpress-plugins.json`](wordpress-plugins.json) — preferred format. It also
  has a `premium` array for paid/private plugins.
- [`wordpress-plugins.txt`](wordpress-plugins.txt) — plain-text fallback (no
  premium section; use JSON if you need one).

The `premium` array is for plugins that must be downloaded from somewhere other
than wordpress.org. The add-on **lists them in the panel status but skips them
for now** — they are never downloaded, validated as slugs, or installed. You can
use free-form labels or URLs there; `premiumPlugins` is accepted as an alias.

## Try it

1. Copy one file into your Local site's webroot (the folder containing
   `wp-config.php`), keeping its filename:

   ```bash
   cp examples/wordpress-plugins.json "/Users/you/Local Sites/my-site/app/public/"
   ```

   (If you copy the `.txt` version instead, don't also copy the `.json` file —
   JSON wins when both exist.)

2. In Local, open **WP Hydrate** for that site and click
   **Install plugins**.

3. The panel streams progress and ends with something like:

   ```txt
   ✓ Installed 3 plugins (412 files).
   ```

   Run it again and the same plugins are reported as already installed
   (skipped) — nothing in their directories is overwritten.

A slug is the last part of a wordpress.org plugin URL:
`https://wordpress.org/plugins/contact-form-7/` → `contact-form-7`.

See [../docs/plugin-install.md](../docs/plugin-install.md) for the full rules.
