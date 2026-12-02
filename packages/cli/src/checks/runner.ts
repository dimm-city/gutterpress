import type {
  CheckCategory,
  CheckContext,
  CheckPhase,
  CheckResult,
} from "./types";
// Self-populate the check registry no matter who reaches runChecks first.
import "./register-builtins";
import { selectChecks } from "./policy";
// Static import is free here: register-builtins above already pulls pdf-inspect
// (and its eager unpdf import) via the pdf check modules.
import { retainPdfCache } from "../lib/pdf-inspect";
import type { ResolvedConfig } from "../schema/manifest.types";
import { readFile } from "node:fs/promises";
import { skippedInMarkdown } from "../lib/lint-rules";

export interface RunnerOptions {
  category?: CheckCategory[];
  phase?: CheckPhase;
  only?: string[];
  skip?: string[];
  /** Check IDs to skip due to missing tools (set by tool-check) */
  skipMissingTools?: string[];
}

export interface RunnerReport {
  results: CheckResult[];
  /** Findings the book's policy dropped: a `checks:` level `off` for their code, or a `gp-check-disable` comment. */
  suppressed: CheckResult[];
  errors: CheckResult[];
  warnings: CheckResult[];
  infos: CheckResult[];
  passed: string[];
  summary: {
    total: number;
    errors: number;
    warnings: number;
    infos: number;
    passed: number;
  };
}

type SkipTest = (line: number, ids: readonly string[]) => boolean;

/**
 * Apply the book's policy to one check's findings, as configured, never as a
 * check decides: a `checks:` level for the check id, then one for the
 * finding's code (more specific, so it wins; `off` drops the finding), and a
 * `gp-check-disable` comment in a markdown file (lint-rules.ts), which
 * skips findings on its lines. Dropped findings are returned too, so a caller
 * that also hears about them elsewhere (the build log) knows they were
 * handled. `skips` caches each file's comments for the run.
 */
async function applyPolicy(
  results: CheckResult[],
  ctx: CheckContext,
  skips: Map<string, Promise<SkipTest>>
): Promise<{ kept: CheckResult[]; suppressed: CheckResult[] }> {
  const kept: CheckResult[] = [];
  const suppressed: CheckResult[] = [];
  const markdown = new Set(ctx.markdownFiles ?? []);
  for (const r of results) {
    const checkLevel = ctx.config.checks[r.checkId];
    const codeLevel = r.code ? ctx.config.checks[r.code] : undefined;
    if (codeLevel === "off") {
      suppressed.push(r);
      continue;
    }
    if (r.file && r.line && markdown.has(r.file)) {
      let skipped = skips.get(r.file);
      if (!skipped) {
        skipped = readFile(r.file, "utf8").then(skippedInMarkdown, (): SkipTest => () => false);
        skips.set(r.file, skipped);
      }
      if ((await skipped)(r.line, r.code ? [r.checkId, r.code] : [r.checkId])) {
        suppressed.push(r);
        continue;
      }
    }
    for (const level of [checkLevel, codeLevel]) {
      if (level && level !== "on" && level !== "off") r.severity = level;
    }
    kept.push(r);
  }
  return { kept, suppressed };
}

export async function runChecks(
  ctx: CheckContext,
  opts: RunnerOptions = {}
): Promise<RunnerReport> {
  // Resolve only/skip selectors + drop manifest-disabled checks via the shared
  // selector (the same sequence tool probing uses, so the two can't drift).
  // Mistyped selectors surface as errors below rather than silently resolving
  // to nothing and reporting a false "PASSED".
  const { checks: selected, unmatched: unmatchedSelectors } = selectChecks(opts, ctx.config);
  let checks = selected;

  // Filter out checks skipped due to missing tools
  if (opts.skipMissingTools && opts.skipMissingTools.length > 0) {
    const toolSkipSet = new Set(opts.skipMissingTools);
    checks = checks.filter((c) => !toolSkipSet.has(c.id));
  }

  const allResults: CheckResult[] = [];
  const passed: string[] = [];

  // Surface mistyped selectors as errors so a run that matched nothing can
  // never be reported as a silent green.
  for (const selector of unmatchedSelectors) {
    allResults.push({
      checkId: "selector.unmatched",
      severity: "error",
      message: `Unknown check selector "${selector}" matched no registered checks.`,
    });
  }

  // Retain the shared parsed-PDF cache for this run's duration. runChecks is
  // a public lib export served by a long-lived host (the desktop), where runs
  // CAN overlap (a Problems-panel lint run + a publish preflight) — an
  // unconditional clear here would destroy documents a concurrent run is
  // mid-read on, making its checks throw "Transport destroyed" on a valid
  // PDF. release() clears only when the LAST active run finishes; for a lone
  // run that is still this run's end — the natural boundary the pdf-inspect
  // docblock prescribes, without which a long-lived host retains
  // DOC_CACHE_MAX parsed documents indefinitely.
  const suppressed: CheckResult[] = [];
  const skips = new Map<string, Promise<SkipTest>>();
  const release = retainPdfCache();
  try {
    for (const check of checks) {
      try {
        // printsafe/* rule levels are applied inside checkCss, which owns those ids.
        const { kept: results, suppressed: dropped } = await applyPolicy(await check.run(ctx), ctx, skips);
        suppressed.push(...dropped);

        if (results.length === 0) {
          passed.push(check.id);
        } else {
          allResults.push(...results);
        }
      } catch (err) {
        allResults.push({
          checkId: check.id,
          severity: "error",
          message: `Check "${check.id}" threw: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }
  } finally {
    release();
  }

  const errors = allResults.filter((r) => r.severity === "error");
  const warnings = allResults.filter((r) => r.severity === "warning");
  const infos = allResults.filter((r) => r.severity === "info");

  return {
    results: allResults,
    suppressed,
    errors,
    warnings,
    infos,
    passed,
    summary: {
      total: checks.length,
      errors: errors.length,
      warnings: warnings.length,
      infos: infos.length,
      passed: passed.length,
    },
  };
}
