const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  avif: 'image/avif',
};

/** The type a picture is served as, by its file name; undefined for any other file. */
export const imageMime = (filePath: string): string | undefined =>
  IMAGE_MIME[filePath.slice(filePath.lastIndexOf('.') + 1).toLowerCase()];
