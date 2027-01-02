import { friendlyVcsError } from '../../../../../electron/server-bridge/friendly-errors';
import { defineRoute, loadLib, requireProjectDir } from '../../_lib/route';
import type { RequestHandler } from './$types';

/** The book's files that hold passages changed in two places, with both takes. */
export const POST: RequestHandler = defineRoute<{ projectDir: string }>({
  validate: async (raw) => ({
    projectDir: await requireProjectDir((raw as { projectDir?: string }).projectDir, 'vcs/files-to-decide'),
  }),
  call: async ({ body }) => (await loadLib()).filesToDecide(body.projectDir),
  onError: (e) => friendlyVcsError(e, 'vcs/files-to-decide'),
});
