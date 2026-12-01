# Development & Maintenance Guide

Developer workflow, packaging, automated tests, and manual Local GUI QA checklist for **WP Hydrate** (`local-addon-wp-hydrate`).

## Local development

```bash
npm install
npm run watch   # continuous TypeScript compile (src/ -> lib/)
```

For a one-shot compile instead of the watcher:

```bash
npm run build
```

### Architecture notes

Local loads two entry points declared in `package.json`:

- `lib/main.js` — Electron main process (IPC handlers, native dialogs, core/plugin download & extraction).
- `lib/renderer.js` — Per-site UI registration (`siteInfoToolsItem` hook under **Tools → WP Hydrate**).

Both are constructable default-export functions that Local instantiates with `new AddonClass(context)`. Local discovers add-ons from `package.json` (via the `"local-addon"` keyword); `manifest.json` is informational only.

### Symlinking into Local

After building, symlink the repo into Local's add-ons directory:

**macOS:**
```bash
mkdir -p "$HOME/Library/Application Support/Local/addons"
ln -sfn "$PWD" "$HOME/Library/Application Support/Local/addons/local-addon-wp-hydrate"
```

**Windows (PowerShell):**
```powershell
New-Item -ItemType Directory -Force "$env:APPDATA\Local\addons"
New-Item -ItemType SymbolicLink -Path "$env:APPDATA\Local\addons\local-addon-wp-hydrate" -Target (Get-Location)
```

**Linux:**
```bash
mkdir -p "$HOME/.config/Local/addons"
ln -sfn "$PWD" "$HOME/.config/Local/addons/local-addon-wp-hydrate"
```

Fully quit Local (⌘Q on macOS) and relaunch. Enable **WP Hydrate** under **Add-ons → Installed** if prompted.

## Packaging a release (`.tgz`)

```bash
npm run package   # -> dist/local-addon-wp-hydrate-<version>.tgz
```

`scripts/make-release-tgz.sh` compiles `src/` → `lib/` and runs `npm pack` to produce a standard gzipped npm tarball containing only runtime files (`package.json`, `icon.svg`, `manifest.json`, `README.md`, `lib/`, and bundled production `node_modules` via `bundledDependencies`).

Local's **Install from disk** requires a `.tgz` tarball (not `.zip`) and does not run `npm install` on installed add-ons.

Bump `version` in `package.json` and `manifest.json` before tagging a release (`dist/` is gitignored).

### Publishing a GitHub Release

`.github/workflows/release.yml` runs automatically whenever you publish a GitHub Release:

1. Bump `version` in `package.json`, `package-lock.json`, and `manifest.json` and push to `main`.
2. On GitHub, go to **Releases → Draft a new release**, create a tag (e.g. `v1.0.0`), and click **Publish release**.
3. GitHub Actions runs `npm ci`, `npm test`, and `npm run package`, then automatically attaches `local-addon-wp-hydrate-<version>.tgz` to the release assets.

## Automated tests

```bash
npm test
bash tests/helpers/make-fixtures.sh        # rebuilds mock core zips
bash tests/helpers/make-plugin-fixtures.sh # rebuilds mock plugin zips
npm test
```

`tests/helpers/make-fixtures.sh` builds the mock release zip fixtures used by the unit-test suites (including `symlink-core.zip`, a malicious-zip fixture with a symlink entry used by the zip-safety regression tests).

## Manual QA matrix — PENDING HUMAN

Run these steps inside the Local GUI against a scratch site before cutting a release. **These are intentionally unchecked** — do not mark them complete without running them in Local.

Setup: create a scratch site named `wp-hydrate-test` in Local.

- [ ] **Case 1 — Downgrade:** start site, open **Tools → WP Hydrate**, install an older stable (e.g., 6.7.2 from 6.8.x). Verify `wp-admin/` matches a known-good 6.7.2 (spot-check `wp-admin/about.php` version strings) and no stale file from 6.8 remains.
- [ ] **Case 2 — Fresh clone:** make a second site, stop it, delete `public/wp-admin`, `public/wp-includes`, and core root files (keep `wp-content`, `wp-config.php`) — simulate a git clone. Install current stable. Start site; `/wp-admin` loads.
- [ ] **Case 3 — Beta/RC + nightly:** install a beta (or RC) if listed, then `nightly`. Both complete with success notifications; site still boots.
- [ ] **Case 4 — `wp-content` integrity:** before install run
      `find <webroot>/wp-content -type f -exec shasum {} + | sort > /tmp/wpcontent-before.txt`;
      after install repeat to `/tmp/wpcontent-after.txt`;
      `diff /tmp/wpcontent-before.txt /tmp/wpcontent-after.txt` → expect empty.
- [ ] **Case 5 — Offline:** disconnect network, pick a version, confirm Install → expect error notification naming stage `download`, and `wp-admin/` still intact.
- [ ] **Case 6 — Running vs stopped:** run cases 1 and 2 both with the site running and stopped.
- [ ] **Case 7 — Race:** click an install action twice quickly → only one install runs; the second click is ignored/disabled or reports "already running".
- [ ] **Case 8 — Plugin install:** add `wordpress-plugins.json` to a scratch site's webroot, click **Install plugins** → panel shows each stage and ends with `✓ Installed N plugins`; the plugins appear in wp-admin Plugins.
- [ ] **Case 9 — Plugin re-run:** click **Install plugins** again → counts show the plugins as already installed/skipped; files inside the plugin directories are unchanged.
- [ ] **Case 10 — Plugin safety:** delete one plugin directory, place a marker file in `wp-content/mu-plugins/`, then install → only the missing plugin is reinstalled; the marker and all other plugin directories are untouched.
- [ ] **Fix any failures, re-run affected unit tests, commit fixes** (record outcome after running).
