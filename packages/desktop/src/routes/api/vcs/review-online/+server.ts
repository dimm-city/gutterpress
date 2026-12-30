import { defineRoute, getHostServices, loadLib, requireProjectDir } from '../../_lib/route';
import type { RequestHandler } from './$types';

/**
 * The open draft beside its online copy, by file: checks the online copy
 * (refs only — nothing merged, nothing checked out) and lists what would be
 * sent, what would come in and what the author has to choose. Never throws for
 * the usual reasons; it reports why it could not tell.
 */
export const POST: RequestHandler = defineRoute<{ projectDir: string; maxAgeMs: number }>({
  validate: async (raw) => {
    const body = (raw ?? {}) as { projectDir?: string; maxAgeMs?: unknown };
    return {
      projectDir: await requireProjectDir(body.projectDir, 'vcs/review-online'),
      // Shares a recent online check when it is this recent; 0 forces a real one.
      maxAgeMs:
        typeof body.maxAgeMs === 'number' && Number.isFinite(body.maxAgeMs) && body.maxAgeMs >= 0
          ? Math.min(body.maxAgeMs, 10 * 60_000)
          : 20_000,
    };
  },
  call: async ({ body }) => {
    const lib = await loadLib();
    return lib.reviewOnline({
      projectDir: body.projectDir,
      tokenStore: getHostServices().remote.tokenStore,
      maxAgeMs: body.maxAgeMs,
    });
  },
});
