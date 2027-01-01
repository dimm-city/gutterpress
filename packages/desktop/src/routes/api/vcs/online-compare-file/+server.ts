import { friendlyVcsError } from '../../../../../electron/server-bridge/friendly-errors';
import { requireBookFile } from '../../_lib/book-files';
import { defineRoute, loadLib, requireProjectDir } from '../../_lib/route';
import type { RequestHandler } from './$types';

/** One file's text online beside its text on this computer now, for the compare view. Read-only. */
export const POST: RequestHandler = defineRoute<{ projectDir: string; path: string }>({
  validate: async (raw) => {
    const body = raw as { projectDir?: string; path?: unknown };
    const projectDir = await requireProjectDir(body.projectDir, 'vcs/online-compare-file');
    const path = requireBookFile(body.path, 'vcs/online-compare-file');
    return { projectDir, path };
  },
  call: async ({ body }) => {
    const lib = await loadLib();
    return lib.compareWithOnlineFile(body.projectDir, body.path);
  },
  onError: (e) => friendlyVcsError(e, 'vcs/online-compare-file'),
});
