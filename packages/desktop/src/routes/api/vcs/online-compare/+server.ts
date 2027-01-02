import { defineRoute, getHostServices, loadLib, requireProjectDir } from '../../_lib/route';
import type { RequestHandler } from './$types';

/**
 * This computer beside the online copy, by file: checks the online copy
 * (refs only — nothing merged, nothing checked out; not at all with `local`) and lists the files that
 * would be sent and the files that would come in. Never throws for the usual
 * reasons; it reports why it could not tell.
 */
export const POST: RequestHandler = defineRoute<{ projectDir: string; maxAgeMs: number; local: boolean }>({
  validate: async (raw) => {
    const body = (raw ?? {}) as { projectDir?: string; maxAgeMs?: unknown; local?: unknown };
    return {
      projectDir: await requireProjectDir(body.projectDir, 'vcs/online-compare'),
      // Shares a recent online check when it is this recent; 0 forces a real one.
      maxAgeMs:
        typeof body.maxAgeMs === 'number' && Number.isFinite(body.maxAgeMs) && body.maxAgeMs >= 0
          ? Math.min(body.maxAgeMs, 10 * 60_000)
          : 20_000,
      local: body.local === true,
    };
  },
  call: async ({ body }) => {
    const lib = await loadLib();
    return lib.compareWithOnline({
      projectDir: body.projectDir,
      tokenStore: getHostServices().remote.tokenStore,
      maxAgeMs: body.maxAgeMs,
      local: body.local,
    });
  },
});
