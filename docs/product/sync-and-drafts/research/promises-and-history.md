# Keeping an author's work safe and shared: saving, version history, the online copy (send / get latest), choosing what to keep, drafts, bringing drafts together, and recovery. Read from the committed HEAD (8a23778, the branch of open PR #581, 0.11.32-beta), its docs, CHANGELOG, and GitHub issues and PRs (#50, #166, #273, #274, #310, #315, #358, #407, #408, #448, #485, #502, #516, #524, #553, #578, #581).

## Problems this exists to solve

- Nothing I write is ever lost: not by a crash, a forced quit, a dying laptop, a mistake, or two people editing. This is the owner's need #1 in #448, and it is treated as absolute: 'silent data loss … this product treats as unacceptable' (#50). It is high-stakes and continuous; every day of writing depends on it.
- I can go back to how the book was earlier if I change my mind, and see what changed first (#448 need #2, #408). This comes up occasionally, but at high-anxiety moments, such as after a bad edit, a bad merge or a co-author's rewrite. Today it only works for the whole book.
- My book is the same everywhere I or my collaborators open it: on a second computer, a new laptop, or a co-author's machine (#448 need #3). This is weekly for small teams (the Dimm City Field Guide has several writers) and rare but critical for solo authors after a lost computer.
- When something needs me, tell me in plain words with one thing to do, and otherwise tell me nothing (#448 need #4). This is a constant background need. The failure is either alarm fatigue or false calm (#516, #448 N2).
- Is my work safe right now? Can I close the laptop? The lid-close question comes up daily. It is complicated by sends batching every ~15 minutes, and by 'safe' being blocked while a choice is unanswered.
- Two of us changed the same passage, and I need to decide whose words survive without learning merge tools. This is rare for a solo author and regular for co-authors. It is the most re-designed problem in the product (0.5.2 chooser, then the 0.10.0 converge with markers, then the 0.11.22 two-versions panel, then 0.11.32 choose-first). The 2026-08-13 field incident dead-ended a real two-writer session.
- Work on a separate line of the book, such as a second edition, an editor's pass or a print-specific variant, without endangering the main text, and later bring the lines together (#273, #448, #524). This is less frequent, but when it goes wrong it goes badly: days of divergence from the Main draft that went unnoticed (#524).
- Keep up with what my co-author did while I wasn't looking, and not undo it by accident. Implicit in #524, and in the 'Leave out' and 'Undo' semantics.
- Get a book that started on my computer backed up online, without knowing what a repository is (#358). This is a one-time task, but it was the most common path and had no route until 0.11.17.
- Recover when backing up keeps failing (an expired sign-in, a damaged history, an online copy renamed or deleted) without a terminal. Infrequent, but each case is a support emergency for a non-technical writer (0.11.7, 0.11.9, 0.11.10, #502).
- Export and publish from the right state of the book: not a half-switched mix of two drafts (#502/#507), not with unsettled two-takes markers.

## Pain points today

- The conflict model keeps being reversed, and each version is declared final. The 0.5.2 interactive chooser was deleted in 0.10.0 after a field dead-end ('stale ids'). That gave way to the 0.10.0 converge with in-file markers ('the correct workflow for prose, ruled so by the owner'), then the 0.11.22 two-versions panel (#407), then the 0.11.32 / PR #581 choose-before-combine (owner request 2026-12-30). remaining-work.md still says 'do not relitigate'. The designer should treat the model as unsettled, not given.
- Repair has been built, deleted and rebuilt. #166 / 0.10.1 deleted the 16-handler recovery and repair ('git damage never threatens the book'). 0.11.9 re-added 'Repair online backup' and 'Scorched earth' (now 'Start over'). ADR 0010's status note still says repair was withdrawn and `gutterpress repair` is gone, while packages/cli/src/lib/remote-auth/repair.ts ships in the Online tab.
- Vocabulary churn across releases. A branch was a 'copy' (#273, 0.10.10), then a 'revision' (#448), now a 'draft'. The remote was the 'online repository', then the 'online backup', now the 'online copy'. The verb was Sync, then Back up now, now Send now. Getting had several names (Get changes, Get them, Get the changes, 'Get theirs, then send'); 0.11.32 says three, then Get latest. The tab went Connections → Backup → Online copy → Backup & history → Online. Leftovers at HEAD: 02-books.md says 'Pick the revision to open'; one switch is called 'Send changes online automatically' (Settings), 'Send changes automatically' (Online tab) and 'Back up online automatically' (10-settings.md and 09); the guide says 'Restore this version' where the UI says 'Restore the whole book to this version…'; history messages still say 'Saved before switching revision'.
- Redesigns repeatedly dropped working capabilities and needed 'restore' PRs: #485 (Get latest and Back up now folded into Sync), #484 (incoming versions shown only as a count), and #479, #481, #482, #483 (0.11.22 controls restored after 0.11.23). In the owner's words in #448: 'The whole online copy vs previous versions model is confusing, and it confounds the problem it is meant to solve.'
- The status click flip-flopped: in 0.11.30 clicking the status acted directly; in 0.11.31 it only opens a panel. The Online tab has been rebuilt at least five times (0.11.23 three cards, 0.11.24 Backup & history, 0.11.25 at-a-glance card, 0.11.30 by-file lists #553, 0.11.32 one sentence plus names #578, then PR #581).
- Data loss and corruption keep turning up in the sync layer. #50 (a racy-stat edit discarded). 0.10.1 (a sentence typed during a sync was overwritten; reported by a user). 0.11.7 (an empty history file after quitting mid-save meant every backup failed). #502 (an out-of-memory kill mid-switch left 673 deletions and mixed chapters). 0.11.32 (an interrupted Get latest could undo a collaborator's work online; quitting during an overlap could lose the other author's text). #166 (repair's backup committed and pushed).
- Status honesty bugs recur. 'Backed up' after nothing was sent. A calm status while saving was paused. A version marked Online that wasn't. False 'Main draft has 1 change'. 'Choose which to keep' with nothing to choose. Several network errors misreported as sign-in problems (404, ports containing 401/403, the first send of a new draft).
- 'Safe online' lags typing: local work goes up in ~15-minute batches, gets happen every ~2 minutes, and the exit send is bounded (orchestrator.ts). An unanswered overlap stops all sending until the author chooses, so 'not backed up' can persist without the author realising why.
- Drafts drift silently. The Main draft's new work never reaches another draft unless the author notices the line and clicks Bring them in (#524, still manual by design: 'no automatic merging into drafts').
- Settings scope is confusing. The Online tab is a per-book screen, but its switch writes the app-wide `versionHistory.autoSync` for every book (ProjectConnectionsSection.svelte:383). 'Keep version history' (app-wide) and 'Turn on version history' (per book) read as the same thing.
- Collaboration actions with social side effects are presented as small personal ones. 'Leave out' undoes a co-author's change online when sent. 'Undo' resets your file to the online text. 'Delete everywhere' and online Rename affect other people's working drafts.
- Choosing is fragile. Choices are remembered only while the app is open. 'Keep both' on a picture creates a `name.online.ext` sibling the author must later clean up. Legacy two-takes markers block export.
- Non-GitHub hosts and SSH are second-class. The author must use 'your usual Git tool' to download, and to switch to an https address (`git remote set-url …`). That contradicts the promise that authors never see git.
- Version history can only restore the whole book. Another draft's version can't be restored without switching first. 'Save a version' lives only in the status popover.
- Sign-in decay is the usual cause of 'every backup fails', and the fix is split between Accounts (Test sign-in / Sign in again…) and Online (Check the connection / Sign in again).
- Verification gaps the team admits. PR #581 is 'Not checked: the Windows and macOS builds, a real GitHub account, and a writer who hasn't seen it before'. PR #578: GitHub replies were simulated. There is no telemetry (#108), and the contract's task-completion targets include no saving, backup, collaboration or drafts task at all.
- The UX contract itself was judged unable to catch bad screens ('they restated the screens, so they could never show that one was wrong', PR #581). Seven rules were added on top: one decision at a time, a list is names, no paragraphs, everything has an undo, and so on. The Online tab now carries status, three file groups, per-file actions, choices, the location, a switch and four repair tools. That strains rules 1 and 3.

## Gaps

- No live sense of collaborators: no presence ('Grace is editing chapter 3'), no locks or warnings before two people edit the same passage, and no notification of what arrived after an automatic get beyond Version history.
- No review workflow for an editor or co-author: no comments, suggestions or tracked changes, and no 'approve this draft into Main'. An 'Editor's pass' is only a branch.
- No in-app way to invite or add a co-author. Access to the online copy is managed on github.com (or the other server), outside the app's vocabulary.
- No in-app open or download for books on non-GitHub servers, and no SSH support. Both need the author's own Git tool.
- No single-chapter or single-passage restore. No restore of another draft's version without switching. No 'copy this old paragraph back' from a comparison.
- No backup target other than a Git host. Google Drive and folders are publish targets only. There is no 'back up to Dropbox, a drive or a zip' for authors without GitHub, and no account-free off-machine safety.
- No guided 'set up my books on a new computer' flow that lists all of an author's online books. Open from GitHub is one book at a time.
- No immediate 'make sure everything is online now before I close the lid' guarantee. Sends batch every ~15 minutes and an unanswered choice blocks sending.
- Overlap choices are not persisted across restarts, and there is no 'decide later' state that still sends the non-overlapping work.
- No automatic or proactive keeping of drafts in step with the Main draft (explicitly out of scope in #524), and no warning before publishing from a draft that is behind Main.
- The CLI has no sync surface: `gutterpress build` doesn't fetch (out of scope in #524), so power users and CI get none of these guarantees.
- No measurement of whether authors succeed at any of this: no telemetry by decision (#108), and the contract has no usability targets for saving, versions, online or drafts tasks.

## Capabilities

### Auto-save and crash recovery

- **Where:** Invisible by default. The status bar reads Saving… / Unsaved changes / Couldn't save. Settings → Saving → 'Save changes automatically' (on by default). The editor's Save button and Ctrl/Cmd+S. Recovery appears as the Recover overlay after a crash.
- **Trigger:** Every edit. The file is written 2 s after the last keystroke (at most 12 s into unbroken typing), and a crash-recovery draft is written after 1 s. With auto-save off, leaving a file asks Save / Don't Save / Cancel.
- **Author must know:** Nothing while auto-save is on. With it off, they must remember to save, and the preview only updates on save.
- **Can go wrong:** The contract allows no loss beyond the debounce plus 1 s. Past field data loss in this area: an edit typed during a sync was overwritten and never committed (0.10.1, a user report of 'RELOADED FROM DISC' every minute). Another: a same-size rewrite within the same second was silently discarded by a forced checkout (#50).
- **Files:** docs/ux-design-contract.md §3; packages/desktop/src/lib/components/SettingsView.svelte:196; CHANGELOG 0.10.1, 0.11.1; issues #50, #274, #293

### Automatic versions (local version history)

- **Where:** Settings → Saving → 'Keep version history' (an app-wide switch). A book in a plain folder gets 'Turn on version history' in Book setup → Online and in the status popover. The New book wizard has a 'Keep version history' tick (on by default).
- **Trigger:** Quiet-period snapshots, plus a snapshot before every send, restore, draft switch or delete. Version history shows them as 'Automatic version'.
- **Author must know:** That a book can be a plain folder with no history. And that 'Keep version history' (app-wide) and 'Turn on version history' (this book) are two different things with nearly the same name.
- **Can go wrong:** A plain-folder book has no safety net beyond the file on disk. Turning version history off also disables sending ('Turn on Keep version history first'). Quitting during a write used to leave an empty history file, so every later backup failed with 'merge failed' (fixed 0.11.7).
- **Files:** packages/desktop/electron/auto-snapshot/scheduler.ts; packages/desktop/src/lib/components/SettingsView.svelte:197-199; docs/desktop-guide/02-books.md; issue #274

### Save a version (named)

- **Where:** The status bar's status popover only. It was taken off the Online tab in #553.
- **Trigger:** Author choice.
- **Author must know:** That a named version stands out in Version history with a star and its title.
- **Can go wrong:** Hard to find: it is only in the status popover, and an author looking for it in Version history won't find it there.
- **Files:** docs/ux-design-contract.md §3; issue #553; packages/desktop/src/lib/components/StatusBar.svelte

### Version history screen (browse, compare, restore the whole book)

- **Where:** Book setup → Drafts → 'Version history' on the open draft, and in every other draft's ⋯ menu. It opens as its own screen over Book setup; × or Esc closes it. Its parts: a list grouped by day, editing sessions folded together, a search box, the filters All / Named / Not online yet, file chips, a Changes | Pages switch, the comparisons 'What this version changed' and 'Compared with your book now' (Inline or Side by side), and the button 'Restore the whole book to this version…'.
- **Trigger:** The author wants to see or undo the past.
- **Author must know:** That restore is whole-book only. That another draft's versions can't be restored without switching to that draft first. That 'Not online yet' marks a version only this computer has. And that versions from collaborators that aren't on this computer yet sit in a banner with 'Get them'.
- **Can go wrong:** There is no single-file or single-passage restore. This is deliberate: the editor buffer is the only safe write path. Past bugs: lists cut short after merges (#472, #477), incoming versions shown only as a count (#484), a version marked Online that wasn't (0.11.32). Naming drift: the guide says 'Restore this version' and 'That version / Current', while the contract and code say 'Restore the whole book to this version…'.
- **Files:** packages/desktop/src/lib/components/VersionHistoryView.svelte, VersionCompareView.svelte; packages/desktop/src/lib/routes/version-timeline.ts; packages/cli/src/lib/version-changes.ts; docs/desktop-guide/09-versions-and-backup.md; issues #408, #448, #461

### One status control

- **Where:** The status bar, Authors only. It shows one message, such as 'Sent 3 minutes ago', 'New changes online', 'Choose what to keep in 1 file', 'Saving is paused — see Drafts' or 'Sign in to send'. A shape icon carries the tone. A click always opens a popover whose single button changes with the state: Save now, Choose, Get latest, Send now, Get latest and send, Sign in, Open Drafts, Online….
- **Trigger:** Always visible. The states have a fixed priority: unsaved and failed saves first, then version-history problems, two takes, files to choose, and online news.
- **Author must know:** That the popover's button, not the status text, is what acts.
- **Can go wrong:** The click behaviour has flip-flopped: in 0.11.30 a click acted directly, and from 0.11.31 a click only opens the panel. Honesty bugs that recurred: 'Backed up' after a pass that sent nothing (#448 N2), a calm status while saving was paused by a half-finished switch (#516), 'Choose which to keep' with nothing to choose (#581). The text ellipsizes in narrow windows.
- **Files:** packages/desktop/src/lib/save-status.ts; packages/desktop/src/lib/components/StatusBar.svelte; packages/desktop/src/lib/sync-status.ts; docs/ux-design-contract.md §3; CHANGELOG 0.11.24, 0.11.30, 0.11.31

### Set up an online copy (GitHub) for a book started locally

- **Where:** Status popover → 'Keep this book safe online…' → Book setup → Online. The steps are Turn on version history (if needed), Connect GitHub… (device code), then 'Name of the online copy' with 'Private: only you can see it', or 'Use an empty one you already made on GitHub', then 'Back up to GitHub'.
- **Trigger:** Once per book.
- **Author must know:** That a GitHub account is needed. The device-code sign-in. That an existing online copy must be empty, so they must leave 'Add a README' off on github.com, which the guide has to explain with '(GitHub calls it a repository)'.
- **Can go wrong:** The name is already taken. The chosen online copy already has files. No internet. A rejected sign-in. The send fails after the online copy was created (it is kept, and Try again reuses it). Until #358 (0.11.17) there was no path at all for this most common case.
- **Files:** packages/desktop/src/lib/components/BackupWizard.svelte; packages/cli/src/lib/remote-auth/online-backup.ts, github-repos.ts; packages/desktop/src/routes/api/remote/set-up-backup/+server.ts; issue #358

### Open a book from GitHub, or use another Git server

- **Where:** Start screen → Books → 'Open from GitHub' (Connect GitHub, choose the online copy, choose the book if there are several, 'Pick the revision to open', choose a folder). Other servers: Accounts → Other services (a token is checked with the server first), then Book setup → Online → Access token / Sign in.
- **Trigger:** A new computer, a co-author joining, or a book kept on GitLab, Gitea and the like.
- **Author must know:** For any server other than GitHub, the author must download the book 'with your usual Git tool' first. Gutterpress can't create online copies there, and can't open a book from them. SSH addresses aren't supported: the book shows 'Kept online with your own tool', and the guide tells the author to run `git remote set-url`.
- **Can go wrong:** A dead end for a non-technical author on any host other than GitHub. The open dialog still says 'revision', a leftover of the vocabulary churn (02-books.md step 4). Large repositories used to fail to open (0.11.10).
- **Files:** docs/desktop-guide/02-books.md; docs/desktop-guide/09-versions-and-backup.md#back-up-to-another-git-server; packages/desktop/src/lib/components/GitHubDialog.svelte, AccountsView.svelte; packages/cli/src/lib/remote-auth/github-auth.ts

### Automatic send and get, plus Send now / Get latest / Get latest and send

- **Where:** Background. The buttons are in the status popover and in Book setup → Online. There is a switch in Settings ('Send changes online automatically') and the same switch on the Online tab ('Send changes automatically'). A toast says 'New changes are online for this book' with Get latest.
- **Trigger:** A pass about 1 s after a book opens. Gets every ~2 minutes. Local work is sent in quiet batches about every 15 minutes, with a bounded send on exit. With automatic sending off, the app checks online every 5 minutes and when the window regains focus.
- **Author must know:** That 'safe online' can lag up to ~15 minutes behind their typing. That Get latest brings changes in without sending. And that the per-book switch on the Online tab actually changes an app-wide setting for every book.
- **Can go wrong:** Lots of shipped failures: 945 MB re-uploaded for a two-line edit, which then failed (0.11.29). Five quiet seconds failed a send (0.11.32). Port numbers containing 401/403 were read as a refused sign-in. 'Can't find the online copy' was reported as a sign-in problem (0.11.24). The first send of a new draft was taken for a rejected sign-in (#448). Expired GitHub sign-ins make every send fail. Get latest and Back up now were removed in a redesign and had to be restored (#485). The switch has three names across the Settings label, the Online tab label and the guides (10-settings.md and 09 say 'Back up online automatically').
- **Files:** packages/desktop/electron/auto-sync/orchestrator.ts (AUTO_SYNC_OPEN_DELAY_MS, the 2-minute tick, AUTO_SYNC_PUSH_INTERVAL_MINUTES); packages/cli/src/lib/remote-auth/sync.ts, transport.ts, sync-messages.ts; packages/desktop/src/lib/routes/sync-controller.svelte.ts; ProjectConnectionsSection.svelte:133,383,596; SettingsView.svelte:199; docs/sync-diagnostics.md

### Choose what to keep when both sides changed the same passage or picture

- **Where:** The status says 'Choose what to keep in N files' → Choose → Book setup → Online. It asks one passage at a time, 'On this computer' beside 'Online', with 'Keep this one' under each, plus 'Keep both' (the author's text first), Back, and 'Same for the rest of this chapter'. Then a summary of what will change; clicking a chapter changes a choice. Then 'Get latest and send' or 'Get latest'.
- **Trigger:** A pass that finds an overlap stops with `needs-choice`. Nothing has been combined or sent.
- **Author must know:** Which side is theirs. That 'Keep both' on a picture saves the online one beside it as `name.online.ext`, a second file they must deal with. That a chapter one side deleted and the other edited is kept. And that their choices last only while the app is open.
- **Can go wrong:** Until the author answers, nothing is sent, so a book with an unanswered overlap is not backed up. A choice made against a file that has since changed is asked again. Closing the app forgets the answers. The PR says this has not been tested with a writer who hasn't seen it, or on Windows, macOS or real GitHub.
- **Files:** packages/cli/src/lib/remote-auth/converge-merge.ts, sync-types.ts (FileChoice); packages/desktop/src/lib/components/ReviewOne.svelte, ReviewFiles.svelte; packages/desktop/src/lib/routes/review-picks.ts; packages/desktop/src/routes/api/_lib/review.ts; docs/adr/0010-convergent-sync-single-repair.md (amended 2026-12-30); PR #581

### Online tab file lists: Undo, Undo all, Bring them back, Leave out, Take it

- **Where:** Book setup → Online, below the one-sentence status. There are three groups: 'Changed in both places', 'Your changes' (Undo / Undo all / Bring them back) and 'New online' (Leave out / Take it). Clicking a file name shows its changes, who made them and when.
- **Trigger:** Only while something is waiting.
- **Author must know:** That Undo resets their own file to the online text (a version is saved first). And that 'Leave out' a collaborator's change means that 'when you send, it is undone online too'. In other words, it reverts a co-author's work for everyone.
- **Can go wrong:** 'Leave out' looks like a small personal action but has a social, destructive effect on co-authors. The list only exists while changes are waiting. After an automatic get there is no 'what came in' summary here; it is only in Version history.
- **Files:** packages/desktop/src/lib/components/ProjectConnectionsSection.svelte, ReviewFiles.svelte; packages/cli/src/lib/draft-changes.ts; docs/desktop-guide/09-versions-and-backup.md; issue #553; PR #581

### Drafts (branches): new, switch, rename, delete

- **Where:** The status bar shows the draft name, which opens a picker with 'Find a draft', 'You are here', 'New draft' / 'Create draft' and 'Manage drafts…'. Book setup → Drafts tab: the open draft on top, then the others, each with 'Bring in…', 'Switch' and a ⋯ menu holding Version history, Rename… and Delete… ('Delete on this computer only' / 'Delete everywhere', with a count of the versions that exist nowhere else). Each row shows 'not online yet'.
- **Trigger:** A second edition, an editor's pass, an experiment.
- **Author must know:** That a draft is a separate line of the whole book, not a copy of a chapter. That drafts go online at the next send. That renaming or deleting online affects co-authors ('anyone else working on it keeps the old name until they switch'). And that the files on disk change when they switch.
- **Can go wrong:** New draft and Switch froze during a running send (fixed in #581), and ignored unsaved text in Book setup. An app killed mid-switch left a book half on one draft and half on another (#502); it is now journalled in `.git/gutterpress-switch.json` and rolled back at open, with a banner and the status 'Saving is paused — see Drafts' (#516). Rename and delete refuse when the online copy is ahead or out of reach. Drafts brought into each other could never be sent (0.11.32).
- **Files:** packages/desktop/src/lib/components/DraftPicker.svelte, RevisionsList.svelte (deleted in the working tree), ProjectSettingsView.svelte; packages/cli/src/lib/remote-auth/revisions.ts; packages/cli/src/lib/source-provider.ts (repairInterruptedSwitch, switchBranch); packages/desktop/src/lib/revision-name.ts; issues #273, #448, #502, #516

### Bring in… another draft, or the Main draft's new work

- **Where:** Book setup → Drafts → 'Bring in…' on a row. It asks the same questions as Online, then lists what is coming in with Leave out, then 'Bring in'. On a draft other than the Main draft, the author is told 'The Main draft has N changes this draft doesn't have yet' (with who and when) and gets a prompt.
- **Trigger:** Manual only. The Main draft is read on the draft's own online-check schedule, and nothing is merged into a draft automatically.
- **Author must know:** That co-authors working on the Main draft do NOT flow into their draft by themselves. That the other draft stays as it is. That nothing is sent until the next pass. And that bringing their draft back into the Main draft is the same action done from the other side (switch first).
- **Can go wrong:** A real field case: a writer worked for days on a draft while a co-writer edited chapters on Main. The draft never showed those edits, and someone had to merge by hand with git (#524). The change counts were once wrong, counting merge versions (0.11.31).
- **Files:** packages/desktop/src/lib/components/DraftReview.svelte; packages/cli/src/lib/remote-auth/sync.ts; issue #524; CHANGELOG 0.11.25, 0.11.31, 0.11.32

### Two takes (legacy markers from 0.11.31 and earlier)

- **Where:** Problems list → 'Two takes'. The status says 'Choose which to keep', which opens Problems. A card above the text in the editor offers Keep yours / Keep online / Keep both, with Undo (Ctrl/Cmd+Z). The preview shows two boxes.
- **Trigger:** A book that still holds `<<<<<<< your version` / `>>>>>>> online version` blocks written by the old converging sync.
- **Author must know:** That the book won't export until these are settled.
- **Can go wrong:** Export is blocked. The older model made the author blend passages by hand-editing marker lines, and before a check was added a stray `=======` printed as a chapter-sized heading (#166, #407).
- **Files:** packages/cli/src/lib/two-versions-markers.ts, markdown/two-versions.ts; packages/desktop/src/lib/editor/two-versions.ts; packages/desktop/src/lib/components/TwoVersionsPanel.svelte; issue #407

### When sending keeps failing: Check the connection, Sign in again, Repair…, Start over…

- **Where:** The foot of Book setup → Online ('Not working?'). 'Repair…' also appears beside Try again after two failed sends. Accounts has 'Test sign-in' / 'Sign in again…' for GitHub.
- **Trigger:** Repeated send failures, a damaged history, a lost sign-in.
- **Author must know:** The difference between 'Check the connection' (this book's online copy) and Accounts → 'Test sign-in' (the account). Repair replaces this book's history with a fresh download: their files win, the old history is set aside in the app's data folder, and a change made online since the last sync stays only in history (there is no three-way merge). Start over keeps a safety folder, downloads afresh, puts their files back on top, and closes the book. Each asks once more.
- **Can go wrong:** Repair has been built, deleted (0.10.1/#166, −3,718 lines, 'git damage never threatens the book') and rebuilt (0.11.9 'Repair online backup', 'Scorched earth', now 'Start over'). ADR 0010 still says repair was withdrawn and `gutterpress repair` is gone, yet `remote-auth/repair.ts` ships. Repair's `.git-damaged` backup was once committed and pushed into the author's book (#166).
- **Files:** packages/cli/src/lib/remote-auth/repair.ts; packages/desktop/src/routes/api/remote/repair/+server.ts, repair-preview/+server.ts; ProjectConnectionsSection.svelte; packages/desktop/src/lib/routes/backup-card.ts; docs/adr/0010-convergent-sync-single-repair.md

### Accounts and identity

- **Where:** The Accounts page (start screen header, Settings, the status bar icon, Book setup → Online): Your name and email, GitHub (Connect / Test sign-in / Sign in again… / Disconnect), Other services (host, username, token), and Publishing keys. An 'Add your name & email' notice appears over a book.
- **Trigger:** First send, or the notice.
- **Author must know:** That the name and email label who changed what in Version history. Left empty, a version uses the Git name and email already set on this computer, or else 'gutterpress'.
- **Can go wrong:** The first-launch banner interrupted with version-control jargon (#315). Expired tokens silently stop all backups until the author signs in again. Tokens are never shown, so Edit means pasting a new one.
- **Files:** packages/desktop/src/lib/components/AccountsView.svelte, GitHubConnect.svelte; packages/desktop/electron/github-device-flow.ts; packages/cli/src/lib/remote-auth/token-store.ts; docs/desktop-guide/10-settings.md#accounts

### Reader mode

- **Where:** Settings → How you use Gutterpress → Reader (the default on a new install).
- **Trigger:** Mode choice. Creating a book switches to Author.
- **Author must know:** That a Reader sees no status, draft or online controls and no toasts, gets the latest automatically whatever the send setting says, and never sends.
- **Can go wrong:** A new install starts as a Reader, so a new author sees none of the safety UI until they switch modes.
- **Files:** docs/desktop-guide/01-install.md; docs/ux-design-contract.md §3; issue #448 D11

### Sync logs and diagnostics

- **Where:** Version history → Technical details; the start screen's Troubleshooting → Logs / Diagnostics / Report a problem.
- **Trigger:** Support.
- **Author must know:** Nothing. This is for whoever is helping them.
- **Can go wrong:** Logs contain paths and repository identifiers, so they are not anonymous. Before 0.11.29 a manual send left no log record.
- **Files:** docs/sync-diagnostics.md; packages/cli/src/lib/remote-auth/operation-log.ts
