import { error } from '@sveltejs/kit';
import { gitIdentityArgs } from '#lib/server/settings.ts';
import { friendlyVcsError } from '../../../../../electron/server-bridge/friendly-errors';
import { defineRoute, getHostServices, loadLib, requireProjectDir } from '../../_lib/route';
import { requireBookFile } from '../../_lib/review';
import type { RequestHandler } from './$types';

/**
 * Undo the author's changes to some files that are not online yet, or (with
 * `from`, the version the first call answered) bring those changes back.
 */
export const POST: RequestHandler = defineRoute<{ projectDir: string; files: string[]; from?: string }>({
  validate: async (raw) => {
    const body = raw as { projectDir?: string; files?: unknown; from?: unknown };
    const projectDir = await requireProjectDir(body.projectDir, 'vcs/put-files-back');
    if (!Array.isArray(body.files) || body.files.length === 0) error(400, 'vcs/put-files-back requires files');
    const files = body.files.map((f) => requireBookFile(f, 'vcs/put-files-back'));
    if (body.from === undefined) return { projectDir, files };
    if (typeof body.from !== 'string' || !/^[0-9a-f]{40}$/.test(body.from)) error(400, 'vcs/put-files-back requires a valid snapshot id');
    return { projectDir, files, from: body.from };
  },
  call: async ({ body }) => {
    const result = await (await loadLib()).putFilesBack({ ...body, ...(await gitIdentityArgs()) });
    getHostServices().vcs.refreshOnlineStatus?.(body.projectDir);
    return result;
  },
  onError: (e) => friendlyVcsError(e, 'vcs/put-files-back'),
});
