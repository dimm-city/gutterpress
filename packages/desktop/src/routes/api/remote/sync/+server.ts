import { error } from '@sveltejs/kit';
import { basename } from 'node:path';
import { handleRemoteErrors } from '../../../../../electron/server-bridge/friendly-errors';
import { gitIdentityArgs } from '#lib/server/settings.ts';
import { defineRoute, getHostServices, loadLib, requireProjectDir } from '../../_lib/route';
import type { RequestHandler } from './$types';

/**
 * Manual sync of the open book with its online copy. `push: false` is "Get":
 * fetch and merge the online changes, never send anything back. `upTo` sends
 * only that version and the ones before it. Neither depends on automatic
 * online backup.
 */
export const POST: RequestHandler = defineRoute<{ projectDir: string; message?: string; push: boolean; upTo?: string }>({
  validate: async (raw) => {
    const body = raw as { projectDir?: string; message?: string; push?: unknown; upTo?: unknown };
    const projectDir = await requireProjectDir(body?.projectDir, 'remote:sync');
    const upTo = body?.upTo;
    // Never a wider send than was asked for: a version that can't be read stops the pass.
    if (upTo !== undefined && (typeof upTo !== 'string' || !/^[0-9a-f]{40}$/i.test(upTo))) {
      error(400, 'remote:sync requires a valid version id for upTo');
    }
    return { projectDir, message: body?.message, push: body?.push !== false, ...(upTo ? { upTo } : {}) };
  },
  call: async ({ body }) =>
    handleRemoteErrors('remote:sync', async () => {
      const lib = await loadLib();
      const identity = await gitIdentityArgs();
      // The repo's sync log, the one automatic passes write: without it a failed send left no trace.
      const repoRoot = lib.repoRootForSource(await lib.detectProjectSource(body.projectDir), body.projectDir);
      return lib.syncProject({
        projectDir: body.projectDir,
        tokenStore: getHostServices().remote.tokenStore,
        logFile: getHostServices().vcs.operationLogPath(basename(repoRoot)),
        authorName: identity.authorName,
        authorEmail: identity.authorEmail,
        push: body.push,
        ...(body.upTo ? { upTo: body.upTo } : {}),
        ...(typeof body.message === 'string' && body.message.trim()
          ? { message: body.message.trim() }
          : {}),
      });
    }),
});
