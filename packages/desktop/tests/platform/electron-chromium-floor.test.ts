import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { assertMilestone } from "gutterpress";

/**
 * The desktop exports PDFs with Electron's own Chromium, and the engine
 * refuses one below its minimum (`REQUIRED_MILESTONE`, checked by
 * `assertMilestone` in `engine-browser.ts`). This runs that same check on the
 * Electron this package installs, so an Electron bump and a raised minimum
 * that disagree fail here, not in an author's export.
 */
test("the bundled Electron's Chromium meets the engine's minimum", () => {
  const electron = createRequire(import.meta.url)("electron") as unknown as string;
  const chrome = execFileSync(electron, ["-p", "process.versions.chrome"], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    encoding: "utf8",
  }).trim();
  expect(chrome).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
  expect(() => assertMilestone(`Chrome/${chrome}`, "(Electron's bundled Chromium)")).not.toThrow();
}, 30_000); // Electron's first start, cold, takes several seconds
