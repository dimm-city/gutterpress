import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import pageSizeCheck from "./page-size";
import { makeCtx } from "../../test-helpers/testkit";
import { resolveConfig } from "../../lib/manifest";

/** Run the check (dtrpg config, 621x810pt) on a PDF of pages sized `sizes`. */
async function checkSizes(sizes: Array<[number, number]>) {
  const dir = await mkdtemp(join(tmpdir(), "gutterpress-pagesize-"));
  try {
    const doc = await PDFDocument.create();
    for (const size of sizes) doc.addPage(size);
    const pdfPath = join(dir, "book.pdf");
    await writeFile(pdfPath, await doc.save());
    return await pageSizeCheck.run(makeCtx({ pdfPath, config: resolveConfig({}, { preset: "dtrpg" }) }));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("every page at the expected size passes", async () => {
  expect(await checkSizes([[621, 810], [621, 810], [621, 810]])).toEqual([]);
});

// DriveThru's "Correcting Most Common Print Errors": Affinity exports "All
// Spreads" by default, a single first page then double-width pages (#565).
test("a PDF exported as spreads fails on its first double-width page", async () => {
  const [r, ...rest] = await checkSizes([[621, 810], [1242, 810], [1242, 810]]);
  expect(rest).toEqual([]);
  expect(r?.severity).toBe("error");
  expect(r?.message).toBe(
    "Page size mismatch on 2 page(s), first page 2: expected ~621x810 pts, got 1242x810 pts. Twice the width: was the PDF exported as spreads instead of single pages?"
  );
});
