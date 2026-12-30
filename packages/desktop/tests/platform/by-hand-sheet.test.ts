/**
 * The By-hand sheet (sending by hand with something waiting): what goes and what
 * comes in, one chapter opened in the sheet, Send and get. Pins the shape the
 * design asks for in the templates (ByHandSheet, ReviewFiles, ReviewOne).
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(`../../src/${rel}`, import.meta.url), "utf8");
/** What is drawn: no script, style or comments. */
const markup = (rel: string) =>
  read(rel)
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const SHEET = "lib/components/sheets/ByHandSheet.svelte";
const FILES = "lib/components/ReviewFiles.svelte";
const ONE = "lib/components/ReviewOne.svelte";

describe("the By-hand sheet", () => {
  test("draws no Git word", () => {
    const banned = /\b(commits?|branch(es)?|push(ed|ing)?|pull(ed|ing)?|merge[ds]?|remote|repositor(y|ies)|snapshots?|sync(ing|ed)?|clone[ds]?)\b/gi;
    for (const file of [SHEET, FILES, ONE]) expect(markup(file).match(banned) ?? []).toEqual([]);
  });

  test("its footer: Send and get the one primary, Get only beside it, each saying when it runs", () => {
    const sheet = markup(SHEET);
    expect(sheet.match(/app-btn-primary[^>]*onclick=\{\(\) => void run\("send"/g)).toHaveLength(1);
    expect(sheet).toContain('{working === "send" ? "Sending…" : "Send and get"}');
    expect(sheet).toContain('class="app-btn app-btn-ghost" disabled={!!working} onclick={() => void run("get", onGetOnly)}>{working === "get" ? "Getting…" : "Get only"}');
    // Something to choose first: Choose… is the primary, and nothing else runs.
    expect(sheet).toContain('{#if toChoose}\n    <button type="button" class="app-btn app-btn-primary" onclick={onChoose}>Choose…</button>');
  });

  test("one pass at a time: a second click while one runs does nothing", () => {
    const script = read(SHEET);
    expect(script).toContain("const working = $derived(running ?? busy);");
    expect(script).toMatch(/async function run\([^)]*\)[^{]*\{\n\s*if \(working\) return;\n\s*running = kind;/);
  });

  test("a chapter opens in the sheet: its name is the title, the sheet's back control returns to the list", () => {
    const sheet = markup(SHEET);
    expect(sheet).toContain('onBack={one ? () => void show(null) : undefined} backLabel="All changes"');
    expect(read(SHEET)).toContain("one ? fileName(one.path)");
    // Inside a frame, ReviewOne draws no back control or title of its own.
    expect(markup(ONE)).toContain("{#if onBack}\n    <button class=\"back\"");
  });

  test("the title says what waits, as the indicator does", () => {
    const script = read(SHEET);
    for (const title of ["`${going} not sent`", "`${coming} to get`", '"Changes to send and get"', '"Everything is sent"']) expect(script).toContain(title);
  });
});

describe("the list (ReviewFiles)", () => {
  test("two groups, Coming in ticked to take, Going online: and no buttons or Undo all of its own", () => {
    const files = markup(FILES);
    expect(files).toContain('<h4 id="review-coming">{from ? `Coming in from ${from}` : "Coming in"}</h4>');
    expect(files).toContain('aria-label="Take {name}"');
    expect(files).toContain('"Going online"');
    expect(files).not.toMatch(/Get these|Undo all|app-btn-primary|onSend|onGet/);
  });
});

describe("one chapter (ReviewOne)", () => {
  test("Undo asks once, in place, with Cancel where Undo was", () => {
    const one = markup(ONE);
    expect(one).toContain("<p>Your changes will be lost.</p>");
    expect(one.indexOf("Undo changes</button>")).toBeLessThan(one.indexOf(">Cancel</button>"));
    expect(one).toContain('onclick={() => void ask(true)} {disabled}>Undo</button>');
  });

  test("a chapter coming in is taken with the same tick as in the list", () => {
    const one = markup(ONE);
    expect(one).toContain('<label class="take"><input type="checkbox" checked={!leftOut}');
    expect(one).toContain("/>Take it</label>");
  });

  test("the prose reads in the reading face, at the reading size", () => {
    expect(read(ONE)).toMatch(/\.page \{[^}]*font-family: Charter, "Bitstream Charter", Georgia, serif; font-size: 16px;/);
  });
});
