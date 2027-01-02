---
title: Keep versions and back up your work
description: How Gutterpress saves your edits, keeps a version history you can go back to, and backs your book up to an online copy.
---

# Keep versions and back up your work

## The status control

The status bar shows one message about your book, such as **Saving…**, **Unsaved changes**,
**Couldn't save**, **Sent 3 minutes ago** or **New changes online**. Unsaved work and
problems take priority. A check, cloud or warning icon carries the same meaning without colour.
Hover for an explanation.

Click it to open **Changes**, one of three tabs on one screen: **Changes**, **History** and
**Drafts**. The screen covers the window, as Book setup does, and **×** or Esc closes it. While your work isn't
saved to this computer yet, a click opens a small panel with **Save now** or **Try again** instead.

## Changes

**Changes** lists the files that differ from your online copy. Each list has the button that acts on
it:

- **New changes online**: what someone else, or another computer, changed, with the name and when.
  **Get** brings all of it in. Nothing of yours is sent.
- **Not online yet**: what you changed. **Send** puts it online. It waits until you have brought in
  the new changes and settled any passage to decide. Once you have versions that are not online, they
  are listed here, newest first: click one to see its files, each as that version has it. **Send all**
  sends everything. A
  version's own **Send this and earlier** sends that version and the ones before it, and leaves the
  later ones for another time.
- **Passages to decide**: you both changed the same passage. See
  [When your changes and the online copy overlap](#when-your-changes-and-the-online-copy-overlap).

When nothing is waiting it says **Everything is online**, or on another draft **Nothing to send or get**. If something has to happen first, such as
signing in, one line at the top says so, with its button.

A file is listed by its name, with its folder after it. Click a file to see what changed in it: the words that changed are marked, **Inline** or **Side by
side**, and the arrows step from one change to the next. A triangle beside a file means it changed in
both places; **Get** combines the two.

**Restore this file** puts one of your own changes back to how the file is online. How it was is kept
as a version first.

![Changes: the files that are not online yet, and what changed in the selected one](images/changes.jpg)

## History

**History** lists the versions of the draft you have open, newest first, by day. Gutterpress
saves versions on its own while you work; **Save a version** at the top saves one now. A version is
named by its note, or by the files it changed. Runs of automatic versions fold into one line you can
open. With an online copy, a version that isn't in it says **not online yet**.

Click a version to see its first file beside your book now. When it changed several files, an arrow
marks its row and they are listed under it; click one to see it.

- **Text | Pages**, over the file: **Pages** shows the book as it was then, page by page, and
  **Text** goes back to the comparison. Nothing on disk changes. If the book
  uses a stylesheet or plugin kept beside its folder, shared with other books, the pages use it as it
  is now.
- **Restore this file** puts the one file back to how it was in that version. The restore icon beside
  a file in the list does the same.
- **Restore the whole book to this version…**, the restore icon beside the version, puts every file of
  this book back to how it was then. Files you added since are removed.

Each of these asks first, and keeps how your files are now as a version, so you can go back again.

To see another draft's versions, open that draft first.

![History: the versions on the left, and the selected one's file beside the book now on the right](images/earlier-versions.jpg)

## Drafts

A draft is a separate line of work in the same book: a "Second edition", an "Editor's pass". Every
book with version history has a **Main draft**.

The status bar shows the draft you have open. Click its name to open another draft, start a **New
draft**, or choose **Manage drafts** for the **Drafts** tab. A Reader or a plain folder has no drafts.

The tab lists the Main draft first, then the drafts **Not in the Main draft yet**, each with how many
files it has that the Main draft doesn't, then the ones **Already in the Main draft**. **You are
here** marks the open one. Each row says when the draft was last saved and by whom, and where it is
kept: **This computer and online**, **Only on this computer** or **Only online**.

- **New draft**, above the list, asks for a name, starts the draft from your book as it is now, and opens it. It goes
  online the next time your book is sent.
- **Open** opens another draft: its row says **Opening…** until the editor, the file list and the
  preview show it. Work not in a
  version yet is saved as one first. With automatic saving off, Save / Don't Save / Cancel works the
  same way as leaving a file.
- **Copy to the Main draft** lists the files the draft has that the Main draft doesn't. Untick any you
  want to leave, then click **Copy**. The Main draft opens with them in it, and your draft stays as it
  was. A passage changed in both drafts becomes a passage to decide.
- The pencil renames a draft. An online draft is renamed in the online copy too, right away (anyone
  else working on it keeps the old name until they open the new one). If the online copy has versions
  this computer doesn't, get the new changes first.
- The bin deletes a draft you don't have open. It says how many of its files are not in the Main draft
  and would be lost. For an online draft you choose **Delete on this computer only** or **Delete
  everywhere**. If the draft holds versions that are in no other draft, Gutterpress says how many and
  asks once more.

While another draft is open, **Changes** also compares it with the Main draft. **New in the Main
draft** is what was done there since, and **Get** brings it in. **Not in the Main draft** is what your
draft has of its own.

![Drafts: the Main draft, and another one with a file that is not in it](images/drafts.jpg)

## Your online copy

An online copy keeps your book and all its versions on GitHub (or another Git server). It backs up
on its own, and changes your collaborators make arrive on their own. **Setup → Online** says
whether your work is safe, and offers the one next step:

- **Version history is off.** The book is a plain folder. Click **Turn on version
  history** to keep earlier versions on this computer. Nothing is uploaded.
- **Your book isn't online yet.** The book has versions but no online copy: see
  [Set up an online copy for a book you started here](#set-up-an-online-copy-for-a-book-you-started-here).
- **Sign in to send.** The book has an online copy, and Gutterpress needs you to sign in. For GitHub,
  click **Sign in to GitHub** and enter the code it shows on the GitHub page that opens (**Copy code**
  copies it; **Open GitHub again** reopens the page). For another server, see
  [Back up to another Git server](#back-up-to-another-git-server). A book you opened with
  [Open from GitHub](02-books.md#open-a-book-from-github) is already signed in.
- **Your latest changes aren't online yet** and **There are new changes online** (or both). **Open
  Changes** shows them, with **Get** and **Send**.
- **Your book is safe online.** Nothing is waiting.
- **You're offline** and **Sending paused** offer **Try again**.

Below that are where the online copy is, the **Send changes automatically** switch, and **Fix a
problem** for [when sending keeps failing](#if-sending-keeps-failing).

- **Kept online with your own tool.** The online copy uses an address Gutterpress can't send to, such as
  SSH (git@…).
  Keep backing up with your usual Git tool, or give the book its https:// address with that tool
  (`git remote set-url origin https://…`) and come back to sign in.

GitHub and other Git servers can also be signed in to, edited and removed on the
[Accounts](10-settings.md#accounts) page, which lists every account saved on this computer.

### Set up an online copy for a book you started here

![Setup → Online for a book that isn't online yet](images/online-copy.jpg)

1. Click the status control, then **Put this book online…**. This opens **Setup → Online**.
2. If the book is a plain folder, click **Turn on version history** first. The online copy holds
   the versions Gutterpress keeps, so it needs them.
3. Click **Connect GitHub…** if GitHub isn't signed in yet, and enter the code shown on the GitHub
   page that opens.
4. Choose where the book goes:
   - The **Name of the online copy** starts as your book's title and you can change it. **Private:
     only you can see it** is on by default.
   - Or click **Use an empty one you already made on GitHub** and pick one from the list. Empty
     online copies are listed. To make one, click **Open github.com to create one…** and leave "Add
     a README" off (GitHub calls it a repository).
5. Click **Back up to GitHub**. Gutterpress sends the book and all its earlier versions to the
   online copy. When it finishes, the status bar shows **Sent** and the book works
   like one opened from GitHub.

If something goes wrong, Gutterpress says what happened in plain words and leaves your book as it
was. The common cases:

- **An online copy with that name already exists** — pick another name, or choose that one from the
  empty ones.
- **The online copy already has files** — an online copy needs an empty one. Choose another, or
  create a new one.
- **No internet connection** — nothing was changed; try again when you are back online.
- **GitHub didn't accept the saved sign-in** — sign in again with **Sign in again…** beside GitHub
  on the [Accounts](10-settings.md#accounts) page, then try again.
- **Sending the book didn't finish after the online copy was created** — the empty online copy is
  kept and selected; click **Try again** to use it.

Settings → **Saving** has the switches: **Save changes automatically**, **Keep version history**
and **Send changes online automatically**.

### Back up to another Git server

Gutterpress also backs up to GitLab, Gitea, Forgejo, Bitbucket, Azure Repos and other Git servers,
over their https:// address. It doesn't create online copies there, so the book starts from one
that already exists on the server:

1. Put the book on your server with your usual Git tool, or download one that is already there.
2. Open the book's folder in Gutterpress, then **Setup → Online**. It names the server the
   book's online copy is on.
3. Create an access token on that server, paste it under **Access token** (with your **Username**
   if the server needs one) and click **Sign in**. The token is checked with the server before it
   is saved. For a server Gutterpress recognises, **Create an access token on …** opens the page that
   makes one; for any other, **How to make an access token** opens this section.

To save a server's token before you open a book, use **Add a Git server…** under **Other Git
servers** on the [Accounts](10-settings.md#accounts) page; **Edit** there replaces it later.

Where each server makes its tokens:

- **Gitea or Forgejo:** Settings > Applications.
- **GitLab:** Preferences > Access tokens, with read and write access to repositories.
- **Bitbucket:** Personal settings > App passwords, with repository read and write.
- **Azure Repos:** User settings > Personal access tokens, with Code read & write.

### If sending keeps failing

Once a book's online copy can send, click **Fix a problem** at the bottom of **Setup →
Online**:

- **Check the connection** checks that Gutterpress can reach this book's online copy. Nothing is
  changed or uploaded.
- **Sign in again** opens the [Accounts](10-settings.md#accounts) page, for a book on GitHub.
- **Repair…** replaces this book's versions with a fresh download from the online
  copy. Your files stay as they are and win; files only the online copy has come back. The old
  versions are kept aside in the app's data folder, then a version is saved and backed up.
- **Start over…** is the last resort. It keeps a safety folder with everything
  as it is now, downloads a fresh start from the online copy and puts your files back on top. The
  book closes at the end: open it again and back up.

Repair and Start over each ask once more before they run. If GitHub stopped accepting your
sign-in, use **Sign in again…** beside GitHub on the Accounts page; its **Test sign-in** checks
the sign-in itself, while **Check the connection** here checks this book's online copy.

### Get and send changes yourself

To get changes from the online copy and send yours only when you choose, turn off **Send
changes online automatically** in Settings → Saving. The status says what is waiting; click it and
use **Get** and **Send** on [Changes](#changes).

Gutterpress checks for new online changes every few minutes
and when you return to the window. The status says **New changes online** when some are
waiting. A Reader gets the latest changes automatically and sees none of these controls.


### When your changes and the online copy overlap

If you and someone else edited the same passage, getting the new changes combines both sides in the
file: **You both changed the same passage. Choose which to keep.** Nothing is lost, but the book will
not export, and **Send** waits, until you choose.

1. Click the status control, which now says **1 passage to decide**. **Changes** lists each file that
   has one, and shows your take beside the online one, with the words only one side has marked.
2. Click **Keep yours**, **Keep online** or **Keep both**. The file is updated right away. **Keep
   both** puts your take first and the other one after it, as two paragraphs. If one side deleted the
   passage, the buttons are **Keep your text** and **Delete it**, or the other way round.

To see the passage where it stands, click **View in editor**: the same two takes and buttons are above
the text, and the preview shows both in the page, each in a labelled box. There a message offers
**Undo** after a choice, and **Next file** when another file has a passage to decide. The Problems list
names each one too, as **Two takes**.

The same happens when you copy a draft to the Main draft, or get what is new in it. Then the takes are
named by their draft: **Main draft’s take**, **Keep Main draft’s**.

Stylesheets work the same way, rule by rule, and so does the book's settings file: while
`manifest.yaml` holds two takes of a setting the preview shows **This book's settings have two takes**
instead of a page, and comes back on its own once you choose.

If a passage's two texts look nothing alike, someone online may have rewritten or removed
paragraphs above it, so the two sides are offset by a paragraph from there on. Keep the same
side all the way down the chapter, or keep both and tidy the text afterwards.

A picture or other file that cannot hold two takes is kept as two files instead, the online
one named `cover.online.png` beside your `cover.png` (or after the draft it came from). Keep the one you want and delete the other
from the Files list.

Next: [settings, updates and getting help](10-settings.md).
