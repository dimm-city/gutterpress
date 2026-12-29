#!/usr/bin/env node
// ──────────────────────────────────────────────────────────────────────────
// Purity gate for `gutterpress/render` (dist/render.js) and `gutterpress/markers`
// (dist/markers.js).
//
// Both subpaths are kept browser-safe (render for a future browser build, root
// CLAUDE.md §8, src/render.ts; markers for any program that parses a book's
// markers itself) — they must therefore contain zero Node-only code. The 2026-07 regression this guards against: building render.ts in the same
// `bun build --splitting` invocation as the Node entrypoints let a shared
// helper chunk (topped with `createRequire(import.meta.url)`) leak into the
// render graph. Production survived only via rollup tree-shaking; `vite dev`
// served the chunk as-is and threw "node:module has been externalized" in
// client code.
//
// render.ts and markers.ts are built in their own NON-SPLIT invocation, so
// dist/render.js and dist/markers.js are each one self-contained file by
// construction. The gate therefore bans, in each of those files:
//   - ANY relative import — a `./chunk` import appearing here IS the shared-
//     chunk regression returning, condemned without inspecting the chunk;
//   - any Node builtin specifier, via node:module's isBuiltin() (covers the
//     full, version-accurate list including un-prefixed subpath forms like
//     "fs/promises" and "tty" — never a hand-maintained set);
//   - createRequire anywhere in the text;
//   - in markers.js, any import at all: it is the marker parser alone.
// Bare external package specifiers are left external by `--packages=external`
// and cannot be inspected here; a node-only dependency would surface the
// moment a browser bundler resolves it, and keeping render.ts's
// dependency list tiny is the real control for that class. (The specifier
// regexes are textual: a string literal that LOOKS like an import could
// false-positive — acceptable for a loud, build-time gate on a 23KB file.)
// ──────────────────────────────────────────────────────────────────────────
import { readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";

// By package name, so a wrong or missing `exports` entry fails here too.
const entries = ["gutterpress/render", "gutterpress/markers"].map((name) =>
  fileURLToPath(import.meta.resolve(name)),
);

/** Collect every import/export/require specifier in the module's source. */
function specifiersOf(source) {
  const out = [];
  const patterns = [
    /(?:^|[^\w.])(?:import|export)\s*(?:[\w*\s{},$]+from\s*)?["']([^"']+)["']/g,
    /import\s*\(\s*["']([^"']+)["']\s*\)/g,
    /require\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const re of patterns) {
    for (let m; (m = re.exec(source)); ) out.push(m[1]);
  }
  return out;
}

const violations = [];
for (const entry of entries) {
  let source;
  try {
    source = readFileSync(entry, "utf8");
  } catch {
    console.error(`✖ ${entry} is unreadable — build incomplete?`);
    process.exit(1);
  }
  const name = basename(entry);
  if (/createRequire/.test(source)) {
    violations.push(`${name} contains createRequire`);
  }
  for (const spec of specifiersOf(source)) {
    if (isBuiltin(spec)) {
      violations.push(`${name} imports Node builtin "${spec}"`);
    } else if (spec.startsWith("./") || spec.startsWith("../")) {
      violations.push(
        `${name} imports relative chunk "${spec}" — it must stay a single non-split graph`,
      );
    } else if (name === "markers.js") {
      violations.push(`${name} imports "${spec}" — the marker parser must import nothing`);
    }
  }
}

if (violations.length > 0) {
  console.error(
    "✖ gutterpress/render or gutterpress/markers is no longer node-free/self-contained — it must stay " +
      "importable by a browser build (root CLAUDE.md §8):",
  );
  for (const v of violations) console.error("  - " + v);
  console.error(
    "Keep src/render.ts's and src/markers.ts's transitive graphs free of node:* / Node builtins, " +
      "and keep its `bun build` invocation separate from the Node entrypoints.",
  );
  process.exit(1);
}

console.log("✓ render and markers subpaths are node-free and self-contained (dist/render.js, dist/markers.js)");
