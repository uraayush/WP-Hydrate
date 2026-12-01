import type { AddonRendererContext } from '@getflywheel/local/renderer';
import { INSTALL_REQUEST_CHANNEL, PLUGINS_REQUEST_CHANNEL, PROGRESS_CHANNEL, type InstallStatus } from './channels';

interface SiteRef {
  id?: string;
  name?: string;
  path?: string;
  paths?: { webRoot?: string };
  status?: string;
}

interface SiteInfoToolsItem {
  menuItem: string;
  path: string;
  render: (props: { site?: SiteRef }) => unknown;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function sitePayload(site: SiteRef | undefined): Record<string, string> {
  // Send only plain primitive fields. Local's site object is a MobX model with
  // methods/observables that Electron cannot structured-clone over IPC.
  return {
    id: asString(site?.id),
    name: asString(site?.name),
    path: asString(site?.path),
    webRoot: asString(site?.paths?.webRoot),
    status: asString(site?.status),
  };
}

const SPINNER_CSS = [
  '@keyframes wp-hydrate-spin { to { transform: rotate(360deg); } }',
  '.wp-hydrate-spinner { display:inline-block; width:16px; height:16px;',
  '  border:2px solid #d6d9dc; border-top-color:#21759b; border-radius:50%;',
  '  animation:wp-hydrate-spin .8s linear infinite; margin-right:10px;',
  '  vertical-align:middle; }',
  '.wp-hydrate-status { display:flex; align-items:center; margin:12px 0;',
  '  font-size:13px; color:#3c434a; }',
].join('');

// Local constructs the renderer add-on with `new AddonClass(context)`. This is
// where per-site UI is registered; the main entry point runs the install.
export default function (context: AddonRendererContext): void {
  const { React, electron, notifier, hooks } = context;
  const { ipcRenderer } = electron;

  const HydratePanel = (props: { site?: SiteRef }): unknown => {
    const [status, setStatus] = React.useState<InstallStatus>({ phase: 'idle' });

    React.useEffect(() => {
      const onProgress = (_event: unknown, next: InstallStatus): void => {
        if (next && typeof next.phase === 'string') setStatus(next);
      };
      ipcRenderer.on(PROGRESS_CHANNEL, onProgress);
      return () => {
        ipcRenderer.removeListener(PROGRESS_CHANNEL, onProgress);
      };
    }, []);

    const site = props?.site;
    const busy = status.phase === 'working';

    const onInstall = (): void => {
      setStatus({ phase: 'working', message: 'Opening the WordPress version chooser…' });
      try {
        notifier.notify({ title: 'WP Hydrate', message: 'Opening the WordPress version chooser…' });
        ipcRenderer.send(INSTALL_REQUEST_CHANNEL, sitePayload(site));
      } catch (e) {
        setStatus({ phase: 'error', message: `Could not start the install: ${(e as Error).message}` });
      }
    };

    const onInstallPlugins = (): void => {
      setStatus({ phase: 'working', message: 'Reading the plugin manifest…' });
      try {
        notifier.notify({ title: 'WP Hydrate', message: 'Installing plugins…' });
        ipcRenderer.send(PLUGINS_REQUEST_CHANNEL, sitePayload(site));
      } catch (e) {
        setStatus({ phase: 'error', message: `Could not start the plugin install: ${(e as Error).message}` });
      }
    };

    const statusView =
      status.phase === 'idle'
        ? null
        : React.createElement(
            'div',
            { className: 'wp-hydrate-status' },
            status.phase === 'working'
              ? React.createElement('span', { className: 'wp-hydrate-spinner' })
              : React.createElement('span', null, status.phase === 'done' ? '✓ ' : '⚠ '),
            React.createElement('span', null, status.message),
          );

    const label =
      status.phase === 'done'
        ? 'Install another version…'
        : status.phase === 'error'
          ? 'Try again…'
          : 'Choose WordPress version…';

    return React.createElement(
      'div',
      { style: { padding: '16px' } },
      React.createElement('style', null, SPINNER_CSS),
      React.createElement('h2', null, 'WP Hydrate'),
      React.createElement(
        'p',
        null,
        'Install any WordPress core version into this site without touching wp-content, wp-config.php or uploads.',
      ),
      statusView,
      React.createElement(
        'button',
        { type: 'button', onClick: onInstall, disabled: busy },
        label,
      ),
      React.createElement('hr', { style: { margin: '16px 0', border: 0, borderTop: '1px solid #d6d9dc' } }),
      React.createElement(
        'p',
        null,
        'Or install the latest plugins listed in wordpress-plugins.json (or .txt) in the webroot.',
      ),
      React.createElement(
        'button',
        { type: 'button', onClick: onInstallPlugins, disabled: busy },
        'Install plugins',
      ),
    );
  };

  const item: SiteInfoToolsItem = {
    menuItem: 'WP Hydrate',
    path: '/wp-hydrate',
    // Local calls `render` as a factory returning an element; the component
    // itself owns the status state and the IPC subscription.
    render: (props) => React.createElement(HydratePanel, props),
  };

  hooks.addFilter('siteInfoToolsItem', (menu: SiteInfoToolsItem[]): SiteInfoToolsItem[] => [
    ...(Array.isArray(menu) ? menu : []),
    item,
  ]);
}
