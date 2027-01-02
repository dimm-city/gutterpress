/**
 * Route-level coverage for the Versions view's data (#408):
 *  - `vcs/list-snapshots-page` describes each version (backed-up flag) for a
 *    versioned book and passes a plain folder's page through untouched;
 *  - `vcs/version-changes` validates the id, then lists one version's
 *    changed files;
 *  - `vcs/online-compare` forwards to the lib with the host's token store,
 *    and `vcs/online-compare-file` validates the path first;
 *  - `vcs/compare-file` validates the id and the path before the lib sees
 *    them;
 *  - `vcs/compare-draft`, `compare-draft-file`, `combine-draft`,
 *    `restore-files`, `decide-passage` and `files-to-decide` validate what they
 *    are given, forward it with the author's identity, and re-check the online
 *    status after a change;
 *  - `vcs/open-version-preview` / `close-version-preview` reach the host's
 *    version-preview seam.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { isHttpError } from "@sveltejs/kit";
import { registerHostServices, type HostServices } from "../../electron/server-bridge/host-services";
import { makeHostServices } from "../support/host-services-fake";
import { setLibForTests, type LibModule } from "../../src/routes/api/_lib/route";
import { POST as listSnapshotsPage } from "../../src/routes/api/vcs/list-snapshots-page/+server";
import { POST as onlineCompare } from "../../src/routes/api/vcs/online-compare/+server";
import { POST as onlineCompareFile } from "../../src/routes/api/vcs/online-compare-file/+server";
import { POST as compareDraft } from "../../src/routes/api/vcs/compare-draft/+server";
import { POST as compareDraftFile } from "../../src/routes/api/vcs/compare-draft-file/+server";
import { POST as countNotInMain } from "../../src/routes/api/vcs/count-not-in-main/+server";
import { POST as combineDraft } from "../../src/routes/api/vcs/combine-draft/+server";
import { POST as restoreFiles } from "../../src/routes/api/vcs/restore-files/+server";
import { POST as decidePassage } from "../../src/routes/api/vcs/decide-passage/+server";
import { POST as filesToDecide } from "../../src/routes/api/vcs/files-to-decide/+server";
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
    const changes = [{ path: "a.md", kind: "changed" }];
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

describe("POST /api/vcs/online-compare + online-compare-file", () => {
  test("compare forwards with the host's token store; the file route validates the path, then forwards", async () => {
    const services = openProject();
    let seen: { projectDir: string; tokenStore: unknown; maxAgeMs: number; local: boolean } | null = null;
    const calls: unknown[] = [];
    fakeLib({
      compareWithOnline: async (o: typeof seen) => ((seen = o), { here: [], online: [] }),
      compareWithOnlineFile: async (...args: unknown[]) => (calls.push(args), { binary: false, online: "a", here: "b" }),
    });
    const res = await onlineCompare({ request: request({ projectDir: "/abs/project" }) } as never);
    expect(await res.json()).toEqual({ here: [], online: [] });
    expect(seen!.projectDir).toBe("/abs/project");
    expect(seen!.tokenStore).toBe(services.remote.tokenStore);
    expect(seen!.maxAgeMs).toBe(20_000);
    expect(seen!.local).toBe(false);
    await onlineCompare({ request: request({ projectDir: "/abs/project", local: true }) } as never);
    expect(seen!.local).toBe(true);
    for (const path of ["", "/etc/passwd", "../x.md", "C:\\x.md", undefined]) {
      const { status } = await caught(onlineCompareFile({ request: request({ projectDir: "/abs/project", path }) } as never));
      expect(status).toBe(400);
    }
    expect(calls).toEqual([]);
    const file = await onlineCompareFile({ request: request({ projectDir: "/abs/project", path: "chapters/a.md" }) } as never);
    expect(await file.json()).toEqual({ binary: false, online: "a", here: "b" });
    expect(calls).toEqual([["/abs/project", "chapters/a.md"]]);
  });
});

describe("POST /api/vcs/compare-file", () => {
  test("400 on a bad id or a path outside the book; otherwise forwards", async () => {
    openProject();
    const calls: unknown[] = [];
    fakeLib({
      compareVersionFile: async (...args: unknown[]) => {
        calls.push(args);
        return { binary: false, then: "a", now: "b" };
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
    expect(calls).toEqual([]);
    const res = await compareFile({ request: request({ projectDir: "/abs/project", id: SHA, path: "chapters/a.md" }) } as never);
    expect(await res.json()).toEqual({ binary: false, then: "a", now: "b" });
    expect(calls).toEqual([["/abs/project", SHA, "chapters/a.md"]]);
  });
});

/** Every spelling of a path that is not a file inside the book. */
const OUTSIDE = ["", "  ", "/etc/passwd", "../x.md", "a/../../x.md", "C:\\x.md", undefined, 3];
const PROJECT = "/abs/project";

describe("comparing drafts", () => {
  test("compare-draft forwards the draft asked for, or the open one", async () => {
    openProject();
    const calls: unknown[] = [];
    fakeLib({ compareWithMainDraft: async (...args: unknown[]) => (calls.push(args), { notInMain: [], newInMain: [] }) });
    const res = await compareDraft({ request: request({ projectDir: PROJECT }) } as never);
    expect(await res.json()).toEqual({ notInMain: [], newInMain: [] });
    await compareDraft({ request: request({ projectDir: PROJECT, draft: "Second-edition" }) } as never);
    expect(calls).toEqual([[PROJECT, undefined], [PROJECT, "Second-edition"]]);
    expect((await caught(compareDraft({ request: request({ projectDir: PROJECT, draft: 7 }) } as never))).status).toBe(400);
  });

  test("count-not-in-main answers for every draft of the book in one call", async () => {
    openProject();
    const calls: unknown[] = [];
    fakeLib({ countNotInMainDraft: async (...args: unknown[]) => (calls.push(args), { "Second-edition": 2, Notes: 0, Odd: null }) });
    const res = await countNotInMain({ request: request({ projectDir: PROJECT }) } as never);
    expect(await res.json()).toEqual({ "Second-edition": 2, Notes: 0, Odd: null });
    expect(calls).toEqual([[PROJECT]]);
  });

  test("compare-draft-file refuses a path outside the book, then forwards", async () => {
    openProject();
    const calls: unknown[] = [];
    fakeLib({ compareWithMainDraftFile: async (...args: unknown[]) => (calls.push(args), { binary: false, main: "a", draft: "b" }) });
    for (const path of OUTSIDE) {
      expect((await caught(compareDraftFile({ request: request({ projectDir: PROJECT, path }) } as never))).status).toBe(400);
    }
    expect(calls).toEqual([]);
    const res = await compareDraftFile({ request: request({ projectDir: PROJECT, path: "a.md" }) } as never);
    expect(await res.json()).toEqual({ binary: false, main: "a", draft: "b" });
    expect(calls).toEqual([[PROJECT, "a.md"]]);
  });

  test("files-to-decide forwards the project", async () => {
    openProject();
    fakeLib({ filesToDecide: async (dir: string) => [{ path: `${dir}!`, passages: [] }] });
    const res = await filesToDecide({ request: request({ projectDir: PROJECT }) } as never);
    expect(await res.json()).toEqual([{ path: `${PROJECT}!`, passages: [] }]);
  });
});

describe("operations that change the book's files", () => {
  /** Each route beside the lib operation it calls, and a body that is fine. */
  const operations = {
    combineDraft: { route: combineDraft, body: { from: "Second-edition", files: ["a.md"] } },
    restoreFiles: { route: restoreFiles, body: { files: ["a.md"], from: { version: SHA } } },
    decidePassage: { route: decidePassage, body: { path: "a.md", at: 0, yours: "one\n", other: "", keep: "one\n" } },
  };

  for (const [name, { route, body }] of Object.entries(operations)) {
    test(`${name}: the host's timers wait, the status is checked after, and the lib's own message comes through`, async () => {
      const order: unknown[] = [];
      openProject({
        vcs: {
          pauseTimers: () => order.push("pause"),
          resumeTimers: () => order.push("resume"),
          refreshOnlineStatus: () => order.push("status"),
        },
      });
      fakeLib({ [name]: async (options: unknown) => (order.push(options), undefined) });
      await route({ request: request({ projectDir: PROJECT, ...body }) } as never);
      expect(order).toMatchObject(["pause", { projectDir: PROJECT, ...body }, "resume", "status"]);

      order.length = 0;
      fakeLib({ [name]: async () => { throw new Error("That didn't finish, so your book's files were put back as they were."); } });
      const failure = await caught(route({ request: request({ projectDir: PROJECT, ...body }) } as never));
      expect(failure).toEqual({ status: 422, message: "That didn't finish, so your book's files were put back as they were." });
      expect(order).toEqual(["pause", "resume", "status"]);
    });
  }

  test("each refuses what it can't use before the lib sees it", async () => {
    openProject();
    fakeLib({}); // any call would fail with "is not a function", not a 400
    const refused: Array<[typeof combineDraft, Record<string, unknown>]> = [
      [combineDraft, {}],
      [combineDraft, { from: "  " }],
      [combineDraft, { from: "x", files: [] }],
      [restoreFiles, { files: [], from: { online: true } }],
      [restoreFiles, { from: { version: SHA } }],
      [restoreFiles, { files: null, from: { version: SHA.slice(0, 12) } }],
      [restoreFiles, { files: "a.md", from: { online: true } }],
      [restoreFiles, { files: ["a.md"] }],
      [restoreFiles, { files: ["a.md"], from: { version: "main" } }],
      [restoreFiles, { files: ["a.md"], from: { draft: "" } }],
      [decidePassage, { path: "a.md", at: 0, yours: "one", other: "two" }],
      [decidePassage, { path: "a.md", yours: "one", other: "two", keep: "one" }],
      ...OUTSIDE.flatMap((path): Array<[typeof combineDraft, Record<string, unknown>]> => [
        [combineDraft, { from: "x", files: ["ok.md", path] }],
        [restoreFiles, { files: ["ok.md", path], from: { online: true } }],
        [decidePassage, { path, at: 0, yours: "", other: "", keep: "" }],
      ]),
    ];
    for (const [route, body] of refused) {
      expect([body, (await caught(route({ request: request({ projectDir: PROJECT, ...body }) } as never))).status]).toEqual([body, 400]);
    }
  });

  test("combine-draft without files brings everything", async () => {
    openProject();
    let seen: Record<string, unknown> = {};
    fakeLib({ combineDraft: async (o: Record<string, unknown>) => (seen = o, { filesChanged: true, combinedFiles: [], keptBothFiles: [] }) });
    const res = await combineDraft({ request: request({ projectDir: PROJECT, from: "main" }) } as never);
    expect(await res.json()).toEqual({ filesChanged: true, combinedFiles: [], keptBothFiles: [] });
    expect("files" in seen).toBe(false);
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
