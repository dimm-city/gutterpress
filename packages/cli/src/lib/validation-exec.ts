import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { loadManifestWithPath, resolveConfig, resolveConfigForTarget } from "./manifest";
import { resolveOutputDir } from "./output-paths";
import { log } from "../utils/logger";
import { BOOK_HTML_FILENAME } from "./desktop";
import { UsageError } from "./cli-args";
import { resolveActiveStyles } from "./style-resolver";
import { restoreForCommand } from "./extension-restore.ts";
import { loadPlugins, loadPluginsWithCss } from "./markdown/plugins";
import {
  collectStyleDependencies,
  decodeRef,
  escapesProjectRoot,
  isNonFilesystemRef,
  proseImageRefError,
  stripUrlSuffix,
} from "./asset-inline";
import { resolveActiveMarkdownFiles } from "./markdown/index";
import { applyMarkdownlintFixes } from "./markdownlint-fix";
import { MARKDOWNLINT_CHECK_ID } from "../checks/source/markdownlint";
import { createRenderedLocalRefCollector } from "../checks/source/local-ref-parser";
import { ALL_IMAGE_EXTS } from "../checks/asset/extensions";
import { canonicalChapterId } from "./markdown/chapter-id";
import { formatReport, type OutputFormat } from "../checks/formatter";
import { runChecks, type RunnerOptions, type RunnerReport } from "../checks/runner";
import { getChecks, getKnownCategories, resolveCheckSelectors } from "../checks/registry";
import { selectChecks } from "../checks/policy";
import {
  checkToolAvailability,
  reportMissingTools,
  type ToolCheckResult,
} from "../checks/tool-check";
import type { CheckCategory, CheckContext, CheckPhase, CheckResult } from "../checks/types";
import {
  applyDefaultPdfStrictChecks,
  publishTargetFor,
  resolveTargets,
  ruleTargets,
  type PublishTarget,
} from "./targets";
import type { GutterpressManifest, ResolvedConfig } from "../schema/manifest.types";

// Trigger built-in check self-registration (one shared entry point, also
// imported by checks/runner.ts so the registry is never empty).
import "../checks/register-builtins";

export interface ValidationExecutionArgs {
  manifest?: string;
  pdf?: string;
  input?: string;
  category?: string;
  only?: string;
  skip?: string;
  phase?: string;
  /** Publish-target ids (CSV) to validate against, overriding the manifest's `targets:` for this run. */
  target?: string;
  /**
   * Pre-loaded, absolute plugin `styles` file paths (#262) — supplied by the
   * build pipeline's preValidate gate (`build-runner.ts`'s
   * `runQualityGates`, via `loadBuildPlugins`) so this run does not load
   * plugins itself when the build already has. `undefined` (the default —
   * every standalone `validate`/`preflight` invocation, and the desktop
   * Problems panel) makes {@link executeValidation} restore the book's
   * missing pinned extensions (failing the run if it cannot) and then load
   * plugins itself, degrade-and-report. An explicit `[]` is honored as-is, not treated as
   * "unset".
   */
  pluginStylePaths?: string[];
  /**
   * Disable the `source.stylelint` check (CSS print-safety) for this run
   * only, without touching the manifest's `checks:` on disk (#272 — one CSS
   * gate, not two). Set by the build pipeline's `runQualityGates`
   * (build-runner.ts) from `--skip-lint`, so that flag disables just this
   * one check.
   * Every other caller (`gutterpress validate`/`preflight`, the desktop
   * Problems panel) leaves this unset and gets the manifest's own setting.
   */
  skipStylelint?: boolean;
  /**
   * Apply markdownlint's auto-fixes to the source markdown, in place, before
   * the checks run (#275 — `gutterpress validate --fix`). Opt-in only: every
   * other caller leaves it unset and validation stays entirely read-only.
   */
  fix?: boolean;
}

export interface ValidationExecutionResult {
  config: ResolvedConfig;
  /** The publish targets this run validated against (may be empty). */
  targets: string[];
  context: CheckContext;
  runnerOptions: RunnerOptions;
  tools: ToolCheckResult;
  report: RunnerReport;
}

/** Asset extensions whose files ship inside the built book (see asset-inline.ts). */
const SHIPPED_ASSET_EXTS = new Set([
  ".woff2", ".woff", ".ttf", ".otf",
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif", ".svg", ".tif", ".tiff",
]);

/**
 * The image files the book ships, as absolute paths: every markdown image,
 * resolved the way the build's `planImageCopies` resolves it (against the
 * manifest's directory), plus every image in the stylesheets' `url()` closure.
 * Only files that exist — a missing image is `source.links.local-refs`'s
 * finding. Unreferenced art in the project folder is not shipped, so it is not
 * checked. Never throws: an unreadable chapter or stylesheet contributes
 * nothing, and a plugin that will not load is reported by the link checks.
 */
async function shippedImageFiles(
  manifestDir: string,
  markdownFiles: string[],
  stylePaths: string[],
  extensions: ResolvedConfig["extensions"],
): Promise<string[]> {
  const isImage = (file: string) =>
    (ALL_IMAGE_EXTS as readonly string[]).includes(file.slice(file.lastIndexOf(".") + 1).toLowerCase());
  const files = new Set<string>();
  try {
    for (const file of await collectStyleDependencies(manifestDir, stylePaths)) {
      if (isImage(file)) files.add(file);
    }
  } catch {
    // Same as sharedAssetDirs: a broken stylesheet is the build's finding.
  }
  const collect = createRenderedLocalRefCollector(
    await loadPlugins(extensions, manifestDir, () => {}),
  );
  for (const file of markdownFiles) {
    let refs: ReturnType<typeof collect>;
    try {
      refs = collect(await readFile(file, "utf8"));
    } catch {
      continue;
    }
    for (const { ref, kind } of refs) {
      if (kind !== "image" || isNonFilesystemRef(ref) || proseImageRefError(ref, manifestDir)) continue;
      files.add(resolve(manifestDir, stripUrlSuffix(decodeRef(ref))));
    }
  }
  return [...files].filter((file) => existsSync(file)).sort();
}

/**
 * Directories holding the active stylesheets' asset closure that lives OUTSIDE
 * the book — a shared repo-root theme's fonts, which the build embeds into the
 * PDF and which therefore have to pass the same font checks as in-book fonts.
 *
 * Only the asset files' own directories are returned: not the whole shared tree,
 * and not the stylesheets' directories (which may hold unrelated CSS and art
 * that never ships). Deduped, and anything already inside `inputDir` is dropped
 * since the wholesale project scan covers it. Never throws — a missing or
 * mid-edit stylesheet just contributes nothing, exactly as the preview watcher's
 * use of the same collector does.
 */
async function sharedAssetDirs(
  manifestDir: string,
  relStyles: string[],
  inputDir: string,
): Promise<string[]> {
  let closure: string[];
  try {
    closure = await collectStyleDependencies(manifestDir, relStyles);
  } catch {
    return [];
  }
  const projectRoot = resolve(inputDir);
  const dirs = new Set<string>();
  for (const file of closure) {
    const ext = file.slice(file.lastIndexOf(".")).toLowerCase();
    if (!SHIPPED_ASSET_EXTS.has(ext)) continue;
    const dir = dirname(resolve(file));
    // Only dirs OUTSIDE the project; the wholesale project scan already covers
    // the rest. Same containment predicate the asset inliner uses.
    if (escapesProjectRoot(projectRoot, dir)) dirs.add(dir);
  }
  return [...dirs];
}

function parseCsv(value?: string): string[] | undefined {
  if (!value) return undefined;
  return value
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}


/**
 * Resolve `--phase` to a real {@link CheckPhase} (or `undefined`, meaning "no
 * phase filter" — i.e. both phases). The README documents the friendly
 * `pre`/`post`/`all` aliases; the internal filter only knows `pre-build`/
 * `post-build`. Previously `args.phase` was cast straight to `CheckPhase`
 * with no validation, so every documented value except the internal ones
 * matched zero registered checks in `registry.ts` (strict equality) and the
 * CLI silently reported "VALIDATION PASSED" with `total: 0`. Unknown values
 * now throw `UsageError`, mirroring `parseFormat`/`parsePdfxFlavor`/
 * `resolvePort` in `cli-args.ts`.
 */
function resolvePhaseArg(raw: string): CheckPhase | undefined {
  const normalized = raw.trim().toLowerCase();
  if (normalized === "pre" || normalized === "pre-build") return "pre-build";
  if (normalized === "post" || normalized === "post-build") return "post-build";
  if (normalized === "all") return undefined;
  throw new UsageError(
    `Invalid --phase value: "${raw}". Expected "pre", "post", "all", "pre-build", or "post-build".`
  );
}

/**
 * Resolve `--category` (CSV) to validated {@link CheckCategory} values, like
 * {@link resolvePhaseArg}: a bare `s as CheckCategory` cast would let a typo
 * like `--category asset,srouce` silently produce a category that matches
 * zero registered checks instead of failing loudly. Unknown values throw
 * `UsageError`, same as an unrecognized `--phase`.
 */
function resolveCategoryArg(raw?: string): CheckCategory[] | undefined {
  const parsed = parseCsv(raw);
  if (!parsed) return undefined;

  const known = new Set(getKnownCategories());
  const invalid = parsed.filter((c) => !known.has(c as CheckCategory));
  if (invalid.length > 0) {
    const knownList = Array.from(known).sort().join(", ");
    throw new UsageError(
      `Invalid --category value: "${invalid.join(", ")}". Expected one of: ${knownList}.`
    );
  }

  return parsed as CheckCategory[];
}

/**
 * A target's required check that was SKIPPED because its tools are missing
 * becomes a synthetic error (ADR 0008): "validated for dtrpg" must never
 * silently mean "the dtrpg checks didn't run".
 */
function withTargetRequiredCheckErrors(
  report: RunnerReport,
  tools: ToolCheckResult,
  target: PublishTarget
): RunnerReport {
  const skippedSet = new Set(tools.skippedChecks);
  const missingRequired = target.requiredChecks.filter((checkId) => skippedSet.has(checkId));
  if (missingRequired.length === 0) return report;

  const syntheticErrors: CheckResult[] = missingRequired.map((checkId) => ({
    checkId,
    target: target.id,
    severity: "error",
    message:
      `Target ${target.id} requires check ${checkId}, but it was skipped because required tools are not available.`,
  }));

  const results = [...report.results, ...syntheticErrors];
  const errors = [...report.errors, ...syntheticErrors];

  return {
    ...report,
    results,
    errors,
    summary: {
      ...report.summary,
      errors: errors.length,
    },
  };
}

/**
 * Categories whose findings depend on the destination's policy (color
 * spaces, ink, PDF/X, bleed…) versus those that are about the source itself.
 * Multi-target runs execute the independent set once and the dependent set
 * once per target.
 */
const TARGET_INDEPENDENT_CATEGORIES: readonly CheckCategory[] = ["source", "heuristic"];
const TARGET_DEPENDENT_CATEGORIES: readonly CheckCategory[] = ["asset", "pdf"];

/** One planned invocation of the check runner. */
interface ValidationRun {
  /** Target id, or null for the target-independent base run. */
  targetId: string | null;
  config: ResolvedConfig;
  category: CheckCategory[] | undefined;
  only: string[] | undefined;
}

/** Tag every result in a report with the target it was produced for. */
function tagReport(report: RunnerReport, targetId: string): RunnerReport {
  const tag = (r: CheckResult): CheckResult => ({ ...r, target: targetId });
  return {
    results: report.results.map(tag),
    suppressed: report.suppressed.map(tag),
    errors: report.errors.map(tag),
    warnings: report.warnings.map(tag),
    infos: report.infos.map(tag),
    passed: report.passed,
    summary: report.summary,
  };
}

function mergeReports(reports: RunnerReport[]): RunnerReport {
  const merged: RunnerReport = {
    results: [],
    suppressed: [],
    errors: [],
    warnings: [],
    infos: [],
    passed: [],
    summary: { total: 0, errors: 0, warnings: 0, infos: 0, passed: 0 },
  };
  for (const r of reports) {
    merged.results.push(...r.results);
    merged.suppressed.push(...r.suppressed);
    merged.errors.push(...r.errors);
    merged.warnings.push(...r.warnings);
    merged.infos.push(...r.infos);
    merged.passed.push(...r.passed);
    merged.summary.total += r.summary.total;
    merged.summary.errors += r.summary.errors;
    merged.summary.warnings += r.summary.warnings;
    merged.summary.infos += r.summary.infos;
    merged.summary.passed += r.summary.passed;
  }
  return merged;
}

function mergeTools(results: ToolCheckResult[]): ToolCheckResult {
  const available = new Set<string>();
  const missing = new Set<string>();
  const skippedChecks = new Set<string>();
  const toolToChecks = new Map<string, string[]>();
  for (const r of results) {
    for (const t of r.available) available.add(t);
    for (const t of r.missing) missing.add(t);
    for (const id of r.skippedChecks) skippedChecks.add(id);
    for (const [tool, ids] of r.toolToChecks) {
      const merged = new Set([...(toolToChecks.get(tool) ?? []), ...ids]);
      toolToChecks.set(tool, [...merged]);
    }
  }
  return {
    available: [...available],
    missing: [...missing],
    skippedChecks: [...skippedChecks],
    toolToChecks,
  };
}

/**
 * Plan the runner invocations for this validation (ADR 0008).
 *
 * Zero targets: one run against the base config — exactly the pre-target
 * behavior. With targets: the target-independent categories run once against
 * the base config; the target-dependent categories run once per target
 * against that target's config (cli > manifest > target > preset).
 *
 * `--only` resolves to concrete check ids first and each id follows its
 * category to the run that owns it; unmatched (typo'd) selectors ride with
 * the base run so the runner's unmatched-selector error fires exactly once.
 */
function planRuns(opts: {
  manifest: GutterpressManifest;
  baseConfig: ResolvedConfig;
  targetIds: string[];
  pdfPath: string | undefined;
  categories: CheckCategory[] | undefined;
  only: string[] | undefined;
}): ValidationRun[] {
  const { manifest, baseConfig, targetIds, pdfPath, categories, only } = opts;

  const finalize = (config: ResolvedConfig): ResolvedConfig =>
    pdfPath ? applyDefaultPdfStrictChecks(config) : config;

  if (targetIds.length === 0) {
    return [{ targetId: null, config: finalize(baseConfig), category: categories, only }];
  }

  const requested = categories ?? [...TARGET_INDEPENDENT_CATEGORIES, ...TARGET_DEPENDENT_CATEGORIES];
  const independentCats = requested.filter((c) =>
    (TARGET_INDEPENDENT_CATEGORIES as readonly string[]).includes(c)
  );
  const dependentCats = requested.filter((c) =>
    (TARGET_DEPENDENT_CATEGORIES as readonly string[]).includes(c)
  );

  let baseOnly: string[] | undefined;
  let dependentOnly: string[] | undefined;
  if (only && only.length > 0) {
    const { resolved, unmatched } = resolveCheckSelectors(only);
    const categoryById = new Map(getChecks({}).map((c) => [c.id, c.category]));
    const independentIds = resolved.filter((id) =>
      (TARGET_INDEPENDENT_CATEGORIES as readonly string[]).includes(categoryById.get(id) ?? "")
    );
    const dependentIds = resolved.filter((id) =>
      (TARGET_DEPENDENT_CATEGORIES as readonly string[]).includes(categoryById.get(id) ?? "")
    );
    baseOnly = [...independentIds, ...unmatched];
    dependentOnly = dependentIds;
  }

  const runs: ValidationRun[] = [];
  const baseWanted = only ? (baseOnly?.length ?? 0) > 0 : independentCats.length > 0;
  if (baseWanted) {
    runs.push({
      targetId: null,
      config: baseConfig,
      category: only ? undefined : independentCats,
      only: baseOnly,
    });
  }
  const dependentWanted = only ? (dependentOnly?.length ?? 0) > 0 : dependentCats.length > 0;
  if (dependentWanted) {
    for (const targetId of targetIds) {
      runs.push({
        targetId,
        config: finalize(resolveConfigForTarget({}, manifest, targetId)),
        category: only ? undefined : dependentCats,
        only: dependentOnly,
      });
    }
  }
  return runs;
}

export async function executeValidation(
  args: ValidationExecutionArgs
): Promise<ValidationExecutionResult> {
  const manifestPath = typeof args.manifest === "string" ? args.manifest : undefined;
  const { manifest, manifestDir } = await loadManifestWithPath(
    manifestPath ?? args.input ?? undefined,
    { explicit: manifestPath !== undefined }
  );

  // `skipStylelint` (#272) switches `source.stylelint` off for this run only —
  // the SAME cli-overrides-beat-manifest precedence `resolveConfig` already
  // implements, applied to the one check the build's `--skip-lint` reaches.
  const config = resolveConfig(
    args.skipStylelint ? { checks: { "source.stylelint": "off" } } : {},
    manifest
  );
  // Explicit --target overrides the book's targets for this run, and an
  // unknown id there fails loudly. Only targets with rules of their own get a
  // run: the rest (a Drive folder, a local folder) add no rules to check.
  // An empty list (the publish run, for targets none of which is built in)
  // means the book's own rules only.
  const requestedTargets =
    typeof args.target === "string" ? (parseCsv(args.target) ?? []) : undefined;
  const targetIds = ruleTargets(
    requestedTargets ? resolveTargets(requestedTargets, []) : config.targets
  );
  const pdfPath = typeof args.pdf === "string" ? resolve(args.pdf) : undefined;
  const inputDir = typeof args.input === "string" ? resolve(args.input) : undefined;

  if (pdfPath && !existsSync(pdfPath)) {
    throw new Error(`File not found: ${pdfPath}`);
  }

  const categories = resolveCategoryArg(
    typeof args.category === "string" ? args.category : undefined
  );
  const only = parseCsv(typeof args.only === "string" ? args.only : undefined);
  const skip = parseCsv(typeof args.skip === "string" ? args.skip : undefined);

  let phase: CheckPhase | undefined;
  if (typeof args.phase === "string" && args.phase !== "") {
    phase = resolvePhaseArg(args.phase);
  } else if (pdfPath && !inputDir) {
    phase = "post-build";
  } else if (inputDir && !pdfPath) {
    phase = "pre-build";
  }

  // Mirror the unmatched --only/--skip selector guard in registry.ts: a
  // phase/category selection that matches no registered check is a usage
  // error, never a silent "VALIDATION PASSED". This MUST run for every way
  // `phase` can end up set here, not just an explicit non-"all" `--phase`:
  //   - an explicit narrow value ("--phase pre-build")
  //   - "--phase all", which resolves to `phase === undefined` ("no filter")
  //   - a phase auto-selected above from --pdf/--input with no --phase given
  // The previous implementation only guarded inside the explicit-and-non-"all"
  // branch, so `--phase all --category bogus` (or an unknown category with no
  // --phase at all, auto-selecting a phase) matched zero checks and reported
  // a false-green PASS. It intentionally does NOT run when `--only` is set:
  // runChecks() (runner.ts) selects checks purely by resolved ids in that
  // case and never consults phase/category, and --only already has its own
  // unmatched-selector guard there.
  if (!only || only.length === 0) {
    const matched = getChecks({ phase, category: categories });
    if (matched.length === 0) {
      const phasePart = phase ? `--phase ${phase}` : "--phase all";
      const categoryPart = categories?.length
        ? ` --category ${categories.join(",")}`
        : "";
      throw new UsageError(
        `${phasePart}${categoryPart} matched zero registered checks.`
      );
    }
  }

  let markdownFiles: string[] | undefined;
  let cssFiles: string[] | undefined;
  let assetDirs: string[] | undefined;
  let imageFiles: string[] | undefined;
  let htmlPath: string | undefined;

  // Output location is the shared convention (./output-paths.ts), anchored on
  // the MANIFEST's directory — the same anchor `resolveBuildContext`
  // (build-runner.ts) uses, so a validation run looks for `book.html` exactly
  // where a build of the same manifest would have written it.
  const outDir = resolveOutputDir(manifestDir, config.title);

  if (inputDir) {
    // THE canonical file-set resolvers — the SAME ones the renderer uses
    // (renderChapters, lib/markdown/index.ts / renderBook, build-runner.ts) —
    // instead of an independent recursive glob across the whole project. A
    // project-wide `**/*.md` / `**/*.css` glob would lint an unused theme, a
    // drafts folder, or a design system's own docs that the book never
    // references, and run the print-safety `checkCss` gate on stylesheets
    // that don't ship.
    //
    // Anchored on `manifestDir` — the SAME single anchor the build resolves
    // every manifest-relative path against (`BuildContext.renderDir`), not
    // `inputDir`: the two differ under an explicit `--manifest` outside
    // `--input`, and `chapters` and `styles:` are BOTH manifest-relative.
    const relMarkdown = await resolveActiveMarkdownFiles(manifestDir, config.chapters);
    markdownFiles = relMarkdown.map((f) => join(manifestDir, canonicalChapterId(f)));

    // The print-safety check (source.stylelint) skips minified CSS, since
    // line/column findings on a minified file are meaningless; it still ships
    // via resolveActiveStyles/inlineStyles regardless.
    //
    // #262: a plugin's file-based `styles` are a real, lintable/ownership-
    // checked CSS surface, so `validate`/`preflight` and the desktop Problems
    // panel check them too. `pluginStylePaths` is either
    // the build's preValidate gate handing in its own already-loaded plugins
    // (build-runner.ts's loadBuildPlugins — this run is then free: no plugin
    // load happens here at all), or, for a standalone `validate`/`preflight`
    // run with no such preload, loaded here degrade-and-report: one broken
    // plugin must not blank print-safety checking for the rest of the
    // project's CSS.
    const relStyles = await resolveActiveStyles(manifestDir, config.styles);
    const projectCssFiles = relStyles.map((rel) => resolve(manifestDir, rel));
    let pluginStylePaths = args.pluginStylePaths;
    if (pluginStylePaths === undefined) {
      // A fresh clone has the manifest's pins but not their downloaded copies;
      // fetch them first and fail the run, like a build (the loader stays
      // offline). A build's own gate arrives with `pluginStylePaths` already
      // loaded — and restored — so it never gets here.
      await restoreForCommand(inputDir, { manifestPath, failFast: true });
      ({ pluginStylePaths } = await loadPluginsWithCss(
        config.extensions,
        manifestDir,
        (ref, err) => log.warn(`Skipping plugin "${ref}" for validation — ${err.message}`),
      ));
    }
    cssFiles = [...projectCssFiles, ...pluginStylePaths].filter(
      (f) => !f.endsWith(".min.css"),
    );

    // Fonts: the project root, wholesale. Excluding node_modules/.git/dist
    // happens at the GLOB level (ASSET_SCAN_IGNORE_GLOBS,
    // checks/asset/extensions.ts), not by choosing which directories to scan —
    // picking directories silently dropped every file sitting at the project
    // root, and scanned nothing at all for a project whose only subdirectory
    // was `dist`.
    //
    // Plus the directories holding the ACTIVE stylesheets' out-of-book asset
    // closure. A shared repo-root theme's fonts are embedded into the built
    // PDF, so a scan limited to the book folder never checked them for font
    // licence. Only the asset files' OWN directories are added, not the whole
    // shared tree and not the stylesheets' directories, so the scan stays as
    // tight as the closure itself.
    assetDirs = [inputDir, ...(await sharedAssetDirs(manifestDir, relStyles, inputDir))];
    // Images: exactly the ones the book ships, not every picture in the folder.
    imageFiles = await shippedImageFiles(
      manifestDir,
      markdownFiles,
      [...relStyles, ...pluginStylePaths],
      config.extensions,
    );

    const possibleHtml = join(outDir, BOOK_HTML_FILENAME);
    if (existsSync(possibleHtml)) {
      htmlPath = possibleHtml;
    }
  }

  const context: CheckContext = {
    config,
    inputDir: inputDir ?? process.cwd(),
    outputDir: outDir,
    pdfPath,
    htmlPath,
    markdownFiles,
    cssFiles,
    assetDirs,
    imageFiles,
  };

  const runnerOptions: RunnerOptions = {
    category: categories,
    phase,
    only,
    skip,
  };

  // #275: the ONLY write a validation run ever performs, and only when the
  // caller explicitly asked for it. Runs BEFORE the checks so the report
  // describes what is left after the fixes, not what they already removed.
  //
  // Gated on `selectChecks` — the SAME selector `runChecks` uses — so a run
  // that excludes the check can never still rewrite its files. Without this,
  // `--fix --skip source.markdownlint` and `--fix --phase post-build` both
  // wrote markdown while reporting no markdownlint check at all, which is
  // exactly the invisible write the flag was designed to avoid.
  if (args.fix) {
    const selected = selectChecks(runnerOptions, config).checks;
    if (selected.some((check) => check.id === MARKDOWNLINT_CHECK_ID)) {
      await applyMarkdownlintFixes(context);
    } else {
      log.warn(
        `--fix: ${MARKDOWNLINT_CHECK_ID} is not part of this run — no files were fixed.`
      );
    }
  }

  const runs = planRuns({ manifest, baseConfig: config, targetIds, pdfPath, categories, only });

  const reports: RunnerReport[] = [];
  const toolResults: ToolCheckResult[] = [];
  for (const run of runs) {
    const runOptions: RunnerOptions = {
      category: run.category,
      phase,
      only: run.only,
      skip,
    };
    const runTools = await checkToolAvailability(run.config, runOptions);
    toolResults.push(runTools);
    let runReport = await runChecks(
      { ...context, config: run.config },
      { ...runOptions, skipMissingTools: runTools.skippedChecks }
    );
    if (run.targetId !== null) {
      runReport = withTargetRequiredCheckErrors(
        runReport,
        runTools,
        publishTargetFor(run.targetId)
      );
      runReport = tagReport(runReport, run.targetId);
    }
    reports.push(runReport);
  }

  const tools = mergeTools(toolResults);
  const report = mergeReports(reports);

  return {
    config,
    targets: targetIds,
    context,
    runnerOptions,
    tools,
    report,
  };
}

export interface ReportAndCheckResult {
  ok: boolean;
  execution: ValidationExecutionResult;
}

/**
 * Run validation and emit the standard text/json report. Returns ok=false when
 * the report contains errors so callers can decide how to surface failure
 * (process.exit for the CLI; throw for the build runner).
 */
export async function executeAndReport(
  args: ValidationExecutionArgs,
  format: OutputFormat = "text"
): Promise<ReportAndCheckResult> {
  const execution = await executeValidation(args);
  const { report, tools, context } = execution;

  if (format === "text") {
    reportMissingTools(tools);
  }

  formatReport(report, format);

  if (format === "text" && context.pdfPath) {
    for (const line of buildPdfSummaryLines(report.results)) {
      log.info(line);
    }
  }

  return { ok: report.summary.errors === 0, execution };
}

/**
 * Derive the extra PDF summary lines (Max TAC / Fonts) shown
 * after the standard report in text mode.
 *
 * These read the structured `code` / `data` fields on each CheckResult — NOT the
 * human-readable `message` — so rewording a check message can never silently
 * break the CLI summary. A line is emitted only when the corresponding check
 * actually produced a result; a check skipped by missing tools / filters yields
 * no result and therefore no (misleading) summary line.
 */
export function buildPdfSummaryLines(results: CheckResult[]): string[] {
  const lines: string[] = [];

  const tacResults = results.filter(
    (r) => r.checkId === "pdf.print.ink-coverage"
  );
  const tacFinding = tacResults.find((r) => r.code === "ink-coverage-exceeded");
  if (tacFinding) {
    const maxTac = tacFinding.data?.maxTac;
    if (typeof maxTac === "number") {
      lines.push(`Max TAC: ${maxTac.toFixed(1)}% (high!)`);
    }
  } else if (tacResults.length > 0) {
    // A pass yields no result (and no line); any other result means the ink
    // was not measured: Ghostscript failed, or the file is not PDF/X.
    lines.push("Max TAC: not measured");
  }

  const fontResults = results.filter(
    (r) => r.checkId === "pdf.print.embedded-fonts"
  );
  if (fontResults.length > 0) {
    const hasFontIssue = fontResults.some(
      (r) => r.code === "no-fonts" || r.code === "fonts-not-embedded"
    );
    if (!hasFontIssue) {
      lines.push("Fonts: all embedded");
    }
  }

  return lines;
}
