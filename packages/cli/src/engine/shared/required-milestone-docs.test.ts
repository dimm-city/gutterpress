import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { REQUIRED_MILESTONE } from "./cdp.ts";

/**
 * The engine's minimum Chromium is `REQUIRED_MILESTONE`. One document states
 * it as a number, docs/engine/ENGINE.md, and it must match. Every other
 * document names the constant instead, so raising the minimum is a one-line
 * change plus ENGINE.md, and nothing else goes stale.
 */
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../..");
const read = (rel: string) => readFileSync(path.join(repo, rel), "utf8");

test("docs/engine/ENGINE.md states the engine's minimum Chromium", () => {
  const stated = /\*\*Gutterpress is pinned to Chrome (\d+)\*\*/.exec(read("docs/engine/ENGINE.md"))?.[1];
  expect(stated, "ENGINE.md has no '**Gutterpress is pinned to Chrome N**' line").toBeDefined();
  expect(Number(stated)).toBe(REQUIRED_MILESTONE);
});

test("no other document states the minimum as a number", () => {
  const docs = (dir: string): string[] =>
    readdirSync(path.join(repo, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? docs(path.join(dir, e.name)) : e.name.endsWith(".md") ? [path.join(dir, e.name)] : [],
    );
  const files = [...docs("docs"), "README.md", "packages/cli/README.md", "packages/desktop/README.md", "examples/academic-paper/paper.md"]
    .filter((f) => f !== path.join("docs", "engine", "ENGINE.md"));
  // Claims about what the engine needs, not records of what a version did ("fixed in Chrome 152").
  const claim = /\b(requires?|pinned to|minimum(?: is| of)?|floor(?: is| of)?|depends on)\s+(a\s+)?(Chrome|Chromium)\s+\d{3}\b/i;
  const found = files.flatMap((f) =>
    read(f).split("\n").flatMap((line, i) => (claim.test(line) ? [`${f}:${i + 1}: ${line.trim()}`] : [])),
  );
  expect(found, "name REQUIRED_MILESTONE (or link docs/engine/ENGINE.md) instead of the number").toEqual([]);
});
