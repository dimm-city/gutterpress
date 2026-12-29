import { describe, expect, test } from "bun:test";
import { clear, peek, update } from "../../src/lib/routes/online-view-cache";

describe("online-view-cache", () => {
  test("a book's last comparison is kept, so reopening the tab paints at once", () => {
    clear();
    expect(peek("/a")).toBeUndefined();
    update("/a", { here: [], online: [] });
    expect(peek("/a")).toEqual({ here: [], online: [] });
    expect(peek("/b")).toBeUndefined();
    clear("/a");
    expect(peek("/a")).toBeUndefined();
  });
});
