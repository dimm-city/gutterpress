import { error } from '@sveltejs/kit';
import { friendlyVcsError } from '../../../../../electron/server-bridge/friendly-errors';
import { requireBookFile } from '../../_lib/book-files';
import { defineRoute, loadLib, requireProjectDir } from '../../_lib/route';
import type { RequestHandler } from './$types';

/** One text file's two texts for the compare view (#408): in the version, and in the book now. Read-only. */
export const POST: RequestHandler = defineRoute<{ projectDir: string; id: string; path: string }>({
  validate: async (raw) => {
    const body = raw as { projectDir?: string; id?: unknown; path?: unknown };
    const projectDir = await requireProjectDir(body.projectDir, 'vcs/compare-file');
    const id = body.id;
    if (typeof id !== 'string' || !/^[0-9a-f]{40}$/i.test(id)) {
      error(400, 'vcs/compare-file requires a valid snapshot id');
    }
    const path = requireBookFile(body.path, 'vcs/compare-file');
    return { projectDir, id, path };
  },
  call: async ({ body }) => {
    const lib = await loadLib();
    return lib.compareVersionFile(body.projectDir, body.id, body.path);
  },
  onError: (e) => friendlyVcsError(e, 'vcs/compare-file'),
});
