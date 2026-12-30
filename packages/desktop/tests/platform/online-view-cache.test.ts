import { describe, expect, test } from "bun:test";
import { clear, keepPicks, peek, picks, update } from "../../src/lib/routes/online-view-cache";

describe("online-view-cache", () => {
  test("a book's last comparison is kept, so reopening the tab paints at once", () => {
    clear();
    expect(peek("/a")).toBeUndefined();
    update("/a", { files: [] });
    expect(peek("/a")).toEqual({ files: [] });
    expect(peek("/b")).toBeUndefined();
    clear("/a");
    expect(peek("/a")).toBeUndefined();
  });

  test("what was picked is kept too, for the online copy and for each draft apart", () => {
    const mine = { "a.md": { seen: "1 2", keep: ["mine" as const] } };
    keepPicks("/a", mine);
    expect(picks("/a")).toEqual(mine);
    expect(picks("/a", "Second-edition")).toEqual({});
    expect(picks("/b")).toEqual({});
  });
});
