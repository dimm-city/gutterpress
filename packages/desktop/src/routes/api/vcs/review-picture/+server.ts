import { error } from '@sveltejs/kit';
import { imageMime } from '../../_lib/image-mime';
import { loadLib, requireProjectDir } from '../../_lib/route';
import { otherSide, requireBookFile } from '../../_lib/review';
import type { RequestHandler } from './$types';

/** A picture as this computer has it (`side=mine`) or as the other side has it. Read-only. */
export const GET: RequestHandler = async ({ url }) => {
  const q = url.searchParams;
  const projectDir = await requireProjectDir(q.get('projectDir') ?? undefined, 'vcs/review-picture');
  const path = requireBookFile(q.get('path'), 'vcs/review-picture');
  const mime = imageMime(path);
  if (!mime) error(415, 'vcs/review-picture: not a picture');
  const other = otherSide({ draft: q.get('draft'), online: q.has('online') });
  const bytes = await (await loadLib()).readReviewFile(projectDir, path, q.get('side') === 'mine' ? 'mine' : 'theirs', other);
  if (!bytes) error(404, 'vcs/review-picture: no such picture');
  return new Response(bytes as BodyInit, {
    headers: { 'Content-Type': mime, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' },
  });
};
