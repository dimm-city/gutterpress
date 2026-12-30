import { error } from '@sveltejs/kit';
import { friendlyVcsError } from '../../../../../electron/server-bridge/friendly-errors';
import { defineRoute, loadLib, requireProjectDir } from '../../_lib/route';
import { otherSide } from '../../_lib/review';
import type { RequestHandler } from './$types';

/** What another draft has that the open one has not, by file. Read-only, from this computer. */
export const POST: RequestHandler = defineRoute<{ projectDir: string; draft: string; online?: boolean }>({
  validate: async (raw) => {
    const body = raw as { projectDir?: string; draft?: unknown; online?: unknown };
    const projectDir = await requireProjectDir(body.projectDir, 'vcs/review-draft');
    const { draft, online } = otherSide(body);
    if (!draft) error(400, 'vcs/review-draft requires a draft');
    return { projectDir, draft, online };
  },
  call: async ({ body: { projectDir, ...other } }) => (await loadLib()).reviewDraft(projectDir, other),
  onError: (e) => friendlyVcsError(e, 'vcs/review-draft'),
});
