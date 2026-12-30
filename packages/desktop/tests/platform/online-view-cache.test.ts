import { describe, expect, test } from "bun:test";
import { keepPicks, picks } from "../../src/lib/routes/online-view-cache";

describe("online-view-cache", () => {
  test("what was picked is kept, for the online copy and for each draft apart", () => {
    const mine = { "a.md": { seen: "1 2", keep: ["mine" as const] } };
    keepPicks("/a", mine);
    expect(picks("/a")).toEqual(mine);
    expect(picks("/a", "Second-edition")).toEqual({});
    expect(picks("/b")).toEqual({});
  });
});
