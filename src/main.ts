import type { AddonMainContext } from '@getflywheel/local/main';
import * as fs from 'fs/promises';
import * as os from 'os';
import { getVersions, readCurrentVersion } from './versions';
import { installVersion, InstallInProgressError, InstallError } from './installer';
import { bindEvents, notify } from './notifications';
import { INSTALL_REQUEST_CHANNEL, PLUGINS_REQUEST_CHANNEL, PROGRESS_CHANNEL, type InstallStatus } from './channels';
import { resolveWebRoot, type SiteRef } from './site-path';
import { readPluginManifest } from './plugin-manifest';
import { installPlugins } from './plugins';

// Local constructs the add-on with `new AddonClass(context)` and passes the
// context object directly. A function declaration is required (arrow functions
// are not constructable); Local unwraps the default export before constructing.
export default function (context: AddonMainContext): void {
  bindEvents(context);

  const { dialog, ipcMain } = context.electron;

  // Reply directly to the renderer that requested the install. Local's
  // `context.events.send` is a main-side event bus and does NOT surface as an
  // `ipcRenderer.on` event, so the panel never received completion status.
  const progressFor = (event: { sender?: { send?: (channel: string, payload: unknown) => void } }) =>
    (status: InstallStatus): void => {
      const sender = event?.sender;
      if (sender && typeof sender.send === 'function') {
        try {
          sender.send(PROGRESS_CHANNEL, status);
          return;
        } catch {
          // fall through to the Local events bus as a best-effort fallback
        }
      }
      try {
        context.events.send(PROGRESS_CHANNEL, status);
      } catch {
        // status is a convenience; never let it break an install
      }
    };

  ipcMain.on(INSTALL_REQUEST_CHANNEL, async (event, site: SiteRef) => {
    const sendProgress = progressFor(event);

    const showError = (message: string): void => {
      notify('error', 'WordPress install', message);
      sendProgress({ phase: 'error', message });
      try {
        dialog.showMessageBox({
          type: 'error',
          title: 'WP Hydrate',
          message,
          buttons: ['OK'],
        });
      } catch {
        // notification already attempted; never let error reporting break the flow
      }
    };

    try {
      notify('info', 'WordPress install', 'Preparing the WordPress version chooser…');
      sendProgress({ phase: 'working', message: 'Loading available WordPress versions…' });

      // Resolve the web root from SDK data only; nothing here comes from user input.
      const webRoot = resolveWebRoot(site);
      if (!webRoot) {
        showError('Could not determine this site’s web root.');
        return;
      }

      let versions;
      let current: string | null;
      try {
        [versions, current] = await Promise.all([
          getVersions({ fetch, now: Date.now }),
          readCurrentVersion(webRoot, (p) => fs.readFile(p, 'utf8')),
        ]);
      } catch (e) {
        showError(`Could not load available WordPress versions: ${(e as Error).message}`);
        return;
      }

      if (versions.length === 0) {
        showError('No WordPress versions are available to install.');
        return;
      }

      // Show the newest versions first; cap the button count to a workable dialog.
      const CAP = 12;
      const choices = versions.slice(0, CAP);
      const labels = choices.map((v) => (v.version === 'nightly' ? 'nightly' : v.version));
      const cancelIndex = labels.length;

      sendProgress({ phase: 'working', message: 'Waiting for your version selection…' });
      const picked = await dialog.showMessageBox({
        type: 'question',
        title: 'Install WordPress core',
        message: `Choose a WordPress version for "${site?.name ?? 'this site'}"`,
        detail:
          `Current core: ${current ?? 'none (core files missing)'}\n\n` +
          `Showing ${choices.length} newest versions (stable, beta, RC, nightly).`,
        buttons: [...labels, 'Cancel'],
        defaultId: cancelIndex,
        cancelId: cancelIndex,
      });
      if (picked.response === cancelIndex) {
        sendProgress({ phase: 'idle' });
        return;
      }
      const chosen = choices[picked.response];
      if (!chosen) {
        sendProgress({ phase: 'idle' });
        return;
      }

      const runningNote =
        site?.status === 'running'
          ? '\n\nNote: this site is currently running.'
          : '';
      const confirm = await dialog.showMessageBox({
        type: 'warning',
        title: 'Confirm WordPress core install',
        message: `Install WordPress ${chosen.version} for "${site?.name ?? 'this site'}"?`,
        detail:
          `Current: ${current ?? 'none (core files missing)'} → Target: ${chosen.version}\n\n` +
          'wp-admin/, wp-includes/ and core root files will be replaced.\n' +
          'wp-content/, wp-config.php and all other files are untouched.' +
          runningNote,
        buttons: ['Install', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
      });
      if (confirm.response !== 0) {
        sendProgress({ phase: 'idle' });
        return;
      }

      notify('info', 'WordPress install', `Installing WordPress ${chosen.version}…`);
      sendProgress({ phase: 'working', message: `Installing WordPress ${chosen.version}…` });
      try {
        const result = await installVersion(webRoot, chosen.version, {
          fetch,
          tmpRoot: os.tmpdir(),
          onProgress: (m) => {
            notify('info', 'WordPress install', m);
            sendProgress({ phase: 'working', message: m });
          },
        });
        const doneMessage = `WordPress ${chosen.version} installed (${result.filesExtracted} files).`;
        notify('success', 'WordPress install', doneMessage);
        sendProgress({ phase: 'done', message: doneMessage });
      } catch (e) {
        if (e instanceof InstallInProgressError) {
          notify('info', 'WordPress install', 'An install is already running for this site.');
          sendProgress({ phase: 'error', message: 'An install is already running for this site.' });
        } else if (e instanceof InstallError) {
          showError(e.message);
        } else {
          showError((e as Error).message);
        }
      }
    } catch (e) {
      showError((e as Error).message);
    }
  });

  ipcMain.on(PLUGINS_REQUEST_CHANNEL, async (event, site: SiteRef) => {
    const sendProgress = progressFor(event);
    try {
      sendProgress({ phase: 'working', message: 'Reading the plugin manifest…' });
      const webRoot = resolveWebRoot(site);
      if (!webRoot) {
        const message = 'Could not determine this site’s web root.';
        notify('error', 'WordPress plugins', message);
        sendProgress({ phase: 'error', message });
        return;
      }

      const manifest = await readPluginManifest(webRoot);
      const premiumNote = manifest.premium.length
        ? ` (${manifest.premium.length} premium plugin${manifest.premium.length === 1 ? '' : 's'} listed, skipped for now)`
        : '';
      sendProgress({
        phase: 'working',
        message: `Installing ${manifest.slugs.length} plugin(s) from ${manifest.source}: ${manifest.slugs.join(', ')}…${premiumNote}`,
      });
      const result = await installPlugins(webRoot, manifest.slugs, {
        fetch,
        tmpRoot: os.tmpdir(),
        onProgress: (m) => {
          notify('info', 'WordPress plugins', m);
          sendProgress({ phase: 'working', message: m });
        },
      });
      const parts: string[] = [];
      if (result.installed.length) {
        parts.push(`Installed ${result.installed.length} plugin${result.installed.length === 1 ? '' : 's'}`);
      }
      if (result.skipped.length) {
        parts.push(`${result.skipped.length} already installed`);
      }
      const doneMessage = `${parts.join(', ') || 'No plugins changed'} (${result.filesExtracted} files).`;
      notify('success', 'WordPress plugins', doneMessage);
      sendProgress({ phase: 'done', message: doneMessage });
    } catch (e) {
      const message = (e as Error).message;
      notify('error', 'WordPress plugins', message);
      sendProgress({ phase: 'error', message });
      try {
        dialog.showMessageBox({
          type: 'error',
          title: 'WP Hydrate — plugins',
          message,
          buttons: ['OK'],
        });
      } catch {
        // notification and in-panel status already attempted
      }
    }
  });
}
