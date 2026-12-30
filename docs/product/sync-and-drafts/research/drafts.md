# Drafts: separate lines of work in one book (git branches). Status-bar picker, Book setup → Drafts tab, Bring in (merge), online drafts, the unfinished-switch recovery, rename and delete. Everything below was read from the committed HEAD (8a23778), not from the working tree.

## Problems this exists to solve

- Trying a risky rewrite (a restructure, cutting a subplot, a new POV, an alternate ending) without endangering the version that works, then keeping it, throwing it away or taking part of it. Likely common for working novelists. The hard part is the last step: today 'take part of it' is file-level only, and leaving something out is permanent.
- An editor's or co-author's pass: someone else makes many small edits through the chapters, and the author reviews and accepts or rejects each one, like Word's Track Changes. This is the central job in professional publishing and happens every book. Bring in can only take or leave whole files, so it cannot do this job, apart from passages both sides edited.
- A second or revised edition while the first stays reproducible: the printed text must be rebuildable exactly (reprints, errata) while the new edition diverges. It happens once per edition and matters a lot. Drafts start only from the current state, and nothing marks 'the version sent to the printer'.
- Parallel variants that share 95% of their text: paperback versus hardcover versus large print, US versus UK spelling, ebook. A typo fixed in one must reach all of them, and today that means a Bring in per variant, each bringing everything.
- Keeping a long-lived draft current with Main while Main keeps moving: an edition draft needs Main's late fixes. Weekly during active work. Only a manual Bring in is offered, and only when the branch is literally 'main'.
- Seeing what is actually different between two drafts before deciding anything, e.g. 'what did my editor change?' or 'how far has the second edition drifted?'. Very common. There is no neutral comparison view: the comparison exists only inside the Bring in flow, one way, against the open draft.
- Knowing which draft they are writing in and never typing into the wrong one. Happens every session. A mistake is costly because moving the work afterwards is hard.
- Getting rid of finished or abandoned drafts safely, without losing anything they might want later. Occasional. Delete is permanent, the only alternative is a growing list, and a version count says little about what would be lost.
- Collaborating through an online copy (GitHub) where others create, rename, merge or delete drafts, possibly from other git tools. Ongoing for teams; the review lists 23 defects, several of them data loss.
- Recovering from a crash mid-switch without understanding git. Rare but blocking: saving and building stop until the author makes a judgment call they can't really make.
- Series authors with several books in one folder: they want a draft for one book, not for the whole series. A switch moves every book.

## Pain points today

- Bring in is the only way to compare two drafts, and it is framed as an action, one way, into whichever draft is open. To get an editor's draft into Main the author first has to switch away from the editor's draft. The mental model of 'into the open one' is easy to get backwards.
- 'Leave out' is per whole file, and the merge then records the other draft as fully merged, so anything left out is never offered again. This is silent loss of intent, and nothing warns about it.
- No accepting or rejecting single edits inside a chapter that only the other draft changed. ReviewOne shows the tracked changes but has no control per change.
- The draft list shows a name, 'Saved X ago' and 'not online yet'. There's no purpose or note, no starting point, no difference from Main ('12 chapters changed'), no 'already brought into Main', no owner.
- The quick picker and the Drafts tab describe New draft in two different sentences and look different (an inline form against a modal).
- Git words leak through: the lib's errors containing 'revision' pass through verbatim (friendly-errors.ts:49), e.g. 'There's already a revision called…', 'can't be a revision name', 'Couldn't switch revisions…'. So do the unfinished-switch message ('switching revisions', 'a mix of two revisions'), the safety version title 'Saved before switching revision' in history, and 'It is stored as "Second-edition"'.
- Name handling: hyphens are displayed as spaces ('Re-write' becomes 'Re write'), case-only renames are refused, and names like HEAD or refs still break the book (defect 3; checkout still uses the short name in HEAD).
- 'Main draft' depends on the branch being literally 'main'. Books cloned from repos with 'master' lose the label, the 'Main has new work' line and its Bring in.
- Main can be renamed or deleted from another draft like any other draft, with no special warning.
- The open-draft indicator is a small grey status-bar label, so writing in the wrong draft is easy.
- Undoing a Bring in means 'Restore the whole book to this version…' from Version history. There is no 'Undo bring in'.
- Closed drafts are never sent online, so 'not online yet' on a row you aren't in means that work has no backup, and the warning is easy to miss.
- Delete warns in 'versions', which tells the author nothing about the chapters or words at stake. Delete everywhere says nothing about collaborators who may still use the draft.
- Recovery after an unfinished switch asks the author to judge 'files from two drafts' they can't see. 'Put the book back' only re-reads the list so the host tries the repair again.
- Multi-book folders: drafts are repository-wide. A switch changes every book, and Bring in lists only the open book's files while it merges the others too, silently where nothing clashes.
- A number of the review's defects still matter in HEAD: 3 (unsafe names), 6 (file versus folder swap), 16 (non-UTF-8 text damaged in a merge), 21 (a failed action cancels the pending automatic version), 22 (ignored file makes every switch fail) and 23 (names). Commit 6bd4ece states fixes for the New-draft lock-up, the 5 s timeout, interrupted merges, unsaved editor text before a switch, and restore not being a version.

## Gaps

- A neutral comparison of any two drafts (or a draft against Main, or a draft against a version), whole-book or chapter by chapter, without switching and without starting a merge. Ideally also as pages, or comparing two PDFs.
- Accepting or rejecting edits one at a time (Track Changes style) when bringing a draft in, not only per file and per clashing passage.
- Bringing in only some chapters now while the rest stays available to bring in later (a partial bring-in that does not mark the whole draft as merged).
- Bringing the open draft into another one (e.g. 'Send this draft's work to Main') without switching first, plus a nudge when a draft has work Main lacks.
- Starting a draft from an earlier version, or from a draft that isn't open (e.g. a revised edition from the version sent to the printer).
- Marking a version as an edition or printing ('Sent to printer, 1st edition') so it can be found, rebuilt and branched from later.
- Building or exporting a PDF of a draft that isn't open, and building several variants (large print, paperback) from one action.
- Shared corrections across parallel variant drafts: fix once, apply to all, at passage level.
- A note or purpose for each draft, who works on it, which draft it came from, and a summary of how far it has drifted ('8 chapters changed since it left Main').
- Undo for a Bring in as a single action.
- Archive or hide finished drafts instead of deleting them permanently, and a way to recover a deleted draft.
- Backing up drafts that aren't open (send every draft with unsent versions, or at least warn clearly when leaving one).
- Drafts per book in a multi-book folder, or at least a clear statement that a draft covers the whole series.
- Main-draft handling that doesn't depend on the branch name 'main', and protection against renaming or deleting Main.
- A stronger 'you are in X' signal in the editor (draft colour or name in the editor header) so authors don't write in the wrong draft.
- Recovery from an unfinished switch that shows the author what got mixed (which chapters came from which draft) rather than asking them to judge blind.

## Capabilities

### See which draft is open

- **Where:** Status bar, a 12px label beside the book switcher (DraftPicker toggle). It reads 'Main draft' or the draft's name, with a files icon and a chevron. The tooltip says 'Draft: X. Switch drafts or start a new one.' Book setup → Drafts repeats it as 'You are in / <name>' with 'Saved 2 days ago[, not online yet]'.
- **Trigger:** Always shown when version history is on and the user is an Author. It is hidden for plain folders, URL sources and Readers.
- **Author must know:** The whole book on screen (every chapter, its pictures and its design settings) belongs to one draft. Switching changes all of it. 'Main draft' is the one every book starts with.
- **Can go wrong:** The label is small and quiet, so an author can type for an hour in the wrong draft without noticing. A repo whose first branch is 'master' shows 'master', not 'Main draft' (draftName only maps 'main'). While a switch is unfinished the picker is greyed out, and only the panel explains why.
- **Files:** packages/desktop/src/lib/components/DraftPicker.svelte; packages/desktop/src/lib/components/StatusBar.svelte:253-259; packages/desktop/src/lib/revision-name.ts (draftName)

### Quick switch (status-bar picker)

- **Where:** Click the draft label. A 300px panel opens above the status bar: 'Drafts', a 'Find a draft' search box, a list with 'You are here' or 'Online only' on each row, '+ New draft', and 'Manage drafts…', which opens Book setup → Drafts.
- **Trigger:** The author clicks a draft row.
- **Author must know:** Work in the editor is saved first. With auto-save off they get the native Save / Don't Save / Cancel, and Cancel or a failed save stops the switch. Afterwards the editor, file tree and preview show the other draft's files.
- **Can go wrong:** Errors stay inside the picker. When a switch is unfinished the panel only says 'Saving is paused. Open Drafts in Book setup to finish putting this book back.' Lib errors arrive word for word, e.g. 'Couldn't switch revisions — some files changed on disk right as the switch started. Try again.' That uses the banned word 'revision', and per defect 22 it fails every time when the cause is an ignored file. Switching to an 'Online only' draft makes a local copy first.
- **Files:** packages/desktop/src/lib/components/DraftPicker.svelte (change()); packages/cli/src/lib/source-provider.ts switchBranch (~L2064); packages/desktop/src/routes/api/vcs/switch-branch/+server.ts

### New draft

- **Where:** Two places with different wording. (1) Status-bar picker → '+ New draft': an inline form 'A separate line of work, starting from this draft. Your current work is saved first.', Name placeholder 'Second edition', button 'Create draft'. (2) Book setup → Drafts → 'Other drafts' header → '+ New draft': a modal 'New draft', Name field, the hint 'It starts as a copy of your book as it is now, and you switch to it.', and 'It is stored as "Second-edition".' when spaces were typed.
- **Trigger:** The author types a name and presses Create draft.
- **Author must know:** The draft always starts from the open draft's current state, and the app switches to it at once. It goes online only the next time the book is sent while the draft is open. A name has to be unique, compared without case, both here and online.
- **Can go wrong:** Spaces are stored as hyphens and hyphens are shown as spaces, so a draft the author named 'Re-write' is displayed as 'Re write'. Name errors pass through with git wording: 'Give the revision a name.', '"X" can't be a revision name. Use plain words, numbers and dashes…', 'There's already a revision called…'. Names such as HEAD, refs, objects or heads are still accepted and checkout still uses the short name, so defect 3 (a book left on no draft, versions saved into no draft) appears to remain. A draft cannot be started from an earlier version or from a draft that isn't open. A failed create cancels the pending automatic version (defect 21).
- **Files:** packages/desktop/src/lib/components/RevisionsList.svelte (create, 'new' dialog); DraftPicker.svelte (newDraft/change); packages/cli/src/lib/source-provider.ts createRevision, assertFreeRevisionName, UNUSABLE_REVISION_NAME (~L1885-1965); packages/desktop/src/routes/api/vcs/create-revision/+server.ts; packages/desktop/electron/server-bridge/friendly-errors.ts:49 (any message containing 'revision' passes through verbatim)

### Drafts overview

- **Where:** Book setup → Drafts tab. At the top a card with 'You are in', the name, 'Saved <ago>[, not online yet]', a 'Version history' button and a ⋯ menu. Below it 'Other drafts' with '+ New draft'. Each row has the name, 'Saved <ago>[, not online yet]', 'Bring in…', 'Switch' and ⋯ (Version history / Rename… / Delete…). With more than 5 drafts a 'Find a draft' field appears and the list stops at 5 until 'Show all N drafts'. With one draft the area says 'Start one to try something, like a second edition, without touching this one.' If the online check failed: 'Couldn't check the online copy just now, so drafts made elsewhere may be missing.'
- **Trigger:** Opening the Drafts tab, or 'Manage drafts…', or the status popover's 'Open Drafts'.
- **Author must know:** Each row shows only a name, a date and whether it is online. Nothing on screen says what a draft is for, who works on it, which draft it started from, how far it differs from Main, or whether it has already been brought in.
- **Can go wrong:** Without a purpose or a difference count, an author with 6+ drafts cannot tell them apart and old drafts pile up. If version history is off the tab shows only 'Turn on version history to go back to earlier versions and to keep drafts, like a second edition.'
- **Files:** packages/desktop/src/lib/components/RevisionsList.svelte; packages/desktop/src/lib/components/ProjectSettingsView.svelte:243-248, 363-364; packages/cli/src/lib/source-provider.ts listRevisions (~L1857)

### Switch (from the Drafts tab)

- **Where:** Book setup → Drafts → 'Switch' on a row. While it runs the list shows 'Switching to X…'.
- **Trigger:** Click.
- **Author must know:** Same as the quick switch. The editor's text is saved first (beforeChange is passed, so the HEAD code fixes review defect 5). A safety version named 'Saved before switching revision' is saved if anything was unsaved, and it shows in Version history under that git-flavoured name.
- **Can go wrong:** In a multi-book folder (a series) one switch changes every book: drafts belong to the whole repository, not to the open book. Defect 6 (a file in one draft is a folder in the other) and defect 4 (a book opened at a detached version) were not re-checked.
- **Files:** RevisionsList.svelte switchTo/run; packages/cli/src/lib/source-provider.ts gitScopeFor (~L97-108: 'every operation… runs on the repo root over the WHOLE tree'), switchBranch

### Bring in… (compare a draft with the open one, then merge it)

- **Where:** Book setup → Drafts → 'Bring in…' on another draft's row. The list is replaced by DraftReview: '‹ All drafts', the title 'Bring “X” into “Y”' (or 'Nothing new in “X”'), and groups 'Changed in both drafts' (each says 'Keeping both' / 'Keeping this draft’s' / 'Keeping the other draft’s' / 'Keeping some of each' / 'Choose') and 'Coming in' (per file 'Leave out' / 'Take it', 'new', 'deleted'). Clicking a file opens ReviewOne: who changed it and when, the text with tracked changes, or one question per clashing passage (Keep this one / Keep both / Leave it out). Buttons: 'Choose' while questions remain, then 'Bring in'. When done: 'X is in Y' and 'Version history has Y as it was before.'
- **Trigger:** An author wants another draft's work in the open draft, e.g. accepting an editor's pass into Main.
- **Author must know:** It only goes one way, into the draft that is open. To put a draft's work into Main they must first switch to Main and then Bring in. 'Leave out' is per whole file. Passage-level choices exist only where both drafts changed the same passage. The other draft is not changed. Undoing means restoring the whole book from Version history.
- **Can go wrong:** (1) The result is a two-parent merge, so what was left out counts as decided: a later Bring in from the same draft does not offer those files or edits again. 'Bring in chapters 1–3 now, the rest later' silently loses the rest unless the author edits by hand. (2) No accepting or rejecting single edits within a chapter that only the other draft changed, which is exactly an editor's pass. (3) The list is limited to the open book, but the merge covers the whole repository: in a series, the other books' non-clashing changes come in unseen, and their clashing files appear by path. (4) 'Something changed while you were choosing. Look at the files again.' after a race. (5) Defect 16 (non-UTF-8 text damaged) was not re-checked. Defect 11 (drafts merged into each other) looks handled now, since sharedStart takes several bases.
- **Files:** packages/desktop/src/lib/components/DraftReview.svelte; ReviewFiles.svelte; ReviewOne.svelte; packages/desktop/src/lib/routes/review-picks.ts; packages/cli/src/lib/draft-changes.ts bringInDraft; packages/cli/src/lib/version-changes.ts reviewDraft/reviewWith (~L524-606, the inBook filter); packages/cli/src/lib/remote-auth/converge-merge.ts convergeMerge (parent: [ours, theirs]); packages/desktop/src/routes/api/vcs/bring-in-draft/+server.ts, review-draft/+server.ts

### Bring in the online Main draft while on another draft

- **Where:** Book setup → Online. On a draft other than Main, when the online Main has newer work, a line from mainDraftLine plus 'Bring in…', which opens Drafts → DraftReview for {draft:'main', online:true}.
- **Trigger:** Sync fetches Main as often as the open draft and counts the versions Main has that this draft lacks.
- **Author must know:** Keeping a long-lived draft (an edition, an editor's pass) up to date with Main is a manual Bring in that the author starts. Nothing happens on its own.
- **Can go wrong:** It only works when the Main branch is literally 'main' (DEFAULT_BRANCH). A 'master' repo gets nothing and fetches a 'main' that doesn't exist, quietly. Nothing points the other way, from this draft into Main ('this draft has N changes Main doesn't').
- **Files:** packages/desktop/src/lib/components/ProjectConnectionsSection.svelte:576-580; ProjectSettingsView.svelte:385-387; packages/cli/src/lib/remote-auth/sync.ts:324-331, mainDraftVersionsMissing (~L585)

### Version history of another draft without switching

- **Where:** Book setup → Drafts → ⋯ → 'Version history' on another draft, or 'Version history' on the open-draft card. A full screen over Book setup. × or Esc returns.
- **Trigger:** Click.
- **Author must know:** Another draft's history can be browsed, including 'Pages' (its book rendered read-only), but not restored: 'To restore this version, switch to this draft first.'
- **Can go wrong:** It shows one draft's own versions, not a draft compared with another. There's no 'what is different between X and Main'.
- **Files:** RevisionsList.svelte (more snippet); docs/ux-design-contract.md §3 'Version history is SHIPPED…'

### Rename

- **Where:** ⋯ → 'Rename…'. A modal 'Rename "X"', a 'New name' field, and 'It is stored as…'. For an online draft: 'This also renames it in the online copy. Anyone else working on "X" keeps the old name until they switch to the new one.' For an online-only draft: 'It is renamed in the online copy. It isn't on this computer.'
- **Trigger:** Click, type, Rename.
- **Author must know:** An online rename happens at once, so it needs the network and a working sign-in. If the online copy has versions this computer lacks it refuses: 'Switch to X and get the latest first'. Main can be renamed too.
- **Can go wrong:** Changing only the case of a name ('second edition' → 'Second edition') is refused (defect 23; the UI also disables the button). Renaming Main removes 'Main draft' and its #524 features. A collaborator's next send from the old name can bring the old draft back online. 'Some online copies don't allow changing their main revision.' Partial failure: 'the online copy … now has both "X" and "Y"'.
- **Files:** RevisionsList.svelte rename dialog; packages/cli/src/lib/remote-auth/revisions.ts renameRevision; packages/desktop/src/routes/api/vcs/rename-revision/+server.ts

### Delete with a warning

- **Where:** ⋯ → 'Delete…' (not offered on the open draft). A modal 'Delete "X"?' says where the draft is kept ('only on this computer' / 'on this computer and in the online copy' / 'only in the online copy'), then 'Checking what only this draft has…', then either 'N versions aren't in any other draft. Deleting it everywhere loses them for good[, and M aren't online yet]' or 'Every version in it is also in another draft, so none is lost.' Buttons for an online draft: 'Delete on this computer only' / 'Delete everywhere'. Otherwise 'Delete'.
- **Trigger:** Click.
- **Author must know:** Deletion is permanent: there is no trash or archive. 'On this computer only' leaves it online, where it reappears as 'Online only'. A version made during the dialog cancels the delete and asks again.
- **Can go wrong:** The count is of versions, not of words or chapters lost, so 'N versions' doesn't tell the author what they would actually lose. Deleting everywhere doesn't warn that collaborators may still be working on the draft, and their sync can bring it back. An online-only draft that changed online since the list was read is refused. Main can be deleted from another draft.
- **Files:** RevisionsList.svelte askDelete/remove and the delete dialog; packages/cli/src/lib/remote-auth/revisions.ts deleteRevision, countVersionsOnlyIn; packages/desktop/src/routes/api/vcs/delete-revision/+server.ts

### Unfinished-switch recovery

- **Where:** Status bar: 'Saving is paused — see Drafts' → popover 'Switching drafts didn't finish, so saving and building are paused…' with 'Open Drafts'. The Online tab says 'Switching drafts didn't finish. Open Drafts'. Book setup → Drafts shows a banner 'Switching drafts didn't finish' with the lib message ('This book is part-way through switching revisions, so its files may be a mix of two revisions and it can't be built or saved yet…'), a hint, and the buttons 'Put the book back' / 'Keep the files as they are'. The second opens a confirm: 'Your book will stay exactly as it is now, which may mix files from two drafts. A copy is kept…'. If repair fails: 'Still couldn't put the book back. Your files are unchanged.' After an automatic repair the book opens with a notice.
- **Trigger:** The app crashed or the disk failed partway through a switch, a restore or a combine (a journal file in .git). It is repaired automatically on open when possible.
- **Author must know:** Saving and building stop until they choose. They have to judge whether files 'from two drafts' got mixed, which a non-technical author cannot see.
- **Can go wrong:** 'Put the book back' doesn't run a repair itself: it reads the list again, which makes the host try. The lib message says 'revisions'. It is rare but blocks everything while it lasts.
- **Files:** RevisionsList.svelte (drafts-banner, keep-as-is dialog, tryAgain); packages/cli/src/lib/source-provider.ts L990-1430 (journal, repairInterruptedSwitchUnlocked, unfinishedSwitchState, keepUnfinishedSwitchAsIs); packages/desktop/src/lib/save-status.ts:236-247; packages/desktop/src/routes/api/vcs/keep-unfinished-switch/+server.ts

### Saved copies after a repair

- **Where:** Drafts banner 'Saved copies after a repair'. Rows read 'Copy from <time>, from "X"' with 'Your changes are saved in a version' or 'Not saved anywhere else', and the buttons 'Restore files from this copy' / 'Discard'. Each asks first. Discarding unsaved files is 'Discard and lose the files'.
- **Trigger:** A repair overwrote files. The copy lives on refs/gutterpress/before-repair-*, is never sent online, and up to 5 are kept; saved copies are pruned after 30 days.
- **Author must know:** Restore brings back only the files they changed before the interruption, not the other draft's files.
- **Can go wrong:** Copies exist only on this computer. The text is hard to follow ('Files from the other revision are not brought back').
- **Files:** RevisionsList.svelte repair-copies; packages/cli/src/lib/source-provider.ts L1432-1625

### How drafts go online

- **Where:** No dedicated UI. The rows say 'not online yet' and 'Online only'. The Online tab handles only the open draft.
- **Trigger:** Automatic sync sends the open draft only. On other drafts, Main is fetched too. The Drafts list refreshes every online draft name and tip when the snapshot is over a minute old.
- **Author must know:** A draft they worked on and left is not backed up until they open it again and it is sent. A collaborator's work on a draft they aren't in only shows as that row's date.
- **Can go wrong:** Unsent work in a closed draft has no backup, and the only warning is a quiet 'not online yet' on the row. Per the review, a draft deleted online comes back after the next send from anyone who has it open.
- **Files:** packages/cli/src/lib/remote-auth/sync.ts (header, L295-345, pushRef refs/heads/${branch}, refreshRemoteCopies/fetchAllBranches ~L652); packages/cli/src/lib/source-provider.ts Revision.where/notBackedUp
