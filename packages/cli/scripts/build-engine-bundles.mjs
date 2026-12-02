#!/usr/bin/env bun
// ──────────────────────────────────────────────────────────────────────────
// Prebuild the Gutterpress engine's two browser-side bundles:
//   src/assets/engine/gutterpress-viewer.js  (viewer — src/engine/viewer/global.ts)
//   src/assets/engine/gutterpress-agent.js   (compiler agent — src/engine/compiler/agent.ts)
//
// This is the ONE place `Bun.build` is invoked for the engine. Root CLAUDE.md
// §1 bans importing a bundler at runtime inside `packages/cli/src/` — the
// compiled `bun build --compile` binary cannot carry a live bundler. So the
// bundles are produced HERE, ahead of time, into `src/assets/engine/`
// (gitignored, never committed), and `src/lib/embedded-assets.ts` embeds them
// via `with { type: "file" }` (CLAUDE.md §4) for the source checkout and the
// compiled binary alike.
//
// It runs, and rebuilds only when an engine source is newer than its output:
//   - on `bun install` (the package's `prepare` script), so a fresh clone and
//     every CI and release job that installs has them;
//   - before `build:library`, `typecheck` and the root `cli` script;
//   - before every test run (scripts/engine-bundles.preload.ts), so a test
//     never runs a stale engine.
// `bun scripts/build-engine-bundles.mjs --force` rebuilds unconditionally.
// ──────────────────────────────────────────────────────────────────────────
import { readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ENGINE_SRC = join(PKG_ROOT, "src", "engine");
const OUT_DIR = join(PKG_ROOT, "src", "assets", "engine");
const VIEWER_BUNDLE = "gutterpress-viewer.js";

const TARGETS = [
  { entry: join(ENGINE_SRC, "viewer", "global.ts"), outName: VIEWER_BUNDLE, minify: false },
  { entry: join(ENGINE_SRC, "compiler", "agent.ts"), outName: "gutterpress-agent.js", minify: false },
];

function newestSourceMtime(dir) {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    newest = Math.max(
      newest,
      entry.isDirectory() ? newestSourceMtime(p) : statSync(p).mtimeMs,
    );
  }
  return newest;
}

export async function buildEngineBundles(force = false, outDir = OUT_DIR) {
  // Bun writes each module's `// path` comment RELATIVE TO CWD, so the same
  // source yields different BYTES depending on where the build ran
  // ("// src/engine/…" from packages/cli, "// packages/cli/src/engine/…" from
  // the repo root). That is not cosmetic: bundle-freshness.test.ts byte-
  // compares the committed bundle against a fresh build, so its verdict
  // depended on cwd — the gate whose entire job is catching a silently stale
  // bundle would fail on a clean tree run from the root, and (worse) a bundle
  // committed from the wrong directory reads as fresh in one place and stale
  // in another. Pin cwd so the output is canonical wherever it is invoked.
  const prevCwd = process.cwd();
  process.chdir(PKG_ROOT);
  try {
    return await buildEngineBundlesHere(force, outDir);
  } finally {
    process.chdir(prevCwd);
  }
}

async function buildEngineBundlesHere(force, outDir) {
  const srcMtime = newestSourceMtime(ENGINE_SRC);
  const built = [];
  for (const target of TARGETS) {
    const outPath = join(outDir, target.outName);
    if (!force) {
      try {
        if (statSync(outPath).mtimeMs >= srcMtime) continue;
      } catch {
        // outPath doesn't exist yet — fall through and build it.
      }
    }
    const result = await Bun.build({
      entrypoints: [target.entry],
      target: "browser",
      format: "iife",
      minify: target.minify,
      outdir: outDir,
      naming: target.outName,
    });
    if (!result.success) {
      throw new Error(
        `failed to build ${target.outName}:\n${result.logs.map(String).join("\n")}`,
      );
    }
    built.push(target.outName);
  }
  return built;
}

if (import.meta.main) {
  const built = await buildEngineBundles(process.argv.includes("--force"));
  console.log(
    built.length
      ? `built engine bundle(s): ${built.join(", ")}`
      : "engine bundles up to date",
  );
}
