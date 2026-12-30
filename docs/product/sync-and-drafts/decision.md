# Decision: sync and drafts

**Status:** Chosen by vote: 01; phase 1 built.

Five judges scored 20 concepts against [problems.md](./problems.md) ([voting](./mockups/voting.md)). It was
close: 01 got 21 points (average 8.3), 08 got 20 (8.2).

## Chosen: 01 Status-bar sheet

[Concept](./mockups/01-status-bar-sheet/concept.md) · [frames](./mockups/01-status-bar-sheet/sheet.jpg)

On a normal day the status bar shows only a small cloud; hovering it says "Everything is sent. Grace changed
Low Water at 10:42." When something needs the author, it becomes a short label ("3 to choose", "Sam's
edits", "Not sent for 4 days", the open draft's name). Clicking it raises one sheet that fixes that one thing:

- **Clash (S3, S4):** the chapter as prose, You and Grace on their own lines with a radio beside each, the
  picture as two thumbnails, the preview still visible. With 40 places the sheet fills the window, with
  chapters and counts on the left and All mine / All Grace's per chapter.
- **Draft (S5):** "Bring into Main draft", passage by passage with ticks. "Unticked changes stay in Alternate
  ending."
- **Going back (S7):** a word search over earlier versions, then "Put it back" or "See The Ferry as it was on
  Saturday".
- **Broken (S8):** "Your sign-in ran out on Monday. Until you sign in, 4 days of work are only on this computer
  and Grace can't see them." One button. Closing the laptop asks "Send and close".
- **Printing (S9):** "Make a PDF" with Main draft chosen, a name ("Proof 3") and "Make Proof 2 again".

Why the judges chose it:

- It is the truest to "only see it when something goes wrong" (J3); on a normal day it adds nothing (J5).
- S8 is "the most honest broken-state screen in the set": cause, work at risk, one fix (J4).
- It reuses and removes the most: S3 is today's ChooseView in a sheet, S5 is DraftReview with ticks, S7 is
  `putFilesBack` behind a search (J5).

## Ideas to take from other concepts

1. **Sort places by kind** (18, four judges): "31 of the 40 are Grace's commas and spellings. Keep Grace's
   31", and the same for Sam's 168 small fixes, at the top of the S4 and S6 sheets. Kept items stay listed
   in case a guess is wrong (J4).
2. **Going back by date** (08): a row of dates and a "This chapter | Whole book" switch, opened by "See The
   Ferry as it was".
3. **Say who is affected** (20, 03): "Grace gets what you keep" when choosing; "Put it back" under the
   removed paragraph with "You removed this on Sunday."
4. **Waiting to go** (06): the S8 sheet lists unsent writing with Undo beside each piece, the only way to
   cancel local changes.
5. **A second way out** (08, 18): "Copy the book to a drive", a list of what is only here, and "Copy a note for Grace" when only the owner can fix it.
6. **Print record** (08, 19): "Grace's words in The Toll House aren't settled yet, so this PDF uses yours."
   Each proof page carries the draft, proof number and date.
7. **Recovered text** (06, 10): crash drafts and outside edits become a label item with Put back, never
   silently deleted or overwritten.

Left out: "Grace is writing" (15) needs a presence service; typed questions (18) need unreliable matching.

## Fix before building

No judge called 01 fatally flawed, but they asked for:

- **"Keep all mine" beside the primary button** drops all of Grace's places in one click (S3, S4). It needs
  Undo and a list of what it dropped (J4). S4 shows both "All mine" and "Keep all mine" (J1).
- **The unchosen line is struck through before the author confirms** (J2), and in S3 the preview does not
  follow the choice (J5).
- **Going back hides behind the quiet cloud** (J1, J2, J3). Idea 2 fixes it.
- **The sheet comes in two sizes** (J5), and at full window it hides the preview (J3).
- **The plain cloud must mean exactly "everything is sent"** (J4).
- **The S8 sub-line is a run-on list of chapters** (J5).

Either concept needs two engine changes: a clash must stop holding back sending for the whole book (ADR
0010), and searching removed words needs an index of past versions.

## What it removes

- Book setup's Online and Drafts tabs.
- The status-bar draft picker and "Sent just now".
- The four "Not working?" buttons, Repair and Start over included, replaced by one diagnosed fix.
- The Version history screen.
- The autosave and version-history off switches.

## Phase 1: built

Phase 1 is what today's engine supports. How it behaves is in the
[UX contract](../../ux-design-contract.md#3-saving-versions-and-revisions) and the
[desktop guide](../../desktop-guide/09-versions-and-backup.md).

- **One indicator** at the bottom left replaces the backup status and the draft picker. Quiet, it is
  only a cloud ("Everything is sent.", or "This draft is sent." and which drafts are only on this
  computer). Otherwise one pill, by priority: "3 to choose" (then "Ready to apply"), a problem ("Sign
  in again", "Can't send", "Not sent for 4 days"), "Only on this computer", "3 not sent" or "2 to get"
  when sending by hand, the open draft's name.
- **One sheet, one size**, beside the preview (a bottom sheet on a phone), whose content follows the
  state: Quiet, Protect, Problem, Choose, By hand and Drafts.
- **Choose (S3, S4):** the prose with You and Grace on their own lines and a radio each; the unchosen
  line is muted, not struck through. A pencil rewrites the chosen line. Pictures have Keep both. One
  "Apply N choices", enabled when nothing is left, and no "Keep all mine" beside it. Past eight places
  in several chapters, a row of chapters with what is left in each, and All mine / All Grace's for
  the chapter shown. "Grace gets what you keep." Choices survive closing the sheet and a restart.
- **Problem (S8):** the cause and the risk in one sentence, one fix, a "Waiting to go" line whose
  chapters open with their Undo (idea 4), and an "Other fixes…" menu with Start over… last.
- **Protect (S2):** Continue with GitHub, Not now, Use another service.
- **Drafts (S5):** switch, New draft, Rename, Delete, and Bring in inside the sheet, a tick per
  chapter.
- **Removed:** Book setup's Online and Drafts tabs, the status-bar draft picker and "Sent just now",
  the toast that repeated "Choose what to keep", and the row of "Not working?" buttons.

Kept, against "What it removes": the Version history screen and the autosave and version-history
switches stay until going back by search exists. Repair and Start over stay, in the Other fixes menu.

Open for the owner: whether the sheet keeps one fixed height or fits its content; whether the
Protect sheet keeps Drafts and Version history; whether the drafts list keeps its "Switch" cue.

## Phases 2 and 3: not built

They need the engine first ([remaining work](../../remaining-work.md#sync-and-drafts-after-phase-1)).

- **Phase 2 (engine):** a clash no longer stops all sending (ADR 0010); Bring in passage by passage
  (S5's ticks); a search of earlier versions with Put it back and going back by date (S7, idea 2).
- **Phase 3:** editor passes (S6, idea 1's sorting by kind) and the print record (S9, idea 6).

## Runner-up: 08 Needs you inbox

[Concept](./mockups/08-needs-you-inbox/concept.md) · [frames](./mockups/08-needs-you-inbox/sheet.jpg)

First choice of the novelist, designer and small press. The same prose choosing view opens in place of the
editor from a **Needs you** tab that appears in the left panel only while something waits. Open work
stays listed across restarts, which is what a press runs on (J3), and one view handles clashes, drafts, Sam's
edits and going back: "the most coherent system" (J2). Its costs: the status bar always says "Saved", which is
either untrue offline or a false alarm; the tab vanishes when the left panel is hidden; the preview is hidden
while choosing. It removes much the same as 01, plus the outside-edit banner, the crash-draft prompt and the
15-minute send batch.

Pick 08 if a lasting list of open work matters more than keeping the preview in view.
