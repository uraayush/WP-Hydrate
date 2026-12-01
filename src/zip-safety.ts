import { isDeletableCoreEntry } from './core-files';

export interface ZipDecision {
  keep: boolean;
  relPath: string;
}

export function decideZipEntry(rawEntry: string): ZipDecision {
  let entry = rawEntry.replace(/\\/g, '/');
  if (entry.startsWith('wordpress/')) entry = entry.slice('wordpress/'.length);
  entry = entry.replace(/\/+$/, '');

  const parts = entry.split('/');
  const unsafe =
    !entry ||
    entry.startsWith('/') ||
    /^[a-zA-Z]:/.test(entry) ||
    parts.includes('..') ||
    /%2e|%2f|%5c/i.test(entry);

  if (unsafe) return { keep: false, relPath: entry };
  return { keep: isDeletableCoreEntry(entry), relPath: entry };
}
