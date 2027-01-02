/**
 * The Changes, History and Drafts screen, as pure rules: which tab the
 * status opens, what each group holds and which one button is blue, whose the
 * two takes are, and what a draft's line says.
 */
import { describe, expect, test } from "bun:test";
import {
  changeGroups,
  copiedText,
  draftGroups,
  draftKept,
  draftsInOrder,
  lastSaved,
  sendUpTo,
  unsentRows,
  firstLine,
  restoreAsk,
  tabForStatus,
  takeWords,
  type ChangesInput,
} from "../../src/lib/routes/changes-screen";
import type { ComparedFile, FileToDecide, Revision, VersionEntry } from "../../src/lib/api";
import { statusLine, type StatusKey, type StatusLineInput } from "../../src/lib/save-status";

const NOW = Date.parse("2026-11-07T12:00:00Z");
const file = (path: string, more: Partial<ComparedFile> = {}): ComparedFile => ({ path, kind: "changed", ...more });
const decide = (path: string, n = 1, from?: FileToDecide["from"]): FileToDecide => ({
  path,
  passages: Array.from({ length: n }, () => ({ yours: "a\n", other: "b\n" })),
  ...(from && { from }),
});
const groups = (o: Partial<ChangesInput>) =>
  changeGroups({ draft: null, decide: [], online: { here: [], online: [] }, main: null, status: "backed-up", blocked: false, now: NOW, ...o });
const shape = (o: Partial<ChangesInput>) => groups(o).map((g) => [g.title, g.rows.map((r) => r.path), g.button?.label ?? null]);
/** The one blue button. */
const blue = (o: Partial<ChangesInput>) => groups(o).filter((g) => g.button?.primary).map((g) => g.key);

const status = (o: Partial<StatusLineInput>) =>
  statusLine({
    savePhase: "clean", autoSave: true, forceSaving: false, versionsProblem: null, backup: null, hasRemote: true,
    backingUp: false, classified: true, checked: true, now: NOW, ...o,
  });

describe("the tab the status opens", () => {
  test("every state leads somewhere that can act on it; the three about saving keep their panel", () => {
    const expected: Record<StatusKey, ReturnType<typeof tabForStatus>> = {
      saving: null, unsaved: null, "save-failed": null,
      "no-history": "versions", "versions-failing": "versions",
      "switch-paused": "drafts",
      decide: "changes", offline: "changes", "sign-in": "changes", "not-found": "changes", paused: "changes",
      "own-tools": "changes", behind: "changes", "behind-ahead": "changes", ahead: "changes", "backing-up": "changes",
      checking: "changes", "backed-up": "changes", "nothing-new": "changes", "no-online": "changes", unknown: "changes",
    };
    for (const [key, tab] of Object.entries(expected)) expect([key, tabForStatus(key as StatusKey)]).toEqual([key, tab]);
  });
});

describe("the one line at the top when something has to happen first", () => {
  const offline = status({ backup: { state: "offline" } });
  test("its words and its button are the status's own", () => {
    expect(firstLine("changes", offline)).toMatchObject({ headline: "You're offline", primary: { label: "Try again" } });
    expect(firstLine("changes", status({ backup: { state: "auth" } }))).toMatchObject({ headline: "Sign in to send", primary: { label: "Sign in" } });
    expect(firstLine("changes", status({ hasRemote: false, backup: null }))).toMatchObject({ headline: "Not online yet", primary: { label: "Put this book online…" } });
  });
  test("what stops sending shows on Changes only", () => {
    expect(firstLine("versions", offline)).toBeNull();
    expect(firstLine("drafts", offline)).toBeNull();
  });
  test("no version history shows on all three; failing versions on History", () => {
    const off = status({ hasRemote: false, noHistory: true });
    for (const tab of ["changes", "versions", "drafts"] as const) expect(firstLine(tab, off)).toMatchObject({ headline: "No version history", primary: { label: "Turn on version history" } });
    const failing = status({ versionsProblem: { message: null } });
    expect(firstLine("versions", failing)).toMatchObject({ headline: "Versions need attention", primary: { label: "Save a version" } });
    expect(firstLine("changes", failing)).toBeNull();
  });
  test("nothing in the way, no line", () => {
    for (const s of [status({ backup: { state: "synced", behind: true, ahead: 1 } }), status({ decide: 2 }), status({ backingUp: true })]) {
      expect(firstLine("changes", s)).toBeNull();
    }
  });
});

describe("Changes on the Main draft", () => {
  const online = { here: [file("a.md"), file("b.md")], online: [file("b.md", { author: "Grace", at: NOW - 10 * 60_000 })] };
  test("new online first with Get, then not online yet with Send; a group with no files is not there", () => {
    expect(shape({ online })).toEqual([["New changes online", ["b.md"], "Get"], ["Not online yet", ["a.md", "b.md"], "Send"]]);
    expect(shape({ online: { here: [file("a.md")], online: [] } })).toEqual([["Not online yet", ["a.md"], "Send"]]);
    expect(shape({})).toEqual([]);
  });
  test("who changed it online, when, and the names over the two texts", () => {
    const [incoming, outgoing] = groups({ online });
    expect(incoming!.rows[0]).toMatchObject({ meta: "Grace · 10 min ago", labels: ["Yours now", "Grace’s"], clash: true });
    expect(incoming!.rows[0]!.restore).toBeUndefined();
    expect(outgoing!.rows[0]).toMatchObject({ labels: ["Online", "Yours"], clash: false, restore: { from: { online: true }, to: "how it is online" } });
    expect(groups({ online: { here: [], online: [file("b.md")] } })[0]!.rows[0]).toMatchObject({ meta: "", labels: ["Yours now", "Online"] });
  });
  test("Get, then decide, then Send: one blue button at a time, and Send waits for both", () => {
    expect(blue({ online })).toEqual(["get"]);
    expect(groups({ online })[1]!.button).toMatchObject({ enabled: false, why: "Get the new changes first" });
    const deciding = { decide: [decide("b.md")], online: { here: [file("a.md"), file("b.md")], online: [] } };
    expect(blue(deciding)).toEqual([]);
    expect(groups(deciding)[1]!.button).toMatchObject({ enabled: false });
    expect(blue({ online: { here: [file("a.md")], online: [] } })).toEqual(["send"]);
  });
  test("passages to decide come first, counted by passage, and leave the files below", () => {
    const o = { decide: [decide("b.md", 2), decide("c.md")], online: { here: [file("a.md"), file("b.md")], online: [] } };
    expect(shape(o)).toEqual([["3 passages to decide", ["b.md", "c.md"], null], ["Not online yet", ["a.md"], "Send"]]);
    expect(groups({ decide: [decide("b.md")] })[0]).toMatchObject({ title: "1 passage to decide", warn: true });
  });
  test("a line at the top greys both and turns neither blue", () => {
    expect(blue({ online, blocked: true })).toEqual([]);
    expect(groups({ online, blocked: true }).every((g) => !g.button!.enabled)).toBe(true);
  });
  test("no online copy: no lists", () => expect(shape({ online: null, status: "no-online", blocked: true })).toEqual([]));
  test("never sent, or ahead with every file the same: Send is still there", () => {
    expect(groups({ online: { here: null, online: [] } })[0]).toMatchObject({ title: "Not online yet", rows: [], note: "This draft isn't online yet, so all of it will be sent.", button: { primary: true } });
    expect(shape({ status: "ahead" })).toEqual([["Not online yet", [], "Send"]]);
    expect(shape({ status: "behind" })).toEqual([]);
  });
});

describe("Changes on any other draft", () => {
  const main = { newInMain: [file("a.md"), file("t.md")], notInMain: [file("a.md"), file("b.md")] };
  const o = { draft: "Second edition", main, online: null };
  test("new in the Main draft with Get, not in the Main draft with no button", () => {
    expect(shape(o)).toEqual([["New in the Main draft", ["a.md", "t.md"], "Get"], ["Not in the Main draft", ["a.md", "b.md"], null]]);
    expect(blue(o)).toEqual(["get-main"]);
    const [incoming, outgoing] = groups(o);
    expect(incoming!.rows[0]).toMatchObject({ labels: ["Second edition", "Main draft"], clash: true });
    expect(outgoing!.rows[0]).toMatchObject({ labels: ["Main draft", "Second edition"], clash: true, restore: { from: { draft: "main" }, to: "how it is in the Main draft" } });
    expect(outgoing!.rows[1]!.clash).toBe(false);
  });
  test("the draft's own online changes come first, and one button is blue", () => {
    const all = { ...o, online: { here: [file("b.md")], online: [file("z.md")] } };
    expect(groups(all).map((g) => g.key)).toEqual(["get", "send", "get-main", "not-in-main"]);
    expect(blue(all)).toEqual(["get"]);
    expect(blue({ ...all, online: { here: [file("b.md")], online: [] } })).toEqual(["get-main"]);
  });
  test("offline, the Main draft's changes can still be brought in", () => {
    const g = groups({ ...o, online: { here: [file("b.md")], online: [] }, blocked: true });
    expect(g.find((x) => x.key === "get-main")!.button).toMatchObject({ enabled: true, primary: false });
  });
  test("a file to decide leaves the lists of what goes out", () => {
    expect(shape({ ...o, decide: [decide("a.md")] }).at(-1)).toEqual(["Not in the Main draft", ["b.md"], null]);
  });
});

describe("whose the two takes are", () => {
  const both = { yours: "a\n", other: "b\n" };
  test("the online copy's, the Main draft's, a draft's", () => {
    expect(takeWords(both)).toEqual({ yours: "Your take", other: "Online take", keepYours: "Keep yours", keepOther: "Keep online", both: true });
    expect(takeWords(both, { yours: "Second-edition", other: "main" })).toEqual({ yours: "Your take", other: "Main draft’s take", keepYours: "Keep yours", keepOther: "Keep Main draft’s", both: true });
    expect(takeWords(both, { yours: "main", other: "Second-edition" })).toEqual({ yours: "Main draft’s take", other: "Second edition’s take", keepYours: "Keep Main draft’s", keepOther: "Keep Second edition’s", both: true });
  });
  test("a side with no text: keeping it deletes the passage, so the button says so", () => {
    expect(takeWords({ yours: "\n", other: "b\n" })).toMatchObject({ keepYours: "Delete it", keepOther: "Keep the online text", both: false });
    expect(takeWords({ yours: "a\n", other: "" })).toMatchObject({ keepYours: "Keep your text", keepOther: "Delete it", both: false });
    expect(takeWords({ yours: "", other: "b\n" }, { yours: "main", other: "Ideas" })).toMatchObject({ keepYours: "Delete it", keepOther: "Keep Ideas’s text" });
  });
});

describe("a version not online yet", () => {
  test("its Send says how far it goes", () => {
    expect(sendUpTo(2)).toEqual({ label: "Send this and earlier", tip: "Sends this version and the 2 versions before it. Later versions are not sent now." });
    expect(sendUpTo(1).tip).toBe("Sends this version and the 1 version before it. Later versions are not sent now.");
    expect(sendUpTo(0)).toEqual({ label: "Send this version", tip: "Sends this version only. Later versions are not sent now." });
    // More older ones than are listed: not counted.
    expect(sendUpTo(null)).toEqual({ label: "Send this and earlier", tip: "Sends this version and the ones before it. Later versions are not sent now." });
  });

  const version = (id: string): VersionEntry => ({ id, message: "Automatic version", timestamp: NOW - 3_600_000, author: "Ada", backedUp: false });
  /** The group's rows for files that differ from the online copy now. */
  const sendRows = (...paths: string[]) =>
    groups({ online: { here: paths.map((p) => file(p)), online: [] }, status: "ahead" }).find((g) => g.key === "send")!.rows;
  const list = (more: Partial<Parameters<typeof unsentRows>[0]> = {}) =>
    unsentRows({ rows: sendRows("a.md", "b.md"), versions: [version("new"), version("old")], more: false, loose: [], changed: {}, now: NOW, ...more });

  test("the versions, newest first; every one but the newest has its own Send", () => {
    expect(list().map((u) => [u.id, u.send?.label])).toEqual([["new", undefined], ["old", "Send this version"]]);
    expect(list({ versions: [version("c"), version("b"), version("a")] }).map((u) => u.send?.tip)).toEqual([
      undefined,
      "Sends this version and the 1 version before it. Later versions are not sent now.",
      "Sends this version only. Later versions are not sent now.",
    ]);
  });
  test("older ones than are listed: a Send doesn't count them", () => {
    expect(list({ more: true })[1]!.send?.tip).toBe("Sends this version and the ones before it. Later versions are not sent now.");
  });
  test("a version's files are listed once they are read, and counted under its name", () => {
    expect(list()[0]).toMatchObject({ title: "Automatic version", files: undefined });
    const read = list({ changed: { new: [file("a.md"), file("b.md")] } })[0]!;
    expect(read.title).toBe("a.md, b.md");
    expect(read.under.endsWith("Ada · 2 files")).toBe(true);
    expect(read.files!.map((r) => r.path)).toEqual(["a.md", "b.md"]);
  });
  test("the newest version's file is the file as it is now, and can be restored; an older one's is compared as that version has it", () => {
    const [newest, older] = list({ changed: { new: [file("a.md")], old: [file("a.md")] } });
    expect(newest!.files![0]).toMatchObject({ id: "send:a.md", labels: ["Online", "Yours"], restore: { from: { online: true } } });
    expect(newest!.files![0]!.version).toBeUndefined();
    expect(older!.files![0]).toMatchObject({ id: "send:old:a.md", labels: ["Online", "This version"], version: "old" });
    expect(older!.files![0]!.restore).toBeUndefined();
  });
  test("changes in no version yet come first; then the newest version has its own Send, and a file changed since is compared as the version has it", () => {
    const rows = list({ loose: ["a.md"], changed: { new: [file("a.md"), file("b.md")] } });
    expect(rows.map((u) => [u.id, u.title, u.send?.label])).toEqual([
      ["loose", "Changes since the last version", undefined],
      ["new", "a.md, b.md", "Send this and earlier"],
      ["old", "Automatic version", "Send this version"],
    ]);
    expect(rows[0]).toMatchObject({ under: "1 file", files: [{ id: "send:a.md", labels: ["Online", "Yours"] }] });
    expect(rows[1]!.files!.map((r) => [r.id, r.version])).toEqual([["send:new:a.md", "new"], ["send:b.md", undefined]]);
  });
  test("a file a version changed that is as it is online again still has a row", () => {
    expect(list({ rows: [], changed: { new: [file("gone-back.md")] } })[0]!.files![0]).toMatchObject({ id: "send:gone-back.md", path: "gone-back.md", labels: ["Online", "Yours"] });
  });
});

describe("drafts", () => {
  const draft = (name: string, more: Partial<Revision> = {}): Revision => ({ name, current: false, where: "online", notBackedUp: false, ...more });
  test("the Main draft, then the drafts with files it lacks, then the ones with none; each newest first", () => {
    const list = [draft("Old", { savedAt: 1 }), draft("Ideas", { savedAt: 3, current: true }), draft("main", { savedAt: 9 }), draft("Done", { savedAt: 5 }), draft("Zine", { savedAt: 7 })];
    const groups = draftGroups(list, { Old: 2, Ideas: 0, Done: 0, Zine: 1 });
    expect(groups.main?.name).toBe("main");
    expect(groups.notInMain.map((r) => r.name)).toEqual(["Zine", "Old"]);
    expect(groups.inMain.map((r) => r.name)).toEqual(["Done", "Ideas"]);
  });
  test("a draft that couldn't be compared is listed with the ones that have files, never as already in", () => {
    expect(draftGroups([draft("main"), draft("Odd")], { Odd: null })).toMatchObject({ notInMain: [{ name: "Odd" }], inMain: [] });
  });
  test("a draft not counted yet is left out, so it is never listed in one place and then moved", () => {
    expect(draftGroups([draft("main"), draft("Counted"), draft("New")], { Counted: 0 })).toMatchObject({ main: { name: "main" }, notInMain: [], inMain: [{ name: "Counted" }] });
  });
  test("when a draft was last saved, and by whom", () => {
    const now = new Date(2026, 11, 20, 15, 0).getTime();
    const at = (y: number, m: number, d: number, h = 9) => new Date(y, m, d, h).getTime();
    expect(lastSaved(draft("a", { savedAt: at(2026, 11, 20), savedBy: "Ada" }), now)).toBe("Today · Ada");
    expect(lastSaved(draft("a", { savedAt: at(2026, 11, 19, 23), savedBy: "Ada" }), now)).toBe("Yesterday · Ada");
    expect(lastSaved(draft("a", { savedAt: at(2026, 11, 12) }), now)).toBe(new Date(2026, 11, 12).toLocaleDateString(undefined, { month: "short", day: "numeric" }));
    expect(lastSaved(draft("a", { savedAt: at(2025, 11, 12), savedBy: "Hern" }), now)).toBe(`${new Date(2025, 11, 12).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })} · Hern`);
    expect(lastSaved(draft("a"), now)).toBe("");
  });
  test("where a draft is kept", () => {
    expect(draftKept(draft("a"))).toBe("This computer and online");
    expect(draftKept(draft("a", { where: "this-computer" }))).toBe("Only on this computer");
    expect(draftKept(draft("a", { where: "online-only" }))).toBe("Only online");
  });
  test("the status bar's menu: the Main draft first, the others as they are listed", () => {
    expect(draftsInOrder([draft("Ideas", { current: true }), draft("main"), draft("Zine")]).map((r) => r.name)).toEqual(["main", "Ideas", "Zine"]);
  });
  test("what a copy says", () => {
    expect(copiedText(2, "Second edition")).toBe("2 files copied from Second edition to the Main draft");
    expect(copiedText(1, "Ideas")).toBe("1 file copied from Ideas to the Main draft");
  });
});

test("what a restore asks first", () => {
  expect(restoreAsk("ch/01-arrival.md", "how it is online")).toEqual({
    title: "Restore 01-arrival.md?",
    body: "It goes back to how it is online. How it is now is kept in History.",
    done: "01-arrival.md restored",
  });
  expect(restoreAsk(null, "this version")).toEqual({
    title: "Restore the whole book to this version?",
    body: "Every file goes back to how it was then, and files added since are removed. How they are now is kept in History.",
    done: "Whole book restored",
  });
  // A file that isn't there goes from here too, and that is said before it does.
  expect(restoreAsk("new.md", "how it is online", true).body).toBe("It goes back to how it is online, which removes it. How it is now is kept in History.");
});
