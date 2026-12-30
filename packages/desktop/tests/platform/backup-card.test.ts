import { describe, expect, test } from "bun:test";
import { problemCopy, repairSetAsideText, type ProblemInput } from "../../src/lib/routes/backup-card";
import { versionTitle } from "../../src/lib/routes/version-timeline";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const DAY = 24 * 60 * 60_000;
const base: ProblemInput = { cause: "sign-in", github: true, again: true, now: NOW, waiting: 0, others: [] };
const copy = (o: Partial<ProblemInput>) => problemCopy({ ...base, ...o });

describe("problemCopy: the cause, the risk and the real numbers", () => {
  test("the frame's sentence: a sign-in that ran out, four days waiting, Grace can't see them", () => {
    expect(copy({ lastSentAt: NOW - 4 * DAY - 60_000, waiting: 3, others: ["Grace"] })).toEqual({
      title: "Sign in to GitHub again",
      text: "Your sign-in to GitHub no longer works. Until you sign in, 4 days of work are only on this computer and Grace can't see them.",
    });
  });
  test("one day reads in the singular; under a day, the waiting chapters are 'your latest changes'", () => {
    expect(copy({ lastSentAt: NOW - DAY, waiting: 1, others: ["Grace"] }).text).toContain("1 day of work is only on this computer and Grace can't see it.");
    expect(copy({ lastSentAt: NOW - 3_600_000, waiting: 2 }).text).toContain("Until you sign in, your latest changes are only on this computer.");
  });
  test("nothing waiting: the work is safe, nothing more", () => {
    expect(copy({ lastSentAt: NOW - 3_600_000 }).text).toBe("Your sign-in to GitHub no longer works. Your work is safe on this computer.");
  });
  test("two others are named, more are 'the others'", () => {
    expect(copy({ waiting: 1, others: ["Grace", "Ada"] }).text).toContain("and Grace and Ada can't see them.");
    expect(copy({ waiting: 1, others: ["Grace", "Ada", "Lu"] }).text).toContain("and the others can't see them.");
  });
  test("a first sign-in is not 'again', and another service is named by its address", () => {
    expect(copy({ again: false, github: false, host: "git.example.com" })).toMatchObject({
      title: "Sign in to git.example.com",
      text: expect.stringMatching(/^git\.example\.com needs you to sign in before Gutterpress can send\./),
    });
    expect(copy({ github: false, host: null }).title).toBe("Sign in again");
  });
  test("each cause has its own title and says what is at risk in its own terms", () => {
    const late = { lastSentAt: NOW - 2 * DAY, waiting: 1 };
    expect(copy({ ...late, cause: "not-found" })).toMatchObject({ title: "Can't find the online copy", text: expect.stringContaining("On GitHub, signing in again often fixes this. Until this is fixed, 2 days of work are") });
    expect(copy({ ...late, cause: "not-found", github: false }).text).not.toContain("GitHub");
    expect(copy({ ...late, cause: "offline" })).toMatchObject({ title: "You're offline", text: expect.stringContaining("Until you're back online, 2 days of work are") });
    expect(copy({ ...late, cause: "failing", message: "The online copy refused the changes" }).text).toBe("The online copy refused the changes. Until this is fixed, 2 days of work are only on this computer.");
    expect(copy({ cause: "switch-paused" }).title).toBe("Switching drafts didn't finish");
    expect(copy({ cause: "versions" }).title).toBe("Versions aren't being saved");
  });
  test("the host's reassurance and advice are not said twice", () => {
    expect(copy({ cause: "failing", message: "Sending didn't finish. Your work is saved on this computer — please try again." }).text).toBe("Sending didn't finish. Your work is safe on this computer.");
    expect(copy({ cause: "failing", message: "Your work is saved on this computer, please try again." }).text).toBe("Gutterpress couldn't send just now. Your work is safe on this computer.");
  });
  test("a technical message never shows: the plain fallback does", () => {
    expect(copy({ cause: "failing", message: "ENOENT: /x/y/z at a.js:1:2" }).text).toBe("Gutterpress couldn't send just now. Your work is safe on this computer.");
    expect(copy({ cause: "save-failed", message: "EACCES: permission denied, open '/b/chapter-01.md'" }).text).toBe("Your latest changes couldn't be saved to this computer. Keep Gutterpress open until they are.");
    expect(copy({ cause: "save-failed", message: "The disk is full" }).text).toContain("saved to this computer. The disk is full. Keep");
  });
  test("saving and versions problems say nothing about sending", () => {
    for (const cause of ["save-failed", "versions", "switch-paused"] as const) expect(copy({ cause, lastSentAt: NOW - 5 * DAY, waiting: 3, others: ["Grace"] }).text).not.toMatch(/days of work|Grace/);
  });
});

describe("repairSetAsideText", () => {
  test("names the drafts and versions that exist only here, and points to the repair copies", () => {
    const t = repairSetAsideText({ revisions: ["Second-edition"], versions: 3 });
    expect(t).toContain('1 draft ("Second edition") and 3 versions');
    expect(t).toContain("only on this computer");
    expect(t).toContain("safety folder outside your book");
    expect(t).not.toContain("Saved copies");
  });
  test("says nothing is lost when everything is online, and stays generic without a preview", () => {
    expect(repairSetAsideText({ revisions: [], versions: 0 })).toContain("nothing would be lost");
    const g = repairSetAsideText(null);
    expect(g).toContain("Anything that exists only on this computer");
    expect(g).toContain("safety folder");
  });
  test("one version reads in the singular", () => {
    expect(repairSetAsideText({ revisions: [], versions: 1 })).toContain("1 version that is only");
  });
});

describe("version row copy", () => {
  test("the author's note is the title, else the plain label", () => {
    expect(versionTitle("Sent to printer")).toBe("Sent to printer");
    expect(versionTitle("Automatic version")).toBe("Automatic version");
    expect(versionTitle("Saved a version")).toBe("Version saved by you");
  });
});
