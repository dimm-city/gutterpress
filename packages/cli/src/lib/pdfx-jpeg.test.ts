/**
 * `pdfx.images: jpeg` against real Ghostscript: only the pictures it may
 * encode change, by little, and never past the ink limit. Skips when
 * Ghostscript is absent (CI fails on that via ci-preconditions.test.ts).
 */
import { expect, spyOn, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { cmyk, PDFDocument, PDFName, PDFRawStream, PDFRef, StandardFonts } from "pdf-lib";

import { runBuild } from "./build-runner";
import { resolveChromiumExecutable } from "./chromium";
import { getAssetPath } from "./embedded-assets";
import { convertToPdfxCmyk, resolveGhostscript } from "./ghostscript";
import { maxInkOfPam } from "./pdf-parse";
import * as pdfxJpeg from "./pdfx-jpeg";
import { log } from "../utils/logger";
import { makeTempDir, pngRgb } from "../test-helpers/testkit";

const { jpegPdfxImages } = pdfxJpeg;
const chromium = await resolveChromiumExecutable();
const ghostscript = await resolveGhostscript();
const testIf = ghostscript ? test : test.skip;
if (!ghostscript) console.warn("[pdfx-jpeg.test] Skipping: no Ghostscript resolved.");

type Pixel = (x: number, y: number) => number[];
interface Picture {
  w: number;
  h: number;
  /** One 0-255 value per channel. */
  pixel: Pixel;
  /** Dictionary entries over the defaults. */
  dict?: Record<string, unknown>;
}

/** A repeatable 0..1 noise, so a "photo" does not compress to nothing. */
const noise = (x: number, y: number, k = 0) => {
  const n = Math.sin(x * 12.9898 + y * 78.233 + k * 37.719) * 43758.5453;
  return n - Math.floor(n);
};
/** Dark textured art whose every pixel carries at most `percent` ink: what a JPEG pushes over a limit. */
const darkArt = (percent: number): Pixel => (x, y) => {
  const total = percent * 2.55 * (0.7 + 0.3 * noise(x >> 1, y >> 1));
  const share = [0.2 + 0.1 * noise(x >> 2, y >> 2, 1), 0.2, 0.2 + 0.1 * noise(x >> 2, y >> 2, 2)];
  const cmy = share.map((s) => Math.min(255, Math.floor(total * s)));
  return [...cmy, Math.min(255, Math.floor(total - cmy[0]! - cmy[1]! - cmy[2]!))];
};
const photo: Pixel = (x, y) =>
  [0, 1, 2, 3].map((k) => Math.floor(60 + 50 * Math.sin((x + k * 20) / 17) * Math.cos(y / 23) + 12 * noise(x, y, k)));

const raw = (p: Picture) => Buffer.from(Array.from({ length: p.w * p.h }, (_, i) => p.pixel(i % p.w, Math.floor(i / p.w))).flat());

/** A PDF 1.3 drawing each picture on its own page under a line of text. */
async function makePdf(file: string, pictures: Picture[]): Promise<PDFRef[]> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const refs = pictures.map((p) => {
    const ref = doc.context.register(
      doc.context.stream(deflateSync(raw(p)), {
        Type: "XObject",
        Subtype: "Image",
        Width: p.w,
        Height: p.h,
        BitsPerComponent: 8,
        ColorSpace: p.pixel(0, 0).length === 4 ? "DeviceCMYK" : "DeviceGray",
        Filter: "FlateDecode",
        ...p.dict,
      } as never)
    );
    const page = doc.addPage([200, 200]);
    page.drawText("Words on the page", { x: 10, y: 180, size: 12, font, color: cmyk(0, 0, 0, 1) });
    page.node.setXObject(PDFName.of("Im"), ref);
    const content = doc.context.stream("q 150 0 0 150 10 10 cm /Im Do Q");
    page.node.addContentStream(doc.context.register(content));
    return ref;
  });
  const bytes = await doc.save({ useObjectStreams: false });
  bytes.set(Buffer.from("%PDF-1.3"));
  await writeFile(file, bytes);
  return refs;
}

const open = async (file: string) => PDFDocument.load(await readFile(file), { updateMetadata: false });
const filterOf = (doc: PDFDocument, ref: PDFRef) => String((doc.context.lookup(ref) as PDFRawStream).dict.get(PDFName.of("Filter")));

/** The file cut at its own xref table's offsets: what precedes the objects, each object, the trailer. Read without a PDF library, so none can hide a lost byte. */
function pieces(pdf: Buffer): { head: string; objects: string[]; trailer: string } {
  const text = pdf.toString("latin1");
  const xref = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(text)![1]);
  expect(text.slice(xref, xref + 4)).toBe("xref");
  const offsets = [...text.slice(xref).matchAll(/^(\d{10}) \d{5} n/gm)].map((m) => Number(m[1]));
  const sorted = [...offsets, xref].sort((a, b) => a - b);
  return {
    head: text.slice(0, sorted[0]),
    // In table order: object n is the same entry in both files.
    objects: offsets.map((o) => text.slice(o, sorted[sorted.indexOf(o) + 1])),
    trailer: text.slice(text.indexOf("trailer", xref), text.lastIndexOf("startxref")),
  };
}

/** Every byte outside the pictures is the same, and a picture's dictionary differs only in its encoding. Returns how many became JPEGs. */
async function expectOnlyPicturesChanged(before: Buffer, file: string): Promise<number> {
  const [a, b] = [pieces(before), pieces(await readFile(file))];
  expect([b.head, b.trailer, b.objects.length]).toEqual([a.head, a.trailer, a.objects.length]);
  const entries = (object: string) => {
    const doc = object.slice(object.indexOf("<<"), object.indexOf("stream")).replace(/\/DecodeParms\s*<<.*?>>/s, "");
    return doc.replace(/\/(Length \d+|Filter\s*\/\w+)/g, "").replace(/\s+/g, "").split("/").sort();
  };
  let jpegs = 0;
  b.objects.forEach((object, i) => {
    if (object === a.objects[i]) return;
    jpegs++;
    expect(object).toContain("/DCTDecode");
    expect(object).toMatch(/^\d+ 0 obj/);
    expect(object.match(/^\d+/)![0]).toBe(a.objects[i]!.match(/^\d+/)![0]);
    expect(entries(object)).toEqual(entries(a.objects[i]!));
    // The length is exact: the JPEG's end marker, then the object's end.
    const at = object.indexOf("stream\n") + 7 + Number(/\/Length (\d+)/.exec(object)![1]);
    expect(object.slice(at - 2, at)).toBe("\xff\xd9");
    expect(object.slice(at).trim()).toMatch(/^endstream\s+endobj$/);
  });
  return jpegs;
}

/** Page `page` as Ghostscript prints it: CMYK pixels, one per picture pixel or finer. */
function render(file: string, dir: string, page = 1, dpi = 144): Buffer {
  const out = join(dir, "page.pam");
  const run = spawnSync(ghostscript!, ["-q", "-dSAFER", "-dBATCH", "-dNOPAUSE", "-sDEVICE=pamcmyk32", `-r${dpi}`,
    `-dFirstPage=${page}`, `-dLastPage=${page}`, `-sOutputFile=${out}`, file], { encoding: "utf8" });
  expect(run.stderr).toBe("");
  return readFileSync(out);
}

const rms = (a: Uint8Array, b: Uint8Array) => {
  expect(b.length).toBe(a.length);
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i]! - b[i]!) ** 2;
  return Math.sqrt(sum / a.length);
};

async function inTemp(body: (dir: string, file: string) => Promise<void>, name = "book.pdf") {
  const dir = await makeTempDir("gp-jpeg-");
  try {
    await body(dir, join(dir, name));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

testIf("colour and grey pictures become JPEGs that look the same, and nothing else changes", () =>
  inTemp(async (dir, file) => {
    await makePdf(file, [
      { w: 300, h: 300, pixel: photo },
      { w: 301, h: 299, pixel: (x, y) => [photo(x, y)[0]!] },
    ]);
    const before = await readFile(file);
    const pages = [1, 2].map((p) => render(file, dir, p));
    await jpegPdfxImages(file, { maxInk: 400, stagingDir: dir });

    expect(await expectOnlyPicturesChanged(before, file)).toBe(2);
    expect((await readFile(file)).length).toBeLessThan(before.length / 2);
    // Under 2% of full scale (the noise itself is ±2.4%).
    for (const p of [1, 2]) expect(rms(pages[p - 1]!, render(file, dir, p))).toBeLessThan(5);
    // The measure sees the pictures: the two pages are far apart.
    expect(rms(pages[0]!, pages[1]!)).toBeGreaterThan(20);
  }), 60_000);

testIf("a JPEG never takes a picture over the ink limit", () =>
  inTemp(async (dir, file) => {
    const picture = { w: 256, h: 256, pixel: darkArt(230) };
    const [ref] = await makePdf(file, [picture]);
    const before = await readFile(file);

    // With no limit in the way the same picture goes over: the limit is what holds it.
    await jpegPdfxImages(file, { maxInk: 400, stagingDir: dir });
    const loose = (await readFile(file)).length;
    expect(maxInkOfPam(render(file, dir, 1, 300)).tac).toBeGreaterThan(240);

    await writeFile(file, before);
    await jpegPdfxImages(file, { maxInk: 240, stagingDir: dir });
    expect(filterOf(await open(file), ref!)).toBe("/DCTDecode");
    expect(maxInkOfPam(render(file, dir, 1, 300)).tac).toBeLessThanOrEqual(240);
    expect((await readFile(file)).length).toBeGreaterThan(loose);
  }), 60_000);

testIf("pictures it cannot improve or must not change stay exactly as they were", () =>
  inTemp(async (dir, file) => {
    const p = { w: 64, h: 64, pixel: photo };
    const grey: Pixel = (x, y) => [photo(x, y)[0]!];
    const left: Picture[] = [
      { w: 200, h: 200, pixel: darkArt(300) }, // already over the limit
      { w: 500, h: 500, pixel: () => [0, 0, 0, 255] }, // flat: a JPEG is larger
      { w: 1, h: 1, pixel: photo },
      { ...p, dict: { Decode: [1, 0, 1, 0, 1, 0, 1, 0] } },
      { ...p, dict: { Mask: [0, 10, 0, 10, 0, 10, 0, 10] } }, // colour-key mask
      { ...p, pixel: grey, dict: { ColorSpace: ["Indexed", "DeviceGray", 255, PDFRef.of(1)] } },
      { ...p, pixel: grey, dict: { ColorSpace: ["Separation", "Spot", "DeviceCMYK", PDFRef.of(1)] } },
      { ...p, pixel: grey, dict: { BitsPerComponent: 4, Width: 128 } },
      { ...p, dict: { Width: 70_000 } }, // wider than a JPEG can be
    ];
    await makePdf(file, left);
    const before = await readFile(file);
    await jpegPdfxImages(file, { maxInk: 240, stagingDir: dir });
    // Nothing to gain: the file is not even rewritten.
    expect(Buffer.compare(await readFile(file), before)).toBe(0);
  }), 60_000);

testIf("a book with no pictures is left alone", () =>
  inTemp(async (dir, file) => {
    await makePdf(file, []);
    const before = await readFile(file);
    await jpegPdfxImages(file, { maxInk: 240, stagingDir: dir });
    expect(Buffer.compare(await readFile(file), before)).toBe(0);
  }));

testIf("odd sizes, and folder names with spaces, brackets, colons and accents, work", () =>
  inTemp(async (root) => {
    const dir = join(root, process.platform === "win32" ? "Mon (livre) é 100%" : "Mon: (livre) é * 100%");
    await mkdir(dir);
    const file = join(dir, "bok (1).pdf");
    const sizes = [[1, 900], [900, 1], [7, 513], [4097, 3]] as const;
    await makePdf(file, sizes.map(([w, h]) => ({ w, h, pixel: (x, y) => photo(x, y).map((v, k) => Math.floor(v + 90 * noise(x, y, k + 9))) })));
    const before = await readFile(file);
    const pages = sizes.map((_, i) => render(file, root, i + 1));
    await jpegPdfxImages(file, { maxInk: 400, stagingDir: dir });
    expect(await expectOnlyPicturesChanged(before, file)).toBeGreaterThan(0);
    sizes.forEach((_, i) => expect(rms(pages[i]!, render(file, root, i + 1))).toBeLessThan(13));
  }), 60_000);

testIf("canceling stops it and leaves the file as it was", () =>
  inTemp(async (dir, file) => {
    await makePdf(file, Array.from({ length: 12 }, () => ({ w: 400, h: 400, pixel: darkArt(238) })));
    const before = await readFile(file);
    const stop = new AbortController();
    const run = jpegPdfxImages(file, { maxInk: 240, stagingDir: dir, signal: stop.signal });
    setTimeout(() => stop.abort(), 150);
    await expect(run).rejects.toMatchObject({ code: "CANCELED" });
    expect(Buffer.compare(await readFile(file), before)).toBe(0);
  }), 60_000);

testIf("a damaged picture fails the build instead of printing wrong", () =>
  inTemp(async (dir, file) => {
    // Half the pixels its dictionary promises.
    await makePdf(file, [{ w: 64, h: 64, pixel: photo, dict: { Height: 128 } }]);
    const before = await readFile(file);
    await expect(jpegPdfxImages(file, { maxInk: 400, stagingDir: dir })).rejects.toThrow();
    expect(Buffer.compare(await readFile(file), before)).toBe(0);
  }), 60_000);

for (const pdfx of ["x1a", "x3"] as const) {
  testIf(`a real PDF/X (${pdfx}) keeps its markers, profile and boxes`, () =>
    inTemp(async (dir, file) => {
      const info = spyOn(log, "info").mockImplementation(() => {});
      try {
        const doc = await PDFDocument.create();
        const art = await doc.embedPng(
          pngRgb(300, 300, (x, y) => photo(x, y).slice(0, 3).map((v) => v >> 1) as [number, number, number])
        );
        // The same picture on both pages is stored once and stays so.
        for (let i = 0; i < 2; i++) doc.addPage([200, 200]).drawImage(art, { x: 0, y: 0, width: 200, height: 200 });
        const plain = join(dir, "raw.pdf");
        await writeFile(plain, await doc.save());
        await convertToPdfxCmyk(plain, file, {
          iccPath: await getAssetPath("profiles/CGATS21_CRPC1.icc"),
          pdfx,
          title: "Böok (1)",
          stagingDir: dir,
        });
        const before = await readFile(file);
        await jpegPdfxImages(file, { maxInk: 240, stagingDir: dir });
        expect(await expectOnlyPicturesChanged(before, file)).toBe(1);
        expect((await readFile(file)).subarray(0, 8).toString()).toBe("%PDF-1.3");
        expect(info.mock.calls.flat().join("\n")).toMatch(/Saved 1 of 1 pictures as JPEG: .* MB is now .* MB/);
        expect(readdirSync(dir).filter((n) => n.startsWith("book.pdf"))).toEqual(["book.pdf"]);
      } finally {
        info.mockRestore();
      }
    }), 60_000);
}

(chromium && ghostscript ? test : test.skip)("a build compresses only when asked, to the strictest ink limit it is checked against", () =>
  inTemp(async (dir) => {
    await writeFile(join(dir, "art.png"), pngRgb(600, 600, (x, y) => photo(x, y).slice(0, 3) as [number, number, number]));
    await writeFile(join(dir, "book.md"), "# Words\n\n![Art](art.png)\n");
    const compress = spyOn(pdfxJpeg, "jpegPdfxImages");
    const build = async (manifest: string, over: { pdfxImages?: "jpeg"; targets?: string[] } = {}) => {
      compress.mockClear();
      await writeFile(join(dir, "manifest.yaml"), `title: Book\nauthors: [T]\npreset: book\n${manifest}`);
      const skip = { skipLint: true, skipPreValidate: true, skipPostValidate: true };
      const { pdfPath } = await runBuild({ inputDir: dir, format: "pdfx", outDir: join(dir, "out"), ...skip, rawArgs: {}, ...over });
      const doc = await open(pdfPath!);
      return {
        limits: compress.mock.calls.map((c) => c[1].maxInk),
        jpeg: doc.context.enumerateIndirectObjects().some(([ref, o]) => o instanceof PDFRawStream && filterOf(doc, ref) === "/DCTDecode"),
      };
    };
    const jpeg = "pdfx: { images: jpeg }\n";
    try {
      expect(await build("")).toEqual({ limits: [], jpeg: false });
      expect(await build(jpeg)).toEqual({ limits: [400], jpeg: true });
      expect(await build("", { pdfxImages: "jpeg" })).toEqual({ limits: [400], jpeg: true });
      // DriveThruRPG's 240%, whether the book lists it or only this run sends there.
      expect(await build(`${jpeg}publish: { drivethrurpg-print: {} }\n`)).toEqual({ limits: [240], jpeg: true });
      expect(await build(jpeg, { targets: ["drivethrurpg-print"] })).toEqual({ limits: [240], jpeg: true });
      // The book's own number wins over both.
      expect((await build(`${jpeg}publish: { drivethrurpg-print: {} }\nchecks: { pdf.print.ink-coverage: { maxTac: 300 } }\n`)).limits).toEqual([300]);
    } finally {
      compress.mockRestore();
    }
  }), 120_000);
