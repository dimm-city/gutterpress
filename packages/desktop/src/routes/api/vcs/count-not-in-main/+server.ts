import { friendlyVcsError } from '../../../../../electron/server-bridge/friendly-errors';
import { defineRoute, loadLib, requireProjectDir } from '../../_lib/route';
import type { RequestHandler } from './$types';

/**
 * For every draft but the Main draft, how many of the book's files it holds
 * that the Main draft lacks; `null` for one that can't be compared. No network
 * and no file changes.
 */
export const POST: RequestHandler = defineRoute<{ projectDir: string }>({
  validate: async (raw) => ({
    projectDir: await requireProjectDir((raw as { projectDir?: string }).projectDir, 'vcs/count-not-in-main'),
  }),
  call: async ({ body }) => (await loadLib()).countNotInMainDraft(body.projectDir),
  onError: (e) => friendlyVcsError(e, 'vcs/count-not-in-main'),
});
