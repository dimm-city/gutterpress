/**
 * The pdfx tail of `runBuild` (`PdfOutput.finish`), end to end. It needs
 * Chromium, Ghostscript and qpdf, like the flatten integration tests, and is
 * skipped without them.
 *
 * The post-build gate must validate the manifest the build loaded (#496).
 * With no `--manifest` it used to look for one in the working directory —
 * none, for a CLI run from outside the book — and validated an empty
 * manifest's defaults, announcing that a book with `preset: dtrpg` had no
 * preset.
 *
 * The PDF/X file's Info /Creator must be Gutterpress (#497). Ghostscript's
 * pdfwrite keeps the input's Info entries over its DOCINFO pdfmark, so the
 * file used to carry Chromium's user-agent string; the engine stamps the raw
 * PDF it makes, so the converter keeps it.
 *
 * The file also states its PDF/X version as XMP (`pdfx-xmp.ts`).
 */
import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { resolveChromiumExecutable } from "./chromium";
import { resolveGhostscript } from "./ghostscript";
import { isToolAvailable } from "./tool-probe";
import { resetWarnOnce } from "./presets";
import { runBuild } from "./build-runner";
import { PACKAGE_VERSION } from "./version";

const tools =
  (await resolveChromiumExecutable()) && (await resolveGhostscript()) && (await isToolAvailable("qpdf"));
const testIf = tools ? test : test.skip;

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

testIf(
  "a pdfx build validates the manifest it loaded, names Gutterpress as Creator and states its version as XMP",
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-pdfx-finish-"));
    dirs.push(dir);
    await writeFile(join(dir, "manifest.yaml"), "title: Finish\nauthors: [F]\npreset: dtrpg\n", "utf8");
    await writeFile(join(dir, "book.md"), "# Finish\n\nOne page of text.\n", "utf8");

    // The notice prints once per process; an earlier run must not hide it here.
    resetWarnOnce();
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    let warnings: string[] = [];
    let pdfPath = "";
    try {
      const result = await runBuild({
        inputDir: dir,
        format: "pdfx",
        outDir: join(dir, "out"),
        skipLint: true,
        skipPreValidate: true,
        rawArgs: {},
      });
      pdfPath = result.pdfPath!;
      warnings = warn.mock.calls.map((c) => String(c[0]));
    } finally {
      warn.mockRestore();
    }
    expect(warnings.filter((w) => w.includes("No `preset` in manifest.yaml"))).toEqual([]);

    // Read as stored: pdf-lib would otherwise name itself as Producer on load.
    const bytes = await readFile(pdfPath);
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    expect(pdf.getCreator()).toBe(`Gutterpress ${PACKAGE_VERSION}`);
    expect(pdf.getProducer()).toMatch(/Ghostscript/);
    expect(bytes.toString("latin1")).toContain("<pdfx:GTS_PDFXConformance>PDF/X-1a:2001</pdfx:GTS_PDFXConformance>");
  },
  120_000
);

testIf(
  "withPlainPdf: one Chromium render makes both the plain PDF and the PDF/X, side by side in dist",
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-pdfx-both-"));
    dirs.push(dir);
    await writeFile(join(dir, "manifest.yaml"), "title: Both Files\nauthors: [F]\npreset: dtrpg\n", "utf8");
    await writeFile(join(dir, "book.md"), "# Both\n\nOne page of text.\n", "utf8");

    // Count the renders: every PDF Chromium writes is one printToPDF.
    const { launchChromium } = await import("../engine/shared/cdp.ts");
    let renders = 0;
    const engineBrowser = async () => {
      const browser = await launchChromium();
      const newPage = browser.newPage.bind(browser);
      browser.newPage = async () => {
        const page = await newPage();
        const print = page.printToPDF.bind(page);
        page.printToPDF = async (o) => {
          renders++;
          return print(o);
        };
        return page;
      };
      return browser;
    };
    const steps: string[] = [];
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    let result;
    try {
      result = await runBuild({
        inputDir: dir,
        format: "pdfx",
        withPlainPdf: true,
        skipLint: true,
        skipPreValidate: true,
        skipPostValidate: true,
        engineBrowser,
        onStep: (s) => steps.push(s),
        rawArgs: {},
      });
    } finally {
      warn.mockRestore();
    }
    expect(renders).toBe(1);
    expect(steps).toEqual(["converting"]);
    expect(result.pdfPath).toBe(join(dir, "dist", "both-files", "both-files-pdfx.pdf"));
    expect(result.plainPdfPath).toBe(join(dir, "dist", "both-files", "both-files-pdf.pdf"));
    const plain = await PDFDocument.load(await readFile(result.plainPdfPath!), { updateMetadata: false });
    const pdfx = await PDFDocument.load(await readFile(result.pdfPath!), { updateMetadata: false });
    expect(plain.getProducer() ?? "").not.toMatch(/Ghostscript/);
    expect(pdfx.getProducer()).toMatch(/Ghostscript/);
    expect(plain.getPageCount()).toBe(pdfx.getPageCount());
  },
  180_000
);
