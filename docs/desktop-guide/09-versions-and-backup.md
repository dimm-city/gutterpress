---
title: Keep versions and back up your work
description: How Gutterpress saves your edits, keeps a version history you can go back to, and backs your book up to an online copy.
---

# Keep versions and back up your work

## The button at the bottom left

The button at the bottom left of the window says one thing about your book and its online copy.
When everything is sent it is only a cloud: hover it to read **Everything is sent.** and who last
changed something, such as "Grace Ito changed Low Water at 10:42". When the draft you are in is sent
but another draft is only on this computer, it says so: "This draft is sent. Second edition is only
on this computer." Otherwise it shows a few words:

- **Only on this computer**: the book has no online copy yet. Click it to keep one: see
  [Set up an online copy](#set-up-an-online-copy-for-a-book-you-started-here).
- **Sign in again**, **Can't send** or **Not sent for 4 days**: something stops your book from being
  sent. Click it to see why and the one fix: see [If sending keeps failing](#if-sending-keeps-failing).
- **2 to choose**: you and someone else changed the same words. It counts what is still to answer, and
  says **Ready to apply** once every place has one. Click it to choose what to keep: see
  [When you and someone else changed the same sentence](#when-you-and-someone-else-changed-the-same-sentence).
- **3 not sent** or **2 to get**: you send by hand and something is waiting: see
  [Get and send changes yourself](#get-and-send-changes-yourself).
- **Unsaved changes** or **Couldn't save**: your latest edits aren't written yet. **Save** stays on
  Ctrl+S (Cmd+S on a Mac) and the editor's Save button.
- A draft's name, such as **Second edition**: you are working in that draft. Click it for
  [your drafts](#drafts).

A click opens a sheet beside the preview, which stays in view. Escape or **×** closes it. A Reader
sees none of this.

Click the cloud for the book's quiet sheet: where the online copy is, with the **Send changes
automatically** switch under it, then your [drafts](#drafts) and **Version history…**. A book that
isn't online yet has its drafts and **Version history…** under the offer to keep a copy online.

## See what each version changed

Click the button at the bottom left, then **Version history…**, or **Version history** in a draft's **⋯**
menu. You don't have to switch to a draft to look through its versions. It opens as a screen of its own:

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
- Close Version history with **×** (or Esc).

## Go back to an earlier version

1. Open **Version history** as above, for the draft you are in, and select the version you want. To
   restore another draft's version, switch to that draft first.
2. Click **Restore this version** at the top.
3. Click **Restore**. Gutterpress saves your current work as a version first, so nothing is lost.

![Version history: the versions on the left, each with the files it changed, and the selected one's changed files on the right](images/version-history.jpg)

## Your online copy

An online copy keeps your book and all its versions on GitHub (or another Git server). It backs up
on its own, and changes your collaborators make arrive on their own. The button at the bottom left
of the window says when something needs you; otherwise it is a quiet cloud.

A book you opened with [Open from GitHub](02-books.md#open-a-book-from-github) is already signed in.
When the online copy needs you to sign in, the button says **Sign in again**: click it, then
**Sign in to GitHub**, and enter the code it shows on the GitHub page that opens. For another server,
see [Back up to another Git server](#back-up-to-another-git-server).

An online copy at an address Gutterpress can't send to, such as SSH (git@…), is **managed outside
Gutterpress**: keep backing up with your usual Git tool, or give the book its https:// address with
that tool (`git remote set-url origin https://…`) and come back to sign in.

GitHub and other Git servers can also be signed in to, edited and removed on the
[Accounts](10-settings.md#accounts) page, which lists every account saved on this computer.

### Drafts

A draft is a separate line of work in the same book: a "Second edition", an "Editor's pass". The
drafts are listed in the sheet the cloud opens (and, when you are in another draft, the sheet its name
opens): the one you are in first, marked with a tick, then the others, with whether each is
**Not online yet** or **Not on this computer yet**. With more than five, **Find a draft** narrows
the list as you type.

Click a draft to switch to it. Gutterpress first saves any work not in a version yet, and the
editor, the file tree and the preview show the draft you switched to. A draft that is not on this
computer yet is downloaded first.

Each draft's **⋯** menu has:

- **Bring into …** brings another draft's work into the one you are in, in the same sheet. Where
  both drafts changed the same sentence, those places come first: pick a side at each, named by the
  drafts. Then the chapters that come in, each with a tick: untick what you don't want (it stays in
  the other draft). **Bring in** works once every place has an answer (the sheet counts what is left).
  The other draft stays as it is, and you can undo it in Version history. In a draft other than Main
  draft, the draft's own menu also has **Bring into Main draft…**, with **Switch to Main draft** in
  the sheet.
- **Version history** shows that draft's versions, without switching to it.
- **Rename…** renames it in the row. An online draft is renamed in the online copy too, right away
  (anyone else working on it keeps the old name until they switch to the new one).
- **Delete…** deletes a draft you are not working on, after one question in the row that says
  whether the draft holds versions that are in no other draft, and how many would be lost. For an
  online draft you choose **Delete on this computer only** or **Delete everywhere**. A draft that
  is not on this computer yet is deleted from the online copy.

**New draft** asks for a name, starts the draft from your book as it is now (saving any work not in a
version yet first), and opens it. It goes online the next time your book is sent. If the online copy
can't be checked, the list says so and shows the drafts on this computer.

### Set up an online copy for a book you started here

![The sheet for a book that isn't online yet: the offer to keep a copy online, its drafts and Version history](images/online-copy.jpg)

1. Click **Only on this computer** at the bottom left of the window.
2. If the book is a plain folder, turn on version history first. The online copy holds the
   versions Gutterpress keeps, so it needs them.
3. Click **Continue with GitHub**, and sign in if GitHub isn't signed in yet: enter the code shown on
   the GitHub page that opens.
4. Choose where the book goes:
   - The **Name** starts as your book's title and you can change it. **Private: only you can see it**
     is on by default.
   - Or click **Use one I already made** and pick an empty one from the list. To make one, click
     **Open github.com to make one…** and don't add any starting files (GitHub calls it a repository).
5. Gutterpress sends the book and all its earlier versions to the online copy. You can close the
   sheet and keep working. When it finishes, the button at the bottom left is the quiet cloud and the
   book works like one opened from GitHub.

**Use another service** explains how to send to a service other than GitHub: see
[Back up to another Git server](#back-up-to-another-git-server).

When the book is online, the button at the bottom left is the quiet cloud and a message says
**Copied online. New writing is sent as you go.**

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
and **Send changes online automatically** (also in the cloud's sheet).

### Back up to another Git server

Gutterpress also backs up to GitLab, Gitea, Forgejo, Bitbucket, Azure Repos and other Git servers,
over their https:// address. It doesn't create online copies there, so the book starts from one
that already exists on the server:

1. Put the book on your server with your usual Git tool, or download one that is already there.
2. Open the book's folder in Gutterpress, then click **Sign in again** at the bottom left of the
   window.
3. Make a sign-in key on that server (the server may call it an access token or an app password),
   paste it under **Sign-in key** and click **Sign in**. If your server also asks for a username,
   click **My service asks for a username** first. The key is checked with the server before it is
   saved. **Show me how** opens the server's own page for making one when Gutterpress knows it,
   and this section otherwise.

To save a server's sign-in key before you open a book, use **Add another service…** under **Other
services** on the [Accounts](10-settings.md#accounts) page; **Edit** there replaces it later.

Where each server makes its sign-in keys:

- **Gitea or Forgejo:** Settings > Applications.
- **GitLab:** Preferences > Access tokens, with read and write access to repositories.
- **Bitbucket:** Personal settings > App passwords, with repository read and write.
- **Azure Repos:** User settings > Personal access tokens, with Code read & write.

### If sending keeps failing

When sending fails, the button at the bottom left says so (**Can't send**, **Sign in again**, or
**Not sent for 4 days** when work has waited more than a day). Click it: the sheet says in one
sentence what is wrong and what is at risk, such as "Until you sign in, 4 days of work are only on
this computer and Grace can't see them.", and offers the one fix, such as **Try again** or **Sign in
to GitHub**. A line under it names the chapters **Waiting to go**: click one to see what changed in
it, and **Undo** there to put it back as it is online (it asks first: your changes to it are lost).

**Other fixes…** opens a short menu of the other things to try:

- **Check the connection** checks that Gutterpress can reach this book's online copy. Nothing is
  changed or uploaded.
- **Sign in again** signs in with another account, or renews a sign-in that stopped working.
- **Repair…** downloads the online copy's history again, then saves your files as a new version and
  sends them. Nothing you wrote is deleted, and the old history is kept in a safety folder
  (**Show in folder** shows it). After a send has failed twice in a row, **Repair…** sits beside
  **Try again** instead of in the menu.
- **Start over…** is the last resort. It copies everything as it is now to a safety folder, downloads
  the book again from the online copy and puts your files back on top. The book closes at the end:
  open it again.

Repair and Start over each ask once more before they run. If GitHub stopped accepting your
sign-in, use **Sign in again…** beside GitHub on the Accounts page; its **Test sign-in** checks
the sign-in itself, while **Check the connection** here checks this book's online copy.

### Get and send changes yourself

To get changes from the online copy and send yours only when you choose, turn off **Send
changes automatically** in the cloud's sheet (or **Send changes online automatically** in
Settings → Saving). The button at the bottom left then says what is waiting, such as **3 not sent**
or **2 to get**. Click it to see the chapters by name:

- **Coming in**: what others changed. Untick a chapter to leave it out; when you send, it is undone
  online too.
- **Going online**: what you changed. Click one to see what changed in it; **Undo** puts it back as it
  is online, after asking once.

**Send and get** does both; **Get only** brings in the online copy's changes without sending yours.
If someone changed the same sentence as you, the sheet says so and **Choose…** opens the Choose sheet
first.

Gutterpress checks for new online changes every few minutes and when you return to the window. A
Reader gets the latest changes automatically and sees none of these controls.


### When you and someone else changed the same sentence

Gutterpress changes nothing and sends nothing until you choose. The button at the bottom left says
**2 to choose**; click it, and a sheet opens beside the preview. Each place is shown as prose: the
sentence before it, then your words and theirs on two lines (**You** and their first name), with the
difference marked, then the sentence after it.

1. Pick the line to keep at each place. The pencil beside the one you picked lets you write over it.
2. When every place has an answer (the sheet counts what is left), click **Apply 2 choices**. With
   automatic sending on, what you kept is sent at once; otherwise it goes with your next send.

![The Choose sheet beside the preview: a line picked at two places, the picture kept both ways, and Apply 3 choices](images/choose-what-to-keep.jpg)

When there are more than eight places in several chapters, the sheet shows one chapter at a time:
the chapters are in a row at the top, each with what is left in it (a tick when done). **All mine**
and **All Grace's**, beside the chapter's heading, answer every place in that chapter that is still
open, and **Next** goes on to the next chapter with something left.

Your choices are kept when you close the sheet, and when you quit and come back. Your chapter as it was
before is a version in Version history.

A picture is shown as each side has it, with **You**, their name, and **Keep both**. Keep both keeps
yours as it is and saves theirs beside it, as `cover.online.png`.

A chapter that one of you deleted and the other edited is kept, unless you choose otherwise.

#### Two takes from an earlier version

Before 0.11.32, Gutterpress wrote both texts into the file and asked you to choose afterwards. A book
can still hold some, and does not export until they are settled. The button at the bottom left
then says **2 passages to decide**; clicking it opens the Problems list, where each is listed as **Two takes**. Click one, then choose **Keep
yours**, **Keep online** or **Keep both** in the card above the text. **Undo**, or Ctrl+Z (Cmd+Z on a
Mac), brings both back.

Next: [settings, updates and getting help](10-settings.md).
