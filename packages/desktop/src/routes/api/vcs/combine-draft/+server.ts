import { error } from '@sveltejs/kit';
import { gitIdentityArgs } from '#lib/server/settings.ts';
import { friendlyVcsError } from '../../../../../electron/server-bridge/friendly-errors';
import { changingBookFiles, requireBookFiles } from '../../_lib/book-files';
import { defineRoute, loadLib, requireProjectDir } from '../../_lib/route';
import type { RequestHandler } from './$types';

/**
 * Bring what another draft has into the open one: everything, or only
 * `files`. Get on a draft takes from the Main draft; Copy to the Main draft
 * opens the Main draft first, then takes from the draft.
 */
export const POST: RequestHandler = defineRoute<{ projectDir: string; from: string; files?: string[] }>({
  validate: async (raw) => {
    const { projectDir, from, files } = raw as { projectDir?: string; from?: unknown; files?: unknown };
    if (typeof from !== 'string' || !from.trim()) error(400, 'vcs/combine-draft requires a draft name');
    return {
      projectDir: await requireProjectDir(projectDir, 'vcs/combine-draft'),
      from,
      ...(files === undefined ? {} : { files: requireBookFiles(files, 'vcs/combine-draft') }),
    };
  },
  call: async ({ body }) => {
    const lib = await loadLib();
    const identity = await gitIdentityArgs();
    return changingBookFiles(body.projectDir, () => lib.combineDraft({ ...body, ...identity }));
  },
  onError: (e) => friendlyVcsError(e, 'vcs/combine-draft'),
});
