import path from "node:path";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import { randomBytes } from "node:crypto";
import { loadManifestWithPath, MANIFEST_FILENAMES, resolveConfig, resolveConfigForTarget } from "./manifest";
import { renderChaptersToFile } from "./markdown/index";
import { restoreForCommand } from "./extension-restore.ts";
import { loadPluginsWithCss, type LoadedPluginsWithCss } from "./markdown/plugins";
import { type AssetCopy } from "./asset-inline";
import { resolveOutputDir, artifactName, BOOK_HTML } from "./output-paths";
import {
  convertToPdfxCmyk,
  findPostScriptShadingPages,
  loadScanDoc,
  flattenTransparentPages,
  planTransparentPages,
  type FallbackCause,
  transparentPages,
  stripAnnotations,
} from "./ghostscript";
import { jpegPdfxImages } from "./pdfx-jpeg";
import { addPdfxXmp } from "./pdfx-xmp";
import { ruleTargets } from "./targets";
import { writeBuildFingerprint, type BuildFingerprintInput } from "./build-fingerprint";
import { blackTextToGray } from "./black-text-gray";
import { lastPageMode } from "../engine/shared/synthesis.ts";
import { getAssetPath } from "./embedded-assets";
import { executeAndReport } from "./validation-exec";
import { log } from "../utils/logger";
import { BuildError, EXIT_CODES } from "./build-error";
import type { BuildDiagnostic } from "../engine/compiler/build.ts";
import type { Browser as EngineBrowser, Session as EngineSession } from "../engine/shared/cdp.ts";
import { UsageError } from "./cli-args";
import { chooseScratchParent, snapNameOf, snapUnreadableWarning, resolveChromiumExecutable } from "./chromium";
import { preflightBuildTools, computeGates, type Gates } from "./build-preflight";
import { shipViewerHtml, createStageRoot, stageBookAssets } from "./build-staging";

// EngineBrowser/EngineSession are part of this module's long-standing public
// surface (re-exported through src/api/index.ts) — re-export so existing
// `import { type EngineBrowser } from "./build-runner"` call sites keep
// working unchanged. The desktop's Electron PDF export goes through the
// engine's own Chromium seam (`engineBrowser`).
export type { EngineBrowser, EngineSession };

export type BuildFormat = "html" | "pdf" | "pdfx";
export type PdfxFlavor = "x1a" | "x3";

// BuildError now lives in its own dependency-free module (./build-error) so lean
// consumers like utils/file-utils.ts (used by the preview server) can import the
// error type without dragging in this file's whole build-pipeline graph. It is
// re-exported here so existing `import { BuildError } from "./build-runner"`
// call sites (api, commands, tests) keep working unchanged.
export { BuildError };

export interface BuildRunnerOptions {
  inputDir: string;
  format: BuildFormat;
  outDir?: string;
  pdfFileOverride?: string | null;
  title?: string;
  pdfxFlavor?: PdfxFlavor;
  /** How a PDF/X build saves its pictures, over the manifest's `pdfx.images`. */
  pdfxImages?: "lossless" | "jpeg";
  /** The publish targets this file is for, whose ink limits it keeps to. Default: the book's. */
  targets?: string[];
  iccPath?: string;
  manifestPath?: string;
  stripAnnotations?: boolean;
  /**
   * Skip the CSS print-safety check (#272 — one CSS gate, not two): disables
   * just the `source.stylelint` check inside pre-build validation (see
   * {@link computeGates}'s `skipStylelint`). Has no effect when
   * `skipPreValidate` is also set — pre-build validation, CSS check
   * included, does not run at all in that case.
   */
  skipLint?: boolean;
  skipPreValidate?: boolean;
  skipPostValidate?: boolean;
  /**
   * Proceed past the engine's over-wide-content check (pdf/pdfx only), which
   * otherwise hard-errors because Chromium silently scales the WHOLE book down
   * to fit the offending box. Each offender is still reported as a warning +
   * diagnostic — this buys an eyes-open build, not a clean one.
   */
  allowShrink?: boolean;
  rawArgs: Record<string, unknown>;
  /**
   * Optional injected engine-browser factory for native (pdf/pdfx) builds.
   * When omitted (the CLI's default), `runBuild` launches the system Chromium
   * through `engine/shared/cdp.ts`'s `launchChromium()` — the one launcher,
   * which resolves the binary via `lib/chromium.ts` and enforces the engine's
   * milestone floor. When supplied (the desktop, over its own Electron
   * `BrowserWindow` — see `packages/desktop/electron`'s engine-browser
   * module), it is called in `launchChromium`'s place: no external Chromium
   * is required or looked for. Either way `runBuild` owns the browser it
   * obtains and closes it when the build ends.
   */
  engineBrowser?: () => Promise<EngineBrowser>;
  /**
   * For a `pdfx` build into the book's own `dist/<slug>/`: also deliver the
   * plain PDF (`<slug>-pdf.pdf`), copied from the same Chromium render before
   * any PDF/X step changes it. One render makes both files (ADR 0012 §5).
   */
  withPlainPdf?: boolean;
  /** Told when the build reaches a long step it can name (the PDF/X conversion). */
  onStep?: (step: "converting") => void;
  /**
   * Aborting cancels the build: the render is abandoned at once, Ghostscript
   * and qpdf are killed, and every other stage ends at its next boundary. By
   * the time `runBuild` settles, the browser is closed and the work dir is
   * removed, and it has rejected with a {@link BuildError} whose `code` is
   * "CANCELED" (what publish/explain.ts already reports as a cancel). Nothing
   * is written to the destination, unless the abort comes after the output
   * has started to be published: that finishes, and the build succeeds.
   */
  signal?: AbortSignal;
}

export interface BuildRunnerResult {
  outDir: string;
  /**
   * The published `book.html`, or `null` when only the PDF is delivered and
   * everything else is discarded with the work dir — a one-file delivery
   * (`--out x.pdf`, a desktop export), or a `pdf`/`pdfx` build into a
   * `--out <dir>` (#270, #271; see {@link PublishTarget}'s `directory` case).
   * Returning a work-dir path here would hand the caller a filename that is
   * already deleted by the time they see it.
   */
  htmlPath: string | null;
  pdfPath: string | null;
  /** The plain PDF a `withPlainPdf` pdfx build delivered beside the PDF/X. */
  plainPdfPath?: string;
  /** As {@link htmlPath}: `null` when nothing but the artifact was published. */
  fingerprintPath: string | null;
  /**
   * Author-facing print-quality findings from the render. Empty for a clean
   * build. The desktop maps these into the Problems panel; the CLI logs them.
   */
  diagnostics: BuildDiagnostic[];
}

export interface SplitOutPath {
  outDir?: string;
  pdfFileOverride: string | null;
}

/**
 * Split --out into outDir + optional pdfFileOverride.
 *  - For pdf/pdfx, accept "*.pdf" forms (file path) and split into dirname + path.
 *  - For html or any non-.pdf string, treat as a directory.
 */
export function splitOutPath(
  outArg: string | undefined,
  format: BuildFormat
): SplitOutPath {
  if (typeof outArg !== "string" || outArg.length === 0) {
    return { outDir: undefined, pdfFileOverride: null };
  }
  const resolved = path.resolve(outArg);
  if (
    (format === "pdf" || format === "pdfx") &&
    resolved.toLowerCase().endsWith(".pdf")
  ) {
    return { outDir: path.dirname(resolved), pdfFileOverride: resolved };
  }
  return { outDir: resolved, pdfFileOverride: null };
}

/**
 * Everything the build stages + output strategies need, resolved once up front:
 * the requested format, absolute input/output dirs, the manifest dir (for
 * plugin + ICC resolution), the merged config, and the lint/validate gates.
 * Assembled by {@link resolveBuildContext}; consumed by {@link runQualityGates},
 * {@link renderBook}, and the {@link OutputStrategy} implementations.
 */
/**
 * Where a finished build is delivered. The build itself always writes to a
 * scratch `workDir`; this says what happens to it afterwards.
 *
 * The distinction is structural, not a flag: `rm` appears in exactly one branch
 * of {@link publishBuild}, the `project` one, whose path is always computed by
 * `resolveOutputDir` from the manifest. A caller-supplied path is a different
 * variant that reaches different code, so no `--out` value can be deleted —
 * there is no code path that would do it.
 */
type PublishTarget =
  /** gutterpress's own `dist/<slug>/`. Replaced wholesale, so stale files vanish. */
  | { kind: "project"; dir: string }
  /**
   * `--out <dir>`: the user's directory. Files are added; nothing is removed.
   * An `html` build delivers its whole bundle (book.html + viewer, index.html,
   * assets, fingerprint) here. A `pdf`/`pdfx` build delivers ONLY its own PDF
   * — never book.html/index.html/assets — so building both formats into one
   * shared directory (the documented `--out ./_site` sequence) cannot let the
   * pdf build's staged, viewer-less, link-stripped `book.html` clobber the
   * html build's published one (#270, #271).
   */
  | { kind: "directory"; dir: string }
  /** `--out <file.pdf>` / the desktop's Save dialog: ONE file, nothing else. */
  | { kind: "file"; file: string };

export interface BuildContext {
  opts: BuildRunnerOptions;
  format: BuildFormat;
  /**
   * The directory the author pointed at (`gutterpress build <dir>`). Recorded in
   * the build fingerprint as the source dir; NOT an anchor for resolving
   * manifest-relative paths — see {@link BuildContext.renderDir}.
   */
  inputDir: string;
  /**
   * THE anchor every manifest-relative path resolves against: `styles:`,
   * `chapters`, authored plugin `path:` entries, and the CSS print-safety
   * check's stylesheet resolution. Equal to {@link BuildContext.manifestDir}.
   *
   * It is NOT `inputDir`. The two are identical in the normative layout (the
   * manifest lives in the book folder) and diverge only under an explicit
   * `--manifest` pointing outside `--input` — where the docs are unambiguous
   * that all of these are manifest-relative. Anchoring any of them on
   * `inputDir` would check a different set of stylesheets than the ones that
   * ship.
   */
  renderDir: string;
  outDir: string;
  manifestDir: string;
  /**
   * The manifest file the build loaded. Both validation gates validate this
   * file, so they resolve the config the build did — not, as the post-build
   * gate did with no `--manifest`, whatever a scan of the working directory
   * finds, which is no manifest at all when the CLI runs from outside the
   * book (#496).
   */
  manifestPath: string;
  config: ReturnType<typeof resolveConfig>;
  /** The lowest ink limit (percent) this file is checked against: the book's, or a target's. */
  maxInk: number;
  gates: Gates;
  /**
   * Where the build actually writes. A build assembles a COMPLETE output tree
   * here and only then replaces `outDir` with it, so a build is atomic (a crash
   * leaves the previous output untouched) and stale files cannot survive — the
   * work dir starts empty, so whatever is not rebuilt simply is not there.
   *
   * It is a sibling of `outDir` rather than an OS temp dir so the final publish
   * is a same-filesystem `rename`.
   */
  workDir: string;
  /** What to do with `workDir` once the build succeeds. */
  target: PublishTarget;
  /**
   * Exact layout-marker findings pre-build validation already handled: printed,
   * or dropped by the book's policy (a `checks:` level `off` for the finding's
   * code, or a `gp-check-disable` comment). Render-time parsing consults
   * this set so only those disappear; a disabled/failed/skipped marker check
   * never suppresses a legitimate warning from the final render path.
   */
  prevalidatedLayoutWarningKeys: Set<string>;
  /**
   * The build's ONE plugin load (#262). `null` until {@link loadBuildPlugins}
   * runs; every stage that needs plugins (the preValidate gate in
   * {@link runQualityGates}, and {@link renderBook}) calls that function and
   * gets the SAME resolved `{ plugins, pluginStyles, pluginStylePaths }` back,
   * whichever of them runs first.
   *
   * One load means one answer: the validation gate checks exactly the plugin
   * stylesheets the render will use, and a plugin that fails to load aborts
   * the build at the first stage that needs it rather than partway through.
   */
  plugins: LoadedPluginsWithCss | null;
}

function layoutWarningKey(file: string, line: number | undefined, message: string): string {
  return `${path.resolve(file)}\0${line ?? 0}\0${message}`;
}

/** The snap a build's system browser is, if any (#501). */
async function snapBrowserName(format: string): Promise<string | undefined> {
  if (format === "html") return undefined;
  const exe = await resolveChromiumExecutable();
  return exe === undefined ? undefined : snapNameOf(exe);
}

/**
 * Stage 1 — load the manifest, merge CLI overrides into the resolved config,
 * pick the output dir, and compute the lint/validate gates. Pure planning: no
 * filesystem writes, no browser, no logging beyond computeGates' own
 * flags-ignored notice. Everything downstream reads from the returned context.
 */
export async function resolveBuildContext(
  opts: BuildRunnerOptions
): Promise<BuildContext> {
  const { format } = opts;
  const inputDir = path.resolve(opts.inputDir);

  // An explicit --manifest typo is rejected by the loader. Discovery remains
  // tolerant there for preview and other callers, but a final build requires a
  // real manifest so running from the wrong folder cannot produce an empty book.
  const { manifest, manifestDir, manifestPath } = await loadManifestWithPath(
    opts.manifestPath ?? inputDir,
    { explicit: opts.manifestPath !== undefined }
  );
  if (manifestPath === null) {
    const err = new UsageError(
      `No book manifest found in ${inputDir}. Looked for ${MANIFEST_FILENAMES.join(" or ")}. ` +
        "Run from your book folder or pass that folder with `gutterpress build <book-dir>`. " +
        "For a custom manifest filename, pass `--manifest <path>`."
    );
    throw Object.assign(err, { code: "NO_MANIFEST" });
  }

  const pdfxConfigOverride =
    format === "pdfx"
      ? {
          flavor: opts.pdfxFlavor,
          images: opts.pdfxImages,
          icc: opts.iccPath,
          stripAnnotations: opts.stripAnnotations,
        }
      : undefined;

  const config = resolveConfig(
    {
      title: opts.title,
      pdfx: pdfxConfigOverride,
    },
    manifest
  );

  // An explicit --out is already resolved (against the CWD, by splitOutPath in
  // commands/build.ts) before it reaches here — pass it through unchanged.
  // Otherwise the location is a CONVENTION, not configuration:
  // `<manifestDir>/dist/<title-slug>/`. Anchoring on the manifest dir keeps
  // multiple projects built from one CWD apart, and the per-book slug keeps
  // multiple books in ONE tree apart — the case a single shared `dist` could
  // never handle no matter how `output.dir` was configured.
  // A `--out something.pdf` names ONE artifact; only that file is delivered, so
  // a build can never scatter book.html/images/ into the folder someone picked
  // in a Save dialog. `--out <dir>` delivers the whole bundle but never deletes.
  const target: PublishTarget = opts.pdfFileOverride
    ? { kind: "file", file: path.resolve(opts.pdfFileOverride) }
    : opts.outDir
      ? { kind: "directory", dir: opts.outDir }
      : { kind: "project", dir: resolveOutputDir(manifestDir, config.title) };
  const outDir = target.kind === "file" ? path.dirname(target.file) : target.dir;
  const gates = computeGates(format, opts);
  // For our own `dist/`, the work dir is a sibling of the destination so the
  // publish is a same-filesystem atomic rename. For a caller-supplied target we
  // must not create scratch directories in someone else's folder, so it goes to
  // the OS temp dir and the publish is a copy. A snap browser cannot read the
  // OS temp dir (it has a private /tmp), so for it the scratch moves into
  // the snap's own data folder (#501), never the book. The desktop's own browser
  // (`engineBrowser`) is not confined.
  const snapName = opts.engineBrowser ? undefined : await snapBrowserName(format);
  const workName = `gutterpress-build-${randomBytes(6).toString("hex")}`;
  const workDir =
    target.kind === "project"
      ? path.join(
          path.dirname(target.dir),
          `.${path.basename(target.dir)}-build-${randomBytes(6).toString("hex")}`
        )
      : path.join(chooseScratchParent({ snapName }), workName);

  return {
    opts,
    format,
    inputDir,
    // One anchor for every manifest-relative path (see BuildContext.renderDir).
    renderDir: manifestDir,
    outDir,
    workDir,
    target,
    manifestDir,
    manifestPath,
    maxInk: Math.min(
      config.ink.maxTac,
      ...ruleTargets(opts.targets ?? config.targets).map((id) => resolveConfigForTarget({}, manifest, id).ink.maxTac)
    ),
    config,
    gates,
    prevalidatedLayoutWarningKeys: new Set(),
    plugins: null,
  };
}

/**
 * Load every plugin the manifest configures, exactly once for the whole
 * build (#262). Memoized on `ctx.plugins`: the preValidate gate (in
 * {@link runQualityGates}) and {@link renderBook} each call this instead of
 * `loadPluginsWithCss` directly, and only the first caller does real work —
 * the other gets the cached result back, whichever stage happens to run
 * first (a test calling {@link renderBook} directly, without going through
 * `runQualityGates`, gets a fresh load here).
 *
 * Fail-fast (no `onError`): a build/export must never silently omit
 * author-configured formatting (see `loadPlugins`'s doc comment in
 * markdown/plugins.ts on the two failure modes), so a plugin that fails to
 * load aborts the build as soon as quality gates start.
 *
 * Resolves plugin `path:` entries against `ctx.renderDir`, which is by
 * construction identical to `ctx.manifestDir` for the life of one
 * `BuildContext` (see {@link BuildContext.renderDir}'s doc comment and
 * build-runner.output-dir.test.ts's anchor tests) — so hoisting this load
 * ahead of the gates cannot resolve a plugin against a different root than
 * `renderBook` used to, including under an explicit `--manifest` outside
 * `--input`.
 */
export async function loadBuildPlugins(ctx: BuildContext): Promise<LoadedPluginsWithCss> {
  if (ctx.plugins) return ctx.plugins;
  const { config, renderDir } = ctx;
  if (config.extensions.length > 0) {
    // A fresh clone has the manifest's pins but not their downloaded copies:
    // fetch them first (the loader itself stays offline) and fail the build
    // rather than ship a book without its configured formatting. Every build
    // and export (CLI, `preview --format pdf`, the desktop's PDF export)
    // loads its plugins here, so none of them can skip it.
    await restoreForCommand(ctx.inputDir, { manifestPath: ctx.opts.manifestPath, failFast: true });
    log.info(`Loading ${config.extensions.length} plugin(s)...`);
  }
  const loaded = await loadPluginsWithCss(config.extensions, renderDir);
  if (loaded.plugins && loaded.plugins.length > 0) {
    log.success(`Loaded ${loaded.plugins.length} plugin(s)`);
  }
  ctx.plugins = loaded;
  return loaded;
}

/**
 * Stage 2 — run pre-build validation, the build's only quality gate (#272 —
 * one CSS gate, not two). The CSS print-safety check lives ONLY as
 * `source.stylelint`, run by `executeAndReport` below like every other
 * pre-build check; `gates.skipStylelint` (`--skip-lint`) disables just that
 * one check for this run,
 * via the `skipStylelint` arg threaded into `executeValidation`
 * (validation-exec.ts), rather than skipping this whole gate. Skipped
 * entirely when `preValidate` is off (`--format html` or `--skip-pre-validate`)
 * — a failing gate throws a BuildError
 * with the pre-build validation exit code (1).
 *
 * When the gate is on, plugins are loaded ONCE here via
 * {@link loadBuildPlugins} and the resulting `pluginStylePaths` are handed to
 * `executeAndReport` (validation-exec.ts) so it does not load plugins itself
 * (#262) — `renderBook` then reuses the same memoized result for its own
 * render-time needs (`plugins`/`pluginStyles`). Skipped entirely when the gate
 * is off (e.g. `--format html` or `--skip-pre-validate`): in that case
 * nothing here needs plugins, and `renderBook` remains the sole, first
 * loader — this function changes NOTHING about that case.
 */
async function runQualityGates(ctx: BuildContext): Promise<void> {
  const { gates, renderDir, manifestPath } = ctx;

  const pluginStylePaths = gates.preValidate
    ? (await loadBuildPlugins(ctx)).pluginStylePaths
    : undefined;

  if (gates.preValidate) {
    log.info("Pre-build validation");
    const result = await executeAndReport(
      {
        input: renderDir,
        phase: "pre-build",
        manifest: manifestPath,
        pluginStylePaths,
        skipStylelint: gates.skipStylelint,
      },
      "text"
    );
    // Every layout warning validation handled, reported or dropped by the
    // book's policy (`checks:`, a gp-check-disable comment): the render
    // below does not print it again.
    const { results, suppressed } = result.execution.report;
    for (const finding of [...results, ...suppressed]) {
      if (
        finding.checkId === "source.markdown.layout-markers" &&
        finding.file &&
        finding.code !== "inspect-failed"
      ) {
        ctx.prevalidatedLayoutWarningKeys.add(
          layoutWarningKey(finding.file, finding.line, finding.message),
        );
      }
    }
    if (!result.ok) {
      throw new BuildError("Pre-build validation failed", 1, { code: "SOURCE_PROBLEMS" });
    }
  }
}

/**
 * Stage 3 — load configured plugins, render the markdown chapters to
 * `outDir/book.html`, and copy user asset directories. Returns the path to the
 * rendered book.html both output strategies then paginate. This is the shared
 * pre-format work; the per-format tails live in the strategies.
 *
 * Gutterpress's marker parser computes typed, line-numbered author-mistake
 * warnings (`env.layoutWarnings`). `renderChaptersToFile`'s
 * `onChapterWarnings` threads them back out here so a final artifact never
 * omits a marker mistake without at least telling the author about it in the
 * build log. Exported (not just for the pipeline) so this stage is
 * unit-testable without driving the full `runBuild` pagination/PDF machinery.
 */
export async function renderBook(ctx: BuildContext): Promise<string> {
  const { config, gates, renderDir, workDir, opts, format } = ctx;

  if (config.chapters && config.chapters.length > 0) {
    log.info(`Using specified files (${config.chapters.length} total)`);
  } else {
    log.info("Using all .md files in alphabetical order");
  }

  // #262: reuses runQualityGates' load when a gate already ran one for this
  // same ctx (the common case — see loadBuildPlugins' doc comment); loads
  // fresh, fail-fast, otherwise (both gates off, or a caller that renders
  // without going through runQualityGates at all, e.g. a unit test).
  const { plugins, pluginStyles } = await loadBuildPlugins(ctx);

  // The render reports every asset the book actually references: image `src`
  // values (markdown tokens + raw HTML) and any CSS image too large to inline.
  // That report IS the copy plan — there is no separate author-maintained list
  // that could drift from it, which is what made assets silently go missing.
  const imageRefs: string[] = [];
  const cssAssets: AssetCopy[] = [];

  const htmlFile = await renderChaptersToFile(renderDir, workDir, {
    title: config.title,
    language: config.language,
    print: config.print,
    printArea: { ...config.page, preset: config.preset, spec: config.spec },
    styles: config.styles,
    files: config.chapters,
    plugins,
    pluginStyles,
    // Prevalidation may have reported these exact parser findings through
    // source.markdown.layout-markers. Suppress only an exact match: a disabled,
    // failed, or skipped check leaves this set empty and the final render still
    // tells the author about every legitimate marker mistake.
    onChapterWarnings: (file, warnings) => {
      for (const w of warnings) {
        const key = layoutWarningKey(path.resolve(renderDir, file), w.line, w.message);
        if (!ctx.prevalidatedLayoutWarningKeys.has(key)) {
          log.warn(`  ${file}, line ${w.line}: ${w.message}`);
        }
      }
    },
    onImageRefs: (refs) => imageRefs.push(...refs),
    onCssAssets: (copies) => cssAssets.push(...copies),
    onStyleWarnings: (warnings) => {
      for (const w of warnings) log.warn(`  ${w}`);
    },
  });
  log.success(`Wrote ${htmlFile}`);
  throwIfCanceled(opts.signal);

  const { missing } = await stageBookAssets({
    renderDir,
    outDir: workDir,
    htmlFile,
    imageRefs,
    cssAssets,
    // HTML output keeps every href: its images ship beside book.html and the
    // documented publishing pattern links a sibling file the build never
    // copies (`[Download PDF](x.pdf){.download}`). A PDF can open no relative
    // target at all, so print drops them — see dropRelativeLinkHrefs (#263).
    dropRelativeLinks: format !== "html",
    onPlan: ({ unresolved, copyCount }) => {
      if (unresolved.length > 0) {
        throw new BuildError(
          `Cannot resolve ${unresolved.length} image reference(s):\n` +
            unresolved.map((e) => `  - ${e}`).join("\n"),
          1
        );
      }
      if (copyCount > 0) log.info(`Copying ${copyCount} referenced asset(s)`);
    },
  });
  if (missing.length > 0) {
    log.warn(
      `${missing.length} referenced image(s) do not exist — a magenta placeholder ` +
        `was substituted so the build could finish. Each one is a visible hole ` +
        `in the PDF:`
    );
    for (const m of missing) log.warn(`  missing: ${m}`);
  }

  return htmlFile;
}

/**
 * Resolve the effective ICC profile for a PDF/X build (extracted from the pdfx
 * branch so it is unit-testable in isolation). Relative paths are tried against
 * the manifest dir first, then cwd. As a convenience the unspecified default
 * profile (`CGATS21_CRPC1.icc`, no explicit `--icc`) falls back to the embedded
 * copy shipped in the binary. Throws BuildError(exitCode 2) if nothing resolves.
 */
export async function resolveIccProfile(
  icc: string,
  manifestDir: string,
  explicitIccPath: string | undefined
): Promise<string> {
  const iccCandidates = path.isAbsolute(icc)
    ? [icc]
    : [path.resolve(manifestDir, icc), path.resolve(icc)];
  let effectiveIccPath =
    iccCandidates.find((candidate) => fs.existsSync(candidate)) ?? null;

  if (
    !effectiveIccPath &&
    !explicitIccPath &&
    path.basename(icc) === "CGATS21_CRPC1.icc"
  ) {
    effectiveIccPath = await getAssetPath("profiles/CGATS21_CRPC1.icc");
  }

  if (!effectiveIccPath) {
    throw new BuildError(
      `Missing ICC profile at ${icc}. Place the ICC profile or specify --icc <path>`,
      2
    );
  }

  return effectiveIccPath;
}

/**
 * The shared build tail every output strategy ends with: write the build
 * fingerprint and log `Wrote:` + the fingerprint path. `wroteMessage` and the
 * fingerprint/paths differ per format, so they are passed in.
 *
 * Does NOT close the browser: this is a success-only path, so closing here
 * would leak the pre-launched Chromium whenever a quality gate or render step
 * threw first. The close is a single try/finally around the whole pipeline
 * in {@link runBuild} so it runs on every exit.
 */
async function finalizeBuild(
  ctx: BuildContext,
  fingerprint: BuildFingerprintInput,
  wroteMessage: string,
  paths: { htmlPath: string; pdfPath: string | null },
  artifactName: string | null = null,
  diagnostics: BuildDiagnostic[] = []
): Promise<BuildRunnerResult> {
  const workFingerprint = await writeBuildFingerprint({
    ...fingerprint,
    // The FILE goes into the work dir so the atomic publish carries it along;
    // the value RECORDED stays the destination the author can actually open
    // (`fingerprint.outputDir`, set by each output strategy).
    outputDir: ctx.workDir,
    recordedOutputDir: fingerprint.outputDir,
  });
  await publishBuild(ctx, artifactName);

  // book.html + fingerprint are delivered everywhere except: a `file` target
  // (`--out x.pdf`), which delivers ONE artifact; and a `directory` target for
  // pdf/pdfx, which delivers only its own PDF into the shared folder — never
  // book.html/index.html/assets, and never a fingerprint that could shadow an
  // html build's own (#270, #271; see PublishTarget's `directory` case). In
  // both non-delivering cases the fingerprint and book.html stay in the work
  // dir and are removed with it, so they are reported as absent rather than
  // as paths the caller cannot open.
  const delivered =
    ctx.target.kind === "project" ||
    (ctx.target.kind === "directory" && ctx.format === "html");
  const fingerprintPath = delivered
    ? path.join(ctx.outDir, path.basename(workFingerprint))
    : null;

  log.success(wroteMessage);
  if (fingerprintPath) log.info(`Fingerprint: ${fingerprintPath}`);
  return {
    outDir: ctx.outDir,
    htmlPath: delivered
      ? path.join(ctx.outDir, path.relative(ctx.workDir, paths.htmlPath))
      : null,
    pdfPath: paths.pdfPath,
    fingerprintPath,
    diagnostics,
  };
}

/**
 * Publish a completed work dir into a `--out <dir>` target: the pure copy
 * decision behind {@link PublishTarget}'s `directory` case, pulled out of
 * {@link publishBuild} so it is unit-testable without a full
 * {@link BuildContext}.
 *
 * `html` delivers the whole bundle (book.html + viewer, index.html, assets,
 * fingerprint) — files are added, never removed. `pdf`/`pdfx` delivers ONLY
 * its own PDF: its staged `book.html` has no viewer script
 * (`HtmlOutput.finish` never runs for these formats) and, since #263, no
 * relative hrefs either, so copying the whole work dir would silently
 * clobber an html build's published book.html/index.html/assets in the same
 * `--out` directory (#270, #271).
 */
export async function publishToDirectory(
  workDir: string,
  targetDir: string,
  format: BuildFormat,
  artifactName: string | null
): Promise<void> {
  await fsp.mkdir(targetDir, { recursive: true });
  if (format !== "html") {
    if (!artifactName) throw new BuildError("No artifact to write for this format", 1);
    await fsp.copyFile(
      path.join(workDir, artifactName),
      path.join(targetDir, artifactName)
    );
    return;
  }
  await fsp.cp(workDir, targetDir, { recursive: true, force: true });
}

/**
 * Deliver the completed work dir to its target.
 *
 * `rm` on a destination exists ONLY in the `project` branch, whose path always
 * came from `resolveOutputDir`. Neither caller-supplied variant can reach it,
 * so no `--out` path is deletable by construction rather than by a guard.
 */
async function publishBuild(ctx: BuildContext, artifactName: string | null): Promise<void> {
  const { workDir, target } = ctx;

  if (target.kind === "file") {
    // Exactly one artifact is delivered. Nothing else the build produced —
    // book.html, images/, the fingerprint — goes anywhere near the caller's
    // folder, which is what stops a Save dialog from being sprayed with output.
    if (!artifactName) throw new BuildError("No artifact to write for this format", 1);
    await fsp.mkdir(path.dirname(target.file), { recursive: true });
    await fsp.copyFile(path.join(workDir, artifactName), target.file);
    return;
  }

  if (target.kind === "directory") {
    await publishToDirectory(workDir, target.dir, ctx.format, artifactName);
    return;
  }

  // Our own dist/<slug>/: replaced wholesale, which is what makes stale files
  // vanish with no bookkeeping. Other formats' PDFs are carried across first so
  // building pdf and html accumulates both, and so are the upload packages a
  // publish staged (`publish/<target>/`), which a later build must not delete.
  const carried = [...(await listPdfs(target.dir)), ...(fs.existsSync(path.join(target.dir, "publish")) ? ["publish"] : [])];
  for (const name of carried) {
    if (!fs.existsSync(path.join(workDir, name))) {
      await fsp.rename(path.join(target.dir, name), path.join(workDir, name));
    }
  }
  await fsp.rm(target.dir, { recursive: true, force: true });
  await fsp.mkdir(path.dirname(target.dir), { recursive: true });
  await fsp.rename(workDir, target.dir);
}

/** Top-level `*.pdf` filenames in `dir`; empty when it does not exist. */
async function listPdfs(dir: string): Promise<string[]> {
  try {
    return (await fsp.readdir(dir, { withFileTypes: true }))
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".pdf"))
      .map((e) => e.name);
  } catch {
    return [];
  }
}

/**
 * A per-format output strategy owns the tail of the build: paginate the rendered
 * book.html into the shippable artifact for its format, then finalize (write the
 * fingerprint + close the browser). {@link runBuild} picks one from the format
 * and hands it the resolved context + the rendered book.
 */
interface OutputStrategy {
  /**
   * `browser` is the engine browser `runBuild` launched (or was handed) for
   * this build — present for pdf/pdfx, absent for html, which never paginates
   * at build time.
   */
  finish(
    ctx: BuildContext,
    htmlFile: string,
    browser: EngineBrowser | undefined,
    /** Closes `browser`; safe to call again (runBuild's `finally` always does). */
    closeBrowser: () => Promise<void>
  ): Promise<BuildRunnerResult>;
}

/**
 * `--format html` ships the self-contained `book.html` plus a copy of the
 * native engine's viewer bundle (`shipViewerHtml`) — the browser paginates on
 * load. No headless Chromium at build time.
 */
class HtmlOutput implements OutputStrategy {
  async finish(
    ctx: BuildContext,
    htmlFile: string
  ): Promise<BuildRunnerResult> {
    const { workDir, outDir, inputDir, config, opts } = ctx;

    log.info("Shipping self-contained HTML + viewer bundle (native engine)");
    await shipViewerHtml(htmlFile, workDir);

    // A minimal index.html redirects to book.html so static hosts (Azure SWA,
    // GitHub Pages, etc.) have a default entry point. This is not the desktop
    // chrome — the Electron desktop loads book.html directly by name.
    await fsp.writeFile(
      path.join(workDir, "index.html"),
      `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=book.html"><title>Gutterpress</title></head><body></body></html>\n`,
      "utf-8"
    );
    return finalizeBuild(
      ctx,
      {
        command: "build",
        outputDir: outDir,
        sourceDir: inputDir,
        args: opts.rawArgs,
        pdfx: {
          requestedFlavor: null,
          resolvedFlavor: config.pdfx.flavor,
          iccPath: null,
          stripAnnotations: null,
          blackText: null,
        },
      },
      `Wrote: ${path.join(outDir, BOOK_HTML)}`,
      { htmlPath: htmlFile, pdfPath: null }
    );
  }
}

/**
 * `--format pdf` / `--format pdfx` — stage the rendered book, render it to PDF
 * via the Gutterpress engine's native Chromium pagination, then
 * for pdfx resolve the ICC, optionally strip annotations, and convert to CMYK
 * PDF/X. Runs post-build validation for pdfx, then finalizes.
 * The staging scratch dir is removed in a finally so it never leaks.
 */
class PdfOutput implements OutputStrategy {
  async finish(
    ctx: BuildContext,
    htmlFile: string,
    browser: EngineBrowser | undefined,
    closeBrowser: () => Promise<void>
  ): Promise<BuildRunnerResult> {
    if (!browser) throw new BuildError("PDF build reached the render stage without a browser");
    const { workDir, outDir, inputDir, config, opts, format, manifestDir, manifestPath, gates } = ctx;

    const pdfxMode: PdfxFlavor | undefined =
      format === "pdfx" ? (opts.pdfxFlavor ?? config.pdfx.flavor) : undefined;

    // Artifact name is a convention: `<title-slug>-<format>.pdf`. The format is
    // part of the NAME because the extension cannot distinguish a plain PDF
    // from a PDF/X one — a shared filename would leave only the last one on
    // disk after building both.
    const pdfName = artifactName(config.title, pdfxMode ? "pdfx" : "pdf");
    // ALWAYS built inside the work dir, whatever the destination is; publishing
    // is what decides where it lands. That keeps every format atomic and keeps
    // the "one file only" delivery rule in one place.
    const pdfFile = path.join(workDir, pdfName);
    const reportedPdf =
      ctx.target.kind === "file" ? ctx.target.file : path.join(outDir, pdfName);

    // Scratch dir under the OS temp dir, for PDF/X intermediates only — never
    // for staging assets. Removed in a finally so it cannot leak.
    const stage = await createStageRoot();
    try {
      const rawPdf = pdfxMode
        ? path.join(stage, "raw.pdf")
        : path.resolve(pdfFile);
      await fsp.mkdir(path.dirname(path.resolve(pdfFile)), { recursive: true });
      // The engine gets a direct call on the plain file — no HTTP staging —
      // see engine.ts's module doc for detail.
      log.info("Rendering HTML to PDF via the Gutterpress engine (native Chromium pagination)");
      const { buildNativePdf } = await import("./engine");
      const engineDiagnostics = await cancelable(
        buildNativePdf(
          htmlFile,
          rawPdf,
          {
            title: config.title,
            author: config.authors.length > 0 ? config.authors.join(", ") : undefined,
            signature: config.print.signature,
            lastPage: lastPageMode(config.print),
            allowShrink: opts.allowShrink,
          },
          browser
        ),
        opts.signal
      );
      for (const d of engineDiagnostics) log.warn(d.message);
      // The PDF is made. Chromium holds hundreds of MB the PDF/X conversion
      // and validation below do not need, so give them back now.
      await closeBrowser();
      throwIfCanceled(opts.signal);

      // The plain PDF from this same render, before any PDF/X step rewrites
      // the raw file.
      let plainPdfPath: string | undefined;
      if (pdfxMode && opts.withPlainPdf) {
        if (ctx.target.kind !== "project") {
          throw new BuildError("withPlainPdf builds into the book's own output folder only", 1);
        }
        const plainName = artifactName(config.title, "pdf");
        await fsp.copyFile(rawPdf, path.join(workDir, plainName));
        plainPdfPath = path.join(outDir, plainName);
      }

      let effectiveIccPath: string | null = null;
      let shouldStripAnnotations: boolean | null = null;

      if (pdfxMode) {
        const icc = opts.iccPath ?? config.pdfx.icc;
        effectiveIccPath = await resolveIccProfile(icc, manifestDir, opts.iccPath);

        // The raw PDF is read once and parsed once; both detectors below share
        // the parse, and the bytes are released before Ghostscript runs.
        let rawBytes: Buffer | undefined = await fsp.readFile(rawPdf);
        let scanDoc = (await loadScanDoc(rawBytes)) ?? undefined;
        // B.10: PDF/X-1a and PDF/X-3 are built at PDF 1.3 compatibility,
        // which cannot represent live transparency at all — an alpha-channel
        // image OR a CSS `opacity`/`mix-blend-mode` rule forces Ghostscript
        // to flatten whatever page it's on into a single raster (fonts and
        // searchable text lost on that page). This is not fixable without
        // changing PDF/X conformance (PDF/X-1a and PDF/X-3 are both
        // PDF-1.3-based by spec, not a Gutterpress default), so warn
        // precisely rather than let the author discover a fontless page
        // after the fact. `pdfx.transparency: preserve-text` (#385) is the
        // opt-in alternative: flatten the artwork ourselves and keep the text
        // live, on the pages where that is faithful. Runs before annotation
        // stripping and the black-text rewrite so both see the merged pages.
        const transparent = await transparentPages(rawBytes, scanDoc);

        // #386: Ghostscript 10.x cannot convert the PostScript-function
        // shadings Chromium emits for repeating-*-gradient() and
        // conic-gradient() as vectors; it logs "error in pattern" and paints
        // nothing. A page Ghostscript flattens whole (it has transparency, and
        // is never split below) keeps the gradient in its page image instead,
        // at the cost of that page's live text. Checked on the raw PDF, before
        // the flatten below redraws any page.
        const blankGradientPages = await findPostScriptShadingPages(rawBytes, scanDoc);
        scanDoc = undefined;
        const flattenedGradientPages = blankGradientPages.filter((n) => transparent.includes(n));
        const vectorGradientPages = blankGradientPages.filter((n) => !transparent.includes(n));
        const GRADIENT_FIX =
          "Replace it with a plain linear-gradient() or radial-gradient(), or a small tiled image. " +
          "For 0deg/90deg stripes, `linear-gradient(90deg, #b33 0 6px, #c8c5bf 6px 10px)` with " +
          "`background-size: 10px 100%` converts correctly.";
        const pageList = (pages: number[]) => `Page${pages.length === 1 ? "" : "s"} ${pages.join(", ")}`;
        if (vectorGradientPages.length > 0) {
          log.warn(
            `${pageList(vectorGradientPages)}: a repeating-*-gradient() or conic-gradient() ` +
              "can print blank or distorted — " +
              `Ghostscript has been seen to paint nothing, or irregular stripes, for it when converting to PDF/X; ` +
              `check the page visually. ${GRADIENT_FIX}`
          );
        }
        // Under preserve-text these pages are reported with the fallback pages
        // below (or have no text to lose), so only the default mode says it here.
        if (flattenedGradientPages.length > 0 && config.pdfx.transparency !== "preserve-text") {
          log.warn(
            `${pageList(flattenedGradientPages)}: a repeating-*-gradient() or conic-gradient() ` +
              "is painted only as part of " +
              "the one raster image Ghostscript makes of the whole page, so the page loses its embedded fonts " +
              `and searchable text. Check the page visually. ${GRADIENT_FIX}`
          );
        }

        const flattenPages = config.pdfx.flattenPages;
        const preserveText = transparent.length > 0 && config.pdfx.transparency === "preserve-text";
        const { unsplittableTextReasons } = await import("./pdf-inspect");
        // Like the other checks here, a PDF the scanner cannot read must not
        // fail the build: every page then keeps the default whole-page result.
        const reasons = preserveText
          ? await unsplittableTextReasons(rawBytes!, transparent).catch((err: unknown) => {
              log.warn(
                "pdfx.transparency: preserve-text could not inspect this PDF's text " +
                  `(${err instanceof Error ? err.message : String(err)}), so every page that uses ` +
                  "transparency is flattened whole, as with flatten-page."
              );
              return null;
            })
          : null;
        rawBytes = undefined; // released before any Ghostscript run below
        if (reasons) {
          const plan = planTransparentPages(transparent, reasons, flattenPages, blankGradientPages);
          await flattenTransparentPages(rawPdf, plan.split, stage, config.pdfx.rasterDpi, opts.signal);
          reportTransparentPlan(plan, pdfxMode, config.pdfx.rasterDpi ?? 300, pageList);
        }
        const unused = flattenPages.filter((n) => !transparent.includes(n));
        if (flattenPages.length > 0 && config.pdfx.transparency !== "preserve-text") {
          log.warn("pdfx.flattenPages has no effect without pdfx.transparency: preserve-text.");
        } else if (unused.length > 0) {
          log.warn(
            `pdfx.flattenPages lists ${pageList(unused).toLowerCase()}, which ` +
              `${unused.length === 1 ? "has" : "have"} no transparency (or do not exist): nothing to flatten there.`
          );
        }
        if (transparent.length > 0 && config.pdfx.transparency !== "preserve-text") {
          log.warn(
            "This book uses transparency — an image with an alpha channel, or a CSS " +
              "rule like `opacity` or `mix-blend-mode`. " +
              `PDF/${pdfxMode === "x1a" ? "X-1a" : "X-3"} has no way to represent that ` +
              "(both are based on PDF 1.3, which predates PDF transparency), so " +
              "Ghostscript will flatten every page that uses it into a single raster " +
              "image — that page loses its embedded fonts and searchable text in the " +
              "PDF/X output. To keep vector text, remove the `opacity`/blend rule and " +
              "flatten any alpha-channel image against its intended background before " +
              "including it (export it with no alpha channel), or build --format pdf " +
              "instead of pdfx if this book doesn't need print-ready CMYK. " +
              "Or set `pdfx.transparency: preserve-text` to keep the text live on the " +
              "pages where that is possible. `pdfx.rasterDpi` sets the resolution of " +
              "those page images (default 720)."
          );
        }

        const shouldStrip = opts.stripAnnotations ?? config.pdfx.stripAnnotations;
        shouldStripAnnotations = shouldStrip;
        if (shouldStrip) {
          log.info("Stripping annotations for PDF/X compliance");
          await stripAnnotations(rawPdf, stage, opts.signal);
        }

        if (config.pdfx.blackText === "k-only" || config.pdfx.blackText === "k-only-neutral") {
          const neutral = config.pdfx.blackText === "k-only-neutral";
          log.info(`Rewriting ${neutral ? "grey" : "near-black"} text to K-only gray`);
          await fsp.writeFile(rawPdf, await blackTextToGray(await fsp.readFile(rawPdf), neutral));
        }

        log.info(`Converting to CMYK PDF/X (${pdfxMode})`);
        opts.onStep?.("converting");
        await convertToPdfxCmyk(rawPdf, path.resolve(pdfFile), {
          iccPath: effectiveIccPath,
          pdfx: pdfxMode,
          title: config.title,
          stagingDir: stage,
          rasterDpi: config.pdfx.rasterDpi,
          signal: opts.signal,
        });
        if (config.pdfx.images === "jpeg") {
          log.info("Saving pictures as JPEG");
          await jpegPdfxImages(path.resolve(pdfFile), {
            maxInk: ctx.maxInk,
            stagingDir: stage,
            signal: opts.signal,
          });
        }
        await addPdfxXmp(path.resolve(pdfFile), pdfxMode);
      }


      // Post-build validation (pdfx only), against the manifest this build
      // loaded (#496).
      if (gates.postValidate) {
        log.info("Post-build validation");
        const result = await executeAndReport(
          {
            pdf: pdfFile,
            phase: "post-build",
            manifest: manifestPath,
          },
          "text"
        );
        if (!result.ok) {
          throw new BuildError("Post-build validation failed", 1);
        }
      }

      // A canceled build's abandoned pipeline must not publish anything.
      throwIfCanceled(opts.signal);
      const result = await finalizeBuild(
        ctx,
        {
          command: "build",
          outputDir: outDir,
          sourceDir: inputDir,
          args: opts.rawArgs,
          pdfx: {
            requestedFlavor: pdfxMode ?? null,
            resolvedFlavor: config.pdfx.flavor,
            iccPath: effectiveIccPath,
            stripAnnotations: shouldStripAnnotations,
            blackText: pdfxMode ? config.pdfx.blackText : null,
            transparency: pdfxMode ? config.pdfx.transparency : null,
            flattenPages: pdfxMode ? config.pdfx.flattenPages : null,
            rasterDpi: pdfxMode ? (config.pdfx.rasterDpi ?? null) : null,
            images: pdfxMode ? config.pdfx.images : null,
          },
        },
        `Wrote: ${reportedPdf}`,
        { htmlPath: htmlFile, pdfPath: reportedPdf },
        pdfName,
        engineDiagnostics
      );
      return plainPdfPath ? { ...result, plainPdfPath } : result;
    } finally {
      await fsp.rm(stage, { recursive: true, force: true });
    }
  }
}

/**
 * Orchestrate a build: resolve the context, mkdir the output, preflight tools
 * (non-html), start the engine browser when this build will render in
 * Chromium, run the quality gates, render the book, then hand off to the
 * per-format output strategy for rendering + finalize. The heavy lifting
 * lives in the named stages + strategies above (plus ./build-preflight and
 * ./build-staging); this reads as the pipeline it is.
 *
 * The browser is this function's to own: there is ONE launcher
 * (`engine/shared/cdp.ts`'s `launchChromium`, or the host's injected
 * `engineBrowser` factory in its place), it is started un-awaited so the
 * ~1–2s Chromium cold start overlaps validation + markdown render, it
 * is awaited right before rendering (so a missing or too-old Chromium fails
 * there, with the launcher's own message, rather than deep inside the engine),
 * and it is closed in a `finally` that runs on every exit, so a pre-launched
 * Chromium never leaks when a quality gate or the render itself throws.
 */
export async function runBuild(
  opts: BuildRunnerOptions
): Promise<BuildRunnerResult> {
  // A book part-way through a revision switch holds files from two revisions;
  // building it could produce a PDF that looks fine (#507). Covers the `build`
  // command, the desktop export and `preview --format pdf`; the HTML preview
  // server does not build through here and is not guarded. The desktop export
  // (which injects `engineBrowser`) first tries the repair, in the same process
  // as the app's own repair lock. A plain CLI run never repairs: the repo lock
  // is in-process only, so it could not keep a running app from being rolled
  // back underneath it. It refuses, with the saved copy named.
  const sp = await import("./source-provider.ts");
  if (opts.engineBrowser) await sp.repairInterruptedSwitch(opts.inputDir).catch(() => undefined);
  const unfinished = await sp.unfinishedSwitchMessage(opts.inputDir, { cli: !opts.engineBrowser });
  if (unfinished) {
    const err = new UsageError(unfinished);
    (err as UsageError & { code?: string }).code = "UNFINISHED_SWITCH";
    throw err;
  }

  throwIfCanceled(opts.signal);

  const ctx = await resolveBuildContext(opts);

  log.info(`Build (${ctx.format}): ${ctx.inputDir} -> ${ctx.outDir}`);

  // A snap browser reads only non-hidden files under the home directory. The
  // scratch dir is chosen to be readable; if it still is not (our own `dist/`
  // beside a book outside home), say so rather than print an unstyled book.
  const snapWarning = snapUnreadableWarning(
    ctx.workDir,
    opts.engineBrowser ? undefined : await snapBrowserName(ctx.format)
  );
  if (snapWarning) log.warn(snapWarning);

  // Pre-flight tool check.
  //
  // Without this we'd discover missing tools deep in the pipeline (30-90s in
  // for a real book) when ENOENT bubbles up from a child_process spawn. A 50ms
  // probe at the top gives an actionable error immediately. With an injected
  // `engineBrowser` (the desktop's Electron path) no external Chromium is
  // needed and `preflightBuildTools` skips that check, but the ghostscript/
  // qpdf checks for pdfx still apply, so this call stays unconditional.
  if (ctx.format !== "html") {
    await preflightBuildTools(ctx.format, opts, ctx.config);
  }
  throwIfCanceled(opts.signal);

  // Start the engine browser NOW, un-awaited, so the ~1–2s Chromium cold start
  // overlaps lint + validation + markdown render + asset staging below instead
  // of sitting on the critical path at render time. Only for a build that
  // paginates at build time (pdf/pdfx) — HTML builds never touch Chromium; the
  // native viewer bundle paginates in the reader's browser. `launchChromium`
  // is loaded lazily (CLAUDE.md §2) so `gutterpress --help` and html builds
  // never pay for the engine's CDP client.
  const launch =
    opts.engineBrowser ??
    (async () => (await import("../engine/shared/cdp.ts")).launchChromium());
  const browserPromise = ctx.format === "html" ? null : launch();
  // The real await is below; this only keeps an early launch failure from
  // surfacing as an unhandled rejection while the gates are still running.
  browserPromise?.catch(() => {});
  // Closed once, whoever asks first: the PDF output closes it as soon as the
  // PDF exists, the `finally` below closes it on every other exit. A second
  // `Browser.close` would wait on a process that has already exited.
  let closing: Promise<void> | undefined;
  const closeBrowser = (): Promise<void> =>
    (closing ??= browserPromise ? browserPromise.then((b) => b.close(), () => {}) : Promise.resolve());

  try {
    // Created INSIDE the try so the finally below always reclaims it. Creating
    // it earlier leaked a `.slug-build-*` directory on every build whose
    // preflight threw — e.g. every attempt with Ghostscript missing.
    await fsp.mkdir(ctx.workDir, { recursive: true });

    await runQualityGates(ctx);
    throwIfCanceled(opts.signal);

    // Await the browser BEFORE rendering: a missing or too-old Chromium fails
    // here, with the launcher's own install/override message, rather than
    // after the markdown render has already run. Not awaited inside
    // preflightBuildTools (which runs before the gates) because that would
    // put the cold start back on the critical path; here, the common failure
    // case (a quality gate throwing) never pays for it, and by the time the
    // gates finish the launch has usually already completed.
    let browser: EngineBrowser | undefined;
    if (browserPromise) {
      try {
        browser = await browserPromise;
      } catch (err) {
        throw new BuildError(
          `Could not launch a Chromium browser for the PDF build: ` +
            `${err instanceof Error ? err.message : String(err)}`,
          2
        );
      }
    }
    throwIfCanceled(opts.signal);

    const htmlFile = await renderBook(ctx);
    throwIfCanceled(opts.signal);

    const strategy: OutputStrategy =
      ctx.format === "html" ? new HtmlOutput() : new PdfOutput();
    return await strategy.finish(ctx, htmlFile, browser, closeBrowser);
  } catch (err) {
    // Whatever stopped the build after the abort (a killed Ghostscript, a
    // closed browser) is the cancel, not a failure of its own.
    if (opts.signal?.aborted) throw canceledError();
    throw err;
  } finally {
    // Close whatever the launch produced, even if this build threw before
    // awaiting it (the launch may still be in flight when a gate fails).
    await closeBrowser();
    // A failed build must leave the previous output untouched — the work dir is
    // the only thing it ever wrote to, so removing it is the whole rollback.
    await fsp.rm(ctx.workDir, { recursive: true, force: true });
  }
}

function canceledError(): BuildError {
  return new BuildError("The build was canceled", EXIT_CODES.CANCELED, { code: "CANCELED" });
}

/**
 * Cancel is checked at stage boundaries, never inside one: every stage runs to
 * its end, so every `finally` runs before `runBuild` settles and nothing keeps
 * writing after the work dir is gone. Once publishing the output has begun it
 * finishes (the previous output is only replaced by a complete one).
 */
function throwIfCanceled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw canceledError();
}

/**
 * The one stage that cannot be left to finish: the render is a single Chromium
 * call, minutes long on a big book, and with the browser closed it never
 * returns. Cancel rejects at once; the abandoned call dies with its browser.
 */
function cancelable<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const canceled = () => reject(canceledError());
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", canceled));
    if (signal.aborted) canceled();
    else signal.addEventListener("abort", canceled, { once: true });
  });
}

/** One line per fallback cause, each with the change that fixes it: the causes need different author changes. */
const FALLBACK_CAUSE: Record<FallbackCause, string> = {
  listed: "listed in pdfx.flattenPages",
  "text-transparency":
    "text drawn with transparency or blending (opacity, mix-blend-mode, a soft mask, " +
    "a translucent text-shadow); keep that text opaque",
  "type3-font":
    "text in a Type 3 font: for a synthetic bold (a weight the font has no face for), use a face " +
    "with that weight or set the font's own weight; for -webkit-text-stroke, remove the stroke " +
    "or accept this fallback",
  "text-pattern-or-clip":
    'text filled with a pattern or used as a clip (SVG fill="url(#…)", gradient text, background-clip: text)',
  gradient: "a repeating or conic gradient; use a linear or radial gradient, or a small tiled image",
};

/**
 * The `preserve-text` benefit report: pages that kept live text, pages that
 * show no text, and text pages flattened whole with their cause.
 */
function reportTransparentPlan(
  { split, artOnly, kept }: ReturnType<typeof planTransparentPages>,
  pdfxMode: "x1a" | "x3",
  dpi: number,
  pageList: (pages: number[]) => string
): void {
  const one = (pages: number[], singular: string, plural: string) => (pages.length === 1 ? singular : plural);
  if (split.length > 0) {
    log.warn(
      `${pageList(split)} ${one(split, "uses", "use")} transparency, which ` +
        `PDF/${pdfxMode === "x1a" ? "X-1a" : "X-3"} (PDF 1.3) cannot represent. ` +
        `Each was flattened to a ${dpi} DPI picture with its text kept live on top ` +
        "(pdfx.transparency: preserve-text), so fonts and searchable text survive. " +
        "On those pages, rules, backgrounds and shapes are raster, and text always " +
        "sits above the artwork: text another element covers shows through. " +
        "List a page in pdfx.flattenPages to flatten it whole instead."
    );
  }
  if (artOnly.length > 0) {
    log.info(
      `${pageList(artOnly)} ${one(artOnly, "uses", "use")} transparency but ` +
        `${one(artOnly, "shows", "show")} no text, so there is no text to keep: Ghostscript flattens ` +
        `${one(artOnly, "it", "each")} whole (resolution: pdfx.rasterDpi).`
    );
  }
  if (kept.size > 0) {
    const pages = [...kept.keys()];
    const byCause = new Map<FallbackCause, number[]>();
    for (const [n, cause] of kept) byCause.set(cause, [...(byCause.get(cause) ?? []), n]);
    const lines = [...byCause].map(
      ([cause, ns]) => `  - ${one(ns, "page", "pages")} ${ns.join(", ")}: ${FALLBACK_CAUSE[cause]}`
    );
    log.warn(
      `${pageList(pages)} could not keep ${one(pages, "its", "their")} text live; Ghostscript will ` +
        `flatten ${one(pages, "that page", "each of those pages")} into one raster image, losing its ` +
        "embedded fonts and searchable text. Each page lists the first cause found; " +
        "fixing it can reveal another:\n" +
        lines.join("\n")
    );
  }
  if (split.length === 0 && [...kept.values()].some((cause) => cause !== "listed")) {
    log.warn(
      "pdfx.transparency: preserve-text kept no page's text live in this book: " +
        "every page with transparency and text falls back (see above)."
    );
  }
}
