/**
 * The Problem and Protect sheets (concept 01, frames s2 and s8): one fix as the
 * primary, everything that asks first asks inside the sheet (never a window over
 * it), Undo asks before it loses writing, and Start over is last and reads as
 * destructive. The words themselves are pinned in backup-card.test.ts.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(`../../src/${rel}`, import.meta.url), "utf8");
const markup = (rel: string) => read(rel).replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "").replace(/<!--[\s\S]*?-->/g, "");
const PROBLEM = "lib/components/sheets/ProblemSheet.svelte";
const PROTECT = "lib/components/sheets/ProtectSheet.svelte";

describe("the sheets never open a window over themselves", () => {
  test("no dialog shell, no backdrop, no wizard", () => {
    for (const f of [PROBLEM, PROTECT]) {
      expect(read(f)).not.toMatch(/dialogBehavior|dlg-backdrop|dlg-shell|BackupWizard/);
      expect(read(f)).toContain("<SyncSheet");
    }
    // The old put-online window lives on inside the Protect sheet.
    expect(existsSync(new URL("../../src/lib/components/BackupWizard.svelte", import.meta.url))).toBe(false);
    expect(read(PROTECT)).toContain("api.remote.setUpBackup(");
  });
  test("Repair, Start over and Keep the files as they are ask first in the sheet", () => {
    const m = markup(PROBLEM);
    for (const t of ["Repair the online copy?", "Start over from the online copy?", "Keep the files as they are?"]) expect(read(PROBLEM)).toContain(`title: "${t}"`);
    expect(read(PROBLEM)).toContain("api.remote.previewRepair(projectDir)");
    expect(m).toContain("repairSetAsideText(setAside, savedCopies)");
  });
});

describe("Problem: the one fix, what is waiting, the other fixes", () => {
  test("at most one filled button is drawn at a time in each footer", () => {
    const m = markup(PROBLEM);
    const fixes = m.slice(m.indexOf("{#snippet fixes()}"));
    // The sign-in form's own "Sign in", or the fix: never both.
    expect(fixes.match(/app-btn-primary/g)?.length).toBe(2);
    const [first, second] = [fixes.indexOf("app-btn-primary"), fixes.lastIndexOf("app-btn-primary")];
    expect(fixes.slice(first, second)).toContain("{:else if");
    expect(fixes).toContain("form={formId}");
  });
  test("what waits is one line of names; a name opens the chapter, whose Undo asks before it loses writing", () => {
    const m = markup(PROBLEM);
    expect(m).toContain("Waiting to go:");
    expect(m).toContain("onclick={() => (opened = f.path)}");
    expect(m).toMatch(/<ReviewOne [^>]*onUndo=/);
    expect(m).not.toMatch(/>Undo</);
    expect(read(PROBLEM)).toContain("await onUndo([f])");
    expect(markup("lib/components/ReviewOne.svelte")).toContain("Your changes will be lost.");
  });
  test("Other fixes… is a menu that ends with Start over, which reads as destructive", () => {
    const s = read(PROBLEM);
    const list = s.slice(s.indexOf("const fixItems"), s.indexOf("]);", s.indexOf("const fixItems")));
    const order = ["Check the connection", "Sign in again", "Repair…", "Start over…"].map((w) => list.indexOf(w));
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(list.indexOf("danger: true")).toBeGreaterThan(list.indexOf("Start over…"));
    expect(markup(PROBLEM)).toContain('aria-haspopup="menu"');
    expect(markup(PROBLEM)).toContain("<SheetMenu");
  });
});

describe("Protect: the frame's words", () => {
  test("title, risk line, Continue with GitHub, Not now, Use another service", () => {
    const s = read(PROTECT);
    expect(s).toContain("`Keep a copy of ${bookTitle} online`");
    expect(markup(PROTECT)).toContain("If this computer is lost or broken, the book goes with it.");
    for (const w of ["Continue with GitHub", "Not now", "Use another service"]) expect(markup(PROTECT)).toContain(w);
  });
});

describe("the sheets use the product's words", () => {
  test("no Git words in what is drawn", () => {
    // The text between tags, without the expressions and attributes that draw it.
    const drawn = (f: string) => {
      let t = markup(f);
      for (let prev = ""; prev !== t; ) [prev, t] = [t, t.replace(/\{[^{}]*\}/g, " ")];
      return t.replace(/<[^>]*>/g, " ");
    };
    for (const f of [PROBLEM, PROTECT]) {
      expect(drawn(f).match(/\b(commits?|branch(es)?|push(ed|ing)?|pull(ed|ing)?|merge[ds]?|remote|repositor(y|ies)|snapshots?|sync(ing|ed)?|clone[ds]?)\b/gi) ?? []).toEqual([]);
    }
  });
});
