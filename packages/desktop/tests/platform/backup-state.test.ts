import { describe, expect, test } from "bun:test";
import { onlineCopyName } from "../../src/lib/backup-state";

describe("onlineCopyName", () => {
  test("drops the scheme and the .git suffix", () => {
    expect(onlineCopyName("https://github.com/ada/harbor-lights.git")).toBe("github.com/ada/harbor-lights");
    expect(onlineCopyName("https://git.example.com/team/book/")).toBe("git.example.com/team/book");
  });

  test("drops a user name in the address", () => {
    expect(onlineCopyName("https://ada@dev.azure.com/org/proj/_git/book")).toBe("dev.azure.com/org/proj/_git/book");
  });
});
