# When things go wrong: sync, drafts and the online copy (failure handling, recovery and troubleshooting) in packages/desktop + packages/cli/src/lib/remote-auth. I read the committed HEAD only and ran nothing. Where a failure path comes from reading code and was not reproduced, it says "(from code)".

## Problems this exists to solve

- "Is my book safe?" This is constant, a dozen times a session, and it is the emotional core. Losing a manuscript is catastrophic, so the author needs one trustworthy answer that does not change meaning between the status bar, the Online tab and toasts.
- "I wrote on my laptop and now my desktop doesn't have it." This happens weekly for anyone with two computers. They need to know what is missing and where, and to get it without understanding branches or merges.
- "My co-author and I both changed chapter 3." This is occasional and high stakes. They need to see both versions side by side, pick or blend them, and not have their work silently overwritten. Today a pending choice also holds back everything else they wrote from going online.
- "It says sign in again, I did, and it still fails." Recurring and infuriating. The real cause is permission, branch protection or file size, not the sign-in. The author needs the true reason in plain words and who can fix it (themselves, the book owner, or a smaller picture).
- "I renamed, deleted or moved my GitHub repository, or my co-author removed me." Rare and fatal today. They need to re-point the book at a new or recreated online copy, or disconnect it and start a new one, without editing hidden files.
- "Something broke and the app tells me to Repair or Start over. What will I lose?" Rare and terrifying. They need to know beforehand which of their words survive, which versions or drafts leave the app, and afterwards where the safety copy is and how to get things back from inside the app.
- "My computer died or the app crashed in the middle of something." Rare, but it compounds the fear. They need the app to notice on the next launch, say what was interrupted, and finish or undo it on its own, especially a Start over that had already emptied the folder.
- "My disk is full, or my book has big images or audio." Occasional for illustrated books and print-quality art. They need a warning before a file becomes un-sendable (GitHub's 100 MB limit, repo bloat), and an honest message instead of 'try again'.
- "My book is in Dropbox/OneDrive/iCloud, or another program is touching it." Common among non-technical writers who were told to 'keep it in the cloud'. They need to be warned that this can damage version history.
- "I need help and someone asks for the logs." Occasional. They need one action that gathers the right evidence (including the sync log for this book) without choosing among cryptic file names or accidentally clearing them.
- "I have no online copy and my versions broke." Rare, with no way out today. They need local version history to be fixable, or at least resettable, without losing files.

## Pain points today

- Push refusals that have nothing to do with sign-in are reported as a bad sign-in. Read-only access, protected branch, GitHub GH001 large file, secret scanning: classifyTransportFailure treats 'permission denied|forbidden|pre-receive hook declined|hook declined' as auth_required. The author is told 'Your saved sign-in no longer works' and loops through Sign in again forever (packages/cli/src/lib/remote-auth/transport.ts:276-283).
- Check the connection is read-only (ls-remote), so it says 'your sign-in works' exactly when pushes are being refused. It contradicts the status bar (packages/cli/src/lib/remote-auth/test-access.ts).
- 'Can't find the online copy' offers 'Check the online link', but no screen can change the link. Repair and Start over also need the missing remote, so it is a dead end (save-status.ts:345, online-backup.ts:114, no set-remote route under packages/desktop/src/routes/api/remote/).
- Start over empties the book folder before downloading. A crash or force-quit in that window leaves an empty folder, nothing detects it on relaunch, and the only copy sits in an unannounced userData/repair-backups/<slug>/<timestamp> folder (scorched-earth.ts:83-105, recovery-paths.ts:37).
- Repair and Start over both override online edits made since the last sync (no three-way merge) and resurrect files the author deleted. Only Repair's dialog hints at the policy, and Start over's dialog does not mention edits at all.
- Safety folders pile up forever in userData with no in-app list, size or cleanup. Each Start over copies the entire book including .git, which can exhaust disk.
- Two different 'safety copy' concepts exist: in-app 'Saved copies after a repair' (refs) and invisible repair/start-over folders. The repair preview says earlier copies move into the invisible one.
- The fixes are four peer buttons ('Not working?': Check the connection / Sign in again / Repair… / Start over…) with no diagnosis choosing for the author. They only show when a credential exists. Repair is offered beside Try again after two failures, whatever the cause.
- A generic 'Sending paused' / 'Backing up didn't finish… please try again' covers disk full, permission/EPERM (antivirus or a cloud client locking files), TLS/proxy, detached HEAD and race exhaustion. Retrying cannot fix most of them, and the background tick retries every 2 minutes forever.
- The TLS failure text tells a writer to set NODE_EXTRA_CA_CERTS (test-access.ts FAILURE_MESSAGES.tls), and the sync path does not classify TLS at all.
- Pending 'choose what to keep' decisions block all sending of the author's other work, and the choices are lost on restart (held only in memory, per the guide 09-versions-and-backup.md).
- A force-pushed or cleaned-up online copy is silently re-polluted: the converge merge folds the old local commits back in and pushes them. A collaborator's deliberate removal (a leaked secret, a huge file) gets undone.
- A draft deleted online from another computer is re-published by the next push from a computer that still has it open (sync.ts: null remoteTip leads to a push).
- Report a problem attaches only 8 KB of app.log and omits the per-book sync operation log, the one docs/sync-diagnostics.md says is needed. 'Clear logs' sits next to 'Copy log' and destroys the evidence.
- Troubleshooting lives on the start screen, while failures surface in Book setup → Online and the status bar. Failure messages say 'See Troubleshooting > Logs' with no link. Version history's 'Technical details' only appears when a background error named a log path.
- Local-only books with damaged history have no recovery at all. The Online tab advises 'Try Save a version. If that fails, close any other program…' (ProjectConnectionsSection.svelte:568).
- Vocabulary drifts between surfaces: 'Sending paused' / 'Couldn't send' / 'Backing up didn't finish'; 'Sign in' / 'Sign in again' / 'Sign in again…'; 'Repair' / 'Repair the online copy'; 'revision' in build/unfinished-switch messages vs 'draft' elsewhere (source-provider.ts:1374 'switching revisions').
- End-to-end coverage of failures is thin. The only real-Electron sync test (online-copy.pw.mjs) stubs the diagnosis and checks that the fix buttons exist and that Repair's dialog title appears. No integration scenario drives offline, an expired token, a 404, a push refusal, disk full, or an interrupted Start over through the UI. The CLI unit tests cover the repair/start-over/interrupted-merge logic (repair.test.ts, scorched-earth.test.ts, sync-interrupted.test.ts).
- In-process locks only (source-provider.ts:200-225), and nothing detects book folders inside Dropbox/OneDrive/iCloud. These are a likely source of the 'versions can't be read' failures the app then asks the author to repair.

## Gaps

- Change, re-point or disconnect a book's online copy from inside the app (renamed/moved/deleted repo, a new owner, moving from GitHub to another server, or 'make a new online copy for this book').
- A true diagnosis step that runs the checks itself (reach, read, WRITE permission, branch protection, size limits, disk space, history readable) and recommends exactly one fix, instead of four peer buttons.
- Accurate classification and plain messages for push refusals: no write access ('ask the owner to give you write access'), protected branch, file too large (naming the file), secret detected.
- A pre-flight size guard: warn when a picture or attachment approaches GitHub's 100 MB per-file limit or the book grows large, before it enters history (once committed it can never be removed in-app).
- Disk-full and file-locked (EPERM/EBUSY, antivirus, cloud-sync clients) detection with honest messages, and a free-space check before Repair or Start over.
- Crash-safe Start over (download alongside, then swap; never empty first) and detection on launch of an interrupted Repair or Start over, with an in-app 'put it back' action.
- An in-app list of safety folders (when, from which action, how big), with Open, Restore files from it, and Delete, instead of a one-time toast path and a hidden userData folder.
- Merge instead of override during Repair (bring the author's unsent versions and online-only edits together where possible), or at least name every online edit that will be overridden before they confirm.
- Recovery for local-only books whose version history is damaged (rebuild or reset local history while keeping files).
- Choices that persist across restarts, and the ability to send unrelated work while one file waits for a decision.
- Protection against re-pushing history a collaborator deliberately removed online, and against resurrecting drafts deleted online; at minimum a warning when the online copy was rewritten.
- One-click 'Get help' that bundles the per-book sync log, the app log and the version info, reachable from the failure message itself, without exposing a Clear logs trap.
- Warning when the book folder is inside Dropbox/OneDrive/iCloud/Google Drive, or another Gutterpress/git process is using it.
- Backoff and a 'stop retrying until I fix it' state for permanent background failures, so the status does not flicker between Sending… and failure every 2 minutes.
- Proxy and custom-certificate support configurable in the app (corporate and school networks) instead of an environment variable.
- Real-Electron integration scenarios for each failure path (offline, expired token, 404, push refusal, disk full, interrupted switch and Start over), so the recovery UX is verified as a writer experiences it.

## Capabilities

### Snapshot-first sync (the safety floor under everything)

- **Where:** Invisible. It runs inside every Send now / Get latest / Try again and every background tick. History shows the versions as "Automatic version before backing up" and "Saved the edit you made while backing up".
- **Trigger:** Every push-enabled pass (manual, the 15-minute push window, app exit), plus a second snapshot after the fetch whenever a merge is coming
- **Author must know:** Nothing. This is why nearly every failure message can truthfully say "Your work is saved on this computer".
- **Can go wrong:** The snapshot itself can fail (disk full, a locked file, permissions). That surfaces as the generic "Backing up didn't finish. Your work is saved on this computer — please try again", which is then untrue (from code: no ENOSPC/EACCES classification exists anywhere in cli/src or desktop). A pull-only tick takes no snapshot, so unsaved work is protected only by the editor's autosave and the automatic-version timer.
- **Files:** packages/cli/src/lib/remote-auth/sync.ts (syncProject, save/snapshotBeforeAction), packages/cli/src/lib/remote-auth/sync-messages.ts, packages/cli/src/lib/remote-auth/transport.ts:305 failureOutcome

### Background auto-sync with push cadence

- **Where:** No UI of its own. Results show in the status bar control (bottom left) and in Book setup → Online. The switch is "Send changes automatically" on the Online tab, the same as Settings → Saving.
- **Trigger:** A 2-minute tick that pulls every time and pushes only every ~15 minutes, plus one pass on project close or app exit. Readers pull only.
- **Author must know:** "Not online yet" for up to 15 minutes is normal and not a fault. Changes sent from another computer arrive within about 2 minutes.
- **Can go wrong:** A failure on a tick becomes an ambient status (offline / auth / not-found / error). It retries on the next tick with no backoff and no limit, so a permanent error (permission, file too large) re-fails every 2 minutes. The exit pass can fail silently when the app quits. Nothing says on the next launch that the last session's work never went online, except the status reading "N versions not online yet".
- **Files:** packages/desktop/electron/auto-sync/orchestrator.ts, packages/desktop/electron/auto-sync/unsynced-status.ts

### Offline / unreachable server

- **Where:** Status bar: "Offline — will send when you're back" (cloud-off icon), primary "Try again". Online tab card: "You're offline" / "Your work is saved on this computer." with Try again. When Check the connection also fails while offline, it adds "A network setting (a proxy or a firewall) can look like being offline."
- **Trigger:** ENOTFOUND/ECONNREFUSED/ECONNRESET/ETIMEDOUT/EAI_AGAIN/'fetch failed'/socket hang up, or the 60s idle / 30-minute upload timeout
- **Author must know:** Nothing. It retries by itself.
- **Can go wrong:** A VPN, captive portal, corporate proxy or a slow upload of a huge book all read as "offline". In the sync path, TLS/self-signed-certificate errors are not classified and fall to generic "Sending paused". Only the separate Check the connection probe has a TLS message, and that message tells a writer to set NODE_EXTRA_CA_CERTS.
- **Files:** packages/cli/src/lib/remote-auth/transport.ts:260-296, packages/cli/src/lib/remote-auth/git-http.ts, packages/desktop/src/lib/save-status.ts:320, packages/desktop/src/lib/routes/backup-card.ts, packages/cli/src/lib/remote-auth/test-access.ts

### Expired or rejected sign-in

- **Where:** Status bar: "Sign in to send" (key icon), action "Sign in", which opens Book setup → Online. Card: "Your saved sign-in no longer works" / "Sign in again to keep sending changes. Your work is safe on this computer." Under it an inline GitHub device-code flow ("Sign in to GitHub") or a token form for other servers. Also reachable from Accounts → "Sign in again…" and "Test sign-in".
- **Trigger:** HTTP 401/403, or any message matching unauthorized|permission denied|forbidden|access denied|not allowed to push|pre-receive hook declined|hook declined
- **Author must know:** Which account the book lives under. For non-GitHub servers they must know how to make a personal access token with write scope. The guide lists where each forge keeps them.
- **Can go wrong:** The classifier treats every server-side push refusal as a bad sign-in (from code, transport.ts:276-283). An account with read-only access, a protected branch, a GitHub large-file rejection (GH001 arrives as "pre-receive hook declined"), a branch-rule or secret-scanning block: all of these tell the author to sign in again. Signing in again succeeds and the next push fails the same way, so it loops forever. Check the connection only does a refs listing (ls-remote), so it reports "your sign-in works" while pushes are refused. There are two places to sign in (Online tab and Accounts), and two different tests (Test sign-in and Check the connection).
- **Files:** packages/cli/src/lib/remote-auth/transport.ts:260-320, packages/desktop/src/lib/save-status.ts:333, packages/desktop/src/lib/routes/backup-card.ts:131, packages/desktop/src/lib/components/ProjectConnectionsSection.svelte:546-552, packages/desktop/src/lib/components/AccountsView.svelte

### Online copy not found (deleted, renamed, moved, or no access)

- **Where:** Status bar: "Can't find the online copy", primary "Check the online link" (opens the Online tab), plus "Sign in again" on GitHub. Card: "Can't find the online copy" / "It may have been renamed or deleted, or your account may not have access." with Try again and Sign in again.
- **Trigger:** HTTP 404 / 'repository not found' on fetch or push
- **Author must know:** That GitHub returns 404 for private repositories they cannot see, so this is often an access problem and not a deletion
- **Can go wrong:** Dead end (from code). Book setup has no control to change, re-point or remove the online copy's address. set-up-backup refuses a book that already has a remote (online-backup.ts:114 "This book already has an online copy."), and disconnect-host only removes the credential. Repair and Start over both start by downloading the online copy, so they fail too. A renamed GitHub repo usually redirects. A deleted one, or one moved to another owner or server, needs .git/config edited by hand. Every 2-minute tick fails again.
- **Files:** packages/desktop/src/lib/save-status.ts:345, packages/desktop/src/lib/routes/backup-card.ts:133, packages/cli/src/lib/remote-auth/sync-messages.ts MSG_NOT_FOUND(_GITHUB), packages/cli/src/lib/remote-auth/online-backup.ts:114, packages/desktop/src/routes/api/remote/ (no set-remote route)

### Same passage or picture changed on two computers (needs-choice)

- **Where:** Status bar: "Choose what to keep in N files", primary "Choose". Toast: "N files changed in the same place here and online. Choose what to keep." [Choose]. The Online tab then asks one passage at a time: On this computer / Online, "Keep this one", "Keep both", "Same for the rest of this chapter", Back. The run ends with Get latest and send / Get latest.
- **Trigger:** A fetch brings a tip whose changes overlap local changes in the same passage, or the same binary changed on both sides
- **Author must know:** Nothing is combined or sent until they answer, so a pending choice blocks all sending of everything. "Keep both" for a picture creates name.online.ext beside it. An edit beats a deletion.
- **Can go wrong:** Choices live in memory only ("remembered while the app is open"), so a restart throws away half-made decisions. If either side changes again, the choice is invalidated and asked again. Until the author acts, nothing from this computer goes online, so an ignored prompt leaves the book unprotected. Older books (pre-0.11.32) can still hold conflict markers ("Two takes"), which are settled in the Problems panel instead and block export.
- **Files:** packages/cli/src/lib/remote-auth/sync.ts:385-398, packages/cli/src/lib/remote-auth/sync-types.ts FileChoice, packages/desktop/src/lib/routes/sync-controller.svelte.ts:340-351, packages/desktop/src/lib/components/ReviewOne.svelte, packages/desktop/src/lib/problems.ts "source.sync.merge-markers": "Two takes", docs/adr/0010-convergent-sync-single-repair.md

### Two computers out of step (behind / ahead / both)

- **Where:** Status bar: "New changes online" [Get latest], "N versions not online yet", "Changes here and online" [Get latest and send]. Toast "New changes are online for this book." [Get latest]. Online tab lists files in three groups with Undo / leave-out picks.
- **Trigger:** checkRemoteUpdates polls the advertised refs and the window regains focus; the status comes from comparing refs on disk
- **Author must know:** Get latest sends nothing. Get latest and send does both.
- **Can go wrong:** Ahead/behind is "as last heard from", so it can be stale while offline. A race in which both computers push at once retries 3 times, then reports MSG_BUSY "The online copy is changing very quickly right now". If the open draft was deleted online from another computer, the next push from this one re-creates it (from code: a null remoteTip leads to a push). History walks are capped at 1000 versions.
- **Files:** packages/cli/src/lib/remote-auth/sync.ts localBackupStatus/checkRemoteUpdates, packages/desktop/src/lib/save-status.ts:367-400, packages/desktop/src/lib/routes/sync-controller.svelte.ts:272-306

### Online copy rewritten (force-pushed or reset by a technical collaborator)

- **Where:** No dedicated UI
- **Trigger:** The online tip is not a descendant of the local tip
- **Author must know:** Nothing is shown
- **Can go wrong:** (from code) If the rewritten history still shares an ancestor, the converge merge folds this computer's old commits back in and pushes them, so removed commits silently return online. Undoing a collaborator's cleanup (for example removing a leaked secret or a huge file) cannot be avoided this way. If no history is shared (a re-initialised repo), the author gets MSG_UNRELATED: "…no versions in common… Either the online copy's address points at a different book, or this book's own versions were lost… use 'Repair the online copy'". That requires the author to know which of the two causes applies.
- **Files:** packages/cli/src/lib/remote-auth/sync.ts:457-462, packages/cli/src/lib/remote-auth/converge-merge.ts, packages/cli/src/lib/remote-auth/sync-messages.ts MSG_UNRELATED

### Damaged version history (.git unreadable)

- **Where:** Card "Sending paused" with the message "This book's versions can't be read, so backing up can't continue. Your writing is safe… Use 'Repair the online copy' in Book setup…". Online tab: "Automatic versions aren't working right now. Try Save a version. If that fails, close any other program that might be using your book folder."
- **Trigger:** DecompressionError, a missing object past the fetch stage, or historyUnreadable() (HEAD, commit, tree or index unreadable) after a failure
- **Author must know:** That the files are fine and only the 'versions' broke
- **Can go wrong:** For a book with no online copy (local-only), no recovery exists. The ADR withdrew local repair, and Repair/Start over both need a remote. The author is told to try Save a version and close other programs, which is a dead end. Book folders inside Dropbox, OneDrive or iCloud are a likely cause of damage, and nothing detects or warns about them (no matches in the repo). Locks are in-process only (source-provider.ts:200-225).
- **Files:** packages/cli/src/lib/remote-auth/sync.ts:151-185 and 466-471, packages/cli/src/lib/remote-auth/sync-messages.ts MSG_HISTORY_UNREADABLE, docs/adr/0010 status note, packages/cli/src/lib/source-provider.ts:170-225

### Repair the online copy

- **Where:** Book setup → Online → "Not working?" row → "Repair…". It also stands beside Try again after two consecutive non-offline failures. The dialog "Repair the online copy?" says "Your files don't change. This book's version history is downloaded again from the online copy, then your files are saved as a version and sent." and adds a preview: "This will set aside N drafts ("…") and M versions that are only on this computer. It stays in a safety folder outside your book…". After it runs: "Repaired. Your old version history is kept in a safety folder outside your book." [Show in folder]
- **Trigger:** The author's choice; recommended by the MSG_HISTORY_UNREADABLE and MSG_UNRELATED messages
- **Author must know:** Local-only drafts and unsent versions leave the app's history and can only be seen in a file manager ("it can't be brought back from inside the app"). Files on this computer win, and files that exist only online come back.
- **Can go wrong:** Needs a working remote and sign-in, so it fails for not-found and auth. Edits made online since the last sync are overridden with no merge (the old base is gone). Files the author deleted locally come back. Each run puts a full fresh clone in userData/repair-backups/<slug>/<timestamp>, which is never cleaned up and has no UI except one Show in folder link right after the run. If it fails it rolls back. Process death between the two directory moves is not covered (from code).
- **Files:** packages/cli/src/lib/remote-auth/repair.ts, packages/desktop/src/routes/api/remote/repair/+server.ts, packages/desktop/src/routes/api/remote/repair-preview/+server.ts, packages/desktop/src/lib/routes/backup-card.ts repairSetAsideText, packages/desktop/src/lib/components/ProjectConnectionsSection.svelte:400-475, packages/desktop/electron/recovery-paths.ts:37

### Start over from the online copy (last resort)

- **Where:** Book setup → Online → "Not working?" → "Start over…". The dialog says "The online copy is downloaded again and your files are put back on top. Everything as it is now is kept in a safety folder. The book closes when it is done." The result is a toast containing the raw safety-folder path and "Open the book and send to save the result."
- **Trigger:** The author's choice
- **Author must know:** The book closes and must be reopened and sent. The safety folder path is shown only once, in a toast.
- **Can go wrong:** It copies the whole folder, .git included, to userData, then empties the book folder, then clones. If the app crashes, is force-quit or loses power after the folder is emptied and before the copy-back, the book folder is left empty or half-filled (from code: the restore runs only in a catch). Nothing on the next launch notices this or points to the safety folder, so recovering needs a file manager and technical help. It doubles disk usage, so it fails on a full disk. Local deletions come back. It does not merge online edits.
- **Files:** packages/cli/src/lib/remote-auth/scorched-earth.ts, packages/desktop/src/routes/api/remote/scorched-earth/+server.ts, packages/desktop/src/lib/components/ProjectConnectionsSection.svelte:477-507

### Check the connection

- **Where:** Book setup → Online → "Not working?" → "Check the connection". It answers inline, e.g. "Gutterpress can reach the online copy and your sign-in works.", or a reason message (auth, not-found, unreachable, tls, unknown).
- **Trigger:** The author's choice
- **Author must know:** Nothing
- **Can go wrong:** It is only a read (refs listing), so it reports success when pushes would be refused (read-only access, protected branch, size limits). The whole "Not working?" row shows only when the situation is 'ready' (a credential exists). When no credential exists, only the sign-in step shows.
- **Files:** packages/cli/src/lib/remote-auth/test-access.ts, packages/desktop/src/lib/components/ProjectConnectionsSection.svelte:404-440 and 596-608

### Interrupted draft switch / restore

- **Where:** Drafts tab banner "Switching drafts didn't finish" with "Put the book back" (primary) and "Keep the files as they are". Online tab: "Switching drafts didn't finish. [Open Drafts]". The status bar disables the draft picker (switchPaused). Builds refuse with "This book is part-way through switching revisions… Book setup → Drafts says how to put it right."
- **Trigger:** A switch journal file is left in .git after a crash or a failed checkout. repairInterruptedSwitch runs on its own when it can.
- **Author must know:** What 'mix of two revisions' means, and which choice keeps their latest typing
- **Can go wrong:** If Put the book back fails, it says "Still couldn't put the book back. Your files are unchanged." and offers nothing else, leaving Keep as-is as the only option. Saving and building are blocked until the author decides.
- **Files:** packages/cli/src/lib/source-provider.ts:1317-1420, packages/desktop/src/lib/components/RevisionsList.svelte:306-345, packages/desktop/src/routes/api/vcs/keep-unfinished-switch/+server.ts

### Saved copies after a repair (repair copies)

- **Where:** Drafts tab banner "Saved copies after a repair": rows reading "Copy from <when>, from "<draft>"", marked "Your changes are saved in a version" or "Not saved anywhere else", with "Restore files from this copy" and "Discard" (which warns about losing changes for good)
- **Trigger:** A switch or recovery kept the files under refs/gutterpress/before-repair-*
- **Author must know:** The difference between these copies and the repair safety folder, which travels with the old .git and does not show up here
- **Can go wrong:** There are two kinds of 'safety copy'. One is listed in-app. The other (the repair/start-over folders in userData) is invisible, and the repair preview warns that earlier copies move into it.
- **Files:** packages/cli/src/lib/source-provider.ts (listRepairCopies), packages/desktop/src/routes/api/vcs/restore-repair-copy/+server.ts, discard-repair-copy/+server.ts, packages/desktop/src/lib/components/RevisionsList.svelte:323-343

### Generic error / 'Sending paused'

- **Where:** Status bar: "Sending paused". Primary is Try again for transient-looking messages, otherwise "Open Online". The card: "Sending paused" plus the host's sentence (passed through only when plainSentence() judges it non-technical, otherwise "Gutterpress couldn't send just now."), then "Your work is safe on this computer."
- **Trigger:** Any failure not classified above: insecure http address, SSH address, no named branch (detached HEAD: "This book isn't on a named revision"), race exhaustion, ENOSPC, EPERM, TLS and so on
- **Author must know:** Usually something they cannot act on
- **Can go wrong:** Many causes share one message, "Backing up didn't finish… please try again". Retrying never fixes the permanent ones (disk full, file locked by antivirus or a cloud-sync client, a cert problem, a detached HEAD). Version history has a "Technical details" link, but only when a background error named a log file.
- **Files:** packages/cli/src/lib/remote-auth/transport.ts:305-332, packages/desktop/src/lib/save-status.ts:357, packages/desktop/src/lib/routes/backup-card.ts plainSentence, packages/desktop/src/lib/components/VersionHistoryView.svelte:563-575

### Troubleshooting tab (Logs, Diagnostics, Report a problem)

- **Where:** Start screen → Troubleshooting. Logs: a file dropdown, Refresh, "Clear logs" (inline "Really clear all logs?"), Copy log, lede "When you ask for help, copy a log into your message. Logs never contain your sign-in details." Diagnostics: versions, update channel, print-tool install, "Open terminal in book folder", "Copy diagnostic info". Report a problem: a form (summary, what happened, expected, steps), "Added for you: system, book setup and app log", Copy report, and an action that opens a prefilled GitHub issue.
- **Trigger:** The author goes there when stuck; failure messages say "See Troubleshooting > Logs for details."
- **Author must know:** Which log file to pick (they are named by book slug), and that a GitHub account is needed to file an issue
- **Can go wrong:** Report a problem attaches only the last 8 KB of app.log. It does not include the per-book sync operation log, which is where every sync, repair and start-over stage is recorded, so a sync bug report lacks the evidence that docs/sync-diagnostics.md asks for unless the author copies the right log by hand. Clear logs deletes that evidence. Logs are raw technical lines. Troubleshooting lives on the start screen, away from the Online tab where the failure appears. docs/sync-diagnostics.md is maintainer-facing (stage names, run ids) and still points at Version history → Technical details.
- **Files:** packages/desktop/src/lib/components/TroubleshootingView.svelte, packages/desktop/src/lib/components/LogsPanel.svelte, packages/desktop/src/lib/components/ReportProblemPanel.svelte, packages/desktop/src/routes/api/report/bundle/+server.ts (readAppLogTail), packages/desktop/src/lib/server/problem-report.ts LOG_TAIL_BYTES, docs/sync-diagnostics.md

### Problems panel (book content problems, including 'Two takes')

- **Where:** Editor toolbar Problems badge, then a list at the bottom of the editor pane, grouped by file, with plain labels (Broken link, Layout marker, Two takes…). Clicking one opens that line.
- **Trigger:** Live-preview rebuilds, print checks, export diagnostics
- **Author must know:** That 'Two takes' items block export and are settled in the editor card (Keep yours / Keep online / Keep both)
- **Can go wrong:** Not a sync error surface. The only sync-related item is legacy conflict markers.
- **Files:** packages/desktop/src/lib/components/ProblemsPanel.svelte, packages/desktop/src/lib/problems.ts, packages/desktop/tests/integration/problems-panel.pw.mjs, problems-last-hop.pw.mjs

### Window/renderer crash and unsaved-edit recovery

- **Where:** CrashRecoveryDialog (verb "Recover") on the next launch; the window reloads by itself after a renderer crash
- **Trigger:** Renderer death, out-of-memory
- **Author must know:** Nothing
- **Can go wrong:** Covers editor buffers, not interrupted Start over or Repair
- **Files:** packages/desktop/src/lib/components/CrashRecoveryDialog.svelte, packages/desktop/electron/recovery.ts, packages/desktop/tests/integration/window-crash-recovery.pw.mjs
