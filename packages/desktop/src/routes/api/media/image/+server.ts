import { error } from '@sveltejs/kit';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { imageMime } from '../../_lib/image-mime';
import { requireAbsolute, requireWithinProjectRoot } from '../../_lib/route';
import type { RequestHandler } from './$types';

// The Media panel's source for thumbnails and the detail preview: the original
// image, streamed. The renderer decodes and scales it (a host-side decode froze
// the whole app on large art). Confined to the open project.
export const GET: RequestHandler = async ({ url }) => {
  const filePath = await requireWithinProjectRoot(
    requireAbsolute(url.searchParams.get('path') ?? undefined, 'media:image'),
    'media:image',
  );
  const mime = imageMime(filePath);
  if (!mime) error(415, 'media:image: not an image file');
  try {
    if (!(await stat(filePath)).isFile()) error(404, 'media:image: no such image');
  } catch (e) {
    if (e && typeof e === 'object' && 'status' in e) throw e;
    error(404, 'media:image: no such image');
  }
  return new Response(Readable.toWeb(createReadStream(filePath)) as ReadableStream, {
    headers: { 'Content-Type': mime, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' },
  });
};
