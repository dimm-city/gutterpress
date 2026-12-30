/**
 * Route-level coverage for the Versions view's data (#408):
 *  - `vcs/list-snapshots-page` describes each version (backed-up flag) for a
 *    versioned book and passes a plain folder's page through untouched;
 *  - `vcs/version-changes` validates the id, then lists one version's
 *    changed files;
 *  - `vcs/online-versions` forwards to the lib with the host's token store;
 *  - `vcs/review-online` forwards to the lib with the host's token store, and
 *    the other review routes validate the draft, the paths and the ids first;
 *  - `vcs/compare-file` validates the id and the path before the lib sees
 *    them;
 *  - `vcs/open-version-preview` / `close-version-preview` reach the host's
 *    version-preview seam.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { isHttpError } from "@sveltejs/kit";
import { registerHostServices, type HostServices } from "../../electron/server-bridge/host-services";
import { makeHostServices } from "../support/host-services-fake";
import { setLibForTests, type LibModule } from "../../src/routes/api/_lib/route";
import { POST as listSnapshotsPage } from "../../src/routes/api/vcs/list-snapshots-page/+server";
import { POST as onlineVersions } from "../../src/routes/api/vcs/online-versions/+server";
import { POST as reviewOnline } from "../../src/routes/api/vcs/review-online/+server";
import { POST as reviewDraft } from "../../src/routes/api/vcs/review-draft/+server";
import { POST as reviewFile } from "../../src/routes/api/vcs/review-file/+server";
import { GET as reviewPicture } from "../../src/routes/api/vcs/review-picture/+server";
import { POST as putFilesBack } from "../../src/routes/api/vcs/put-files-back/+server";
import { POST as bringInDraft } from "../../src/routes/api/vcs/bring-in-draft/+server";
import { POST as versionsLost } from "../../src/routes/api/vcs/versions-lost/+server";
import { POST as versionChanges } from "../../src/routes/api/vcs/version-changes/+server";
import { POST as compareFile } from "../../src/routes/api/vcs/compare-file/+server";
import { POST as openVersionPreview } from "../../src/routes/api/vcs/open-version-preview/+server";
import { POST as closeVersionPreview } from "../../src/routes/api/vcs/close-version-preview/+server";

const SHA = "a".repeat(40);

function request(body?: unknown): Request {
  return new Request("http://local.test", {
    method: "POST",
    body: JSON.stringify(body ?? {}),
    headers: { "content-type": "application/json" },
  });
}

async function caught(p: Promise<unknown>): Promise<{ status: number; message: unknown }> {
  try {
    await p;
    throw new Error("expected the promise to reject, but it resolved");
  } catch (e) {
    if (!isHttpError(e)) throw e;
    return { status: e.status, message: (e.body as { message?: unknown }).message };
  }
}

function openProject(overrides: Parameters<typeof makeHostServices>[0] = {}): HostServices {
  const services = makeHostServices({
    fsGuard: { projectRoots: () => ["/abs/project"], readOnlyRoots: () => [] as string[] },
    ...overrides,
  });
  registerHostServices(services);
  return services;
}

function fakeLib(lib: Record<string, unknown>): void {
  setLibForTests(lib as Partial<LibModule>);
}

afterEach(() => {
  registerHostServices(undefined as unknown as HostServices);
  setLibForTests(null);
});

const entry = { id: SHA, message: "Version saved by you", timestamp: 1 };

describe("POST /api/vcs/list-snapshots-page", () => {
  test("describes each version of a versioned book", async () => {
    openProject();
    const described: string[] = [];
    fakeLib({
      detectProjectSource: async () => ({ type: "local-git-folder", path: "/abs/project", repoRoot: "/abs/project", subPath: "" }),
      providerFor: () => ({ listHistoryPage: async () => ({ entries: [entry], hasMore: false }) }),
      describeVersions: async (dir: string, entries: Array<{ id: string }>) => {
        described.push(dir, ...entries.map((e) => e.id));
        return entries.map((e) => ({ ...e, backedUp: false }));
      },
    });
    const res = await listSnapshotsPage({ request: request({ projectDir: "/abs/project" }) } as never);
    const page = await res.json();
    expect(described).toEqual(["/abs/project", SHA]);
    expect(page.entries[0].backedUp).toBe(false);
  });

  test("another revision's page: listed and described by its name; an empty name is refused", async () => {
    openProject();
    const asked: unknown[] = [];
    fakeLib({
      detectProjectSource: async () => ({ type: "local-git-folder", path: "/abs/project", repoRoot: "/abs/project", subPath: "" }),
      providerFor: () => ({ listHistoryPage: async (_dir: string, options: unknown) => (asked.push(options), { entries: [entry], hasMore: false }) }),
      describeVersions: async (_dir: string, entries: unknown, revision?: string) => (asked.push(revision), entries),
    });
    const res = await listSnapshotsPage({ request: request({ projectDir: "/abs/project", revision: "second-edition" }) } as never);
    expect((await res.json()).entries).toHaveLength(1);
    expect(asked).toEqual([{ revision: "second-edition" }, "second-edition"]);
    const status = await Promise.resolve(listSnapshotsPage({ request: request({ projectDir: "/abs/project", revision: "" }) } as never)).then((r) => r.status, (e) => e.status);
    expect(status).toBe(400);
  });

  test("a plain folder's page passes through without describing", async () => {
    openProject();
    fakeLib({
      detectProjectSource: async () => ({ type: "local-folder", path: "/abs/project" }),
      providerFor: () => ({ listHistoryPage: async () => ({ entries: [], hasMore: false }) }),
      describeVersions: async () => {
        throw new Error("must not be called");
      },
    });
    const res = await listSnapshotsPage({ request: request({ projectDir: "/abs/project" }) } as never);
    expect(await res.json()).toEqual({ entries: [], hasMore: false });
  });
});

describe("POST /api/vcs/version-changes", () => {
  test("400 on a bad id; otherwise lists that one version's changed files", async () => {
    openProject();
    const calls: unknown[] = [];
    const changes = { files: [{ path: "a.md", kind: "changed", hint: "1 paragraph changed", text: true }], more: 0 };
    fakeLib({
      listVersionChanges: async (...args: unknown[]) => {
        calls.push(args);
        return changes;
      },
    });
    for (const id of ["abc", undefined, 42]) {
      const { status } = await caught(versionChanges({ request: request({ projectDir: "/abs/project", id }) } as never));
      expect(status).toBe(400);
    }
    expect(calls).toEqual([]);
    const res = await versionChanges({ request: request({ projectDir: "/abs/project", id: SHA }) } as never);
    expect(await res.json()).toEqual(changes);
    expect(calls).toEqual([["/abs/project", SHA]]);
  });
});

describe("POST /api/vcs/online-versions", () => {
  test("forwards to lib.listOnlineVersions with the host's token store", async () => {
    const services = openProject();
    let seen: unknown = null;
    fakeLib({
      listOnlineVersions: async (options: unknown) => {
        seen = options;
        return { entries: [], reason: "offline" };
      },
    });
    const res = await onlineVersions({ request: request({ projectDir: "/abs/project" }) } as never);
    expect(await res.json()).toEqual({ entries: [], reason: "offline" });
    expect((seen as { projectDir: string }).projectDir).toBe("/abs/project");
    expect((seen as { tokenStore: unknown }).tokenStore).toBe(services.remote.tokenStore);
    // Shares the revision list's online check when it is this recent.
    expect((seen as { maxAgeMs: number }).maxAgeMs).toBe(20_000);
  });

  test("maxAgeMs: 0 asks for a real check", async () => {
    openProject();
    let seen: { maxAgeMs: number } | null = null;
    fakeLib({ listOnlineVersions: async (o: { maxAgeMs: number }) => ((seen = o), { entries: [] }) });
    await onlineVersions({ request: request({ projectDir: "/abs/project", maxAgeMs: 0 }) } as never);
    expect(seen!.maxAgeMs).toBe(0);
  });
});

describe("the review routes: what differs, and what to do with it", () => {
  const DIR = "/abs/project";
  const BAD_PATHS = ["", "/etc/passwd", "../x.md", "C:\\x.md", undefined];
  const post = (route: unknown, body: Record<string, unknown>) =>
    (route as (e: never) => Promise<Response>)({ request: request({ projectDir: DIR, ...body }) } as never).then((r) => r.json());
  const status = (route: unknown, body: Record<string, unknown>) => caught(post(route, body)).then((c) => c.status);

  test("review-online forwards with the host's token store", async () => {
    const services = openProject();
    let seen: Record<string, unknown> = {};
    fakeLib({ reviewOnline: async (o: typeof seen) => ((seen = o), { files: [] }) });
    expect(await post(reviewOnline, {})).toEqual({ files: [] });
    expect(seen).toEqual({ projectDir: DIR, tokenStore: services.remote.tokenStore, maxAgeMs: 20_000 });
  });

  test("review-draft needs a draft; review-file and versions-lost forward what they were asked about", async () => {
    openProject();
    const calls: unknown[] = [];
    const note = (name: string, answer: unknown) => async (...args: unknown[]) => (calls.push([name, ...args]), answer);
    fakeLib({ reviewDraft: note("draft", []), reviewFile: note("file", { binary: true }), versionsLostByDeleting: note("lost", { here: 0, everywhere: 2 }) });
    expect(await status(reviewDraft, {})).toBe(400);
    expect(await status(versionsLost, { name: " " })).toBe(400);
    for (const path of BAD_PATHS) expect(await status(reviewFile, { path })).toBe(400);
    expect(calls).toEqual([]);
    await post(reviewDraft, { draft: "main", online: true });
    await post(reviewFile, { path: "a.md", draft: "Second-edition" });
    expect(await post(versionsLost, { name: "Second-edition" })).toEqual({ here: 0, everywhere: 2 });
    expect(calls).toEqual([["draft", DIR, { draft: "main", online: true }], ["file", DIR, "a.md", { draft: "Second-edition" }], ["lost", DIR, "Second-edition"]]);
  });

  test("review-picture serves one side of a picture, and nothing else", async () => {
    openProject();
    fakeLib({ readReviewFile: async (_d: string, path: string, side: string) => (path === "gone.png" ? null : new TextEncoder().encode(side)) });
    const get = (path: string, side = "theirs") => reviewPicture({ url: new URL(`http://local.test/?${new URLSearchParams({ projectDir: DIR, path, side })}`) } as never);
    const res = await get("art/cover.png", "mine");
    expect([res.headers.get("content-type"), await res.text()]).toEqual(["image/png", "mine"]);
    expect((await caught(get("chapter-01.md"))).status).toBe(415);
    expect((await caught(get("gone.png"))).status).toBe(404);
    expect((await caught(get("../cover.png"))).status).toBe(400);
  });

  test("putting files back and bringing a draft in check what they are given, then the status is asked again", async () => {
    const checked: string[] = [];
    openProject({ vcs: { refreshOnlineStatus: (dir: string) => checked.push(dir) } } as never);
    const calls: Record<string, unknown>[] = [];
    const note = (answer: unknown) => async (o: Record<string, unknown>) => (calls.push(o), answer);
    fakeLib({ putFilesBack: note({ before: SHA }), bringInDraft: note({ status: "done", filesChanged: 2 }) });
    for (const path of BAD_PATHS) expect(await status(putFilesBack, { files: ["a.md", path] })).toBe(400);
    expect(await status(putFilesBack, { files: [] })).toBe(400);
    expect(await status(putFilesBack, { files: ["a.md"], from: "HEAD" })).toBe(400);
    expect(await status(bringInDraft, {})).toBe(400);
    expect(await status(bringInDraft, { draft: "main", choices: [{ path: "a.md", mine: SHA, online: SHA, use: "theirs" }] })).toBe(400);
    expect([calls, checked]).toEqual([[], []]);
    expect(await post(putFilesBack, { files: ["a.md"], from: SHA })).toEqual({ before: SHA });
    const choices = [{ path: "a.md", mine: SHA, online: SHA, use: "mine" }];
    expect(await post(bringInDraft, { draft: "main", choices })).toEqual({ status: "done", filesChanged: 2 });
    expect(calls).toMatchObject([{ projectDir: DIR, files: ["a.md"], from: SHA }, { projectDir: DIR, draft: "main", choices }]);
    expect(checked).toEqual([DIR, DIR]);
  });
});

describe("POST /api/vcs/compare-file", () => {
  test("400 on a bad id or a path outside the book; otherwise forwards", async () => {
    openProject();
    const calls: unknown[] = [];
    fakeLib({
      compareVersionFile: async (...args: unknown[]) => {
        calls.push(args);
        return { binary: false, before: "a", after: "b" };
      },
    });
    for (const id of ["abc", undefined, 42]) {
      const { status } = await caught(compareFile({ request: request({ projectDir: "/abs/project", id, path: "a.md" }) } as never));
      expect(status).toBe(400);
    }
    for (const path of ["", "  ", "/etc/passwd", "../x.md", "a/../../x.md", "C:\\x.md", undefined]) {
      const { status, message } = await caught(compareFile({ request: request({ projectDir: "/abs/project", id: SHA, path }) } as never));
      expect(status).toBe(400);
      expect(message).toBe("vcs/compare-file requires a file path inside the book");
    }
    for (const base of ["now", 1]) {
      const { status } = await caught(compareFile({ request: request({ projectDir: "/abs/project", id: SHA, path: "a.md", base }) } as never));
      expect(status).toBe(400);
    }
    expect(calls).toEqual([]);
    const res = await compareFile({ request: request({ projectDir: "/abs/project", id: SHA, path: "chapters/a.md" }) } as never);
    expect(await res.json()).toEqual({ binary: false, before: "a", after: "b" });
    await compareFile({ request: request({ projectDir: "/abs/project", id: SHA, path: "a.md", base: "current" }) } as never);
    // No base: what the version changed.
    expect(calls).toEqual([
      ["/abs/project", SHA, "chapters/a.md", "previous"],
      ["/abs/project", SHA, "a.md", "current"],
    ]);
  });
});

describe("POST /api/vcs/open-version-preview + close-version-preview", () => {
  test("open validates the id and returns the host's URL; close reaches the host", async () => {
    const opened: Array<[string, string]> = [];
    let closed = 0;
    openProject({
      vcs: {
        openVersionPreview: async (dir: string, id: string) => {
          opened.push([dir, id]);
          return { url: "http://127.0.0.1:4242" };
        },
        closeVersionPreview: async () => {
          closed++;
        },
      },
    });
    fakeLib({});
    const { status } = await caught(openVersionPreview({ request: request({ projectDir: "/abs/project", id: "nope" }) } as never));
    expect(status).toBe(400);
    const res = await openVersionPreview({ request: request({ projectDir: "/abs/project", id: SHA }) } as never);
    expect(await res.json()).toEqual({ url: "http://127.0.0.1:4242" });
    expect(opened).toEqual([["/abs/project", SHA]]);
    const closeRes = await closeVersionPreview({ request: request({}) } as never);
    expect(await closeRes.json()).toEqual({ closed: true });
    expect(closed).toBe(1);
  });
});
