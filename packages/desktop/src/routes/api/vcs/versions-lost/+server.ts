import { error } from '@sveltejs/kit';
import { friendlyVcsError } from '../../../../../electron/server-bridge/friendly-errors';
import { defineRoute, loadLib, requireProjectDir } from '../../_lib/route';
import type { RequestHandler } from './$types';

/**
 * How many versions deleting a draft would lose for good: deleting it on this
 * computer only (`here`), and in the online copy too (`everywhere`). Read
 * before the delete dialog asks, so it asks once. Read-only, from this computer.
 */
export const POST: RequestHandler = defineRoute<{ projectDir: string; name: string }>({
  validate: async (raw) => {
    const body = raw as { projectDir?: string; name?: unknown };
    const projectDir = await requireProjectDir(body.projectDir, 'vcs/versions-lost');
    if (typeof body.name !== 'string' || !body.name.trim()) error(400, 'vcs/versions-lost requires a name');
    return { projectDir, name: body.name };
  },
  call: async ({ body }) => (await loadLib()).versionsLostByDeleting(body.projectDir, body.name),
  onError: (e) => friendlyVcsError(e, 'vcs/versions-lost'),
});
