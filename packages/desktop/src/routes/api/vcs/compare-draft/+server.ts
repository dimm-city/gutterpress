import { error } from '@sveltejs/kit';
import { friendlyVcsError } from '../../../../../electron/server-bridge/friendly-errors';
import { defineRoute, loadLib, requireProjectDir } from '../../_lib/route';
import type { RequestHandler } from './$types';

/**
 * A draft (the open one when none is named) beside the Main draft on this
 * computer, by file; `null` when there is nothing to compare. No network and
 * no file changes.
 */
export const POST: RequestHandler = defineRoute<{ projectDir: string; draft?: string }>({
  validate: async (raw) => {
    const { projectDir, draft } = raw as { projectDir?: string; draft?: unknown };
    if (draft !== undefined && (typeof draft !== 'string' || draft === '')) error(400, 'vcs/compare-draft requires a draft name');
    return { projectDir: await requireProjectDir(projectDir, 'vcs/compare-draft'), draft };
  },
  call: async ({ body }) => (await loadLib()).compareWithMainDraft(body.projectDir, body.draft),
  onError: (e) => friendlyVcsError(e, 'vcs/compare-draft'),
});
