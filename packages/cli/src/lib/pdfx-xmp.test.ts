/**
 * The XMP packet appended to a PDF/X file: a reader reaches it from the
 * catalog, it is plain text, and the file before it is untouched.
 */
import { afterEach, expect, test } from "bun:test";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument, PDFName, PDFRawStream } from "pdf-lib";

import { addPdfxXmp } from "./pdfx-xmp";
import { makeTempDir } from "../test-helpers/testkit";

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

/** A two-page PDF with the kind of cross-reference table Ghostscript writes for PDF/X. */
async function pdfFile(): Promise<{ path: string; before: Buffer }> {
  const doc = await PDFDocument.create();
  doc.addPage([144, 144]);
  doc.addPage([144, 144]);
  doc.setTitle("Field Guide");
  const dir = await makeTempDir("gp-xmp-");
  dirs.push(dir);
  const path = join(dir, "book-pdfx.pdf");
  const before = Buffer.from(await doc.save({ useObjectStreams: false }));
  await writeFile(path, before);
  return { path, before };
}

/** The packet a reader finds from the file's catalog, and the stream's dictionary. */
async function xmpOf(path: string) {
  const doc = await PDFDocument.load(await readFile(path), { updateMetadata: false });
  const stream = doc.catalog.lookup(PDFName.of("Metadata")) as PDFRawStream;
  return { doc, dict: stream.dict.toString(), xmp: Buffer.from(stream.contents).toString("utf8") };
}

test("an X-1a file gains a packet naming PDF/X-1a:2001, and nothing before it changes", async () => {
  const { path, before } = await pdfFile();
  await addPdfxXmp(path, "x1a");

  const after = await readFile(path);
  expect(after.subarray(0, before.length).equals(before)).toBe(true);

  const { doc, dict, xmp } = await xmpOf(path);
  expect(doc.getPageCount()).toBe(2);
  expect(doc.getTitle()).toBe("Field Guide");
  expect(dict).toContain("/Type /Metadata");
  expect(dict).toContain("/Subtype /XML");
  // Uncompressed: a reader that scans the file for the packet finds it.
  expect(dict).not.toContain("/Filter");
  expect(xmp).toStartWith('<?xpacket begin="﻿"');
  expect(xmp).toContain("<pdfx:GTS_PDFXVersion>PDF/X-1:2001</pdfx:GTS_PDFXVersion>");
  expect(xmp).toContain("<pdfx:GTS_PDFXConformance>PDF/X-1a:2001</pdfx:GTS_PDFXConformance>");
  expect(xmp).toContain("<pdf:Trapped>False</pdf:Trapped>");
});

test("an X-3 file's packet names PDF/X-3:2002 and no conformance level", async () => {
  const { path } = await pdfFile();
  await addPdfxXmp(path, "x3");

  const { xmp } = await xmpOf(path);
  expect(xmp).toContain("<pdfx:GTS_PDFXVersion>PDF/X-3:2002</pdfx:GTS_PDFXVersion>");
  expect(xmp).not.toContain("GTS_PDFXConformance");
});

test("a file with no cross-reference table is refused and left as it was", async () => {
  const dir = await makeTempDir("gp-xmp-");
  dirs.push(dir);
  const path = join(dir, "book.pdf");
  const doc = await PDFDocument.create();
  doc.addPage([144, 144]);
  const before = Buffer.from(await doc.save({ useObjectStreams: true }));
  await writeFile(path, before);

  await expect(addPdfxXmp(path, "x1a")).rejects.toThrow("has no cross-reference table");
  expect((await readFile(path)).equals(before)).toBe(true);
});
