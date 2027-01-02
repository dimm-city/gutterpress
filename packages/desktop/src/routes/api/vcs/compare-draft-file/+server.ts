import { friendlyVcsError } from '../../../../../electron/server-bridge/friendly-errors';
import { requireBookFile } from '../../_lib/book-files';
import { defineRoute, loadLib, requireProjectDir } from '../../_lib/route';
import type { RequestHandler } from './$types';

/** One file's text in the Main draft beside its text in the open draft now, for the compare view. Read-only. */
export const POST: RequestHandler = defineRoute<{ projectDir: string; path: string }>({
  validate: async (raw) => {
    const { projectDir, path } = raw as { projectDir?: string; path?: unknown };
    return {
      projectDir: await requireProjectDir(projectDir, 'vcs/compare-draft-file'),
      path: requireBookFile(path, 'vcs/compare-draft-file'),
    };
  },
  call: async ({ body }) => (await loadLib()).compareWithMainDraftFile(body.projectDir, body.path),
  onError: (e) => friendlyVcsError(e, 'vcs/compare-draft-file'),
});
