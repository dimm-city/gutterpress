/**
 * Tests for the gutterpress check/validation system.
 *
 * Covers: registry, runner, formatter, manifest integration,
 * and individual check modules (unit-level, no external tools required).
 */

import { describe, test, expect, spyOn } from "bun:test";
import { mkdtemp, writeFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveConfig, resolveConfigForTarget } from "../lib/manifest";
import { UsageError } from "../lib/cli-args";
import type { ResolvedConfig } from "../schema/manifest.types";
import type { CheckResult, Check } from "./types";
import {
  registerCheck,
  getChecks,
  getCheckById,
  getAllCheckIds,
  resolveCheckSelectors,
} from "./registry";
import { runChecks } from "./runner";
import { formatReport } from "./formatter";
import { checkToolAvailability, reportMissingTools } from "./tool-check";
import { loadPdf, clearPdfCache } from "../lib/pdf-inspect";
import type { RunnerReport } from "./runner";
import { makeCtx } from "../test-helpers/testkit";

// Import all check modules so they self-register
import "./pdf/index";
import "./source/index";
import "./asset/index";
import "./heuristic/index";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeConfig(overrides: Partial<ResolvedConfig> = {}): ResolvedConfig {
  return resolveConfig({}, { ...overrides } as any);
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

describe("Check Registry", () => {
  test("all expected PDF checks are registered", () => {
    const ids = getAllCheckIds();
    const pdfIds = ids.filter((id) => id.startsWith("pdf."));
    expect(pdfIds).toContain("pdf.structure.qpdf");
    expect(pdfIds).toContain("pdf.print.page-size");
    expect(pdfIds).toContain("pdf.print.safe-margins");
    expect(pdfIds).toContain("pdf.print.pdfx-markers");
    expect(pdfIds).toContain("pdf.print.color-spaces");
    expect(pdfIds).toContain("pdf.print.embedded-fonts");
    expect(pdfIds).toContain("pdf.print.ink-coverage");
    expect(pdfIds).toContain("pdf.print.black-text");
    expect(pdfIds).toContain("pdf.print.signature");
    expect(pdfIds).toContain("pdf.nav.bookmarks");
    expect(pdfIds).toContain("pdf.nav.toc-links");
    expect(pdfIds).toContain("pdf.nav.cross-refs");
    expect(pdfIds).toContain("pdf.nav.page-labels");
    expect(pdfIds).toContain("pdf.print.image-resolution");
    expect(pdfIds).toContain("pdf.print.transparency");
    expect(pdfIds).toContain("pdf.print.bleed");
    expect(pdfIds).toContain("pdf.print.pdfx-metadata");
  });

  test("all expected source checks are registered", () => {
    const ids = getAllCheckIds();
    const sourceIds = ids.filter((id) => id.startsWith("source."));
    expect(sourceIds).toContain("source.markdownlint");
    expect(sourceIds).toContain("source.htmlhint");
    expect(sourceIds).toContain("source.stylelint");
    expect(sourceIds).toContain("source.css-ownership");
    expect(sourceIds).toContain("source.links.local-refs");
    expect(sourceIds).toContain("source.links.dangling");
    expect(sourceIds).toContain("source.accessibility.alt-text");
    expect(sourceIds).toContain("source.accessibility.heading-order");
    expect(sourceIds).toContain("source.markdown.layout-markers");
  });

  test("all expected asset checks are registered", () => {
    const ids = getAllCheckIds();
    const assetIds = ids.filter((id) => id.startsWith("asset."));
    expect(assetIds).toContain("asset.image.file-size");
    expect(assetIds).toContain("asset.image.alpha-channel");
    expect(assetIds).toContain("asset.font.approved-files");
    expect(assetIds).toContain("asset.font.license");
  });

  test("all expected heuristic checks are registered", () => {
    const ids = getAllCheckIds();
    const hIds = ids.filter((id) => id.startsWith("heuristic."));
    expect(hIds).toContain("heuristic.whitespace.text-density");
    expect(hIds).toContain("heuristic.chunking.section-density");
    expect(hIds).toContain("heuristic.decoration.layer-count");
    expect(hIds).toContain("heuristic.layout.placement-variance");
  });

  test("getCheckById returns the correct check", () => {
    const check = getCheckById("pdf.structure.qpdf");
    expect(check).toBeDefined();
    expect(check!.id).toBe("pdf.structure.qpdf");
    expect(check!.category).toBe("pdf");
    expect(check!.phase).toBe("post-build");
  });

  test("getCheckById returns undefined for unknown id", () => {
    expect(getCheckById("nonexistent.check")).toBeUndefined();
  });

  test("getChecks filters by category", () => {
    const pdfChecks = getChecks({ category: "pdf" });
    expect(pdfChecks.length).toBeGreaterThan(0);
    expect(pdfChecks.every((c) => c.category === "pdf")).toBe(true);
  });

  test("getChecks filters by phase", () => {
    const preBuild = getChecks({ phase: "pre-build" });
    expect(preBuild.length).toBeGreaterThan(0);
    expect(preBuild.every((c) => c.phase === "pre-build")).toBe(true);

    const postBuild = getChecks({ phase: "post-build" });
    expect(postBuild.length).toBeGreaterThan(0);
    expect(postBuild.every((c) => c.phase === "post-build")).toBe(true);
  });

  test("getChecks filters by multiple categories", () => {
    const checks = getChecks({ category: ["source", "asset"] });
    expect(checks.length).toBeGreaterThan(0);
    expect(
      checks.every((c) => c.category === "source" || c.category === "asset")
    ).toBe(true);
  });

  test("getChecks filters by explicit IDs", () => {
    const checks = getChecks({
      ids: ["pdf.structure.qpdf", "pdf.print.page-size"],
    });
    expect(checks).toHaveLength(2);
    expect(checks.map((c) => c.id).sort()).toEqual([
      "pdf.print.page-size",
      "pdf.structure.qpdf",
    ]);
  });

  test("check modules have required fields", () => {
    const all = getChecks();
    for (const check of all) {
      expect(check.id).toBeTruthy();
      expect(check.name).toBeTruthy();
      expect(check.description).toBeTruthy();
      expect(["source", "pdf", "asset", "heuristic"]).toContain(check.category);
      expect(["pre-build", "post-build"]).toContain(check.phase);
      expect(typeof check.run).toBe("function");
    }
  });

  test("registerCheck returns an unregister function; double-unregister is a no-op", async () => {
    const check: Check = {
      id: "test.registry-seam",
      name: "Registry Seam",
      description: "Throwaway check pinning the register/unregister seam",
      category: "pdf",
      phase: "post-build",
      async run(): Promise<CheckResult[]> {
        return [];
      },
    };
    const unregister = registerCheck(check);
    try {
      // Present in an unfiltered run while registered.
      const report = await runChecks(makeCtx());
      expect(report.passed).toContain("test.registry-seam");
    } finally {
      unregister();
    }
    // Absent everywhere after unregister.
    expect(getCheckById("test.registry-seam")).toBeUndefined();
    expect(getChecks().some((c) => c.id === "test.registry-seam")).toBe(false);
    // Double-unregister is a harmless no-op.
    expect(() => unregister()).not.toThrow();
    expect(getCheckById("test.registry-seam")).toBeUndefined();
  });

  test("total registered check count", () => {
    // Count built-in checks only. `bun test` runs the CLI test files in one
    // shared process (no --isolate), so other files that register throwaway
    // `test.*` checks into the module-level registry can be present here
    // depending on file execution order (this surfaced as a CI-only failure
    // when the pdf-inspect fixture tests ran and shifted ordering). Built-in
    // checks are namespaced by category (pdf/source/asset/heuristic) and never
    // start with `test.`, so excluding those makes the count deterministic.
    const all = getAllCheckIds().filter((id) => !id.startsWith("test."));
    // 17 pdf + 11 source + 4 asset + 4 heuristic = 36
    // (source.sync.merge-markers added 0.10.1 — the converge merge's marker
    // blocks and kept-both `.online` siblings were invisible until print;
    // source.callout-validation removed with ::: container syntax, 2026-05-17;
    // asset.font.missing-refs removed — lib/asset-inline.ts's `inlineStyles`
    // now READS every referenced font to embed it, so a missing font is
    // already a hard build error with an exact path. The old regex-based
    // CSS-text scan was both redundant with that and strictly worse: it
    // treated commented-out @font-face blocks as live, never percent-decoded
    // (so a correct url("Source%20Sans%20Pro.ttf") failed the build), and
    // mis-diagnosed protocol-relative //host/f.woff2 refs;
    // source.css-ownership added 0.10.7 (#232) — optional CSS ownership
    // contract, reports nothing without a project-supplied contract file;
    // source.links.dangling added 0.10.9 (#263) — relative links a PDF cannot
    // open, whose href the print build drops;
    // pdf.print.black-text and pdf.print.signature added 0.11.17 (#336);
    // source.characters added 0.11.19 (#382);
    // pdf.print.safe-margins added 0.11.20 — text kept `page.safe` inside the
    // trim; asset.image.color-space, asset.image.resolution,
    // asset.image.tac-raster and pdf.print.rasterized-pages removed 0.11.21 —
    // each guessed at print output the build and the PDF checks measure;
    // asset.font.approved-files removed in 0.11.23's betas (#443) and restored
    // before its release, its list a `checks:` option (#483).)
    expect(all.length).toBe(36);
  });
});

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

describe("Check Runner", () => {
  test("filters by phase", async () => {
    // post-build without a pdfPath: every post-build check should
    // return [] because they early-return when pdfPath is missing
    const ctx = makeCtx({ pdfPath: undefined });
    const report = await runChecks(ctx, { phase: "post-build" });
    expect(report.summary.total).toBeGreaterThan(0);
    // all should pass because they skip when no pdf
    expect(report.summary.errors).toBe(0);
  });

  test("filters by category", async () => {
    const ctx = makeCtx();
    const report = await runChecks(ctx, { category: ["heuristic"] });
    expect(report.summary.total).toBeGreaterThan(0);
  });

  test("only filter selects specific checks", async () => {
    const ctx = makeCtx();
    const report = await runChecks(ctx, {
      only: ["pdf.structure.qpdf"],
    });
    // Should only run one check
    expect(report.summary.total).toBe(1);
  });

  test("only filter supports wildcard selectors", async () => {
    const ctx = makeCtx();
    const report = await runChecks(ctx, {
      only: ["source.accessibility.*"],
    });
    expect(report.summary.total).toBe(2);
    expect(report.passed.slice().sort()).toEqual([
      "source.accessibility.alt-text",
      "source.accessibility.heading-order",
    ]);
  });

  test("skip filter excludes checks", async () => {
    const ctx = makeCtx();
    const allReport = await runChecks(ctx, { category: ["heuristic"] });
    const skipReport = await runChecks(ctx, {
      category: ["heuristic"],
      skip: ["heuristic.whitespace.text-density"],
    });
    expect(skipReport.summary.total).toBe(allReport.summary.total - 1);
  });

  test("skip filter supports wildcard selectors", async () => {
    const ctx = makeCtx();
    const allReport = await runChecks(ctx, { category: ["source"] });
    const skipReport = await runChecks(ctx, {
      category: ["source"],
      skip: ["source.accessibility.*"],
    });
    expect(skipReport.summary.total).toBe(allReport.summary.total - 2);
  });

  test("manifest check disable works", async () => {
    const config = makeConfig();
    config.checks["pdf.structure.qpdf"] = "off";
    const ctx = makeCtx({ config });
    const report = await runChecks(ctx, {
      only: ["pdf.structure.qpdf"],
    });
    // The check should be filtered out by the manifest disable
    expect(report.summary.total).toBe(0);
  });

  test("severity override from manifest", async () => {
    const config = makeConfig();
    config.checks["heuristic.whitespace.text-density"] = "info";
    // text-density check skips when no pdfPath, so it "passes"
    // but the override would apply if it returned results
    const ctx = makeCtx({ config });
    const report = await runChecks(ctx, {
      only: ["heuristic.whitespace.text-density"],
    });
    expect(report.summary.total).toBe(1);
  });

  test("check that throws is caught and reported as error", async () => {
    // Register a temporary check that throws
    const throwingCheck: Check = {
      id: "test.throwing-check",
      name: "Throwing Check",
      description: "Intentionally throws for testing",
      category: "pdf",
      phase: "post-build",
      async run(): Promise<CheckResult[]> {
        throw new Error("intentional test error");
      },
    };
    const unregister = registerCheck(throwingCheck);

    try {
      const ctx = makeCtx();
      const report = await runChecks(ctx, {
        only: ["test.throwing-check"],
      });
      expect(report.summary.errors).toBe(1);
      expect(report.errors[0]!.message).toContain("intentional test error");
    } finally {
      unregister();
    }
  });

  test("completed run leaves the pdf document cache empty", async () => {
    const { PDFDocument } = await import("pdf-lib");
    const docu = await PDFDocument.create();
    docu.addPage([612, 792]);
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-runnercache-"));
    const pdfPath = join(dir, "run.pdf");
    await writeFile(pdfPath, await docu.save());

    let seen: unknown;
    const cacheCheck: Check = {
      id: "test.pdf-cache-check",
      name: "PDF Cache Check",
      description: "Loads a PDF through the shared document cache",
      category: "pdf",
      phase: "post-build",
      async run(): Promise<CheckResult[]> {
        seen = await loadPdf(pdfPath);
        return [];
      },
    };
    const unregister = registerCheck(cacheCheck);

    try {
      const ctx = makeCtx();
      await runChecks(ctx, { only: ["test.pdf-cache-check"] });

      // The runner clears the cache at run end (its docblock's "natural
      // boundary"), so a fresh load re-parses instead of returning the run's
      // cached (and now destroyed) document.
      const after = await loadPdf(pdfPath);
      expect(seen).toBeTruthy();
      expect(after).not.toBe(seen);
    } finally {
      unregister();
      clearPdfCache();
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("overlapping runs: one run completing must not destroy the other run's documents", async () => {
    // runChecks is a public lib export served by a long-lived host (the
    // desktop), where two runs CAN overlap — e.g. a Problems-panel lint run
    // and a publish preflight. The completing run's end-of-run cache reclaim
    // must not destroy PDF documents the still-active run is reading, or that
    // run reports spurious "Transport destroyed" errors on a valid PDF.
    const { PDFDocument } = await import("pdf-lib");
    const docu = await PDFDocument.create();
    docu.addPage([612, 792]);
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-overlap-"));
    const pdfPath = join(dir, "overlap.pdf");
    await writeFile(pdfPath, await docu.save());

    // Run B loads a document, signals it, then parks until run A has fully
    // completed — so A's end-of-run reclaim happens while B holds a live doc.
    let openGate!: () => void;
    const gate = new Promise<void>((r) => {
      openGate = r;
    });
    let signalLoaded!: () => void;
    const loaded = new Promise<void>((r) => {
      signalLoaded = r;
    });
    let pageError: unknown = null;
    const checkB: Check = {
      id: "test.overlap-b",
      name: "Overlap B",
      description: "Parks mid-check while holding a cached document",
      category: "pdf",
      phase: "post-build",
      async run(): Promise<CheckResult[]> {
        const doc = (await loadPdf(pdfPath))!;
        signalLoaded();
        await gate; // run A completes (and hits its finally) while parked here
        try {
          await doc.getPage(1);
        } catch (err) {
          pageError = err;
        }
        return [];
      },
    };
    const checkA: Check = {
      id: "test.overlap-a",
      name: "Overlap A",
      description: "Completes while run B is parked",
      category: "pdf",
      phase: "post-build",
      async run(): Promise<CheckResult[]> {
        return [];
      },
    };
    const unregisterB = registerCheck(checkB);
    const unregisterA = registerCheck(checkA);

    try {
      const ctx = makeCtx();
      const runB = runChecks(ctx, { only: ["test.overlap-b"] });
      await loaded; // B now holds a document from the shared cache
      await runChecks(ctx, { only: ["test.overlap-a"] }); // A runs to completion
      openGate();
      await runB;

      expect(pageError).toBeNull();
    } finally {
      unregisterB();
      unregisterA();
      clearPdfCache();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// Selector resolution — a mistyped --only/--skip selector must NOT silently
// resolve to nothing and produce a false "PASSED" (regression guard).
// ---------------------------------------------------------------------------

describe("resolveCheckSelectors reports unmatched selectors", () => {
  test("valid selector resolves and reports no unmatched", () => {
    const { resolved, unmatched } = resolveCheckSelectors([
      "pdf.structure.qpdf",
    ]);
    expect(resolved).toEqual(["pdf.structure.qpdf"]);
    expect(unmatched).toEqual([]);
  });

  test("wildcard selector resolves and reports no unmatched", () => {
    const { resolved, unmatched } = resolveCheckSelectors([
      "source.accessibility.*",
    ]);
    expect(resolved.slice().sort()).toEqual([
      "source.accessibility.alt-text",
      "source.accessibility.heading-order",
    ]);
    expect(unmatched).toEqual([]);
  });

  test("unknown selector is surfaced as unmatched", () => {
    const { resolved, unmatched } = resolveCheckSelectors([
      "pdf.print.typo",
    ]);
    expect(resolved).toEqual([]);
    expect(unmatched).toEqual(["pdf.print.typo"]);
  });

  test("mix of valid and typo selectors keeps them separate", () => {
    const { resolved, unmatched } = resolveCheckSelectors([
      "pdf.structure.qpdf",
      "does.not.exist",
    ]);
    expect(resolved).toEqual(["pdf.structure.qpdf"]);
    expect(unmatched).toEqual(["does.not.exist"]);
  });
});

describe("Runner surfaces unknown selectors instead of silent PASS", () => {
  test("unknown --only selector produces an error, not a false green", async () => {
    const ctx = makeCtx();
    const report = await runChecks(ctx, { only: ["pdf.print.typo"] });
    // Must NOT be a silent green: zero checks ran but the run must signal error.
    expect(report.summary.errors).toBeGreaterThan(0);
    expect(
      report.errors.some((r) => r.message.includes("pdf.print.typo"))
    ).toBe(true);
  });

  test("valid --only selector stays clean (happy path unchanged)", async () => {
    const ctx = makeCtx();
    const report = await runChecks(ctx, { only: ["pdf.structure.qpdf"] });
    expect(report.summary.total).toBe(1);
    expect(report.summary.errors).toBe(0);
  });

  test("unknown --skip selector is surfaced as an error", async () => {
    const ctx = makeCtx();
    const report = await runChecks(ctx, {
      category: ["heuristic"],
      skip: ["heuristic.whitespace.typo"],
    });
    expect(
      report.errors.some((r) => r.message.includes("heuristic.whitespace.typo"))
    ).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Formatter
// ---------------------------------------------------------------------------

describe("Check Formatter", () => {
  function makeReport(overrides: Partial<RunnerReport> = {}): RunnerReport {
    return {
      results: [],
      suppressed: [],
      errors: [],
      warnings: [],
      infos: [],
      passed: [],
      summary: { total: 0, errors: 0, warnings: 0, infos: 0, passed: 0 },
      ...overrides,
    };
  }

  test("formatReport text mode outputs to console without throwing", () => {
    const report = makeReport({
      warnings: [
        { checkId: "test", severity: "warning", message: "warn msg" },
      ],
      errors: [
        { checkId: "test", severity: "error", message: "err msg" },
      ],
      summary: { total: 2, errors: 1, warnings: 1, infos: 0, passed: 0 },
    });
    // Should not throw
    expect(() => formatReport(report, "text")).not.toThrow();
  });

  test("formatReport json mode outputs valid JSON", () => {
    const report = makeReport({
      results: [
        {
          checkId: "pdf.structure.qpdf",
          severity: "warning",
          message: "structural issue",
          file: "/tmp/test.pdf",
        },
      ],
      summary: { total: 1, errors: 0, warnings: 1, infos: 0, passed: 0 },
    });

    // Capture stdout (the JSON report is written there directly, not via console.log)
    const originalWrite = process.stdout.write;
    let jsonOutput = "";
    process.stdout.write = ((chunk: string) => {
      jsonOutput += chunk;
      return true;
    }) as typeof process.stdout.write;

    formatReport(report, "json");
    process.stdout.write = originalWrite;

    const parsed = JSON.parse(jsonOutput);
    expect(parsed.results).toHaveLength(1);
    expect(parsed.results[0].checkId).toBe("pdf.structure.qpdf");
    expect(parsed.summary.warnings).toBe(1);
  });

  test("formatReport text mode shows PASSED for clean report", () => {
    const report = makeReport({
      passed: ["pdf.structure.qpdf"],
      summary: { total: 1, errors: 0, warnings: 0, infos: 0, passed: 1 },
    });
    expect(() => formatReport(report, "text")).not.toThrow();
  });

  test("formatReport text mode orders results by ascending severity (infos, warnings, errors, summary)", () => {
    // Errors must land directly above the verdict line — not sandwiched
    // between warnings and infos (issue #87).
    const report = makeReport({
      infos: [{ checkId: "test", severity: "info", message: "info msg" }],
      warnings: [{ checkId: "test", severity: "warning", message: "warn msg" }],
      errors: [{ checkId: "test", severity: "error", message: "err msg" }],
      summary: { total: 3, errors: 1, warnings: 1, infos: 1, passed: 0 },
    });

    const lines: string[] = [];
    const capture = (msg: string) => { lines.push(String(msg)); };
    const orig = { log: console.log, warn: console.warn, error: console.error };
    console.log = capture as typeof console.log;
    console.warn = capture as typeof console.warn;
    console.error = capture as typeof console.error;
    try {
      formatReport(report, "text");
    } finally {
      console.log = orig.log;
      console.warn = orig.warn;
      console.error = orig.error;
    }

    const indexOf = (needle: string) => lines.findIndex((l) => l.includes(needle));
    expect(indexOf("info msg")).toBeGreaterThanOrEqual(0);
    expect(indexOf("info msg")).toBeLessThan(indexOf("warn msg"));
    expect(indexOf("warn msg")).toBeLessThan(indexOf("err msg"));
    expect(indexOf("err msg")).toBeLessThan(indexOf("VALIDATION FAILED"));
  });
});

// ---------------------------------------------------------------------------
// Manifest / Config integration
// ---------------------------------------------------------------------------

describe("Manifest checks and thresholds", () => {
  test("resolveConfig carries the preset's check levels and thresholds", () => {
    const config = resolveConfig({}, {});
    expect(config.checks["pdf.structure.qpdf"]).toBe("error");
    expect(config.checks["pdf.print.pdfx-markers"]).toBe("error");
    // No entry: the check runs at its own severity.
    expect(config.checks["pdf.print.transparency"]).toBeUndefined();
    expect(config.validate.assets.maxImageSize).toBe(10_000_000);
    expect(config.validate.heuristics.textDensityRange.min).toBe(200);
  });

  test("manifest check levels merge over the preset's", () => {
    const config = resolveConfig(
      {},
      {
        checks: {
          "pdf.structure.qpdf": "off",
          "heuristic.whitespace.text-density": "info",
        },
      }
    );
    expect(config.checks["pdf.structure.qpdf"]).toBe("off");
    expect(config.checks["heuristic.whitespace.text-density"]).toBe("info");
    expect(config.checks["pdf.print.pdfx-markers"]).toBe("error");
  });

  // #483: a book overrides a threshold as an option of its check (#443's
  // "a threshold override is a checks.<id> option"), as 0.11.22's ink /
  // validate / page.tolerance keys did.
  test("a check's options override the preset's and the target's numbers", () => {
    const manifest = {
      preset: "book" as const,
      checks: {
        "pdf.print.ink-coverage": { maxTac: 300, tacTolerance: 2 },
        "pdf.print.page-size": { tolerance: 3 },
        "pdf.print.image-resolution": { minImageResolution: 150 },
        "pdf.print.bleed": { bleedSize: 12 },
        "asset.image.file-size": { maxImageSize: 5000 },
        "asset.font.approved-files": { approvedFontFiles: ["fonts/*.otf"] },
        "heuristic.decoration.layer-count": { maxDecorativeLayers: 2 },
        "heuristic.whitespace.text-density": { textDensityRange: { max: 4000 } },
        "heuristic.chunking.section-density": { maxParagraphsPerSection: 3 },
      },
    };
    const config = resolveConfig({}, manifest);
    expect(config.ink).toEqual({ maxTac: 300, tacTolerance: 2 });
    expect(config.page.tolerance).toBe(3);
    expect(config.validate).toEqual({
      assets: { maxImageSize: 5000, approvedFontFiles: ["fonts/*.otf"] },
      pdf: { minImageResolution: 150, bleedSize: 12 },
      // A range merges key by key: the preset's min stays.
      heuristics: { maxDecorativeLayers: 2, textDensityRange: { min: 200, max: 4000 }, maxParagraphsPerSection: 3 },
    });
    // The book's option beats the publish target's (itch sets 0 = no floor).
    expect(resolveConfigForTarget({}, manifest, "itch").validate.pdf.minImageResolution).toBe(150);
    expect(resolveConfigForTarget({}, { preset: "book" }, "itch").validate.pdf.minImageResolution).toBe(0);
  });

  test("an entry with options keeps the preset's level unless it sets `level`", () => {
    const config = resolveConfig({}, {
      preset: "book",
      checks: {
        "pdf.print.bleed": { bleedSize: 12 },
        "pdf.nav.bookmarks": { level: "warn" },
        "pdf.print.ink-coverage": { level: "error", maxTac: 300 },
      },
    });
    expect(config.checks["pdf.print.bleed"]).toBe("off");
    expect(config.checks["pdf.nav.bookmarks"]).toBe("warning");
    expect(config.checks["pdf.print.ink-coverage"]).toBe("error");
    expect(config.ink.maxTac).toBe(300);
  });

  test("an option the check does not take, or a value of the wrong kind, is a usage error naming it", () => {
    const resolve = (checks: Record<string, unknown>) => () => resolveConfig({}, { checks } as never);
    expect(resolve({ "pdf.print.ink-coverage": { maxTAC: 300 } })).toThrow(UsageError);
    expect(resolve({ "pdf.print.ink-coverage": { maxTAC: 300 } })).toThrow(
      "`checks.pdf.print.ink-coverage` has no option `maxTAC`. It takes `level` and `maxTac`, `tacTolerance`.",
    );
    expect(resolve({ "pdf.nav.bookmarks": { maxTac: 1 } })).toThrow("It takes only `level`");
    expect(resolve({ "pdf.print.ink-coverage": { maxTac: "high" } })).toThrow(
      "`checks.pdf.print.ink-coverage.maxTac` must be a number, 0 or more",
    );
    expect(resolve({ "asset.font.approved-files": { approvedFontFiles: "fonts/*.otf" } })).toThrow("list of file patterns");
    expect(resolve({ "heuristic.whitespace.text-density": { textDensityRange: { most: 1 } } })).toThrow("`{ min, max }`");
    expect(resolve({ "pdf.print.ink-coverage": { level: "loud" } })).toThrow("`checks.pdf.print.ink-coverage.level` must be");
  });
});

describe("Approved font files check (#483)", () => {
  test("reports a font file no pattern approves, and nothing without a list", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-approved-fonts-"));
    try {
      await mkdir(join(dir, "fonts"), { recursive: true });
      await writeFile(join(dir, "fonts", "body.otf"), "");
      await writeFile(join(dir, "fonts", "stray.ttf"), "");
      const check = getCheckById("asset.font.approved-files")!;
      expect(check).toBeDefined();
      expect(await check.run(makeCtx({ inputDir: dir }))).toEqual([]);
      const config = resolveConfig({}, { checks: { "asset.font.approved-files": { approvedFontFiles: ["fonts/*.otf"] } } });
      const results = await check.run(makeCtx({ config, inputDir: dir }));
      expect(results.map((r) => [r.severity, r.message, r.file])).toEqual([
        ["warning", "Font file not in approved list", join(dir, "fonts", "stray.ttf")],
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// Individual check unit tests (no external tools needed)
// ---------------------------------------------------------------------------

describe("Local markdown refs check", () => {
  test("missing images warn for placeholder fallback while missing links remain errors", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-"));
    const mainFile = join(dir, "main.md");
    await writeFile(join(dir, "ok.md"), "# ok\n");
    await writeFile(
      mainFile,
      [
        "[ok](./ok.md)",
        "[missing](./missing.md)",
        "![img](./missing.png)",
        "",
        "[ref]: ./also-missing.md",
        "[reference consumer][ref]",
        "[external](https://example.com)",
      ].join("\n")
    );

    const check = getCheckById("source.links.local-refs")!;
    const ctx = makeCtx({ inputDir: dir, markdownFiles: [mainFile] });
    const results = await check.run(ctx);

    expect(results).toHaveLength(3);
    expect(results.filter((r) => r.severity === "error")).toHaveLength(2);
    const image = results.find((r) => r.code === "missing-image-placeholder");
    expect(image?.severity).toBe("warning");
    expect(image?.message).toContain("./missing.png");
    expect(image?.file).toBe(mainFile);
    expect(image?.line).toBe(3);
  });

  test("ignores URL and fragment destinations while probing local paths without suffixes", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-url-suffix-"));
    const mainFile = join(dir, "main.md");
    await writeFile(join(dir, "exists.md"), "# Existing\n");
    await writeFile(
      mainFile,
      [
        "[same page](#section)",
        "[query only](?print=1)",
        "[external](https://example.com/file.pdf#section)",
        "https://example.com/linkified.pdf",
        "[mail](mailto:reader@example.com)",
        "[ftp](ftp://example.com/file.pdf)",
        "[blob](blob:https://example.com/id)",
        "[protocol relative](//cdn.example.com/file.pdf)",
        "[existing anchor](./exists.md#section)",
        "[existing query](./exists.md?print=1)",
        "[missing anchor](./missing.md#section)",
      ].join("\n"),
    );

    const check = getCheckById("source.links.local-refs")!;
    const results = await check.run(makeCtx({ inputDir: dir, markdownFiles: [mainFile] }));
    expect(results).toHaveLength(1);
    expect(results[0]?.line).toBe(11);
    expect(results[0]?.message).toContain("./missing.md#section");
  });

  test("uses project plugins that disable rendered link and image syntax", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-plugin-disable-"));
    try {
      const mainFile = join(dir, "main.md");
      await writeFile(
        join(dir, "disable-refs.mjs"),
        `export default function (md) { md.inline.ruler.disable(["link", "image"]); }\n`,
      );
      await writeFile(mainFile, "[not rendered](missing.pdf) ![also not rendered](missing.png)\n");
      const config = resolveConfig({}, {
        preset: "book",
        extensions: ["./disable-refs.mjs"],
      });

      const check = getCheckById("source.links.local-refs")!;
      expect(
        await check.run(makeCtx({ config, inputDir: dir, markdownFiles: [mainFile] })),
      ).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("checks plugin-synthesized link and image tokens at their inline block", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-plugin-add-"));
    try {
      const mainFile = join(dir, "main.md");
      await writeFile(
        join(dir, "add-refs.mjs"),
        [
          "export default function (md) {",
          '  md.core.ruler.push("add_local_refs", (state) => {',
          '    const inline = state.tokens.find((token) => token.type === "inline");',
          "    if (!inline) return;",
          '    const link = new state.Token("link_open", "a", 1);',
          '    link.attrSet("href", "plugin-local.pdf");',
          '    const image = new state.Token("image", "img", 0);',
          '    image.attrSet("src", "plugin-local.png");',
          '    const fileImage = new state.Token("image", "img", 0);',
          '    fileImage.attrSet("src", "file:///etc/passwd");',
          "    inline.children = [...(inline.children || []), link, image, fileImage];",
          "  });",
          "}",
          "",
        ].join("\n"),
      );
      await writeFile(mainFile, "Plugin-authored block.\n");
      const config = resolveConfig({}, {
        preset: "book",
        extensions: ["./add-refs.mjs"],
      });

      const check = getCheckById("source.links.local-refs")!;
      const results = await check.run(
        makeCtx({ config, inputDir: dir, markdownFiles: [mainFile] }),
      );
      expect(results).toHaveLength(3);
      expect(
        results.some(
          (result) =>
            result.line === 1 &&
            result.severity === "error" &&
            result.message.includes("plugin-local.pdf"),
        ),
      ).toBe(true);
      expect(
        results.some(
          (result) =>
            result.line === 1 &&
            result.severity === "error" &&
            result.message.includes("must be relative to the book folder"),
        ),
      ).toBe(true);
      expect(
        results.some(
          (result) =>
            result.line === 1 &&
            result.severity === "warning" &&
            result.code === "missing-image-placeholder" &&
            result.message.includes("plugin-local.png"),
        ),
      ).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("ignores Markdown-looking refs in raw HTML and code blocks", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-literals-"));
    const mainFile = join(dir, "main.md");
    await writeFile(
      mainFile,
      [
        "<table>",
        '<tr><td>![example](not-an-image.png) and [example](not-a-link.pdf)</td></tr>',
        "</table>",
        "",
        "```markdown",
        "![fenced](also-not-an-image.png)",
        "```",
        "",
        "    [indented](also-not-a-link.pdf)",
      ].join("\n"),
    );

    const check = getCheckById("source.links.local-refs")!;
    const ctx = makeCtx({ inputDir: dir, markdownFiles: [mainFile] });
    expect(await check.run(ctx)).toEqual([]);
  });

  test("does not treat footnote definition prose as a link destination", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-footnotes-"));
    const mainFile = join(dir, "main.md");
    await writeFile(
      mainFile,
      [
        "A note.[^demo] Another.[^second] Continued.[^continued]",
        "",
        "[^demo]: This is ordinary footnote prose.",
        "[^second]: A second footnote.",
        "[^continued]: Introductory footnote prose.",
        "    [live link](missing-footnote.pdf) and ![live art](missing-footnote.png)",
        "",
        "[still checked](missing.pdf)",
      ].join("\n"),
    );

    const check = getCheckById("source.links.local-refs")!;
    const ctx = makeCtx({ inputDir: dir, markdownFiles: [mainFile] });
    const results = await check.run(ctx);
    expect(results).toHaveLength(3);
    expect(
      results.some(
        (r) =>
          r.line === 6 &&
          r.severity === "error" &&
          r.message.includes("missing-footnote.pdf"),
      ),
    ).toBe(true);
    expect(
      results.some(
        (r) =>
          r.line === 6 &&
          r.severity === "warning" &&
          r.code === "missing-image-placeholder" &&
          r.message.includes("missing-footnote.png"),
      ),
    ).toBe(true);
    expect(
      results.some(
        (r) => r.line === 8 && r.severity === "error" && r.message.includes("missing.pdf"),
      ),
    ).toBe(true);
  });

  test("checks caret reference definitions rejected by the footnote grammar", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-caret-"));
    const mainFile = join(dir, "main.md");
    await writeFile(
      mainFile,
      [
        "[^]: missing-empty-caret.pdf",
        "[empty caret reference][^]",
        "",
        "[^ spaced]: missing-spaced-caret.pdf",
        "[spaced caret reference][^ spaced]",
        "",
        "[^valid]: This valid footnote prose is not a destination.",
      ].join("\n"),
    );

    const check = getCheckById("source.links.local-refs")!;
    const ctx = makeCtx({ inputDir: dir, markdownFiles: [mainFile] });
    const results = await check.run(ctx);
    expect(results).toHaveLength(2);
    expect(
      results.some((r) => r.line === 2 && r.message.includes("missing-empty-caret.pdf")),
    ).toBe(true);
    expect(
      results.some((r) => r.line === 5 && r.message.includes("missing-spaced-caret.pdf")),
    ).toBe(true);
  });

  test("masks arbitrary backtick code spans but checks real refs on the same line", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-code-span-"));
    const mainFile = join(dir, "main.md");
    await writeFile(
      mainFile,
      [
        "``[literal](missing-double.pdf)`` and [live](missing-live.pdf)",
        "````![literal](missing-four.png)```` and ![live](missing-live.png)",
      ].join("\n"),
    );

    const check = getCheckById("source.links.local-refs")!;
    const ctx = makeCtx({ inputDir: dir, markdownFiles: [mainFile] });
    const results = await check.run(ctx);
    expect(results).toHaveLength(2);
    expect(
      results.some(
        (r) => r.line === 1 && r.severity === "error" && r.message.includes("missing-live.pdf"),
      ),
    ).toBe(true);
    expect(
      results.some(
        (r) =>
          r.line === 2 &&
          r.severity === "warning" &&
          r.code === "missing-image-placeholder" &&
          r.message.includes("missing-live.png"),
      ),
    ).toBe(true);
    expect(results.some((r) => r.message.includes("missing-double.pdf"))).toBe(false);
    expect(results.some((r) => r.message.includes("missing-four.png"))).toBe(false);
  });

  test("a remote image, in markdown or raw HTML, is an error; a remote link is not", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-remote-img-"));
    const mainFile = join(dir, "main.md");
    await writeFile(
      mainFile,
      [
        "![pic](https://example.com/a.png)",
        "[link](https://example.com)",
        "",
        '<img alt="raw" src="http://example.com/b.png">',
        "",
        "Text <img src='//example.com/c.png'> inline.",
        "",
        "`<img src=\"https://example.com/code.png\">`",
      ].join("\n"),
    );

    const check = getCheckById("source.links.local-refs")!;
    const results = await check.run(makeCtx({ inputDir: dir, markdownFiles: [mainFile] }));

    expect(results.map((r) => [r.line, r.severity])).toEqual([
      [1, "error"],
      [4, "error"],
      [6, "error"],
    ]);
    expect(results[0]!.message).toContain("https://example.com/a.png");
    expect(results[1]!.message).toContain("http://example.com/b.png");
    expect(results[2]!.message).toContain("//example.com/c.png");
  });

  test("raw HTML that only looks like a remote image is not one", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-img-lookalike-"));
    const mainFile = join(dir, "main.md");
    await writeFile(
      mainFile,
      [
        '<!-- <img src="https://example.com/commented.png"> -->',
        "",
        'Text <img data-src="https://example.com/lazy.png" alt="x"> inline.',
        "",
        '<img alt="src=https://example.com/alt.png" src="local.png">',
        "",
        "<!--",
        '<img src="https://example.com/multi.png">',
        "-->",
        "",
        '<img alt="real" src="https://example.com/real.png">',
      ].join("\n"),
    );

    const check = getCheckById("source.links.local-refs")!;
    const results = await check.run(makeCtx({ inputDir: dir, markdownFiles: [mainFile] }));

    expect(results.map((r) => [r.line, r.severity])).toEqual([[11, "error"]]);
    expect(results[0]!.message).toContain("https://example.com/real.png");
  });

  test("masks inline HTML attributes and comments but checks same-line Markdown", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-inline-html-"));
    const mainFile = join(dir, "main.md");
    await writeFile(
      mainFile,
      [
        '<span data-demo="[literal](missing-attr.pdf)">text</span> [real](missing-real.pdf)',
        "Text <!-- [literal](missing-comment.pdf) --> [also](missing-also.pdf)",
      ].join("\n"),
    );

    const check = getCheckById("source.links.local-refs")!;
    const ctx = makeCtx({ inputDir: dir, markdownFiles: [mainFile] });
    const results = await check.run(ctx);
    expect(results).toHaveLength(2);
    expect(
      results.some(
        (r) => r.line === 1 && r.severity === "error" && r.message.includes("missing-real.pdf"),
      ),
    ).toBe(true);
    expect(
      results.some(
        (r) => r.line === 2 && r.severity === "error" && r.message.includes("missing-also.pdf"),
      ),
    ).toBe(true);
    expect(results.some((r) => r.message.includes("missing-attr.pdf"))).toBe(false);
    expect(results.some((r) => r.message.includes("missing-comment.pdf"))).toBe(false);
  });

  test("masks multiline code spans while checking a real ref after the close", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-multiline-code-"));
    const mainFile = join(dir, "main.md");
    await writeFile(
      mainFile,
      [
        "``literal starts",
        "[literal](missing-code-multiline.pdf)",
        "ends`` [real](missing-after-code.pdf)",
      ].join("\n"),
    );

    const check = getCheckById("source.links.local-refs")!;
    const ctx = makeCtx({ inputDir: dir, markdownFiles: [mainFile] });
    const results = await check.run(ctx);
    expect(results).toHaveLength(1);
    expect(results[0]?.line).toBe(3);
    expect(results[0]?.message).toContain("missing-after-code.pdf");
    expect(results[0]?.message).not.toContain("missing-code-multiline.pdf");
  });

  test("masks multiline HTML comments while checking a real ref after the close", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-multiline-comment-"));
    const mainFile = join(dir, "main.md");
    await writeFile(
      mainFile,
      [
        "Text <!-- comment starts",
        "[literal](missing-comment-multiline.pdf)",
        "--> [real](missing-after-comment.pdf)",
      ].join("\n"),
    );

    const check = getCheckById("source.links.local-refs")!;
    const ctx = makeCtx({ inputDir: dir, markdownFiles: [mainFile] });
    const results = await check.run(ctx);
    expect(results).toHaveLength(1);
    expect(results[0]?.line).toBe(3);
    expect(results[0]?.message).toContain("missing-after-comment.pdf");
    expect(results[0]?.message).not.toContain("missing-comment-multiline.pdf");
  });

  test("masks multiline HTML tags while checking body and following Markdown", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-multiline-tag-"));
    const mainFile = join(dir, "main.md");
    await writeFile(
      mainFile,
      [
        "<span",
        ' data-demo="[literal](missing-tag-multiline.pdf)">[body](missing-body.pdf)',
        "</span> [real](missing-after-tag.pdf)",
      ].join("\n"),
    );

    const check = getCheckById("source.links.local-refs")!;
    const ctx = makeCtx({ inputDir: dir, markdownFiles: [mainFile] });
    const results = await check.run(ctx);
    expect(results).toHaveLength(2);
    expect(
      results.some((r) => r.line === 2 && r.message.includes("missing-body.pdf")),
    ).toBe(true);
    expect(
      results.some((r) => r.line === 3 && r.message.includes("missing-after-tag.pdf")),
    ).toBe(true);
    expect(results.some((r) => r.message.includes("missing-tag-multiline.pdf"))).toBe(false);
  });

  test("unmatched inline delimiters cannot consume refs across block boundaries", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-unmatched-"));
    const mainFile = join(dir, "main.md");
    await writeFile(
      mainFile,
      [
        "` unmatched [inside code](missing-unmatched-code.pdf)",
        "",
        "[after code](missing-after-unmatched-code.pdf)",
        "Text <!-- unmatched [inside comment](missing-unmatched-comment.pdf)",
        "",
        "[after comment](missing-after-unmatched-comment.pdf)",
        'Text <span data-demo="[inside tag](missing-unmatched-tag.pdf)"',
        "",
        "[after tag](missing-after-unmatched-tag.pdf)",
      ].join("\n"),
    );

    const check = getCheckById("source.links.local-refs")!;
    const results = await check.run(makeCtx({ inputDir: dir, markdownFiles: [mainFile] }));
    expect(results).toHaveLength(6);
    for (const line of [1, 3, 4, 6, 7, 9]) {
      expect(results.some((r) => r.line === line && r.severity === "error")).toBe(true);
    }
  });

  test("follows markdown-it HTML grammar and keeps pointy destinations live", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-html-grammar-"));
    const mainFile = join(dir, "main.md");
    await writeFile(
      mainFile,
      [
        "[pointy](<missing file.pdf>)",
        "Text <?probe [pi literal](missing-pi.pdf)?> [after pi](missing-after-pi.pdf)",
        "Text <!DECL [decl literal](missing-decl.pdf)> [after decl](missing-after-decl.pdf)",
        "Text <![CDATA[[cdata literal](missing-cdata.pdf)]]> [after cdata](missing-after-cdata.pdf)",
        '<span data-demo="[tag literal](missing-tag.pdf)">body</span> [after tag](missing-after-valid-tag.pdf)',
        'Text <span? data-demo="[invalid tag](missing-invalid-tag.pdf)"> [after invalid](missing-after-invalid-tag.pdf)',
        'Text \\<span data-demo="[escaped tag](missing-escaped-tag.pdf)"> [after escaped](missing-after-escaped-tag.pdf)',
        "Text <! -- [invalid comment](missing-invalid-comment.pdf)> [after invalid comment](missing-after-invalid-comment.pdf)",
      ].join("\n"),
    );

    const check = getCheckById("source.links.local-refs")!;
    const results = await check.run(makeCtx({ inputDir: dir, markdownFiles: [mainFile] }));
    expect(results).toHaveLength(11);
    expect(results.some((r) => r.line === 1 && r.message.includes("missing%20file.pdf"))).toBe(true);
    for (const hidden of ["missing-pi.pdf", "missing-decl.pdf", "missing-cdata.pdf", "missing-tag.pdf"]) {
      expect(results.some((r) => r.message.includes(hidden))).toBe(false);
    }
    for (const live of [
      "missing-after-pi.pdf",
      "missing-after-decl.pdf",
      "missing-after-cdata.pdf",
      "missing-after-valid-tag.pdf",
      "missing-invalid-tag.pdf",
      "missing-after-invalid-tag.pdf",
      "missing-escaped-tag.pdf",
      "missing-after-escaped-tag.pdf",
      "missing-invalid-comment.pdf",
      "missing-after-invalid-comment.pdf",
    ]) {
      expect(results.some((r) => r.message.includes(live))).toBe(true);
    }
  });

  test("extracts parser-approved nested, escaped, multiline, and reference links", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-parser-shapes-"));
    const mainFile = join(dir, "main.md");
    await writeFile(
      mainFile,
      [
        "[nested [label]",
        "continued](missing-nested-label.pdf)",
        "[escaped \\] label](missing-escaped-label.pdf)",
        "",
        "[next-line-ref]:",
        "  missing-next-line.pdf",
        "[reference consumer][next-line-ref]",
        "\\[literal](missing-escaped-open.pdf)",
        "\\![escaped bang is a link](missing-bang-link.pdf)",
        "[escaped destination](missing\\(nested\\).pdf)",
        "![nested [alt]](missing-nested-image.png)",
      ].join("\n"),
    );

    const check = getCheckById("source.links.local-refs")!;
    const results = await check.run(makeCtx({ inputDir: dir, markdownFiles: [mainFile] }));
    expect(results).toHaveLength(6);
    expect(results.some((r) => r.line === 1 && r.message.includes("missing-nested-label.pdf"))).toBe(true);
    expect(results.some((r) => r.line === 3 && r.message.includes("missing-escaped-label.pdf"))).toBe(true);
    expect(results.some((r) => r.line === 7 && r.message.includes("missing-next-line.pdf"))).toBe(true);
    expect(results.some((r) => r.message.includes("missing-escaped-open.pdf"))).toBe(false);
    expect(
      results.some(
        (r) => r.line === 9 && r.severity === "error" && r.message.includes("missing-bang-link.pdf"),
      ),
    ).toBe(true);
    expect(results.some((r) => r.line === 10 && r.message.includes("missing(nested).pdf"))).toBe(true);
    expect(
      results.some(
        (r) =>
          r.line === 11 &&
          r.severity === "warning" &&
          r.code === "missing-image-placeholder" &&
          r.message.includes("missing-nested-image.png"),
      ),
    ).toBe(true);
  });

  test("normalizes lone CR and CRLF without shifting source lines", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-newlines-"));
    const fencedFile = join(dir, "fenced.md");
    const crFile = join(dir, "cr.md");
    const crlfFile = join(dir, "crlf.md");
    await writeFile(
      fencedFile,
      "```markdown\r[literal](missing-cr-fence.pdf)\r```\r[real](missing-after-cr-fence.pdf)",
    );
    await writeFile(crFile, "plain\r[second](missing-cr-line-2.pdf)\r![third](missing-cr-line-3.png)");
    await writeFile(
      crlfFile,
      "plain\r\n[second](missing-crlf-line-2.pdf)\r\n![third](missing-crlf-line-3.png)",
    );

    const check = getCheckById("source.links.local-refs")!;
    const ctx = makeCtx({ inputDir: dir, markdownFiles: [fencedFile, crFile, crlfFile] });
    const results = await check.run(ctx);
    expect(results).toHaveLength(5);
    expect(
      results.some(
        (r) =>
          r.file === fencedFile &&
          r.line === 4 &&
          r.message.includes("missing-after-cr-fence.pdf"),
      ),
    ).toBe(true);
    expect(results.some((r) => r.message.includes("missing-cr-fence.pdf"))).toBe(false);
    for (const [file, link, image] of [
      [crFile, "missing-cr-line-2.pdf", "missing-cr-line-3.png"],
      [crlfFile, "missing-crlf-line-2.pdf", "missing-crlf-line-3.png"],
    ] as const) {
      expect(results.some((r) => r.file === file && r.line === 2 && r.message.includes(link))).toBe(true);
      expect(
        results.some(
          (r) =>
            r.file === file &&
            r.line === 3 &&
            r.severity === "warning" &&
            r.message.includes(image),
        ),
      ).toBe(true);
    }
  });

  // local-refs previously called existsSync on the still-percent-encoded
  // destination, so a correct `![](my%20photo.png)` — the only bracket-less
  // spelling CommonMark renders for a space in a filename — was reported as
  // missing and hard-failed `gutterpress build`. Fixed by decoding (via
  // lib/asset-inline.ts's `decodeRef`) before the existence probe.
  test("percent-decodes a space before probing the filesystem", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-"));
    await writeFile(join(dir, "my photo.png"), "fake-bytes");
    const mainFile = join(dir, "main.md");
    await writeFile(mainFile, "![a photo](my%20photo.png)\n");

    const check = getCheckById("source.links.local-refs")!;
    const ctx = makeCtx({ inputDir: dir, markdownFiles: [mainFile] });
    const results = await check.run(ctx);

    expect(results).toHaveLength(0);
  });

  // ── the check must agree with the build on R5 ──────────────────────────────
  //
  // A prose image must live inside the book folder; `planImageCopies`
  // (lib/asset-inline.ts) fails the BUILD on a `../` or absolute ref, telling
  // the author to copy the file in. This pre-build check only asked whether the
  // file EXISTED, so a ref that escapes the book passed validation and then
  // failed the build — the check green-lighting exactly what it exists to catch
  // early.

  test("reports a prose image ref that escapes the book, even though the file exists", async () => {
    const base = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-escape-"));
    const book = join(base, "book");
    const shared = join(base, "shared");
    await mkdir(book, { recursive: true });
    await mkdir(shared, { recursive: true });
    await writeFile(join(shared, "art.png"), "fake-bytes");
    const mainFile = join(book, "main.md");
    await writeFile(mainFile, "![shared art](../shared/art.png)\n");

    const check = getCheckById("source.links.local-refs")!;
    const ctx = makeCtx({ inputDir: book, markdownFiles: [mainFile] });
    const results = await check.run(ctx);

    expect(results).toHaveLength(1);
    expect(results[0]!.severity).toBe("error");
    expect(results[0]!.message).toContain("outside");
  });

  test("reports an ABSOLUTE prose image ref, even though the file exists", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-abs-"));
    await writeFile(join(dir, "art.png"), "fake-bytes");
    const mainFile = join(dir, "main.md");
    await writeFile(mainFile, `![abs](${join(dir, "art.png")})\n`);

    const check = getCheckById("source.links.local-refs")!;
    const ctx = makeCtx({ inputDir: dir, markdownFiles: [mainFile] });
    const results = await check.run(ctx);

    expect(results).toHaveLength(1);
    expect(results[0]!.severity).toBe("error");
  });

  test("a LINK (not an image) may still point outside the book", async () => {
    // Only prose IMAGES are copied into the book, so only they carry the
    // in-book rule. A relative link to a sibling document is ordinary Markdown.
    const base = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-link-"));
    const book = join(base, "book");
    await mkdir(book, { recursive: true });
    await writeFile(join(base, "NOTES.md"), "# notes\n");
    const mainFile = join(book, "main.md");
    await writeFile(mainFile, "[notes](../NOTES.md)\n");

    const check = getCheckById("source.links.local-refs")!;
    const ctx = makeCtx({ inputDir: book, markdownFiles: [mainFile] });
    const results = await check.run(ctx);

    expect(results).toHaveLength(0);
  });

  // Same bug, non-ASCII case: `café.png` is authored as `caf%C3%A9.png`.
  test("percent-decodes a non-ASCII escape before probing the filesystem", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-"));
    await writeFile(join(dir, "café.png"), "fake-bytes");
    const mainFile = join(dir, "main.md");
    await writeFile(mainFile, "![coffee](caf%C3%A9.png)\n");

    const check = getCheckById("source.links.local-refs")!;
    const ctx = makeCtx({ inputDir: dir, markdownFiles: [mainFile] });
    const results = await check.run(ctx);

    expect(results).toHaveLength(0);
  });

  // The build resolves an IMAGE ref against the PROJECT ROOT
  // (planImageCopies, lib/asset-inline.ts — book.html itself sits at the
  // output root), not against the chapter file's own directory. A chapter one
  // folder deep referencing a root-relative image was previously checked
  // against `<chapterDir>/art/cover.png` and reported as missing even though
  // the build resolves — and finds — it fine.
  test("resolves an image ref from a subfolder chapter against the project root", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-"));
    await mkdir(join(dir, "chapters"), { recursive: true });
    await mkdir(join(dir, "art"), { recursive: true });
    await writeFile(join(dir, "art", "cover.png"), "fake-bytes");
    const chapterFile = join(dir, "chapters", "01-intro.md");
    await writeFile(chapterFile, "![cover](art/cover.png)\n");

    const check = getCheckById("source.links.local-refs")!;
    const ctx = makeCtx({ inputDir: dir, markdownFiles: [chapterFile] });
    const results = await check.run(ctx);

    expect(results).toHaveLength(0);
  });

  // Counterpart: a non-image LINK (e.g. chapter-to-chapter) is probed relative
  // to the LINKING file — the frame the author wrote it in. Whether the built
  // book can open it is source.links.dangling's question, not this one.
  test("still resolves a non-image link relative to the linking chapter file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-local-refs-"));
    await mkdir(join(dir, "chapters"), { recursive: true });
    await writeFile(join(dir, "chapters", "02-next.md"), "# Next\n");
    const chapterFile = join(dir, "chapters", "01-intro.md");
    await writeFile(chapterFile, "[next chapter](./02-next.md)\n");

    const check = getCheckById("source.links.local-refs")!;
    const ctx = makeCtx({ inputDir: dir, markdownFiles: [chapterFile] });
    const results = await check.run(ctx);

    expect(results).toHaveLength(0);
  });
});

describe("Dangling links check", () => {
  const DANGLING = "source.links.dangling";

  test("warns with file, line and target for every relative link", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-dangling-"));
    try {
      await mkdir(join(dir, "docs"));
      await mkdir(join(dir, "images"));
      await writeFile(join(dir, "ok.md"), "# ok\n");
      await writeFile(join(dir, "docs", "c.md"), "# c\n");
      await writeFile(join(dir, "images", "a.png"), "fake-bytes");
      const mainFile = join(dir, "main.md");
      const lines = [
        "# Intro {#intro}",
        "",
        "[c](docs/c.md)",
        "[ok](./ok.md)",
        "[up](../NOTES.md)",
        "[pdf](files/spec.pdf)",
        "[abs](/tmp/x.md)",
        "[p](//cdn/x)",
        "[q](?print=1)",
        "[e]()",
        "[a](#intro)",
        "[h](https://example.com)",
        "[m](mailto:x@y)",
        "![img](images/a.png)",
        "https://example.com/bare",
      ];
      await writeFile(mainFile, lines.join("\n") + "\n");

      const check = getCheckById(DANGLING)!;
      const results = await check.run(makeCtx({ inputDir: dir, markdownFiles: [mainFile] }));

      // Existing on disk (docs/c.md, ./ok.md) or not: neither opens from a PDF.
      // Protocol-relative, query-only and empty hrefs resolve against the
      // staged file:// document too, so print drops them and they are named.
      // (markdown-it refuses a `file:` link outright, so none can reach here.)
      const expected = [
        "docs/c.md",
        "./ok.md",
        "../NOTES.md",
        "files/spec.pdf",
        "/tmp/x.md",
        "//cdn/x",
        "?print=1",
        "",
      ];
      expect(results.map((r) => r.data?.ref)).toEqual(expected);
      for (const [i, r] of results.entries()) {
        expect(r.severity).toBe("warning");
        expect(r.code).toBe("dangling-link");
        expect(r.file).toBe(mainFile);
        expect(r.line).toBe(3 + i);
        expect(r.message).toContain(`"${expected[i]}"`);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  // Pins the CURRENT behaviour: the renderer maps no same-book source link to
  // an in-document anchor, so `./02.md` is baked as file:///<work dir>/02.md
  // like any other relative target. Whether such links deserve a mapping is
  // an open product decision (#263); until then they are reported.
  test("a link to another source file of the same book is reported too", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-dangling-"));
    try {
      await mkdir(join(dir, "chapters"));
      const first = join(dir, "chapters", "01.md");
      const second = join(dir, "chapters", "02.md");
      await writeFile(first, "[next](./02.md)\n");
      await writeFile(second, "# Next\n");

      const check = getCheckById(DANGLING)!;
      const results = await check.run(
        makeCtx({ inputDir: dir, markdownFiles: [first, second] }),
      );
      expect(results).toHaveLength(1);
      expect(results[0]?.file).toBe(first);
      expect(results[0]?.data?.ref).toBe("./02.md");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("manifest severity override flips the finding to an error", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-dangling-"));
    try {
      const mainFile = join(dir, "main.md");
      await writeFile(mainFile, "[c](docs/c.md)\n");
      const config = resolveConfig({}, {
        preset: "book",
        checks: { [DANGLING]: "error" },
      });
      const report = await runChecks(
        makeCtx({ config, inputDir: dir, markdownFiles: [mainFile] }),
        { only: [DANGLING] },
      );
      expect(report.results).toHaveLength(1);
      expect(report.results[0]?.severity).toBe("error");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("a plugin that fails to load is reported and the file is still checked", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-dangling-"));
    try {
      const mainFile = join(dir, "main.md");
      await writeFile(mainFile, "[c](docs/c.md)\n");
      const config = resolveConfig({}, {
        preset: "book",
        extensions: ["./does-not-exist.mjs"],
      });

      const check = getCheckById(DANGLING)!;
      const results = await check.run(
        makeCtx({ config, inputDir: dir, markdownFiles: [mainFile] }),
      );
      expect(results.map((r) => r.code)).toEqual(["inspect-failed", "dangling-link"]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("Source accessibility checks", () => {
  test("alt-text reports empty image alt text", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-alt-text-"));
    const mainFile = join(dir, "main.md");
    await writeFile(
      mainFile,
      [
        "![ ](./image.png)",
        "![ok](./image.png)",
      ].join("\n")
    );

    const check = getCheckById("source.accessibility.alt-text")!;
    const ctx = makeCtx({ markdownFiles: [mainFile] });
    const results = await check.run(ctx);

    expect(results).toHaveLength(1);
    expect(results[0]!.severity).toBe("warning");
  });

  test("heading-order reports heading level jumps", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-heading-order-"));
    const mainFile = join(dir, "main.md");
    await writeFile(
      mainFile,
      [
        "# H1",
        "### H3 jump",
        "## H2",
      ].join("\n")
    );

    const check = getCheckById("source.accessibility.heading-order")!;
    const ctx = makeCtx({ markdownFiles: [mainFile] });
    const results = await check.run(ctx);

    expect(results).toHaveLength(1);
    expect(results[0]!.severity).toBe("warning");
  });

  test("heading-order honours gp-check-disable-next-line for the next heading only (#339)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-heading-order-"));
    const mainFile = join(dir, "main.md");
    await writeFile(
      mainFile,
      [
        "## H2",
        "<!-- gp-check-disable-next-line source.accessibility.heading-order -- example -->",
        "#### H4 required here",
        "# H1",
        "### H3 jump",
      ].join("\n")
    );
    const { results } = await runChecks(makeCtx({ markdownFiles: [mainFile] }), {
      only: ["source.accessibility.heading-order"],
    });
    expect(results.map((r) => r.line)).toEqual([5]);
  });

  test("the runner applies gp-check-disable comments to every check's findings, and lists what it dropped", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-skip-"));
    const mainFile = join(dir, "main.md");
    await writeFile(
      mainFile,
      [
        "<!-- gp-check-disable-next-line raw_html -- reviewed -->", // 1
        "A <span>reviewed</span> line.", //                               2: skipped by its code
        "", //                                                            3
        "<!-- gp-check-disable-next-line source.characters -->", //    4
        "<b>bold</b> \u2014 a dash", //                                   5: the dash skipped, the HTML not
      ].join("\n")
    );
    const report = await runChecks(makeCtx({ markdownFiles: [mainFile] }), {
      only: ["source.markdown.layout-markers", "source.characters"],
    });
    expect(report.results.map((r) => [r.line, r.code])).toEqual([
      [5, "raw_html"],
      [5, "raw_html"],
    ]);
    expect(report.suppressed.map((r) => [r.line, r.code])).toEqual([
      [2, "raw_html"],
      [2, "raw_html"],
      [5, "typographer"],
    ]);
  });

  test("checks sets the level of a finding code, over its check's level", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-code-level-"));
    const mainFile = join(dir, "main.md");
    await writeFile(mainFile, "A <span>x</span> and @continue\n\n@continue\n");
    const only = ["source.markdown.layout-markers"];
    const run = (checks: ResolvedConfig["checks"]) => {
      const config = makeConfig();
      config.checks = checks;
      return runChecks(makeCtx({ config, markdownFiles: [mainFile] }), { only });
    };
    const codes = (rs: CheckResult[]) => rs.map((r) => r.code);
    const off = await run({ raw_html: "off" });
    expect(codes(off.results)).not.toContain("raw_html");
    expect(off.results.length).toBeGreaterThan(0); // the stray @continue is still reported
    expect(codes(off.suppressed)).toEqual(["raw_html", "raw_html"]);
    const error = await run({ "source.markdown.layout-markers": "info", raw_html: "error" });
    expect(error.errors.map((r) => r.code)).toEqual(["raw_html", "raw_html"]);
    expect(error.infos.length).toBeGreaterThan(0);
  });

  test("checks turns a check id off or changes its severity via runChecks (#339, #443)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-heading-order-"));
    const mainFile = join(dir, "main.md");
    await writeFile(mainFile, ["# H1", "### H3 jump"].join("\n"));
    const only = ["source.accessibility.heading-order"];
    const run = (checks: ResolvedConfig["checks"]) => {
      const config = makeConfig();
      config.checks = checks;
      return runChecks(makeCtx({ config, markdownFiles: [mainFile] }), { only });
    };
    expect((await run({})).warnings).toHaveLength(1);
    expect((await run({ "source.accessibility.heading-order": "off" })).results).toHaveLength(0);
    expect((await run({ "source.accessibility.heading-order": "error" })).errors).toHaveLength(1);
  });

  test("checks switches off a printsafe rule in the CSS check (#339, #443)", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-printsafe-rules-"));
    const cssFile = join(dir, "book.css");
    await writeFile(cssFile, ".x { filter: blur(1px); }\n");
    const check = getCheckById("source.stylelint")!;
    const config = makeConfig();
    expect(await check.run(makeCtx({ config, cssFiles: [cssFile] }))).toHaveLength(1);
    config.checks["printsafe/no-risky-print-effects"] = "off";
    expect(await check.run(makeCtx({ config, cssFiles: [cssFile] }))).toHaveLength(0);
  });
});

describe("Image file size check", () => {
  test("returns empty when maxImageSize is 0", async () => {
    const config = makeConfig();
    config.validate.assets.maxImageSize = 0;
    const check = getCheckById("asset.image.file-size")!;
    const ctx = makeCtx({ config });
    const results = await check.run(ctx);
    expect(results).toHaveLength(0);
  });
});

describe("PDF checks skip when no pdfPath", () => {
  const pdfCheckIds = [
    "pdf.structure.qpdf",
    "pdf.print.page-size",
    "pdf.print.safe-margins",
    "pdf.print.pdfx-markers",
    "pdf.print.color-spaces",
    "pdf.print.embedded-fonts",
    "pdf.print.ink-coverage",
    "pdf.print.black-text",
    "pdf.print.signature",
    "pdf.nav.bookmarks",
    "pdf.nav.toc-links",
    "pdf.nav.cross-refs",
    "pdf.nav.page-labels",
    "pdf.print.image-resolution",
    "pdf.print.transparency",
    "pdf.print.bleed",
    "pdf.print.pdfx-metadata",
  ];

  for (const id of pdfCheckIds) {
    test(`${id} returns [] when no pdfPath`, async () => {
      const check = getCheckById(id)!;
      expect(check).toBeDefined();
      const ctx = makeCtx({ pdfPath: undefined });
      const results = await check.run(ctx);
      expect(results).toHaveLength(0);
    });
  }
});

describe("Heuristic checks skip when no pdfPath", () => {
  test("text-density returns [] when no pdfPath", async () => {
    const check = getCheckById("heuristic.whitespace.text-density")!;
    const ctx = makeCtx({ pdfPath: undefined });
    const results = await check.run(ctx);
    expect(results).toHaveLength(0);
  });

  test("layer-count returns [] when no pdfPath", async () => {
    const check = getCheckById("heuristic.decoration.layer-count")!;
    const ctx = makeCtx({ pdfPath: undefined });
    const results = await check.run(ctx);
    expect(results).toHaveLength(0);
  });

  test("placement-variance returns [] when no pdfPath", async () => {
    const check = getCheckById("heuristic.layout.placement-variance")!;
    const ctx = makeCtx({ pdfPath: undefined });
    const results = await check.run(ctx);
    expect(results).toHaveLength(0);
  });
});

describe("Conditional checks respect config", () => {
  // The presets switch some of these off; a book switches them on or off in
  // `checks:`. Either way an `off` check is dropped before it runs (#443).
  for (const id of [
    "pdf.nav.bookmarks",
    "pdf.nav.toc-links",
    "pdf.print.transparency",
    "pdf.print.bleed",
    "asset.image.alpha-channel",
    "asset.font.license",
  ]) {
    test(`${id} does not run when its level is off`, async () => {
      const config = makeConfig();
      config.checks[id] = "off";
      const report = await runChecks(makeCtx({ config, pdfPath: "/tmp/test.pdf" }), { only: [id] });
      expect(report.summary.total).toBe(0);
    });
  }

  test("image-resolution check skips when minImageResolution=0", async () => {
    const config = makeConfig();
    config.validate.pdf.minImageResolution = 0;
    const check = getCheckById("pdf.print.image-resolution")!;
    const ctx = makeCtx({ config, pdfPath: "/tmp/test.pdf" });
    const results = await check.run(ctx);
    expect(results).toHaveLength(0);
  });
});

describe("Source checks skip when tool is disabled", () => {
  for (const id of ["source.markdownlint", "source.htmlhint", "source.stylelint"]) {
    test(`${id} does not run when its level is off`, async () => {
      const config = makeConfig();
      config.checks[id] = "off";
      const ctx = makeCtx({
        config,
        markdownFiles: ["/tmp/test.md"],
        htmlPath: "/tmp/test.html",
        cssFiles: ["/tmp/test.css"],
      });
      const report = await runChecks(ctx, { only: [id] });
      expect(report.summary.total).toBe(0);
    });
  }

  test("flags remote url() as error and risky print effects as warning", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-stylelint-"));

    try {
      const cssFile = join(dir, "test.css");
      await writeFile(
        cssFile,
        ".a { background: url(https://evil.example/img.png); }\n" +
          ".b { filter: blur(2px); }\n"
      );

      const check = getCheckById("source.stylelint")!;
      const ctx = makeCtx({ inputDir: dir, cssFiles: [cssFile] });
      const results = await check.run(ctx);

      const remote = results.find((r) => r.message.includes("no-remote-urls"));
      const risky = results.find((r) =>
        r.message.includes("no-risky-print-effects")
      );
      expect(remote).toBeDefined();
      expect(remote!.severity).toBe("error");
      expect(remote!.file).toBe(cssFile);
      expect(risky).toBeDefined();
      expect(risky!.severity).toBe("warning");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  // #272: an unreadable configured stylesheet used to be skipped silently
  // (`catch { continue; }`), which reported "validated" having inspected
  // nothing. This is now the ONLY CSS print-safety gate a build runs, so a
  // missing/unreadable file must fail loudly as an error finding instead.
  test("an unreadable configured stylesheet is an error finding, not a silent skip", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-stylelint-unreadable-"));
    try {
      const missingFile = join(dir, "does-not-exist.css");

      const check = getCheckById("source.stylelint")!;
      const ctx = makeCtx({ inputDir: dir, cssFiles: [missingFile] });
      const results = await check.run(ctx);

      expect(results).toHaveLength(1);
      expect(results[0]!.severity).toBe("error");
      expect(results[0]!.file).toBe(missingFile);
      expect(results[0]!.message).toContain("Cannot read stylesheet");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

});

// ---------------------------------------------------------------------------
// Tool Check
// ---------------------------------------------------------------------------

describe("Tool Check", () => {
  test("all checks that use external tools declare requiredTools", () => {
    // These checks are known to NOT need external tools — including everything
    // migrated to in-process libs in Phases 1 & 2 (grep/markdownlint/htmlhint →
    // pure JS; Poppler + general qpdf inspection → PDF.js via unpdf).
    const noToolChecks = new Set([
      "source.links.local-refs",
      "source.accessibility.alt-text",
      "source.accessibility.heading-order",
      "asset.image.file-size",
      "asset.font.license",
      "heuristic.chunking.section-density",
      // Phase 1 — pure JS
      "source.markdownlint",
      "source.htmlhint",
      "source.stylelint",
      "pdf.print.transparency",
      "pdf.print.color-spaces",
      // Phase 2 — PDF.js (unpdf)
      "pdf.nav.bookmarks",
      "pdf.nav.toc-links",
      "pdf.nav.cross-refs",
      "pdf.nav.page-labels",
      "pdf.structure.qpdf",
      "pdf.print.page-size",
      "pdf.print.safe-margins",
      "pdf.print.bleed",
      "pdf.print.embedded-fonts",
      "pdf.print.image-resolution",
        "heuristic.whitespace.text-density",
      "heuristic.decoration.layer-count",
      "heuristic.layout.placement-variance",
      // Phase 3 — pure-JS image header reader (replaced ImageMagick identify)
      "asset.image.alpha-channel",
    ]);

    const allChecks = getChecks();
    for (const check of allChecks) {
      if (noToolChecks.has(check.id)) {
        // These should NOT have requiredTools
        expect(check.requiredTools ?? []).toHaveLength(0);
      }
    }
  });

  test("checks with requiredTools have non-empty arrays", () => {
    const allChecks = getChecks();
    for (const check of allChecks) {
      if (check.requiredTools) {
        expect(check.requiredTools.length).toBeGreaterThan(0);
        for (const tool of check.requiredTools) {
          expect(typeof tool).toBe("string");
          expect(tool.length).toBeGreaterThan(0);
        }
      }
    }
  });

  test("checkToolAvailability returns empty for disabled checks", async () => {
    const config = makeConfig();
    config.checks["source.htmlhint"] = "off";

    const result = await checkToolAvailability(config, {
      only: ["source.htmlhint"],
    });

    // htmlhint check is filtered out entirely since it's disabled
    expect(result.skippedChecks).not.toContain("source.htmlhint");
  });

  test("checkToolAvailability returns empty for manifest-disabled checks", async () => {
    const config = makeConfig();
    // pdf.print.pdfx-markers still requires qpdf (PDF/X-only check).
    config.checks["pdf.print.pdfx-markers"] = "off";

    const result = await checkToolAvailability(config, {
      only: ["pdf.print.pdfx-markers"],
    });

    // Check is disabled, so its tool shouldn't be probed
    expect(result.skippedChecks).not.toContain("pdf.print.pdfx-markers");
  });

  test("checkToolAvailability detects missing fictitious tool", async () => {
    // Register a temporary check with a tool that definitely doesn't exist
    const fakeCheck: Check = {
      id: "test.fake-tool-check",
      name: "Fake Tool Check",
      description: "Test check with missing tool",
      category: "source",
      phase: "pre-build",
      requiredTools: ["__gutterpress_nonexistent_tool_xyz__"],
      async run() { return []; },
    };
    const unregister = registerCheck(fakeCheck);

    try {
      const config = makeConfig();
      const result = await checkToolAvailability(config, {
        only: ["test.fake-tool-check"],
      });

      expect(result.missing).toContain("__gutterpress_nonexistent_tool_xyz__");
      expect(result.skippedChecks).toContain("test.fake-tool-check");
    } finally {
      unregister();
    }
  });

  test("reportMissingTools logs nothing when no tools are missing", () => {
    const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
    try {
      reportMissingTools({
        available: ["qpdf"],
        missing: [],
        skippedChecks: [],
        toolToChecks: new Map(),
      });
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });

  test("reportMissingTools warns with the tool name and only the checks actually skipped", () => {
    const toolToChecks = new Map<string, string[]>();
    // "pdf.print.not-skipped" is tied to the missing tool but never actually
    // skipped — reportMissingTools must filter it out of the warning rather
    // than naming every check that merely requires the tool.
    toolToChecks.set("qpdf", ["pdf.print.pdfx-markers", "pdf.print.not-skipped"]);

    const warnSpy = spyOn(console, "warn").mockImplementation(() => {});
    let lines: string[];
    try {
      reportMissingTools({
        available: [],
        missing: ["qpdf"],
        skippedChecks: ["pdf.print.pdfx-markers"],
        toolToChecks,
      });
      // Read mock.calls BEFORE mockRestore() — bun's mockRestore() clears the
      // recorded call history (mockReset semantics), same as Jest.
      lines = (warnSpy.mock.calls as unknown[][]).map((call) => call.join(" "));
    } finally {
      warnSpy.mockRestore();
    }

    expect(lines.length).toBe(1);
    expect(lines[0]).toContain("qpdf");
    expect(lines[0]).toContain("pdf.print.pdfx-markers");
    expect(lines[0]).not.toContain("pdf.print.not-skipped");
  });
});

describe("Runner skips checks with missing tools", () => {
  test("skipMissingTools filters checks from execution", async () => {
    const dummyCheck: Check = {
      id: "test.tool-skip-check",
      name: "Tool Skip Test",
      description: "Should be skipped",
      category: "source",
      phase: "pre-build",
      requiredTools: ["nonexistent"],
      async run() {
        return [{
          checkId: "test.tool-skip-check",
          severity: "error" as const,
          message: "This should not run",
        }];
      },
    };
    const unregister = registerCheck(dummyCheck);

    try {
      const ctx = makeCtx();
      const report = await runChecks(ctx, {
        only: ["test.tool-skip-check"],
        skipMissingTools: ["test.tool-skip-check"],
      });

      // Check was skipped — no results, no passed (it wasn't even run)
      expect(report.results).toHaveLength(0);
      expect(report.passed).toHaveLength(0);
      expect(report.summary.total).toBe(0);
    } finally {
      unregister();
    }
  });
});

// ---------------------------------------------------------------------------
// In-process replacements for grep / markdownlint-cli2 / htmlhint (Phase 1).
// These run with NO external tools — previously they required tools on PATH and
// silently skipped.
// ---------------------------------------------------------------------------

describe("In-process source/PDF checks (no external tools)", () => {
  test("markdownlint detects violations via auto-detected YAML config", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-mdlint-"));
    try {
      await writeFile(join(dir, ".markdownlint.yaml"), "default: true\nMD013: false\n");
      const mdFile = join(dir, "doc.md");
      await writeFile(mdFile, "#Heading\n\nsome text\n"); // MD018: no space after hash
      const check = getCheckById("source.markdownlint")!;
      const ctx = makeCtx({ inputDir: dir, markdownFiles: [mdFile] });
      const results = await check.run(ctx);
      const md018 = results.find((r) => r.message.includes("MD018"));
      expect(md018).toBeDefined();
      expect(md018!.severity).toBe("warning");
      expect(md018!.file).toBe(mdFile);
      expect(md018!.line).toBe(1);
      // M32: message leads with the human-readable description; the rule
      // name is a parenthesized suffix (see markdownlint.ts).
      expect(md018!.message).toContain("no-missing-space-atx");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("markdownlint returns [] for clean markdown", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-mdlint-"));
    try {
      await writeFile(join(dir, ".markdownlint.yaml"), "default: true\n");
      const mdFile = join(dir, "doc.md");
      await writeFile(mdFile, "# Title\n\nA paragraph of text.\n");
      const check = getCheckById("source.markdownlint")!;
      const ctx = makeCtx({ inputDir: dir, markdownFiles: [mdFile] });
      const results = await check.run(ctx);
      expect(results).toHaveLength(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("markdownlint skips silently when no config is present", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-mdlint-"));
    try {
      const mdFile = join(dir, "doc.md");
      await writeFile(mdFile, "#bad\n");
      const check = getCheckById("source.markdownlint")!;
      const ctx = makeCtx({ inputDir: dir, markdownFiles: [mdFile] });
      const results = await check.run(ctx);
      expect(results).toHaveLength(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("htmlhint detects violations using a .htmlhintrc config", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-htmlhint-"));
    try {
      await writeFile(join(dir, ".htmlhintrc"), JSON.stringify({ "tagname-lowercase": true }));
      const htmlFile = join(dir, "page.html");
      await writeFile(htmlFile, "<DIV></DIV>");
      const check = getCheckById("source.htmlhint")!;
      const ctx = makeCtx({ inputDir: dir, htmlPath: htmlFile });
      const results = await check.run(ctx);
      const lc = results.find((r) => r.message.includes("tagname-lowercase"));
      expect(lc).toBeDefined();
      expect(lc!.file).toBe(htmlFile);
      expect(lc!.line).toBe(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("transparency detects markers via raw byte scan", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-pdf-"));
    try {
      const pdfFile = join(dir, "t.pdf");
      await writeFile(pdfFile, "%PDF-1.7\n<< /Type /Group /S /Transparency >>\n/SMask 5 0 R\n");
      const check = getCheckById("pdf.print.transparency")!;
      const ctx = makeCtx({ pdfPath: pdfFile });
      const results = await check.run(ctx);
      expect(results).toHaveLength(1);
      expect(results[0]!.message).toContain("Transparency group");
      expect(results[0]!.message).toContain("Soft mask");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("color-spaces flags DeviceRGB; /Lab\\b does not match /Label", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-pdf-"));
    try {
      const pdfFile = join(dir, "c.pdf");
      // Contains /DeviceRGB and /Label — /Label must NOT trip the /Lab rule.
      await writeFile(pdfFile, "%PDF-1.7\n/ColorSpace /DeviceRGB\n/Label (foo)\n");
      const check = getCheckById("pdf.print.color-spaces")!;
      const ctx = makeCtx({ pdfPath: pdfFile });
      const results = await check.run(ctx);
      expect(results.some((r) => r.message.includes("DeviceRGB"))).toBe(true);
      expect(results.some((r) => r.message.includes("Lab color space"))).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("color-spaces matches a genuine /Lab color space", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-pdf-"));
    try {
      const pdfFile = join(dir, "lab.pdf");
      await writeFile(pdfFile, "%PDF-1.7\n[/Lab << /WhitePoint [1 1 1] >>]\n");
      const check = getCheckById("pdf.print.color-spaces")!;
      const ctx = makeCtx({ pdfPath: pdfFile });
      const results = await check.run(ctx);
      expect(results.some((r) => r.message.includes("Lab color space"))).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("color-spaces and transparency report an unreadable PDF as inspect-failed", async () => {
    const missing = join(tmpdir(), "gutterpress-no-such-dir", "missing.pdf");
    for (const id of ["pdf.print.color-spaces", "pdf.print.transparency"]) {
      const results = await getCheckById(id)!.run(makeCtx({ pdfPath: missing }));
      expect(results).toHaveLength(1);
      expect(results[0]!.code).toBe("inspect-failed");
      expect(results[0]!.severity).toBe("warning");
    }
  });

  test("a marker split across a read boundary is found, and /Label there is not /Lab", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-pdf-"));
    try {
      const CHUNK = 4 * 1024 * 1024; // pdf-parse's read size
      const at = (marker: string, offset: number) => {
        const b = Buffer.alloc(CHUNK + 4096, 0x20);
        b.write(marker, offset, "latin1");
        return b;
      };
      const rgb = join(dir, "rgb.pdf");
      await writeFile(rgb, at("/DeviceRGB", CHUNK - 4));
      const lab = join(dir, "lab.pdf");
      await writeFile(lab, at("/Lab ", CHUNK - 4)); // "/Lab" ends exactly at the cut
      const label = join(dir, "label.pdf");
      await writeFile(label, at("/Label", CHUNK - 4));
      const run = (pdfPath: string) => getCheckById("pdf.print.color-spaces")!.run(makeCtx({ pdfPath }));
      expect((await run(rgb)).some((r) => r.message.includes("DeviceRGB"))).toBe(true);
      expect((await run(lab)).some((r) => r.message.includes("Lab color space"))).toBe(true);
      expect((await run(label)).some((r) => r.message.includes("Lab color space"))).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// Asset image checks via the in-process header reader (Phase 3). Builds tiny
// PNGs in-test so no ImageMagick / committed binaries are needed.
// ---------------------------------------------------------------------------

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  return Buffer.concat([len, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
}
function buildPng(colorType: number): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(10, 0);
  ihdr.writeUInt32BE(8, 4);
  ihdr[8] = 8;
  ihdr[9] = colorType;
  const parts = [sig, pngChunk("IHDR", ihdr)];
  parts.push(pngChunk("IEND", Buffer.alloc(0)));
  return Buffer.concat(parts);
}

describe("Asset image checks (in-process reader)", () => {
  test("alpha-channel flags an RGBA PNG", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-asset-"));
    try {
      await writeFile(join(dir, "rgba.png"), buildPng(6)); // colorType 6 = RGBA
      const config = makeConfig();
      const check = getCheckById("asset.image.alpha-channel")!;
      const results = await check.run(
        makeCtx({ config, inputDir: dir, imageFiles: [join(dir, "rgba.png")] }),
      );
      expect(results).toHaveLength(1);
      expect(results[0]!.message).toContain("alpha channel");
      expect(results[0]!.file).toContain("rgba.png");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("alpha-channel passes an opaque RGB PNG", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-asset-"));
    try {
      await writeFile(join(dir, "rgb.png"), buildPng(2)); // colorType 2 = RGB
      const config = makeConfig();
      const check = getCheckById("asset.image.alpha-channel")!;
      const results = await check.run(
        makeCtx({ config, inputDir: dir, imageFiles: [join(dir, "rgb.png")] }),
      );
      expect(results).toHaveLength(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("alpha-channel ignores a PNG the book does not ship", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-asset-"));
    try {
      await writeFile(join(dir, "unplaced.png"), buildPng(6));
      const config = makeConfig();
      const check = getCheckById("asset.image.alpha-channel")!;
      const results = await check.run(makeCtx({ config, inputDir: dir, imageFiles: [] }));
      expect(results).toHaveLength(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("alpha-channel skips under pdfx.transparency: preserve-text", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-asset-"));
    try {
      const file = join(dir, "rgba.png");
      await writeFile(file, buildPng(6));
      const config = makeConfig();
      config.pdfx.transparency = "preserve-text";
      const check = getCheckById("asset.image.alpha-channel")!;
      const results = await check.run(makeCtx({ config, inputDir: dir, imageFiles: [file] }));
      expect(results).toHaveLength(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// Registry hygiene guard — every throwaway `test.*` check registered above
// MUST have been unregistered by its own test (try/finally on the function
// `registerCheck` returns). Without that, any later unfiltered `runChecks`
// silently executes stale test checks (some closing over deleted temp paths),
// padding summary counts order-dependently. This describe is deliberately
// LAST in the file so it sees the aggregate effect of every registration
// above; keep it last when adding new suites.
// ---------------------------------------------------------------------------

describe("Registry hygiene", () => {
  test("an unfiltered run sees no leftover test.* checks", async () => {
    const report = await runChecks(makeCtx());
    const executedIds = [
      ...report.passed,
      ...report.results.map((r) => r.checkId),
    ];
    expect(executedIds.filter((id) => id.startsWith("test."))).toEqual([]);
    expect(getAllCheckIds().filter((id) => id.startsWith("test."))).toEqual([]);
  });
});
