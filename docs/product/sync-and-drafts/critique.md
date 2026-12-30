## Critique of the problem statement (checked at HEAD 8a23778)

The statement is still a map of the sync machinery. The user's warning that the problem is "bigger than what you are looking at" applies to it. Gutterpress exists to turn a manuscript into a print PDF, but the statement never connects safety, drafts or versions to **printing**, and it assumes everyone who touches the book uses this app.

### (a) Jobs or author types missing or mis-weighted
- **Missing job: "Which words went to the printer, and can I fix and reprint them?"** Export does not name a version or record what it produced. It only takes a version as a side effect of the pre-export sync, and only when the book can sync (`packages/desktop/electron/export/controller.ts` ~68–70, ~199–246). An edition, a proof round or a reprint correction has nothing to anchor to.
- **Missing job: printing the wrong draft.** Drafts are repository-wide and the draft label is small, so an author can export the experiment instead of the real book. That is worse than typing into the wrong draft.
- **Missing type: designer or typesetter.** They change CSS and theme files, not the text. Layout by CSS is the product's core promise, and clashes in style files are not "passages".
- **Missing type: small press or series owner.** One folder holds many books, with several staff and handoffs. The Dimm City team is this type, and the statement files them as "co-authors".
- **Mis-weighted: the editor job (E).** It assumes the editor works inside Gutterpress. Most editors use Word with Track Changes. The real job may be "send the manuscript out and take the edits back in". That is an import/export problem, not a sync or role problem, and it may not belong in this redesign.
- **Mis-weighted: the most frequent cause of loss is the author's own action.** Deleting a passage, a bad find-and-replace, or keeping the wrong side all happen more often than a dead disk. Job G (go back in time) should rank above job B in how often it is felt.

### (b) Claims wrong or unsupported by the code
- **"The book is not protected anywhere else… silent by default" is wrong.** `save-status.ts` ~481–491 shows "Not online yet" with "Your book is saved on this computer only. If this computer is lost or broken, so is your book." and the primary action "Put this book online…", in the plain tone. The real problem is that this state is calm and easy to ignore, not that it is silent.
- **"Readers get no signal when stale" is partly unsupported.** Readers do receive changes automatically (`orchestrator.ts` 203). Only the send path is blocked for them (643).
- **"Export ignores the sync outcome" is half the story.** Export does get the latest first (`void syncOutcome`). It cannot know about a co-author's work that was never sent, so §4.7 cannot be fully detected and needs different wording.
- **The "eight machines" list has nine items, and two machines are left out.** Autosave can be turned off (Save / Don't Save / Cancel; `shared-types.ts` 231–235). Version history can be off for a plain folder ("No version history", `save-status.ts` ~468). Both are more ways to be unprotected.
- **The frequency table presents guesses as estimates.** The disclaimer is in the intro but disappears from the table. Mark each row as an assumption that needs checking.
- **Confirmed:** "Save a version" appears only in the versions-failing state (`save-status.ts:282`). Reader is the default on a new install (`shared-types.ts:270`), and only creating a book switches it (`+page.svelte:3655`). The 140-character cut is real (`backup-card.ts:65`), and so is the 401/403 → auth_required mapping (`transport.ts:270`). ADR 0010 says repair was withdrawn while `repair.ts` and `scorched-earth.ts` ship.

### (c) "Something went wrong" situations missing or mis-ranked
- **Book folder inside Dropbox, OneDrive or iCloud.** This is likely common among non-technical writers and damages history silently. It is filed only as open question 7; it belongs in §4, near the top.
- **Large images.** Print-resolution art can hit the server's file and repository size limits. Nothing at HEAD checks the size before sending. It is listed only as "file too large" and should be treated as a predictable event in print books.
- **Someone using real git rewrites the online copy** (force-push, branch rules). It is in the constraints but not in §4.
- **The same book open twice:** two windows, or a copy of the folder at a second path.
- **A new computer after the old one died.** This is the moment backup pays off, and the statement lists only the ways "Open from GitHub" fails, not this restore job.
- **Lost account access** (lost two-factor device, deleted account). The only backup goes with it.
- **Mis-ranked:** §4.4 (same-passage clash) sits above §4.5 (silent loss). Because a clash blocks all sending for the book today, it is really a cause of §4.2 and should be folded into it.

### (d) Success criteria that are vague or untestable
- **"Zero non-calm states in a normal week"** has no definition of a normal week and no way to measure it, since there is no telemetry (#108). Replace it with a scripted week of scenarios.
- **"Off the computer within its first session"** has no time bound and no answer for authors who refuse GitHub.
- **"Honest, and the same on every surface"** needs the list of surfaces and the truth table behind the answer.
- **"Writers who have never seen the app can finish…"** has no number of participants, pass rate or time limit.
- **"Exactly one recommended action, and that action fixes it"** fails for "ask the book's owner": the author cannot fix that themselves. The criterion needs a "who can fix it" outcome.
- **"Every new concept replaces one"** has no starting inventory to count against.

### (e) The 5 most important corrections
1. **Make printing part of the problem.** Add "know and recover exactly what was printed" and "never print the wrong draft" as jobs. Add the success criterion: every exported PDF can be traced to a named version and re-exported identically.
2. **Correct §4.1.** It is "a calm, easily ignored status", not "silent" (`save-status.ts` ~481–491). Add autosave-off and version-history-off as unprotected states.
3. **Separate review from sync.** State whether editors work in the app or in Word. If in Word, job E becomes a docx round trip and is out of the sync redesign.
4. **Promote cloud-drive folders and large images into §4,** with detection as a requirement. Fold the "clash blocks all sending" problem into §4.2.
5. **Make each success criterion a scripted, checkable test:** a named scenario, the expected words on screen, and a pass/fail.

For memory: none of this came from memory. The repository facts above come from HEAD.

## Corrections made

- (e1) Added jobs J "Know exactly what was printed, and reprint it" and K "Never print the wrong draft", §4.7 on printing, and criterion 11: every PDF names its draft and version and re-exports identically.
- (e2) §4.1 now says "a calm, easily ignored status, not silence", and lists autosave off and version history off as unprotected states; job B and the one-paragraph problem say the same.
- (e3) Job E now says review is separate from sync: editors are assumed to use Word, which makes it a Word round trip outside this redesign; open question 5 asks where editors work. Gutterpress writes only HTML, PDF and PDF/X (checked at HEAD).
- (e4) Cloud-drive folders (§4.2) and oversized pictures (§4.4) are now in §4 with detection required; the blocking clash is folded into §4.3, and the clash itself moved down to §4.9.
- (e5) §6 is now a table of scripted tests, each with a named scenario and a pass/fail condition, scored against the new §8 "Scenarios for design" (S1–S9).
- (a) Added designer or typesetter and small press or series owner to §1 (the Dimm City team moved there); job G now ranks second by how often it is felt, as the most common cause of loss.
- (a) Job C now includes the replacement computer after the old one died.
- (b) Every frequency is labelled an assumption, in the §1 column header and on each job.
- (b) "Eight machines" is now "nine", with the two off switches named.
- (b) Readers now "receive automatically, never send"; §4.10 flags only a Reader whose receiving stopped.
- (b) §4.7 and job K say export gets the latest first but cannot detect a co-author's unsent work, so the message is what the PDF includes.
- (c) Added to §4: real git rewriting the online copy (§4.3), the same book open twice (§4.6), and losing the account that holds the only backup (§4.1, job B).
- (d) Criterion 2 is a scripted week; criterion 1 has a 10-minute bound and an answer for authors who decline; criterion 3 names the five surfaces and the Yes/No truth table; criterion 4 adds who can fix it (you, the book's owner, a smaller file); criterion 14 sets 4 of 5 participants within 5 minutes; criterion 15 counts against a starting inventory of twelve concepts (§5). Thresholds are marked proposed.
- Removed the closing "Not done" and "For memory" notes, which no longer applied, and shortened the HEAD check list to file and line references.
