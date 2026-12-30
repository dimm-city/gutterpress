# Putting a book online, signing in, and working with others (online copy, GitHub/Git server accounts, opening a book from GitHub). Read from HEAD only.

## Problems this exists to solve

- Not losing the book. One laptop and years of writing: the fear of a dead drive, theft or a spilled coffee is constant, and losing everything is catastrophic. Today new books are NOT protected until the author finds Setup -> Online on their own.
- Writing on more than one computer (desk + laptop, home + library). This comes up weekly for many authors. It needs 'open my book on this machine', then edits flowing both ways without thinking about it, and no duplicate folders.
- Working with a co-author: two people editing the same manuscript over weeks or months. They need to invite the person, make sure that person can write, see who changed what, and settle the occasional clash. The invite step happens entirely outside the app on github.com, which most writers have never used.
- Handing the book to an editor, proofreader, beta reader or illustrator who should read, comment on, or change only certain things. This is common at the end of every project. No in-app concept exists (no invite, no read-only or comment role, no link to share), and the only 'Reader' is an app-wide UI mode.
- Knowing whether it is actually safe right now and where it lives ('Is my latest chapter online? Who can see it?'). This is a constant low-level worry, and it gets worse after a silent failure.
- Recovering when something breaks without understanding git: an expired sign-in, a copy that was renamed or deleted, a co-author who lost access, being offline for a week. These are rare but frightening, and today the messages often point to the wrong fix.
- Not having to understand or trust GitHub: creating an account, approving a scary 'full control of repositories' permission, empty-repository rules, and tokens for other services. This is a one-time but steep barrier that blocks many writers from ever getting backup.
- Moving or handing over ownership: a book that moves to a publisher's or collective's organization, an author with separate personal and work GitHub accounts, or a shared family computer with two writers. Only one GitHub account per computer is possible.

## Pain points today

- Online setup is opt-in and hidden: the new-book wizard has no online step, and the only entry point is status bar -> 'Online…' -> Setup -> Online -> 'Put this book online…'.
- Sharing has no UI at all. To share, the author has to go to github.com -> repository -> Settings -> Collaborators, invite the co-author, and the co-author has to accept an email. None of this is explained in the app or the desktop guide (09 mentions 'collaborators' only in passing).
- A co-author on a fresh install starts as a Reader. Opening from GitHub keeps them a Reader, so they cannot edit and nothing is ever sent, with no explanation (+page.svelte:3655 only flips the role on create).
- Reader/Author is app-wide, so a person who writes one book and reviews another cannot be set up correctly.
- Every 401/403 reads as 'Your saved sign-in no longer works'. A read-only collaborator, a protected branch, an org OAuth restriction or a revoked invite all send the author into a sign-in loop that cannot succeed.
- One GitHub account per computer (credential keyed by host). Signing in again as someone else silently switches every book.
- The GitHub consent screen asks for the 'repo' scope (full read/write to all repos). This is frightening and over-broad for a writer.
- 'Private: only you can see it' is untrue once collaborators exist, and nothing shows who has access.
- Other services (GitLab, Gitea, …) can be signed in to but not set up or opened from the app. The author is told to use 'your usual Git tool'.
- 'Use one I already made' requires a completely empty repository. A README created by default on github.com makes it unusable, with a technical-sounding fix.
- Open from GitHub lists every repository on the account (code projects included), not just books. Re-opening a book already on this computer fails with 'That folder already has files in it.'
- 'Disconnect' inside the Open from GitHub dialog signs out GitHub for all books without confirmation. Accounts asks for confirmation for the same action.
- The 'Send changes automatically' switch on a book's Online tab is actually the global setting.
- Two different checks ('Test sign-in' in Accounts, 'Check the connection' in Online), and Repair/Start over sit beside Sign in again: too many recovery options for someone who doesn't know what's wrong.
- Docs and UI disagree: the guide says 'Keep this book safe online…', 'Back up to GitHub', 'Use an empty one you already made on GitHub', 'Add a Git server…' and 'Other Git servers'. The app says 'Online…', 'Put my book online', 'Use one I already made', 'Add another service…' and 'Other services'.
- Name and email can be dismissed. Versions are then credited to 'gutterpress', which defeats 'who changed what' for co-authors. The GitHub username is not used as a default.
- Changes are batched (about 15 minutes before sending), so co-authors working at the same time don't see each other's work promptly unless they press Send now.

## Gaps

- An in-app 'Share this book' / 'Invite a co-author' flow: enter an email or GitHub username, choose a role, send the invite (GitHub collaborators API), see pending and accepted people, remove someone.
- A visible 'Who has access' list per book (owner, co-authors, readers) that replaces the misleading 'Private: only you can see it'.
- Per-book roles (I write this book, I only read or review that one) instead of the app-wide Reader/Author switch, and automatically becoming a writer when opening a book you can push to.
- A distinct 'You can read this book but not send changes' state (detect permissions.push === false or a 403 on push) instead of 'sign-in no longer works'.
- Reviewer/editor workflows: comments or suggestions without full write access, or a reader link or PDF share for people without GitHub.
- Putting a book online as part of creating it, or a proactive nudge after the first writing session.
- Creating and opening online copies on non-GitHub services (GitLab/Gitea/etc.) without command-line git, and fixing an SSH address without a terminal command.
- Creating a new online copy directly in an organization the author belongs to (today only the personal account), and moving or transferring ownership.
- More than one GitHub account per computer (personal + work, or two writers on one machine), with a choice per book.
- A narrower GitHub permission (a GitHub App installed on chosen repos, or a lower scope) so writers are not asked for full control of all repositories.
- Expiry awareness: warn before an access token expires and detect revoked GitHub sign-ins proactively. Show a sign-in problem to Readers too.
- Detect 'this book is already on this computer' when opening from GitHub and offer to open the existing folder.
- A filter that shows only repositories that contain Gutterpress books in Open from GitHub.
- A no-account backup option (e.g. a synced folder or the app's own cloud) for writers who will never make a GitHub account.
- Per-book control over automatic sending, if it is meant to be per book as the Online tab implies.

## Capabilities

### Turn on version history (a prerequisite for going online)

- **Where:** New book wizard, step 3 'Print & save': checkbox 'Keep version history (so you can go back to an earlier version)'. For an existing plain folder: Setup -> Online card 'Version history is off' with the button 'Turn on version history'.
- **Trigger:** Author creates a book (on by default), or opens a plain folder and wants backup.
- **Author must know:** An online copy can only hold versions, so version history has to be on first. The new-book wizard has NO online step. Every new book stays on this computer only until the author finds the online setup.
- **Can go wrong:** If the author unticks it, Setup -> Online first shows 'Version history is off', and they have to turn it on before the 'Put this book online…' button appears. Nothing ever prompts a new author to put the book online; the only nudge is the card text 'If this computer is lost or broken, so is your book.'
- **Files:** packages/desktop/src/lib/components/NewProjectWizard.svelte (~line 501); packages/desktop/src/lib/routes/backup-card.ts (no-versions, local-only); packages/desktop/src/lib/backup-state.ts

### Find the online setup (status control -> Online…)

- **Where:** Status bar save status (bottom left) -> popover link 'Online…' -> Book setup -> Online tab. The tab shows one statement (card title) and one primary button.
- **Trigger:** Author clicks the status message ('Sent 3 minutes ago', 'New changes online', 'Sign in to send'…).
- **Author must know:** The online state lives inside a book's Setup screen, not in Accounts. Readers have no status control at all.
- **Can go wrong:** The guide (09-versions-and-backup.md, 'Set up an online copy…' step 1) tells authors to click 'Keep this book safe online…', but StatusPopover.svelte only has 'Online…'. So the docs describe a control that does not exist.
- **Files:** packages/desktop/src/lib/components/StatusPopover.svelte:95; packages/desktop/src/lib/components/ProjectConnectionsSection.svelte; docs/desktop-guide/09-versions-and-backup.md

### Put this book online (BackupWizard, GitHub only)

- **Where:** Setup -> Online, card 'Your book isn't online yet' -> button 'Put this book online…'. This opens a 3-step dialog: (1) 'Where should your book be kept?' with the choices 'GitHub (free account)' and 'Another service I use…', plus the link 'I don't have a GitHub account' (opens github.com/signup). (2) 'Sign in to GitHub' (device code), skipped if already signed in. (3) 'Name your online copy': Name (prefilled from the book title), checkbox 'Private: only you can see it' (on), link 'Use one I already made' (a dropdown of empty repos), then the button 'Put my book online' (it becomes 'Try again' after an error). After that it shows 'Sending your book…' with progress, and finally 'Your book is online': 'Kept at owner/name on GitHub (private)'.
- **Trigger:** The author chooses to back up a book they started on this computer.
- **Author must know:** A GitHub account is needed. GitHub calls an online copy a 'repository'. An existing copy must be completely empty (on github.com, 'Add a README' must be off). A new copy is always created under the author's personal account; an organization's copy can only be used by making it empty on github.com first and picking it with 'Use one I already made'. The name only allows letters, numbers, - _ . and at most 100 characters.
- **Can go wrong:** Name taken; the chosen copy is not empty ('That online copy already has files in it…'); no permission ('…archived or read-only'); GitHub refuses to create one ('Create an empty one on github.com yourself (GitHub calls it a repository)'); offline ('Nothing was changed'); saved sign-in rejected (the wizard jumps back to the sign-in step); the copy is created but sending fails (the empty copy is kept and preselected, so 'Try again' reuses it). The 'Another service I use…' choice is a dead end: it says the copy 'has to be set up there first and then connected to this book with the tool that service gives you', and its only options are 'How to send there' (an external guide) or 'Use GitHub instead'. A long send can be closed with 'Close' and carries on in the background, and a later failure arrives through onFailed. 'Private: only you can see it' is wrong once collaborators are added.
- **Files:** packages/desktop/src/lib/components/BackupWizard.svelte; packages/cli/src/lib/remote-auth/online-backup.ts (BackupTarget, MSG table, failure reasons); packages/desktop/src/lib/backup-repo-name.ts; packages/desktop/src/routes/api/remote/set-up-backup/+server.ts, set-up-backup-progress/+server.ts

### Sign in to GitHub (device code flow)

- **Where:** One shared control, GitHubConnect, used in four places: Accounts -> GitHub 'Connect GitHub…' (or 'Sign in again…' once connected), BackupWizard step 2, Setup -> Online 'Sign in to GitHub', and its own copy inside the Open from GitHub dialog. The app opens github.com/login/device in the browser and shows a large code with the buttons 'Copy code', 'Open GitHub again' and 'Cancel'/'Stop waiting', and the text 'We opened GitHub in your browser. Type this code there, then come back.'
- **Trigger:** The first backup, the first Open from GitHub, a rejected sign-in, or an author action in Accounts.
- **Author must know:** The author has to switch to the browser, sign in to GitHub there, type an 8-character code, and approve an app called 'gutterpress'. GitHub's consent page asks for the 'repo' scope, which reads as full control of every private and public repository the account can reach. That is alarming for a non-technical writer, and it also gives the app write access to unrelated code repositories.
- **Can go wrong:** The code expires (expires_in, about 15 minutes): 'The sign-in code expired before it was entered. Connect GitHub again to get a new code.' The author denies access (access_denied). The browser page does not open (the 'Open GitHub again' link is the fallback). Organization repos whose owners restrict OAuth app access, or that require SSO authorization, are not handled anywhere (no SAML/SSO/restriction code): they either do not appear in lists or fail later as a generic sign-in error. Only ONE GitHub account per computer is possible (credentials are keyed by host 'github.com'). Signing in as a different account silently replaces the old one for every book.
- **Files:** packages/desktop/src/lib/components/GitHubConnect.svelte; packages/cli/src/lib/remote-auth/github-auth.ts (scope 'repo', DEFAULT_GITHUB_CLIENT_ID, expired_token/access_denied); packages/desktop/electron/github-device-flow.ts; packages/cli/src/lib/remote-auth/token-store.ts (host-keyed store)

### Sign in to another Git server (access token form)

- **Where:** GitServerForm: fields Server address (when not already known), Username (optional), Access token, and a button 'Sign in'/'Connect'/'Save'. It appears in Setup -> Online when the book's copy is on a non-GitHub https server, and in Accounts -> 'Other services' -> 'Add another service…' / 'Edit'. The link 'Create an access token on …' covers Gitea/Forgejo/GitLab/Bitbucket/Azure; any other server gets 'How to make an access token' (opens the online guide).
- **Trigger:** A book whose online copy is on GitLab/Gitea/etc., opened from a folder someone cloned with git.
- **Author must know:** What an access token is, how to make one on that server with read+write repository scope (the guide lists menu paths per service), and that the token is checked before it is saved and never shown again (Edit means pasting it again).
- **Can go wrong:** There is no way to CREATE or OPEN a non-GitHub online copy from the app. The author must use 'your usual Git tool', which a non-technical writer does not have. Tokens on these servers usually expire (often within a year), and the app does not know or warn when. An SSH address shows 'Kept online with your own tool', and the fix offered is a terminal command (`git remote set-url origin https://…`) in the guide. http:// addresses withhold the token and show an 'isn't secure' message.
- **Files:** packages/desktop/src/lib/components/GitServerForm.svelte; packages/cli/src/lib/remote-auth/generic-auth.ts; packages/cli/src/lib/remote-auth/diagnose.ts; packages/cli/src/lib/remote-auth/sync-messages.ts (insecure message); docs/desktop-guide/09-versions-and-backup.md#back-up-to-another-git-server

### Accounts page

- **Where:** Start screen header 'Accounts' button, Settings -> 'Accounts…', or the identity banner 'Add your name & email'. Groups: 'Your name and email' (Name, Email, Reset); 'GitHub' ('Connected as @user', 'Test sign-in', 'Sign in again…', 'Disconnect' with an inline confirm 'Books stop sending until you sign in again.'); 'Other services' (rows with Edit/Remove, 'Add another service…'); 'Publishing' (API keys, Google Drive).
- **Trigger:** First run (the identity banner), a sign-in error, or a change of account.
- **Author must know:** Accounts are per computer and shared by every book and by the terminal tool. Name/email is what 'by whom' shows in Version history. Without them, versions fall back to the Git config or 'gutterpress', so co-authors' changes are not credited.
- **Can go wrong:** The identity banner can be dismissed ('Not now'), and then all versions are credited to 'gutterpress'. The GitHub username from sign-in is not used to fill in Name. 'Test sign-in' checks the account, not this book's copy, and a separate 'Check the connection' in Setup -> Online checks the book's copy. Authors have to work out which check to use. Tokens live in a 0600 plain JSON file (~/.config/gutterpress), not encrypted.
- **Files:** packages/desktop/src/lib/components/AccountsView.svelte; packages/desktop/src/lib/accounts.ts; packages/desktop/electron/git-identity.ts; packages/desktop/src/routes/+page.svelte (~3095-3115 identity banner); docs/desktop-guide/10-settings.md#accounts

### Open a book from GitHub (second computer / co-author's book)

- **Where:** Start screen Books tab 'Open from GitHub', or 'Open a book' dialog -> 'From GitHub' ('Download a book from your online copy'). GitHubDialog steps: 'Sign in to GitHub' (its own code screen) -> 'Choose the online copy' (search box 'Search online copies…', list of every repo the account can access sorted by last push, 'Private' badge, 'Refresh', 'Connected as @user  Disconnect') -> 'Open book' ('Which draft?' only if more than one branch, labeled 'Main draft (recommended)'; 'Save it in' defaulting to Documents/Gutterpress; 'Folder name'; button 'Open book' / 'Looking inside…') -> 'Choose a book' if the repo holds several books -> 'Downloading your book… NN%' (cannot be closed) -> the book opens.
- **Trigger:** A new computer, a co-author was invited, or a book was lost locally.
- **Author must know:** The co-author must already have been added to the repository on github.com (there is no in-app invite) and must have accepted GitHub's email invitation. Otherwise the copy is simply missing from the list ('There are no online copies on this GitHub account yet. Once you (or a collaborator) create one, use Refresh'). The whole repository downloads with full history even when only one book inside it opens.
- **Can go wrong:** The list mixes every code repo the account can see with books; there is no filter for Gutterpress books. Opening a book that is already on this computer under the same folder name fails with 'That folder already has files in it. Choose an empty folder for the book.'; there is no 'you already have this book at X, open it'. The 'Disconnect' link in this dialog signs GitHub out for ALL books with no confirmation (Accounts asks first). Books on other servers cannot be opened here: 'Open Accounts… then download the book with your usual tool'. IMPORTANT: opening from GitHub does NOT switch the app from Reader to Author (only creating a book does, +page.svelte:3655). A fresh install defaults to Reader, so a co-author who installs and opens the shared book cannot edit it and never sends anything until they find Settings -> 'How you use Gutterpress' -> Author.
- **Files:** packages/desktop/src/lib/components/GitHubDialog.svelte; packages/desktop/src/lib/components/OpenBookDialog.svelte; packages/cli/src/lib/remote-auth/clone.ts; packages/cli/src/lib/remote-auth/github-repos.ts (affiliation=owner,collaborator,organization_member); packages/desktop/electron/server-bridge/remote-hooks.ts; packages/desktop/src/routes/+page.svelte (3609-3626, 3650-3657); docs/desktop-guide/02-books.md#open-a-book-from-github

### Roles: Reader vs Author (app-wide UI mode, not sharing permissions)

- **Where:** Settings -> 'How you use Gutterpress' -> Reader / Author. Reader is the default for a fresh install.
- **Trigger:** First install (Reader), creating a book (switches to Author), or a manual change.
- **Author must know:** This is a whole-app mode, not a per-book role. A Reader sees only the pages (no Edit, Setup, Publish, status or draft controls, and no online toasts), gets the latest changes on a timer, and never sends. Nothing in the app expresses the GitHub-side roles (owner / write collaborator / read-only). On a personal GitHub account every collaborator gets write access, and read-only access needs an organization repo.
- **Can go wrong:** Someone cannot be an Author on their own book and a Reader on a friend's book at the same time. A Reader whose sign-in breaks sees nothing, because status is hidden, and silently stops getting updates. A read-only collaborator who is an Author gets a 403 on send, which the transport maps to 'auth_required' and shows as 'Your saved sign-in no longer works / Sign in again'. Signing in again cannot fix that, so it loops.
- **Files:** packages/desktop/electron/auto-sync/orchestrator.ts (isReader, lines 20-24, 55-56, 381, 642); docs/ux-design-contract.md (~655-675, ~575-580); packages/cli/src/lib/remote-auth/transport.ts classifyTransportFailure (~260-290)

### Ongoing sending/receiving and the Online tab states

- **Where:** Setup -> Online card titles: 'Your book is safe online', 'Your latest changes aren't online yet' [Send now], 'New changes online' [Get latest], 'New changes here and online' [Get latest and send], 'Choose what to keep in N files' [Choose], 'Sign in to send', 'Your saved sign-in no longer works', 'Can't find the online copy' [Try again] [Sign in again], 'You're offline', 'Sending paused', 'This draft isn't online yet', 'Kept online with your own tool'. Below: the file list (Undo / Leave out), 'Online copy: name on GitHub', the 'Send changes automatically' switch, and 'Not working?': Check the connection / Sign in again / Repair… / Start over….
- **Trigger:** Automatic: get-latest about every 2 minutes and sending in batches of about 15 minutes, plus a final send on close. Manual: the buttons.
- **Author must know:** Changes go out on a delay, not instantly, so a co-author does not see them for up to about 15 minutes unless 'Send now' is pressed. Collaboration conflicts are settled one passage at a time ('Keep this one' / 'Keep both').
- **Can go wrong:** The 'Send changes automatically' switch looks per-book but writes the global setting versionHistory.autoSync, so it changes every book (ProjectConnectionsSection.svelte:133, 382-385). 'Can't find the online copy' covers renamed, deleted and no-access cases together. Repair and Start over are heavy, opaque recovery tools offered right beside a simple sign-in fix.
- **Files:** packages/desktop/src/lib/components/ProjectConnectionsSection.svelte; packages/desktop/src/lib/routes/backup-card.ts; packages/desktop/electron/auto-sync/orchestrator.ts; packages/cli/src/lib/remote-auth/sync.ts; sync-messages.ts; repair.ts; scorched-earth.ts

### When sign-in expires or is revoked

- **Where:** Status bar 'Sign in to send' -> popover 'Sign in' -> Setup -> Online card 'Your saved sign-in no longer works' with GitHubConnect / GitServerForm inline. Also Accounts -> GitHub 'Sign in again…' and 'Test sign-in'. BackupWizard drops back to step 2.
- **Trigger:** Any 401/403 from the server during sync, clone, setup, or 'Check the connection'.
- **Author must know:** Work is still safe locally (every message says so). They must redo the device-code flow, or paste a fresh token for other servers.
- **Can go wrong:** There is no expiry tracking or advance warning: GitHub OAuth tokens are treated as never-expiring (github-auth.ts comment), even though users revoke them, orgs restrict them, and GitHub revokes unused ones. Other servers' tokens expire on dates the app never reads. Every 401/403, including 'no write permission', 'protected branch', a pre-receive hook, or an org OAuth restriction, shows the same 'sign-in no longer works' message (transport.ts regex includes 'permission denied|forbidden|not allowed to push|hook declined'). Readers get no signal at all.
- **Files:** packages/cli/src/lib/remote-auth/transport.ts; packages/cli/src/lib/remote-auth/sync.ts (header, ~715, ~768); packages/cli/src/lib/remote-auth/sync-messages.ts (MSG_AUTH, MSG_NOT_FOUND_GITHUB); packages/desktop/src/lib/routes/backup-card.ts ('auth' and 'lost' branches); packages/cli/src/lib/remote-auth/test-access.ts
