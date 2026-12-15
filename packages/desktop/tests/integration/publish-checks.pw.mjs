#!/usr/bin/env node
/**
 * Real-Electron print-check acceptance: a clean book can open Problems and
 * run the full PDF/X checks directly, without a publishing wizard or settings
 * changes. Safe margins and measured TAC reach the real Problems panel.
 * PRINT_CHECKS_NO_TARGETS=1 covers the book-rule fallback with no destinations.
 * PRINT_CHECK_FROM_WIZARD=1 also exercises the original publishing workflow.
 * PUBLISH_CHECKS_SHOT saves on-disk evidence; temporary books are removed.
 * Usage: node tests/integration/publish-checks.pw.mjs <exe-or-main-js>
 */
import { _electron as electron } from "playwright-core";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { waitForAppWindow } from "./app-window.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const desktopDir = resolve(here, "..", "..");
const require_ = createRequire(join(desktopDir, "package.json"));
const [, , targetArg] = process.argv;
const noTargets = process.env.PRINT_CHECKS_NO_TARGETS === "1";

function fail(message) {
  throw new Error(message);
}

function log(message) {
  console.log(`[publish-checks] ${message}`);
}

if (!targetArg) {
  console.error("usage: publish-checks.pw.mjs <packaged-exe-or-out/main/main.js>");
  process.exit(1);
}

const target = resolve(targetArg);
if (!existsSync(target)) fail(`desktop target not found: ${target}`);

const isMainJs = target.endsWith(".js");
const executablePath = isMainJs ? require_("electron") : target;

let electronApp;
let projectDir;
let userDataDir;
let exitCode = 0;
let shuttingDown = false;

function cleanupTemporaryPaths() {
  for (const dir of [projectDir, userDataDir]) {
    if (!dir) continue;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {}
  }
  projectDir = undefined;
  userDataDir = undefined;
}

async function handleSignal(exitStatus) {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    await electronApp?.close();
  } catch {
    // Already shutting down; the cleanup below is still required.
  } finally {
    cleanupTemporaryPaths();
    process.exit(exitStatus);
  }
}

process.once("SIGINT", () => void handleSignal(130));
process.once("SIGTERM", () => void handleSignal(143));

try {
  projectDir = mkdtempSync(join(tmpdir(), "gutterpress-publish-checks-project-"));
  userDataDir = mkdtempSync(join(tmpdir(), "gutterpress-publish-checks-home-"));
  writeFileSync(
    join(projectDir, "01-edge.md"),
    [
      "@page",
      "",
      "# Safe-margins fixture",
      "",
      "This paragraph sits too close to the trim for DriveThruRPG.",
      "",
    ].join("\n"),
  );
  // Standard CSS Paged Media: the page margin is the author's to set, and
  // 0.15in puts every line inside the dtrpg preset's 0.5in text safe area.
  writeFileSync(join(projectDir, "e2e.css"), "@page { margin: 0.15in; }\np { background: #000; color: #fff; padding: 1in; }\n");
  writeFileSync(
    join(projectDir, "manifest.yaml"),
    [
      'title: "Publish checks fixture"',
      // A deliberately tight limit makes the measured dark panel a warning
      // regardless of the output profile's black separation.
      "checks:",
      "  pdf.print.ink-coverage: { maxTac: 50 }",
      ...(noTargets ? ["preset: book", "publish: {}"] : ["publish:", "  drivethrurpg-print:"]),
      "source:",
      "  files:",
      "    - 01-edge.md",
      "styles:",
      "  - e2e.css",
      "",
    ].join("\n"),
  );
  writeFileSync(
    join(userDataDir, "gutterpress-prefs.json"),
    JSON.stringify({
      lastProjectDir: projectDir,
      leftPanel: { open: true, activeTab: "toc", width: 300 },
      showLandingAtStartup: false,
    }),
  );
  // The drive exports, so it runs as an author (the app defaults to a
  // reader, who has no editor and no Problems list).
  writeFileSync(join(userDataDir, "app-settings.json"), JSON.stringify({ workspace: { role: "author" } }));

  const args = [
    ...(isMainJs ? [target] : []),
    `--user-data-dir=${userDataDir}`,
    "--no-sandbox",
  ];

  log(`launching real Electron app from ${target}`);
  electronApp = await electron.launch({
    executablePath,
    args,
    env: { ...process.env, ELECTRON_DISABLE_GPU: "1" },
    timeout: 90_000,
  });
  const page = await waitForAppWindow(electronApp);
  await page.locator(".toc-item").first().waitFor({ state: "visible", timeout: 120_000 });
  log("throwaway dtrpg project opened and preview rendered");

  const manifestBefore = readFileSync(join(projectDir, "manifest.yaml"), "utf8");
  if (process.env.PRINT_CHECK_FROM_WIZARD === "1") {
    // Retain the wizard's original check-only acceptance path as an optional run.
    await page.locator("button.publish-btn").click();
    const wizard = page.locator(".app-view.wizard");
    await wizard.waitFor({ state: "visible", timeout: 5_000 });
    if (!(await wizard.locator(".setting", { hasText: "Check the files before sending" }).locator("input").isChecked())) fail("checks were not on by default");
    const nextStep = async (label) => {
      await wizard.locator(".steps li.current").filter({ hasText: label }).waitFor({ timeout: 10_000 });
      await wizard.locator(".view-actions .app-btn-primary").click();
    };
    await nextStep("Targets");
    await nextStep("Set up");
    await wizard.locator(".steps li.current").filter({ hasText: "Publish" }).waitFor({ timeout: 10_000 });
    await wizard.locator(".view-actions button", { hasText: "Check only" }).click();

    // 3. The target is held back, with the safe-margins finding.
    const row = wizard.locator(".pub-row").filter({ hasText: "DriveThruRPG" });
    const held = row.locator(".warn").filter({ hasText: "Held back" });
    await held.waitFor({ state: "visible", timeout: 180_000 });
    const rowText = (await row.textContent())?.replace(/\s+/g, " ").trim() ?? "";
    if (!/too close to the/.test(rowText)) fail(`the held target did not show the safe-margins finding: "${rowText}"`);
    log(`wizard: ${rowText}`);
    await wizard.locator(".view-actions button", { hasText: "Done" }).click();
    await wizard.waitFor({ state: "hidden", timeout: 5_000 });
    await page.locator(".toggle-strip").click();
  } else {
    // A clean source pass still offers Problems, so print checks need one
    // button and no publishing setup, even with no publishing targets at all.
    await page.locator("button.toggle-strip").click();
    const run = page.locator(".pdf-checks-note button", { hasText: "Run print checks" });
    await run.click();
    if (await page.locator(".app-view.wizard").count()) fail("direct checks opened the publishing wizard");
    await page.locator(".problems-panel .entry").filter({ hasText: "Total ink coverage too high" }).first().waitFor({ state: "visible", timeout: 180_000 });
    await page.waitForFunction(() => !document.querySelector('.pdf-checks-note button')?.disabled, undefined, { timeout: 10_000 });
    if (readFileSync(join(projectDir, "manifest.yaml"), "utf8") !== manifestBefore) fail("print checks changed the book's settings");
    log(`direct print check finished without wizard or settings changes (no targets: ${noTargets})`);
  }

  // 1. Safe margins, with its page, words and edge, under its label.
  if (!noTargets) {
  const marginEntry = page
    .locator(".problems-panel .entry")
    .filter({ hasText: "too close to the" })
    .first();
  await marginEntry.waitFor({ state: "visible", timeout: 15_000 });
  const marginEvidence = await marginEntry.evaluate((entry) => ({
    source: entry.querySelector(".entry-source")?.textContent?.trim() ?? null,
    message: entry.querySelector(".entry-message")?.textContent?.trim() ?? null,
    severity: entry.querySelector(".entry-severity")?.className ?? null,
    clickable: entry.tagName === "BUTTON",
    group: entry.closest(".group")?.querySelector(".group-file-name")?.textContent?.trim() ?? null,
  }));
  if (marginEvidence.source !== "Safe margins") {
    fail(`safe-margins finding label was ${marginEvidence.source}, expected Safe margins`);
  }
  // Findings are tagged with the target they were checked for.
  if (!/^\[drivethrurpg-print\] Page 1: ".+" is [\d.]+in too close to the (top|bottom|binding|outside) edge\./.test(marginEvidence.message ?? "")) {
    fail(`safe-margins finding did not name the page, words and edge: ${marginEvidence.message}`);
  }
  if (!/sev-error/.test(marginEvidence.severity ?? "")) {
    fail(`safe-margins finding was not an error: ${marginEvidence.severity}`);
  }
  if (marginEvidence.clickable) {
    fail("safe-margins finding invented a source jump even though it is about the PDF");
  }
  if (marginEvidence.group !== "Book") {
    fail(`safe-margins finding grouped under ${marginEvidence.group}, expected Book`);
  }
  log(`safe-margins finding arrived: ${JSON.stringify(marginEvidence)}`);
  }

  // Ink coverage is checked on the actual PDF/X, not inferred from source.
  // The dark panel exceeds this fixture's deliberately tight total-ink limit.
  const inkEntry = page.locator(".problems-panel .entry")
    .filter({ has: page.locator(".entry-source", { hasText: /^Ink coverage$/ }) });
  await inkEntry.first().waitFor({ state: "visible", timeout: 15_000 });
  const inkMessage = await inkEntry.first().locator(".entry-message").textContent();
  if (!/Total ink coverage too high/.test(inkMessage ?? "")) fail(`TAC was not measured: ${inkMessage}`);
  log(`TAC finding reached Problems: ${inkMessage}`);

  // 2. The print target's file is the PDF/X itself, checked against its PDF/X
  //    rule: it passes where qpdf can read it, and is an error, never a silent
  //    pass, where qpdf is missing.
  const hasQpdf = spawnSync("qpdf", ["--version"]).status === 0;
  const pdfxEntries = page
    .locator(".problems-panel .entry")
    .filter({ has: page.locator(".entry-source", { hasText: /^PDF\/X markers$/ }) });
  if (hasQpdf) {
    if ((await pdfxEntries.count()) > 0) {
      fail(`the PDF/X failed its PDF/X markers check: ${await pdfxEntries.first().textContent()}`);
    }
    log("qpdf present: the PDF/X passed its PDF/X markers check");
  } else {
    await pdfxEntries.first().waitFor({ state: "visible", timeout: 15_000 });
    const message = await pdfxEntries.first().locator(".entry-message").textContent();
    if (!/requires check pdf\.print\.pdfx-markers, but it was skipped/.test(message ?? "")) {
      fail(`qpdf absent, but the PDF/X markers entry read: ${message}`);
    }
    log(`qpdf absent: the required check reported its skip as an error: ${message}`);
  }

  const allEntries = await page.locator(".problems-panel .entry").evaluateAll((entries) =>
    entries.map((entry) => ({
      source: entry.querySelector(".entry-source")?.textContent?.trim() ?? null,
      severity: /sev-(\w+)/.exec(entry.querySelector(".entry-severity")?.className ?? "")?.[1] ?? null,
      message: entry.querySelector(".entry-message")?.textContent?.trim() ?? null,
    })),
  );
  for (const entry of allEntries) log(`panel entry: ${JSON.stringify(entry)}`);
  if (process.env.PUBLISH_CHECKS_SHOT) {
    await page.screenshot({ path: process.env.PUBLISH_CHECKS_SHOT });
    log(`screenshot saved to ${process.env.PUBLISH_CHECKS_SHOT}`);
  }

  // The badge counts these as errors, like any source error.
  const badgeLabel = await page.locator(".toggle-strip").getAttribute("aria-label");
  if (!(noTargets ? /Problems: .*warnings?/ : /Problems: \d+ errors?/).test(badgeLabel ?? "")) {
    fail(`Problems badge did not count the PDF-check errors: ${badgeLabel}`);
  }
  log(`badge: ${badgeLabel}`);
  log("PASS: print checks measured the PDF/X and reached the real Problems panel");
} catch (error) {
  console.error(`[publish-checks] FAIL: ${error.stack ?? error.message}`);
  exitCode = 1;
} finally {
  await electronApp?.close().catch(() => {});
  cleanupTemporaryPaths();
}

process.exit(exitCode);
