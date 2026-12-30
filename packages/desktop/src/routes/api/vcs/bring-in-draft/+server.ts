import { error } from '@sveltejs/kit';
import { gitIdentityArgs } from '#lib/server/settings.ts';
import type { FileChoice } from '#lib/platform/shared-types.ts';
import { friendlyVcsError } from '../../../../../electron/server-bridge/friendly-errors';
import { defineRoute, getHostServices, loadLib, requireProjectDir } from '../../_lib/route';
import { fileChoices, otherSide } from '../../_lib/review';
import type { RequestHandler } from './$types';

/**
 * Bring another draft's work into the open one, which stays open; the other
 * draft stays as it is. Answers `needs-choice`, with nothing changed, when a
 * file changed in both and `choices` doesn't settle it.
 */
export const POST: RequestHandler = defineRoute<{ projectDir: string; draft: string; online?: boolean; choices: FileChoice[] }>({
  validate: async (raw) => {
    const body = raw as { projectDir?: string; draft?: unknown; online?: unknown; choices?: unknown };
    const projectDir = await requireProjectDir(body.projectDir, 'vcs/bring-in-draft');
    const { draft, online } = otherSide(body);
    if (!draft) error(400, 'vcs/bring-in-draft requires a draft');
    return { projectDir, draft, online, choices: fileChoices(body.choices, 'vcs/bring-in-draft') };
  },
  call: async ({ body }) => {
    const result = await (await loadLib()).bringInDraft({ ...body, ...(await gitIdentityArgs()) });
    getHostServices().vcs.refreshOnlineStatus?.(body.projectDir);
    return result;
  },
  onError: (e) => friendlyVcsError(e, 'vcs/bring-in-draft'),
});
