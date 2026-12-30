---
title: Keep versions and back up your work
description: How Gutterpress saves your edits, keeps a version history you can go back to, and backs your book up to an online copy.
---

# Keep versions and back up your work

## The status control

The status bar shows one message about your book, such as **Saving…**, **Unsaved changes**,
**Couldn't save**, **Sent 3 minutes ago** or **New changes online**. Unsaved work and
problems take priority. A check, cloud or warning icon carries the same meaning without colour.
Hover for an explanation, or click for the relevant action or a small panel with more detail.

**Online…** in that panel opens **Setup → Online**, which says whether your book is safe online. A plain folder offers **Turn on version history**. **Save** stays on Ctrl+S
(Cmd+S on a Mac) and the editor's Save button.

### Switch or start a draft

When version history is on, the status bar also shows the draft you are working on, such as
**Main draft**. Click its name to open **Drafts**. Use **Find a draft** to narrow the list, then
choose one to switch to it. **You are here** marks the open draft.

For a separate line of work, choose **New draft**, give it a name such as "Second edition",
then **Create draft**. It starts from your book as it is now and switches to the new draft.
Your current edits are kept first; with automatic saving off, Save / Don't Save / Cancel works
the same way as leaving a file. A cancelled or failed save stops the change.

Escape closes the picker and returns to the draft name. **Manage drafts…** opens
**Setup → Drafts**, where you can also rename and delete drafts. A Reader or a plain folder has no
Drafts picker.

## See what each version changed

Open **Setup → Drafts** and click **Version history** beside a draft. You don't have to switch to the
draft to look through its versions. It opens as a screen of its own:

- The versions are listed on the left, newest first, grouped by day. Each one lists the files it
  changed, such as `chapter-02.md · 3 paragraphs changed` (**and 3 more** when it changed more than
  eight; **No changes** when it changed none). Runs of automatic versions fold into one line you
  can open. Click a version to select it.
- The selected version shows on the right, starting with **Changed files**: what it changed, each
  with a plain hint such as `chapter-02.md · 3 paragraphs changed`,
  `styles/book.css · 1 rule changed` or `art/cover.png · replaced`. Click a text file to see
  **That version** and **Current** line by line, with the lines that differ marked.
- Click **Pages** to see the book as it was then, page by page; nothing on disk changes. Selecting
  another version goes back to its changed files, so you can click through versions quickly.
- The first version of a book is labelled **First version**. When the book has an online copy,
  each version not in it yet says **Not online yet**, and the versions in the online copy that are
  not on this computer yet are listed at the top, under **Online, not yet on this computer**: when
  each was saved, by whom, and the files it changed. They come in with **Get latest**, or the next
  time the book sends.
- Close Version history with **×** (or Esc) to go back to **Setup → Drafts**.

## Go back to an earlier version

1. Open **Version history** as above, for the draft you are in, and select the version you want. To
   restore another draft's version, switch to that draft first.
2. Click **Restore this version** at the top.
3. Click **Restore**. Gutterpress saves your current work as a version first, so nothing is lost.

![Version history: the versions on the left, each with the files it changed, and the selected one's changed files on the right](images/version-history.jpg)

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
- **Your latest changes aren't online yet.** **Send now** sends them straight away.
- **There are new changes online.** **Get latest** brings them in, without sending yours.
- **There are new changes here and online.** **Get latest and send** does both; **Get latest** only
  brings in the changes from the online copy.
- **Your book is safe online.** Nothing is waiting.
- **You're offline** and **Sending paused** offer **Try again**.

While something is waiting, every file that differs is listed with who changed it, such as
**You changed 4 paragraphs** or **Grace changed 2 paragraphs 20 hours ago**. Click a file to see what
changed in it. What you can do depends on where it changed:

- **Changed here and online**: keep **Mine**, **Online** or **Both**. If you changed different
  passages, both are kept unless you say otherwise. If you changed the same passage, nothing is
  combined or sent until you choose: see
  [When you and someone else changed the same passage](#when-you-and-someone-else-changed-the-same-passage).
- **Your changes, not online yet**: **Undo** puts the file back as it is online, and **Undo all** does
  that for all of them. **Bring them back** reverses it, and your version stays in Version history.
- **New online**: **Leave out** skips a change someone else made. When you send, it is undone online
  too. **Take it** changes your mind.

Below the list are where the online copy is, the **Send changes automatically** switch, and what to
try [when sending keeps failing](#if-sending-keeps-failing).

- **Kept online with your own tool.** The online copy uses an address Gutterpress can't send to, such as
  SSH (git@…).
  Keep backing up with your usual Git tool, or give the book its https:// address with that tool
  (`git remote set-url origin https://…`) and come back to sign in.

GitHub and other Git servers can also be signed in to, edited and removed on the
[Accounts](10-settings.md#accounts) page, which lists every account saved on this computer.

### Drafts

A draft is a separate line of work in the same book: a "Second edition", an "Editor's pass".
**Setup → Drafts** lists them. Each row has the draft's name, where it is kept (once the book has an
online copy) and when it was last saved. The open one comes first and says **You are here**; the rest follow by name:

- **Online**: on this computer and in the online copy.
- **Changes not online yet**: this computer has work the online copy hasn't.
- **Online only**: in the online copy, not on this computer yet.
- **Only on this computer**: never sent.

With more than five drafts, the list shows five until **Show all**, and **Find a draft** narrows it as
you type.

Each row has **Bring in…** and **Switch** (except the open one), **Version history** and a **⋯** menu with **Rename…** (every draft)
and **Delete…** (every draft but the open one). Rename, Delete and New draft each open a
small dialog that says what will happen before it happens:

- **Bring in…** brings another draft's work into the one you are in. It lists the files that differ,
  as **Online** does: leave out what you don't want, choose what to keep where both drafts changed the
  same passage, then click **Bring into** and your draft's name. The other draft stays as it is.
- **Switch** opens another draft. Gutterpress first saves any work not in a version yet, and
  the editor, the file tree and the preview show the draft you switched to. A draft that is
  online only is made on this computer first.
- **Rename…** renames it. For an online draft it also renames it in the online copy, right away
  (anyone else working on it keeps the old name until they switch to the new one). If the online
  copy has versions this computer doesn't, it asks you to get the latest changes first.
- **Delete…** deletes a draft you are not working on. For an online draft you choose
  **Delete on this computer only** or **Delete everywhere**. A draft that is online only is
  deleted from the online copy; if it changed online since the list was
  checked, nothing is deleted and Gutterpress asks you to try again. The dialog says first
  whether the draft holds versions that are in no other draft, and how many would be lost.

**New draft** asks for a name, starts the draft from your book as it is now (saving any work not in a
version yet first), and opens it. It goes online the next time your book is sent. If the online copy
can't be checked, the list says so and shows the drafts on this computer.

![Setup → Drafts: the draft you are in, and another one](images/drafts.jpg)

### Set up an online copy for a book you started here

![Setup → Online for a book that isn't online yet](images/online-copy.jpg)

1. Click the status control, then **Keep this book safe online…**. This opens **Setup →
   Online**.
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
and **Back up online automatically**.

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

Once a book's online copy can send, **If something isn't working** at the bottom of **Setup →
Online** has four things to try, in this order. After a send has failed twice, **Repair…** is also
beside **Try again**:

- **Check the connection** checks that Gutterpress can reach this book's online copy. Nothing is
  changed or uploaded.
- **Sign in again** signs in with another account, or renews a sign-in that stopped working.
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
changes online automatically** in Settings → Saving. The status says what is waiting, and
the button in its panel does it: on **New changes online** it brings in the online copy's changes without
sending yours, on **Not online yet** it sends yours, and on **Changes here and online** it does
both.

Gutterpress checks for new online changes every few minutes
and when you return to the window. The status says **New changes online** when some are
waiting. A Reader gets the latest changes automatically and sees none of these controls.


### When you and someone else changed the same passage

Gutterpress changes nothing and sends nothing until you choose. The status says **Choose what to keep
in 1 file**, and **Choose** opens **Setup → Online**, where that file is first in the list.

1. Click the file to see each passage you both changed, as it is **On this computer** and **Online**.
2. Keep **Mine**, **Online** or **Both** for each passage, or once for the whole file. **Both** puts
   your text first and the online text after it.
3. Click **Get latest and send**, or **Get latest** to bring everything in without sending.

![Setup → Online: a chapter both authors changed, with what to keep of each passage](images/choose-what-to-keep.jpg)

Your choices are remembered while the app is open. Your chapter as it was before is a version in
Version history.

A picture is shown as each side has it. **Both** saves the online one beside yours, as
`cover.online.png`.

A chapter that one of you deleted and the other edited is kept, unless you choose otherwise.

#### Two takes from an earlier version

Before 0.11.32, Gutterpress wrote both texts into the file and asked you to choose afterwards. A book
can still hold some, and does not export until they are settled. **Choose which to keep** on the
status opens the Problems list, where each is listed as **Two takes**. Click one, then choose **Keep
yours**, **Keep online** or **Keep both** in the card above the text. **Undo**, or Ctrl+Z (Cmd+Z on a
Mac), brings both back.

Next: [settings, updates and getting help](10-settings.md).
