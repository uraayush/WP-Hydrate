/** IPC channel used by the renderer UI to request a WordPress core install. */
export const INSTALL_REQUEST_CHANNEL = 'wp-hydrate:open-install';

/** IPC channel used by the renderer UI to install plugins from the webroot manifest. */
export const PLUGINS_REQUEST_CHANNEL = 'wp-hydrate:install-plugins';

/** IPC channel used by main to stream install status back to the renderer UI. */
export const PROGRESS_CHANNEL = 'wp-hydrate:progress';

export type InstallStatus =
  | { phase: 'idle' }
  | { phase: 'working'; message: string }
  | { phase: 'done'; message: string }
  | { phase: 'error'; message: string };
