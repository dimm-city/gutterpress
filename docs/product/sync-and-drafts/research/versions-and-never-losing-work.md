# Going back in time and never losing work (versions, restore, compare, crash drafts, outside edits, interrupted operations). Everything here was read from the committed state (HEAD) of /home/user/gutterpress.

## Problems this exists to solve

- 'I deleted or rewrote a passage and now want the old wording back.' Very common: weekly or daily during revision. Medium pain each time, but high cumulative frustration because there is no direct path today.
- 'I want one chapter as it was last Tuesday, without losing this week's work on the other chapters.' Common during structural revision. High pain: today it means restoring the whole book or copying by hand.
- 'What did I (or my co-author/editor) actually change since the version I sent out?' Common at every hand-off to an editor, beta reader or printer. High stakes: they need it in readable prose, not raw markdown lines.
- 'Mark this moment' (sent to editor, sent to printer, before the big rewrite) so it can be found months later. Done at every milestone, a few times per book. Missing it is very costly when an older milestone has to be reproduced (a reprint, a contract dispute).
- 'Did I lose anything?' after a crash, power cut, laptop sleep or forced quit. Rare but catastrophic. The author needs a calm, certain answer and a way to see the rescued text against what is saved.
- 'Something else changed my file' (Dropbox/OneDrive/iCloud sync, a second editor, a co-author's pull). Occasional, and for cloud-drive users frequent. Today the author must pick a side blind, and either choice can destroy work.
- 'I tried an experiment and want to throw it away' or 'go back to how things were an hour ago'. Frequent in drafting. Wants a quick, reversible undo beyond Ctrl+Z, which resets when they switch files.
- 'Undo my undo': after restoring the wrong version, get back to where they were. Occasional, and high anxiety in the moment.
- 'Find the version where X was still in the book' by its content, not by date or filename. Common when hunting for cut material. Impossible today.
- 'I don't want to think about any of this': trust that work is kept, without understanding versions, drafts, copies, online copies, emergency saves or repair copies. A constant need; the current mix of concepts erodes trust.
- 'Something got interrupted (switch, sync, repair) and the app says things are paused or mixed': what state is my book in, and what is safe to press? Rare but frightening, and a single wrong click can lose work.

## Pain points today

- Naming a version ('Save a version') is effectively unreachable. Its only button in committed code is the status popover's primary action in the 'Versions need attention' failure state (packages/desktop/src/lib/save-status.ts L282). The contract claims it is on the status bar, and the guide never explains it.
- Version history is buried at Book setup -> Drafts -> Version history. Going back in time is filed under 'Drafts', a different idea, and nothing in the editor, file tree or status popover opens it.
- Restore is all-or-nothing, and its scope is wider than it says. It rewrites the whole repository tree (gitScopeFor -> repoRoot), so in a multi-book repo restoring one book rolls back the sibling books and shared styles, while the button says 'Restore the whole book'.
- No per-file or per-passage restore from Version history, although the lib's putFilesBack({files, from}) already supports any file from any version (packages/cli/src/lib/draft-changes.ts). The desktop exposes it only as Online-tab 'Undo' (back to the online state), and not at all for books without an online copy.
- No undo after a restore. 'Automatic version before restoring' is folded into an 'Editing · N automatic versions' session row and labelled 'Automatic version', so getting back means digging through the list.
- The star and the 'Named' filter are unreliable: 'Went back to an earlier version', 'Put back X', 'Undid the changes to X', bring-in versions and outside-Git commits all count as author-named milestones (version-timeline.ts versionKind falls back to 'manual').
- Meaningful automatic versions lose their meaning: 'Before deleting chapter-02.md' shows only as 'Automatic version' inside a folded session.
- The compare shows raw markdown/CSS source lines, not prose, and the Pages view shows old pages with no change highlighting, so a non-technical author reads a programmer's diff.
- Search can't search text: only version notes and changed file names, and only after each version's changes have loaded.
- Without an online copy, automatic versions happen only after 10 quiet minutes (packages/cli/src/lib/host-policy.ts). Long uninterrupted sessions produce no restore points until the author pauses or closes the book.
- Editor Ctrl+Z history is thrown away on every file switch (MarkdownEditor.switchFile -> view.setState).
- The outside-edit banner ('Reload' / 'Keep yours') offers no compare and no keep-both. Reload permanently discards unsaved typing and its crash draft; Keep yours overwrites an outside version that is probably unversioned.
- Crash drafts are silently deleted if the file's disk mtime moved after the crash (packages/desktop/electron/recovery.ts listRecovery). A sync or cloud-drive touch before reopening loses the rescued text without a prompt.
- Crash recovery's 'Compare with the saved file' is two raw text blocks with no highlighting, and its words ('Recover', 'emergency save') differ from the rest ('Restore', 'version').
- Only the most recent file delete can be undone. In a plain folder a second delete makes the first permanent.
- Too many separate stores of old work, each with its own words and screens: versions (automatic/named), the crash 'emergency save', the recently-deleted hold, 'Saved copies after a repair', the Start-over 'safety folder', the Online-tab 'Undo/Bring them back', the Design 'Undo changes', and the legacy 'Two takes'.
- Confusing switches: global Settings 'Keep version history' only stops automatic versions (history continues, and it also disables automatic sending), while book-level 'Turn on version history' is a different control with the same name.
- Doc drift: the guide says 'Restore this version' -> 'Restore', but the UI says 'Restore the whole book to this version…' -> 'Restore the whole book'. The guide doesn't cover crash recovery, the outside-edit banner or naming a version.

## Gaps

- Restore a single chapter/file (or a chosen set of files) from any version, as one undoable version. The lib (putFilesBack with from) already does this; the desktop has no UI for it.
- Restore or copy a single passage from an old version into the current text (pick a changed block -> 'Put this back'), instead of copying by hand from a read-only diff.
- An always-available 'Save a version / Name this moment' entry point (toolbar, menu, shortcut, status popover), plus renaming or annotating an existing version, including an automatic one, to turn it into a milestone after the fact.
- Open history from where the author is: 'History of this chapter' from the editor or file tree, filtered to one file, without going through Book setup -> Drafts.
- A one-click 'Undo restore' (go back to just before the last restore, delete or bring-in).
- A prose-level compare: rendered text with insertions and deletions highlighted, and change highlighting on the Pages view, for comparing against a milestone ('since Sent to editor').
- Compare any two versions, or the current book against a named milestone, not only a version against its parent or against now.
- Full-text search across history ('when did this sentence disappear?').
- Book-scoped restore and history in multi-book repositories, so one book's restore doesn't roll back its siblings.
- Restore points during long uninterrupted sessions without an online copy (time-based, not only quiet-period-based), and the ability to tell the author what a session row actually contains (deletes, restores, before-switch).
- An outside-edit resolution that shows both versions and offers keep both / merge / save the other one as a version, rather than a blind binary choice.
- Crash drafts that are never deleted silently: at least keep them as a recoverable version, or ask, when the disk file changed after the crash. Cover more than the one open buffer.
- Multi-level undo of deletes (a trash with more than the last item), including plain folders.
- Editor undo history that survives switching files (and ideally restarts).
- One mental model and one place for all kept work (versions, crash saves, deleted items, repair copies, safety folders), with consistent words.
- A clear 'state of your book' explanation after interrupted operations: which files are mixed, and a preview of what each choice would do.

## Capabilities

### Automatic save to disk (typing -> file)

- **Where:** Invisible. The status bar says 'Saving…' / 'Unsaved changes' / 'Couldn't save'. Settings -> Saving -> 'Save changes automatically' (on by default).
- **Trigger:** Each edit. Saves after 2 s of no typing, and at most 12 s into continuous typing. Also saves when the window loses focus. With the setting off, nothing reaches disk until Ctrl/Cmd+S, the toolbar Save button, or Save in the leave-file prompt.
- **Author must know:** 'Saved' means saved to this computer. It does not mean a version exists. With autosave off, unsaved text exists only in memory and in the emergency draft.
- **Can go wrong:** With autosave off, the status reads 'Unsaved changes' (warn). A failed write reads 'Couldn't save' with 'Try again'. If the file changed on disk since it was loaded, the save is held back and the outside-edit banner appears instead (see below).
- **Files:** packages/desktop/src/lib/editor/buffer-state.svelte.ts (DEFAULT_SAVE_DELAY_MS=2000, DEFAULT_SAVE_MAX_WAIT_MS=12000, performSave, flushOnFocusLoss); packages/desktop/src/lib/save-status.ts; packages/desktop/src/lib/components/SettingsView.svelte (Saving section)

### Automatic versions (the safety net)

- **Where:** Invisible while working. They show in Version history as 'Automatic version', folded into rows such as 'Editing · 14 automatic versions' with a time span. Settings -> Saving -> 'Keep version history' (global, on by default) turns them off.
- **Trigger:** Any write inside the open book or its repository restarts a 10-minute quiet timer (a fixed value the author cannot change). A version is taken only after 10 minutes with no edits, or when the book is closed or switched, or the app quits. Books with an online copy also get 'Automatic version before backing up' on every send pass (every ~2 minutes when automatic sending is on). Restore, switching drafts, deleting a file, Undo/Bring in and Repair each take a version first.
- **Author must know:** Without an online copy, someone who writes for two hours without a 10-minute pause gets no new automatic version until they stop. 'Keep version history' off stops only the automatic versions: restore, delete and switch still make versions, and the book keeps its history. The same switch also blocks 'Send changes online automatically'.
- **Can go wrong:** After 3 failures in a row (a stale lock, permissions), the status bar says 'Versions need attention', the Online tab says 'Automatic versions aren't working right now. Try Save a version…', and the primary action becomes 'Save a version'. A clean tree is not counted as a failure. A plain folder (no version history) gets no versions at all; the status says 'No version history' with 'Turn on version history'.
- **Files:** packages/desktop/electron/auto-snapshot/scheduler.ts (AUTO_SNAPSHOT_FAILURE_THRESHOLD=3); packages/cli/src/lib/host-policy.ts (AUTO_SNAPSHOT_DEFAULT_MINUTES=10, autoSnapshotDelayMs); packages/desktop/electron/main.ts (~L495-515 onEditSignal/onStop flush); packages/desktop/electron/server-bridge/write-hooks.ts; packages/cli/src/lib/source-provider.ts (AUTO_SNAPSHOT_MESSAGE)

### Named version / milestone ('Save a version')

- **Where:** A prompt titled 'Save a version' with the field 'Name this version (optional), for example: Sent to printer' and a 'Save version' button. The toast says 'Saved a version.' In the list it shows with a star, and the 'Named' filter chip selects it.
- **Trigger:** In committed code the only button that calls it is the status popover's primary action, and that appears only in the 'Versions need attention' state (save-status.ts L282). No menu item, toolbar button, shortcut or ordinary status state offers it. The UX contract says 'Save a version is on the status bar', and the desktop guide never explains how to name a version.
- **Author must know:** Before saving it flushes the editor and checks for unversioned changes. If nothing changed, it returns quietly without asking for a name.
- **Can go wrong:** In practice an author cannot mark 'Sent to editor' or 'Before big rewrite' when they want to, so the milestone concept exists in the data and the list but has no everyday entry point. 'Nothing new to save' returns quietly, so a milestone on an already-saved state cannot be recorded either: the name is never asked for and never stored.
- **Files:** packages/desktop/src/routes/+page.svelte (saveVersion ~L2984-3017, onSaveVersion ~L3504); packages/desktop/src/lib/save-status.ts (L270-283); packages/desktop/src/lib/components/StatusBar.svelte (run(), case 'save-version'); packages/desktop/src/lib/components/StatusPopover.svelte; packages/desktop/src/routes/api/vcs/save-snapshot/+server.ts; docs/ux-design-contract.md L598

### Version history screen (browse the timeline)

- **Where:** Full-screen overlay titled 'Version history' (or 'Version history: <draft>'). The ONLY way in is Book setup -> Drafts -> the 'Version history' button beside the open draft, or another draft's ⋯ menu -> 'Version history'. Nothing in the editor, file tree, status bar or status popover leads there. Close with × or Esc to return to Book setup.
- **Trigger:** The author goes looking for an old version.
- **Author must know:** You get there through 'Drafts', which is a separate idea (lines of work). The left list is newest first, grouped by day ('Today', 'Yesterday', a date). Runs of automatic versions fold into 'Editing · N automatic versions'; a gap of 60 minutes starts a new session. Each row shows a summary such as 'ch14.md · 1 paragraph', or 'No changes'. Starred rows are 'named'. 'not online yet' marks versions not backed up. There is a search box ('Find a version or a file — e.g. ch07') and chips 'All · Named · Not online yet · N'. ↑/↓ move between versions, ←/→ between files, Alt+↓ jumps to the next change. 'Show older versions' pages back. 'Technical details' shows the sending log.
- **Can go wrong:** Search matches only version titles/notes and changed FILE NAMES, never the text, so 'find when the lighthouse paragraph disappeared' is impossible. A file-name search only works once each version's changes have loaded ('Still looking through the files of N versions…'). Older versions match only after 'Show older versions'. The 'Named' filter and the star also catch machine messages that aren't in the automatic list: 'Went back to an earlier version' (every restore), 'Put back X', 'Undid the changes to X', bring-in versions, and any commit made with outside Git tools all show as starred 'named' versions. 'Before deleting chapter-02.md' counts as automatic, gets folded into a session and is shown only as 'Automatic version' or its file summary, so the version from just before a delete is hard to find. In a multi-book repository the list holds whole-repository versions, so other books' edits appear too. Errors show 'Couldn't list the versions. … Try again'.
- **Files:** packages/desktop/src/lib/components/VersionHistoryView.svelte; packages/desktop/src/lib/routes/version-timeline.ts (AUTOMATIC_MESSAGES, versionKind, isNamed, editingSessions, SESSION_GAP_MS, matchesVersion); packages/desktop/src/lib/routes/version-changes-controller.svelte.ts; packages/desktop/src/lib/components/RevisionsList.svelte (L295, L377); packages/desktop/src/routes/+page.svelte (~L3589-3599)

### See what changed (file compare)

- **Where:** Version history, right pane. The selected version shows 'Changed files' as chips ('chapter-02.md · 3 paragraphs changed', 'styles/book.css · 1 rule changed', 'art/cover.png · replaced', 'and N more'). Under the 'Changes' tab is a compare view with the toggle 'What this version changed' / 'Compared with your book now', the layout 'Inline' / 'Side by side', and 'Change 2 of 5' with up/down arrows. The labels are 'Before' / 'After · this version' or 'This version' / 'Your book now'.
- **Trigger:** Selecting a version opens its first changed text file automatically. Clicking a chip switches files.
- **Author must know:** The compare shows the raw markdown/CSS source line by line, not the rendered prose. The hints count paragraphs (blank-line blocks) or CSS rules. The view is read-only: nothing can be picked, accepted or applied from it.
- **Can go wrong:** Pictures and other binary files say 'This file is a picture or another kind of file that has no text to compare.' (no visual before/after). There is no visual compare of rendered pages. An identical file says 'This version left this file as it was.' Versions that are only online can't be compared until 'Get latest'. Copying old text out of the read-only compare is the only way to recover a passage, and nothing in the UI suggests it (the editor is set non-editable; whether selection and copy work was not checked).
- **Files:** packages/desktop/src/lib/components/VersionCompareView.svelte; packages/desktop/src/lib/editor/version-diff.ts (@codemirror/merge, readOnly + editable false); packages/cli/src/lib/version-changes.ts (changeHint, listVersionChanges, compareVersionFile); packages/cli/src/lib/text-diff.ts

### See an old version as pages

- **Where:** Version history -> 'Pages' tab. The whole book as it was then, rendered read-only. It says 'Getting this version's pages ready…' while it renders.
- **Trigger:** Clicking Pages (rendered on demand, one version at a time). Selecting another version returns to Changes.
- **Author must know:** Nothing on disk changes. It is a separate render of an exported tree.
- **Can go wrong:** Disabled for online-only versions. Changes are not highlighted on the pages, so the author has to spot differences by eye. The error shows 'Couldn't show this version's pages. … Try again'.
- **Files:** packages/desktop/src/lib/components/VersionHistoryView.svelte (showPages/closePages); packages/desktop/electron/version-preview.ts; packages/desktop/src/routes/api/vcs/open-version-preview/+server.ts; packages/cli/src/lib/version-changes.ts (exportVersionTree)

### Restore the whole book

- **Where:** Version history -> 'Restore the whole book to this version…' opens an inline confirm: 'Restore the whole book to this version? Every file goes back to how it was on <date>. Your current work is saved as a version first.' with 'Cancel' / 'Restore the whole book'. Afterwards it says: 'Restored the whole book to "<title>" (<date>). Your earlier work is saved as a version, so you can come back to it.' with 'Dismiss'.
- **Trigger:** The author picks a version and confirms.
- **Author must know:** It only works on the open draft. Another draft's history says 'To restore this version, switch to this draft first.' Online-only versions are disabled ('Get this version onto this computer first'). The restore does not rewind history: it adds a new version 'Went back to an earlier version' on top (after 'Automatic version before restoring'), and that version is sent online like any other change, so collaborators get it.
- **Can go wrong:** The scope is the whole repository (gitScopeFor = repoRoot): in a multi-book repo, restoring one book also rolls back every sibling book and the shared styles, yet the UI says 'the whole book'. There is no Undo button after a restore; to undo, the author has to find 'Automatic version before restoring', which is folded inside an automatic editing session, and restore it. After a restore the open editor is reconciled with disk; with autosave off and unsaved typing, this would probably show the 'changed outside Gutterpress' banner for the app's own restore (inferred, not run). If it fails after the safety version: 'Going back to that version didn't finish, but your work is safe…'. The guide calls the buttons 'Restore this version' and 'Restore', which doesn't match the UI.
- **Files:** packages/desktop/src/lib/components/VersionHistoryView.svelte (restore()); packages/desktop/src/routes/api/vcs/restore-snapshot/+server.ts; packages/cli/src/lib/source-provider.ts (restoreVersionWithBackup L1679, RESTORE_BACKUP_MESSAGE, RESTORED_VERSION_MESSAGE, saveTreeUnlocked, gitScopeFor L104); packages/desktop/src/routes/+page.svelte (onSnapshotRestored L437); docs/desktop-guide/09-versions-and-backup.md

### Restore a single chapter/file (does not exist in the UI as such)

- **Where:** Not offered in Version history. The component's own header comment says: 'There is no "restore just this file"'. The nearest things are on the Online tab, under 'Your changes': 'Undo' / 'Undo all' (put a file back as it is ONLINE) and 'Bring them back' (reverses that).
- **Trigger:** Online tab only, and only for files that differ from the online copy.
- **Author must know:** The lib already has putFilesBack({files, from}), which can put any file back as any version had it and save that as a version. The desktop only calls it with from=undefined (as online) or from=before (Bring them back).
- **Can go wrong:** A book with no online copy has no per-file undo at all ('This draft isn't online yet, so there is nothing to go back to. Version history has its earlier versions.'). To get one old chapter back, an author must restore the whole book (losing later work in every other chapter, though it is versioned) or copy the text by hand out of the read-only compare.
- **Files:** packages/cli/src/lib/draft-changes.ts (putFilesBack); packages/desktop/src/routes/api/vcs/put-files-back/+server.ts; packages/desktop/src/lib/api.ts L782; packages/desktop/src/lib/components/ProjectConnectionsSection.svelte (putBack/undo L328-343, L566); packages/desktop/src/lib/components/VersionHistoryView.svelte (header comment)

### Restore a single passage (does not exist)

- **Where:** Nowhere. Editor Ctrl/Cmd+Z covers in-session edits only.
- **Trigger:** -
- **Author must know:** Editor undo history is per open file and is thrown away when switching files (MarkdownEditor.switchFile calls view.setState(buildState(...))), and when the app restarts.
- **Can go wrong:** 'I deleted a paragraph yesterday' has no direct path: find the version (search can't search text), open the compare, copy by hand, paste. The Design screen has its own separate 'Undo changes' for styles, a third idea of undo.
- **Files:** packages/desktop/src/lib/components/MarkdownEditor.svelte (buildState L388, switchFile L489-499); docs/desktop-guide/03-write-and-preview.md L85; docs/desktop-guide/05-design.md L71-81

### Crash recovery ('Unsaved changes found')

- **Where:** A modal on launch, after the book opens: 'Unsaved changes found'. 'The app kept a temporary emergency save of edits that weren't saved when it closed unexpectedly. Recover them into the editor, or discard them. This is separate from your version history.' Each file has 'Recover', 'Discard' (a second click: 'Really discard? This can't be undone', plus 'Cancel'), and 'Compare with the saved file', which shows 'Your unsaved changes' and 'Saved file' as two plain text panes. The footer has 'Report a problem' and 'Decide later'.
- **Trigger:** The editor writes a sidecar draft of the open buffer 1 s after each edit to userData/recovery/<sha1>.md. A successful save clears it. On the next open of THAT book, any leftover drafts are offered.
- **Author must know:** Only the file open in the editor is covered, one draft per file path, holding the latest content. The drafts sit outside the book and are not versions. 'Recover' loads the text into the editor, which then saves. 'Decide later' hides the dialog until the book is opened again.
- **Can go wrong:** Drafts are deleted SILENTLY when the file on disk changed after the draft's baseline (mtime moved), or matches the draft. If, after a crash, a sync, another editor or an auto-pull touches the file before the book is reopened, the unsaved edits are thrown away with no prompt. The compare is two raw text blocks with nothing highlighted. The vocabulary differs: 'Recover' here, 'Restore' for versions, 'emergency save'. A draft is offered only when the same book is reopened. Switching drafts clears drafts for files the switch changed. Reload in the outside-edit banner and 'Don't Save' also delete the draft.
- **Files:** packages/desktop/src/lib/components/CrashRecoveryDialog.svelte; packages/desktop/src/lib/routes/crash-recovery-controller.svelte.ts; packages/desktop/electron/recovery.ts (writeRecovery, listRecovery staleness sweep L170-215); packages/desktop/src/lib/editor/buffer-state.svelte.ts (scheduleRecovery/doRecovery L231-248, acceptExternal, discard); packages/desktop/src/routes/api/recovery/*

### Edits made outside the app

- **Where:** A banner above the editor: '<file> was changed outside Gutterpress.' with 'Reload' and 'Keep yours'. If the buffer has no unsaved changes, the file reloads silently.
- **Trigger:** The file on disk changes (another editor, a sync, a cloud-drive client, Git) while the editor holds unsaved changes, or a save finds the disk version moved.
- **Author must know:** 'Reload' throws away the in-app edits that aren't saved, and also deletes their crash draft. 'Keep yours' overwrites the outside version on the next save. Every outside write restarts the 10-minute automatic-version timer, so the outside version only becomes a version if 10 quiet minutes pass first.
- **Can go wrong:** The banner offers no compare, no 'keep both' and no merge, though the two-takes and Online flows have those patterns. Either button can destroy one side permanently: Reload loses typed text that never reached disk, and Keep yours overwrites an outside version that was likely never versioned. 'Outside Gutterpress' is also what the author sees when the app itself rewrote the file (restore, draft switch). The guide doesn't document the banner.
- **Files:** packages/desktop/src/lib/components/ExternalEditBanner.svelte; packages/desktop/src/lib/editor/buffer-state.svelte.ts (performSave external check, acceptExternal L428, keepMine L446); packages/desktop/src/routes/+page.svelte (~L3237-3243 reloadExternal/keepMineExternal)

### Delete a file with safety

- **Where:** File tree -> Delete (two-step inline confirm), then a toast 'Deleted …' with 'Undo'.
- **Trigger:** The author deletes a file or folder.
- **Author must know:** With version history, a version 'Before deleting <name>' is taken first. If that fails, nothing is deleted. The item is moved to userData/recently-deleted, so Undo moves it back.
- **Can go wrong:** Only the most recent delete can be undone: each new delete empties the holding folder. For a plain folder (no history), a second delete makes the first one permanent. Undo refuses when something now has that name ('Something with that name is there again — nothing was restored.'). The 'Before deleting' version gets folded into an automatic session and is labelled only 'Automatic version'.
- **Files:** packages/desktop/src/routes/api/fs/delete/+server.ts; packages/desktop/src/routes/api/fs/_shared/recently-deleted.ts; packages/desktop/src/routes/api/fs/undo-delete/+server.ts; docs/desktop-guide/03-write-and-preview.md L95

### Interrupted draft switch

- **Where:** Status bar 'Saving is paused — see Drafts' (popover: 'Switching drafts didn't finish, so saving and building are paused…' with 'Open Drafts'). The Book setup -> Drafts banner 'Switching drafts didn't finish' has 'Put the book back' and 'Keep the files as they are' (a dialog: 'Your book will stay exactly as it is now, which may mix files from two drafts. A copy is kept, so you can still restore.').
- **Trigger:** A crash or failure in the middle of a switch.
- **Author must know:** Saving AND building stop until the author chooses. They must understand that the files on screen may be a mix of two drafts.
- **Can go wrong:** 'Still couldn't put the book back. Your files are unchanged.' The author has no way to see which files are mixed before choosing.
- **Files:** packages/desktop/src/lib/components/RevisionsList.svelte (L306-321, keep-as-is dialog L494-503); packages/desktop/src/lib/save-status.ts (switch-paused); packages/cli/src/lib/switch-crash-recovery.test.ts

### Saved copies after a repair or failed switch

- **Where:** Book setup -> Drafts banner 'Saved copies after a repair'. Each row reads 'Copy from <when>, from "<draft>"' and says either 'Your changes are saved in a version' or 'Not saved anywhere else', with 'Restore files from this copy' and 'Discard' ('Discard and lose the files' when not saved elsewhere).
- **Trigger:** Online -> Not working? -> 'Repair…' or 'Start over…', or an interrupted switch.
- **Author must know:** A third store of old work, besides versions and crash drafts. Restoring it saves current work as a version first. 'Start over…' leaves a safety folder at a filesystem path shown in the message ('Show in folder').
- **Can go wrong:** Old history after a Repair is 'kept aside in the app's data folder', so the old versions can no longer be browsed in-app. The words 'copy', 'online copy', 'repair copy' and 'safety folder' overlap.
- **Files:** packages/desktop/src/lib/components/RevisionsList.svelte (L322-344, L504-525); packages/desktop/src/routes/api/vcs/restore-repair-copy/+server.ts; packages/cli/src/lib/remote-auth/repair.ts; packages/desktop/src/lib/components/ProjectConnectionsSection.svelte (L473, L491, L620-630)

### Interrupted send/sync and same-passage conflicts

- **Where:** Status 'Choose what to keep in N files' -> 'Choose' -> Setup -> Online, one passage at a time: 'On this computer' / 'Online' with 'Keep this one', 'Keep both', 'Back' and 'Same for the rest of this chapter'. Old books may still hold marker blocks, which the TwoVersionsPanel card above the editor handles: 'Keep yours' / 'Keep online' / 'Keep both' (or 'Delete it' when one side is empty), 'Compare the text', and an Undo toast.
- **Trigger:** The same passage was changed here and online. A sync killed mid-way is designed to cost nothing on the next sync.
- **Author must know:** Nothing combines until every passage has an answer. Answers last only while the app is open. 'Keep both' puts your text first. A picture kept both ways is saved as cover.online.png.
- **Can go wrong:** The legacy 'Two takes' blocks prevent export until settled. Answers are lost if the app closes and are asked for again if the file has changed.
- **Files:** packages/desktop/src/lib/components/TwoVersionsPanel.svelte; packages/desktop/src/lib/editor/two-versions.ts; packages/cli/src/lib/markdown/two-versions.ts; packages/cli/src/lib/two-versions-markers.ts; packages/cli/src/lib/remote-auth/sync-interrupted.test.ts; docs/desktop-guide/09-versions-and-backup.md (When you and someone else changed the same passage)

### Versions only in the online copy

- **Where:** Version history list header: '2 versions from Grace aren't on this computer yet', which expands to a list, with 'Get latest'. Such a version is badged 'Online, not on this computer yet'. Its file chips show but can't be compared ('… can be compared once this version is on this computer.'), and Restore and Pages are disabled.
- **Trigger:** The book has an online copy; the screen checks quietly after the list loads.
- **Author must know:** 'Get latest' brings in collaborators' work. It is the only way to look inside those versions.
- **Can go wrong:** The check fails silently (an empty list) when offline.
- **Files:** packages/desktop/src/lib/components/VersionHistoryView.svelte (loadOnline/getThem); packages/cli/src/lib/version-changes.ts (listOnlineVersions); packages/desktop/src/routes/api/vcs/online-versions/+server.ts

### Turning version history on

- **Where:** New book wizard: checkbox 'Keep version history (so you can go back to an earlier version)', default on. For an opened plain folder, status 'No version history' -> 'Turn on version history', or the same button in Setup -> Online/Drafts. The toast says 'Version history is on. The first version is saved.'
- **Trigger:** Creating or opening a book.
- **Author must know:** Book-level 'version history on' and the global Settings switch 'Keep version history' (which only controls automatic versions) share one name but are different controls.
- **Can go wrong:** 'Couldn't turn on version history. Your book is unchanged…'. Until it is on, deletes and edits have no history safety net beyond the single-delete undo and the crash draft.
- **Files:** packages/desktop/src/lib/components/NewProjectWizard.svelte (useVersionHistory L48, L501-507); packages/desktop/src/routes/+page.svelte (turnOnVersionHistory ~L3019); packages/desktop/src/routes/api/vcs/enable-version-history/+server.ts; packages/desktop/src/lib/components/SettingsView.svelte L197
