import { test, expect, describe, afterEach } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MANIFEST_FILENAMES,
  resolveConfig,
  resolveConfigForTarget,
  loadManifestWithPath,
} from "./manifest";
import { UsageError } from "./cli-args";
import { DTRPG_PRESET, BOOK_PRESET } from "./presets";

// #265 — `extensions:` takes bare specifiers whose FORM says what they are
// (extension-specifier.ts): `./`, `../`, `/` and a drive letter are paths;
// the five bundled names are bundled; anything else is npm, `name@version`
// pinned. There is no `path:`/`name:` wrapper and no `priority` — list order
// is load order. These tests pin that contract through resolveConfig.

function extensionsOf(entries: (string | { use: string })[]) {
  return resolveConfig({}, { extensions: entries }).extensions;
}

test("./ and ../ prefixes are paths; a bare name is npm; a bundled name is bundled", () => {
  const [a, b, c, d] = extensionsOf([
    "./plugins/my-plugin.js",
    "../shared/plugin.mjs",
    "markdown-it-emoji",
    "markdown-it-mark",
  ]);
  expect(a).toMatchObject({ use: "./plugins/my-plugin.js", path: "./plugins/my-plugin.js" });
  expect(a!.name).toBeUndefined();
  expect(b!.path).toBe("../shared/plugin.mjs");
  expect(c).toMatchObject({ use: "markdown-it-emoji", name: "markdown-it-emoji" });
  expect(c!.path).toBeUndefined();
  expect(d).toMatchObject({ name: "markdown-it-mark" });
  expect(d!.version).toBeUndefined();
});

test("absolute POSIX and Windows paths are paths", () => {
  const [posix, win] = extensionsOf(["/abs/plugins/my-plugin.js", "C:\\plugins\\my-plugin.js"]);
  expect(posix!.path).toBe("/abs/plugins/my-plugin.js");
  expect(win!.path).toBe("C:\\plugins\\my-plugin.js");
});

test("a bare relative path without ./ is refused, with the spelling to use", () => {
  expect(() => extensionsOf(["plugins/my-plugin.js"])).toThrow(
    /write it as "\.\/plugins\/my-plugin\.js"/,
  );
});

test("a scoped npm name (has a separator, no ./) is still a package name", () => {
  const [a] = extensionsOf(["@my-org/gutterpress-plugin"]);
  expect(a!.name).toBe("@my-org/gutterpress-plugin");
  expect(a!.path).toBeUndefined();
});

test("name@version pins an npm extension; export and options ride on the object form", () => {
  const [pinned, obj] = resolveConfig({}, {
    extensions: [
      "markdown-it-emoji@3.0.0",
      { use: "markdown-it-attrs", export: "full", options: { leftDelimiter: "[" } },
    ],
  }).extensions;
  expect(pinned).toMatchObject({ use: "markdown-it-emoji@3.0.0", name: "markdown-it-emoji", version: "3.0.0" });
  expect(obj).toMatchObject({
    use: "markdown-it-attrs",
    name: "markdown-it-attrs",
    export: "full",
    options: { leftDelimiter: "[" },
  });
});

test("a bundled name cannot be pinned — it always resolves to the bundled copy", () => {
  expect(() => extensionsOf(["markdown-it-mark@1.0.0"])).toThrow(/bundled with Gutterpress/);
});

test("list order is kept — nothing re-sorts extensions", () => {
  expect(extensionsOf(["b-ext", "a-ext", "./c.js"]).map((e) => e.use)).toEqual([
    "b-ext",
    "a-ext",
    "./c.js",
  ]);
});

test("enabled: false skips an entry without disturbing the others' order", () => {
  const entries = ["a-ext", { use: "b-ext", enabled: false } as { use: string }, "c-ext"];
  expect(extensionsOf(entries).map((e) => e.use)).toEqual(["a-ext", "c-ext"]);
});

describe("removed manifest shapes fail with the rewrite spelled out (#265)", () => {
  test("`plugins:` is rejected with the author's own entries rewritten, in their old load order", () => {
    const stale = {
      plugins: [
        "markdown-it-footnote",
        { path: "plugins/dc.js", priority: 100 },
        { name: "markdown-it-attrs", options: { x: 1 }, priority: 200 },
      ],
    } as unknown as Parameters<typeof resolveConfig>[1];
    let message = "";
    try {
      resolveConfig({}, stale);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain("`plugins` was replaced by `extensions`");
    expect(message).toContain(
      "extensions:\n  - use: markdown-it-attrs\n    options: {\"x\":1}\n  - markdown-it-footnote\n  - ./plugins/dc.js",
    );
  });

  test("`priority` on an entry is rejected, naming list order", () => {
    const entry = { use: "some-ext", priority: 1 } as unknown as { use: string };
    expect(() => resolveConfig({}, { extensions: [entry] })).toThrow(
      /`priority` was removed — the `extensions:` list order is the load order/,
    );
  });

  test("`path:`/`name:` inside an entry is rejected, naming `use:`", () => {
    const entry = { path: "./x.js" } as unknown as { use: string };
    expect(() => resolveConfig({}, { extensions: [entry] })).toThrow(/write `use: \.\/x\.js`/);
  });
});

// ── Characterization tests for resolveConfig's three-way merge (cli >
// manifest > preset). These pin the MERGE PRECEDENCE at every nesting depth
// resolveConfig supports (top-level scalar, one level deep, two levels deep,
// and the `checks` dictionary).
describe("resolveConfig — the removed `engine` and `engineStyles` fields fail, naming the replacement (#266)", () => {
  // Stale manifests are the input here, so the fixtures deliberately carry
  // fields the type no longer declares.
  const stale = (fields: Record<string, unknown>) =>
    fields as Parameters<typeof resolveConfig>[1];

  test("`engine:` is rejected whatever its value — there is nothing to select", () => {
    for (const engine of ["native", "paged"]) {
      expect(() => resolveConfig({}, stale({ engine }))).toThrow(
        /`engine` was removed — delete it/,
      );
    }
  });

  test("`engineStyles:` is rejected and told where its entries go", () => {
    expect(() =>
      resolveConfig({}, stale({ styles: ["a.css"], engineStyles: { native: ["c.css"] } })),
    ).toThrow(/`engineStyles` was removed — move its entries to the END of `styles:`/);
  });

  test("the same sheets at the end of `styles:` resolve in that order — all the field ever expressed", () => {
    expect(resolveConfig({}, { styles: ["a.css", "c.css"] }).styles).toEqual(["a.css", "c.css"]);
  });
});

describe("resolveConfig characterization — merge precedence (finding #24 refactor safety net)", () => {
  test("all-preset (no cli, no manifest overrides) reproduces the dtrpg preset verbatim", () => {
    const config = resolveConfig({}, {});
    expect(config.page).toEqual(DTRPG_PRESET.page!);
    expect(config.pdfx).toEqual(DTRPG_PRESET.pdfx);
    expect(config.ink).toEqual(DTRPG_PRESET.ink);
    expect(config.checks).toEqual(DTRPG_PRESET.checks);
    expect(config.validate).toEqual(DTRPG_PRESET.validate);
    expect(config.chapters).toBeNull();
    expect(config.title).toBe("Document");
    expect(config.authors).toEqual([]);
    expect(config.extensions).toEqual([]);
  });

  test("preset: book selects BOOK_PRESET's geometry/ink/checks wholesale", () => {
    const config = resolveConfig({}, { preset: "book" });
    expect(config.page).toEqual(BOOK_PRESET.page!);
    expect(config.ink).toEqual(BOOK_PRESET.ink);
    expect(config.checks).toEqual(BOOK_PRESET.checks);
    expect(config.checks["pdf.print.transparency"]).toBe("off");
  });

  test("manifest overrides a top-level scalar leaf (title) over the preset", () => {
    const config = resolveConfig({}, { title: "Manifest Title" });
    expect(config.title).toBe("Manifest Title");
  });

  test("cli overrides win over manifest for the same top-level scalar leaf", () => {
    const config = resolveConfig({ title: "CLI Title" }, { title: "Manifest Title" });
    expect(config.title).toBe("CLI Title");
  });

  test("one-level-deep object (page): manifest sets width only, height/tolerance keep the preset default", () => {
    const config = resolveConfig({}, { page: { width: 500 } });
    expect(config.page.width).toBe(500);
    expect(config.page.height).toBe(DTRPG_PRESET.page!.height);
    expect(config.page.tolerance).toBe(DTRPG_PRESET.page!.tolerance);
  });

  test("one-level-deep object (page): cli width wins over manifest width, manifest height wins over preset", () => {
    const config = resolveConfig(
      { page: { width: 999 } },
      { page: { width: 500, height: 700 } },
    );
    expect(config.page.width).toBe(999);
    expect(config.page.height).toBe(700);
    expect(config.page.tolerance).toBe(DTRPG_PRESET.page!.tolerance);
  });

  test("page.margin: no preset sets one; a manifest's merges through whole, for every preset, and must be all four edges that fit the page", () => {
    const margin = { top: 61.2, bottom: 61.2, inside: 54, outside: 50 };
    expect(resolveConfig({}, {}).page.margin).toBeUndefined();
    expect(resolveConfig({}, { preset: "book" }).page.margin).toBeUndefined();
    expect(resolveConfig({}, { page: { margin } }).page.margin).toEqual(margin);
    expect(resolveConfig({}, { preset: "book", page: { margin } }).page.margin).toEqual(margin);
    expect(
      resolveConfig({}, { preset: "custom", page: { width: 612, height: 792, margin } }).page.margin,
    ).toEqual(margin);
    expect(resolveConfig({ page: { margin } }, { page: { margin: { ...margin, top: 1 } } }).page.margin).toEqual(margin);
    // Partial, non-numeric, negative or unknown-edged blocks are errors, not half-applied.
    for (const bad of [
      { top: 72 },
      { top: 72, bottom: 72, inside: 72, outside: "1in" },
      { top: -1, bottom: 72, inside: 72, outside: 72 },
      { top: 72, bottom: 72, inside: 72, outside: 72, left: 72 },
      54,
    ]) {
      expect(() => resolveConfig({}, { page: { margin: bad as never } })).toThrow(/page\.margin.*all four edges/s);
    }
    // Margins that meet in the middle leave no text block.
    expect(() =>
      resolveConfig({}, { preset: "book", page: { margin: { top: 72, bottom: 72, inside: 216, outside: 216 } } }),
    ).toThrow(/no room for text/);
    expect(() =>
      resolveConfig({}, { preset: "book", page: { margin: { top: 324, bottom: 324, inside: 54, outside: 54 } } }),
    ).toThrow(/no room for text/);
    // Zero is a margin (a full-bleed edge).
    expect(resolveConfig({}, { page: { margin: { top: 0, bottom: 0, inside: 0, outside: 0 } } }).page.margin).toEqual({
      top: 0,
      bottom: 0,
      inside: 0,
      outside: 0,
    });
  });

  test("page.bleed: dtrpg declares DriveThruRPG's 0.125in in-sheet bleed; book/custom declare none; a manifest overrides it", () => {
    expect(DTRPG_PRESET.page!.bleed).toBe(9);
    expect(resolveConfig({}, {}).page.bleed).toBe(9);
    expect(resolveConfig({}, { preset: "book" }).page.bleed).toBeUndefined();
    expect(resolveConfig({}, { preset: "custom", page: { width: 612, height: 792 } }).page.bleed).toBeUndefined();
    // leaf by leaf: an author's value wins, the rest of the page block is untouched
    const m = resolveConfig({}, { page: { bleed: 18 } });
    expect(m.page.bleed).toBe(18);
    expect(m.page.width).toBe(621);
    expect(resolveConfig({ page: { bleed: 4.5 } }, { page: { bleed: 18 } }).page.bleed).toBe(4.5);
    // …including on presets that declare none
    expect(resolveConfig({}, { preset: "book", page: { bleed: 9 } }).page.bleed).toBe(9);
    expect(resolveConfig({}, { preset: "custom", page: { width: 612, height: 792, bleed: 9 } }).page.bleed).toBe(9);
    // the PDF page-size bounds are unchanged by it
    expect(resolveConfig({}, {}).page.width).toBe(621);
    expect(resolveConfig({}, {}).page.height).toBe(810);
  });

  test("page.safe is the TEXT rule and page.artSafe the ART rule: dtrpg sets DriveThruRPG's 0.5in and 0.25in, book one 0.25in, custom none; a manifest overrides each leaf", () => {
    expect(DTRPG_PRESET.page!.safe).toBe(36);
    expect(DTRPG_PRESET.page!.artSafe).toBe(18);
    expect(resolveConfig({}, {}).page).toMatchObject({ safe: 36, artSafe: 18 });
    // book: one rule — an absent artSafe means the same as safe
    expect(resolveConfig({}, { preset: "book" }).page.safe).toBe(18);
    expect(resolveConfig({}, { preset: "book" }).page.artSafe).toBeUndefined();
    const custom = resolveConfig({}, { preset: "custom", page: { width: 612, height: 792 } }).page;
    expect(custom.safe).toBeUndefined();
    expect(custom.artSafe).toBeUndefined();
    // leaf by leaf: mergeShape carries each preset key, the author's value wins, the other rule is untouched
    expect(resolveConfig({}, { page: { artSafe: 9 } }).page).toMatchObject({ safe: 36, artSafe: 9 });
    expect(resolveConfig({}, { page: { safe: 24 } }).page).toMatchObject({ safe: 24, artSafe: 18 });
    expect(resolveConfig({ page: { artSafe: 4 } }, { page: { artSafe: 9 } }).page.artSafe).toBe(4);
    // an explicit 0 is a rule, not "unset"
    expect(resolveConfig({}, { page: { artSafe: 0 } }).page.artSafe).toBe(0);
    // …including on presets that declare none (book lists artSafe as undefined; custom is resolved by hand)
    expect(resolveConfig({}, { preset: "book", page: { artSafe: 12 } }).page.artSafe).toBe(12);
    expect(
      resolveConfig({}, { preset: "custom", page: { width: 612, height: 792, safe: 36, artSafe: 18 } }).page,
    ).toMatchObject({ safe: 36, artSafe: 18 });
    // neither moves the PDF page-size bounds
    expect(resolveConfig({}, { page: { safe: 48, artSafe: 24 } }).page).toMatchObject({ width: 621, height: 810 });
  });

  test("page.gutter is the binding allowance: dtrpg declares its text rule's 36, book none, a manifest merges over either, leaf by leaf, and an explicit 0 is a gutter of none", () => {
    expect(DTRPG_PRESET.page!.gutter).toBe(36);
    expect(resolveConfig({}, {}).page.gutter).toBe(36);
    expect(resolveConfig({}, { preset: "book" }).page.gutter).toBeUndefined();
    // the manifest's value merges in on every preset (dtrpg and book list the key; custom is resolved by hand), the CLI's wins
    expect(resolveConfig({}, { page: { gutter: 54 } }).page).toMatchObject({ safe: 36, artSafe: 18, gutter: 54 });
    expect(resolveConfig({}, { preset: "book", page: { gutter: 36 } }).page).toMatchObject({ safe: 18, gutter: 36 });
    expect(
      resolveConfig({}, { preset: "custom", page: { width: 612, height: 792, safe: 36, gutter: 54 } }).page,
    ).toMatchObject({ safe: 36, gutter: 54 });
    expect(resolveConfig({ page: { gutter: 40 } }, { page: { gutter: 54 } }).page.gutter).toBe(40);
    expect(resolveConfig({}, { page: { gutter: 0 } }).page.gutter).toBe(0);
    // it moves neither the other rules nor the PDF page-size bounds
    expect(resolveConfig({}, { page: { gutter: 54 } }).page).toMatchObject({ width: 621, height: 810, safe: 36, artSafe: 18 });
  });

  test("the resolved config says which preset it is and which printer spec that preset follows", () => {
    const dtrpg = resolveConfig({}, {});
    expect(dtrpg.preset).toBe("dtrpg");
    expect(dtrpg.spec).toEqual({
      label: "DriveThruRPG — Quick Specifications for Print Books",
      url: "https://help.drivethrupartners.com/hc/en-us/articles/12780800178583-Quick-Specifications-for-Print-Books",
    });
    // presets that follow no printer's spec name none
    expect(resolveConfig({}, { preset: "book" })).toMatchObject({ preset: "book", spec: undefined });
    expect(resolveConfig({}, { preset: "custom", page: { width: 612, height: 792 } })).toMatchObject({
      preset: "custom",
      spec: undefined,
    });
    // a publish target's policy overlay does not change which preset the book follows
    expect(resolveConfigForTarget({}, { preset: "book" }, "dtrpg")).toMatchObject({ preset: "book", spec: undefined });
    expect(resolveConfigForTarget({}, {}, "dtrpg")).toMatchObject({ preset: "dtrpg", page: { safe: 36, artSafe: 18 } });
  });

  test("pdfx.blackText: dtrpg defaults to k-only, book to icc, manifest overrides", () => {
    expect(resolveConfig({}, {}).pdfx.blackText).toBe("k-only");
    expect(resolveConfig({}, { preset: "book" }).pdfx.blackText).toBe("icc");
    expect(resolveConfig({}, { pdfx: { blackText: "icc" } }).pdfx.blackText).toBe("icc");
  });

  test("pdfx.transparency: every preset defaults to flatten-page, manifest opts in, typos throw", () => {
    expect(resolveConfig({}, {}).pdfx.transparency).toBe("flatten-page");
    expect(resolveConfig({}, { preset: "book" }).pdfx.transparency).toBe("flatten-page");
    expect(
      resolveConfig({}, { pdfx: { transparency: "preserve-text" } }).pdfx.transparency
    ).toBe("preserve-text");
    expect(() =>
      resolveConfig({}, { pdfx: { transparency: "preserve" as never } })
    ).toThrow(/pdfx\.transparency/);
    // the dtrpg preset keeps rejecting alpha-channel images unless a book opts in
    expect(resolveConfig({}, {}).checks["asset.image.alpha-channel"]).not.toBe("off");
  });

  test("pdfx.images: every preset defaults to lossless, manifest or CLI opts in, typos throw", () => {
    expect(resolveConfig({}, {}).pdfx.images).toBe("lossless");
    expect(resolveConfig({}, { preset: "book" }).pdfx.images).toBe("lossless");
    expect(resolveConfig({}, { pdfx: { images: "jpeg" } }).pdfx.images).toBe("jpeg");
    expect(resolveConfig({ pdfx: { images: "lossless" } }, { pdfx: { images: "jpeg" } }).pdfx.images).toBe("lossless");
    expect(() => resolveConfig({}, { pdfx: { images: "jpg" as never } })).toThrow(/pdfx\.images/);
  });

  test("pdfx.flattenPages and pdfx.rasterDpi: unset by default, validated when set", () => {
    expect(resolveConfig({}, {}).pdfx.flattenPages).toEqual([]);
    expect(resolveConfig({}, {}).pdfx.rasterDpi).toBeUndefined();
    const set = resolveConfig({}, { pdfx: { flattenPages: [4, 13], rasterDpi: 300 } }).pdfx;
    expect(set.flattenPages).toEqual([4, 13]);
    expect(set.rasterDpi).toBe(300);
    expect(() => resolveConfig({}, { pdfx: { flattenPages: [0] } })).toThrow(/pdfx\.flattenPages/);
    expect(() => resolveConfig({}, { pdfx: { flattenPages: 4 as never } })).toThrow(/pdfx\.flattenPages/);
    expect(() => resolveConfig({}, { pdfx: { rasterDpi: 50 } })).toThrow(/pdfx\.rasterDpi/);
    expect(() => resolveConfig({}, { pdfx: { rasterDpi: 300.5 } })).toThrow(/pdfx\.rasterDpi/);
    expect(() => resolveConfig({}, { pdfx: { rasterDpi: 2400 } })).toThrow(/pdfx\.rasterDpi/);
  });

  test("one-level-deep object (pdfx): manifest overrides flavor only, icc/stripAnnotations keep preset defaults", () => {
    const config = resolveConfig({}, { pdfx: { flavor: "x3" } });
    expect(config.pdfx.flavor).toBe("x3");
    expect(config.pdfx.icc).toBe(DTRPG_PRESET.pdfx.icc);
    expect(config.pdfx.stripAnnotations).toBe(DTRPG_PRESET.pdfx.stripAnnotations);
  });

  test("checks (#443): the manifest sets levels over the preset's, the cli wins per id", () => {
    const config = resolveConfig(
      { checks: { "printsafe/page-containment": "error" } },
      {
        checks: {
          "printsafe/no-risky-print-effects": "off",
          "printsafe/page-containment": "off",
          "pdf.structure.qpdf": "warn",
        },
      },
    );
    expect(config.checks["printsafe/no-risky-print-effects"]).toBe("off");
    expect(config.checks["printsafe/page-containment"]).toBe("error");
    expect(config.checks["pdf.structure.qpdf"]).toBe("warning");
    // Untouched preset entries survive verbatim.
    expect(config.checks["pdf.print.pdfx-markers"]).toBe(DTRPG_PRESET.checks["pdf.print.pdfx-markers"]!);
  });

  test("checks: every spelling of a level resolves to off, on, info, warning or error", () => {
    const { checks } = resolveConfig(
      {},
      { checks: { a: false, b: "off", c: true, d: "on", e: "info", f: "warn", g: "warning", h: "error" } },
    );
    expect(checks).toMatchObject({
      a: "off",
      b: "off",
      c: "on",
      d: "on",
      e: "info",
      f: "warning",
      g: "warning",
      h: "error",
    });
  });

  test("checks: an unknown level is a usage error naming the entry", () => {
    const bad = () => resolveConfig({}, { checks: { "pdf.structure.qpdf": "loud" as never } });
    expect(bad).toThrow(UsageError);
    expect(bad).toThrow(/`checks\.pdf\.structure\.qpdf` must be off, on, info, warn or error, got "loud"/);
    // The 0.11.22 object form is not a level: only manifest-old-spellings.ts reads it.
    expect(() => resolveConfig({}, { checks: { x: { severity: "info" } as never } })).toThrow(/`checks\.x`/);
    expect(() => resolveConfig({}, { checks: ["pdf.structure.qpdf"] as never })).toThrow(/`checks` must map/);
  });

  test("chapters: the cli list wins over the manifest's, which wins over the preset's null", () => {
    expect(resolveConfig({}, {}).chapters).toBeNull();
    expect(resolveConfig({}, { chapters: ["a.md", "b.md"] }).chapters).toEqual(["a.md", "b.md"]);
    expect(resolveConfig({ chapters: ["c.md"] }, { chapters: ["a.md"] }).chapters).toEqual(["c.md"]);
  });

  test("a manifest carrying the removed `output` block fails loudly", () => {
    expect(() => resolveConfig({}, { output: { dir: "build" } } as never)).toThrow(
      /`output`/,
    );
  });

  test("the removal error tells the author what to do instead", () => {
    try {
      resolveConfig({}, { output: { dir: "build" } } as never);
      throw new Error("expected a throw");
    } catch (err) {
      const msg = String(err);
      expect(msg).toContain("dist/<title-slug>/");
      expect(msg).toContain("--out");
    }
  });

  test("resolveConfig output is not aliased to the preset's own nested objects (independent per call)", () => {
    const a = resolveConfig({}, {});
    const b = resolveConfig({}, {});
    expect(a.page).not.toBe(b.page);
    expect(a.checks).not.toBe(b.checks);
    expect(a.checks).not.toBe(DTRPG_PRESET.checks);
    expect(a.validate).not.toBe(DTRPG_PRESET.validate);
    expect(a.ink).not.toBe(DTRPG_PRESET.ink);
  });
});

// ── PR #98 — an EXPLICIT --manifest path
// that doesn't exist is a user error (typo) and must fail loudly, unlike the
// legitimate "no --manifest given, scan the project dir" case, which remains
// available to tolerant callers such as live preview ─────────────────────────
describe("loadManifestWithPath explicit-path behavior (finding #12)", () => {
  const dirsToClean: string[] = [];

  afterEach(async () => {
    for (const d of dirsToClean.splice(0)) {
      await rm(d, { recursive: true, force: true });
    }
  });

  test("explicit: true + nonexistent path throws UsageError naming the path (typo repro)", async () => {
    const missing = join(tmpdir(), "gutterpress-typo-manifest-does-not-exist.yaml");

    await expect(
      loadManifestWithPath(missing, { explicit: true })
    ).rejects.toThrow(UsageError);
    await expect(
      loadManifestWithPath(missing, { explicit: true })
    ).rejects.toThrow(`manifest not found: ${missing}`);
  });

  test("explicit: false (or omitted) + nonexistent path silently falls back to an empty manifest (legacy/default-discovery behavior preserved)", async () => {
    const missing = join(tmpdir(), "gutterpress-no-such-project-dir-xyz");

    const { manifest, manifestDir } = await loadManifestWithPath(missing);
    expect(manifest).toEqual({});
    expect(manifestDir).toBe(missing);

    // Passing `explicit: false` explicitly must behave identically.
    const explicitFalse = await loadManifestWithPath(missing, { explicit: false });
    expect(explicitFalse.manifest).toEqual({});
  });

  test("no pathOrDir at all (no --manifest, cwd scan) never throws, regardless of explicit", async () => {
    const { manifest } = await loadManifestWithPath(undefined, { explicit: true });
    // explicit is irrelevant when there's no path to be explicit ABOUT.
    expect(manifest).toBeDefined();
  });

  test("explicit: true + a path that DOES resolve to a real manifest still loads it normally", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-manifest-explicit-ok-"));
    dirsToClean.push(dir);
    const manifestPath = join(dir, "manifest.yaml");
    await Bun.write(manifestPath, "title: Explicit And Present\n");

    const { manifest, manifestDir, manifestPath: loadedPath } = await loadManifestWithPath(manifestPath, {
      explicit: true,
    });
    expect(manifest.title).toBe("Explicit And Present");
    expect(manifestDir).toBe(dir);
    expect(loadedPath).toBe(manifestPath);
  });

  test("malformed YAML throws a clean UsageError naming the manifest and parser position", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-manifest-invalid-yaml-"));
    dirsToClean.push(dir);
    const manifestPath = join(dir, "manifest.yaml");
    await Bun.write(manifestPath, "title: Broken\nchapters:\n\t- a.md\n");

    await expect(loadManifestWithPath(dir)).rejects.toThrow(UsageError);
    await expect(loadManifestWithPath(dir)).rejects.toThrow(
      `Invalid YAML in "${manifestPath}" at line 3, column 1: Tabs are not allowed as indentation`
    );
  });

  test("a manifest left with two takes of a setting says so instead of reporting a YAML position", async () => {
    const dir = await mkdtemp(join(tmpdir(), "gutterpress-manifest-two-versions-"));
    dirsToClean.push(dir);
    const manifestPath = join(dir, "manifest.yaml");
    await Bun.write(
      manifestPath,
      '<<<<<<< your version\ntitle: "Mine"\n=======\ntitle: "Online"\n>>>>>>> online version\nchapters: []\n'
    );

    await expect(loadManifestWithPath(dir)).rejects.toThrow(UsageError);
    await expect(loadManifestWithPath(dir)).rejects.toThrow(
      `"${manifestPath}" has two takes of a setting — yours and the online copy's — left by getting the latest changes.`
    );
  });

  test("automatic discovery uses only the canonical manifest filename", async () => {
    expect([...MANIFEST_FILENAMES]).toEqual(["manifest.yaml"]);
  });
});

describe("language", () => {
  test("defaults to en and accepts a BCP 47 tag", () => {
    expect(resolveConfig({}, { preset: "book" }).language).toBe("en");
    expect(resolveConfig({}, { preset: "book", language: "de-CH" }).language).toBe("de-CH");
  });

  test("rejects anything that is not a language tag", () => {
    expect(() => resolveConfig({}, { preset: "book", language: "German" })).toThrow(/must be a language tag/);
    expect(() => resolveConfig({}, { preset: "book", language: 12 as unknown as string })).toThrow(/must be a language tag/);
  });
});
