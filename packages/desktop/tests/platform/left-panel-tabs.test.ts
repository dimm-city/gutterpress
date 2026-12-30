/**
 * Left-panel tab visibility (#lib/left-panel-tabs): the temporary hiding of
 * the Books tab, reader mode, and the fallback for a remembered hidden tab.
 */
import { describe, test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { HIDE_BOOKS_TAB, shownTabId, showTabStrip, visibleTabIds } from "../../src/lib/left-panel-tabs";

describe("visibleTabIds", () => {
  test("Books is hidden while the temporary flag is set", () => {
    expect(HIDE_BOOKS_TAB).toBe(true);
    expect(visibleTabIds(false)).toEqual(["toc", "files", "media"]);
  });

  test("with the flag off, every tab is back in its original order", () => {
    expect(visibleTabIds(false, false)).toEqual(["projects", "toc", "files", "media"]);
  });

  test("reader mode keeps only TOC (Books too when un-hidden)", () => {
    expect(visibleTabIds(true)).toEqual(["toc"]);
    expect(visibleTabIds(true, false)).toEqual(["projects", "toc"]);
  });
});

describe("showTabStrip", () => {
  test("reader role shows no tab strip: the lone TOC panel is shown directly", () => {
    expect(showTabStrip(visibleTabIds(true))).toBe(false);
  });

  test("author role keeps the strip", () => {
    expect(showTabStrip(visibleTabIds(false))).toBe(true);
  });

  test("LeftPanel draws the strip only when stripShown, and labels the bare TOC panel by its heading", () => {
    const src = readFileSync(new URL("../../src/lib/components/LeftPanel.svelte", import.meta.url), "utf8");
    expect(src).toMatch(/\{#if stripShown\}\s*<div class="panel-tabs"/);
    expect(src).toContain('role={stripShown ? "tabpanel" : "region"}');
    expect(src).toContain('id="panel-heading-toc"');
  });
});

describe("shownTabId", () => {
  test("an active visible tab is shown as-is", () => {
    expect(shownTabId("files", visibleTabIds(false))).toBe("files");
  });

  test("a remembered Books tab shows the first visible tab while Books is hidden", () => {
    expect(shownTabId("projects", visibleTabIds(false))).toBe("toc");
  });

  test("a remembered Files/Media tab in reader mode falls back to the first visible tab", () => {
    expect(shownTabId("media", visibleTabIds(true, false))).toBe("projects");
    expect(shownTabId("files", visibleTabIds(true))).toBe("toc");
  });

  test("un-hiding Books restores a remembered Books selection", () => {
    expect(shownTabId("projects", visibleTabIds(false, false))).toBe("projects");
  });
});

describe("status bar structure", () => {
  const src = readFileSync(new URL("../../src/lib/components/StatusBar.svelte", import.meta.url), "utf8");
  const markup = src.slice(src.indexOf('<div class="status-bar"'), src.indexOf("<style>"));
  const at = (needle: string) => {
    const i = markup.indexOf(needle);
    expect(i).toBeGreaterThan(-1);
    return i;
  };

  test("left cluster: Books (folder) button, the book switcher, then the one indicator", () => {
    const order = [at('<Icon name="folder"'), at("<BookSwitcher"), at("<SyncIndicator"), at('class="shell-actions"')];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(at('class="shell-actions"')).toBeGreaterThan(at('class="status-left"'));
  });

  test("right side: Settings, Accounts, Help", () => {
    const order = [at('class="shell-actions"'), at('name="settings"'), at('name="circle-user"'), at('name="circle-help"')];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(markup).not.toContain("status-right");
  });

  test("there is one indicator, and no draft picker, status text or second button to get or send", () => {
    expect(markup.match(/<SyncIndicator/g)).toHaveLength(1);
    for (const gone of ["DraftPicker", "status-control", "StatusPopover", "save-indicator", "get-latest", '"Sync"', "Back up now"]) expect(src).not.toContain(gone);
  });

  test("a reader gets no indicator: the page passes none", () => {
    expect(markup).toContain("{#if indicator}");
    const page = readFileSync(new URL("../../src/routes/+page.svelte", import.meta.url), "utf8");
    expect(page).toContain('if (!lifecycle.currentDir || lifecycle.sourceMode !== "folder" || readerMode) return null;');
  });

  test("only the book switcher has a divider, rendered with it", () => {
    expect(markup).toMatch(
      /\{#if showBookSwitcher\}\s*<span class="divider" aria-hidden="true"><\/span>\s*<BookSwitcher[^\n]*\n\s*\{\/if\}/,
    );
    expect(markup.match(/class="divider"/g)).toHaveLength(1);
  });

  test("the indicator announces its words only when they change, never its tooltip", () => {
    const ind = readFileSync(new URL("../../src/lib/components/SyncIndicator.svelte", import.meta.url), "utf8");
    expect(ind).toContain('aria-live="polite" aria-atomic="true">{ind.text}</span>');
    expect(ind.match(/aria-live/g)).toHaveLength(1);
  });
});
