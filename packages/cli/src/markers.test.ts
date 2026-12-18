/**
 * `gutterpress/markers` as another program imports it: by the package name,
 * resolved through package.json `exports` to the built dist/markers.js.
 *
 * Needs `bun run build` first (CI builds before it tests). Without a build the
 * test is skipped locally and fails in CI, so a missing entry is never silent.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import MarkdownIt from "markdown-it";

function resolveEntry(): string | null {
  try {
    return fileURLToPath(import.meta.resolve("gutterpress/markers"));
  } catch {
    return null;
  }
}

const entry = resolveEntry();
const built = entry !== null && existsSync(entry);
if (!built && process.env.CI) {
  throw new Error("gutterpress/markers is not built: run `bun run build` before the tests");
}

describe.skipIf(!built)("gutterpress/markers", () => {
  test("parses a declared marker block with the caller's own markdown-it options", async () => {
    const { default: markers, buildDeclaredMarkerRegistry, MARKER_CSS } = await import(
      "gutterpress/markers"
    );
    const declaredMarkers = buildDeclaredMarkerRegistry([
      { pluginName: "test-plugin", markers: { callout: { class: "callout" } } },
    ]);
    const md = new MarkdownIt({ html: false }).use(markers, { declaredMarkers });

    const html = md.render("@callout\nHello <b>there</b>\n@end-callout\n");

    expect(html).toContain('class="callout"');
    expect(html).toContain("Hello &lt;b&gt;there&lt;/b&gt;");
    expect(typeof MARKER_CSS).toBe("string");
  });

  test("the built entry imports nothing", () => {
    const source = readFileSync(entry!, "utf8");
    expect(source).not.toMatch(/^\s*import\s/m);
    expect(source).not.toMatch(/\brequire\s*\(/);
  });
});
