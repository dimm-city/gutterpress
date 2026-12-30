import { friendlyVcsError } from '../../../../../electron/server-bridge/friendly-errors';
import { defineRoute, loadLib, requireProjectDir } from '../../_lib/route';
import { otherSide, requireBookFile } from '../../_lib/review';
import type { RequestHandler } from './$types';

/** One file's text on this computer now, on the other side, and combined where both changed it. Read-only. */
export const POST: RequestHandler = defineRoute<{ projectDir: string; path: string; other: ReturnType<typeof otherSide> }>({
  validate: async (raw) => {
    const body = raw as { projectDir?: string; path?: unknown; draft?: unknown; online?: unknown };
    return {
      projectDir: await requireProjectDir(body.projectDir, 'vcs/review-file'),
      path: requireBookFile(body.path, 'vcs/review-file'),
      other: otherSide(body),
    };
  },
  call: async ({ body }) => (await loadLib()).reviewFile(body.projectDir, body.path, body.other),
  onError: (e) => friendlyVcsError(e, 'vcs/review-file'),
});
