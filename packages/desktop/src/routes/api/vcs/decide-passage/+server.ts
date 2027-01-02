import { error } from '@sveltejs/kit';
import { gitIdentityArgs } from '#lib/server/settings.ts';
import { friendlyVcsError } from '../../../../../electron/server-bridge/friendly-errors';
import { changingBookFiles, requireBookFile } from '../../_lib/book-files';
import { defineRoute, loadLib, requireProjectDir } from '../../_lib/route';
import type { RequestHandler } from './$types';

interface Body {
  projectDir: string;
  path: string;
  at: number;
  yours: string;
  other: string;
  keep: string;
}

/** Settle one passage with two takes in a file on disk; `keep` is the text that replaces it. */
export const POST: RequestHandler = defineRoute<Body>({
  validate: async (raw) => {
    const { projectDir, path, at, yours, other, keep } = raw as Record<string, unknown>;
    if (!Number.isInteger(at) || (at as number) < 0) error(400, 'vcs/decide-passage requires which passage it is');
    if (typeof yours !== 'string' || typeof other !== 'string' || typeof keep !== 'string') {
      error(400, 'vcs/decide-passage requires both takes and the text to keep');
    }
    return {
      projectDir: await requireProjectDir(projectDir, 'vcs/decide-passage'),
      path: requireBookFile(path, 'vcs/decide-passage'),
      at: at as number,
      yours,
      other,
      keep,
    };
  },
  call: async ({ body }) => {
    const lib = await loadLib();
    const identity = await gitIdentityArgs();
    await changingBookFiles(body.projectDir, () => lib.decidePassage({ ...body, ...identity }));
    return { decided: true };
  },
  onError: (e) => friendlyVcsError(e, 'vcs/decide-passage'),
});
