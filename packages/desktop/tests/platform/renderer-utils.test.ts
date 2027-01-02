import { test, expect } from "bun:test";
import {
  errorText,
  friendlyFolderError,
  friendlyHostError,
  friendlyPreviewError,
} from "../../src/lib/errors";
import { relativeTime } from "../../src/lib/format";

// friendlyHostError is the single shared scrub of Electron's IPC error prefix
// (`Error invoking remote method '<ns:op>': ...`), used by LeftPanel and the
// ConflictChoicesDialog so a host error surfaces the underlying message, not the
// IPC plumbing. Pure string op — no node imports (§8).
test("errorText: what a failed call says, out of the route's envelope and the host's plumbing", () => {
  expect(errorText(new Error('{"message":"That version is no longer in this book"}'))).toBe("That version is no longer in this book");
  expect(errorText(new Error('{"message":"Error invoking remote method \'vcs:restore\': Error: boom"}'))).toBe("boom");
  expect(errorText("not an Error")).toBe("not an Error");
});

test("friendlyHostError strips the IPC remote-method prefix", () => {
  expect(
    friendlyHostError("Error invoking remote method 'app:openFolder': boom"),
  ).toBe("boom");
});

test("friendlyHostError also strips a nested 'Error:' after the prefix", () => {
  expect(
    friendlyHostError(
      "Error invoking remote method 'git:commit': Error: nothing to commit",
    ),
  ).toBe("nothing to commit");
});

test("friendlyHostError leaves a plain message untouched", () => {
  expect(friendlyHostError("nothing to commit")).toBe("nothing to commit");
  expect(friendlyHostError("")).toBe("");
});

test("friendlyFolderError gives repair guidance for malformed manifest.yaml", () => {
  expect(
    friendlyFolderError(
      'Preview server failed to start: Invalid YAML in "/books/example/manifest.yaml" at line 3, column 1: Tabs are not allowed as indentation',
    ),
  ).toBe(
    "This book's manifest has invalid YAML at line 3, column 1. Fix that entry and try again.",
  );
});

test("a manifest with two takes of a setting points at manifest.yaml, not a YAML position", () => {
  const raw =
    'Preview server failed to start: "/books/example/manifest.yaml" has two takes of a setting — yours and the online copy\'s — left by getting the latest changes. Open it, keep the one you want and delete the marker lines.';
  expect(friendlyPreviewError(raw)).toMatchObject({
    title: "This book's settings have two takes.",
    message: expect.stringContaining("open manifest.yaml"),
  });
  expect(friendlyFolderError(raw)).toContain("two takes of a setting");
});

test("friendlyPreviewError explains obsolete manifest fields without closing the folder", () => {
  expect(
    friendlyPreviewError(
      "Error invoking remote method 'api:preview': Error: Preview server failed to start: Manifest field(s) `source.assets` are no longer supported - remove them.",
    ),
  ).toMatchObject({
    title: "This book uses an outdated manifest setting.",
    message: expect.stringContaining("Remove the source.assets block"),
  });
});

test("friendlyPreviewError preserves missing-file details for the repair view", () => {
  const result = friendlyPreviewError(
    "Missing stylesheet: /books/example/css/missing.css\nCheck the path.",
  );
  expect(result.title).toBe("A file needed by the preview is missing.");
  expect(result.details).toContain("/books/example/css/missing.css");
});

// relativeTime renders a coarse "time ago" string for snapshot timestamps.
test("relativeTime returns 'just now' under a minute", () => {
  expect(relativeTime(Date.now())).toBe("just now");
  expect(relativeTime(Date.now() - 20_000)).toBe("just now");
});

test("relativeTime pluralizes minutes and hours", () => {
  expect(relativeTime(Date.now() - 60_000)).toBe("1 min ago");
  expect(relativeTime(Date.now() - 5 * 60_000)).toBe("5 mins ago");
  expect(relativeTime(Date.now() - 60 * 60_000)).toBe("1 hr ago");
  expect(relativeTime(Date.now() - 3 * 60 * 60_000)).toBe("3 hrs ago");
});

test("relativeTime pluralizes days up to two weeks", () => {
  expect(relativeTime(Date.now() - 24 * 60 * 60_000)).toBe("1 day ago");
  expect(relativeTime(Date.now() - 3 * 24 * 60 * 60_000)).toBe("3 days ago");
});

test("relativeTime falls back to a locale date past two weeks", () => {
  const ms = Date.now() - 30 * 24 * 60 * 60_000;
  expect(relativeTime(ms)).toBe(new Date(ms).toLocaleDateString());
});
