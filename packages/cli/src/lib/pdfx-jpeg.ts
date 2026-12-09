/**
 * A smaller PDF/X file: its pictures saved as high quality JPEGs.
 *
 * Runs on the file Ghostscript has already converted, so the colours are the
 * press's own CMYK values. The file is copied byte for byte with only the
 * picture streams swapped (and the xref table's offsets moved), never parsed
 * and saved again: pdf-lib drops the last byte of some of Ghostscript's
 * streams, and would hold a file of a GB or more in memory twice.
 *
 * A JPEG rounds its colours, which can push the darkest spots over the
 * printer's ink limit, and by how much depends on the picture. So each one is
 * encoded, decoded and measured, and gets the smallest JPEG that stays within
 * the limit; a picture with no such JPEG stays lossless. One quality for the
 * whole book would have to be the one its worst picture needs.
 */
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { PDFArray, PDFContext, PDFDict, PDFName, PDFNumber, PDFObjectParser } from "pdf-lib";

import { log } from "../utils/logger";
import { execCapture } from "./exec";
import { resolveGhostscript } from "./ghostscript";
import { maxInkOfPam } from "./pdf-parse";

/** The strongest compression tried (Ghostscript's `QFactor`: lower is finer). */
const MAX_QFACTOR = 0.5;
/** Tries per picture: the first at {@link MAX_QFACTOR}, the rest halving in on the ink limit. */
const TRIES = 7;
/** The longest side the JPEG format (as libjpeg writes it) can hold. */
const MAX_SIDE = 65_500;

const name = (k: string) => PDFName.of(k);
const num = (dict: PDFDict, k: string) => Number(String(dict.get(name(k))));
const mb = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

interface Picture {
  /** Its object's `12 0 obj`. */
  obj: string;
  dict: PDFDict;
  /** Where in the file the object starts, and its compressed pixels start and end. */
  start: number;
  data: number;
  end: number;
  /** The size of the JPEG that replaces it, once there is one. */
  jpeg?: number;
}

/** The picture whose object starts with `head`, or null for any other object and a picture this pass leaves alone. */
function pictureAt(start: number, head: string): Picture | null {
  const [, obj, text, stream] = /^(\d+ \d+ obj)\s*(<<.*?>>)\s*(stream\r?\n)/s.exec(head) ?? [];
  if (!obj || !text?.includes("/Image")) return null;
  const dict = PDFObjectParser.forBytes(Buffer.from(text, "latin1"), PDFContext.create()).parseObject() as PDFDict;
  const space = dict.get(name("ColorSpace"));
  const length = num(dict, "Length");
  if (
    dict.get(name("Subtype")) !== name("Image") ||
    dict.get(name("Filter")) !== name("FlateDecode") ||
    num(dict, "BitsPerComponent") !== 8 ||
    (space !== name("DeviceCMYK") && space !== name("DeviceGray")) ||
    !(Math.max(num(dict, "Width"), num(dict, "Height")) <= MAX_SIDE) ||
    dict.has(name("Decode")) ||
    // A colour-key mask names exact values, which a JPEG would change.
    dict.get(name("Mask")) instanceof PDFArray ||
    !Number.isInteger(length)
  ) {
    return null;
  }
  const data = start + head.indexOf(stream!, head.indexOf(text) + text.length) + stream!.length;
  return { obj, dict, start, data, end: data + length };
}

/**
 * Save the pictures of the PDF/X file at `pdfPath` as JPEGs, in place, none over
 * `maxInk` percent. Scratch files go in `stagingDir`, which is the caller's to remove.
 */
export async function jpegPdfxImages(
  pdfPath: string,
  opts: { maxInk: number; stagingDir: string; signal?: AbortSignal }
): Promise<void> {
  const ghostscript = await resolveGhostscript();
  if (!ghostscript) throw new Error("Ghostscript executable not found.");
  const dir = await mkdtemp(join(opts.stagingDir, "jpeg-"));
  const before = (await stat(pdfPath)).size;
  const file = await open(pdfPath);
  try {
    const read = async (from: number, to: number) => {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(to - from), 0, to - from, from);
      return buffer.subarray(0, bytesRead);
    };
    const xref = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec((await read(Math.max(0, before - 64), before)).toString("latin1"))?.[1]);
    const table = Number.isInteger(xref) ? (await read(xref, before)).toString("latin1") : "";
    // PDF 1.3 (PDF/X) always has this table; a compressed one came with 1.5.
    if (!table.startsWith("xref")) throw new Error(`${pdfPath} has no cross-reference table`);

    const pictures: Picture[] = [];
    for (const [, offset] of table.matchAll(/^(\d{10}) \d{5} n/gm)) {
      const start = Number(offset);
      const picture = pictureAt(start, (await read(start, start + 1024)).toString("latin1"));
      if (picture) pictures.push(picture);
    }
    pictures.sort((a, b) => a.start - b.start);

    /** Write the picture as `<id>.jpg`; its size, or null when it is over the ink limit. */
    const encode = async (id: number, { dict }: Picture, qFactor: number) => {
      const cmyk = dict.get(name("ColorSpace")) === name("DeviceCMYK");
      const [w, h] = [num(dict, "Width"), num(dict, "Height")];
      const ones = cmyk ? "[1 1 1 1]" : "[1]";
      // Relative names in our own folder: no path of the user's to escape.
      // CloseTarget: the whole JPEG is on disk before it is read back.
      const program =
        `/copy { /out exch def /in exch def /buf 65535 string def
          { in buf readstring exch out exch writestring not { exit } if } loop out closefile } def
        (${id}.z) (r) file ${dict.get(name("DecodeParms")) ?? "<< >>"} /FlateDecode filter
        (${id}.jpg) (w) file << /Columns ${w} /Rows ${h} /Colors ${cmyk ? 4 : 1} /QFactor ${qFactor}
          /ColorTransform ${cmyk ? 1 : 0} /HSamples ${ones} /VSamples ${ones} /CloseTarget true >> /DCTEncode filter copy
        ` +
        // Grey is one ink: it cannot pass 100%, so there is nothing to measure.
        (cmyk
          ? `(${id}.pam) (w) file dup (P7\\nWIDTH ${w}\\nHEIGHT ${h}\\nDEPTH 4\\nMAXVAL 255\\nTUPLTYPE CMYK\\nENDHDR\\n) writestring
             (${id}.jpg) (r) file /DCTDecode filter exch copy`
          : "");
      await execCapture(
        ghostscript,
        ["-q", "-dSAFER", "-dBATCH", "-dNOPAUSE", "-dNODISPLAY", `--permit-file-all=${id}.*`, "-c", program],
        { cwd: dir, signal: opts.signal }
      );
      if (cmyk && maxInkOfPam(await readFile(join(dir, `${id}.pam`))).tac > opts.maxInk) return null;
      return (await stat(join(dir, `${id}.jpg`))).size;
    };

    const queue = pictures.entries();
    const worker = async () => {
      for (const [id, picture] of queue) {
        await writeFile(join(dir, `${id}.z`), await read(picture.data, picture.end));
        let step = MAX_QFACTOR;
        for (let i = 0, q = step; i < TRIES; i++) {
          const size = await encode(id, picture, q);
          if (size !== null && size < picture.end - picture.data) {
            picture.jpeg = size;
            await rename(join(dir, `${id}.jpg`), join(dir, `${id}.best`));
          }
          if (size !== null && i === 0) break;
          step /= 2;
          q += size !== null ? step : -step;
        }
        for (const ext of ["z", "jpg", "pam"]) await rm(join(dir, `${id}.${ext}`), { force: true });
      }
    };
    // Four at once: a full page's pixels are tens of MB, held once per worker.
    await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, worker));

    const swaps = [...pictures.entries()].flatMap(([id, { obj, dict, start, end, jpeg }]) => {
      if (!jpeg) return [];
      dict.set(name("Filter"), name("DCTDecode"));
      dict.delete(name("DecodeParms"));
      dict.set(name("Length"), PDFNumber.of(jpeg));
      const head = `${obj}\n${dict}\nstream\n`;
      return [{ id, head, start, end, grown: head.length + jpeg - (end - start) }];
    });
    if (!swaps.length) {
      log.info(`No picture is both smaller as a JPEG and within ${opts.maxInk}% ink: all ${pictures.length} stay lossless`);
      return;
    }

    const moved = (offset: number) => swaps.reduce((to, s) => (s.start < offset ? to + s.grown : to), offset);
    const out = `${pdfPath}.smaller`;
    await pipeline(async function* () {
      let at = 0;
      for (const { id, head, start, end } of swaps) {
        yield* createReadStream(pdfPath, { start: at, end: start - 1 });
        yield Buffer.from(head, "latin1");
        yield* createReadStream(join(dir, `${id}.best`));
        at = end;
      }
      yield* createReadStream(pdfPath, { start: at, end: xref - 1 });
      const offsets = table.replace(/^\d{10}(?= \d{5} n)/gm, (o) => String(moved(Number(o))).padStart(10, "0"));
      yield Buffer.from(offsets.replace(/(startxref\s+)\d+/, `$1${moved(xref)}`), "latin1");
    }, createWriteStream(out));
    await file.close();
    await rename(out, pdfPath);
    log.info(`Saved ${swaps.length} of ${pictures.length} pictures as JPEG: ${mb(before)} is now ${mb((await stat(pdfPath)).size)}`);
  } finally {
    await file.close();
  }
}
