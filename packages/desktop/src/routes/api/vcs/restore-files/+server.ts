import { error } from '@sveltejs/kit';
import { gitIdentityArgs } from '#lib/server/settings.ts';
import type { RestoreSource } from '#lib/platform/shared-types.ts';
import { friendlyVcsError } from '../../../../../electron/server-bridge/friendly-errors';
import { changingBookFiles, requireBookFiles } from '../../_lib/book-files';
import { defineRoute, loadLib, requireProjectDir } from '../../_lib/route';
import type { RequestHandler } from './$types';

/** Put files, or the whole book (`files: null`), back to how they are in a version, online, or in another draft. How they were is saved as a version first. */
export const POST: RequestHandler = defineRoute<{ projectDir: string; files: string[] | null; from: RestoreSource }>({
  validate: async (raw) => {
    const { projectDir, files, from } = raw as { projectDir?: string; files?: unknown; from?: unknown };
    return {
      projectDir: await requireProjectDir(projectDir, 'vcs/restore-files'),
      files: files === null ? null : requireBookFiles(files, 'vcs/restore-files'),
      from: requireSource(from),
    };
  },
  call: async ({ body }) => {
    const lib = await loadLib();
    const identity = await gitIdentityArgs();
    await changingBookFiles(body.projectDir, () => lib.restoreFiles({ ...body, ...identity }));
    return { restored: true as const };
  },
  onError: (e) => friendlyVcsError(e, 'vcs/restore-files'),
});

function requireSource(from: unknown): RestoreSource {
  const { version, online, draft } = (from ?? {}) as Record<string, unknown>;
  // A version is a full commit id: a partial or garbage one must never reach the lib.
  if (typeof version === 'string' && /^[0-9a-f]{40}$/i.test(version)) return { version };
  if (online === true) return { online };
  if (typeof draft === 'string' && draft) return { draft };
  error(400, 'vcs/restore-files requires a version, the online copy or a draft to take the files from');
}
