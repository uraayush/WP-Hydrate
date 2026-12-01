import * as path from 'path';

export class InstallInProgressError extends Error {}

const running = new Set<string>();

/** Run at most one install at a time per webroot. */
export async function withSiteLock<T>(webRoot: string, fn: () => Promise<T>): Promise<T> {
  const key = path.resolve(webRoot);
  if (running.has(key)) {
    throw new InstallInProgressError(`An install is already running for ${webRoot}`);
  }
  running.add(key);
  try {
    return await fn();
  } finally {
    running.delete(key);
  }
}
