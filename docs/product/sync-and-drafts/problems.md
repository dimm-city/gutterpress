# Keeping a book safe and shared: the problem statement

Built from HEAD (8a23778), `research/` and `critique.md`; code claims checked at HEAD (listed at the end). There is no telemetry (#108), so **every frequency here is an assumption** to check before it drives a priority.

## The problem in one paragraph

Gutterpress turns a manuscript into a print-ready PDF. Underneath, authors want one thing: **the book is never lost, it is the same everywhere it should be, and what goes to the printer is the book they meant.** Today the app gives them nine separate machines instead: disk save (which can be turned off), automatic versions (off for a plain folder), named versions, the online copy, drafts, crash drafts, deleted-file hold, repair copies and safety folders. Each has its own words, screen and failures; none is connected to printing. The owner's rule is the design target: **an author should only ever see any of this when something has gone wrong, and then only the one thing they need to do.** Earlier redesigns moved the machinery between screens (Online rebuilt five times, three conflict models) without asking which situations deserve attention. This document asks it.

## 1. Who the authors are

| Who | How common (assumption) | What is different for them |
|---|---|---|
| **Solo writer, one computer** | The majority | Most often hurt by their own action (a deleted passage, a bad find-and-replace). A new book has no other copy until they act on a calm "Not online yet". |
| **Solo writer, two computers** | Common; weekly to daily | Needs the other machine to have the latest; fails silently when one quits offline. Includes the replacement for a dead computer. |
| **Co-authors** | A minority | Invite each other only on github.com. Need to see who changed what without undoing each other. |
| **Small press or series owner** | Rare, but behind most field incidents (Dimm City Field Guide team, #524) | One folder, many books, several staff. Drafts, restore and auto-send reach across every book. |
| **Designer or typesetter** | One per printed book | Changes CSS and theme files, not text. A style-file clash is not a "passage". |
| **Editor or proofreader** | Nearly every printed book | **Assumed to work in Word with Track Changes.** Gutterpress writes only HTML, PDF and PDF/X. |
| **Reader** (beta reader, client) | Common near the end | Receives automatically, never sends. As an app-wide install default, it also traps real authors. |

## 2 and 3. The jobs, and how the app serves them today

Assumed order by how often each job is felt: A, G, C, D, F, B, I, J, K, E, H. B and I are rarer but carry the highest stakes.

### A. Never lose work
*When I'm writing, I want every word kept without thinking about it, so I can write without fear.*
- **Frequency (assumed):** every session. **Stakes:** catastrophic. **Must not have to know:** save, version, commit.
- **Today:** autosave and a 1 s crash draft meet the data-loss target. Gaps:
  - Autosave can be off (Save / Don't Save / Cancel).
  - A crash draft is **silently deleted** if the file changed on disk before reopening, say after a sync or cloud-drive touch.
  - The outside-edit banner offers a blind **Reload** or **Keep yours**; either can destroy one side.
  - Only the latest file delete can be undone.

### B. A safe copy off this computer
*When I've written something, I want it kept somewhere other than this laptop, so I can survive theft or a dead drive.*
- **Frequency (assumed):** continuous worry, one-time setup. **Stakes:** catastrophic. **Must not have to know:** repository, GitHub, tokens, scopes.
- **Today:**
  - Opt-in: a plain-tone "Not online yet" with **Put this book online…**. Not silent, but easy to ignore forever.
  - GitHub only, with the alarming "repo" scope. An existing copy must be empty. Losing the account (lost two-factor device) loses the only backup.
  - "Safe" lags typing by up to 15 minutes; the send on quit is silent and best-effort.
  - "N versions not online yet" is a warning in the status bar, calm in the Online tab.

### C. Work on another computer, or a new one
*When I sit down at my other or replacement computer, I want the book exactly as I left it, so I can carry on.*
- **Frequency (assumed):** weekly to daily; a replacement once or twice per book. **Stakes:** high. **Must not have to know:** clone, pull, push.
- **Today:**
  - **Open from GitHub** lists every repository, code included. Nothing guides "my computer died".
  - If the laptop quit without sending, the desktop never learns work is missing.
  - One account per computer; signing in as someone else silently switches every book.

### D. Write with others at the same time
*When my co-author and I are both working, I want their changes to arrive and mine to reach them, so I can trust we're writing one book.*
- **Frequency (assumed):** daily in collaborations. **Stakes:** high. **Must not have to know:** merge, conflict, permissions.
- **Today:**
  - No in-app invite; the invitee accepts an email from github.com.
  - A co-author on a fresh install stays a Reader and cannot edit. Only creating a book switches the mode.
  - Incoming changes reload the open chapter without saying who or what.
  - One clash **stops all sending for the whole book**; answers are forgotten on restart. "Keep both" on a picture leaves `name.online.png` behind.
  - **Leave out** silently reverts a co-author's work for everyone.
  - A read-only collaborator is told to sign in again, forever (401 and 403 both mean "sign in").

### E. Send the book to an editor and take back their edits selectively
*When my editor returns the manuscript, I want to accept or reject each change, so I can keep my voice and their fixes.*
- **Frequency (assumed):** once or twice per book. **Stakes:** high. **Must not have to know:** branches, roles, file conversion.
- **Review is separate from sync.** If editors work in Word (assumed), this is a Word round trip, outside this redesign, needing its own map. If in Gutterpress, it belongs here. Open question 5 decides.
- **Today, in the app:** no reviewer role or comments. **Bring in** takes whole files, plus passages both sides changed; whatever is left out counts as decided and is never offered again.

### F. Try things without risk and bring the good parts back
*When I want to try a risky rewrite, I want a safe sandbox, so I can keep, drop or take part of it.*
- **Frequency (assumed):** occasional for most, frequent for some. **Stakes:** medium to high. **Must not have to know:** branches.
- **Today:**
  - Drafts cover the whole folder: in a series one switch changes every book.
  - The draft label is small: easy to type into, or print (K), the wrong draft.
  - A draft starts only from now; a closed draft is never sent online.
  - Delete is permanent and warns in "versions", saying nothing of what is lost.
  - No neutral way to compare two drafts.

### G. Go back in time: the book, a chapter, a passage
*When I regret a change, I want the old words back without losing what I've done since, so I can revise freely.*
- **Frequency (assumed):** weekly to daily in revision; the most common cause of loss. **Stakes:** medium each time, high cumulative frustration. **Must not have to know:** where history lives.
- **Today:**
  - **Restore** is whole-folder only, so restoring one book of a series rolls back the others. The library's `putFilesBack` can restore single files; the app never uses it so.
  - History is off for a plain folder, otherwise reached only through Book setup → Drafts.
  - Search covers names, never text. Compare shows raw markdown. No undo of a restore.
  - **Save a version** is a primary action only in a failure state.
  - A long session with no 10-minute pause and no online copy leaves no restore point.

### H. Know who changed what
*When something looks different, I want to know who changed it and when, so I can trust it or ask them.*
- **Frequency (assumed):** weekly in collaborations. **Stakes:** medium.
- **Today:** a dismissed name prompt credits versions to "gutterpress". Background changes give no summary.

### I. Recover when something breaks
*When sending fails or the book seems broken, I want to be told the one thing to do, so I can get back to writing.*
- **Frequency (assumed):** rare; each case is a support emergency. **Stakes:** catastrophic. **Must not have to know:** repair versus start over, `.git`.
- **Today:**
  - Four peer buttons (Check the connection, Sign in again, Repair…, Start over…), no diagnosis. Repair appears after two failures, whatever the cause.
  - Messages over 140 characters become "couldn't send just now" with a Try again that cannot work.
  - "Can't find the online copy" is a dead end: no screen changes the address.
  - Start over empties the folder before downloading; a crash leaves it empty, unnoticed.
  - Disk full, locked files and TLS errors all say "try again", retried every 2 minutes forever.

### J. Know exactly what was printed, and reprint it
*When I send a PDF to the printer, I want to know which words it held, so I can fix one typo and reprint without surprises.*
- **Frequency (assumed):** a few times per book (proofs, corrections). **Stakes:** high; print runs cost money. **Must not have to know:** commits, tags.
- **Today:** export neither names a version nor records what it made; a version appears only as a side effect of getting the latest first, when the book can sync. A reprint has nothing to anchor to.

### K. Never print the wrong draft
*When I export, I want it to be the real book, so I never send an experiment to the printer.*
- **Frequency (assumed):** every export by an author who uses drafts. **Stakes:** high, worse than typing into the wrong draft.
- **Today:** export builds whichever draft is open, unchecked and unrecorded, and cannot know about a co-author's unsent work.

## 4. What genuinely needs the author's attention

Ranked by frequency × stakes (assumed):

1. **The book has only one copy, or no way back.** No online copy, history off, autosave off, nothing sent for long, or the only copy behind one account. Today this is a calm, easily ignored status, not silence.
2. **The book folder is inside Dropbox, OneDrive or iCloud.** Assumed common; can silently damage history. Detection is required; nothing does it today.
3. **Sending has stopped and won't recover by itself.** Sign-in expired, access lost, online copy gone or moved, permission refused, disk full, the online copy rewritten with real git, or an unanswered clash blocking the whole book. The author needs the true cause and who can fix it.
4. **A picture is about to become un-sendable.** Print art can pass server size limits; it must be caught before it enters history.
5. **Work exists only on this machine and the author is leaving it.** Quitting offline, a failed final send, a closed draft never sent.
6. **Something unseen may have been lost or mixed.** A crash draft, an interrupted switch, an outside program changing a file mid-edit, or the same book open twice (two windows, or a folder copy elsewhere).
7. **They are about to print something other than they think.** The wrong draft, or a book lacking a co-author's unsent work. The second is undetectable, so say what the PDF includes: draft, version, last arrival.
8. **They are about to affect other people.** Removing a co-author's change, deleting a shared draft, restoring the book for everyone.
9. **The same passage or picture changed in two places.** Once it stops blocking sending (item 3), a quiet question.
10. **A Reader's copy stopped receiving.**

**Never interrupt for:** saving; automatic versions; normal send and receive; batching waits; short offline spells; clean combines (discoverable, not prompted); "Checking…"; temporary-failure retries; any choice the app can safely make.

## 5. Hard constraints

- **Data safety is absolute.** Nothing lost beyond the save debounce plus the 1 s crash draft. A version before anything rewrites files (ADR 0006 D5). Every destructive step has a visible way back. "Your work is safe" only when true.
- **Git underneath, never seen.** Online copy = remote, draft = branch, version = commit. Others may use real git, including force-pushes and branch rules.
- **Convergent sync stands** (ADR 0010 Decision 1). Non-overlapping changes combine; an edit beats a deletion; a same-passage clash is asked.
- **Offline-first;** many devices and people share one online copy (GitHub or https Git; no SSH).
- **Roles** (owner, writer, read-only, reviewer) exist only on the server; the app has one Reader/Author mode. Accounts are per computer.
- **The owner's checklist** (contract rules 1–7): one decision at a time; one statement, one primary action; lists are names; the author's own words; at most 3 short sentences; everything undoable; rare actions quiet.
- **Accessibility:** checked at phone width and in dark mode; tone by shape and icon, not colour alone; screen-reader status.
- **Complexity has to fall** (`AGENTS.md`). Starting inventory: twelve concepts (the nine machines, Reader/Author mode, the autosave and history off switches). Each new concept must remove one.

## 6. Success criteria

Each is a scripted test in real Electron against §8, checking the exact words each design commits to for every step. *Proposed* thresholds need the owner's sign-off. Today one such test exists, with a stubbed diagnosis.

| # | Scenario | Pass if |
|---|---|---|
| 1 | S2 | Within 10 minutes (*proposed*), with at most one decision, a copy exists off the computer. If declined, one calm "only on this computer" state, prompted at most weekly (*proposed*). |
| 2 | S1 as a scripted week: 5 sessions, 3 incoming changes, 2 hours offline, one quit offline | Zero prompts, warnings or non-calm states. |
| 3 | Every scenario, every step | "Can I close the laptop?" has one answer in the status bar, popover, Online tab, quit dialog and guide: *Yes* only with no unsaved text, no unsent version on any draft, no pending choice; else *No*, saying how much work is only here. |
| 4 | S8, each fault in §4.3 | One action plus who fixes it: *you*, *the book's owner* (message ready), or *a smaller file*. Never Try again for a permanent fault. |
| 5 | S8 left 24 hours | One stable state; no retry loop. |
| 6 | S1, co-author on a fresh install | Sends a change without touching Settings. |
| 7 | S7 | Passage, chapter and book each come back without losing later work or copying by hand. |
| 8 | S6, if editors use the app | Edits accepted or rejected singly; undecided ones offered again. |
| 9 | S3–S6 | Nothing changes others' work without telling the author first. |
| 10 | S5, S8, app killed mid-save, switch, sync, repair, start over | Next launch offers one way back; no empty folder. |
| 11 | S9 | Every PDF names its draft and version; re-export is identical; a non-main draft is announced first. |
| 12 | S2, S8 | A cloud-drive folder and an over-limit picture are caught before damage. |
| 13 | All screens | No "revision", "repository", "branch", "commit", "merge" or "push". |
| 14 | Usability: backup, second computer, co-author, restore a chapter, recover | 4 of 5 new writers finish each unaided within 5 minutes (*proposed*). |
| 15 | Concept count | Below twelve. |

## 7. Open questions

1. **Repair in or out?** ADR 0010 says withdrawn; HEAD ships `repair.ts` and `scorched-earth.ts`.
2. **Should a clash block everything,** and should answers survive a restart?
3. **Single-file and passage restore:** deliberately absent, or just unwired `putFilesBack`?
4. **Should Main reach drafts automatically?** #524 says no; drafts drifted for days in the field.
5. **Where do editors work,** Word or Gutterpress? Are drafts for experiments, editions or editor passes?
6. **Reader:** a per-book role from server permissions, or an app mode?
7. **Backup without GitHub:** a synced folder, a drive, an app-run service?
8. **Is the 15-minute send batch** a product decision? Should auto-send be per book?
9. **What is a print version?** Every export, or only those marked for a printer?
10. **Unverified:** unsaved buffer versus background merge; copying from compare; review defects 3, 6, 16, 21, 22.
11. **Who owns the conflict model?** It changed four times, each "final".

## 8. Scenarios for design

The shared test set: every design shows its screens, words and author actions for each; §6 is scored against them.

- **S1** a normal day: the author writes while a co-author's changes arrive in another chapter *(A, D)*
- **S2** a brand-new book that exists only on this computer *(B)*
- **S3** the author and co-author Grace Ito changed the same two sentences in "The Toll House" and both changed the picture map.png *(D)*
- **S4** the same with 40 such places across 5 chapters *(D)*
- **S5** trying a rewrite in a draft, switching, and bringing only part of it back *(F, K)*
- **S6** the editor Sam Reyes returns edits across 12 chapters and the author takes them back selectively *(E; see question 5)*
- **S7** the author deleted a paragraph three days ago and wants it back (passage, chapter or whole book) *(G)*
- **S8** something broke: sign-in expired and nothing has gone online for four days, or the laptop holds work the desktop lacks *(C, I)*
- **S9** printing: which version went to the printer, and never printing the wrong draft *(J, K)*

---

**Checked at HEAD:** `save-status.ts` ~468, ~481–491, :282; `shared-types.ts` 231–235, :270; `+page.svelte:3655`; `orchestrator.ts` ~203, ~643; `export/controller.ts` ~199–246; `backup-card.ts:65`; `transport.ts:270`; `image-file-size.ts` (print lint only); `ProjectConnectionsSection.svelte:382–385`.
