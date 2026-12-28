---
title: Publish your book
description: Send your book to itch.io, DriveThruRPG, Amazon KDP, Shopify, Google Drive or Azure Static Web Apps from the Publish view.
---

# Publish your book

Click **Publish** in the toolbar to open **Publish your book**. It lists the book's targets. Tick the
ones to send, then click **Publish**.

## Targets

A target is a place the book goes. The book's targets are saved with it, so everyone who has the
book sees the same ones; where a book is published is the team's decision, and each person only
connects their own accounts. A new book starts with its template's targets, or its size's
(DriveThruRPG print starts with DriveThruRPG).

Each target shows the file it gets. A target with a choice has a menu: PDF, PDF/X for
print, or Website. The choice is saved with the book.

| Target | File | How it publishes |
| --- | --- | --- |
| A folder on this computer | PDF, PDF/X or website | Saves it in a folder (`dist` inside your book by default) |
| itch.io | PDF | Uploads it directly |
| DriveThruRPG (print) | PDF/X | Guided: Gutterpress prepares the file and opens the upload page |
| DriveThruRPG (digital) | PDF | Guided |
| Amazon KDP | PDF or PDF/X | Guided |
| Shopify | PDF or PDF/X | Uploads it directly |
| Google Drive | PDF, PDF/X or website (zipped) | Uploads it directly |
| Azure Static Web Apps | Website | Uploads it (needs Microsoft's SWA CLI) |

A target that still needs something from you says so: **Needs a key**, **Needs sign-in**, **Choose an
account** or **Choose a folder**. Without a key or sign-in its file is still made, but not sent.
**Add a target**, at the end of the list, shows the others. Untick a target to skip it this time
without removing it; that choice is yours alone, saved on this computer.

**Make the PDF/X smaller by saving its pictures as high-quality JPEGs** shows when a target you send takes a PDF/X. Tick it when the print file is
too big to upload: the pictures stay within the ink limit, and text is not changed. The choice is saved with the book, so your team shares it.

**Check the files before sending** is ticked unless you untick it. Ticked, your book
is checked first, then each file against the rules of each target it goes to.

A book can also add targets of its own with a **publishing plugin** (experimental: it may change
or be removed). Add one under **Book setup** → **Extensions** like any extension; its row there
says **Publish destination**, and it shows under **Add a target**, marked **Experimental**.

![Publish your book: the targets, with one open to its settings](images/publish-targets.jpg)

## A target's settings

Click **Settings** beside a target to open its settings and account. The settings are shared with
everyone who has the book, so a teammate finds them already filled in, and they are saved with your
book when you publish or close the view. Your account is yours: it stays on your computer. **Remove
from book** takes the target out.

- **A folder on this computer:** the **Folder** (`dist` by default); **Choose…** picks another. A
  folder inside the book is saved with the book, so everyone saves to the same place. A folder
  outside it is yours alone, saved on this computer only, and Gutterpress asks you to confirm it
  each time you publish.
- **itch.io:** enter the **Project (user/game)** and **Channel**.
- **Shopify:** enter the **Store domain** (and optionally a product ID).
- **DriveThruRPG:** optionally paste an **Existing product URL**.
- **Azure Static Web Apps:** enter the **Environment**.
- **Google Drive:** once you are connected, pick a folder with **Choose a folder…** or make one
  with **New folder…**. The folder is where the whole team publishes, so it is saved with the
  book. Changing it later asks first: "This changes the folder for everyone who publishes this
  book." See [The book's Drive folder and your own](#the-books-drive-folder-and-your-own).
- **A publishing plugin:** there is nothing to enter here yet. It says where its settings go in
  your book's `manifest.yaml`; the plugin handles its own sign-in.

### Your account

A destination that needs an account shows the same accounts as the [Accounts](10-settings.md#accounts)
page, which is the one place accounts are managed. Pick one of your saved accounts; the choice is
remembered for this book on this computer only, so it never changes a teammate's copy.

- No account of your own yet: the form to connect one is there already. Paste your
  **API key** and click **Add** (**Create a key on …** opens the page where you make one), or for
  Google Drive click **Connect Google Drive**, choose your Google account in the browser and click
  **Allow**. It is the same form the Accounts page uses, and the account is then listed there too.
- Accounts saved, but none picked for this book on this computer yet: the list says **Choose an
  account…**. Pick one, or add another.
- **Add another account…** keeps a second account, for example a studio one, under a name you give it.
- **Replace key…** (or **Sign in again…**) swaps the saved key or sign-in for the one you are using.
- **Manage accounts** opens the Accounts page to see, replace or remove an account.

Keys are stored on your computer only.

### The book's Drive folder and your own

Gutterpress can only see Drive folders that your own Google connection made or opened, so a
folder a teammate picked for the book may be out of your reach even if they shared it with you.
Google Drive's settings then say so: "This book publishes to the Drive folder 'Harbor Books',
which your Google account can't reach." Choose a folder you can reach, or make one. It is saved
for you only, on this computer; the book keeps its folder for everyone else.

- If the book's folder becomes reachable later, you keep publishing to your own until you click
  **Use the book's folder**.
- **Use a different folder just for me** picks your own folder even when you can reach the book's.
- If the team changes the book's folder, or you switch accounts, your own folder no longer
  applies: you publish to the book's folder if you can reach it, or choose again.
- A book that names its folder only by name publishes to a folder of that name in each person's
  own Drive. If several of yours have that name, you are asked to choose one, for you only.

## Publish

Click **Publish**. Your book is laid out once, each file is made from that layout, checked
against the rules of each target it goes to, and sent. The bottom of the view shows what it is doing, with
**Stop**. **Check only** does everything but send.

Each target then shows its result under its row:

- **Sent**, with **View it online**, or **Saved**, with **Show in folder**.
- **Ready to upload**, for a guided target: a checklist of what to do, **Open upload page** and
  **Show package folder**.
- **Held back**, when its file breaks that target's rules. The other targets still go. The
  problems are listed, with **Go to**; **Send anyway** sends it once you have decided it's fine.
- **Not sent**, when something went wrong: what happened in plain words, **Show details** and **Try
  again**. When a setting is missing, the target's settings open for you to fill it in.

Problems in the book itself (content, images, fonts) stop the run before anything is made, and are
listed at the top of the view with **Review in Problems**. When it is done, **Done** closes the view; **Publish again** runs it
again.

The [privacy policy](https://gutterpress.dimm.city/privacy/) explains what Google Drive
publishing can access.

Next: [keep versions and back up your work](09-versions-and-backup.md).
