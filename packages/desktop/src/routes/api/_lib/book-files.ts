import { error } from '@sveltejs/kit';
import { getHostServices } from '../../../../electron/server-bridge/host-services';

/** A file named by its path inside the book's repository, forward slashes; the lib refuses anything else too. */
export function requireBookFile(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '' || value.startsWith('/') || /^[a-zA-Z]:/.test(value) || value.split(/[\\/]/).includes('..')) {
    error(400, `${label} requires a file path inside the book`);
  }
  return value;
}

/** {@link requireBookFile} for a list of them, at least one. */
export function requireBookFiles(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.length === 0) error(400, `${label} requires a list of files`);
  return value.map((file) => requireBookFile(file, label));
}

/**
 * Run an operation that saves a version and then rewrites book files. The
 * automatic version and send timers wait, so neither runs against files half
 * written; whether anything waits to go online is checked again after, also
 * when the operation failed, because its version may be saved already.
 */
export async function changingBookFiles<T>(projectDir: string, change: () => Promise<T>): Promise<T> {
  const { vcs } = getHostServices();
  vcs.pauseTimers?.(projectDir);
  try {
    return await change();
  } finally {
    vcs.resumeTimers?.(projectDir);
    vcs.refreshOnlineStatus?.(projectDir);
  }
}
