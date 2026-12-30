# Automatic sending and receiving (online copy sync) and how its status reaches the author. All findings are from the committed state (HEAD) of /home/user/gutterpress. Words in quotes are the exact UI strings. The frequency notes are estimates from the code's timers and the kinds of failure it handles; there is no usage data.

## Problems this exists to solve

- Peace of mind: 'If my laptop dies tonight, is my book safe?' This is a constant, background concern and the stakes are catastrophic. The app's answer is spread across a status word ("Sent 12 minutes ago" or "3 versions not online yet"), a 15-minute send batch and a silent exit send. The most common resting state during active writing ('versions not online yet') is shown with a warning tone.
- Writing on two computers (the same person on a laptop and a desktop): work from one has to be on the other when they sit down. This happens daily for some authors. It fails silently when the laptop quits offline or mid-pass, because the exit send shows nothing, and the next machine cannot know what it is missing.
- Working with a co-author or editor: knowing that their changes arrived, what they changed and where, and trusting nothing was lost. This is weekly to daily in collaborations. Today changes merge into the open chapter silently, and the only record is version history.
- Both people rewrote the same paragraph or replaced the same picture: decide whose text wins without losing either. Rare (needs simultaneous edits to the same passage within one sync window) but high-stakes. Today it blocks all sending of the whole book until answered.
- Not having to understand any of this: the author wants 'it just stays safe and up to date', like Dropbox or Google Drive (the comparison the UX contract itself uses). Every manual control (Send now, Get latest, Get latest and send, Leave out, Undo, Repair, Start over) is a place the author has to judge something.
- Sign-in expiring or access lost (GitHub token revoked, repo renamed or moved, org permissions changed). Occasional, perhaps monthly to yearly. The author has to recognise it and fix it before days of work go unsent.
- Recovering when something is broken: the history won't read, there are 'no versions in common', or a draft switch was interrupted. Rare but frightening. The author has to pick between four fixes with technical consequences (drafts only on this computer are set aside).
- Sharing a read-only copy with beta readers or a client, who must see the latest (the Reader role, which is also the default for new installs). Readers get no signal when their copy is stale.
- Making sure what goes to print includes everyone's latest work: every publish/export. Today export gets the latest silently and builds anyway when it couldn't, or when a choice is pending.
- Deciding not to accept someone else's change. Rare. Today 'Leave out' reverts it in the shared copy without telling the other person, which is a social consequence the author may not expect.

## Pain points today

- One status slot carries five machines: disk save, local versions, the online copy, other drafts, and conflicts. The precedence chain in save-status.ts statusLine has about 22 keys. While the author types, "Saving…" outranks "Choose what to keep", so the one state that stops all backups is hidden while they are writing.
- The resting state of normal operation looks like a problem. With auto-send on, work is batched for up to 15 minutes, so "N versions not online yet" (cloud-upload icon, tone 'warn') is what the bar shows for much of a writing session. backup-card.ts says the same state is 'said calmly' (tone plain). The bar and the tab disagree.
- There is no notice of what arrived. Background passes that change files reload the editor with no toast (passTouchedFiles suppresses "This file was changed outside Gutterpress"), and outcome toasts exist only for manual passes. A co-author's edit can change the paragraph the author is looking at with no who/what/where.
- A clash blocks everything. needs-choice means 'nothing combined and nothing sent' for the whole book. Picks live only while the app is open ("Your choices are remembered while the app is open"). The toast re-fires only when the count grows, so an ignored prompt can mean days with no backup.
- There are two different conflict UIs with different vocabularies. The new one is "Choose what to keep in N files" on Setup → Online (ReviewOne). The legacy one is "N passages to decide" / "Two takes" in the Problems list and an editor card, which blocks export.
- Inconsistent names for the same switch and actions. Settings says "Send changes online automatically"; the Online tab says "Send changes automatically"; desktop-guide/10-settings.md says "Back up online automatically"; the wizard button says "Back up to GitHub"; the guide's setup step says "Keep this book safe online…" while the code says "Put this book online…"; MSG_NEEDS_CHOICE says "Choose what to keep in Book setup" while the guide says "Setup → Online". 'Send' is also Publish's verb ("Send anyway", "not sending this time").
- Errors that can't be fixed by retrying are offered Try again. On the Online card, plainSentence() discards host messages over 140 characters, so MSG_HISTORY_UNREADABLE and MSG_UNRELATED (the only messages that name the real fix, Repair) become "Gutterpress couldn't send just now." + Try again. Repair is offered only after two failures, and also, wrongly, for sign-in failures.
- Too many manual buttons for a non-technical author: Send now, Get latest, Get latest and send, Try again, Undo, Undo all, Bring them back, Leave out, Take it, Keep this one, Keep both, Check the connection, Sign in again, Repair…, Start over…, Bring in…. The guide needs a whole section ("If sending keeps failing") to order the four fixes.
- Repair and Start over expose git consequences in prose: drafts and versions 'set aside' in a safety folder outside the book, no longer visible in the app, and 'the files on this computer win' with no 3-way merge. ADR 0010 says repair was withdrawn and deleted, yet it ships at HEAD: the decision record and the product disagree.
- The exit send is silent and best-effort. If it fails, the author learns nothing until the next launch on the same machine, and a second machine never learns at all.
- Readers (the default role on a new install) see no status, so a stale or broken copy is indistinguishable from an up-to-date one.
- Export ignores the sync outcome: it may build a PDF without co-author work (offline, sign-in failed, choice pending) or with co-author work never reviewed, and says nothing either way. Its comment still says sync 'always converges', which the 2026-12-30 amendment made false.
- Several persistent toasts can stack (duration 0): "New changes are online…", "The Main draft has N changes…", "N files changed in the same place…", and each opens a different place.
- The status surfaces are highly volatile: 27 commits at HEAD touch save-status.ts, backup-card.ts, ProjectConnectionsSection.svelte and sync-controller.svelte.ts. Recent commit titles show repeated redesigns of Online/Drafts, which is a sign the underlying model, not just the screen, is unsettled.
- 'Leave out' on a co-author's change undoes it online when the author next sends. It is a destructive, shared-copy action dressed as a local pick, with no notice to the other person.
- Diagnosis relies on support logs. Version history → Technical details exposes a log for support; there is no author-level explanation of why sending keeps failing apart from the Check the connection result line.

## Gaps

- No 'what changed while you were away / just now' summary, such as 'Maya changed Chapter 3 and Chapter 7 a minute ago', when background passes bring in co-author work, including when it lands in the open chapter.
- No way to keep sending the rest of the book while one clashing file waits. A clash blocks the whole book's backup, and there is no partial send.
- Choices about clashes and Leave out picks do not survive an app restart.
- No warning at quit or close when work is not online yet and the final send failed or could not run (offline). No cross-device signal that another computer has unsent work.
- No staleness signal for Readers: no 'last updated', no offline or sign-in notice.
- Export does not tell the author whether the PDF includes everyone's latest work. It never mentions a pending choice, offline or sign-in failure, and never lists co-author changes pulled in just before building.
- No in-app way to change the online copy's address (fix a renamed repo, or switch SSH to https). Authors are sent to their own git tool or `git remote set-url`.
- No automatic diagnosis that maps a failure to the one correct fix. The author picks among Check the connection, Sign in again, Repair and Start over. Repair is offered after 2 failures regardless of cause, including sign-in failures it cannot fix.
- No way to bring back drafts or versions that a Repair 'set aside' from inside the app; the guide says they stay in a folder outside the book.
- No notice to a co-author when their change was left out, or kept over theirs, by the other author.
- No author-facing control over or explanation of the send cadence (fixed 15 minutes, plus on close). An author about to shut the laptop has 'Send now' but no reassurance that sending also happens on close.
- No single place that answers 'is everything safe and up to date?' across all of a book's drafts. Status is per open draft; other drafts show only 'not online yet' in the Drafts list.
- No way to keep a quick-sharing workflow (an editor reviewing) separate from backup. Both go through the same online copy and the same Send.

## Capabilities

### Saving to this computer (autosave) and its status

- **Where:** Status bar, bottom left: one status control. Its words are "Saving…", "Unsaved changes" (when autosave is off) and "Couldn't save". The popover offers "Save now" or "Try again". A failed save also shows a toast that starts "Couldn't save. …"
- **Trigger:** Typing. The editor buffer saves to disk on a debounce. With Settings → Saving → "Save changes automatically" off, nothing is written until Ctrl/Cmd+S.
- **Author must know:** Nothing while it works. With autosave off they must know that nothing reaches disk, and so nothing is versioned or sent, until they press Save.
- **Can go wrong:** Read-only file, disk full, file locked by another program. These are translated into plain causes by saveFailureReason. Save problems outrank every online state, so while a save is pending or failing the author cannot see anything about the online copy.
- **Files:** /home/user/gutterpress/packages/desktop/src/lib/save-status.ts (statusLine, saveFailureReason); /home/user/gutterpress/packages/desktop/src/routes/+page.svelte (createEditorBuffer onError)

### Automatic versions (the local safety net)

- **Where:** Invisible while it works. When it fails, the bar says "Versions need attention" with the popover button "Save a version", and Setup → Online adds the line "Automatic versions aren't working right now. Try Save a version…"
- **Trigger:** After 10 quiet minutes a version (commit) is saved. Every sending pass also saves a version first ("Automatic version before backing up"), and so does a late edit ("Saved the edit you made while backing up").
- **Author must know:** Sending sends versions, not the files as they are on disk. Typing that is not yet in a version is picked up by the next pass that sends.
- **Can go wrong:** The host emits status source "versions" when versions keep failing. It stays on screen until a sending pass succeeds. The only advice given is "close any other program that might be using your book folder".
- **Files:** /home/user/gutterpress/packages/cli/src/lib/host-policy.ts (AUTO_SNAPSHOT_DEFAULT_MINUTES=10); /home/user/gutterpress/packages/cli/src/lib/remote-auth/sync-messages.ts (SYNC_SNAPSHOT_MESSAGE, SYNC_LATE_EDIT_MESSAGE); /home/user/gutterpress/packages/desktop/src/lib/routes/sync-controller.svelte.ts (versionsProblem)

### Background get-latest and send (the auto-sync orchestrator)

- **Where:** No screen of its own. It appears only through the status control and through files changing in the editor.
- **Trigger:** About 1 s after a book opens, a pass runs. After that a tick runs every 2 minutes (autoSyncMinutes, default 2, clamped 1–1440). Every tick fetches and merges. Only one tick per 15 minutes also sends (AUTO_SYNC_PUSH_INTERVAL_MINUTES=15, a fixed constant). Closing the book or quitting runs one final send (runExitPush), which shows nothing. The first tick of a session always sends, which delivers whatever a failed exit pass left behind.
- **Author must know:** Under normal conditions their own work goes online in batches up to 15 minutes apart, plus once when they close the book. A co-author's work arrives within about 2 minutes. The switch is Settings → Saving → "Send changes online automatically", also shown on Setup → Online as "Send changes automatically". It is on by default.
- **Can go wrong:** If the exit send fails (offline at quit, or quitting during another pass), nothing is shown. The work waits until the next launch. A second computer never receives work that a laptop quit without sending. Any exception thrown during a pass becomes a bare "error" with no message ("Sending paused"). Only one pass runs at a time; extra triggers merge into a single runAgain.
- **Files:** /home/user/gutterpress/packages/desktop/electron/auto-sync/orchestrator.ts; /home/user/gutterpress/packages/cli/src/lib/host-policy.ts; /home/user/gutterpress/packages/desktop/electron/main.ts (lines ~512–523 exit pass, ~239 whenGitIdle)

### Instant status at open, from records on this computer

- **Where:** The status control shows an answer straight away, such as "Sent 2 hours ago" or "3 versions not online yet". The network pass about 1 s later confirms or replaces it. A "syncing" status that arrives within 3 s of this answer is ignored, so "Sending…" does not flash.
- **Trigger:** Opening a book. Reads refs plus the last network answer, which is saved between launches (readLastKnown/saveLastKnown).
- **Author must know:** Nothing. The tooltip adds "Checking online in the background." while the answer is still local only.
- **Can go wrong:** Before any answer exists the bar says "Checking online…". When the book opens mid-switch between drafts, no local answer is given. The answer is "as this computer last heard": co-author changes made since are unknown until the pass finishes.
- **Files:** /home/user/gutterpress/packages/desktop/electron/auto-sync/orchestrator.ts (reportLocal, localStatus); /home/user/gutterpress/packages/desktop/src/lib/routes/sync-controller.svelte.ts (LOCAL_ANSWER_QUIET_MS, applyStatus, seedStatus)

### The status control and its popover (one line for everything)

- **Where:** Bottom-left status bar button, followed by a popover with: a headline, one sentence, one primary button, optionally a secondary link, and "Online…" (opens Setup → Online). Clicking the control only opens the popover and never acts by itself. Shape and icon carry the tone as well as colour.
- **Trigger:** Always visible for an open folder book, except for Readers. The precedence is: save failed > switch paused > unsaved > saving > versions failing > two takes > choose files > offline/sign-in/can't find/paused > changes both ways/new online/not online yet > sending > checking > sent > nothing new > not online yet (no online copy) > no history.
- **Author must know:** That one line stands for several separate machines: disk save, local versions, the online copy, the other draft, and conflicts. Only the highest-priority one shows. The full table of states and words is listed under currentPainPoints.
- **Can go wrong:** Lower-priority states are hidden. For example, "Choose what to keep" is hidden behind "Saving…" while the author types, and "Saving…" shows on every keystroke when autosave is on. The same state gets different tones on different surfaces: "N versions not online yet" is tone warn with a cloud-upload icon in the bar, but the Online tab says it "calmly" (tone plain), even though it is the normal resting state of the 15-minute send cadence.
- **Files:** /home/user/gutterpress/packages/desktop/src/lib/save-status.ts; /home/user/gutterpress/packages/desktop/src/lib/components/StatusBar.svelte; /home/user/gutterpress/packages/desktop/src/lib/components/StatusPopover.svelte

### Setup → Online statement card

- **Where:** Book setup → Online tab. One large title with an icon (ok/warn/spinner), an optional detail line, one primary button and optional secondary buttons. Below it: the list of differing files, then the 'Online copy' block (address, the "Send changes automatically" switch, and "Not working?" fixes).
- **Trigger:** Opening the tab, or Online… / Choose / Sign in from the popover or a toast. The tab paints from a cached snapshot and refreshes behind it.
- **Author must know:** Which situation the book is in: "Version history is off" / "Your book isn't online yet" / "Sign in to send" / "Kept online with your own tool" / "Your online copy is set up" / "Checking your online copy…" / "Sending…" / "Your book is safe online · Last sent X" / "Your latest changes aren't online yet" / "New changes online" / "New changes here and online" / "This draft isn't online yet" / "Choose what to keep in N files" / "N passages need your decision" / "Your saved sign-in no longer works" / "Can't find the online copy" / "You're offline" / "Sending paused".
- **Can go wrong:** plainSentence() throws away any host message longer than 140 characters, or one that looks technical. The two messages that carry the real fix, MSG_HISTORY_UNREADABLE ("…Use 'Repair the online copy'…") and MSG_UNRELATED ("…no versions in common…"), are both over 140 characters. On this tab they become "Gutterpress couldn't send just now." with a Try again button that can never work. If the online state can't be read, the tab shows only "Couldn't read this book's online status. Try again".
- **Files:** /home/user/gutterpress/packages/desktop/src/lib/routes/backup-card.ts; /home/user/gutterpress/packages/desktop/src/lib/backup-state.ts; /home/user/gutterpress/packages/desktop/src/lib/components/ProjectConnectionsSection.svelte; /home/user/gutterpress/packages/cli/src/lib/remote-auth/sync-messages.ts

### Manual passes: Send now / Get latest / Get latest and send / Try again

- **Where:** Primary button in the status popover and on the Online card. "Get latest" sits beside "Get latest and send" when both sides have changes. Busy labels are "Sending…" and "Getting the latest…".
- **Trigger:** Author click. Send now always fetches first, then sends, whatever the auto-send switch says. Get latest is the same pass with push:false. Either one carries the author's picks from the review list (FileChoice[]).
- **Author must know:** "Send" always gets the latest first, so pressing it can change their files. "Get latest" never sends. The result appears as a single replaceable toast (key "sync-outcome"): "Sent — your changes are in the online copy.", "Sent — changes from the online copy were combined in, so the preview will refresh.", "Got the changes from the online copy.", "Already up to date — nothing new online." / "…nothing new to send.", "Couldn't reach the online copy…", "Not signed in to the online copy…", or "Couldn't finish sending. Your work is saved on this computer — we'll try again later."
- **Can go wrong:** Switching books mid-pass drops the result silently. A pass that hits a same-passage clash sends nothing and switches to choose mode. A push race against another writer is retried up to 3 times, then shows MSG_BUSY ("The online copy is changing very quickly right now…").
- **Files:** /home/user/gutterpress/packages/desktop/src/lib/routes/sync-controller.svelte.ts (handleForceSync, handleGetLatest); /home/user/gutterpress/packages/desktop/src/routes/+page.svelte (onSyncCompleted ~949); /home/user/gutterpress/packages/cli/src/lib/remote-auth/sync.ts

### Checking for online changes when auto-send is off

- **Where:** A persistent toast "New changes are online for this book." with a [Get latest] button. The bar shows "New changes online" (cloud-download icon); its popover says "Someone, or another computer, changed this book online…"
- **Trigger:** Every 5 minutes (UPDATE_CHECK_INTERVAL_MS) and whenever the window regains focus. Only for authors, only when the book can sync, and only while auto-send is off. Reads refs only.
- **Author must know:** With auto-send off, nothing of theirs goes online until they press Send now. The status shows "Not online yet" / "N versions not online yet".
- **Can go wrong:** Every failed check is silent apart from recording offline/auth/not-found into the status. The toast appears once per discovery and is dismissed when the Online tab opens.
- **Files:** /home/user/gutterpress/packages/desktop/src/lib/routes/sync-controller.svelte.ts (checkForUpdates, watchForUpdates)

### Co-author changes arriving in the open book

- **Where:** The editor and preview reload the file. If no pass is responsible, a toast says "This file was changed outside Gutterpress, so it was refreshed." If a background or manual pass wrote the files, there is no message at all (passTouchedFiles).
- **Trigger:** Any pass that reports filesChanged.
- **Author must know:** Nothing is shown. The only places to see what came in are Version history ("Online, not yet on this computer" before it arrives; ordinary versions after) and Setup → Online's list while something is still waiting.
- **Can go wrong:** The chapter under the cursor can change with no notice of who changed what, or that anything changed. The guarantee is that unsaved work is committed before the merge (snapshot-first); how a dirty, unflushed editor buffer reconciles was not verified here.
- **Files:** /home/user/gutterpress/packages/desktop/src/routes/+page.svelte (onAutoReloaded ~1390, onSyncFilesChanged ~937, onSyncStatus subscription ~990); /home/user/gutterpress/packages/desktop/src/lib/sync-status.ts

### Review what differs: Undo / Undo all / Bring them back / Leave out / Take it

- **Where:** Setup → Online, under the card: files grouped as changed in both places, changed here ("Undo", "Undo all"), and changed online ("Leave out", "Take it"). Clicking a name opens ReviewOne (who changed it, when, tracked changes).
- **Trigger:** Any time the book is 'ready' and the review (api.vcs.reviewOnline, refs only, shares an online check up to 20 s old) finds differences.
- **Author must know:** Undo happens at once: it saves a version, then puts the file back as the online copy has it. "Bring them back" reverses that. Leave out and Take it are only picks, applied by the next Get latest or Send. "Leave out" on someone else's change undoes it online too when the author sends. Picks are remembered only while the app is open.
- **Can go wrong:** Leave out silently reverts a collaborator's work in the shared copy, and nothing tells the collaborator. Picks are lost on restart. When the online copy can't be checked: "Couldn't check online just now, so newer changes may be missing."
- **Files:** /home/user/gutterpress/packages/desktop/src/lib/components/ReviewFiles.svelte; /home/user/gutterpress/packages/desktop/src/lib/components/ReviewOne.svelte; /home/user/gutterpress/packages/desktop/src/lib/routes/review-picks.ts; /home/user/gutterpress/packages/desktop/src/routes/api/vcs/review-online/+server.ts

### Same passage or picture changed on both sides (needs-choice)

- **Where:** Bar: "Choose what to keep in N files" (warn) with popover "Choose". Persistent toast: "N files changed in the same place here and online. Choose what to keep." [Choose]. Setup → Online is replaced by ReviewOne: one passage at a time, "On this computer" beside "Online", "Keep this one" / "Keep both" / "Back", and "Same for the rest of this chapter". Then a summary, then "Get latest and send" or "Get latest". Pictures are shown side by side; Keep both saves name.online.ext beside the original. For an edit against a deletion the edit is kept by default (no 'both').
- **Trigger:** syncProject finds overlapping edits. It returns needs-choice, having combined nothing and sent nothing. Every automatic pass finds them again. The toast repeats only when the count grows.
- **Author must know:** Until they answer, NONE of their work goes online, not just the clashing file. A choice is tied to the exact content: if either side changes again, it is asked again. Their previous text survives as a version.
- **Can go wrong:** A single overlapping sentence from a co-author freezes backup of the whole book indefinitely if the author ignores it. The prompt is hidden behind Saving… while they type. The PDF export gate ignores needs-choice and builds from local content without saying anything (its comment still says 'always converges'). Readers are never prompted.
- **Files:** /home/user/gutterpress/packages/cli/src/lib/remote-auth/sync.ts (~398); /home/user/gutterpress/packages/cli/src/lib/remote-auth/sync-types.ts (FileChoice, Keep); /home/user/gutterpress/packages/cli/src/lib/remote-auth/converge-merge.ts; /home/user/gutterpress/docs/adr/0010-convergent-sync-single-repair.md (2026-12-30 amendment); /home/user/gutterpress/packages/desktop/electron/export/controller.ts (~200–240)

### Two takes left by older versions (merge markers in text)

- **Where:** Bar: "N passages to decide" with popover "Choose which to keep", which opens the Problems list. Online card: "N passages need your decision" with "Choose…". The editor card offers "Keep yours" / "Keep online" / "Keep both" with an Undo toast, and "All settled in this file. N more files have two takes." [Next file].
- **Trigger:** Books combined by Gutterpress 0.11.31 or earlier contain <<<<<<< markers.
- **Author must know:** Export is blocked until these are settled.
- **Can go wrong:** This is a second, older conflict UI that lives in a different place (Problems/editor rather than Online) and uses different words ("passages"/"two takes" rather than "files"/"choose what to keep").
- **Files:** /home/user/gutterpress/packages/desktop/src/lib/save-status.ts (decide); /home/user/gutterpress/packages/desktop/src/routes/+page.svelte (keepVersion, onTwoVersionsSettled ~1328)

### Sign-in needed or rejected

- **Where:** Bar: "Sign in to send" (key icon) with popover "Sign in", which goes to Online. Online card: "Sign in to send · Your work is safe on this computer." when there is no credential, or "Your saved sign-in no longer works" when the server returned 401/403. Inline "Sign in to GitHub" (device code flow) or the server token form. "Sign in again" is always under Not working?. The Accounts page has the same controls plus "Test sign-in".
- **Trigger:** An https remote with no saved credential (host state "connect"; common for books cloned outside the app), or a revoked or expired token.
- **Author must know:** What GitHub, a device code or an access token is (for non-GitHub servers they must create a token with repo read/write scopes themselves). Sign-in is per host, not per book.
- **Can go wrong:** After two failures in a row, Repair… (which replaces the book's history) appears beside Try again even when the failure is a sign-in, which Repair cannot fix. An insecure http address refuses to send the credential (MSG_INSECURE_TRANSPORT).
- **Files:** /home/user/gutterpress/packages/desktop/electron/auto-sync/unsynced-status.ts; /home/user/gutterpress/packages/desktop/src/lib/components/ProjectConnectionsSection.svelte (needsSignIn, failingAgain); /home/user/gutterpress/packages/cli/src/lib/remote-auth/github-auth.ts; /home/user/gutterpress/packages/cli/src/lib/remote-auth/generic-auth.ts

### Online copy can't be found (404)

- **Where:** Bar: "Can't find the online copy" with popover buttons "Check the online link" and, on GitHub, "Sign in again". Online card: "Can't find the online copy · It may have been renamed or deleted, or your account may not have access. On GitHub that often means Gutterpress needs you to sign in again." with [Sign in again] [Try again].
- **Trigger:** The repository was renamed, deleted or made private, or GitHub hides a private repo from an account without access.
- **Author must know:** Whether the repo moved, or whether their account (or the Gutterpress OAuth app) lost access. The app cannot tell these apart.
- **Can go wrong:** "Check the online link" only opens the Online tab. There is no UI to change the address; the guide tells SSH users to run `git remote set-url` themselves.
- **Files:** /home/user/gutterpress/packages/cli/src/lib/remote-auth/sync-messages.ts (MSG_NOT_FOUND, MSG_NOT_FOUND_GITHUB); /home/user/gutterpress/packages/desktop/electron/auto-sync/orchestrator.ts (not-found case)

### Offline, and other failures ('Sending paused')

- **Where:** Bar: "Offline — will send when you're back" (tone plain) with [Try again]. Online card: "You're offline · Your work is saved on this computer." Other errors: bar "Sending paused". When the message reads as transient (matches try again/timeout/network/busy…) the popover offers [Try again] plus Open Online; otherwise it shows the host message and [Open Online]. Online card: "Sending paused" plus the message only if under 140 characters.
- **Trigger:** No network, a proxy or firewall, server errors, push rejections, unrelated histories (wrong address, or history lost and restarted), damaged history, a detached or unnamed draft (MSG_NO_BRANCH).
- **Author must know:** Their work is safe locally. A proxy can look like being offline; this hint appears only after they press Check the connection.
- **Can go wrong:** Two messages that cannot be fixed by retrying (damaged history, no versions in common) are shown as retryable on the Online tab. Thrown exceptions carry no message. The detailed log is reachable only via Version history → Technical details, and is meant for support.
- **Files:** /home/user/gutterpress/packages/desktop/src/lib/save-status.ts (isTransient); /home/user/gutterpress/packages/desktop/src/lib/routes/backup-card.ts (plainSentence); /home/user/gutterpress/packages/cli/src/lib/remote-auth/sync.ts (~455–480); /home/user/gutterpress/docs/sync-diagnostics.md

### Not working? fixes: Check the connection / Sign in again / Repair… / Start over…

- **Where:** Setup → Online, bottom, as a row of small ghost buttons. Repair… is also offered beside Try again after 2 failed sends (error/auth/not-found). Each of Repair and Start over has a confirmation dialog.
- **Trigger:** Author choice. Check the connection tests reach and sign-in and changes nothing.
- **Author must know:** Repair: "Your files don't change. This book's version history is downloaded again from the online copy, then your files are saved as a version and sent." The preview lists drafts and versions that exist only on this computer and will be 'set aside' in a safety folder outside the book, where they no longer appear in the app. Afterwards: "Repaired… Show in folder". Start over: copies the whole folder to a safety folder, empties it, downloads fresh, copies the author's files back on top. The book closes, and the toast includes the safety folder's path.
- **Can go wrong:** There is no 3-way merge, so the author's files win and an online edit to the same file is kept only in history. Drafts that exist only on this computer leave the app. The ADR says repair was withdrawn and deleted on 2026-08-21, but HEAD ships repair.ts and scorched-earth.ts, so the docs contradict the code. The author must judge which of four fixes applies, with no diagnosis offered.
- **Files:** /home/user/gutterpress/packages/cli/src/lib/remote-auth/repair.ts; /home/user/gutterpress/packages/cli/src/lib/remote-auth/scorched-earth.ts; /home/user/gutterpress/packages/desktop/src/lib/routes/backup-card.ts (repairSetAsideText); /home/user/gutterpress/packages/desktop/src/lib/components/ProjectConnectionsSection.svelte (askRepair, repair, startOver)

### Putting a local book online (setup)

- **Where:** Bar: "Not online yet" (laptop icon) with popover "Put this book online…". Online card: "Your book isn't online yet · If this computer is lost or broken, so is your book…" with [Put this book online…], which opens BackupWizard (name, Private toggle, or pick an empty existing repo, then "Back up to GitHub"). A plain folder first needs "Turn on version history".
- **Trigger:** The author decides to set it up. Nothing prompts them apart from the calm status line.
- **Author must know:** Need a GitHub account. Other servers need a pre-existing repo plus a token, set up with their own git tool.
- **Can go wrong:** Name taken, repo not empty, offline, sign-in rejected, or the push failed after the repo was created (the empty repo is kept for a retry). Failures after the wizard closes come back as a toast.
- **Files:** /home/user/gutterpress/packages/cli/src/lib/remote-auth/online-backup.ts; /home/user/gutterpress/packages/desktop/src/lib/components/BackupWizard.svelte

### Kept online with your own tool (SSH or non-https)

- **Where:** Bar: "Online copy managed outside Gutterpress". Online card: "Kept online with your own tool" plus advice to ask for the https address.
- **Trigger:** The remote is SSH (git@…), a folder path or git://.
- **Author must know:** Gutterpress neither sends nor checks this copy.
- **Can go wrong:** There is no in-app way to switch to https.
- **Files:** /home/user/gutterpress/packages/desktop/src/lib/backup-state.ts; /home/user/gutterpress/packages/cli/src/lib/remote-auth/sync-messages.ts (MSG_SSH_REMOTE)

### Reader role: silent receiving

- **Where:** Nothing. A Reader sees no status control, no draft picker and no sync toasts. Files simply reload.
- **Trigger:** Settings → "How you use Gutterpress" → Reader. A NEW INSTALL STARTS AS READER. Readers get the latest every 2 minutes whatever the auto-send switch says, and never send (no push window, no exit pass).
- **Author must know:** Nothing. That is the problem: they cannot tell when their copy is stale.
- **Can go wrong:** Offline, sign-in expired or repo gone are all invisible to a Reader, who keeps reading an old book with no sign of it.
- **Files:** /home/user/gutterpress/packages/desktop/electron/auto-sync/orchestrator.ts (isReader, cadenceMs); /home/user/gutterpress/packages/desktop/src/lib/components/StatusBar.svelte (showStatus); /home/user/gutterpress/docs/desktop-guide/10-settings.md

### Drafts and the online copy

- **Where:** On a non-Main draft, a persistent toast: "The Main draft has N changes this draft doesn't have yet." [Bring in…]. The Online tab shows the same line with Bring in…. A draft never sent: "This draft isn't online yet" with [Send now].
- **Trigger:** Status fromMain > 0 after a pass, or an online check (#524).
- **Author must know:** Each draft is sent separately. Bringing in Main's work is manual and has its own review/choose flow.
- **Can go wrong:** There are three different 'something is waiting' prompts (new online, Main draft ahead, choose files) that can stack as persistent toasts.
- **Files:** /home/user/gutterpress/packages/desktop/src/lib/routes/sync-controller.svelte.ts (noteMainDraft, NEW_MAIN_KEY)

### Getting the latest before a PDF export

- **Where:** The export progress line shows "Getting the latest changes…"
- **Trigger:** Any PDF export of a book that can sync while online.
- **Author must know:** Nothing is shown. The PDF may include co-author changes they have never seen.
- **Can go wrong:** The outcome is ignored (`void syncOutcome`). If the result is needs-choice, offline or auth, the export goes ahead from local content without saying that the PDF lacks co-authors' latest work.
- **Files:** /home/user/gutterpress/packages/desktop/electron/export/controller.ts (~199–246)
