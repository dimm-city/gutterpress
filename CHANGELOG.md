# Changelog

All notable changes to Gutterpress are documented here.
This project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.11.32] - 2026-12-29

### Added

- **The marker parser is an entry of its own, `gutterpress/markers`.** Another program can parse
  `@marker` … `@end-marker` blocks with its own markdown-it and options (`html: false` included)
  by importing the markdown-it plugin, `buildDeclaredMarkerRegistry` and `MARKER_CSS` from it,
  without loading the renderer, MathJax or any Node built-in. Nothing in Gutterpress's own
  output changes. (#576)

- **Linux: AppImage managers can find Gutterpress updates.** The AppImage's desktop entry now
  names the project page and the GitHub repository its releases are published in
  (`X-AppImage-Homepage`, `X-AppImage-UpdateURL`), beside the version it already carried.
  A manager such as AppManager reads them to show the page and to check for a new release.
  The app's own update check is unchanged.

### Changed

- **Changes, History and Drafts are one screen.** Click the save status at the bottom left. It opens
  like Book setup, over the whole window, and **×** or Esc closes it. It replaces the status panel,
  the list on Online, Book setup's Drafts and the Version history screen, so there is one place for
  each.
  - **Changes** lists what is new online, with **Get**, and what isn't online yet, with **Send**.
    Click a file to see what changed in it. A passage you both changed shows the two takes side by
    side; keep yours, the online one or both right there. In another draft it also lists what is new
    in the Main draft, with **Get**, and what your draft has that the Main draft doesn't. Versions
    that are not online yet are listed, each with its files: **Send all** sends everything, and a
    version's own **Send this and earlier** sends that version and the ones before it. A file is
    listed with its folder.
  - **History** compares a version with your book now, or shows it as pages (**Text | Pages**). **Restore this file** puts one file
    back, and **Restore the whole book to this version…** everything. How your files were is kept as a
    version first. The search box, its filters, and comparing a version with the one before it are gone.
  - **Drafts** lists the Main draft, then the drafts with files it lacks, then the ones already in
    it. Each row says when the draft was last saved, by whom, and where it is kept, and a draft being
    opened says so. **Copy to the Main draft** brings a draft's files over: choose the files, and a passage changed in both becomes one to decide.
  - **Get** is the one word for bringing changes in, and **Send** for putting yours online. They were
    Get latest, Get changes, Bring them in, Send now and Get theirs, then send.
  - Library (`gutterpress/api`): `compareWithMainDraft`, `countNotInMainDraft`, `combineDraft`,
    `restoreFiles`, `decidePassage` and `filesToDecide` are new. `restoreFiles` with `files: null` restores the whole
    book, in place of `restoreVersionWithBackup`. `listOnlineVersions` and `VERSION_CHANGES_SHOWN`,
    which only the old screens used, are gone. `syncProject` takes `upTo`, to send up to one version,
    and a draft in `listRevisions` carries `savedBy`.
  - Known limit: in the preview, the two takes of a passage are labelled **Your take** and **Online
    take** even when one came from a draft.

- **The desktop app is quieter, and says each thing once.** Every screen was gone through for
  text, boxes and emphasis nobody needs. Repeated headings, hints that said what the label
  already says, coloured edges, gradients and capital-letter headings are gone. Each view has one
  filled button, its next step. Lists (targets, extensions, stylesheets, chapters) are one box
  with lines between the rows.

- **Publish is one page.** The three steps are gone: tick the targets to send and click
  **Publish**. A target that needs a key, a sign-in or a folder says so on its row, and its
  settings open under it. After a run, each target's result is under its own row.

- **Online answers one question: is my book safe online?** It says so in one sentence with one
  button. The tools for a failing online copy are under **Fix a problem**.

- **Diagnostics reads as a list.** The two print-shop tools say whether they are installed, with
  **Install** beside the one that is missing. **Check now** is now **Check for updates**. The
  built-in browser is no longer listed as a tool; its version is under **Built on**.

### Fixed

- **Changes, History and Drafts are quick in a book with many pictures.** In
  0.11.32-beta.3, opening Changes read every picture in the book and showed nothing until it was
  done, and opening a book compared every draft with the Main draft; saving, switching drafts and
  sending waited for both. Changes now reads only the files you changed, also in a book that was just
  downloaded or copied, makes nothing wait, and shows each list as soon as it is ready; one that
  can't be read no longer hides the others. In a book with 1.6 GB of history it opens in under a
  second the first time, which was 53. Drafts no longer compares the files of a draft that is
  already wholly in the Main draft: with 21 drafts in that book the list shows in under a second,
  which was three.
- **Send, Get, opening another draft and restoring a book no longer go through its whole history.**
  They now look back only to where two drafts, or your book and the online copy, parted. In the same
  book, opening another draft took over 8 seconds and now takes about one; Send took over 5 and now
  takes about one. Combining work from both sides still looks through the history once.
- **A book restored to an earlier version stays restored.** The restored files didn't count as
  changed, so **Save a version** said there was nothing to save, and the next Send or Get put the
  newer files back without a word. They are now saved and sent like any other change.
- **Looking at versions no longer loads the book's whole history into memory.** To show one version's
  name or one old page, Gutterpress read everything the book had ever held, every picture of every
  version included. It now reads only what it is looking for: for a book with 1.6 GB of history, the
  list of versions took 3.4 GB of memory and now takes 0.3 GB.
- **Restoring the whole book leaves the other books alone** when several are kept in one repository.
  It used to put all of them back.
- **Other faults of 0.11.32-beta.3's new screen.**
  - **Restore the whole book to this version…**, which was missing, is back in History.
  - History stays where you are when the book is saved or sent, instead of going back to
    the newest version.
  - **Get** settles a chapter the Main draft deleted and your draft changed: yours stays, and it is
    no longer listed as new.
  - **Get** and **Copy to the Main draft** work in a book set to keep Windows line endings
    (`core.autocrlf`).
  - Of two passages with the same two takes, the one you choose for is the one that is settled, and
    takes keep their labels after you open another draft and come back.
  - **Restore this file** says so when it will remove the file.
  - **Restore the whole book** and **Get** need less memory for a book with many pictures, and a list of more
    than 100 files starts with the first 100.
- **Get, Copy to the Main draft and the two restores use the app's one way of combining and of
  writing files.** The new screen had its own for each. Its copy wrote files without their kind, so a
  script lost its executable mark and a link became a plain file, and it recorded files one at a time.
  In a repository that holds several books, **Get** on a draft that was 3,181 files (921 MB) behind
  took 56 seconds and now takes 12.
  - **Get** and **Copy to the Main draft** are one version each, also with files left out. A passage
    is one to decide only when both drafts changed it since they last had it the same, also for a
    file that was copied before.
  - When a file is in the way, the message names it.
  - **Get**, **Copy to the Main draft** and getting from the online copy write the files first and move
    the draft to the new version after. Cut short part-way (a crash, a file that can't be written), the
    draft is still on the version it was on and what was written is an unsaved change; doing it again
    finishes it. Before, the draft had already moved, so the files not yet written looked like changes
    made here.
  - A folder replaced by a file of the same name, or a file by a folder, now comes through **Get**,
    **Copy to the Main draft** and a restore. The git library planned that change and never made
    it; its newer release does (isomorphic-git 1.45).
  - Library (`gutterpress/api`): `exportVersionTree` is replaced by `bookAtVersion`.
- **A version's pages open at once** in a book that shares its repository with others. It used to write
  out every file of every book first: 14 seconds a version, now under half a second. A stylesheet or
  plugin the book uses from beside its own folder is shown as it is now, not as it was then.
- **"N versions not online yet" counts what Send would send.** After **Get** on a draft it counted the
  Main draft's versions, which are online already (263 of them in one book), and after opening another
  draft it kept the count of the draft you left. History's **not online yet** follows the same rule.
- **New draft no longer locks up while changes are being sent.** Sending or getting changes held
  the book for the whole upload or download, so New draft, opening a draft and saving a version
  waited for it. Now the book is held only while files on this computer change. What gets sent is
  the exact version that was ready, even if you start a draft while it goes.
- **A slow online copy no longer fails after five seconds.** The connection gave up whenever the
  server was quiet for five seconds, as it is while it prepares a large download or checks an
  upload.
- **A quoted marker argument can't add an HTML attribute of its own.** `@callout "x title=a"` wrote
  a separate `title` on the block, and any other attribute the same way. It is now kept as a class
  name and reported, like other arguments a marker can't read.
- **Buttons, tabs and fields use the app's font.** Many were drawn in Arial.
- **The selected row in the table of contents can be read in the light theme.**
- **Green text and icons can be read in the dark theme.**
- **Choosing a tab no longer moves the others.** The selected one turned bold and pushed them along.
- **Narrow windows.** The save status panel no longer runs off the screen, Book setup's tabs
  fit without a scrollbar, the **Inline** and **Side by side** buttons are no longer cut off, and a message
  in Problems keeps the full width.
- **Shopify's store domain is asked for once.** Connecting an account from Publish asked again.
- **The Focus message goes away when you leave Focus.**
- **A version you haven't sent always says so.** After getting changes, a version of yours could be
  marked as online when a newer one had come in from someone else.
- **No false call to choose.** When you and someone else changed different parts of one file, it was
  reported as holding two takes of a passage though nothing was left to decide.
- **Signing in right after opening a book sticks.** The status could go back to "Sign in to send" a second
  later and stay there, with Send greyed out.
- **No false warning when deleting a draft.** Deleting a draft whose versions were all in another one
  could say they would be lost for good, when both were saved in the same second or on a computer
  whose clock was behind.
- **A failed check of the online copy is no longer answered from an earlier good one.**

### Security

- The CLI's npm extension installer uses tar 8.2.4, which fixes a high-severity advisory and six
  others. The desktop build tools move from tar 7, which has no fix for some of them, to the same
  version, so 25 of the 27 exceptions in `security-audit.yml` are gone.
- The CLI uses glob 15. Two older ones are left: `htmlhint` asks for glob 13, so installing
  `gutterpress` from npm still brings it in (this repository's own installs use 15 there), and the
  tools that package the desktop app use glob 7.
- Other dependencies are on patched releases: vite 8.1.7 and 7.3.8 (critical, development server
  only), ws 8.23.4 and js-yaml 4.3.3 (high), glob 15.0.21, minimatch 11.0.33, axios 1.22.0,
  postcss-selector-parser 7.1.8 and semver 7.8.6, 6.3.2 and 5.7.3.
  electron-updater and electron-builder still ask for semver 7.7, which has no patched release, so
  they are given 7.8.

## [0.11.31] - 2026-12-15

### Added

- **A smaller PDF/X, for books whose print file is too big to upload.** `pdfx.images: jpeg`
  (or `--pdfx-images jpeg` for one build, or **Make the PDF/X smaller** in the app's Publish
  view) saves the pictures as high quality JPEGs at full resolution. Each one is measured and
  stays within the ink limit the file is checked against, or stays lossless; text, vector art
  and the PDF/X markers are not changed. The 244-page Dimm City Field Guide went from 1,392 MB
  to 492 MB. The default is still lossless.

- **The preview's print overlays show where the PDF will cut something off.** The PDF cuts every
  page at the top and the foot of its text area, and prints whatever crosses that line on the
  page before or after: a tilted picture that opens a page leaves its raised corner as a
  sliver at the foot of the page before. The preview shows the piece on its own page, so
  nothing looked wrong until the PDF. With the **Page margins** layer on, each place a box
  crosses the line is outlined in red, the legend lists the pages, and the count on the print
  overlays button includes them. The 244-page Dimm City Field Guide has twelve. The PDF itself
  is unchanged; the styling guide says how a component avoids it.

### Changed

- **A PDF/X file states its version as XMP, and every PDF names the Gutterpress version that
  made it.** A PDF/X build now carries an XMP metadata packet that names PDF/X-1a:2001 (or
  PDF/X-3:2002), as Adobe's applications write one, beside the same entries in the document
  information. DriveThruRPG's uploader warns that a Gutterpress contents file "is not in PDF
  X/1-a format"; whether the packet clears that warning is not confirmed yet. The `Creator`
  of a PDF and a PDF/X is now `Gutterpress` and its version, such as `Gutterpress 0.11.31`
  (it was `gutterpress`). The `Producer` is unchanged: the browser or Ghostscript version
  that wrote the file.

- **Privacy policy corrected.** It said the desktop app encrypts your Google
  Drive sign-in with your operating system's credential vault. Since the app and
  the terminal began sharing one account store (ADR 0012), that sign-in is kept
  in a private file readable only by your user account, not encrypted at rest.
  The policy now says so.

- The npm package's `homepage` is now the Gutterpress product page,
  https://dimm.city/tools/gutterpress, and both READMEs link to it and to
  Dimm City RPG.

- **Desktop: clicking the save status always opens its panel, and never sends or gets by
  itself.** "Not online yet", "New changes online" and "Changes here and online" used to
  send or get the moment you clicked them, as did "Unsaved changes", "passages to decide",
  "Sign in to send" and "Saving is paused". Now every state opens the same small panel,
  and its button is what changes: **Send now**, **Get the changes**, **Get theirs, then
  send**, **Save now**, **Choose which to keep**, **Sign in**, **Open Drafts**.
- **Gutterpress now requires Chrome (or Chromium, Edge) 152 or later** (was 148). An
  older browser is refused with a message saying which version is needed. 152 is the
  first Chromium that prints an image referenced only from an `@page` rule (#152), so
  the build no longer has to work around it. The desktop app ships its own Chromium
  (156), so this only affects the command line.
- **Desktop: Electron 45** (was 42), with Chromium 156 and Node 24.23. Electron 42 is out of
  Electron's support window (it supports 43–45), and its V8 (14.8) sometimes threw away the
  result of a debugger call while the app collected garbage. That made the desktop tests'
  calls into the app fail at random, reported by Playwright as "Execution context was
  destroyed": 74–380 of 10,000 calls on Electron 42, none on 44 or 45.
- **Desktop: file dialogs open where the last one was used.** Since Electron 43 a dialog
  with no starting folder opens in Downloads. The app now remembers the folder of the last
  file or folder picked, and opens the next dialog there (Open book, Insert image, Add
  images, Choose the PDF, Save PDF).
- **Desktop: accounts saved by older versions are read with Electron's asynchronous
  keychain call** (`safeStorage.decryptStringAsync`); the synchronous one is deprecated in
  Electron 45 and removed in 46.

- **The engine's minimum Chromium is checked everywhere it must hold.** A test runs the
  desktop's bundled Electron against it, Docker CI checks the image's Chromium, and
  `docs/engine/ENGINE.md` is the one document that states the number, held to the
  constant by a test. Changing the minimum is one constant and one line.

### Fixed

- **The preview shows the blank page that two page breaks in a row make.** An `@page-break`
  in front of a block that already starts its own page (or two `@page-break`s together)
  leaves a blank page in the PDF. The preview dropped it when that block had no top margin,
  so its page count was lower than the PDF's: one such break in a 245-page book, plus the
  blank a later left-page opener then needed, showed as 244 pages in the preview and 248 in
  the padded PDF. The preview now shows the blank page; the PDF is unchanged. To get rid of
  the page, delete the extra `@page-break`.

- **A PDF exported as spreads no longer passes the page-size check.** `pdf.print.page-size`
  checked only the first page. It now also reports later pages that are twice the expected
  width at the same height, names the page they start on, and asks whether the PDF was
  exported as spreads: DriveThru's Affinity "All Spreads" error (#565). A later page of any
  other size, such as a named page with its own `size`, still passes.
- **A PDF/X-3:2002 file passes the DriveThru checks.** DriveThru accepts PDF/X-1a:2001 or
  PDF/X-3:2002, but `pdf.print.pdfx-metadata` required whichever version the book's
  `pdfx.flavor` names, so an X-3 file from another tool failed under the default `x1a`. A
  file is now judged by the version it declares, if it is one of those two; any other
  version, the 2003 revisions included, is reported (#566).

- **The "You're connected" page after Google Drive sign-in shows its dash
  correctly** instead of `â€”`, and now wears Dimm City colors.

- **Page backgrounds set on a named page print again.** 0.11.31-beta.1 to beta.6 stopped
  preloading stylesheet images, on the reading that Chromium 152 no longer needs it. It
  does still need it for a named page (`@page wall { background: url(...) }` with
  `page: wall`): those pages printed their background colour alone, which blanked the
  walls on 200 of the Dimm City Field Guide's 244 pages. The preload is back.

- **Linux: a book folder with very many files no longer uses gigabytes of memory.** The
  desktop app and `gutterpress preview` each kept a watch on every file in the folder. A
  folder with 300,000 files took the app past 2 GB and used up the system's limit on
  watches. They now watch the folders and not the files in them: the same folder takes
  about 350 MB at most, with about 3,000 watches. `.git`, `dist` and `node_modules` were
  already left out. macOS and Windows are unchanged.

- **Desktop: the status panel's button looks like the app's other buttons.** It had the
  primary colour without the shared button shape (`app-btn`), so it showed the browser's
  square, bevelled border. Its quiet button uses the shared outline style too.
- **Desktop: a draft is no longer told the Main draft has changes when there is nothing to
  bring in.** The count was every version the Main draft had that the draft did not, so a
  draft merged into the Main draft (a pull request's merge version) was told "1 change"
  with nothing new in it. Merge versions are no longer counted, and when bringing the Main
  draft in would change none of the draft's files, nothing is shown. The status bar and
  the Online tab count the same way.

- **Desktop: no Send now when there is nothing to send.** "Your book is safe online" and
  the status bar's "Sent" panel no longer offer **Send now**; it appears when files or
  versions are waiting to go. The **Send changes automatically** switch moved to the right
  of the Online tab's card, under the button.

### Removed

- **The `@page` background workaround.** Builds no longer add a `<link rel="preload">` for
  every stylesheet image, and the `engine.page-background.unreferenced` warning ("Page
  background image not printed") is gone: on Chromium 152 and later an `@page` background
  or margin-box image prints with nothing else referencing it. Re-measured on Chrome 158.
  An end-to-end test still checks the pixels of an `@page` background in a built PDF.

## [0.11.30] - 2026-12-06

### Added

- The status bar shows the open draft's name. Click it to find and switch
  drafts or create a new one, using the same safe actions as Book setup.
  Pending editor changes are handled before the draft changes, and errors
  leave the current draft in place. Keyboard navigation and narrow windows
  are supported.

- Problems has a Run print checks button with progress, Stop and inline
  results, including for books with no publishing destinations. It checks
  the current files without changing publishing settings or sending anything.
- Accounts opens directly from its icon between Settings and Help in the
  status bar.
- **Raw HTML is reported.** Each HTML tag written into the markdown is a warning on its
  line (code `raw_html`), from the markdown check: Gutterpress cannot check HTML, and a tag
  left open styles everything after it. Comments, code, entities and HTML a plugin adds
  are not reported. This replaces the same warning inside the gp-dimm-city plugin.
- **Skip a line or a section of markdown in the Problems list.**
  `<!-- gp-check-disable-next-line [ids] -->` now works for every check, not only
  heading order and characters, and names a finding by its check id or its code; with no
  id it skips every check. `<!-- gp-check-disable [ids] -->` ...
  `<!-- gp-check-enable -->` skips every line between them, so a table can be skipped
  whole. Directives are read from the parsed markdown, so one in a code block is an
  example, not a directive. A build that validates first (the default) leaves skipped
  findings out of its log too.
- **`checks:` sets the level of a finding code** (`raw_html: off`), over its check's level.
- **Full sizes for images: `.gp-full-width`, `.gp-full-height` and `.gp-full` (both).** They
  are sizes, so they combine with any position. On a pin they fill the pin box and use the
  edges they span: `{.gp-pin .gp-bottom .gp-full-width .gp-flush}` runs across the whole
  foot of the sheet, paper edge to paper edge, and without `.gp-flush` across the safe area.
  A full pin whose proportions do not fit its box is cropped to fit, never spilled onto the
  next sheet. In the desktop app they are image sizes, next to 10%–90%.
- Clicking a problem's marker in the editor opens a popup with the problem's description and,
  on a markdown line where a comment above changes nothing, **Skip this check on this line**,
  which adds `<!-- gp-check-disable-next-line <code> -->` above it for just that kind of
  finding. The popup sits above the line, and hovering a marked line shows its tooltip a line
  clear of it, so neither covers the text after the problem.
- The window title shows the app's version (`Field Guide — Gutterpress v0.11.30`).

### Changed

- **Book setup → Online answers, by file: is my work safe online, what isn't, and did someone
  else change the book?** The top card says it in one sentence ("Your book is safe online", "2
  files changed on this computer aren't online yet", "1 file changed online by Grace isn't here
  yet", or, with both, "Your changes and the online copy are out of step"), with **Get latest** and
  **Send now**. Under it, **On this computer · will be sent** and **Online · will come in** list
  each file with what changed ("4 paragraphs changed", "replaced", NEW), online with who, when and
  the version's own note; a file changed in both places is flagged. Click a file to see it line by
  line, **Online now** beside **On this computer**, before you send or get. **Drafts**, **Saved
  versions** and **Something wrong with the online copy?** are three cards at the bottom; the
  tab's Save a version moved to the status bar only. The line under the status reads "Kept on
  GitHub as dc-op-manual · checked just now".
- **One verb for the online copy: send.** **Back up now** is **Send now**, the status reads
  **Sent 3 minutes ago**, counts are versions ("3 versions not online yet"), and getting is
  **Get latest** everywhere. Version history says "automatic versions" and **Not online yet**; a draft
  with newer work here reads "Online, newer work on this computer". The UX contract, Help and the
  desktop guide say the same.

- **The status bar has one control for the online copy.** The separate _Send now_, _Get
  changes_ and _Update_ button beside the status is gone: when something is waiting, the
  status says so, and clicking it does it (_Not online yet_ sends, _New changes online_ gets
  them, _Changes here and online_ does both).
- **The skip comments are `gp-check-…`.** `gutterpress-disable-next-line` is now
  `gp-check-disable-next-line`, in a stylesheet (`/* … */`) as in markdown; the old spelling
  no longer does anything.
- **Bun 1.4.5 or later** is needed to develop and build Gutterpress (CONTRIBUTING, CI).
  tar 8's gzip codec uses the web-stream controller's `signal`, which Bun 1.3 lacks.
- **The engine bundles are generated, not committed.** `gutterpress-viewer.js` and
  `gutterpress-agent.js` are built from `packages/cli/src/engine` on `bun install`, before a
  build, a typecheck and every test run, and only when an engine source changed. Nothing
  committed can go stale, and the byte-compare freshness test is gone.
- **Breaking: `.gp-full` is now the full width _and_ height** (the image fills the area,
  cropped to fill). It used to mean the full width only: rename those uses to
  `.gp-full-width`, which renders exactly as `.gp-full` did in the text flow.

### Fixed

- **A running header or cross-reference no longer names a page early.** For an element without
  its own `id` that starts a page after a natural break (a heading feeding `string-set`, for
  example), Gutterpress measured the page before when the line spacing was tight, so the header
  showed it one page early.

- The Update control is hidden while Sending is shown, including sends
  started by the host. Other status wording and behavior are unchanged.
- The live Problems list now includes image and font checks, including large
  image files, and keeps target labels. Image and font findings show the file
  in its folder. Print-check findings join the same list without duplicate rows.
- The status bar now shows one status message instead of repeating the local
  save status beside the online status. Save context remains in its tooltip
  and panel; unsaved work and failures still take priority.
- Removed the remaining size cap on npm extension metadata. Large registry
  responses now install through the normal CLI and desktop paths without a
  download-limit override. Package and combined downloads remain uncapped;
  registry integrity verification and archive-extraction checks are unchanged.
- The editor and side panel no longer slide up under the toolbar, leaving a gap above the
  status bar. Moving focus or scrolling to a hidden element (a screen-reader label, a row)
  scrolled the app's frame, which now cannot scroll.
- A problem you fix or skip loses its marker when you save. Print checks kept their own copy
  of the source findings until the next print check; the live checks already report them.
- A margin box that prints nothing (`content: ""`, `none` or `normal`) on an edge a pinned
  image frees no longer warns that its content "could not be re-homed". It has nothing to
  print, there or natively; a folio or running head on that edge is re-homed as before.

### Security

- The CLI's npm extension installer uses tar 8, which fixes the tar 7 advisories (no tar 7
  release is patched). Every archive-extraction check is unchanged.
- cross-spawn 7.1.2 (critical), ws 8.23.1, glob 14.0.7 and minimatch 11.0.10. The advisories
  left have no patched release that their dependents accept (tar 7 in electron-builder and
  node-gyp, minimatch 9/10 and glob 13 via electron-builder and htmlhint); each is a
  documented exception in `security-audit.yml`.


## [0.11.29] - 2026-11-16

### Fixed

- **Sending versions online after they were combined with the online copy's.** Sending
  re-uploaded every version of every file the book had ever had (945 MB for a two-line
  edit in a large book), and failed. Gutterpress now does the send itself instead of
  through isomorphic-git's `push`, and sends only what the online copy lacks (7 KB for
  that edit). This covers renaming and removing revisions online too.
- **A failed send leaves a record.** A send from the toolbar now writes the book's sync log
  (Logs tab), as automatic backups always did. When the app log reaches its size limit it
  now keeps its newest half instead of starting empty.

## [0.11.28] - 2026-11-16

### Added

- **A smaller PDF for screens.** itch.io, DriveThruRPG digital, Shopify, Google Drive and a
  folder can now be sent a **Smaller PDF for screens** (`format: pdf-screen`): the book's
  PDF with each picture kept at 200 ppi of the size it is printed at, colour pictures as
  JPEG. It comes from the same render, so text, links, bookmarks and tags are unchanged.
  A book with full-page art goes from hundreds of MB to tens. The print files are not
  touched.

### Changed

- **A publish target now says which file it gets** (ADR 0012, first part). DriveThruRPG is two
  targets: `drivethrurpg-print`, which is sent the print-ready PDF/X, and
  `drivethrurpg-digital`, which is sent the PDF and is held to the same digital rules as
  itch.io. `gutterpress publish --provider drivethrurpg` used to send the plain PDF; it now
  means `drivethrurpg-print` and sends `<slug>-pdfx.pdf`. `kdp` and `shopify` can be sent the
  PDF/X as well as the PDF, and `gdrive` and `local` the PDF, the PDF/X or the website, by
  setting `publish.<id>.format`.
- **`publish:` in the manifest is the list of a book's targets.** A target is on because it is
  there; one with nothing to set is just its name. Older books keep working unchanged: a
  manifest with a `targets:` list or `enabled:` ticks is read with its old meaning, and the
  names `dtrpg` and `drivethrurpg` both mean `drivethrurpg-print`, including for
  `validate --target` and `new --targets`. Check results for that target are now labelled
  `[drivethrurpg-print]`. **Check once after upgrading:** an older book with neither (its
  `publish:` entries have settings but no `enabled:`) is read the new way, so every entry is a
  target and the preset's own targets are not added. Open **Publish → Targets** to confirm the
  list.
- **One place for your accounts, shared by the app and the terminal** (ADR 0012). Saved
  accounts and your own publishing choices for each book (which account it uses, an output
  folder outside the book, your own Drive folder) now live in the Gutterpress folder
  (`~/.config/gutterpress`, `%APPDATA%\gutterpress`), so an account connected in the app works
  for `gutterpress publish` and the other way round, and `gutterpress publish` now uses your
  choices for the book. The app moves the accounts it kept in its own folder there the first
  time it needs them, keeping the old file beside as `credentials.json.moved`; an account the
  OS keychain can no longer read needs signing in again. Accounts are no longer encrypted by
  the OS keychain: the file is readable only by your user account, as the terminal's always
  was. The one-time notice about a missing Linux keyring is gone.
- **`gutterpress publish` makes, checks and sends the book in one run** (ADR 0012). With no
  targets named it publishes every target under `publish:`; name some to send only those
  (`gutterpress publish itch gdrive`). It builds the files itself, once each (the PDF and the
  PDF/X come from one render), checks each against its target's own rules (the plain PDF is
  not held to the checks only a PDF/X can pass, even on a `dtrpg` book), and holds back
  only a target whose file breaks them; `--send-anyway` sends it, `--skip-checks` runs no
  checks, and `--dry-run` now makes and checks the files without sending. `--connect itch`
  and `--disconnect itch` take the target by name (`--provider` still works). **`--file` is
  removed**: publish no longer sends a file built earlier, so a book published from CI needs
  the same tools as `gutterpress build`. `--json` prints the run's result (each target's
  status, file and findings) and keeps log lines on stderr. The website is made in a folder
  of its own (`dist/<slug>-website/`), so the book's PDFs, upload packages and build record
  are never published with it; a later build keeps the upload packages; and a PDF/X that
  cannot be made (no Ghostscript) fails only the targets that take it.
- **Desktop: one Publish view over the same run** (ADR 0012). It has three steps: **Targets**
  (each target with the file it gets, or a choice of file), **Set up** (accounts and
  settings) and **Publish** (progress for each file, then a result for each target).
  **Check the files before sending (recommended)** is on by default; **Check only** makes and
  checks the files without sending. A target whose file breaks its rules is **Held back**
  alone, with **Send anyway**; a failed one has **Try again** and **Show details**. A
  warning from sending shows under its target, and adding or removing a target leaves the
  book's others as written, even an extension's that is not downloaded yet.
- **A book's targets are chosen in one place, Publish → Targets.** Book settings no longer
  lists them, and the new-book wizard no longer asks: a new book starts with its template's
  targets, else its preset's (`dtrpg` starts with DriveThruRPG print), written under
  `publish:`. `gutterpress new --targets` still chooses them at creation.
- **An extension's publish target goes through the same run** as a built-in one: its file is
  made, checked and sent with the others, and it appears in the app and `gutterpress publish
  --list` without other changes.
- **Desktop: the quick PDF (Ctrl+Shift+E) is the PDF `gutterpress build` makes.** It checks the
  book's source first, as before, and no longer checks the saved PDF: Publish checks each
  target's file against that target's rules. A problem to fix in the source stops it with
  **The book has problems to fix before the PDF can be made.**
- **Desktop: connecting Shopify from Accounts asks for the store domain** the key is checked
  against, without a book open. The domain is not saved with the account; each book keeps its
  own in its Publish settings.

### Fixed

- **A book with pictures and left/right page breaks builds much faster.** To place a chapter
  on a right-hand page, Gutterpress prints the book first to learn where each page falls, and
  Chromium spends seconds writing each large picture into every print. Those extra prints now
  leave the pictures out, so a picture is written only into the PDF you get. The PDF is
  unchanged.
- **A book padded to its print signature is printed once, not twice.** Gutterpress lays a
  book out first so the first print can be the PDF you get. It counted the blank pages that
  pad the book to its signature (DriveThruRPG pads to a multiple of 4) only on that side,
  so for any book that needed padding the guess never matched and the whole book was
  printed again. The preview/print parity check now fails if a guess stops matching.
- **Cancel now really stops a PDF export or a publish.** Cancel used to only hide the progress
  while the hidden pages kept laying out and Ghostscript and uploads kept running, and you could
  not start another export until the cancelled one finished. Cancel now stops the work within
  seconds, closes the hidden pages and frees you to export again at once; for a publish it also
  stops the Google Drive upload and the itch.io and Azure uploaders that are running. Closing
  the window during an export now stops it too, so the app quits at once instead of finishing the
  export first.
- **A build no longer copies every image at once.** Copying a book's images into the build folder
  now runs at most 8 copies at a time, and uses an instant copy on filesystems that support it, so
  a book with a lot of art puts far less load on a slow or spinning disk.
- **The preview no longer reads every asset to check whether it changed.** It now uses the file's
  size and modified times, so reloading a book with large images is lighter, and a changed file
  still always reloads.
- **Checking for unsaved changes no longer reads your whole book.** Every automatic version,
  Save version and backup check used to read and re-hash every tracked file, including all your
  art, even when nothing had changed. A file is now read again only when its saved details no
  longer match, or when it was edited right around the moment the version history was last
  written, which is where a same-length edit could otherwise be missed. In our test book a
  check no longer rereads the whole book (150 MB before, under 1 MB now).
- **The image-resolution check now checks art that appears on more than one page.** A logo,
  ornament or background used on several pages was only checked on the first page and skipped
  everywhere else, after a two-second wait for each skipped image, so a low-resolution image
  could pass. Every use is now checked, so you may see new low-resolution warnings for repeated
  art. The check also reads each image's size from the PDF and releases each page once it has
  been read, so a book full of large images uses much less memory to check.
- **The colour-space and transparency checks work on very large PDFs.** They read the whole PDF
  into one block of memory, which fails on a file over about 540 MB, and then treated the
  failure as "nothing found". They now read the file in pieces, and a PDF they cannot read is
  reported as a warning instead of passing.
- **Builds copy and parse the PDF fewer times.** The `Creator` is now written when the PDF is
  made instead of in a separate load-and-save, which saves that pass in every PDF and PDF/X
  build. A PDF/X build also shares one parse between its transparency and gradient checks and
  lets go of the raw PDF before Ghostscript runs. The finished files are unchanged.
- **Publishing a website to Google Drive no longer loads the whole site into memory.** The zip is
  now written to disk file by file as it is built, so a few hundred MB of images no longer needs
  several times that in RAM (a 300 MB site went from about 1 GB to about 80 MB at peak).
- **Google Drive uploads cope better with slow connections.** Files are sent in 2 MiB pieces
  instead of 8 MiB, so each piece fits its time limit at much lower speeds, and a long wait
  requested by Google is capped at one minute.
- **Stopping a build with Ctrl-C no longer leaves a mess behind.** `gutterpress build` used to
  die with Chromium still running and its work folder (`dist/.<book>-build-…`) and browser profile
  left on disk, a few hundred MB each time. It now closes the browser, removes both and exits
  with 130 (Ctrl-C) or 143 (SIGTERM).
- **A PDF build gives back Chromium's memory as soon as the PDF is made.** The browser used to
  stay open through the whole PDF/X conversion and the checks after it, which on a long book is
  minutes of memory nothing needed.
- **The PDF/X conversion shows its progress and cannot hang forever.** It prints the page it
  has reached every ten seconds or so, and is stopped if Ghostscript goes ten minutes without
  printing anything, however long the book. Each step of the colour check that measures ink
  coverage (32 pages at a time) is also stopped after ten minutes. The output it keeps is
  capped, so a very long conversion no longer grows without bound, and what Ghostscript and
  qpdf report on a successful step still shows in the log.
- **A build whose Chromium dies now stops instead of hanging.** If Chromium ran out of memory and
  was killed, or the page that lays out your book crashed (while loading, laying out, printing or
  starting up), a PDF build in the terminal or an export in the app used to wait forever, quit
  with no PDF and no message, or fail with a bare "Printing failed". It now stops within seconds,
  says what happened (Chromium closed, or the page's renderer crashed; it may have run out of
  memory), and cleans up.
- **An image from the web in your Markdown is now an error before the build starts.** That
  covers `![](https://...)` and a raw `<img src="https://...">`. An image that never answered
  used to leave the build waiting for ever; save the image in your book instead. As a safety
  net, a page that has not finished loading after five minutes now fails and names what it is
  still waiting for.
- **A build that stops waiting for fonts or an extension now tells you.** After 15 seconds the
  build goes on without them; it now reports that as a warning instead of staying silent.
- `gutterpress doctor` waits 10 seconds, not 2, for a tool to report its version, so a slow cold
  start is no longer shown as broken. Chromium's error output is no longer kept without limit
  during a long build.
- **Opening a book on Linux no longer watches every file in `.git`, `dist` and `node_modules`.**
  The desktop app's folder watcher put one watch on each of those files, which took thousands
  of watches on a book with history, froze the app for a moment while it set them up, and could
  use up the system's watch limit. It now skips those folders, and if the watch limit is
  reached anyway the app keeps running instead of crashing.
- **The Media panel no longer freezes the desktop app on large images.** Thumbnails were made
  inside the app's main process, one full-size image at a time. The panel now makes them in the
  window instead, a few at a time and only for the tiles in view, keeping just the small
  picture so a book with hundreds of plates stays light. A picture the app cannot read (such
  as a TIFF) shows the placeholder, and an edited image refreshes.
- **A crashed desktop window now reloads itself.** If the window ran out of memory or crashed,
  it stayed blank until you restarted the app. It now reloads; text you had not saved is
  offered back when you reopen the book. If it crashes again right after reloading, the app
  tells you instead of looping.
- **A book with a `.htmlhintrc` builds again after its first build.** The HTML check reads the
  last build's `book.html`, and Gutterpress wrote its own page-size tag there with single quotes,
  so a rule asking for double quotes (as in the `with-validation` example) stopped every rebuild
  over markup the author never wrote. The tag is now double-quoted.
- **Desktop: a failed PDF export did not say why.** The reason the build gave was dropped on
  the way to the screen, so most failures read "PDF export failed. Open Help (?) > System
  tools to check for issues." The Publish view now shows the build's own reason and keeps it
  there until you try again, with **Show details** for the rest; the quick export
  (Ctrl+Shift+E) shows it in a message that stays instead of leaving after five seconds.
- **Desktop: the app log recorded almost nothing.** It held the app's start and close and
  update failures only, so a failed build left nothing to look at. It now records each build
  (when it started, how long it took, and the whole error with where it happened if it
  failed), publishing that failed, an unexpected failure in any of the app's own requests,
  errors in the window, and errors the app itself did not catch. Sign-in details in web
  addresses are left out.

## [0.11.27] - 2026-11-14

### Fixed

- **The preview re-read every stylesheet image on every edit.** Each `url()` in a look's CSS
  had its file read whole and hashed on every render, once per mention. A look that names a
  page background on each of its named pages multiplied that: a book whose look carries 110 MB
  of textures read and hashed 2.5 GB each time the preview refreshed, about three seconds per
  edit. An image is now hashed once and again only when its file changes; the same render
  takes a quarter of a second.
- **The preview recalculated the whole book's styles once per run of pages.** While building
  and drawing each run of same-named pages, the preview read a computed style straight after
  changing the page, which forces the browser to recalculate first. A stylesheet with a rule
  such as `:is(.a, .b) > .label + *` makes every such recalculation cover the whole document,
  so a book with 60 runs of named pages recalculated its 14,000 elements about 90 times on
  each load: 8 of 12 seconds. The preview now takes those readings once, before it changes
  anything; the same book loads in under 5 seconds, laid out exactly as before.

## [0.11.26] - 2026-11-14

### Changed

- **A `.gp-bleed` image fills its whole sheet, bleed included.** It used to reach only the side
  edges: the page's top and bottom margins stayed, a tall image split onto a second page, and
  the running head and folio moved onto the trim line. It now sits on the same zero-margin page
  as `@page full-bleed`, covers the sheet (cropped to fill when the art is not the sheet's shape)
  and has no running head or folio. `.gp-flush` is still for pinned art only.

### Fixed

- **The preview put a `.gp-bleed` image on the page around it.** Inside a block on a named page
  (`@page wall-4`, say), the preview kept the image on that page, inset by its margins, while
  print gave it a page of its own. The preview now breaks out of a named page wherever print
  does, and takes an element's page from the cascade, as print does, rather than from the
  first `page:` rule its selector matches.
- **The print-resolution warning measured cropped art by its box.** An image scaled to cover its
  box (`object-fit: cover`, as a `.gp-bleed` plate is) is reported at the resolution it actually
  prints at.
- **The preview placed a page background from the sheet's corner; print places it from the
  text area's.** An `@page` background paints the whole sheet in both, but print measures its
  position from the corner inside the page margins. The preview measured from the sheet's
  edge, so a texture that ran straight across a spread in the PDF jumped at the spine on
  screen, by the page margins. The preview now positions page and document backgrounds the way
  print does, and resolves `--gp-content-h` in them to the same value.

## [0.11.25] - 2026-11-13

### Added

- **Desktop: a draft shows the Main draft's new work, and brings it in when you ask (#524).**
  On any draft other than the Main draft, the Online tab says when the Main draft has work
  this draft doesn't ("The Main draft has 4 changes this draft doesn't have yet.", with who
  made them and when). It is checked as often as the draft's own online copy, and new work
  raises a prompt the way new online changes do on the Main draft. **Bring them in**
  combines it into the draft the same way backing up combines changes, so a passage changed
  in both becomes two takes. Nothing comes in until you ask, and nothing is sent until the
  next backup.

### Changed

- **No size caps on an npm plugin.** Installing a plugin no longer refuses a
  package over 50 MB, a file over 50 MB, more than 250 MB of downloads or more
  than 512 MB unpacked. A plugin that ships print-resolution art (full-page wall
  tiles at 300 DPI) is legitimately large, and its size is its author's call.
  The 15 MB cap on registry metadata, the file and package counts, the
  dependency depth, integrity checks and path safety checks are unchanged.

- **Desktop: the Online tab says at a glance whether your work is safe.** The top card now
  states it ("7 versions aren't online yet · 2 new from Grace", or "Everything is online"),
  says where the book is kept and when it was last checked, and holds the **Send changes
  automatically** switch and one **Back up now** button, with **Get latest** beside it when
  there is something to get. **Waiting** lists what is going up and coming down, with real
  file names; click a row to see that version in Version history. **Saved versions** sums up
  today's automatic versions and shows your named ones, beside **Drafts**, which now says
  when each draft was last saved. A draft switch that didn't finish, or copies kept after a
  repair, now show as a banner at the top of the tab.
- **Desktop: Version history shows exactly what a version changed in a file.** Opening a
  changed file now compares it with the version before, so it matches the "3 paragraphs
  changed" on the card; **Compared with your book now** shows the version beside the book
  as it is today. Changed words are marked inside each line, unchanged text is folded
  away, and "Change 2 of 5" with previous/next (Alt+↑ / Alt+↓) steps through the changes.
  Choose **Inline** or **Side by side**; the editor's colours and line numbers are kept.
- **Desktop: Version history and the Online tab are fast on books with many pictures.**
  Reads of a book's history now share what was already loaded from it for up to a
  minute, and each version's changed files are worked out once. On a 300-version book
  with a 234 MB history, Version history lists in about 0.04 s (was 1.5 s), switching
  versions takes milliseconds (was up to 1 s) and opening a file comparison about
  0.07 s (was 2.7 s). The Online tab reads the history and the unsaved changes once
  instead of two or three times, Version history reuses the tab's online check, and
  the tab shows the newest versions in about 2 s (was 5.5 s).
- **Desktop: Version history opens on your newest version, already showing what changed.**
  Automatic saves are grouped into editing sessions that name the files you worked on,
  and the versions you saved stand out with a star. Find a version by its note or by a
  file ("ch07"), or show only Named or Not online yet. A version's changed files are
  chips you can switch between (←/→); ↑/↓ move through the list. Versions from someone
  else that aren't on this computer yet are one line with **Get them**. **Restore the
  whole book to this version…** now says what it restores, and asks without moving the
  page. In a narrow window the list becomes a drawer.

### Removed

- **Editing text in the preview.** Double-clicking a block, and the right-click
  menu's "Edit this block", no longer turn the block into a text box; a
  double-click selects a word again. The menu's Bold, Italic, Strikethrough,
  Inline code and Make link items for selected text are gone too — a selection
  offers Copy and Go to source. Text is written in the editor pane. The rest of
  the right-click menu (image properties, links, markers, block properties,
  page breaks) is unchanged.

## [0.11.24] - 2026-11-07

### Added

- **A bottom pin in an `@page` block longer than one sheet now sits at the foot of its
  last sheet.** The page root gets a min-height of whole sheets (less the existing 1px
  cushion, so no sheet is added) in both the PDF and the preview, instead of the pin
  landing under the last line of text. The `engine.pin.page-span` build warning now fires
  only for a bottom pin that is not the last thing in its block, because it moves to the
  last sheet rather than staying where it was written (#519).

- **Desktop: the status bar says when saving is paused by an unfinished revision
  switch.** An amber "Saved here · Saving is paused — see Drafts" opens Book setup →
  Backup & history, and clears once the switch is put back or kept as it is (#516).

- **Desktop: host follow-ups for the backup status.** A finished backup no
  longer walks the whole book to count unsent versions, and a status read never
  repairs a half-done switch. Setting up a backup keeps each call's progress
  until its own call ends, and the repository list is refreshed even if sending
  the book failed. `remote/default-clone-parent` reports where "Open from online"
  should put a book (the documents folder plus Gutterpress) without creating it.
  The switch messages now say "Book setup → Backup & history → Drafts".

- **Desktop: the backup status is known the moment a book opens.** The status
  comes from what this computer already knows (no network) and the last
  answer is kept between launches, so the bar says "Backed up" or "Not backed
  up yet" within about a third of a second instead of after 4 to 5 seconds
  (the status payload gains `source`, `ahead`, `behind` and `decide`). The first
  online check now starts about a second after opening, not four.
- **Desktop: one online check serves the revision list and the online
  versions**, and one made in the last 20 seconds is reused (`list-revisions`
  returns `checkedAt`; both routes take `maxAgeMs`, `0` forces a real check),
  so opening Version history after the revisions card costs no second round
  trip. A backup or a change to the online revisions starts the next check
  fresh.
- **Desktop: "can't find the online copy" is no longer reported as a sign-in
  problem.** A 404 from the online copy now gives a `not-found` outcome and
  says so ("Gutterpress can't find this online copy. It may have been renamed
  or deleted, or your account may not have access to it."), instead of asking
  for the sign-in again. On GitHub it says "Gutterpress can't find this online
  copy on GitHub…" and the status carries `reason: "not-found"`, `host: "github"`
  and `canSignIn`. A status worked out from what this computer knows also counts
  work edited outside the app as not backed up yet.
- **Desktop: a repair preview** (`remote/repair-preview`) lists the revisions
  and counts the versions that exist only on this computer and would be set
  aside by "Repair the online copy".
- **Desktop: the repo picker can load a page at a time.** `list-repositories`
  accepts `page` and returns the first 100 at once with `hasMore`, from a short
  cache; the old call without `page` still returns everything.
- **Desktop: setting up a backup reports its step** (`set-up-backup-progress`:
  checking the account, creating or checking the online copy, sending the
  book) for the screen to show while the call runs.

- **`pdfx.blackText: k-only-neutral`.** Grey text at 24pt and under (channels
  within 0.04 of each other) also prints on the black plate alone, at about
  its tone; a coloured ink keeps its colour. `pdf.print.black-text` names it.

### Changed

- **The desktop app's Book setup "Backup & history" tab is now "Online".** It keeps the
  last lists on screen when reopened (no more blank flash), says "send" and "online" instead
  of "back up", and adds "On this computer, not online yet" / "Online, not on this computer
  yet" lists, each with a Send now / Get them now button.
- **The status bar says where the book stands, and its click fixes it.** One
  line in two clauses, "Saved here · Backed up 3 mins ago", with 17 states in a
  fixed order. It says "Checking online…" instead of a bare "Saved" until the
  online copy answers. "Unsaved changes" saves; two takes open the list to
  decide; a lost sign-in opens the sign-in; everything else opens a small
  popover with one sentence and one action. Tooltips now say what the state
  means. The time updates every minute; screen readers hear state changes, not
  the clock. One **Update** button replaces Get latest and Sync. Under 820px the
  line shortens to its online clause. A failed save names the reason.
- **Fewer, quieter notices.** A newer outcome toast replaces the last instead of
  stacking, "New changes are online" goes away once an update succeeds, a
  repair or a combining backup says it once, and "Reloaded from disk" no longer
  follows a backup or update.
- **Save a version… asks for an optional name** ("Sent to printer"), and says
  "Nothing new to save" without asking when nothing changed.
- **`pdf.print.bleed` is on for `dtrpg`.** It reads every page's boxes and asks
  for the bleed on the top, bottom and outside edge, not on both sides: between
  the TrimBox and the BleedBox, allowing the page-size tolerance, and a page
  with no TrimBox counts as short. The `dtrpg` publish target turns it on over
  a `book` preset.
- **The PDF/X build warns on a Ghostscript older than 10.03.0.** Before that
  release pdfwrite ignored the output profile and separated every colour
  through Ghostscript's default CMYK profile (Artifex bug 707350, fixed
  2023-11-30): Ubuntu 24.04's 10.02.1 gives `#000` at C72 M68 Y67 K88 = 295%
  (measured; Debian 12's 10.0.0 predates the fix), over DriveThruRPG's 240%,
  with CRPC1 still named as the OutputIntent; 10.05 and 10.06 honour it
  (measured). The build also logs
  the profile and warns on an output profile it does not know. CI runs on
  Ubuntu 26.04 and the Docker image on Debian 13, whose Ghostscript packages
  (10.06.0, 10.05) are new enough.

- **Book setup → Online copy is now Backup & history, and answers "is my work
  safe?" first.** A status card (version history off, not backed up yet,
  checking, safe, changes not backed up, new changes online, sign in again,
  can't reach, can't find) with its one button; History (the author's note is
  the version's title); Drafts (the old Revisions, shown as typed, the first
  one as "Main draft"); and the repair tools under "Something wrong with the
  online copy?", which opens by itself only after two backups in a row fail
  for a reason other than being offline. "Back up online…" is a three-step
  wizard, sign-in forms use plain words, Open from GitHub asks "Which draft?"
  only when there is more than one, and Go back to a version now says what
  it did. Repair names what it would set aside when the host can say.
- **The tab opens at once.** One shared snapshot per book is shown straight
  away and refreshed in the background only when over a minute old, the
  online check says "Checking the online copy…" and the card says how long
  ago it was checked, local actions (switch, rename, new draft) no longer go
  online again, Version history's first page is read as the tab opens, and
  the GitHub picker shows the last list at once.

### Fixed

- **A book part-way through a revision switch could still be built (#507).**
  When a repair could not put the book back, the files were a mix of two
  revisions and a build of them could make a PDF that looked fine. The `build`
  command, the desktop export and `preview --format pdf` now stop with a plain
  message (the desktop export tries the repair first; a command-line run never
  repairs, since it cannot lock out a running app). The HTML preview server is not guarded. Book setup →
  Backup & history → Drafts shows the unfinished switch even when the repair
  keeps failing, with "Put the book back" and "Keep the files as they are".
- **Copies kept before a switch repair piled up and could not be reached
  (#508).** Book setup → Backup & history → Drafts now lists them, with "Restore files from
  this copy" and "Discard". Restoring puts back only the files you changed
  (not the other revision's), saves them as a version, and settles any
  unfinished switch first. A copy whose files are not yet in a version is
  never removed on its own, and Discard asks again for it; copies already in
  a version are kept to the newest five and 30 days. They live only in the
  book's git folder: a backup sends the revision it names, never
  `refs/gutterpress/*`.
- **Autosave waits for you to stop typing.** It used to write 500 ms after the
  last keystroke, so a short pause mid-sentence saved the file and rebuilt the
  preview before the edit was finished. It now writes after 2 seconds with no
  typing, and at most 12 seconds into unbroken typing. Leaving the window
  or hiding it, switching files, Save (Ctrl/Cmd+S),
  closing, and building or exporting still save at once. The preview
  already folds saves that land during a rebuild into one follow-up rebuild.
- **A `--out` build rendered unstyled, wrong-size pages under a snap Chromium,
  with no warning (#501).** The staged `book.html`, stylesheets and fonts went
  to the OS temp dir, which a snap's private `/tmp` hides from the browser.
  The build now recognises a snap browser (by the path, its real path or
  Ubuntu's `chromium-browser` shim) and stages in that snap's own data folder,
  `~/snap/<name>/common/`, never in the book; if the scratch dir is still
  unreadable it warns that the pages will render unstyled. A build killed
  mid-way can leave a `gutterpress-build-*` folder there, outside the book.
  Flatpak browsers are not detected. The desktop app uses its own browser
  and is unaffected. `CHROMIUM_PATH` is now read when a browser is looked
  up, not once at start-up.
- **A revision switch the app dies in the middle of is put right.** Switching
  revisions (and restoring a version) now records what it is doing in
  `.git/gutterpress-switch.json` once your work is saved, and removes it when
  the move is done. If the app is killed part-way (an out-of-memory kill left a
  book half on one revision and half on another), the next time the book is
  opened, before the editor reads any file, the book is put back to the saved
  version and a message says so. Before that, a copy of the files as they
  stand is saved inside the book's git folder as
  `refs/gutterpress/before-repair-<time>` (not in the version history) and
  named in the message with how to recover it, so nothing written after the
  crash is lost. Only files the half-done move wrote are removed, and only folders it
  made; anything that may be yours is left and listed. A checkout that fails
  for any reason is undone the same way, an unreadable record is handled the
  same way (back to the saved version, nothing deleted), and an automatic
  version is never taken of a half-switched book. The editor is not locked
  while a switch runs. (#502)
- **`pdfx.transparency: preserve-text` flattened every transparent page whole
  for a book built with the CLI installed from npm.** `unpdf` resolved to 1.8
  or newer there (PDF.js 6), whose document proxy has no `destroy()`: the text
  inspection threw, the build warned "could not inspect this PDF's text" and
  rasterised the text with the artwork. Documents are now released through
  the loading task, which PDF.js 5 and 6 both have, and the lockfile tracks
  the `unpdf` the range resolves to (1.9.1), so the test suite runs what
  consumers install. (#499)
- **A PDF/X build's post-build validation said the manifest had no `preset`**
  when the CLI ran from outside the book folder without `--manifest`: the
  checks looked for a manifest in the working directory, found none, and
  validated an empty manifest's defaults. They validate the manifest the
  build loaded. (#496)
- **A PDF/X file named Chromium's user-agent string as its `/Creator`.**
  Ghostscript keeps the input's document information over the PDF/X
  definition file's, so the Creator the build meant to write never reached
  the file. The build stamps `gutterpress` on the PDF before converting, as
  it does for a plain PDF; `/Producer` stays Ghostscript's. (#497)
- **The ink-coverage check did not measure total ink coverage.** Ghostscript's
  `inkcov` device reports the share of the page each ink touches, not how much
  ink it lays down, so a page of 72% cyan read as 100% and a 400% patch on a
  tenth of a page read as 40%. Each page is now rendered to CMYK (72 DPI) and
  its heaviest spot is measured. A page Ghostscript does not render makes the
  file "not measured" instead of a shorter book, and a file with no
  OutputIntent is reported as not PDF/X instead of measured through the wrong
  profiles.
- **`maxTac` never limited a PDF/X build's ink.** The undercolour-removal step
  that was meant to had no effect under ICC conversion and is removed. The
  output profile sets the ink limit (CGATS21_CRPC1: about 240%); `maxTac` is
  the check's threshold.
- **The PDF/X OutputIntent named the wrong printing condition.** It names
  `CGATS21-2-CRPC1` for the shipped profile (x1a wrote `CGATS TR001`, SWOP's
  condition; x3 the file name), and `pdf.print.pdfx-markers` reports a missing
  identifier and, for a profile Gutterpress knows, one that does not match the
  embedded profile.
- **A title with an unbalanced parenthesis broke the PDF/X build**, and an
  accented title was read as the wrong characters: the PDF/X definition file
  wrote them into PostScript literals as they were. Its strings are now
  escaped, or written as UTF-16 when they are not ASCII, and the profile path
  likewise.
- **A `dtrpg` PDF declared the whole sheet as its trim.** Each page's TrimBox
  is the sheet less the bleed on the top, bottom and outside edge, mirrored on
  left and right pages; BleedBox is the sheet. A CSS `@page { bleed }` set as
  well pulls the trim in further instead of replacing it, and the crop marks
  follow the trim.
- **`--icc` is not required for `--format pdfx`**: the help no longer says so.
- **Pre-beta polish (#515).** Exporting while the book is part-way through
  switching drafts now says so, and points to Book setup → Backup & history →
  Drafts, instead of "PDF export failed"; this holds in the desktop app, where
  the error reaches the window as plain text. A saved sign-in the online copy
  rejects is reported as signed out, not "Offline", by the passive "is there
  anything new online" check and anything else that checks the online tip.
  Repair no longer fails when the current draft exists only on this computer:
  it downloads the online main draft, sets the draft's earlier history aside
  in the safety folder, keeps its current files, and backs them up online as
  that draft (main is left alone and you stay on the draft). A failed repair
  no longer leaves an empty safety folder, never removes anything else in
  that folder, and its message no longer names GitHub for other hosts or says
  to retry. A passage with two takes no longer adds five "unknown class"
  layout warnings to its error in the preview.

### Security

- **The dependency audit is clear except for three build-time packages (#494).**
  The CLI moves to `glob` 14 and `rimraf` 6.1.4 (GHSA-3g3m-2fjr-6pw4), and the
  lockfile holds `joi` 18.3.2 and `follow-redirects` 1.16.2 (GHSA-4528-x5fx-h6hg,
  GHSA-mrwp-f3q8-3g9p; reached only through the desktop's development-only
  `wait-on`). Still ignored in `security-audit.yml`, with the reason: `glob` 13
  in `htmlhint` 1.9.2 and `minimatch` 9/10 in `@typescript-eslint`,
  `electron-builder` and `@electron/universal` (GHSA-g3hv-75wg-m249), none of
  which has a release that takes the fix; `deepmerge` (low) has none either.
  The CLI calls glob only on the book's own folder, never with an `AbortSignal`,
  and minimatch patterns come from the author's own manifest.

## [0.11.23] - 2026-10-31

### Added

- **Math is a bundled feature (#425).** `gutterpress-math`, listed under
  `extensions:` or added under Setup → Extensions → Math, typesets
  `$…$` in a line and `$$…$$` on lines of their own with MathJax. Each formula is
  written as a drawing of its own glyphs, so a PDF needs no math font, no
  stylesheet and no font files in the project, and the preview paginates like
  the PDF. The `$` grammar is Pandoc's, so `$5 and $10` stays prose. A formula
  MathJax cannot typeset prints in red and is reported in Problems with its
  line and the reason (`math_error`). Nothing is downloaded: the feature ships
  inside Gutterpress like Callouts does.
- **An `academic` built-in look and a `paper` starter template.** The look is
  a journal article in the spirit of LaTeX's `article` class (serif, justified
  and hyphenated, ruled tables, notes and references set smaller), with the
  title block, abstract, figures, tables and references styled by the
  `@section` each sits in. `gutterpress new … --template paper` starts a paper
  with the look, math and superscripts already listed.
- **A `language` manifest field** (a BCP 47 tag such as `en`, `de-CH` or
  `pt-BR`; default `en`). It is the `lang` of the built HTML, which is what
  hyphenation follows (every book hyphenated as English before), and the
  quotation marks straight quotes print as follow it: „…“ in German, «…» in
  French, Spanish, Italian and Russian, and so on.
- **An example paper**, `examples/academic-paper`: a complete, genuine
  research article with numbered equations, a theorem and proof, a figure,
  tables, a listing, footnotes and linked references, from Markdown alone.
- **The page's own numbers, as `--gp-page-*` (#454).** A look or a book's
  stylesheet reads `--gp-page-width`, `--gp-page-height`, `--gp-page-bleed`,
  `--gp-page-safe`, `--gp-page-gutter`, `--gp-page-art-safe` and
  `--gp-page-margin-top`, `-bottom`, `-inside` and `-outside` (lengths in `pt`)
  instead of keeping a copy that stops following Book setup. They are the same in
  the preview and the PDF, and a named page has its own size and margins.
- **Google Drive: your own folder when the book's is out of reach (#452).** It
  is saved for you only and never changes the book's folder for the team;
  `gutterpress publish --folder-id` or `--folder` publishes elsewhere for one run.

### Changed

- **One flat manifest: `chapters` and `checks` (#443).** The chapter list is
  `chapters:` (was `source.files`). Every check and lint rule is set in one
  `checks:` map, id to `off`, `on`, `info`, `warn` or `error` (was
  `validate.checks`, `lint.rules`, and the on/off flags under
  `validate.assets` and `validate.pdf` such as `allowAlpha` and
  `requireBookmarks`). `validate`, `lint` and `ink` are no longer settings:
  the limits a check measures against come from the preset and the publish
  target unless a book sets one as an option in that check's `checks:` entry
  (#483), and the markdownlint, HTMLHint and CSS-ownership checks find their
  own config file (`.markdownlint.yaml`, `.htmlhintrc`,
  `.gutterpress/css-contract.yaml`) in the book's folder or the nearest folder
  above it, up to the repository root, so a repository's
  `../.markdownlint.jsonc` needs no setting. A manifest written for 0.11.22
  still builds in 0.11.23: the old spellings are read and named, with their
  new spelling, in one notice. Book setup rewrites `source.files` as
  `chapters` when it saves the chapter list, and the old thresholds as their
  checks' options. `page.tolerance` became the page-size check's `tolerance`
  option the same way.
- **Settings and Book setup, redesigned (#442).** Settings is one page with
  no tabs: How you use Gutterpress (Reader or Author), Appearance, Preview,
  Editor, Saving and Accounts. It opens in its own sheet from the status-bar
  gear, Ctrl+, or the start screen's new Settings button, and looks the same
  with or without a book open. Reader shows just the pages and Author adds
  Edit, Setup and Publish; creating a book switches to Author. The
  file-watcher and log-level options are gone.
  - **Accounts** is a page of its own. It opens from the start screen's
    Accounts button, Settings and Book setup → Backup, and is the one place
    for who you are and what Gutterpress signs in to, for every book:
    - your name and email (moved from Settings);
    - GitHub, with Test connection and Reconnect…;
    - other Git servers (GitLab, Gitea, Bitbucket, Azure Repos), each
      added, edited or removed;
    - publishing keys (itch.io, Azure, Shopify) and Google Drive, each
      added, edited or removed.

    A key is checked with its service before it is saved. Backup and Publish
    still connect in place.
  - **Book setup** has the tabs Book, Look, Extensions and Backup, with
    Advanced set apart:
    - **Book** holds the title, authors, page size, margins, the print
      checks and the chapters, listed by their titles, with the files left
      out grouped under "Not in the book".
    - **Look** chooses a look from a gallery, and adjusts six brand settings
      (fonts, text size, line spacing, text and accent colour) beside a live
      sample page.
    - **Extensions** is the book's ordered list of looks and extras. Built-in
      extras the book doesn't use (Callouts, Math…) are offered with what to
      type. Published ones are found with a search of npm (with **Find
      extensions** for the website's finder), or added by exact name, from a
      folder, a .zip or .css file, or a web address.
    - **Backup** says in one sentence where the book is kept and offers the
      one next step. GitHub and the book's own Git server connect right
      there, and the copy switcher moved here from Settings. Once the backup
      is set up, Test connection, Repair online backup and Start over from
      the online copy sit below it.
    - **Advanced** lists the book's stylesheets in load order (move, Open,
      Remove, or add another of the book's .css files), every design
      setting, and a button that opens `manifest.yaml`.
  - **Troubleshooting** is Logs, Diagnostics and Report a problem. Its Sync
    tab is gone, and its tools moved to Backup and Accounts. Diagnostics
    shows Check now and the update channel beside the version. The separate
    Updates section, the Lib version and the Logs tab's Open folder are gone.
- **Publishing: the team's settings live in the book, your account on your
  computer.** The Publish wizard saves where the book is published in its
  manifest, so everyone who opens it sees the same destinations ticked:
  - the destinations ticked;
  - the itch project, the Shopify store, the Azure environment and the
    DriveThruRPG product;
  - the Google Drive folder and the format.

  Each person only connects or picks their own account. The wizard uses the
  accounts saved on the Accounts page, and adds or replaces one with the same
  form. Which of your accounts a book uses stays on your computer, keyed to
  the book. Older books that recorded it in the manifest still publish, and
  the next change moves it out. Fixed: choosing an output folder wrote your
  computer's full path into the manifest. A folder inside the book is now
  saved relative to it (`dist`), and a folder outside it is kept on your
  computer only.
- **The mouse wheel scrolls the preview.** The wheel and trackpad move the
  preview as far as you turn them, like any page. The page-flip that took
  them over (#301) is gone: it cancelled the scroll, did nothing for the
  first stretch, jumped a whole page, and then ignored the rest of the
  gesture, so scrolling felt sticky and jumpy. The toolbar and the keys
  still turn a page at a time.
- **Text fields can be seen (#447).** Every text field, select and text area
  in the desktop app takes its look from one shared rule, and its edge now
  stands out at 3:1 or more against every background in both themes (it was
  about 1.3:1, so an empty Name or Email field was close to invisible).
- **`gutterpress new` no longer insists on `--preset`.** Every starter
  template carries a preset, so leaving the flag out keeps the template's;
  the flag overrides it. The help says `--kind look`, the word the rest of
  Gutterpress uses (`--kind theme` still works), and no longer calls a preset
  a "vendor preset".
- **Downloaded npm extensions live under `extensions/npm/`**, beside the
  looks and components a book imports, instead of `plugins/npm/`. New books
  ignore `extensions/npm/` in their `.gitignore`; a book vendored earlier
  keeps working from `plugins/npm/` until its next `ext add` or `ext update`,
  which moves that package to `extensions/npm/`, removes its old copies and
  the `plugins/` folder once it is empty, and replaces the `plugins/npm/` line
  in the book's `.gitignore` (the alphas left both behind).
- **The built-in looks are bundled extensions, listed by name.** `clean-book`,
  `zine`, `technical-doc` and `academic` join the bundled names: `gutterpress
  ext add academic` (or Add on the desktop's Looks & features tab) writes `- academic` to the
  manifest and copies nothing, the way `gutterpress-math` already worked. The
  look's stylesheet is compiled into Gutterpress and loads like a plugin's own
  CSS; a book styles over it from its own `styles:` sheets, which load after
  every extension.
  Several looks may be listed at once, later ones winning ties, as before.
- **Book setup shows one Looks & features list.** The Look and Features tabs
  are one **Looks & features** tab: every `extensions:` entry in order, looks
  and features side by side, each with a badge for what it carries (Look,
  Feature, Snippets, Components; a component library's CSS reads Styles, not
  Look), its switch, Move up and down, Remove, and an npm package's version
  and update controls; every look row shows its preview
  thumbnail, in the list and before it is added. Below the list, one Add
  area: *Built in* (every bundled look, then every bundled feature), *Search*
  (npm) and *Advanced* (install by name, a folder or file used in place, a
  `.zip`, `.css` or URL import). A failed download's notice now offers **Open
  Looks & features**.
- **Design tokens come from every look and are saved to your stylesheet.** The
  **Design** tab (with the stylesheet list) shows the settings of every look
  that is switched on (built in, from npm or a folder) in list order, as
  your own stylesheet sets them, and saves a change to that stylesheet
  (`styles/book.css` unless `styles:` names another), in its `:root` block,
  which is added if missing; rules elsewhere in the sheet are left alone.
  **Revert** is an undo: a value only a look sets is taken back out of your
  stylesheet, not copied into it, and a value your stylesheet already set over
  a look's can be dropped at any time with **Use the look's value**. The tab
  names the look it edits, labels every setting in plain words (`--fs-display`
  is "Display size"; a look names its own extras with an `@label` comment),
  and offers the text box, not a number box, for a value such as `1pt solid`.
  It used to edit only the first look kept in a folder, in the look's own
  file; a look's files are never written now, and a built-in or npm look is no
  longer left out. A look's `gutterpress.tokensFile` is no longer read, and
  `gutterpress new --kind look` no longer writes it; a package that still
  declares it loads unchanged. A book with no look switched on is pointed at
  **Choose a look**. A look curates the tab in one line: `@group` or
  `@internal` in a comment right above a `:root` selector applies to the
  whole block (a declaration's own comment still wins), so a sheet of
  component defaults is hidden with one `/* @internal */`. A `}` inside a
  comment in a `:root` block no longer ends the block early, which hid every
  token after it and showed a value read out of the comment; a shadow such as
  `3pt 7pt 12pt -5pt var(--shadow-soft)` is edited as text, never as the
  single number that would have replaced it.
- **Provisional until 0.12 (#457).** The `@group`, `@label` and `@internal`
  comment directives and the six names on the Look tab (`--font-body`,
  `--font-display`, `--fs-body`, `--leading`, `--color-ink`, `--color-accent`)
  change in 0.12; don't build on them yet.
- **Every new book comes with its look, and the page size and margins live
  in the manifest alone.** The Book, Zine and Technical document templates
  list `clean-book`, `zine` and `technical-doc` the way the Academic paper
  template already listed `academic`, so a new book is styled from its first
  page and the template picker says which look each one brings. No bundled
  look sets a page size or a page margin any more: the manifest's `preset:`
  and `page:` decide the size, the new `page.margin` (`top`, `bottom`,
  `inside`, `outside`, in points) the margins, and the build writes both as
  the `@page` rule after every stylesheet, so a `size` in a stylesheet is
  overridden (the CSS check reports it, `printsafe/page-size-in-stylesheet`)
  and so is an `@page` margin once the manifest has margins. A book that sets
  no `page.margin` keeps its stylesheets' margins, so a 0.11.22 book prints
  as it did; every template records its look's old margins, so a new book
  does too. A book with no margin anywhere now prints with 1in margins, which
  the build writes ahead of every stylesheet as the default: it used to print
  with Chromium's own default of about 0.4in while the preview assumed 1in,
  so the two paginated differently. A 0.11.23-alpha book that lists clean-book, zine or technical-doc
  by name now prints at its manifest size (a manifest with no `preset:` means
  DriveThruRPG) with 1in margins — set both under Setup > Details. The Zine
  and Technical document templates carry their size (Digest, US Letter) in
  the manifest, and the wizard shows it pre-filled; choosing another preset
  on top of a template replaces the template's size and keeps its margins and
  safe area (`gutterpress new --template paper --preset book` used to keep
  US Letter).
- **Book setup > Details edits the page size and the margins.** Choose
  DriveThruRPG print, Trade paperback or Other size (a common size, or one
  you type), and type the top, bottom, inside and outside margins in inches:
  a change is recorded in the manifest at once and wins over any margin a
  look sets. A book that has not set margins yet shows the ones its
  stylesheets give it (or the 1in default) and says so, and **Use the look's
  margins** (or **Use the default margins**) takes a book's own margins out
  again. A book whose manifest overrides its preset's size (`preset: book`
  with a `page:` width and height) is told so, and that choosing a size here
  replaces the override; the academic-paper example now uses the Paper
  template's shape instead. Nothing is written to a stylesheet any more, and
  nothing can drift: the "Use this size in the stylesheet too" note is gone,
  and the stylesheet editor no longer offers a `size` completion inside
  `@page`.
- **The editor highlights `manifest.yaml`.** A `.yaml` or `.yml` file opens
  with YAML highlighting instead of plain text.
- **Book setup's Details tab saves as you go.** There is no Save button and no
  "saved" toast: a choice (page size, print checks, chapter order) is written
  at once, a title or author when you leave the field or press Enter, and
  anything still pending when you switch tabs or close the panel. Each write
  touches only what changed, so renaming a book no longer rewrites its
  `targets:` or its page size; a book with no `targets:` key keeps following
  its preset's default until a service is ticked or unticked.
- **Plainer words in the new-book wizard and Book setup.** Step 3 asks "What
  size should the pages be?" (DriveThruRPG print, Trade paperback, Other
  size) and "Check the finished PDF against a print service's rules?";
  Details calls its lists **Chapters** and **Check the PDF against**. **Create
  book** is never greyed out for want of a folder: pressing it asks for one.
  The toolbar, the page, the docs and the preview's missing-extension notice
  all say **Book setup**, the status-bar gear says **Settings**, and the
  book's online copy lives on a **Backup** tab (**Settings > Saving** links
  there for a book that is not backed up yet).
  The **Create a new book** card shows for a Reader too; creating a book
  switches you to Author. Help gains a step on setting up and styling a book.
- **A footnote links to its own note in a book of several files.** Each file
  numbers its notes from 1, and the links behind the numbers were named after
  the number alone, so in a book with notes in two files a note's return arrow,
  or a tap on a number, could land in the other file. The links now carry the
  file's name too; the numbers an author sees are unchanged.
- **A list labelled (a), (b), (c) keeps its labels.** The typographer turned
  the third label into ©. A `(c)` after a `(b)` in the same file (or an `(r)`
  after a `(q)`, in the same case) now prints as typed; every other
  conversion plain typing makes is as before, and the user guide lists them.
  The desktop's selection-formatting menu, which had to reverse those
  conversions to find selected text in the source, no longer refuses any
  selection containing a comma or an ellipsis.
- **The character check's advice fits every language, and lets ’90s through.**
  The curly quotes are now named by their side (left, right) rather than
  opening and closing, which was wrong for German, where “ closes; the
  advice to type a straight quote was right all along. A right single quote
  that starts a word (’90s, ’tis) is no longer reported: a typed ' there
  prints straight, so there was nothing to type instead.
- **The shipped example books and starter templates type what the character
  check asks for.** Their sources had 430 em and en dashes, ellipses and curly
  quotes typed as the characters themselves; they are now the plain spellings
  (`---`, `--`, `...`, `"`, `'`), which print the same. Opening one of them
  no longer starts with hundreds of findings. The validation example's
  README is documentation, not a page, and is no longer built into its book.
- **A `|` inside a code span or a formula stays in its table cell.** GFM
  splits a row at every `|` before reading what is between them, so a pipe in
  code or math split the cell and the cells past the header's count vanished.
  Gutterpress's own table rule now treats a code span, and a formula when the
  Math feature is on, as one piece; `\|` still escapes a pipe in plain cell
  text and, as on GitHub, inside a code span (a table written for GitHub or
  markdownlint prints `|`, not `\|`; the alphas printed the backslash). A
  row that still has more cells than the header is reported in Problems
  (`table_extra_cells`) instead of silently losing them.
- **Keeping an author's work safe has one set of words and one place to look
  (#448).** The status bar's save indicator, sync pill and "Where your work is
  kept" sheet are one status control ("Saved · Backed up", "Saved · Not backed
  up yet", "Saved · Sign in to back up", …) that opens Book setup → Online
  copy, the renamed Backup tab. There an author sees where the book is kept in
  one sentence with its one next step, saves a version, opens Version history
  (the renamed Versions view, with Save a version at the top), manages
  revisions (switch, new, rename, delete: separate lines of work in the same
  book, each saying whether it is also in the online copy), and, collapsed, the
  tools for when backing up keeps failing. Readers see no status control, Sync
  button or online toasts. Nothing an author reads says commit, branch, push,
  pull, merge, remote, repository, snapshot or clone any more (the one
  exception is the **Sync** button); Help no longer describes the removed conflict model, and the two sides
  of an overlapping passage are "two takes". Settings' switch is now **Keep
  version history**, and crash recovery's button is **Recover**.
- **Honest backup status, and Readers only ever get the latest (#448).**
  "Backed up" now appears only after a pass that sent your work or found nothing
  to send; a get-latest-only pass with unsent versions says "Not backed up yet",
  and with automatic backing up off the status is checked at open and after
  every version. A Reader gets the latest changes automatically whatever "Back up
  online automatically" says, and never sends anything. Exporting a PDF gets the
  latest first but no longer sends.
- **Revisions are renamed and deleted in the online copy too, right away
  (#448).** Renaming or deleting everywhere refuses, changing nothing, when the
  online copy can't be reached or has versions this computer lacks; deleting a
  revision whose versions are found nowhere else asks a second time with the
  count.
- **Online copy is laid out as three cards (#448).** A status card (where the
  book is kept, its one next step, and **Backing up keeps failing?** at its
  foot with Test connection, Sign in again, Repair and Start over), a
  **Revisions** card, and a short **Version history** card (the newest versions,
  Save a version, Browse versions).
- **Version history is a screen of its own (#448).** Browse versions (or a
  version in the card) opens it over Book setup: the versions on the left,
  grouped by day; the selected version on the right, its **Pages** rendered as
  they were or its **Changed files** line by line; **Restore this version** at
  the top. × or Esc returns to Book setup. It replaces looking at a version
  beside the live preview, and never takes over the editor. Revisions: the open one first,
  five shown with **Show all**, **Find a revision** past five, **New
  revision** in the card's header, and each row's **Switch** plus a ⋯ menu
  with **Rename…** (every revision) and **Delete…** (all but the open one);
  New revision, Rename and Delete are dialogs. A revision that is **Only
  online** can now be renamed or deleted in the online copy (refused, changing
  nothing, when it changed online since the list was checked). With automatic backing up off, a **Sync** button
  (Setup → Online copy: **Sync now**) sits beside Get latest; it runs the same
  backing up as Back up now, which gets the latest first. The status control,
  Get latest and Sync sit on the left of the status bar, after the book
  switcher.
- **History messages follow the vocabulary (#448).** New versions record
  "Automatic version", "First version", "Saved a version", "Automatic version
  before backing up", "Automatic version before restoring", "Saved before
  switching revision", "Repaired the online copy" and "Saved the edit you made
  while backing up"; combining with the online copy records "Combined your
  changes with the online copy's" and "Kept both takes of the files that can't
  be combined", no longer "the online version" and "both versions". Version
  history still recognises every earlier spelling.
- **Version history is quick to browse.** Selecting a version shows its
  **Changed files** straight away; its **Pages** render only when you click
  Pages, and selecting another version goes back to its changed files, so
  clicking down the list no longer renders every version on the way. Opening
  the screen and **Show older versions** no longer work out what every listed
  version changed, and a book with many versions not backed up yet no longer
  walks its whole history once for each of them. Library: `describeVersions`
  entries no longer carry `changes`/`moreChanges`;
  `listVersionChanges(projectDir, id)` lists one version's changed files
  (desktop route `vcs/version-changes`).
- **Library:** `listLocalBranches` and its `LocalBranches` type are replaced by
  `listRevisions`, with `createRevision`, `renameRevision`, `deleteRevision` and
  `revisionNameFrom`; `SyncOutcome` gains `pushDeferred` on a get-latest pass
  that left versions unsent. The desktop's `vcs/list-branches` and
  `remote/refresh-copies` routes are replaced by `vcs/list-revisions` (with
  `refresh`), `vcs/create-revision`, `vcs/rename-revision` and
  `vcs/delete-revision`.
- **The example paper is now about Gutterpress.** `examples/academic-paper`
  is a peer-review-style article on how the system compiles CSS Paged Media on
  an unmodified Chromium (the three synthesis tiers, the `/Dests` measurement
  channel, predict-then-verify), how the preview and the PDF are held to the
  same pages, and the geometry behind the print checks (page boxes, bleed,
  signature padding, ink coverage, effective resolution), with a worked LaTeX
  demonstration and fresh measurements of the parity gate over the corpus. Its
  figures are hand-written SVG; the Romberg sample paper and its matplotlib
  script are gone.

### Removed

Each of these was removed on purpose and is described under Changed. A 0.11.22
manifest that still has a removed key builds anyway: the load notice names the
key, and the build ignores it.

- **`validate.enabled`.** `gutterpress build --skip-pre-validate
  --skip-post-validate` skips validation for one build.
- **`lint.configPath` and a config path under `validate.source.<tool>`.** Each
  checker finds its own config file by its usual name, in the book's folder or
  a folder above it. The keys 0.11.22 already ignored, such as
  `validate.assets.minImageDpi`, are dropped the same way.
- **A stylesheet's `@page size`.** The manifest's `preset:` and `page:` set the
  page size, and the CSS check reports a `size` in a stylesheet. The
  stylesheet editor no longer suggests `size` inside `@page`.
- **A look's `gutterpress.tokensFile`.** The design settings come from every
  look that is switched on and are saved to the book's own stylesheet. A
  package that still declares it loads unchanged.
- **One person's publishing details in the manifest.** Which account a book
  publishes with, and an output folder outside the book, stay on that
  person's computer.
- **Settings:** the file-watcher and log-level options.
- **Troubleshooting:** the Sync tab (its tools are in Book setup → Online copy
  and Accounts), the separate Updates section and its Reset, the Lib version
  line, the update-channel hint, and the Logs tab's Open folder.
- **The status bar's save indicator, sync pill and "Where your work is kept"
  sheet,** with that sheet's explanations and its advice after a failed save.
  One status control replaces them.
- **Backup controls for Readers.** A Reader gets the latest changes
  automatically and never sends anything.
- **Looking at a past version beside the current book, and the docked version
  history.** Version history is a screen of its own.
- **Backing up when a PDF is exported.** Exporting gets the latest changes
  first, and nothing more.
- **The mouse-wheel page flip (#301).** The wheel scrolls the preview; the
  toolbar and the keys turn a page at a time.
- **Library exports renamed with no alias:**
  `listBuiltInStyleSets` (use `listBundledExtensions`),
  `BUILT_IN_STYLE_SET_IDS` and `RECOMMENDED_EXTENSIONS` (use
  `BUNDLED_EXTENSION_DETAILS`), and `listLocalBranches` with its
  `LocalBranches` type (use `listRevisions`).

### Fixed

- **The Files tab lists SVG files.** It showed only Markdown, YAML, CSS and
  text files, so a folder of SVG figures, such as the example paper's
  `figures`, looked empty. An SVG opens in the editor as text.
- **Settings, Accounts and Open from GitHub have the controls 0.11.22 had
  (#481).** A regression from 0.11.22 in the 0.11.23 betas: Settings had lost
  the Preview background, the Preview group (Default zoom, Right-click menu in
  the preview, Print overlay strength and the overlay colours) and the Reset on
  each group; Accounts had lost the Reset on Your name and email and, for a
  server Gutterpress recognises, the link to its own token page; and Open from
  GitHub had lost its link to Accounts for another Git host. They are back,
  under the same settings keys, so what 0.11.22 saved applies again, and the
  right-click menu can be turned off again (Shift+F10 too).
- **Get latest and Back up now are back beside Sync (#485).** A regression
  from 0.11.22: the 0.11.23 betas folded both into Sync. **Get latest** again
  brings in the online copy's changes without sending yours: on the "New
  changes are online for this book." toast, in Setup → Online copy, and beside
  Sync in the status bar while automatic backing up is off. **Back up now** is
  in Setup → Online copy whenever the book can back up, with automatic backing
  up on as well as off (off, the same button reads **Sync now**). Readers still
  see neither.
- **The minus sign (−, U+2212) is typed as itself.** The character check no
  longer reports it as a look-alike hyphen, and the editor no longer outlines it.
- **Named pages keep their margins under `page.margin` (#454).** Chromium
  ranks `@page` rules by cascade layer first, so the manifest's margins beat a
  look's layered `@page full { margin: 0 }` and core's `@page full-bleed` and
  `.gp-bleed`: full-bleed pages printed inset, and a sheet-wide plate shrank
  the whole book to fit, while the preview showed them full bleed. A look's
  and core's `@page` rules are now written after their layers, unlayered.
- **The design settings read the book's stylesheet as the build does (#454).**
  A plugin's `css` and a `:root` in a later stylesheet now show, a value with
  `;` inside `url("data:…")` is no longer cut short, and an edit lands where
  your stylesheet already sets the setting, never in a comment or `@media`.
- **Escape inside Book setup, Settings and Accounts acts on the control first
  (#448).** Escape in a revision's name form cancels the form, and Escape on
  the look's "Replace / Keep mine" question keeps yours, instead of closing the
  whole page: the page's own Escape now waits for the control's.
- **The first backup of a new revision works (#448).** It used to stop with
  "sign in again" because a revision the online copy didn't have yet was taken
  for a rejected sign-in.
- **The parity gate measures an exact fit at a formula or an image (#465).**
  A display formula or an image has no text, so check (e) measured a later
  line instead and reported a sub-pixel boundary as a divergence. It now
  measures the element's box, as print draws it and the preview lays it out.
- **A formula ending a line no longer shrinks the print (#469).** The hidden
  MathML copy screen readers read is held to its formula's box, so a wider math
  font can't push it past the column and make Chromium scale the whole PDF down.
- **Justified text no longer shrinks the print (#470).** A justified line split
  by emphasis, a link or inline code can end a fraction of a pixel past the
  column, and Chromium scaled the whole PDF down to fit it: the example paper,
  the user guide and the design guide printed at 99.995%, their lines laid out
  a pixel longer than the preview's and the last letter of each full line cut
  at the column's edge, so a page break could fall differently. The build
  holds that overflow to the page content box, where print already clips
  (unless a page is wider than the first, such as a full-bleed plate after
  margined pages), and now warns whenever a PDF comes out scaled at all,
  naming what reaches past the column.
- **Version history reaches every version after changes are combined (#472).**
  In a book whose changes were combined with the online copy's, a page of
  versions could come back short with no **Show older versions**, and the next
  page could skip or repeat versions. Each version is now listed once, newest
  first, and **Show older versions** stays until the oldest.
- **Version history counts every version in the online copy (#477).** After
  changes were combined with the online copy's, the versions in the online
  copy and not on this computer yet could be counted short: one dated before
  the versions it builds on, such as a collaborator's with their clock behind,
  was missed, and a long list stopped early. Each one is now counted once, and
  none this computer already has.
- **Long tables and overridden side breaks paginate the same in preview and
  print (#454).** The preview now lets Chromium repeat a table's header row on
  each page, as print does, instead of copying it in; the copies could fit a
  different number of rows on a page or lose the page break after the table.
  And a `break-before: left` or `right` that your stylesheet resets to `auto`
  no longer adds a blank page, in the PDF or the preview.
- **Book setup's extension update tools are back (#479), a regression from
  0.11.22.** The Book setup redesign (#442) dropped them in 0.11.23-alpha.4.
  The Extensions tab has them again for a book with a plugin from npm:
  **Check for updates**, an "x.y.z available" badge with **Update**, a
  **Version** menu on each npm row (newest first, the book's version marked
  "(current)"; choosing one installs it, and the book keeps its version until
  that works), and **Include pre-release versions**, an app setting, off by
  default, that adds alpha, beta and rc versions to the menus and the update
  check. Every install still asks you to trust the package first.
- **The rest of Book setup's Look and Extensions tools are back (#482), a
  regression from 0.11.22.** The Book setup redesign (#442) and the changes
  before it (#427, #437) dropped them, unasked. Restored, in the current tabs:
  - **Make an editable copy** of the built-in look in use (Look tab): it is
    copied into `extensions/<id>` as your own files and the copy takes the
    built-in's place. `gutterpress ext add <look> --look` does it again
    (0.11.23 said "unknown option"), and copies 0.11.22 made keep building.
  - **A second built-in look in one click**: Extensions → Add an extension →
    **Built-in looks** stacks it on the book's look, while the Look tab still
    chooses one.
  - **Re-check** in the extension list's head, any time; it reads the list
    again and says "Every extension loads."
  - A built-in extra's row says **what to type**, and a row shows Gutterpress's
    **notices** about it (such as "Not found: …").
  - npm search results show **name@version**, an **npm page** link and
    "Showing N of M"; **Exact name** takes a **named export** again, for a
    package such as `markdown-it-emoji` that has no default plugin.
  - A look's card names its **author**; pointing at a look shows the **enlarged
    two-page sample** in a window wider than 1620 px.
  - The Book tab says **what each print check does**, as the new-book wizard
    does.
  - A color setting takes **`var(--color-ink)`** (a reference to another
    setting) as well as a color, and still refuses anything else; the
    stylesheet write now refuses any value that would end its declaration.
- **What 0.11.23's betas lost or silently changed from 0.11.22 is back (#483).**
  None of it had been approved.
  - **A book's own thresholds.** `checks:` takes a check's options beside its
    level, as #443 asked: `pdf.print.ink-coverage: { maxTac: 300 }`, or
    `{ level: error, minImageResolution: 200 }`. The options are `maxTac` and
    `tacTolerance` (ink coverage; `maxTac` is also what a PDF/X build holds
    the ink to), `tolerance` (page size), `minImageResolution`, `bleedSize`,
    `maxImageSize`, `approvedFontFiles` and the three heuristics' limits. A
    0.11.22 manifest's `ink.*`, `page.tolerance`, `validate.assets.*`,
    `validate.pdf.*` and `validate.heuristics.*` limits are read as these
    options again, instead of being dropped, and the notice names the new
    spelling; Book setup writes them the new way when it saves. A 0.11.22
    value no option can take (a word where a number goes, a key no check
    has, a severity that is not one) is named in the notice and ignored, so
    a book that built in 0.11.22 still builds; in the new spelling the same
    value stops with an error naming it.
  - **`asset.font.approved-files`** is a check again: it reports a font file
    the book ships that no pattern in its `approvedFontFiles` matches, and
    `validate --only asset.font.approved-files` runs it.
  - **`gutterpress new --page-tolerance`** works again (it exited 2 as an
    unknown option), and so does the library's `customPage.tolerance`.
  - **A severity set beside an on/off flag keeps it.** A 0.11.22 manifest with
    `validate.checks: { pdf.nav.bookmarks: { severity: error } }` and
    `requireBookmarks: true` reports at `error` again, not `warning`.
  - **The typographer's other conversions are back.** `(c)`, `(r)`, `(tm)` and
    `+-` print ©, ®, ™ and ±, a run of dots prints one ellipsis, and runs of
    `,,`, `????` and `!!!!` collapse, as in every book through 0.11.22 (whose
    own design guide taught them). Only a lettered list's labels are kept.
  - **The stylesheet a book without `styles:` gets** is `styles/book.css`,
    then `css/print.css`, `css/index.css`, `css/style.css` and `css/main.css`,
    as in 0.11.22, before the first `.css` by name; a `css/extra.css` no
    longer wins over `css/print.css`.
  - **A link written to a footnote in 0.11.22** (`[note 1](#fn1)`, `#fnref1`)
    lands on that note again: it goes to the first note with that number in
    reading order, where it went in 0.11.22. The notes keep the ids per file
    that fixed their backlinks.
  - **`gutterpress new --kind theme`** makes a look again (it exited 2), and
    so does the library's `scaffoldExtension({ kind: "theme" })`.
    `EXTENSION_KIND_ALIASES` and `extensionKindFor` read the old word; the
    kinds offered stay `plugin` and `look`.
  - **The library's 0.11.22 exports work again.** `BUNDLED_EXTENSIONS` is the
    list of bundled names it was (it had become objects, so
    `.includes(name)` was always false); the objects are
    `BUNDLED_EXTENSION_DETAILS`. `PLUGINS_DIR` is exported again, as another
    name for `EXTENSIONS_DIR`. `setPageSetup(dir, { preset, page })`, the
    0.11.22 call, changes the size instead of doing nothing, and a call of
    neither shape is refused. `PublishSelectionsStore` reads a file 0.11.22
    wrote (one account per provider for a book) as that book's account, and
    keeps it on the next write instead of mangling it.
- **Version history lists the versions in the online copy, and what every
  version changed, again (#484), a regression from 0.11.22.** The Version
  history screen (#448, 0.11.23-alpha.7) and its speed-up (#461, beta.1) cut
  the versions in the online copy and not on this computer yet down to a
  count, and showed changed files only for the selected version. As in
  0.11.22, those versions are listed at the top again, under **Online, not yet
  on this computer**, each with its name, time, author and the files it
  changed, and every version lists its changed files (`chapter-02.md · 3
  paragraphs changed`, **and N more**, **No changes**). A version's files load
  as it scrolls into view, so opening the screen and **Show older versions**
  stay as quick as #461 made them, and selecting a version already shown is
  instant. Library: `listOnlineVersions` entries carry `changes` and
  `moreChanges` again (`OnlineVersionEntry`).

## [0.11.22] - 2026-10-23

### Added

- **The safe-margins check judges art too (#400).** `pdf.print.safe-margins`
  now reads every image drawn in the built PDF and applies DriveThruRPG's art
  rule: art that does not bleed stays at least `page.artSafe` inside the trim
  on the top, bottom and outside edges and `page.gutter` at the binding. An
  image that runs out to the sheet's edge is a bleed there and passes; one that
  crosses the trim without reaching the sheet ends in the bleed band and is
  reported as such. Findings name the page, the image size, the edge and the
  shortfall, like the text findings. The check and the preview's "Safe area:
  art" overlay now judge through one shared function
  (`engine/shared/print-area.ts`), so they cannot disagree. Filled backgrounds
  and borders are still judged in the overlay only.
- **The desktop runs the PDF checks when you export (#399).** After a PDF
  export lands, the book's post-build checks run on that file through the
  same validation path the CLI uses (`executeValidation` with the manifest's
  targets), and their findings appear in the Problems list, with a message
  that says how many were found and a **Review** button. A required check that
  cannot run because `qpdf` or Ghostscript is missing is reported as an error,
  and a check skipped for a missing tool says so, never a silent pass. The
  export itself always completes. The Publish wizard's note now describes what
  actually runs.

- **Settle a passage with two versions by comparing them and picking one
  (#407).** When a sync combines a passage edited both here and online, the
  desktop editor now shows a card above the text that asks, one passage at
  a time, which version to keep: **Keep yours**, **Keep online** or **Keep
  both**, with the two texts behind **Compare the text** and a count with
  arrows to move between passages. The editor scrolls to the passage in
  question. A choice rewrites the file without the marker lines as one
  ordinary, undoable edit, confirmed by a message with an **Undo** button,
  so saving, the preview and the Problems entry follow as for any edit.
  Stylesheets get the same card, rule by rule. The "two versions were kept"
  message after a sync carries a **Review** button that opens the Problems
  list, where each passage opens its file under the card. Compare marks the
  words only one side has, and says so when the two differ only in spacing;
  two texts that share little are shown plain. **Keep both** leaves a blank
  line between two paragraphs. Settling a file's last passage offers the
  next file that has one, and brings back a preview a stylesheet or
  manifest with two versions had taken down. A manifest with two versions
  of a setting is reported as that, in the CLI and the preview, not as
  "invalid YAML at line 1".
- **The preview shows both versions of a combined passage.** The marker
  lines a sync writes are valid markdown, so the preview used to render the
  passage as a chapter-sized heading over a stack of quotes and list
  `<<<<<<< your version` in the outline. The markdown renderer now turns the
  family into two labelled boxes, *Your version* and *Online version*, each
  rendered as ordinary markdown, so either version can be read as it would
  print while choosing. Plain HTML and CSS (`.gp-two-versions`); the
  Combined Versions check still blocks a build until the passage is settled.
  A version that carries a structural marker (`@section` and the like) is
  shown as plain text, so a marker opened in one version cannot nest the
  other box inside it. A passage on a file's last line, with no line break
  after it, now gets its separator on its own line, so it can be read back.
- **Versions view: what each version changed, a look at any version beside
  the current book, and what is online before Get latest (#408).** Each
  version card lists the files it touched with a plain hint
  (`chapter-02.md · 3 paragraphs changed`, `styles/book.css · 1 rule
  changed`, `art/cover.png · replaced`), says whether it is **Backed up** or
  **On this computer only**, and an automatic version with no changes says
  so. **Look at this version** renders that version read-only beside the
  live preview, following the page in view, without touching a file;
  **Stop looking** returns to the live preview alone; a narrow window shows
  one at a time, **That version** or **Current book**. Clicking a changed
  text file opens it as two columns, *That version* and *Current*, with the
  lines that differ marked. When the book has an online copy, the view's top
  section, **Online, not yet on this computer**, lists the versions online
  with the same cards before Get latest brings them in. All of it reads the
  book's own history through isomorphic-git: nothing is installed, nothing
  shells out.
- **Publishing plugins (experimental — may change or be removed).** An
  extension can add a place to publish that Gutterpress doesn't offer itself:
  a package that sets `"gutterpress": { "publish": true }` and exports a
  `publish(outputDir, context)` function. It installs, pins and restores like
  any extension, and never runs while a book builds or previews. A book's
  publishing plugins appear in the desktop's Publish wizard with an
  Experimental badge and as `gutterpress publish --provider <package-name>`.
  The plugin gets the built file, the book's title and authors and its own
  `publish.<package-name>` settings, and handles its own sign-in; keys never go
  in `manifest.yaml`. Built-in destinations are unchanged and never load a
  plugin. See the user guide's Publishing chapter (authors) and Plugins chapter
  (the contract). For library callers, `runPublish` now reports an unknown
  provider id as `{ ok: false, error }` instead of throwing. `PRIVACY.md` says
  what a plugin receives and what it never does. (#381)

### Changed

- **dtrpg preset: `page.gutter` is now 36pt, stated (#401).** DriveThruRPG
  asks for text and non-bleeding art at least 0.5in from the binding edge; the
  preset now declares that binding allowance instead of leaving it to default
  to `page.safe`. Nothing changes for a book that did not set `gutter`.
- **The desktop runs on SvelteKit 3 (#417).** The app's window and its
  in-process host routes moved from SvelteKit 2 to 3 (with Svelte 5.57, and
  TypeScript 6 for the desktop's own checks), which clears the two SvelteKit 2
  advisories CI's dependency audit had been told to ignore. Nothing an author
  sees or does should change.

### Fixed

- **A book whose stylesheet sets no `@page { size }` now prints at the
  manifest's page size (#415).** What Chromium prints is the stylesheet's
  plain `@page { size }` rule, and a book whose author wrote their own
  stylesheet with only `@page { margin }`, or replaced the scaffolded one,
  had none, so a `dtrpg` book printed at Letter (612×792pt) while the preview
  overlays, the safe-margins check and the page-size check all judged it
  against 621×810. The assembled page now carries `@page { size: <width>pt
  <height>pt }` from the manifest whenever no stylesheet, the book's own or a
  look's, sets a plain size; a stylesheet that does set one still wins. The
  rule is found with the engine's own `@page` reader, so the preview, the
  compiler and the print path read one answer.
- **The ink-coverage check measured nothing under Ghostscript 10 (#419).**
  `pdf.print.ink-coverage` ran `gs -sDEVICE=inkcov` without an output
  target. Ghostscript 10 refuses that ("Device 'inkcov' requires an output
  file"), exits 0 and prints no data, so the check read zero pages and
  passed every book, a 250% page included, on every machine with
  Ghostscript 10, CI's runners among them. The report now goes to stdout,
  and a run that yields no pages is reported as "could not be measured"
  rather than passed. The check stays advisory: a page over DriveThruRPG's
  240% limit, an unmeasured book and a machine without Ghostscript are all
  warnings, so an author is told and never stopped.
- **The preview's blank pages for `break-before: left | right | recto | verso`
  now exist (#421).** The viewer planned the right blanks but built each from
  two zero-height forced column breaks, and Chromium drops a forced break that
  would leave a column empty, so a site at the top of its strip or the first
  child of its wrapper (`@chapter` > `@section .opener`) got no blank page. It
  landed on the wrong side and every page after it was numbered one lower than
  in the PDF. Each blank is now one spacer the height of the column, which
  needs no forced break: the preview puts the openers where the PDF does and
  counts the same pages. The PDF build was already right.

## [0.11.21] - 2026-10-16

### Removed

- **Three source-image checks and one PDF heuristic that warned about things
  that do not print.** `asset.image.color-space` compared the reader's
  `srgb`/`gray` against the config's `RGB`/`Grayscale` and could never match;
  a PDF/X build converts every image anyway, and `pdf.print.color-spaces`
  checks the result. `asset.image.tac-raster` ran Ghostscript's `inkcov` on
  PNG and TIFF files, which it cannot read; `pdf.print.ink-coverage` measures
  the built pages. `asset.image.resolution` read DPI metadata, which says
  nothing about the printed size; the build already warns about each image
  placed below 300 DPI. `pdf.print.rasterized-pages` flagged `preserve-text`
  pages with a short caption and missed real whole-page fallbacks, which have
  no text at all; the build names every fallback page and its cause.
  `validate.assets.minImageDpi` and `validate.assets.allowedColorSpaces` still
  parse, with a warning, and do nothing.

### Fixed

- **Image checks look only at the images the book uses.** `asset.image.file-size`
  and `asset.image.alpha-channel` read the book's markdown images and the
  images its stylesheets reference, not every picture in the project folder,
  so an `art-unplaced/` folder no longer fills the report.
- **No alpha-channel warning under `pdfx.transparency: preserve-text`,** which
  keeps a transparent page's text live.
- **The low-DPI build warning names the image file** and skips SVG images,
  which have no print resolution.
- **The fragmenting-multicol warning skips grid and flex containers**, where
  `column-count` lays out no columns.
- **The itch.io target drops the print image limits** (10 MB per image, 300 DPI
  in the built PDF), which do not apply to a screen PDF.
- **`printsafe/page-containment` checks only the selector's subject.**
  `.page pre { overflow-x: auto }` styles a `pre`, not the page, and is no
  longer reported.

## [0.11.20] - 2026-10-16

### Added

- **A plugin or look can require a Gutterpress version.** npm's own
  `engines.gutterpress` in its `package.json` (e.g. `">=0.11.20"`) is checked
  when it loads; a Gutterpress outside the range refuses to load it and names
  the version it needs, instead of building the book without the feature it
  relies on. Prereleases count as in range. Gutterpress versions before this
  one ignore the field.

- **`pdfx.rasterDpi` sets the resolution of the pages a PDF/X build flattens.**
  PDF/X-1a and X-3 cannot hold transparency, so Ghostscript turns each page
  with a soft `rgba()` shadow, an alpha PNG or `opacity` into one picture, at
  720 DPI unless told otherwise. On the 228-page Dimm City Field Guide that
  resolution, not the content, was most of a 1.1 GB print file. Set
  `pdfx: { rasterDpi: 300 }` to make those pictures smaller. Only the
  flattened pages change: vector text and shapes elsewhere, and the book's own
  images, are not resampled.

- **`pdfx.transparency: preserve-text` (opt-in) keeps live text on PDF/X pages
  that use transparency.** PDF/X-1a and X-3 (PDF 1.3) cannot hold
  transparency, and Ghostscript flattens every page with a soft `rgba()`
  shadow, an alpha PNG or `opacity` into one bitmap, text and fonts included.
  With `preserve-text`, an eligible page's artwork becomes a 300 DPI picture
  and its text stays live vector text on top, so searchable, embedded-font text
  and the `k-only` black-text rewrite survive. Pages without transparency are
  untouched, and page boxes and metadata are kept. A page whose text is itself
  translucent or blended (`opacity`, `mix-blend-mode`, a soft mask, a
  translucent or knockout group, a Type 3 font such as a synthetic bold, or a
  pattern fill or text clip such as SVG `fill="url(#…)"` or gradient text),
  or a page with a repeating or conic gradient, is
  not split: it falls back to Ghostscript's
  whole-page flattening, so its appearance is unchanged, and the build names
  each such page's cause and the change that fixes it. On split pages rules
  and shapes are raster and text is always on top, so text another element
  covers shows through. The default, `flatten-page`, keeps today's behaviour
  and warning (which now mentions the option). The new
  `examples/with-print-effects` book shows one effect per page; see "PDF/X and
  transparency" in `docs/publishing.md`.
  The build reports which pages kept live text, which show no text (those are
  not split: there is nothing to keep), and which text pages fell back, and
  says so when no page kept its text. `pdfx.flattenPages: [4, 13]` flattens
  chosen pages whole anyway, for a page whose cover or tint over its text must
  stay as designed.

- **`pdfx.rasterDpi` also sets the resolution of `preserve-text` artwork.**
  Unset, that artwork is 300 DPI; whole pages Ghostscript flattens keep 720.

- **Image sizes are `.gp-size-10` to `.gp-size-90`, in 10% steps, and
  `.gp-small`, `.gp-medium`, `.gp-large`, `.gp-xl` and `.gp-xxl` are gone.**
  The number is the image's width as a percentage of the column, in flow and
  on pinned art alike. There is no 100% size: `.gp-full` still fills the
  column. A book that used `.gp-small` (25%) or `.gp-medium` (50%) writes
  `.gp-size-30` or `.gp-size-50` instead, and one that used `.gp-large` (75%
  in 0.11.19) writes `.gp-size-70` or `.gp-size-80`; `gutterpress validate`
  and the Problems panel report an old name as an unknown `gp-` class. In the
  desktop app the image size menus list the nine steps, 10% to 90%.

- **`page.safe` and `page.artSafe` hold the printer's two safe-area rules, and
  the `dtrpg` preset sets both.** DriveThruRPG's quick specifications ask for
  text at least 0.5in inside the trim, and for art that does not bleed at least
  0.25in from the top, bottom and outside edges (0.5in at the binding).
  `page.safe` is the text rule: 36pt (0.5in) for `dtrpg`, 18pt (0.25in) for
  `book`. `page.artSafe` is the art rule for the top, bottom and outside edges:
  18pt (0.25in) for `dtrpg`; where none is set (`book` and `custom` set none),
  art follows `page.safe`. Both are points in `manifest.yaml`: the print
  overlays read both, the `pdf.print.safe-margins` check reads `page.safe`,
  and an image pinned to an edge sits on the art line (see Changed). The `dtrpg` preset
  also names the DriveThruRPG article its numbers come from, which the overlays'
  legend links to, and the manifest schema's descriptions say which rule each
  number is.

- **`page.gutter` sets how far content stays from the spine.** The binding edge
  (the left of a right-hand page, the right of a left-hand page) takes
  `page.gutter` points from the trim instead of `page.safe`, for text and for
  art alike; the other edges keep `page.safe` and `page.artSafe`. Where none is
  set it is `page.safe`, and no preset sets one. A book that keeps its text
  0.75in from the spine under a printer's 0.5in minimum says `gutter: 54` in
  its manifest, and the overlay stops showing the 0.25in between the two as
  usable space: the text and art lines and the tinted strip beside the trim
  move out at the binding, the legend says "Safe area: text — 0.5in; 0.75in at
  the binding" (and the same for art), an image pinned to the binding edge sits
  on the new line, and `pdf.print.safe-margins` fails text closer to the spine
  than `page.gutter`, saying so in its detail.

- **Preflight checks that your text keeps clear of the trim.** The new
  `pdf.print.safe-margins` check reads the finished PDF and reports every line
  of text closer to the trim than `page.safe`: 0.5in on every edge for the
  `dtrpg` preset, DriveThruRPG's rule. It judges each page against its own
  trim, which is the page less the bleed on the top, bottom and outside edges
  only, and the outside edge is the right on odd pages and the left on even
  ones. Each finding names the page, the words, the edge and how far to move
  them in. Only text is checked: art is judged by the print overlays' Safe
  area: art layer. It is an error for `dtrpg` books and the `dtrpg` target and a
  warning for `book`; the `itch` target skips it, and so does a book with no
  `page.safe`. Run it with `gutterpress validate --pdf <file> --target dtrpg`
  or `gutterpress preflight`; a `--format pdfx` build runs it as its last step.
  Soften or turn it off with `validate.checks` in `manifest.yaml` like any
  other check.

- **Print overlays: the bleed, the safe areas for text and for art, and your
  page margins, each its own layer with its own colour, and a legend that says
  what the lines mean.** The preview overlay is now four layers you can switch
  on one at a time, so every line on the page has its own colour and its own
  row in the legend. **Bleed** (red) draws the band outside the trim and the
  trim line. **Safe area: text** (blue) draws the printer's text line, dashed,
  tints the strip between it and the trim, and outlines text that strays.
  **Safe area: art** (purple) draws the art line, dotted, and outlines art that
  strays. Each safe area layer checks only its own rule, so with one off there
  is nothing to outline or count for it, and where both rules are the same
  distance their two lines lie on top of each other. **Page margins** (green)
  draws each page's own `@page` content box as a thin solid line: it is your
  book's choice, not the printer's, and when your margins mirror, a left-hand
  page's box is the mirror of a right-hand page's. In the desktop app the
  button beside the zoom menu is the switch for all of it, and the small menu
  next to it ticks the layers, each with its colour. **Settings, App, Preview**
  has a colour for each layer (the one colour from before becomes the text safe
  area's) and the strength. In the CLI's preview, Alt+M hides the overlay and
  shows again the layers you had on. The layers and their colours stay on while
  you edit and the preview reloads. None of it touches your book: your markup
  and your page breaks are the same with it on or off. A legend in the corner
  of the preview has a row for each layer that is on, with its sizes in inches
  and the edges they apply to, such as "Bleed 0.125in — top, bottom, outside;
  none at the binding", "Safe area: text — 0.5in, every edge" and "Safe area:
  art — 0.25in top, bottom, outside; 0.5in at the binding". It says where the
  numbers come from, a link to the printer's specification for the `dtrpg`
  preset and `manifest.yaml` otherwise, and what the safe area layers found:
  "3 text outside the safe area · 1 art outside · 2 in the bleed band", or
  "everything inside the safe area". It stays in its corner as you scroll and
  zoom, and it is never printed. It replaces the status badge the CLI's preview
  showed, and the desktop button's tooltip is now a one-line summary of the
  same count. A chevron in the legend's header folds it down to its title and
  back, and it stays as you left it when the preview reloads.

### Changed

- **Pinned art never moves your text, and sits on the printer's art-safe
  line.** An image pinned to an edge (`.gp-pin` with `.gp-top`, `.gp-bottom`,
  `.gp-left` or `.gp-right`) now sits on the art-safe line of each edge it
  names instead of on the page margin: `page.artSafe` in from the trim on the
  top, bottom and outside edges and `page.safe` at the binding, so 0.25in and
  0.5in for the `dtrpg` preset (a book with neither set pins to the paper's
  edge). The text on that page keeps the page's own margins, line for line and
  page for page, wherever the image is pinned, in the preview and in the PDF.
  Before, a `.gp-flush` image took the page's margin away with it and the text
  could run into the freed strip, out to the paper's edge when the pin was on
  a side. Page numbers and running heads on that edge keep printing where
  they always do. A page block that paints its own background or border now
  paints it into the freed margin, out to the paper, on the edges its pins
  use. A centred pin is unchanged.

- **`.gp-flush` is the escape hatch to the paper's edge, and Problems notes
  it.** With `.gp-pin` and an edge, `.gp-flush` ignores the safe area
  and puts the image on the paper's edge, where printers trim up to 0.125in.
  `gutterpress validate` and the desktop's Problems panel now note each image
  that uses it, once and on its line, as information rather than a warning:
  it is a choice for art meant to bleed off the page, so a book that makes it
  on purpose still passes without warnings. In the desktop's image properties
  the checkbox is now "Run to the paper's edge (ignores the safe area)".

- **PDF/X builds save every picture losslessly.** Converting to CMYK
  re-encodes each colour image, and Ghostscript's default chose a low-quality
  JPEG: flattened pages got blotches and light halos along edges that a
  printer reproduces. Pictures are now compressed losslessly. Files with
  photos or flattened pages grow (a flattened text page by about 5%, a
  full-page illustration about twice); a JPEG good enough for print came out
  larger still.

- **The preview overlay takes its sizes from your print settings only, and
  checks what is printed.** The 0.11.19 **Margins and bleed** button drew the
  text block from your `@page` margins as if it were a safe print area, so it
  moved whenever your margins did, and it outlined any element whose box left
  that block. The print overlays take the page size, the bleed and the safe area
  only from the project: `page.width`/`height`, `page.bleed`, `page.safe` and
  `page.artSafe`. They check the ink itself, text by the text rule and art by
  the art rule: each line of text against `page.safe`, and each image, video and
  any box with a background or a border against `page.artSafe` (`page.safe` at
  the binding edge). A wrapper that paints nothing is never outlined, only what
  it holds, and the folios and running heads in your page margins are checked
  too. Content outside its safe line is outlined amber and content past the trim
  red; art that runs out to the edge of the page is a bleed done right and
  passes, and art that stops short inside the bleed band is outlined red. CSS
  `@page { bleed }` no longer feeds the overlay, and Designer mode's green
  "safe" guide, which was the same margin box, is gone. The overlays are drawn
  above the whole preview, outside the book's own CSS, so no stylesheet or
  plugin can hide, move or restyle them.

### Fixed

- **The preview repeats a table header only where print does.** Print repeats
  a `<thead>` on every page a table runs onto while it is
  `display: table-header-group`, the default; a book that sets
  `thead { display: table-row-group }` gets the header once, at the top. The
  preview drew the repeated header for every table with a `<thead>`, whatever
  its `display`, so a book had to hide the preview's own inserted row to match
  its PDF. It now reads the same standard CSS (and `<tfoot>` with
  `table-footer-group`). Where the header does repeat, the preview's copy now
  keeps the header's colour, letter case, letter spacing and vertical
  alignment; it kept only the font, alignment, padding, border and background,
  so an uppercase header bar came back in the source text's case.

- **A page block with a percentage height no longer costs the preview a blank
  page.** `.page { height: 100% }` (or any percentage) resolves against the
  block's containing block. In print that is the flow root, whose height is
  auto in an ordinary book, so the percentage computes to auto and Gutterpress's
  own min-height sizes the block to its page. The preview's strip had a definite
  height, so there the percentage resolved to the full page: the block ended
  exactly on the page's edge, and the last block of a run left a blank preview
  page the PDF does not have (`examples/with-print-effects` with such a rule:
  print 5 pages, preview 8, now 5 and 5). The strip now takes its height from
  the flow root the way the block does in print, so a book that sets
  `html, body { height: 100% }` — where print's percentage does resolve to the
  page area — keeps the page count it had, on both sides.

- **Changing the page size no longer drops the manifest's print-area
  settings.** The `page:` block carries two kinds of numbers: the validation
  bounds (`width`, `height`, `tolerance`) and, since this release, the print
  area (`bleed`, `safe`, `artSafe`, `gutter`). Book settings wrote the block
  as bounds only, so a size change, or a switch to a preset and back, silently
  threw the print area away: a book with `page: { gutter: 54 }` lost its
  binding allowance and its safe lines fell back to 0.5in at the spine with
  nothing to say why. The size code now writes only its three keys, and a
  preset removes only those three, leaving the rest of the block as the author
  wrote it (#405).

## [0.11.19] - 2026-10-15

### Added

- **`validate` and the Problems panel report unusual characters in your
  markdown.** New check `source.characters` finds what pasting from a
  chat model, a word processor or a web page leaves behind: em and en dashes,
  curly and look-alike quote marks, the ellipsis character, bullets, arrows and
  emoji, plus invisible characters (zero-width spaces, non-breaking and other odd
  spaces, bidi and control characters, a byte-order mark, which turns a file's
  first heading into a paragraph) and encoding damage (U+FFFD). Each finding has
  its line and column and says what to type instead: `---`, `--`, `...` and
  straight quotes already print as the proper typography, and an HTML entity
  (`&nbsp;`, `&rarr;`) keeps a character you want without a warning. Quotation
  marks other languages use (guillemets, low-9 quotes) are never reported.
  Dashes, curly quotes and the ellipsis character are info (they print
  correctly, and pasted prose is full of them), so they stay out of the
  Problems count; the rest are warnings. Silence it like any rule: `lint.rules`, or `gutterpress-disable-next-line
  source.characters`.
- **The editor outlines those characters where they sit.** In a markdown file
  each one gets a box (zero-width ones show as a placeholder symbol), and
  hovering says what it is and what to type instead, while you type, not only
  after a save. Clicking the finding in Problems puts the cursor on the
  character.
- **The editor marks every line the Problems list reports.** Open a file and each
  line with a finding, from any check, gets a marker in the gutter and a tint by
  severity; hovering shows the message and which check found it. The marks follow
  their lines while you type and update when the list refreshes. In a stylesheet
  the editor's own print-safety check and the project's other findings show
  together. Settings → Editor → **Highlight problems in the editor** (on by
  default) turns all of it off: the line marks, the stylesheet gutter and the
  unusual-character boxes. Invisible characters keep their placeholder, since
  without it they cannot be seen at all.

### Removed

- **The Editor settings for font family, font size, line spacing and spell-check
  language.** Nothing applied them: the editor kept its own font and spacing
  whatever they said. A settings file saved by an older version still loads with
  every other choice intact, and the old values are dropped on the next save.

### Fixed

- **`gutterpress validate` with no folder now checks the book it is run in.**
  The folder argument's help says it defaults to the current folder, but nothing
  applied that default: a bare `validate` ran every source check over no files
  and reported VALIDATION PASSED. It now behaves exactly like `validate .`.
  `validate --pdf book.pdf` on its own still checks only the PDF.
- **`gutterpress preflight` with no folder now reads the book it is run in.**
  The same unapplied default: without a folder, the asset and heuristic checks
  had no project to read and were skipped. It now behaves like `preflight .`.
- **Repeating and conic gradients no longer disappear from PDF/X builds without
  a word.** In a `--format pdfx` build, `repeating-linear-gradient()`,
  `repeating-radial-gradient()`, `repeating-conic-gradient()` and
  `conic-gradient()` printed blank:
  Chromium emits them as a PostScript-function shading that Ghostscript cannot
  convert (plain `linear-gradient()` / `radial-gradient()` are fine, and plain
  PDF output is unaffected). The CSS lint
  (`printsafe/no-risky-print-effects`) now warns on them and names the
  workaround (a tiled `linear-gradient(90deg, …)` with `background-size` for
  0deg/90deg stripes, otherwise a small tiled image), and the PDF/X build warns
  with the page numbers it found them on. Ghostscript's own "The following
  warnings were encountered" block is now logged as a warning instead of being
  left on the terminal where the desktop app never showed it.
- **A Ghostscript crash during PDF/X conversion now says so.** Ghostscript 10.02.1
  segfaults in the PDF 1.3 transparency flattening PDF/X requires, on some pages
  that use an image with an alpha channel (a 228-page book died at page 9). The
  build reported only `exited null`. Child processes killed by a signal are now
  reported as `was killed by signal SIGSEGV`, and the PDF/X step names the
  Ghostscript version and the workaround: remove the alpha channel from the image,
  or try a newer Ghostscript.

## [0.11.18] - 2026-10-13

### Added

- **Target one block from your stylesheet with `data-name`.** Every block a marker
  opens (`@chapter`, `@spread`, `@page`, `@section`, `@columns`, a plugin's
  markers and their variants), every heading and every image now carries a
  `data-name`, so a book's CSS can restyle one instance without a markdown edit:
  `[data-name="sporos-hollow"]:not(.gp-continued) { break-inside: avoid; }`,
  `.section[data-name="hit-the-streets"] { break-before: page; }`,
  `img[data-name="founder-house"] { float: right; width: 40%; }`. A block's name is
  its explicit `name=`, else its `label=`, else the slug of its own first heading
  (the first heading that sits directly in it), else none. A heading's is its
  `{name=}` or its slug; an image's is its `{name=}` or its file name without the
  folder or extension. Slugs are lower-case ASCII with apostrophes dropped
  (`Founder's House` is `founders-house`) and runs of other characters as one hyphen. Names are unique within a source file (`-2`, `-3` in reading
  order; explicit names are reserved first; blocks share one namespace, headings
  have their own, and two pictures from one file share a name). A `@continue`
  piece keeps its block's name. No `id` is ever added. A plain `data-*`
  attribute that only your selectors read; the markdown overrides (`gp-*` classes,
  `@page-break`, `@columns`, plugin modifiers, `{#id}`) are unchanged. See "Targeting
  one block from your stylesheet" in the user guide.
- **Table alignment is `data-align`.** The markdown alignment row (`|:--|:-:|--:|`)
  now sets `data-align="left|center|right"` on each cell instead of an inline
  `style="text-align:…"`, so a stylesheet can change one column without
  `!important`. The rule is unlayered with the specificity of an element plus an
  attribute, so a markdown alignment still beats a look's default and a book's
  generic `th { text-align: left }`, as the inline style did, and a book rule that
  is at least as specific and later (`td[data-align="right"] { … }`, `.stats td { … }`)
  overrides it (the Field Guide, the user guide and the design guide print exactly
  as before).
- **`validate` warns when the live preview cannot follow a break.** New CSS rule
  `printsafe/preview-cannot-follow` (warning; switch it off or silence one site like
  any `printsafe/` rule) reports a forced `break-before`/`break-after` or a `page:`
  assignment written with `var()`, inside a nested rule, right after a nested
  rule, or the legacy `page-break-before: always`: the PDF honours them, the
  preview's CSS reader does not, and the page counts drift apart.
- **Open a terminal in the book's folder.** With a book open, Troubleshooting →
  Diagnostics has **Open terminal in book folder**: bash in a new window (macOS:
  Terminal; Linux: the first terminal found); on Windows, bash when one is on PATH
  (Git Bash, WSL), otherwise a Command Prompt.
- **Report a problem asks the bug form's questions.** A short summary, what happened,
  what you expected and the steps that show it go straight into the GitHub issue form
  with the details the app adds, and the panel says what to do on GitHub that it
  cannot (sign in, drag screenshots or a sample into the new **Screenshots or files**
  field). The bug template gains **What did you expect?** and **Screenshots or files**.
- **The build warns when its browser cannot hyphenate.** `hyphens: auto` breaks
  words only where the browser has a dictionary for the text's language, and
  Chromium builds differ: Chrome for Testing has them, the desktop app's Electron
  has none on Linux, so one book came out at 396 pages in the desktop app and 392
  in the CLI. The CSS is not wrong, so nothing is linted; instead a PDF build asks
  the browser making it, and when `hyphens: auto` text is in a language it cannot
  hyphenate, reports `engine.hyphenation.unsupported` (Problems: "Hyphenation not
  available"), naming the browser and the language. Silent wherever hyphenation
  works.
- **`validate` warns on a class no stylesheet mentions.** A class on a markdown
  element or marker line (`{.hilite}`, `@section .pannel`) that matches no selector
  in Gutterpress's own CSS, the loaded plugins' CSS or the book's stylesheets
  (local `@import`s followed) is a warning from the layout-markers check, once per
  class per file, with a "did you mean" when one is near. Never an error. `gp-*`
  classes stay with the existing unknown-class diagnostic.
- **Margin and bleed overlay in the preview.** A new **Margins and bleed** button
  beside the zoom menu (Read and Edit; the choice is saved as
  `preview.marginOverlay`) draws every page's margin box (a 2px dashed outline over a
  light tint of the margin area) and the bleed band outside the trim (translucent
  red with a solid red trim line), and outlines content that spills out
  of the text area: amber into the margin, red across the trim into the bleed or
  off the page. Art placed on purpose (`.gp-bleed`, `.gp-pin` / `.gp-flush`,
  `.gp-behind`, `@page full-bleed`) gets a soft dotted outline and is not counted.
  The button shows how many elements spill over; its tooltip has the rest. The
  geometry is the book's own: the run's resolved `@page` content box (mirrored
  `:left` / `:right` and named pages included) and the `@page` `bleed` the print
  path uses, so a book with no `bleed` shows no band, and the button's tooltip (or
  the CLI badge) says "No bleed set" and shows the `@page { bleed: 0.125in }` that
  adds one. A `dtrpg` book needs no CSS for that: the preset now declares
  `page.bleed: 9` (0.125in), because DriveThruRPG's 8.625 x 11.25in interior file
  already contains the bleed on the top, bottom and OUTER edges only (none on the
  binding edge), which CSS `bleed` cannot express. The overlay draws the band and a
  solid trim line inside the page on those three edges (right edge on a recto, left
  on a verso) and flags content that crosses the trim; a CSS `@page { bleed }` wins
  when present. `page.bleed` is a manifest field (points) any book can set; it
  reaches only the preview overlay, never the PDF or a published page. The `dtrpg`
  preset's values now say in comments which come from DriveThru's published print
  spec (240% ink, the CGATS21 profile, PDF/X-1a or X-3, CMYK, the blank last page,
  the 3-edge bleed) and which are Gutterpress conventions or derived from PDF/X.
  Lines keep the same thickness on screen at every zoom. Its look is
  adjustable in **Settings, App, Preview**: `preview.marginOverlayStrength`
  (`subtle` / `normal` / `strong`, default `normal`: line width, margin tint and
  band opacity) and `preview.marginOverlayColor` (default `#2f80ed`); both are
  app settings, never book CSS, and `gutterpress preview` keeps the defaults. It
  is viewer chrome only: it
  never prints, is not in a built PDF or a published page, adds nothing to your
  content and cannot change a page break. `gutterpress preview` has no toolbar, so
  it gets **Alt+M** and a small status badge instead. Preview protocol 9
  (`setMarginOverlay(on, { color, strength })`, `overlayChanged`).
- **Block properties for marker blocks (desktop).** Right-click a marker in the
  preview (the block's own edge or padding; **Block properties…**, and **Page
  properties…** for the enclosing page) or press **Alt+Enter** on a marker line in the
  source editor to open one small dialog for `@section`, `@skill`, `@gear`, `@page` and
  any other marker. **Keep together** toggles core's `.gp-no-break`; each loaded
  plugin adds a section with the modifiers its component catalog documents (a
  `modifier:` entry in `components.yaml`, e.g. gp-dimm-city's **Avoid split**
  `.dc-avoid-split` and **Snug** `.dc-snug`), so nothing is hard-coded to one
  plugin and a retired catalog entry is never offered. **Break before** inserts or
  removes a `@page-break` line directly above the block. **Columns** wraps the
  block's content in `@columns N` … `@end-columns`, changes N, or unwraps it (it needs
  the block's own `@end-…` line, and says so when it has none). The edit is
  token-preserving, like image properties: the marker line is tokenized the way core
  parses it, so the compact `.class` and brace `{.class}` spellings, `class=`, `#id`,
  `key=value`, a quoted `label="…"`, the variant word, indentation and trailing space
  all survive in order; only the facet changed is touched, a toggle repeated is a
  no-op, and confirming an unchanged dialog writes nothing. One minimal line patch is
  applied through the commit engine from the preview and straight into the editor's
  undo history from the source. Pure, Svelte-free `block-attrs.ts` and
  `block-properties.ts`, covered by unit tests and a new drive
  (`tests/integration/block-properties.pw.mjs`, run in CI's "App behaviour" job).
- **`.class` autocomplete in the source editor (desktop).** Typing `.` after a marker
  word (`@section .`) or inside `{ … }` attribute braces on any element (`## Title {.`,
  `![](a.png){.`) lists classes, with a one-line description each where the catalog
  has one and where it comes from: core's `gp-*` vocabulary (`core-classes.ts`,
  mirrored from `GP_CLASSES` with a drift gate that fails when core adds or drops a
  class), the classes each loaded plugin documents in its component catalog, and the
  classes the book's own active stylesheets use. Likely ones come first (an image's
  classes on an image, a plugin's classes for that marker on its marker line); Tab
  and Enter accept, as for the `@` suggestions, and Ctrl+Space asks inside empty
  braces. Not offered inside code. A new host route, `POST /api/snip/classes`, reads
  the catalogs (a small, tolerant reader of the entry fields core has not yet
  defined; it is meant to be replaced when core grows a catalog reader) and the
  stylesheets.
- **Desktop: Get latest, and a prompt when there are new changes online.** With
  **Keep this book backed up online** off, a book that can back up still syncs, on
  demand. The status bar shows two buttons beside the online status: **Get latest**,
  which brings in the online changes and sends nothing back, and **Back up now**,
  which gets the latest and then sends yours. **Where your work is kept** offers
  **Get latest** too, in every state where **Back up now** works. While automatic
  backup is off, the app checks the book's branch online every 5 minutes and when
  the window comes back into focus. When the branch has moved, a toast that stays
  until dismissed says **New changes are online for this book** and has a **Get
  latest** button. The status bar button then reads **New online**. The check reads
  the server's refs only, so nothing is downloaded or changed, and it stays quiet
  when offline or not signed in. A copy that is only ahead of the online one is not
  flagged. New lib export `checkRemoteUpdates`, a new host route
  `POST /api/remote/check-updates`, and `POST /api/remote/sync` accepts
  `push: false` (it runs the lib's existing pull-only sync).

### Fixed

- **The preview downloads a book's pinned extensions on every render.** The live
  preview used to check only when a book was opened (the desktop's open, or the
  start of `gutterpress preview`). A pin that changed while the book was open
  rendered the book without its extension: an edit to `manifest.yaml`, **Get latest**
  or an online backup bringing in a new pin, or restoring an earlier version. The
  check now runs in the preview's one render path, so every render downloads any
  missing pinned version first, from any host. It costs nothing when every copy is
  present. A failed download still only warns, and the preview renders without that
  extension.
- **Desktop: a folder with several books reopens the book you were in.** Opening the
  folder itself (a favorite, **Open a folder**, or a launch that starts from the
  folder) used to land on the alphabetically first book, whichever one you were last
  working in. It now opens the book last open in that folder, the same one the
  **Recently opened** row already reopened. If that book is gone, it still falls back
  to the first. Opening a specific book is unchanged.
- **Report a problem fills in the App log.** The log was only copied to the clipboard,
  so the GitHub form opened with **App log** empty. It now arrives in the form: the
  newest lines that fit in the link, with a note when earlier lines were left out
  (the full log is still on the clipboard).
- **`@page-break #id` keeps its id, and `@continue` stops repeating one.** The two
  break markers (`@page-break`, `@column-break`) dropped every attribute on their
  line, so a `#id` for a link or a `target-counter()` to land on vanished; they
  now keep `#id`, `.class` and `key=value`. `@continue` cloned the section's attributes
  including its `id`, so a split section printed the same id twice; the
  continuation now drops the `id` and keeps the rest.
- **Left-hand pages sit where the PDF puts them in the preview.** On a book with
  mirrored margins (`@page :left` and `@page :right` with different left and right
  margins) the preview placed every page's text where a right-hand page's would
  go, so on a left-hand page the text sat too far toward the binding edge of its
  sheet (12px in the Dimm City Field Guide, whose right-hand pages have a 0.75in
  binding margin and left-hand ones 0.625in). Each left-hand sheet now slides by
  that difference, so the text, the running heads and folios, the guides and the
  margin overlay all land where the PDF has them. The text column's width, the page
  breaks and the page count are untouched. In the one-page view the left-hand
  sheets sit a little sideways of the right-hand ones, by that same amount; in the
  two-page view the gap between the two pages of a spread stays the same and the gap
  across a page turn grows by twice it. A book without mirrored margins is laid out
  exactly as before, and so is a section that pins art flush to a left or right
  edge (print gives its two sides different text widths, and the art stays on the
  paper's edge). The margin overlay no longer needs the second, dotted outline it
  drew on those pages: its dashed box is the PDF's margin box on every page.

## [0.11.17] - 2026-10-12

### Added

- **One page / two pages toggle in Read.** The preview toolbar has a layout
  toggle in Read mode that switches between one page and a two-page spread; the
  choice is saved in app settings (`preview.readLayout`, default two pages).
  Edit mode always shows single pages and returning to Read restores your last
  choice.
- **Plugins can provide page, chapter and section variants.** A plugin's
  `markers` export may declare `page`, `chapter` and `section` with just
  `variants` (`page: { variants: { 'chapter-start': 'dc-page-chapter-start' } }`).
  `@page chapter-start` and `@section card` then add the variant's class, so a
  book styles by location (`.page.dc-page-chapter-start .section { … }`).
  `data-page` / `data-section` are still emitted, other words stay free names
  (a near-miss of a declared variant gets an unknown-variant warning), and raw
  classes work as before. On `@chapter`, a declared variant word is the variant
  and any other word is the label as before. The same word from two plugins is
  a load error naming both. The component picker's data gains
  `listLocationVariants` (and `api.snip.variants` in the desktop app).
- **Core page variants.** `@page blank` is a page with no running head or folio
  drawn (it still counts in the numbering), and `@page full-bleed` is a page
  with zero margin whose content box is the whole sheet. A book that already
  used `@page blank` or `@page full-bleed` as plain page names now also gets
  those pages.
- **The editor suggests page, chapter and section variants.** After `@page `,
  `@chapter ` or `@section `, the `@` autocomplete lists the words core and the
  book's plugins declare, with the declaring plugin as detail. Picking one
  inserts the word only; any other name still works.

- **Change a book's page size in Book settings** (#357). Under **Details →
  Page size**, pick DriveThruRPG print, Trade book or a custom size (US
  Letter, Trade paperback, Digest, A4, A5, or your own width and height).
  **Save details** updates the size your book prints at and the size the
  finished PDF is checked against, together. The setting shows the size your
  book currently uses, and says so if the two have drifted apart. Before,
  the size could only be picked when the book was created.
- **Set up online backup for a book you started on this computer** (#358).
  From **Set up online backup…** (or Book settings → **Connections**), with
  GitHub connected, create a new private repository named after your book or
  choose an empty one you already made. Gutterpress copies all of the book's
  earlier versions there and keeps it backed up like a book opened from
  GitHub. If something goes wrong (no internet, a name already in use, a
  repository that already has files) you get a plain explanation, and your
  book is left as it was.
- **Silence a lint warning you have decided is fine** (#339). Set
  `lint.rules` in `manifest.yaml` (for example
  `printsafe/no-risky-print-effects: off`, or `warn` / `error` to change a
  rule's severity), or silence one spot with a
  `gutterpress-disable-next-line <rule-id> -- reason` comment on the line
  above it, as a CSS comment or a markdown `<!-- -->` comment. This works for
  the CSS print-safety rules and the heading-level check
  (`source.accessibility.heading-order`). The desktop CSS editor's inline
  marks honour the comments; the Problems panel and publish checks honour
  both.
- **Plugin markers with no body** (#344). A plugin-declared marker can set
  `selfClosing: true` for a component that is a single element, such as a
  divider: `@tape label="…"` is the whole component, needs no `@end-tape`,
  and nothing after it is nested inside. Typing `@end-tape` is reported as a
  problem, and editor autocomplete inserts just the marker.
- **`print.lastPage: short-by-one`** (#336). Pads the book to one page short
  of a multiple of the signature, DriveThruRPG's other accepted form, instead
  of adding a blank last page (`blank`, which `reserveLastPage: true` still
  means). The preview shows the same pages as the PDF.
- **Preflight flags small text printed in a dark four-colour mix** (#336).
  The new `pdf.print.black-text` warning lists the pages where text at 24pt
  or smaller is printed with all four inks in black or a near-black colour,
  such as a dark brown. Small four-colour text can look fuzzy if the plates
  are slightly out of register. Near-black text already goes on the black
  plate alone with `pdfx.blackText: k-only`; a designed dark colour keeps its
  colour and is flagged so you can decide. It is a warning, so it never stops
  a build. Set `lint.rules: { pdf.print.black-text: off }` to silence it, or
  `error` to make it fail the build.
- **Preflight checks the page count against the signature** (#336). The new
  `pdf.print.signature` check fails a print PDF whose page count doesn't fit
  its signature, or whose reserved last page has something on it.

### Changed

- **Desktop: the About tab is gone; versions, updates and desktop integration moved to Troubleshooting → Diagnostics.** Diagnostics now shows the desktop and library versions, the **Check now** update button, the **Update channel** and (Linux AppImage) **Add to application menu**. Same settings, same behaviour; they no longer sit under Settings → App or a separate About tab.
- **Reader role no longer shows a one-tab strip.** With Settings → App role set
  to Reader, the left panel shows the table of contents directly under its own
  heading instead of a strip holding a single "TOC" tab. Author role is
  unchanged.
- **Tab accepts the selected autocomplete suggestion**, as Enter does. With no
  suggestion list open, Tab indents as before.
- **`@columns` is the one way to use columns.** `@columns 1` to `@columns 5`,
  closed with `@end-columns`, lays its content out in that many columns, and
  `@column-break` moves to the next column. A bare `@columns` is now exactly
  `@columns 2`. To get a full-width heading or a different column count
  partway down, end the run, write the content, and open a new `@columns`.
  The `.gp-columns` / `.gp-columns-N` classes remain as the CSS the marker
  emits but are no longer documented for authors to write by hand.
- **Sections nest inside `@columns`.** A `@section` (or a plugin marker that is
  a section, such as `@npc-stat`) opened between `@columns` and `@end-columns`
  now sits inside the columns instead of silently closing them. Each new
  section closes the previous one and opens the next in the same run, and
  `@end-columns` closes any open section first. Before, the columns ended at
  the first section and the later `@end-columns` was reported as unmatched.
  Columns opened inside a section work as before.
- **Themes style columns with a token, not column rules.** Alongside
  `--gp-column-gap`, `--gp-column-rule` (default `none`) now sets the line
  between columns on every `@columns` run. Both are zero-specificity, so any
  rule of your own still wins. The scaffolded theme's reference page template
  no longer sets `columns` itself.
- The empty-column build warning (`engine.multicol.dead-column`) now tells you
  to end the `@columns` run where the page ends and open a new one, instead of
  naming `.gp-columns-flow`.

- **A new app icon.** The GP monogram is redrawn as a worn, ink-splattered
  stamp in New Rocker on a newsprint tile: in the app's window, the start
  screen, the app icon on every platform, and the CLI preview's tab.

- **Only small black text goes on the black plate alone** (#336).
  DriveThruRPG builds now make black text at or below 24pt K-only, as before,
  but leave larger text in rich black, as DriveThruRPG recommends. Underlines
  and strike-throughs on small black text now print K-only along with the
  text. `build-fingerprint.json` records the `pdfx.blackText` setting.
- **`clip-path` with a basic shape is no longer a print-safety warning**
  (#339). `polygon()`, `inset()`, `circle()`, `ellipse()` and `path()` print
  as vector clips. `clip-path: url(...)` and the properties that really
  rasterize (`filter`, `backdrop-filter`, blend modes) are still flagged.

### Removed

- **`.gp-columns-all`, `.gp-columns-flow`, `.gp-columns-balanced`,
  `.gp-grid-2`, `.gp-grid-3` and `--gp-grid-gap`**, with the
  `break_inside_grid` warning that only existed for the grid classes. A book
  that still writes one of these classes gets the unknown-class warning. Use
  `@columns N` ... `@end-columns` instead.

### Fixed

- **A box you mark `break-inside: avoid` now moves whole to the next page
  instead of splitting.** Core used to give the first child of every
  `@section` and figure a `break-before: avoid`; because a first child's
  break-before applies to the box around it, that made the break above every
  section illegal, and a section that followed other content was cut in
  two even though you had asked for it to stay in one piece (in the PDF and in
  the preview, including a run of sections inside `@columns`). The rule is
  gone. A heading still stays with what follows it, and a lead-in line such as
  "You will need:" now also stays with the `@section` that opens with its
  table or list. Pages that held a split box reflow.
- **A lead-in line stays with the table or list it introduces** (#370). A
  label such as **ROLL A DIE!** or "You will need:" written directly above a
  table or a list no longer ends a column or a page with its table starting
  on the next one; the label now moves along with it, the way a heading
  already stays with what follows. Only a paragraph directly followed by a
  table or list is affected. To turn it off for your book, add
  `p { break-after: auto; }` to your stylesheet. The preview now agrees with
  the PDF when a table with a header row is pushed to the next page or
  column: the label (or a heading) above it moves along instead of staying
  behind.

- **The in-app Help no longer points to the hidden Books tab** (#359). It now
  says to use the folder button at the left of the status bar to get back to
  your books and to Open from GitHub, and that the save status reads *Edits
  saved*.
- **At Fit to width, the preview no longer slides sideways** (#353). A
  sideways trackpad swipe, turning a page or jumping to a page could push the
  book to the left with part of the page cut off, and since no scrollbar was
  shown there was no way to move it back. Most noticeable with the editor open
  beside the preview and in two-page view. At Fit to width the page now stays
  put; at other zoom levels the preview scrolls sideways as before.
- **The preview shows the blank pages the PDF adds at the end** (#355). With a
  print signature (`print.signature`, e.g. the `dtrpg` preset's 4) or a
  reserved last page, the PDF build pads the book with blank pages, but the
  preview stopped at the last content page, so the two page counts never
  matched (the Field Guide previewed at 229 pages and exported at 232). The
  preview now shows those pages as plain white sheets, exactly like the PDF's,
  and both use one rule for how many there are. `counter(pages)` still counts
  only the content pages, as print does. The blank pages also come out right
  when the book ends on a nearly empty page, where the preview used to show
  one fewer.
- **A missing image no longer shifts the preview's pages away from the PDF's**
  (#354). When a book links an image file that does not exist, the PDF build
  puts a 640×480 magenta placeholder in its place, but the preview showed a
  small broken-image icon. The space that saved pushed every later page up by
  one, so in a real book everything after the missing image sat one page
  earlier in the preview than in the PDF. The preview now shows the same
  placeholder, so both lay out the same box, and the missing file is just as
  easy to spot.

## [0.11.16] - 2026-10-10

### Added

- **`@columns` lays content out in columns, and nothing else.** Write
  `@columns 3` … `@end-columns` (1 to 5 columns; a bare `@columns` is two) and
  the content flows into that many columns, with `@column-break` to move on
  to the next one. It is a plain wrapper, not a section, so a theme that
  styles sections does not give it a border or background. Any other number
  is reported as a problem. The editor's `@` autocomplete offers it, and the
  toolbar's **Two columns** block now inserts `@columns 2`. The count classes
  behind it, `.gp-columns-1` to `.gp-columns-5`, also work on a section
  (`.gp-columns-1`, `-4` and `-5` are new).

- **Book settings → Features is split into three tabs.** *Installed & built-in*
  holds what the book already uses — the version pickers, the pre-release
  switch, *Check for updates* and the built-in formatting extras. *Search* is
  the npm search that used to sit behind "Advanced"; it still runs only when
  you first show it, never when a book opens. *Advanced* keeps install by name
  and adding a plugin file or folder. The tab you were on is kept while the app
  is open, and adding something from Search or Advanced stays on that tab and
  says the new entry is under *Installed & built-in*. The tab strip is the
  start screen's, now one shared component.
- **The snippet picker is a searchable card grid.** Snippets now show as cards
  in a 3-column grid (2 or 1 when the window is narrower) under a heading per
  level — your book, each extension, core — instead of one long list. A card
  shows the snippet's name, its level, the `@component` it is the example for,
  its field count and the first lines of its content. A search box (focused on
  open) filters by name and content as you type, level chips and "Components
  only" narrow further, and Enter inserts the first match. Arrow keys move
  between cards. Choosing a card inserts it exactly as before, including the
  fill-in step for `{{fields}}`.
- **Components show authors the structure they expect** (#338). When an
  author picks a plugin component — typing `@` at the start of a line, or
  from the snippet picker — the editor inserts the component's example
  snippet: `snippets/<marker>.md` in its extension by default, or the path
  the marker names with `snippet:`.
- **Components can check their content** (#338). A marker may declare
  `validate(component)`. It receives a plain description of the content
  (`attrs`, `variant`, `text` and `blocks` such as headings, paragraphs,
  images and lists) and returns problems, which appear in the Problems panel,
  `gutterpress validate` and builds at the right line. Problems are warnings
  unless the plugin marks one `error` or `info`. The plugin scaffold's
  `term-box` ships an example.
- **Components offer their variants in autocomplete.** Typing `@sk` lists
  `@skill` and one `@skill <variant>` entry per variant the marker declares
  (an alias lists its target's). Picking a variant inserts the component's
  snippet with the variant word added after the marker name. The editor now
  reads components through the same resolver the renderer uses, so both agree
  on aliases and variants.
- **Section markers.** A marker declared with `section: true` is a core
  `@section` with the marker's classes: `@npc-stat wirephreak` renders
  exactly like `@section .dc-npc-stat .dc-wirephreak` (plus
  `data-npc-stat="wirephreak"`) and behaves like one in every way — it closes
  at the next section or page, `@end-npc-stat` closes it, and `@continue`
  keeps its classes. It gets autocomplete, snippets and `validate` like any
  other component.
- **A documented token contract for components that rebuild their content.**
  A declared component's open token carries `meta.kind` (the base marker, so
  an alias is caught too) alongside `component`, `variant`, `attrs` and
  `line`. A plugin can declare a marker so core parses it, then rewrite the
  tokens inside it with an ordinary markdown-it rule; the user guide shows
  how. All of this is opt-in: plain markdown-it plugins are unaffected.
- **A mistyped variant is reported.** On a plugin component, `@npc-stat
  wirephreek` used to be silently ignored when `wirephreek` was not a declared
  variant. Problems now says `"wirephreek" is not a variant of @npc-stat, so it
  adds no styling. Variants: wirephreak. Did you mean "wirephreak"?` (or
  `@npc-stat has no variants`). It is a warning (`unknown_variant`) for container
  and `section: true` components alike. Nothing is reported for a declared
  variant, no word, or an alias's preset variant, and the word still lands in
  `data-<marker>` as before.
- **Pick the version of any npm extension on the Features tab.** Each npm row
  has a **Version** menu of the package's published versions, newest first.
  Choosing one installs it the way `gutterpress ext add name@version` does and
  moves the pin only once it has downloaded, verified and loaded; if it fails,
  the book keeps its old version and copy and a message says why. The menu
  lists stable releases; **Include pre-release versions** (off by default, an
  app preference shared by all books) adds `-alpha`, `-beta` and `-rc`
  versions and makes the update check count them as newer. The version a book
  pins is always listed.
- **An Install button for a missing or broken copy.** A row whose pinned
  version has no downloaded copy now offers **Install** (or **Reinstall** when
  the copy won't load), which fetches exactly the pinned version, shows
  progress, then refreshes the row.

### Changed

- **Loading indicators look and behave the same everywhere, and say what the
  wait is.** The opening overlay and the two corner pills ("Updating
  preview…" and the PDF export) now share one card style (light and dark) and
  one rule: an indicator appears only if the work is still going after about a
  fifth of a second, and once it appears it stays for at least half a second,
  so quick opens and edits no longer flash and nothing strobes. They announce
  changes politely to screen readers, never block the page underneath, and
  stand still when your system asks for reduced motion. The start screen's
  status line, the editor placeholder and the Problems panel's "Checking your
  book…" draw the same spinner. Opening a book now walks through
  plain stages instead of a generic "Starting preview…": *Opening <book>…* →
  *Downloading extensions (1 of 2)* with the package name and a progress bar →
  *Laying out pages…* with a running page count → *Finishing up…*. The
  download stage is live: a book opened from a fresh clone shows each pinned
  extension as it arrives, and the notice afterwards just reports the result
  (several failed downloads are one notice that points at **Install** in Book
  settings > Features, and it stays until you close it). A finished PDF export
  is reported by its "PDF saved to…" notice alone, not a second pill on top of it.

- **Snippets come from levels: your book, extensions and Gutterpress** (#338).
  The snippet picker now lists every snippet, grouped by level, even when two
  share a name; before, a book snippet hid an extension's snippet of the same
  name. Where a component needs one snippet, the book's
  `snippets/<marker>.md` wins over the extension's.
- **The status bar has a Books button, and its pieces are regrouped.** A
  folder button in the left corner opens the start screen on its Books tab.
  The book switcher beside it now shows a book icon instead of a folder. The
  right side reads sync status, the "Edits saved" indicator, a divider, then
  settings and help (help is back at the right edge). The save indicator moved
  here from the editor toolbar (the Problems badge stays there) and shows only
  while a book is open.
- **Paging is centered in the preview toolbar.** The page controls (first,
  previous, page picker, next, last) are centered with the zoom menu on the
  right; in a narrow preview pane the zoom label and then the first/last
  buttons drop out, and below that the paging falls back to the left so
  nothing overlaps.
- **The left panel's Books tab is hidden for now.** The status bar's Books
  button opens the same list on the start screen, and we are deciding whether
  it replaces the tab. A remembered Books tab shows Table of contents instead;
  nothing is deleted, so the tab can come back.
- **"Needs install" no longer sends you to the terminal.** The desktop row no
  longer tells you to open Advanced or shows the `gutterpress ext add` command
  (the CLI still prints it). `gutterpress ext outdated` and `ext update` are
  unchanged; the library's update check gained an `includePrerelease` option,
  off by default.
- **Downloaded extensions stay out of a book's version history.** New and
  adopted books now ignore `plugins/npm/` (next to `dist/`) in their
  `.gitignore`, and installing an extension adds the rule to an existing book's
  `.gitignore`, append-only. The manifest already pins each version, so a
  fresh clone needs nothing from git. If your `.gitignore` deliberately
  re-includes `plugins/npm/`, it is left alone and the install warns that
  downloaded extensions shouldn't be committed. For a book in a subfolder of a
  larger repository the rule goes in the book's own `.gitignore`, which
  version history honours. Files already committed stay tracked — ignoring a
  folder never removes anything from history; remove them yourself when you
  are ready.

- **A fresh clone of a book downloads its extensions by itself.** Downloaded
  extensions are no longer part of a book's history, so a clone has the pins in
  `manifest.yaml` but not the files. `gutterpress build`, `validate`,
  `preflight` and `preview` now download any missing pinned version first and
  print one line per package to stderr (`Downloaded gp-dimm-city@1.2.0-alpha.3
  (pinned in manifest.yaml)`). The desktop's PDF export and Problems panel do
  the same before they use your extensions, so no export or check runs without
  them: a failed download stops an export with the extension and the reason,
  and Problems lists it as an error. It is the exact version the manifest pins — never a newer
  one — fetched through the same verified install as `ext add` (registry
  lookup, integrity check, load test), and it touches nothing else: no
  network when every copy is present, and local, unpinned and bundled entries
  are left alone. If the download fails (registry error, integrity
  mismatch), they stop and say which extension failed, why and how to retry
  (exit code 3); live `preview` warns and carries on, as before. Offline,
  nothing is tried package by package: one error names the extensions that
  are not installed yet and says to try again once online. A book whose
  extensions are already downloaded is never blocked offline, since nothing is
  fetched. The plugin
  loader itself is still offline. The desktop app does the same when you open
  a book, before its preview loads: a short notice says what it downloaded, no
  extra confirmation is asked for a version you already pinned, and if the
  download fails the book still opens with the extension's **Needs install**
  row and **Install** button as the way to retry (offline, the notice is an
  error saying to connect to the internet to install them). Opening a book while a build
  runs never downloads the same package twice.

### Fixed

- **A failed extension install no longer leaves empty folders behind.** An
  install that failed (offline, a bad hash, a package that would not load) used
  to remove its download but leave an empty `plugins/npm/<name>/` folder, or
  `plugins/npm/` itself, in the book. It now removes exactly the folders it
  created, and removing an extension removes its package folder once its last
  version is gone.
- **Downloaded versions are pruned the same way everywhere.** `ext add` and
  `ext update` removed a package's old versions, but restoring a pin after a
  pull or branch switch left the previous version in `plugins/npm/`. Now once a
  package's pinned version is installed by either route, its other downloaded
  versions are deleted, unless another enabled manifest entry still pins one.
  Other packages are never touched.
- **A `.gitignore` rule with a character class is recognised.** A book whose
  `.gitignore` said `plugins/[np]pm/` had `plugins/npm/` appended again,
  because the check understood only `*`, `**` and `?`. It now uses the same
  gitignore matcher as version history.
- **An unpinned extension says to pin it.** A manifest entry such as
  `some-plugin` or `some-plugin@^1` used to fail a build with "not found";
  it now says the entry is not pinned to an exact version and that
  `gutterpress ext add` downloads and pins it.
- **Two restores of one book cannot swap a copy out from under each other.**
  A restore re-checks, once it is the one holding the book's install lock, that
  the copy is still missing, and Windows path spellings that differ only in
  case share one restore.
- **The editor fills its pane again.** A leftover style from the old toolbar
  centred both panes' contents, so the editor shrank to its longest line and
  sat in the middle of the pane with an empty strip to its left. It now starts
  at the pane's edge.
- **"Fit to width" never scrolls sideways.** On some screens (fractional
  display scaling) the fitted page could still overflow by a fraction of a
  pixel and show a horizontal scrollbar. A fit now clips sideways overflow in
  the preview; any numeric zoom scrolls as before.
- **Full-screen pages keep still when switching tabs.** Settings, Help and Book
  settings reserve the scrollbar's space, so going from a short tab to a long
  one no longer nudges the page sideways.
- **A freshly scaffolded plugin passes its own tests** (#338). Its "no
  cascade layer" check matched `@layer` inside a stylesheet comment.
- **A variant word that matches a JavaScript built-in name no longer leaks
  into the page.** `@callout constructor` (and `toString`, `__proto__`, …)
  emitted `function Object() { [native code] }` as a class. A component's
  variant is now looked up among its own declared variants only, so these
  words get the usual "not a variant" warning like any other undeclared word.

## [0.11.15] - 2026-10-07

### Changed

- **Existing `dtrpg` books build differently.** Both fixes below are on by
  default for the `dtrpg` preset, so rebuilding a book that hasn't changed
  gives a PDF with 1–4 extra blank pages at the end, and, for `--format pdfx`,
  black text on the black plate only. To keep the old output, set
  `print.reserveLastPage: false` and `pdfx.blackText: icc` in `manifest.yaml`.
  Books that already end on a blank printer page of their own still end
  blank. The build may add more padding pages after it.

### Fixed

- **Black PDF/X text prints on the black plate only** (#331). Chromium
  writes text colour as RGB, so the PDF/X conversion turned black text into
  four-colour black, which DriveThruRPG rejects for text at 24pt and below.
  The new `pdfx.blackText` option (`icc` or `k-only`) controls this; the
  `dtrpg` preset uses `k-only`, which prints black and near-black text
  (warm inks such as `#1a1512` included) at 100% K. Coloured text, and black
  rules and panels, are unchanged.
- **DriveThruRPG interiors end on a blank page** (#332). The `dtrpg` preset
  now pads to 4-page signatures, and the new `print.reserveLastPage` option
  (on for `dtrpg`) adds a full signature of blank pages when the content
  already fills one exactly, so the final page — reserved for printer
  information — is always blank. The build log's page count is the number
  to enter in DriveThruRPG's cover Template Generator.

## [0.11.14] - 2026-10-06

### Added

- **`gutterpress ext outdated` and `gutterpress ext update`.** `outdated`
  compares every pinned npm extension with npm's `latest` and exits 1 when
  one is behind; `update` re-pins the outdated ones — or one, by name — to
  the latest through the same download, verification, vendoring and
  load-test path as `ext add`, keeping the entry's `export:` and `enabled:`.
  Neither runs during a build or preview; a book still builds offline from
  its vendored copy. The desktop's Features tab checks npm when it is
  opened, shows the newer version beside an entry with an **Update** button,
  and has *Check for updates*.

### Fixed

- **Re-pinning an npm extension removes the previous version's folder.**
  `ext add name@new` (and now `ext update`) vendored the new version beside
  the old one and left `plugins/npm/<name>/<old>/` for the author to delete
  by hand; the manifest can name only one version, so the others are now
  removed once the new pin is written.

## [0.11.13] - 2026-10-06

### Changed

- **Faster, bounded releases.** The release workflow no longer repeats the
  test suite when CI is already green on the commit being released, caches
  Electron and its Windows packaging tools between runs, and gives every job
  a timeout so a hung step fails in minutes instead of hours.

## [0.11.12] - 2026-10-06

### Fixed

- **A reader can still open a book.** 0.11.11 hid the Books tab's *Open
  book…* button along with *New book* for a reader; only *New book* was
  meant to go.

## [0.11.11] - 2026-10-06

### Added

- **The mouse wheel turns pages in the preview** (#301, #302). A flick over
  the preview turns one page, or one spread in Read; one gesture never turns
  two. A page taller than the window is scrolled through first and turns
  only once you reach its end. Ctrl+wheel and sideways scrolling are left
  alone.
- **Undo after deleting a file** (#313). Deleting from the Files tab shows
  "Deleted … — Undo"; Undo puts the file or folder back. The latest delete
  can be undone.

- **Render-parity raster mode** (#295). `scripts/render-parity.ts compare
  --raster <dir>` also compares every page as pixels, so a colour-only change
  that moves no text no longer passes; each differing page gets a
  `diff-NNN.png` with the changed pixels in red and is waivable per page. CI
  runs it on every public fixture.

### Changed

- **One kind of screen for every task.** Book settings, Publish and *Where
  your work is kept* now open the same way the start screen does: a full
  window with the same fade, the same centred column and the same close
  control in the top-right corner, with the workspace out of sight until you
  close it (Esc or the X). Publish and *Where your work is kept* were pop-up
  dialogs before.
- **Reader or author** (Settings → App). Gutterpress now asks how you use
  it. A reader sees just the pages: Edit/Read, Setup and Publish are gone
  from the toolbar, the left panel offers only Books and TOC, New book is
  not offered, and the book opens in Read. An author gets everything.
  New installs start as a reader; the choice is remembered.
- **Problems and the save state belong to editing.** The Problems badge and
  the "Edits saved" indicator moved from the status bar to the editor
  toolbar, and the Problems list opens at the bottom of the editor pane,
  never over the preview. The panel has a close button in its top-right
  corner.
- **The toolbar keeps its labels longer** (#316). Edit/Read, Setup and
  Publish stay labelled down to a 900px-wide window instead of collapsing
  to icons at 1150px.
- **Narrow windows no longer show the Edit/Read control.** Below 820px the
  Markdown/Preview tabs decide what is on screen and pages never sit side by
  side, so the control changed nothing; it is gone from both tabs.
- **Connections** now says to use *Back up now* in the save status, not a
  *Sync Changes* button that no longer exists (#310).
- **Removed the unreachable browser/PWA code** (about 3,000 lines): the web
  adapter, its file-access and storage helpers, the service worker, the web
  manifest, the web-only HTML download, and every "is this the desktop app?"
  check. No build ever reached it. The node-free `gutterpress/render` entry
  point is kept for a future browser version.
- **Cleanup of what the removal left behind**: platform methods and
  capability flags nothing called, error handling for sync-conflict and
  render-timeout messages nothing produces any more, the obsolete PWA plan
  and mobile/PWA requirements, and comments and docs that described removed
  code or no longer matched it.
- **Removed tooling nothing ran** (about 4,500 lines): `packages/cli/tools/`,
  the desktop drives no CI job ran (`inline-editing`, `electron-driver`,
  `run-ui` and the `test:ui` script), the Windows Docker install test, and the
  Google Drive spike and its plan.
- **Dependencies** (#287): all 75 reported security advisories fixed (Electron
  42.11.10, SvelteKit, markdown-it, tar and transitive packages), and the
  security audit now blocks CI. Three advisories published since are fixed
  the same way (katex, postcss-selector-parser, source-map-js); one in
  sprintf-js, a build-tooling dependency with no patched release, is ignored
  by id until one exists.

### Fixed

- **Zoom never re-paginates** (#318). Pages could not be reproduced breaking
  differently by zoom level; a new CI check re-paginates the user guide at
  several zooms in Edit and Read and fails if any block moves page.

## [0.11.10] - 2026-10-03

### Added

- **Troubleshooting → Report a problem.** Builds everything we need to look
  into a bug — app and system versions, how the open book is set up (never
  its text), and the app's recent log, with your home folder redacted —
  shows it in full, and copies it or opens a prefilled GitHub issue. Nothing
  is sent until you submit the issue. Every error toast and the
  unsaved-changes dialog link to it.
- **Troubleshooting → Sync.** A new tab for a book whose online backup keeps
  failing. It leads with *Reconnect GitHub* for the expired login that makes
  every backup fail with a sign-in error (signs you in again; books and
  history untouched), then, for the open book:
  - *Repair online backup* — the same repair offered in "Where your work is
    kept".
  - *Scorched earth* — the last resort. Copies the whole folder to a backup in
    the app's data folder (kept, never deleted), deletes everything in the
    folder, downloads a fresh copy from online, then copies your files from the
    backup back on top (everything except the old history). Your files win;
    files only the online copy has stay. The book is closed as the final step.
    Asks once before it runs.

### Changed

- **Troubleshooting opens on Logs.** Logs is now the first and default tab,
  ahead of Diagnostics and Sync.
- **The desktop app serves itself in-process.** The window's requests are
  answered by the app directly; there is no longer a local HTTP server, port,
  session token or proxy. Nothing else on the computer can reach the app's
  internals, and long operations such as downloading a large book from GitHub
  no longer time out after five minutes.
- **One Chromium launcher.** `gutterpress build` finds Chrome through
  `CHROMIUM_PATH` (or the usual install locations) and launches it itself;
  `puppeteer-core` is no longer a dependency. `PUPPETEER_EXECUTABLE_PATH`
  still works as a deprecated alias.
- **Plugins load with a plain import.** Installing an extension still pins an
  exact version, verifies every tarball and vendors its full dependency tree;
  loading it is now an ordinary `import()` of that vendored copy. The receipt,
  snapshot and import-rewriting scheme that re-verified the tree on every
  load is gone.

### Removed

- **`gutterpress lint` and `gutterpress audit`.** Both duplicated `validate`:
  use `gutterpress validate <dir> --only source.stylelint` and
  `gutterpress validate <dir> --category asset --phase pre`. The library no
  longer exports `runLint`.
- The `GUTTERPRESS_CHROMIUM` and `GUTTERPRESS_PREVIEW_INCREMENTAL`
  environment variables (undocumented).

### Fixed

- **Open book from GitHub** no longer fails on a large repository with
  "A request to the app's internal server failed. TypeError: fetch failed".
- **Sync tools work.** Repair and Scorched earth used to be refused with
  "path is outside the open book"; they now act on the open book.
- Errors from the app's own routes read as a sentence instead of a raw
  `{"message": …}` blob.
- **Book settings fills the window.** Like the start screen, it takes over
  the whole app view instead of squeezing into a side panel; close it with
  the X or Esc to return to your book exactly as you left it.

## [0.11.9] - 2026-10-01

### Added

- **Export is part of Publish.** The Export button is gone; *Publish* is the
  one blue action. Its wizard starts with the format (PDF or website), then
  always saves to a folder on this computer first — `dist` inside your book
  by default, or any folder you choose, remembered in the manifest — and
  only then sends that same file to the online destinations you pick. A
  website export now really writes a folder on the desktop. "Save as
  template" moved to *Setup → Details*.
- **Page navigation and zoom live on the preview.** The preview pane has its
  own strip, like the editor's, with the page picker and a zoom menu that
  shows the current level. The top toolbar keeps only Edit/Read, Focus,
  Setup and Publish.
- **One-click tool installs.** *Troubleshooting → Diagnostics* now offers an
  Install button for Ghostscript and qpdf wherever the computer has a
  package manager Gutterpress can drive (apt, dnf or pacman via the system
  password prompt; Homebrew; winget), and a Download button otherwise. The
  manual commands stay under "Install manually".
- **Logs tab actions.** *Open folder* reveals the log folder in your file
  manager; *Clear logs* (asks once) deletes every log file.
- **About is its own tab** on the start screen, between Help and
  Troubleshooting, with the versions and the update check.
- **Repair online backup.** When online backup keeps failing, *Where your
  work is kept* now offers one button that fixes it. Repair downloads a fresh
  copy of your book's online history and puts it under the files on this
  computer: your files here stay exactly as they are and win over the online
  copy, anything only the online copy has is brought back, and the old history
  is kept aside (never deleted) in the app's data folder. Then a version is
  saved and backed up. It asks once before it runs and says exactly what it
  will do.

### Fixed

- **Picking a chapter moves the preview too.** Choosing a file from the
  Chapter list in Focus, or from the Files tab, now scrolls the preview to
  that chapter's first page instead of leaving it where it was.
- **A damaged version only this computer had now says so.** Sync reported it
  as "didn't complete — please try again", which could never help. It now
  says the history can't be read and points at Repair online backup.

## [0.11.8] - 2026-10-01

### Changed

- **Save lives in the editor.** The Save button left the top toolbar; the
  editor toolbar's Save is now a labelled button that turns blue when you have
  unsaved changes and quietly says "Saved" when you don't. Ctrl/Cmd+S still
  saves.
- **Book settings is now "Setup".** The toolbar button has a tools icon and
  the word Setup, so it's easier to find.
- **A quieter problems indicator.** The status bar shows a small badge — an
  icon and a count — instead of the PROBLEMS strip. Click it to open the same
  problems panel as before.
- **Pick a chapter while focusing.** In Focus while editing, the slim bar has a
  Chapter list of your book's files, so you can switch without leaving Focus.
- **Open book… replaces the old Books tab buttons.** The bottom of the Books tab
  now has just Open book… and New book. Open book… asks where the book is —
  on this computer or on GitHub — and takes you to the right place. The
  welcome screen is still one click away from Help.
- **Help is just help; Troubleshooting has the rest.** The start screen's Help
  tab now holds only how-to guidance and keyboard shortcuts. A new
  Troubleshooting tab has three sections: Diagnostics (what your computer has,
  and a button to copy the details when you ask for help), Logs, and About
  (version and update check). The separate Logs tab is gone.
- **The user guide and examples come with the app.** On first launch the
  desktop app copies the Gutterpress User Guide (with Getting Started) and the
  example books to Documents/Gutterpress, where they show up under Discovered
  books. Your copies are never overwritten.

## [0.11.7] - 2026-10-01

### Changed

- **Focus works while writing and while reading.** Focus is now an on/off
  switch beside Edit and Read. It hides the left panel, the status bar and the
  toolbars, leaving only your writing and pages plus a slim bar with Edit/Read,
  Exit focus and (while reading) page navigation. After a few seconds the bar
  slides up until only its edge peeks out at the top of the window; point at
  it and it slides back down. Press Esc to leave Focus — it works even after
  you've clicked into the pages — and your layout comes back exactly as it
  was. The Ctrl+Shift+F shortcut is gone; use the Focus button and Esc.
- **Back up now and Save a version now live in "Where your work is kept".**
  The separate backup button in the status bar is gone. Open the dialog from
  the save status to back up online or save a version. Save a version now is
  always beside See previous versions, and saving when nothing changed simply
  says there's nothing new to save.

### Fixed

- **Online backup no longer gets stuck failing with "merge failed".**
  Closing Gutterpress while a backup was saving could leave an empty file in
  the book's version history. Every later backup then failed the same way,
  because the damaged file was never rewritten. Gutterpress now waits for
  version-history work to finish before it quits, and writes those files in a
  way an interrupted save can't damage. Books already affected repair
  themselves on the next backup. If a damaged file can't be repaired, the
  message now says the version history can't be read instead of asking you to
  try again.

## [0.11.6] - 2026-09-30

### Changed

- **"Where your work is kept" explains saving, versions and online backup.**
  Clicking the save status now opens a short dialog in plain words: your
  writing is saved on this computer as you type; a version is a saved copy
  you can go back to (and how many files changed since the last one); and
  whether the book is backed up online. Each part has the one button that
  helps, such as Save a version now, Start keeping versions or Set up online
  backup. The status bar and backup messages use the same words, and a
  manual "Back up online now" updates the dialog right away.
- **Books open ready to write.** Opening a book for the first time now shows
  Edit — the editor beside the page — with the left panel open, instead of a
  lone cover page. A layout or panel choice you have already made still wins.
- **Book settings sits beside your book.** It docks on the right, so the
  preview stays in view and updates as you change fonts and colors. Design
  settings have plain names ("Text color", "Code font", "Line spacing") with
  the CSS variable shown underneath, and the font pickers match the other
  fields. On a window narrower than 900px it still covers the window.
- **A clearer toolbar.** The Edit, Read or Focus button you picked stays
  highlighted — it used to look disabled right after you clicked it — and
  each one says what it shows. Export is the one main button, with Publish
  beside it as a secondary one. The first time you enter Focus in a session,
  a note says how to get back.
- **Formatting extras in plain words.** The Features tab leads with the
  built-in extras and what to type for each. npm packages and plugin files
  are under Advanced, and npm is only searched once you open it.
- **Turn on version history from Connections.** A book kept in a plain folder
  now gets a button to start keeping previous versions on this computer.
- **A steadier editor toolbar.** Every insert action is in one Insert menu, so
  the toolbar keeps its shape when the left panel opens, and "…" appears only
  for what doesn't fit.
- **Creating a book takes three short steps** — name, template, then print
  and save — with the Create button always in view and a check mark on the
  cards you chose.
- **Left-panel tabs show their names,** and a file's rename and delete buttons
  appear when you point at or tab to its row.
- **It's called a book everywhere.** Book settings, New book, the Books tab and
  the app's messages now say "book" instead of mixing in "project".
- **The name-and-email notice waits until it matters.** It appears for books
  with version history once you save a version or start a sync, and says what
  it is for in plain words.

### Fixed

- **The preview no longer re-breaks pages when you zoom.** Zooming used to
  move some paragraphs onto a different page at certain zoom levels (for
  example 50% versus 25%). Zoom now only changes how big the pages look, never
  where they break (#318).
- **Clearer save status.** The status popover now separates your edits
  ("Saved on this computer"), version history ("Last version saved 3 days
  ago") and the online backup, instead of "Saved" next to "Latest version 3
  days ago". The status bar says "Edits saved".
- **Readable editor suggestions.** The list that opens when you type `@` (and
  in CSS files) follows the light or dark theme, keeps text readable on every
  row and no longer cuts labels off.
- **The zoom and view menus look like menus** — one panel with plain rows and
  a quiet check on the current choice, in light and dark themes.
- **Messages from version history, sync, GitHub and new-book creation say
  "book" too.**
- **The Problems list no longer covers the left panel.** It opens as a row of
  its own above the status bar, keyboard focus moves into it, and a book with
  no problems just says so — after it has been checked, not before.
- **The toolbar and status bar narrow gracefully.** Publish and Export keep
  their labels on a 900px window, previous and next page stay available at
  800px, and the save status stays visible.
- **The preview stays fitted to its pane.** A slow page measurement no longer
  resets the zoom to 100% about ten seconds after a book opens.
- **On a narrow window the left panel stops at the status bar,** so its New
  book button is no longer hidden, and closing the panel with Esc is
  remembered.
- **Esc closes the Settings, Help and Logs page.** It could only be closed with
  its X button. Esc still does nothing while you are typing in a field.
- **In-app Help matches the app.** It no longer points at a toolbar Open
  button, a Single / Two-page toggle or a Ctrl+O shortcut that do not exist.
- **Easier to read and click.** Editor line numbers have enough contrast to
  read comfortably, the status-bar settings and help buttons are larger click
  targets, and the status-bar gear is now named "App preferences" so it is
  not confused with the toolbar's Book settings gear.
- **Welcome screen polish.** The book search box uses the normal font, the
  "No recent books" hint is easier to read, and the version label is hidden
  instead of showing "vunknown" when the version is unavailable.

## [0.11.5] - 2026-09-29

### Fixed

- **Sync failures record the step and original cause.** Technical details now
  include a run ID, runtime version, push mode, elapsed time, and a final
  outcome for every completed attempt. Merge, checkout, snapshot, and fetch
  errors retain their diagnostic details with credentials removed. Background
  errors also carry the log path to the status pill.
- **Unreadable conflict files no longer disappear into another merge error.**
  Sync preserves the original read failure. Unsupported merges are only
  reported as unrelated histories after checking that no common history exists.
  Invalid retry settings cannot create an unbounded retry loop.

## [0.11.4] - 2026-09-28

### Fixed

- **The Publish window lays out properly again.** On a destination that
  offers a choice of what to publish, such as Google Drive, the PDF and
  Website options stretched their round buttons across the whole row and
  squeezed the descriptions into a narrow column, and the window scrolled
  sideways, cutting off its left edge. The options now read as normal rows,
  text boxes fit inside the window, and buttons in the middle of the window
  such as "Save settings" and "Cancel" match the rest of the app.

## [0.11.3] - 2026-09-27

### Fixed

- **Sync keeps both versions of a picture inside a folder.** When a picture,
  or any other file that can't hold review marks, changes both on this
  computer and online, sync keeps your version in place and saves the online
  one beside it (`cover.online.png`). That only worked at the top of the
  project. The same clash inside a folder, such as `images/cover.png`,
  stopped every sync with "Syncing didn't complete… please try again", and
  trying again never helped. Both versions are now kept wherever the file
  lives.
- **The sync log says why a push failed.** When the online copy refused this
  computer's changes, the log under Previous versions → Technical details
  recorded nothing about why, so a sync that failed the same way every few
  minutes left no clue. It now records the reason the online copy gave, such
  as GitHub's "push declined due to email privacy restrictions".

## [0.11.2] - 2026-09-27

### Fixed

- **The preview live-reloads an extension folder outside the book.** An
  `extensions:` entry that points at a folder by path — typically a working
  copy of a published extension, checked out next to the book while you
  develop it — was watched only as the folder itself, so editing its CSS or
  its plugin never rebuilt the preview. The preview now watches the files the
  book reads from that folder: its `package.json`, its markdown-it entry, and
  its declared stylesheets with the fonts, images and `@import`s they
  reference. The workflow is written up in
  `docs/local-extension-development.md`.

## [0.11.1] - 2026-09-25

### Added

- **Auto-save can be turned off.** Settings → Saving has a "Save edits
  automatically" switch, on by default. It replaces the seconds field #274
  removed, which could never turn auto-save off (0s still saved). Without an
  off switch, every edit reached disk half a second after typing stopped, so
  the toolbar Save button was greyed out and had nothing to do. With the
  switch off, typing no longer writes the file. The toolbar Save lights up
  while anything is unsaved, the status bar reads "Unsaved changes", and
  edits are written when you press Save or Ctrl+S. Leaving a file with
  unsaved changes (switching files, books or projects, closing the project,
  or closing the window) asks Save / Don't Save / Cancel. Don't Save throws
  the edits away, including their crash-recovery draft, and Cancel stays
  where you are. The window-close prompt is shown before the close gate's
  save timer starts, so it can wait as long as you need. Crash-recovery
  drafts still cover unsaved edits. The preview renders from the saved file,
  so it updates when you save. Turning the switch back on saves anything
  still pending.

## [0.11.0] - 2026-09-25

### Changed

- **Each extension's CSS is in its own cascade layer.** The built document
  wraps every extension's stylesheets (and a plugin's `css` export) in
  `@layer ext.<name>`, in `extensions:` list order, after core's
  `gp.marker`/`gp.vocab` layers and before the book's own `styles:`, which
  stay unlayered. Precedence is therefore exactly the list order: an
  extension can no longer jump the queue by leaving its CSS unlayered (a
  starter look's bare `body { font-family }` used to beat a layered package
  look installed after it), and the book's own rules beat every extension
  at any specificity, by construction. An extension's own `@layer`s nest
  inside its layer and keep their order. Extension authors need no layer of
  their own; the plugin template's `@layer` wrapper is gone.
- **`gutterpress new` no longer applies a look.** A new book has
  `styles/book.css` and nothing under `extensions:`; add a look when you
  want one (`gutterpress ext add clean-book <book> --look`). The same holds
  for adopting an existing folder.

## [0.10.11] - 2026-09-23

### Added

- **A non-blocking `bun audit` in CI.** `ci.yml`'s new `security-audit` job
  runs `bun audit` on every push and pull request with
  `continue-on-error: true`. It is a visibility surface, not a gate: the
  current baseline is 35 advisories (23 high, 10 moderate, 2 low), 24 of them
  transitive through `electron-builder`, which no PR author can fix from this
  repo without a major `electron-builder` bump. The point is that the number
  appears in every run's log, so a new advisory is noticed. #287 tracks
  burning the baseline down and flipping `continue-on-error` off. (#286,
  #281)

- **`installer-asset-names.test.ts` also checks `packages/cli/README.md`.**
  The guard exists because release asset names and installer instructions
  diverged once and every download 404'd; it then happened again in a README
  the guard did not cover, shipping 404ing instructions against v0.10.10.
  (#286)

### Fixed

- **The release workflow's test gate now installs from the lockfile.**
  `release.yml`'s `test` job ran a plain `bun install`, so the one job that
  authorises a release could test a dependency tree other than the one
  `bun.lock` describes — the gap #286 closed across `ci.yml` but not here.
  The `version` job's plain install stays: it deliberately regenerates the
  lockfile after bumping the package versions, and says so in place. (#290)

- **A marker attribute the author already spelled `data-…` is no longer
  prefixed twice.** `@page data-augmented-ui="tl-clip"` rendered as
  `data-data-augmented-ui="tl-clip"`, so the selector the author wrote never
  matched; a key that already begins with `data-` is now set verbatim, and a
  key without it is prefixed exactly as before. (The issue reported these
  attributes as silently dropped — they were carried through, just under the
  wrong name.) (#280)

- **`bun install` in CI is `--frozen-lockfile` everywhere.** All six installs
  in `ci.yml` now fail if `bun.lock` is out of sync with `package.json`,
  matching what `pages.yml` and `release.yml`'s build and publish jobs
  already did — so a `package.json` edit that forgot to regenerate the
  lockfile is caught at PR time instead of at the release gate. (#286, #283)

- **`brew install` and `scoop install` serve 0.10.10 again.**
  `package-managers.yml` had failed on every run since 0.8.3: the commit job
  checks out and then downloads the generate job's artifact, and
  `download-artifact` overlays rather than replaces, so the previous
  version's `packaging/winget/` directory survived beside the new one and
  `--check` correctly rejected the tree as carrying unexpected winget
  manifests. The commit job now clears the generated trees before the
  download. The eleven-release backlog was cleared in the same change by
  regenerating `Formula/gutterpress.rb`, `bucket/gutterpress.json`,
  `packaging/package-manager-assets.json` and the winget manifest from the
  published v0.10.10 `SHA256SUMS.txt`, verified by an independent `--check`.
  No release has exercised the workflow fix yet. (#286, #285)

### Documentation

- **Docs no longer claim automation and verification that do not exist.**
  Two passes: a mechanical correction of drift against the 0.10.10 release
  (#278), and a set of claims that needed a decision rather than an edit
  (#279) — CONTRIBUTING.md described `bun audit`, Dependabot and lock-file
  enforcement that were not wired up, and both engine docs cited a
  `bun run spikes` harness that was deleted with the pre-native-engine
  scaffolding. The measurements are kept, since they were real when taken
  against Chrome 151.0.7922.75, but they are no longer presented as
  continuously re-verified.

- **The claims #286 made false, one day after #279 documented them, are
  corrected.** `packaging/README.md`'s known-gap callout said the committed
  metadata was "still at 0.8.3"; it now records that the metadata was
  repaired by hand and that the automated dispatch has still never been
  observed working end-to-end, which is what the caution was always about.
  CONTRIBUTING.md's three "not yet automated" passages now describe the
  `security-audit` job and the frozen-lockfile installs that exist, including
  why the audit is deliberately non-blocking. CLAUDE.md's list of `ci.yml`
  jobs gains `security-audit`; nothing in CI still runs eslint, and that part
  stands. The two remaining "re-run `bun run spikes`" comments
  (`packages/cli/src/engine/shared/cdp.ts`, `.github/workflows/release.yml`)
  now match the engine docs: the harness would have to be rebuilt before a
  milestone bump could be re-measured.

## [0.10.10] - 2026-09-18

### Added

- **Switch which copy of a project you're working on, from Settings →
  Saving.** The Saving & recovery group now shows the copy (git branch) the
  open project is on and, when more than one exists, a picker to switch to
  another. Opening Saving checks online first, so a copy pushed from another
  machine — or a branch opened for you as a pull request — appears without
  dropping to a terminal to fetch it; when that check can't run, the list
  says so rather than quietly looking complete. Copies that exist only online
  are listed and marked "(online only)"; switching to one creates it locally
  and sets it to track the remote. Creating a brand-new copy is still out of
  scope.
  Uncommitted edits are saved as a version first, so nothing typed is lost
  and the switch never forces an overwrite; a file that changed on disk right
  as the switch started is reported as a friendly error instead. Auto-backup
  and the automatic-versions timer pause for the moment of the switch and
  resume after. The editor reconciles its open file the same way a version
  restore does, and a crash-recovery draft from the copy just left behind is
  cleared for any file the switch changed, so it can never be offered over
  the new copy's version of that file. The author-facing word is "copy" —
  the existing online-backup switch is unaffected, since it already reads
  "Keep this project backed up online". (#273)

- **An extension discovery surface: `gutterpress ext search` searches npm, and
  the desktop can too.** npm already is the registry, so there is no curated
  index and nothing to register: an extension tags itself `gutterpress` in its
  package `keywords`, and the markdown-it ecosystem's own `markdown-it-plugin`
  tag finds every plain plugin (which works in Gutterpress unchanged).
  `gutterpress ext search [query]` queries the registry on demand (never at
  build/preview time) and prints each match's `name@version`, which kind it is
  and its description, ending with the `ext add` command that installs it.
  `GUTTERPRESS_NPM_REGISTRY` points search AND the installer at a private
  mirror (http(s) only), and the installer now accepts tarballs only from the
  configured registry's own origin rather than a hard-coded host. The
  desktop's Features view has a "Find more on npm" box under the bundled
  "Turn on" rows, searched once that view mounts and on every query; a fetch
  failure is one quiet line, never a modal, and never blocks the local
  extension list. Publishing an extension is `npm publish` with the keyword.
  (#246)

### Fixed

- **A shared `--out` directory no longer lets a pdf build overwrite the html
  build's `book.html`.** `gutterpress build --format html --out ./_site`
  followed by `gutterpress build --format pdf --out ./_site` used to copy the
  pdf build's whole staging directory over `./_site`, replacing the html
  build's `book.html` (viewer script + relative links intact) with the pdf
  build's own staged copy (no viewer script, and since #263 no relative
  hrefs) — silently breaking the published site. A `pdf`/`pdfx` build into a
  `--out <dir>` now delivers only its own PDF; `book.html`, `index.html` and
  assets already published there are left untouched, and
  `BuildRunnerResult.htmlPath`/`fingerprintPath` are `null` for that build
  since nothing else was delivered. `--format html` and the `project`
  (manifest-default `dist/<slug>/`) target are unchanged. (#270, #271)

### Changed

- **`package.json` is the extension manifest; `gutterpress.json` and
  `theme.json` are gone.** A package maintainer is no longer asked for a
  second, Gutterpress-specific manifest: the standard `package.json` describes
  an extension. npm's own `name`, `description`, `author`, `keywords` and
  `main` are read as-is — `main` IS the markdown-it plugin of a folder
  extension — and everything Gutterpress-specific lives under one optional
  `"gutterpress"` key (`styles`, `markdown`, `snippets`, `components`,
  `tokensFile`, `preview`). A plain markdown-it plugin package therefore needs
  nothing at all to load as an extension, a look needs `gutterpress.styles`,
  and a component library needs `main` + `gutterpress.styles`. There is no
  implicit `theme.css` any more: a look declares its sheets. A folder still
  carrying a `gutterpress.json` or `theme.json` fails to load with a message
  that names the file, says it is no longer read, and prints the package.json
  that replaces it. `.zip` / `.css` / URL imports still work on an old package
  — `theme.css` is still the anchor — and now write a package.json into the
  landed copy (keeping whatever fields the source had, with the name taken
  from the folder) so what lands always loads. The built-in looks and both
  `gutterpress new --kind plugin|theme` scaffolds ship a package.json. (#276)

- **One CSS gate, not two.** `gutterpress build` used to run its own
  print-safety CSS check (a separate lint gate) and then run the identical
  check again one phase later as pre-build validation's `source.stylelint`
  check, printing every finding twice. The CSS print-safety check (remote
  URLs, rasterizing effects, page-containment) now runs exactly once, as
  `source.stylelint` inside pre-build validation. `--skip-lint` and
  `config.lint.enabled: false` now disable just that one check instead of a
  whole separate phase, and no longer make the build exit with code `2` on a
  print-safety error — that finding now fails the build the same way every
  other pre-build validation finding does (exit `1`), matching the exit-code
  contract standalone `gutterpress lint` already used. An unreadable
  configured stylesheet is now an error finding of `source.stylelint`
  (file + message) instead of being silently skipped. Standalone
  `gutterpress lint` now prints and counts every finding `checkCss` returns,
  including `printsafe/page-containment` ones it previously dropped despite
  the CLI README documenting `lint` as covering page-containment risk. (#272)

- **Docs: the exact-fit boundary's engine question is answered — no CSS lever,
  no fix.** #268 asked whether the viewer's Multicol fragmentainer could carry
  print's sub-pixel tolerance so `docs/fixtures/exact-fit-boundary` reads
  CLEAN instead of EXACT-FIT BOUNDARY. Re-tested at the most surgical layer
  available (a `calc(var(--gp-content-h) + Xpx)` bump on `.gp-strip`'s actual
  fragmentainer height, leaving the `--gp-content-h` custom property every
  other consumer reads untouched): `X ≥ 0.36px` does flip the fixture clean
  with every other registered gate fixture's page count unchanged, but it is
  not shipped — it fails an existing invariant test (`zoom.test.ts`) the
  moment `X > 0`, and this repo's registered fixtures are all US Letter, so a
  clean run here cannot rule out the same failure this project already has on
  record for a fixed epsilon: matching one page geometry, not generalizing to
  another. `docs/engine/ENGINE.md` §4 records the full experiment table;
  `docs/known-limitations.md` §4 and a draft upstream Chromium report
  (`docs/engine/chromium-bug-drafts/exact-fit-multicol-vs-print.md`) record
  the conclusion. The gate's EXACT-FIT BOUNDARY outcome (#261) stays the
  accepted, permanent classification for this shape of divergence — no
  allowlist entry, no shim. (#268)

- **Desktop Settings → Saving is two switches, not five controls.** "Keep
  previous versions" and "Keep this project backed up online" (renamed from
  "Keep an online copy up to date") are what's left of a group where three of
  the five old controls did less than their labels said: autosave delay could
  not turn autosave off, the crash-recovery toggle removed a safety net for
  nothing, and the quiet-period minutes field was dead on any project that
  can sync (a sync commits every 2 minutes regardless). The online-backup
  switch now shows only for a project that can actually sync — a local-only
  project or the start screen gets one status line pointing at Accounts
  instead of a switch that would do nothing — and is disabled with a hint
  when previous versions is off, since a backup with nothing to push isn't
  one. The group's Reset now resets the whole group in one call. (#274)

### Removed

- **Autosave delay and the crash-recovery toggle are no longer settings.**
  `editor.autoSaveDelay`, `editor.crashRecovery`, and the quiet-period
  `versionHistory.autoSnapshotMinutes` are deleted from the settings schema,
  defaults, and the `Platform` contract — deleted, not deprecated, with no
  compatibility shim. The editor's disk save stays a fixed 500ms after the
  last edit and its crash-recovery draft a fixed 1000ms; both were already
  effectively unconditional in practice (a 0s "delay" was never actually off,
  and turning recovery off only removed a safety net). A settings file still
  carrying the old keys loads cleanly — the generic settings merge now drops
  patch keys the current schema doesn't declare, instead of carrying them
  forward forever. (#274)

## [0.10.9] - 2026-09-12

### Changed

- **One extension rail: `extensions:` replaces `plugins:` and the theme
  commands.** A markdown-it plugin, a look (stylesheets), and a component
  library carrying both plus snippets and a catalog are all one thing — an
  extension — listed as bare specifiers under the manifest's `extensions:`
  key and added one way, `gutterpress ext add`. The form of a specifier says
  what it is: the five bundled features (`markdown-it-mark`, `markdown-it-sub`,
  `markdown-it-sup`, `markdown-it-abbr`, `gutterpress-gfm-alerts`) resolve to
  the copies compiled into Gutterpress; `./x` and `../x` are folders or plugin
  files referenced in place, never copied; anything else is an npm package,
  and `name@version` pins it — one that ships a `gutterpress.json` is read
  exactly like a folder, stylesheets and snippets included. The list order
  is the load order: a later entry's markdown runs after earlier ones and
  its CSS wins ties, and the project's own `styles:` always load last —
  reordering the list is how you adjust the cascade, so `priority` is gone. The object form (`use:` with
  `options`, `export`, `enabled`) exists only for an entry that needs more
  than its specifier. A manifest still carrying `plugins:` or `priority`
  fails with its own entries rewritten the new way. (#265)
- **Looks are extensions, not a separate rail.** `gutterpress theme apply`,
  `import`, `revert`, `remove` and `gutterpress plugin add` are gone;
  `gutterpress ext list`, `add`, `remove`, `enable`, `disable` is the one verb
  set, and the desktop's Look and Features views are two views over that one
  list. There is no "active theme": any number of looks can be on at once, in
  list order. The three built-in looks are copied into `extensions/<id>/` on
  use (`gutterpress ext add clean-book --look`, or the Look view) so a book's
  look is its own editable files, never a hidden dependency on the installed
  Gutterpress version; `gutterpress new` does the same for its starter look.
  A `.zip`, `.css` or URL import lands in `extensions/<id>/` too. The
  `themes/` folder convention retires with the rail. (#265)
- **The preview/print parity gate measures an exact-fit boundary instead of
  failing on its consequences.** When the viewer and the PDF disagree on a
  heading's page, `scripts/native-parity-gate.ts` now finds the first page
  whose last line they disagree on and measures that line's slack in both
  fragmenters. Opposite fit outcomes within 1px of each other — print keeps
  a line whose box ends at the column bottom, the preview lays it 0.4px lower
  and pushes it, and `orphans`/`break-before: avoid` then walk the heading
  onto the next page — are reported as an EXACT-FIT BOUNDARY with the
  numbers, and the fixture passes with that outcome; the downstream
  divergences are listed, not counted. Anything else fails as before, and
  the allowlist stays empty. `docs/fixtures/exact-fit-boundary` pins the
  #268 boundary; `docs/native-parity-gate.md` describes the three outcomes.
  (#261, #268)

### Removed

- **`engine`, `--engine` and `engineStyles` are gone.** Gutterpress has one
  pagination engine, so the switch selected nothing, and `engineStyles.native`
  only ever appended to the end of `styles:` — list position says the same
  thing. A `manifest.yaml`, `gutterpress.json` or `theme.json` that still
  carries either field fails with a message naming the replacement: delete
  `engine`; move the `engineStyles` entries to the end of `styles`. Nothing
  about the built book changes for a manifest that makes that move — the
  resolved stylesheet list is identical. (#266)

### Fixed

- **A relative link no longer bakes the build machine's temp path into the
  PDF.** `[constitution](docs/constitution.md)` used to become a link
  annotation to `file:///tmp/gutterpress-build-<random>/docs/constitution.md`
  — dead for every reader, and different bytes on every build. A PDF has no
  files beside it, so no relative target can be opened from one: `pdf` and
  `pdfx` builds now drop the `href` of every relative link before print (the
  link text stays; `#anchor`, `http(s)`, `mailto:` links are untouched; an
  empty, `?query` or `//host` href resolves against the same temp path and is
  dropped too; `--format html` output is unchanged). Two builds of the same sources now
  differ only in their dates and trailer `/ID`. A link whose href is dropped
  no longer matches `a[href]` / `:any-link` styling in the PDF. The new
  pre-build check `source.links.dangling` warns, with file and line, about
  each affected link — a link to another chapter file of the same book
  included, since the renderer maps none to an in-document anchor. (#263)
- **`gutterpress lint` names every risky print effect.** It printed only a
  count ("35 risky print properties found"); now each finding is listed with
  its file and `line:col`, the same way errors are, so an author can read
  WHICH selectors rasterize text — and so sit outside the render-parity
  gate's coverage. The line promising that "the validator will check for
  actual rasterized pages after PDF generation" is gone: post-build
  validation runs only for `--format pdfx`, and its rasterized-pages check
  only catches fully flattened pages, never a filtered card on a normal
  page. `filter: none`, `clip-path: none`, `transition: none`,
  `animation: none`, `will-change: auto`, `mix-blend-mode: normal` and
  `background-blend-mode: normal` are no longer reported — a property at its
  initial value does nothing, and `filter: none` is exactly how a book
  suppresses an earlier filter, so such a book can now reach zero findings.
  The same table covers the `@page` margin-box check (`box-shadow: none`,
  `outline: none`, `rotate: none` and the other keyword resets are no longer
  reported as dropped declarations) and the page-containment check
  (`will-change: auto` is no longer a stacking context; `overflow:
  revert-layer` no longer clips). (#259)

## [0.10.8] - 2026-09-03

### Added

- **A plugin and a theme are the same thing now: an extension.** Both are a
  folder with a `gutterpress.json` that says what it carries — `styles` for
  stylesheets, `markdown` for a markdown-it plugin, `tokensFile`, `snippets`,
  a `preview` image, a name and description. Nothing about the old shapes
  stopped working: a theme folder with `theme.json` is read exactly as before,
  and a `plugins:` entry may now name a folder instead of a `.js` file. What
  changes is that one package can finally carry both halves, which is what a
  component library actually is. (#241)

- **Plugins can declare their own markers.** A plugin exports
  `markers: { sidebar: {...} }` and `@sidebar` becomes an author marker with
  the same behaviour core's own markers have — attributes, nesting,
  continuations, editor source mapping. Every component plugin used to
  reimplement that parsing by hand. A declared marker that collides with a
  core word fails the plugin load rather than silently shadowing it; an
  unknown marker warns; one marked deprecated warns and is stripped. (#240)

- **Extensions can ship snippets.** An installed extension's snippets appear
  in the snippet picker beside your own, grouped under the extension's name
  and read-only. Uninstall the extension or switch themes and they are gone
  from the next listing — there is nothing to clean up. A snippet of your own
  with the same name always wins. (#242)

- **One Extensions surface: Look and Features.** The theme grid and the
  plugins panel were two panels doing the same job — bring something into this
  book — with no shared vocabulary. Project settings now has a **Look** tab
  (cards with previews; applying one replaces the active look) and a
  **Features** tab (enable toggles, validation, versions), over one controller
  and one model. A look whose package also carries a markdown plugin shows a
  "+ features" badge. (#243)

- **`gutterpress new --kind plugin` scaffolds a runnable extension package.**
  The on-ramp for an extension author used to be a five-line snippet and a
  pointer to a 1,800-line plugin in another repository, immediately followed by
  a warning not to copy it. `--kind plugin` now writes a complete package
  instead: a `gutterpress.json`, a `plugin.js` carrying one DECLARATIVE
  container (a `markers` table, #240) and one hand-written markdown-it rule so
  the line between the two is visible, component CSS with its public tokens at
  `:root`, an insertable snippet, and a `test/` folder whose `fixture.md` →
  `expected.html` suite runs with `bun test` from the moment it is created.
  The scaffolded README states which conventions are load-bearing and why —
  the class prefix (the package claims its own; `gp-` belongs to core), why a
  plugin may not `import` from `gutterpress` at runtime, and why its CSS
  declares its own cascade layer. Its test suite enforces the prefix rules,
  which nothing in Gutterpress checks for you. `--prefix` picks the prefix
  (default: the package slug). (#245)

- **`gutterpress new --kind theme` scaffolds the layered CSS architecture.**
  Core's three built-in themes are ~60 lines each and style bare elements;
  the first book that needs components outgrows one in a week and then
  re-derives the same six-file arrangement from scratch. `--kind theme` writes
  it: `tokens.css` / `base.css` / `components.css` / `page-templates.css` /
  `page-rules.css` / `book.css`, each opening with its own **OWNS / MUST NOT
  CONTAIN** contract header — the rules from
  `docs/contextual-cascade-principle.md` moved INTO the files so they travel
  with the code — plus `components.yaml` as the catalog stub. The
  `@layer tokens, base, components, templates, pages, book;` order is declared
  once, in the sheet that loads first, and one worked component (a callout)
  demonstrates the token pattern end to end: a `:root` default, a component
  consuming bare `var()`, and a chapter-scoped override that resets it. It is
  a valid multi-sheet extension, so `gutterpress theme import` + `apply` wire
  all six sheets in cascade order. (#233)

  Both kinds share `new`'s existing `--dir`/`--folder`/`--author` handling.
  Flags that describe a BOOK (`--preset`, `--targets`, `--template`, the
  `--page-*` trim flags, `--git`) are REJECTED for an extension rather than
  silently ignored, and `--prefix`/`--description` are likewise rejected for a
  book; the check reads raw argv, so a flag's default never trips it.

### Fixed

- **A plugin loaded as an extension FOLDER kept its styles but lost its
  markers.** `plugins: - path: <folder>` (#241) read the folder's
  `gutterpress.json`, loaded its `markdown:` entry and resolved its
  stylesheets — but dropped the module's `markers` export (#240) on the floor.
  Every declared marker of such a plugin silently did nothing: `@callout`
  parsed as an ordinary paragraph, with no warning, while the identical module
  referenced as `path: <folder>/plugin.js` worked. The two load paths now
  produce the same loaded plugin. (#240, #241)

- **`gutterpress validate` now sees plugin CSS.** Since plugin stylesheets
  became files, validate and the build's preflight gate had no idea they
  existed — a print-safety problem in a plugin's CSS passed validation and
  turned up in the PDF. Both now check plugin stylesheets along with your
  own. (#262)

- **A build loads each plugin once, not twice.** The lint gate and the render
  each loaded and re-verified every plugin independently, so an npm-installed
  plugin's whole vendored tree was read and hashed twice per build. (#262)

## [0.10.7] - 2026-09-03

### Added

- **`> [!NOTE]` callouts are built in.** GitHub's alert syntax — `NOTE`, `TIP`,
  `IMPORTANT`, `WARNING`, `CAUTION`, matched case-insensitively — ships as the
  bundled **Callouts** feature. Turn it on from the recommended-features list
  and each renders as an unbranded `.gp-alert` box with a labelled title and a
  coloured rule, in core's own vocabulary so any theme can restyle it; the
  colour per type is an author-overridable `--gp-alert-<type>-color`. It is
  off by default, so a book that never asked for callouts keeps rendering
  `> [!NOTE]` exactly as it always did. The marker goes alone on its line, as
  on GitHub; anything that is not one of the five prints as an ordinary
  blockquote. Previously the user guide had to explain that this syntax "lives
  in a separate plugin" — it no longer does. (#237)

- **Theme authors can curate the Design panel with three CSS comments.** The
  desktop app's guided Design panel used to show every `:root` custom property
  a theme declared, bucketed by a heuristic into Fonts / Colors / Sizes / Other
  and labelled by de-hyphenating the name — so a theme with forty internal
  tokens gave a non-technical author forty fields, several of which they
  should never touch. A theme can now say what it means, in ordinary CSS
  comments placed right above a declaration: `/* @group Chapter openers */`
  puts the next token under that heading (named groups come first, in the
  order they first appear), `/* @label Accent color */` replaces the
  name-derived label, and `/* @internal */` hides the token from the panel
  entirely. Each directive applies to the next declaration only; other
  comments are ignored; the CSS itself is never changed. A theme with no
  annotations renders in the panel exactly as before. (#244)

- **Plugin CSS can be files, not just a string.** A plugin's `css` export
  was an opaque string: `gutterpress lint` never saw it, a `url()` to a font
  or image in it could not be embedded, and it could not `@import`. A plugin
  can now export `styles: ["./styles/components.css"]` — paths relative to its
  own file — and each file goes through exactly the pipeline your project's
  stylesheets do: assets inlined, local imports followed, print-safety
  checked. Same cascade position as before (after core, before your CSS). A
  listed file that is missing stops the build with an error naming the plugin,
  instead of silently rendering without it. `css` still works and now follows
  the files. (#238)

- **A theme can be more than one stylesheet.** A theme was defined as a
  single `theme.css`, so a real design system — tokens, base, components,
  page templates and engine furniture as separate sheets in a load-bearing
  order — could not be a theme at all. It had to be hand-wired into the
  manifest, where no theme UI could see, apply, preview, revert or switch it.
  A `theme.json` may now declare `styles: [...]` (paths relative to the theme
  folder, in cascade order), `engineStyles: { native: [...] }`, and
  `tokensFile`, the sheet whose `:root` the desktop Design panel edits.
  Applying wires the whole list as one block at the position the outgoing
  theme held, switching or removing a theme removes its whole block, import
  checks that every declared sheet exists and passes the print-safety rules,
  and `gutterpress theme apply` lists every sheet it wired. A `theme.json`
  without `styles` still means `["theme.css"]`, so every existing theme works
  unchanged. A declared path must stay inside the theme folder. Zip import
  still needs a `theme.css` to locate the package root; a folder import does
  not. (#239)

- **`gutterpress theme` — list, apply, import, revert, remove from the
  terminal.** Themes could only be applied or imported from the desktop app's
  Theme panel; a CI job, an agent, or anyone in a terminal had to hand-edit the
  manifest and copy folders, getting the cascade position right by hand. The
  five subcommands call exactly the code the desktop panel calls, so either
  route produces the same tracked, switchable result. `import` takes a folder,
  a `.zip`, a `.css` file, or an `http(s)` URL, and surfaces the same
  print-safety warnings the desktop shows. (#235)
- **A CSS ownership contract, checked by lint.** The rules about which
  stylesheet owns which properties lived in comments and an honour system. A
  project can now write them down in `.gutterpress/css-contract.yaml` (or
  point `validate.checks.source.cssOwnership` at a file): which properties
  and at-rules a sheet owns, which a sheet may not use, and which selectors
  it may not use unscoped. The new `source.css-ownership` check reports a
  `columns:` declared outside the sheet that owns it, a forbidden property,
  or two sheets claiming the same property, as warnings in the build log,
  `gutterpress lint`, and the editor's Problems panel. With no contract file
  the check reports nothing. (#232)

### Changed

- **The `@page` background workaround now knows when it expires.** Chrome
  152 paints an image referenced only from an `@page` rule; 151 and earlier
  dropped it, which is what the build's `<link rel="preload">` works around.
  The preload changes nothing on a fixed Chrome and still matters on the
  versions the engine accepts (148 and up), so it stays; its removal is now
  pinned to the engine's Chromium floor reaching 152, and the test that
  enforces that also re-measures the outcome on whichever Chrome runs it.

- **`engineStyles.paged` is gone from the manifest schema and types.** It was
  accepted, warned about, and ignored, and editor autocomplete kept offering
  it. A manifest that still carries it loads with the same one-line warning
  as before. The four legacy `css/*.css` stylesheet fallbacks are now marked
  as legacy in the source-files guide and the schema reference; their
  behaviour is unchanged. (#234)

- **Plugin `priority` is explained the way you will actually use it.** The
  docs led with "higher loads first" and then told you to set a plugin's
  priority *lower* to see another plugin's tokens, which everyone reads
  backwards once. The semantics are unchanged; the user guide, the schema
  reference and the manifest field docs now state the consequence first
  (lower number = loads later = sees the other plugin's output), and say
  plainly that most manifests never need to set it. (#247)

- **`gutterpress new` applies your starter theme instead of forking it.** A
  new project used to receive a *copy* of its template's theme as
  `styles/book.css` — which then silently shadowed any theme you applied
  later, because the fork loaded after it. The scaffold now applies the theme
  the tracked way, and `styles/book.css` is your project's own override layer,
  empty and yours. An existing project that carries one of those old forks is
  not changed: `gutterpress theme list` tells you it is byte-identical to a
  built-in theme and names the one command that adopts the tracked layout.
  (#236)

### Removed

- **The `.col-split` column machinery.** An `@section .col-split` used to make
  `@column-break` emit hard `<div class="col">` wrappers, a mechanism no book
  used, no built-in theme styled, and the desktop's "Two columns" button was
  the only thing still producing, so that button gave every stock project a
  section with no layout at all. The button now inserts `@section
  .gp-columns-2`, which core styles, and the renderer branch, its per-render
  depth counter and the `.col-split` completion hint are gone. A `.col-split`
  class in an existing manuscript is now just a class: the section renders as
  an ordinary section with a `.gp-column-break` marker where the break was.
  (#234)

### Fixed

- **The render-parity gate now says what it cannot see.** Text inside any
  element carrying a CSS `filter` (a `drop-shadow()` on a shaped card, for
  instance) is rasterized by Chromium into a bitmap before the PDF is written
  — there are no text objects left for any extractor to compare, so a change
  confined to that prose gates clean. That is a Chromium behaviour, not a bug
  to fix in the tool, and this release documents it precisely instead of
  pretending otherwise: `docs/render-parity-gate.md` explains the mechanism
  and the evidence, and the existing `filter` print-safety warning now names
  the consequence, so the one lint signal you already see is the detector. A
  public fixture pins it. Page geometry, image placement, and text outside a
  filtered subtree are compared exactly as before. (#259)

## [0.10.6] - 2026-09-02

### Added

- **Five layout classes you no longer have to invent yourself.** A heading or
  a preamble that should cross both columns of a two-column run had no class
  in Gutterpress, so every book grew its own — and an author who guessed at a
  name got a silent no-op instead of the layout they asked for. There are now
  real ones: `.gp-columns-all` spans a column run, `.gp-no-break` keeps a
  block from splitting across pages, `.gp-break-before` starts a new page, and
  `.gp-columns-flow` / `.gp-columns-balanced` answer the one multi-column
  question only you can answer — whether a run flows across several pages
  (`flow`) or fits on one (`balanced`). Write them the way you write any other
  class: `@section .gp-columns-2 .gp-columns-all`, or `{.gp-no-break}` on a
  block. See [User Guide: Chapter 2](./examples/gutterpress-user-guide/02-writing-content.md).

- **A misspelled `gp-` class now tells you, instead of doing nothing.** Typing
  `.gp-column-2` where you meant `.gp-columns-2` used to render a perfectly
  ordinary single-column section with no complaint anywhere — a real book
  carried exactly that mistake through a full proof cycle. The build, the
  editor's Problems panel and `gutterpress lint` now all say
  `Unknown class "gp-column-2" on @section. Did you mean "gp-columns-2"?`.
  Only `gp-` names are checked; your own classes are your business.

### Changed

- **Your CSS now beats Gutterpress's, always.** Core's own styles are wrapped
  in cascade layers, and yours are not — which in CSS means yours win outright,
  whatever selector you used. Before this, "the author wins" was true only
  because of the order the stylesheets happened to be injected in, and a
  plain-looking rule in a book's theme could silently shadow a core layout
  primitive at equal specificity. One real book lost `columns: 2` off every
  spanning section that way, for months, and it took a page-height measurement
  to find. You do not need to change anything: books render exactly as before.

- **The multi-column warning now names the class to add.** It used to hand you
  raw CSS (`add column-fill: auto`); it now says to add `.gp-columns-flow` to
  the marker, which is the thing you can actually type in your markdown.

### Fixed

- **A tall image no longer gets sliced across two pages.** A plain markdown
  image taller than the page was cut in half by the paginator, stranding its
  bottom on the next sheet. Oversized images are now fitted to the page and
  letterboxed instead. A `<figure>` is likewise kept whole rather than split.
  Both were fixes individual books had been carrying privately; they belong in
  Gutterpress, and a new book with big art gets them without knowing they exist.

- **`render-parity.ts extract` no longer hangs after it finishes.** On a large
  book it wrote a correct report and then never exited, holding the terminal
  (or a CI step) until something killed it — measured on a 131MB, 247-page
  book whose report was complete after ten seconds while the process ran on
  until SIGKILL. The runtime keeps a PDF.js worker alive that no library-level
  teardown reaches, so `extract` now exits explicitly once its report is
  written, exactly as `compare` always has. `compare` was never affected,
  which is why every CI gate stayed green.


## [0.10.5] - 2026-09-02

### Added

- **Publish straight to Google Drive** (#221). A new `gdrive` publish
  provider joins itch.io, DriveThruRPG, Amazon KDP, Azure Static Web Apps and
  Shopify: click **Connect Google Drive** and approve in your browser — no
  API key to create or paste — then pick or name a Drive folder and publish.
  Publishing again updates the same file in place, so a share link you've
  already sent stays valid, and you can move the folder anywhere in your own
  Drive afterward without breaking anything. Gutterpress never changes who
  can see the file; sharing stays entirely in Drive's own Share button. Both
  the finished PDF and the zipped HTML export can be published this way.
  `gutterpress publish --provider gdrive --connect` / `--provider gdrive`
  work from the CLI too, with a `GDRIVE_REFRESH_TOKEN` env-var escape hatch
  for CI. See [User Guide: Chapter 8 — Publishing](./examples/gutterpress-user-guide/08-publishing.md).

## [0.10.4] - 2026-08-30

### Fixed

- **Two-page view and the PDF agree about how long your book is.** The preview
  could report one page fewer than the PDF: where a block that must not be
  split sat just past the bottom of a page, the preview pulled it back up onto
  that page while the PDF moved it down to the next one. The preview now does
  what the PDF does. On the Dimm City field guide that closes the gap exactly —
  both now say 295 pages where the preview used to say 294.

- **The build now warns about a decoration that pushes your page too wide.** If
  something styled onto an element — a tab, a flourish, anything drawn with
  `::before` or `::after` — sticks out past the page, Chromium quietly shrinks
  the *entire* book to make it fit, and every measurement in it prints smaller
  than you asked for. The check that exists to catch that could not see
  decorations at all. It can now.

- **…and a full-bleed page no longer hides over-wide content everywhere else.**
  That same check compared every element against the widest page in the book,
  so one edge-to-edge art page raised the bar for all of them and let genuinely
  over-wide content through on ordinary pages. Each element is now measured
  against the page it actually sits on.

- **`gutterpress lint` was checking fewer stylesheets than the app's Problems
  panel.** If your book set `engineStyles.native`, the command skipped that
  sheet — the one loaded last, so the one whose rules win. On the Dimm City
  field guide it checked 7 of 8 stylesheets and reported 34 risky print
  properties where the panel reported 35; the finding it hid was a
  `background-blend-mode` on the whole-sheet page background, the most
  expensive thing in that book to print. Both surfaces now read the same list.

### Changed

- **`isolation` no longer reports as a rasterization risk.** It doesn't
  rasterize anything — it creates a stacking context, which is what the
  page-containment warning already told you, with the actual consequence
  spelled out. One accurate warning instead of one accurate and one wrong.

- **Core marker names are documented as reserved.** `@chapter`, `@spread`,
  `@page`, `@section`, `@continue`, `@page-break`, `@column-break` and
  `@end-section` belong to Gutterpress. A plugin marker sharing one of those
  names never runs, because core claims the line before plugins are consulted
  — silently, which cost a real book a page-split it had authored. Give plugin
  markers a branded name (`@skill-continue`) and the collision can't happen.
  Documented in the plugin guide and at the reservation itself; no behaviour
  change.

## [0.10.3] - 2026-08-29

### Fixed

- **Your pages sit on their own paper again in two-page view.** In 0.10.2 every
  page's content was drawn one slot to the left of the sheet it belonged to, so
  the first page landed beside its own paper instead of on it — appearing on the
  left of the opening spread, on bare grey, with none of the page background a
  book's design puts behind it. Every page after it was off by one the same way.
  Two-page view now puts page one alone on the right, where a book opens, and
  every page back on its own sheet. Single-page view was never affected, and no
  PDF ever was: this was only how the preview arranged what it drew, so nothing
  you have exported or published needs redoing.

## [0.10.2] - 2026-08-25

### Added

- **The three Chromium print bugs that print a blank wall now warn you first**
  (#149, #150, #152). All three are documented in
  [`docs/known-limitations.md`](docs/known-limitations.md), and all three fail
  the same way: valid CSS, no error, and nothing on the paper. You now hear
  about each one before you ship.
  - A **gradient in `@page { background }`** paints nothing at all — a solid
    colour in the same place paints the whole sheet. The warning says so and
    points at the two spots where the same gradient does work (`html`, or a
    margin box), so it moves you somewhere that prints instead of just
    stopping you.
  - **Margin boxes** (`@top-center`, `@bottom-right`, …) drop far more than
    the `transform`/`box-shadow` we already warned about: `opacity`,
    `outline`, `filter`, `mix-blend-mode`, `backdrop-filter`, `clip-path` and
    `perspective` are all discarded too, while `text-shadow`, `border-radius`,
    background gradients, borders and padding on the same box are honoured.
    The rule is what the property paints — anything that paints outside the
    box, or makes it a stacking context, is dropped. The preview drops exactly
    the same list, so it keeps agreeing with the PDF, and `filter` in a margin
    box now says it is dropped rather than repeating the "this rasterizes your
    text" advice that applies to page content.
  - **An image referenced only from inside an `@page` rule is never painted** —
    the sheet prints with its background colour alone. Gutterpress now fixes
    this one for you (see below); the build diagnostic
    `engine.page-background.unreferenced` stays, for the shapes the fix cannot
    reach. It runs at build time rather than as a CSS check because only the
    built document knows what decides it: which references to the image exist,
    and of what kind.

  Only #152 got a workaround, and it has an expiry test that fails the day
  Chromium fixes the bug. For #149 and #150 Gutterpress reports the gap and
  names the fix; when Chromium ships those, the checks come out.

### Fixed

- **The preview no longer gets stuck on "Rendering…".** Opening a book could
  leave the spinner up for good — the book behind it laid out and ready, the
  page count stuck at 0, the Problems panel never re-checking, and nothing you
  could do to clear any of it short of reopening the folder. The app started
  listening for the "finished laying out" signal a moment too late and missed
  it, and that signal is never sent twice. It now listens from the moment the
  preview begins loading.
- **The editor comes up with your book in it.** Opening a book while the
  workspace was already in Edit mode left the editor pane on
  "Loading editor…" forever: the open path filled the editor's buffer but
  never imported the editor itself. Because nothing was mounted, clicking a
  heading in the table of contents appeared to move only the preview — the
  same bug wearing a second face. Both are fixed by loading the editor
  wherever a file is loaded for it.
- **Clicking a paragraph in the preview now opens it in the editor.** A single
  click on any block that came from your Markdown loads that chapter, if it is
  not already open, and scrolls to the line — without stealing the cursor, so
  selecting and copying text out of the preview still works. Scrolling the
  preview still leaves the editor where it is.
- **The table of contents can be collapsed again.** A section containing the
  heading you were reading could not be collapsed: its "Collapse" arrow did
  nothing, however many times it was clicked. Your own expand and collapse
  choices now win, and the automatic reveal only applies to sections you have
  not touched.

- **A cancelled render no longer strands you under the spinner.** If the
  preview gave up on a layout, the little "Updating preview…" pill went away
  but the full-page spinner stayed, over a book that was finished and readable.
  The two ways of cancelling now do the same thing.

- **A throttled update now says so, and names the part that was throttled.**
  GitHub limits how often an app may ask for release information, and when that
  limit was reached the app reported only "Update check failed" — the same words
  it uses for a genuine fault. It now tells you the operation is temporarily
  limited and to try later, and it says which one: an update whose check
  succeeded and whose *download* was then throttled no longer blames the check.
  The raw cause of a failed check, download, or install is also written to a
  log you can read: the start screen's Logs tab lists it as **Gutterpress
  app.log**, beside your per-book logs. It now also records every launch and
  close, so the entry is there to find from the first run — not only after
  something has already gone wrong.

- **The contents list no longer lies to a screen reader.** It announced itself
  as a tree and promised keyboard navigation it never implemented, with the
  state attached to a row that never receives focus. It is now an ordinary
  nested list, which is what it behaves like.

- **The desktop app and the `gutterpress` command now agree about your book.**
  They were measuring the page differently — by fifteen pixels — and both ways
  the difference ran in the direction that hid problems from you. The desktop
  would happily build and hand you a PDF for a book the command line refuses to
  build, because content that overflows the page looked like it fitted. And it
  stayed quiet about images printing below the resolution you asked for: on one
  real 289-page book the command line reported twenty-one, the desktop
  thirteen — the eight it swallowed were the full-page chapter plates, the
  largest art in the book. Both now report the same thing, because the page is
  measured as the sheet rather than the sheet minus whatever the window happens
  to draw around it. The PDFs themselves were always identical and still are.

- **`@page { background: url(…) }` now prints.** Chromium fetches an image
  referenced only from inside an `@page` rule and then paints nothing — no
  error, a perfectly valid PDF of blank paper (#152). Every image your
  stylesheets reference is now staged and declared with a
  `<link rel="preload" as="image">` in the built document, which is the second
  reference Chromium needs. You write nothing; the `@page` background you
  already have starts printing. This covers the `--paper: url()` +
  `var(--paper)` form the design system uses, and one image shared by the page
  box and every margin box needs one preload between them.

  Two supporting changes come with it:
  - **CSS images are always copied, under a content-addressed name.** The old
    "images under 512 KB are embedded as `data:` URIs" rule is gone — images
    are files now, whatever they weigh. The name matters as much as the
    copying: a CSS image's URL can no longer be the same string as a prose
    image's, and it needs to be, because an `<img>` naming the same URL sends
    the background blank again — on its own, preload or no preload. One file
    used both ways is now written twice, under two names.
  - **`engine.page-background.unreferenced` no longer treats an `<img>` as
    proof of safety.** Measured, an element reference is not weak evidence
    that a background will paint — it is evidence that it will not. The check
    now protects on a preload nothing else names, or a CSS rule outside
    `@page`, and its message no longer suggests adding a `<link>` to a
    `<head>` you cannot edit.

## [0.10.1] - 2026-08-24

### Added

- **A failed export now offers its own way forward: "Build anyway"** (#163).
  When the desktop export stops on over-wide content, the message used to end
  with the engine's advice to "pass allowShrink" — a flag that exists on
  `gutterpress build`, and nowhere a desktop author could reach. The failure
  itself now carries the escape hatch: it names the offending elements and
  offers a "Build anyway" button that re-runs the export with the shrink
  allowed. The offer states what it costs — the whole book scales down (a real
  book measured 0.693×, 12pt type printing at 8.3pt) with the page size and
  page count unchanged, so the shrink is invisible in the finished PDF. It is
  deliberately not a standing checkbox in the export dialog: a permanent
  opt-out invites shipping a silently scaled-down book, while an offer only
  exists when a real over-wide element does.

### Changed

- **The window is now either for writing or for reading, and it says which.**
  The old toolbar asked you to manage two things at once: whether the editor
  was open, and separately whether the book showed one page or two. The
  combinations mostly did not make sense, and the app kept quietly changing
  the page count on you when you resized the window. There is now one control
  with three settings, and nothing else beside it: **Edit** puts the editor
  next to a single page, **Read** gives the whole window to the book — two
  pages side by side, like a real one — and **Focus** clears the book away so
  it is just you and your words. All three keep the toolbar, so there is
  always a visible way back, and the button you pressed to get here is still
  lit. The eye and pen buttons that used to sit beside this control are gone;
  they only ever offered the same three arrangements a second time. The app
  opens on Read and remembers whether you left it writing or reading — Focus
  is a posture for the afternoon, not a room to wake up in. The trade is
  deliberate and worth naming: you can no longer edit with two pages showing.
  That arrangement never had room for either half.

  `Ctrl+E` still swaps between writing and reading, and `Ctrl+Shift+F` still
  drops you into Focus.

- **Editing a block in the preview now happens IN the page.** Right-click →
  "Edit this block", or just double-click any block, and that block itself
  becomes an editing surface holding its markdown source. The caret sits in the
  book's own typography, at the size and position the text really occupies, and
  the pages reflow around your typing — including across a page break, which is
  edited as one block rather than one fragment at a time. `Cmd`/`Ctrl+Enter` or
  clicking away commits; `Escape` discards. Nothing is dimmed and the page no
  longer locks its scroll while you work.

  This replaces the floating edit panel. That panel existed because the old
  Paged.js preview split a block spanning a page into several cloned elements —
  a caret could not cross the seam — and never re-paginated after a DOM change.
  Neither is true of the native viewer: it never chunks the DOM, and
  `Gutterpress.refresh()` rebuilds and re-measures, so the page count stays
  right as a block grows. Verified rather than assumed, including that
  multi-line markdown (lists, tables, fences) round-trips byte-for-byte and that
  a rich-text paste lands as plain text.

  Three things only the end-to-end test could catch shaped the final behaviour:
  "clicked away" is a pointer press rather than a `blur` (the frame takes focus
  a moment after the box opens, and the blur that follows is not the author
  leaving); keyboard focus is walked down the frame chain before the open
  command, not after it; and the caret is preserved across re-pagination, which
  re-parents the box and would otherwise drop it on the first refresh after you
  start typing.

  Under the hood: bridge protocol v8 adds `beginBlockEdit`/`endBlockEdit` and
  drops `getRectsFor`/`setEditMask`, which existed only to place and de-clutter
  behind the panel. The write path is unchanged — every mutation still flows
  through the same commit engine and its clean-buffer gate — and hot-reload
  swaps are held while an edit is open so a save elsewhere cannot destroy your
  uncommitted typing. See `docs/inline-editing-plan.md` and
  [ADR 0009](docs/adr/0009-inline-editing-source-ranges.md) (revised).

- **Your work now uploads in quieter batches** — about every 15 minutes, and
  once more when you close the project or the app — instead of every couple
  of minutes. Changes from your other computer (or a co-writer) still arrive
  promptly: the app keeps checking online every two minutes and merges what
  it finds; only the sending calmed down. This also thins the "Previous
  versions" list: while you type, the in-between checks no longer record a
  version every two minutes — versions are saved when an upload happens, when
  online changes need combining with yours, and by the usual
  after-you-pause-writing automatic backup. Uploading always brings the
  online copy down and combines it first, so it never overwrites work from
  elsewhere — and if the closing upload can't finish within a few seconds
  (say the Wi-Fi dropped), the app still closes; that work is safe on your
  computer and goes online the next time the project opens.

### Fixed

- **Inline editing no longer stops working after the first block.** Open a
  block, decide it was fine as it was, and close it — and every double-click
  after that was turned away with "Updating the preview — try that again in a
  moment," for the rest of the session. The preview was not updating. Closing
  a block without changing anything writes nothing, so the re-render that was
  being waited on was never going to arrive, and the guard that holds off
  edits between a save and its re-render stayed up forever. A block you did
  not change is now simply let go, which also skips a pointless save and a
  full re-layout of the book.

- **Going straight from Read into Focus now actually gets you there.** It used
  to drop you in Edit instead, with the book still sitting beside you — you
  asked for the whole window and got half of it, and had to ask twice. (The
  same thing happened to `Ctrl+Shift+F` pressed while reading.) Focus is not a
  setting the app remembers between sessions, so it saves itself as "Edit";
  that saved value was arriving back a beat too early and overwriting the
  thing you had just asked for.

- **"Updating preview…" no longer gets stuck on screen.** Save a file and the
  little status pill would sometimes stay up forever, even though the new
  pages were already there. Two quieter things were stuck with it: the chapter
  list you jump around with, and the Problems panel — both kept describing the
  book as it was before the edit. All three had the same cause. The preview
  swaps in a freshly laid-out copy of your book and announces "done" when that
  copy finishes; on a short book it finished so fast that the announcement went
  out before anyone was listening, and it was simply lost. Whether you saw the
  bug came down to how quickly your book laid out. The preview now says "done"
  itself, at the moment it puts the new pages on screen, so there is nothing
  left to miss.

- **A comment in `preview-shell.js` claiming the viewer cannot re-paginate a
  DOM edit.** It said `relayout()` "only re-`measure()`s the EXISTING strips";
  the current `fragment.ts` rebuilds them from scratch via `buildStrips()`. The
  claim had been the standing argument against ever updating the preview in
  place. The reason to prefer a full swap for content updates is performance
  (509ms vs 998ms, measured), which still holds and is now what the comment
  says.

- **Integration scripts that could not run, and one that reported a constant as
  a measurement.** `drive-app` and `click-and-export` are acceptance-gate
  drivers taking `<fixtureDir> <engineLabel> …`, but they were named `.pw.mjs`,
  which is the suffix `run-ui.mjs` globs to spawn everything with `(exe,
  fixture)` — so the UI suite handed them an executable path as their fixture
  directory. Both are renamed to plain `.mjs` (the name their own usage strings
  already claimed), matching how `app-window.mjs` is kept out of the glob, and
  the runner now documents the suffix as a contract rather than decoration.

  `drive-app`'s `detectedEngine` result branched on `.pagedjs_page` vs
  `.gp-sheet` and reported the winner. With one engine that branch was
  unreachable, so the field was a constant presented as a finding; it is now
  `renderedSheets`, which fails loudly when the viewer paints nothing — the
  only thing the check can honestly establish. The remaining `.pagedjs_page`
  waits and selectors are dropped, and `preview-bridge.test.mjs` stops being
  parameterised over `["native"]` — a one-element loop kept "so a future second
  engine slots back in", which the Chromium-only ruling forecloses.

- **A comment in `preview-shell-regression.test.mjs`** describing an
  `onReady()` branch that polls `.pagedjs_page`. `onReady()` listens for
  `renderingComplete` and short-circuits on `__GUTTERPRESS_RENDERED__`; there is
  no polling branch.

- **Force-quitting the app can no longer damage a project's version history.**
  The record of your versions is kept in a set of small bookkeeping files, and
  the app used to update one by emptying it and writing it again — a moment in
  which a force-quit, a shutdown, or a bad sleep could leave the file empty and
  the history unreadable. Those updates are now written to the side and swapped
  into place in one step, so an interruption leaves either the previous version
  of the file or the new one — never a half-written one. This was the only way
  the app itself could damage a project's history.

- **Automatic syncing no longer rolls back the sentence you just typed.**
  A 0.10.0 report — "this latest update erases my most recent edit and states
  'RELOADED FROM DISC' every minute or so" — was real data loss, not a display
  glitch. Sync commits your work before it goes to the network, but the
  network round-trip that follows takes longer than the editor's half-second
  autosave delay, so an edit made *during* a sync reached disk after that
  commit and before the step that syncs your files to the merge result. That
  step overwrote it, and because the edit had never been committed, no
  "Previous versions" entry held it — it was simply gone. It could happen on
  every two-minute automatic sync, to an author working entirely alone:
  0.10.0's always-converging sync made that final step run on every cycle,
  where earlier versions skipped it when there was nothing to merge. Sync now
  commits a mid-sync edit before merging, so it is combined like any other
  change (in conflict markers if it overlaps an online edit), and the step
  that updates your files refuses to overwrite anything it did not just
  commit rather than replacing it. An edit made while syncing can no longer
  disappear.

- **Code blocks and other scrollable boxes now break across pages on screen
  the way they do in print** (#160). The preview paginates with Chromium's
  multi-column fragmenter and the PDF with its paged one, and a scroll
  container (`overflow: auto`, `scroll`, or `hidden`) is monolithic to the
  first and fragmentable to the second — measured, a 192px code block on a
  page with 108px free split across two pages in the PDF and jumped whole to
  the next page on screen. Two shipped example books drifted this way,
  including the user guide, whose own stylesheet asks for code blocks to
  "flow across pages" — which print honoured and the preview did not. Both
  books are now measured by the parity gate so they cannot drift again.

- **A forced page break keeps the following block's top margin** (#160). The
  preview forced its breaks with a spacer that filled the rest of the page,
  which Chromium treats as an ordinary overflow break — and it truncates
  adjoining margins at those. Every chapter opener with a top margin sat
  flush against the preview's page top while the PDF indented it (measured
  48px per opener), and the accumulated difference was enough to shift a page
  boundary.

- **A `break-before: recto` inserts its blank page again** (#161). The blank
  was requested with a break value that landed at the same point as the
  author's own `recto`, where the two combine, the author's value wins, and
  the fragmenter discards the pair — so no blank appeared and every chapter
  after it fell on the wrong side of the spread. The preview was a page short
  of the PDF across the whole book.

- **The over-wide-content error no longer fires on content a clipping
  ancestor already contains** (#162). Chromium's print shrink-to-fit only
  reacts to overflow that ESCAPES, so a wide box sealed inside an
  `overflow: hidden|clip|auto|scroll` ancestor never scaled the book — but
  the build hard-errored on it anyway, and the advice it gave ("give it an
  explicit width") would have changed a layout that was already correct. A
  208-page real book failed this way on two elements while printing
  coordinate-identically with them in place. The check now measures whether
  the overflow reaches past the page content box after its clipping
  ancestors, and content that genuinely escapes still errors exactly as
  before — including the three shapes that only look contained: an abspos
  box under a STATIC clipping wrapper, `overflow-y: clip` beside an untouched
  `overflow-x: visible`, and an `overflow-clip-margin` wide enough to let the
  box back out.

### Removed

- **The last of the two-engine plumbing.** Paged.js has been gone since the
  native-only migration, and `manifest.ts` already resolved every build to
  `"native"` — but the desktop still carried a `previewEngine` field typed
  `"paged" | "native"` and **defaulting to `"paged"`**, fed by a host that read
  the author's raw `engine:` value rather than the resolved one. A manifest
  still saying `engine: paged` therefore made the app report an engine that
  could not possibly be rendering, in a field whose own documentation said "the
  engine actually rendering this preview".

  Nothing read that field — it was written in four places and consumed in none
  — so the whole chain is gone rather than merely corrected: the host no longer
  derives it, the wire type no longer carries it, and the `$state` is deleted.
  An old host that still sends `engine` is unaffected; the property is simply
  ignored. The manifest's *input* `engine:` union is unchanged, because
  existing books must keep parsing (and keep getting their warning); only the
  *resolved* type narrows to the single value it can hold.

- **The repository-repair feature is gone — including the `gutterpress repair`
  command and the "Tidying up sync…" overlay.** It existed to rebuild a
  project's version history when the hidden folder that stores it got damaged.
  What we confirmed while reviewing it: that damage never threatens your book.
  Your chapters, images, and styles live in ordinary files that come through
  untouched, and a project whose history is unreadable still opens, still
  edits, and still builds a PDF — only the record of past versions is
  affected. So the repair machinery was a large, delicate mechanism standing
  guard over something that was never actually at risk, and it has been
  removed rather than maintained. If a project's history ever does become
  unreadable, the app now tells you plainly: your files are safe, the history
  can't be read, and — when the project has an online copy — the fix is to
  download a fresh copy from online. Syncing, version history, and "Previous
  versions" are unchanged for every healthy project.

- **`gutterpress repair --force` is gone**, along with the app-open check it
  overrode. The desktop used to leave a liveness marker in the project while
  it had it open, and `repair` refused to run when that marker looked fresh
  unless you passed `--force`. The marker carried no actual locking — it
  could only guess, and it failed open — so it stopped a real repair more
  readily than it prevented a real clash. `repair` now simply runs. The
  writes it makes were already serialized per project. Scripts passing
  `--force` should drop the flag.

## [0.10.0] - 2026-08-23

### Added

- **Multi-column runs are core vocabulary: `.gp-columns-2` and
  `.gp-columns-3`.** Put a stretch of prose in columns with
  `@section .gp-columns-2` (or the equivalent `{.gp-columns-2}` spelling) and
  set the gutter with `--gp-column-gap`. Previously "put this in two columns"
  meant borrowing a styled container from your book's own component layer —
  which, if that layer decorates `.section` by default, handed you a panel you
  never asked for and a reset rule to take it back. `column-fill` is
  deliberately left unset: only you know whether a given run should fragment
  across pages.
- **Grid runs are core vocabulary too: `.gp-grid-2` and `.gp-grid-3`.** Where
  `.gp-columns-*` *flows* one run of text down and then across, `.gp-grid-*`
  *slots* each block into the next cell, across then down — so card layouts,
  stat blocks, and image-plus-caption pairs land in fixed positions instead of
  wherever the prose happens to reach. Attach it the same two ways
  (`@section .gp-grid-2` or `@section {.gp-grid-2}`) and set the gutter with
  `--gp-grid-gap` (default `1.5em`). A grid taller than the page is fine: rows
  fragment across sheets and the preview shows exactly what prints — measured
  in Chromium 151 across 2- and 3-column grids, unequal item heights, mid-row
  cuts, and multi-sheet overflow. Two things worth knowing rather than fixing:
  on a page root that fills the sheet, the default `align-content` spreads the
  rows apart to fill it, so add `align-content: start` when you want them
  packed at the top; and a `@page-break` or `@column-break` written *directly*
  inside a grid becomes a cell of its own, so keep it outside (the new
  `break_inside_grid` warning below tells you when you haven't).
- **Marker arguments accept the `{...}` spelling.** `@section {.gp-columns-2}`
  and `@section .gp-columns-2` are now equivalent on core markers. Plugin
  markers already accepted the braces form, so authors reasonably typed it
  everywhere — and core silently swallowed the whole `{...}` token as the
  marker's *name*, dropping the class with no warning. That is how a
  field-guide chapter rendered wrong for two days.
- **Markers tell you when they don't understand you.** Three new
  author-readable warnings, surfaced in the CLI and the desktop Problems panel
  (click to jump to the line):
  - `unrecognized_marker_token` — an argument that is not `key=value`,
    `.class`, `#id`, or a CSS-usable word.
  - `extra_bare_marker_token` — a second plain word. A marker has one name
    slot, so `@page My Cover Page` used to produce no name at all and three
    classes.
  - `unknown_marker` — an `@word` line nothing consumed, within one edit of a
    marker that exists (typo detection is edit distance ≤ 1).
- **Two more marker warnings, for layout mistakes that used to fail silently.**
  Both are **advisory, never fatal.** Like every other marker warning they are
  reported at *warning* severity — in the build log, in the desktop Problems
  panel (click to jump to the line), and in `gutterpress validate` /
  `preflight`, which exit non-zero only on *errors*. Nothing that built,
  exported, or validated cleanly before will start failing because of them.
  They are new, though, so expect them to speak up about books that have been
  building quietly:
  - `break_inside_grid` — a `@page-break` or `@column-break` directly inside a
    `.gp-grid-*` container. The break becomes a grid cell there: it consumes a
    slot, shifts everything after it, and in the preview puts content on the
    wrong page. Only the innermost enclosing marker counts, so a break inside a
    plain `@section` that merely sits on a grid `@page` is ordinary block flow
    and stays silent.
  - `empty_section` — a `@section` carrying classes or attributes, closed by
    the next `@section` or `@end-section` with no content at all between them.
    Whatever that decoration was meant to style applies to nothing, which is
    exactly the silent failure that once shipped a broken page. Scanned across
    the example corpus with no false positives; all six example books still
    build warning-free.
- **A missing image no longer kills the build.** A referenced file that isn't
  there now renders as a generated magenta/black checkerboard and the build
  warns by name; the rest of the book builds. It used to abort everything with
  `Could not copy asset … ENOENT` — one stale path in a 273-page book and
  nothing rendered, with a filesystem error as the only explanation. The
  placeholder is deliberately loud rather than blank, because a silently
  invisible image is how missing art ships to print. Other copy failures
  (permissions, disk) still fail the build: those are environment faults you
  can't fix by editing markdown.
- **`engine.layer.trapped` build diagnostic** — reports a `.gp-behind` element
  trapped by an ancestor that creates a stacking context, so it can never paint
  behind the page as intended. It inspects the live rendered document's
  computed styles, so it sees wrapper elements regardless of what they're
  called. The faster CSS-source lint (`printsafe/page-containment`) stays for
  the editor's live lint gutter, now with a message that states its own limited
  scope.

- **`gutterpress build --allow-shrink`** — build anyway when something is wider
  than the page's content area, instead of stopping. That check hard-errors
  because Chromium's answer to over-wide content is to scale the *whole book*
  down to fit the one offending box — rarely what you want, and easy to miss in
  a finished PDF. The flag makes it an eyes-open choice for a single build and
  still reports every offender as a warning. It is per-build on purpose and is
  not a manifest setting: the engine's error has always told authors to build
  anyway if they meant it, and until now there was no way to do so.

- **`gp-*` image positioning vocabulary** in core `GUTTERPRESS_CSS` — composable
  classes authors attach with markdown attrs (`![Art](x.png){.gp-right .gp-small}`):
  - **Positions**: `.gp-left`/`.gp-right` (floats, text wraps), `.gp-center`,
    `.gp-full`, `.gp-bleed`.
  - **Sizes**: `.gp-small`/`.gp-medium`/`.gp-large` (25/50/75% of the column;
    compose with any position and override the floats' 50% cap).
  - **Spacing**: `.gp-tight`/`.gp-loose` clearance presets via the new
    author-settable `--gp-gap` custom property (default 1em — existing float
    layouts are unchanged).
  - **Shape wrap**: `.gp-shape` wraps text to a floated image's alpha
    silhouette (`shape-outside`). The pipeline mirrors the image's src into
    an inline `--gp-shape` custom property at render time, and the build
    inlines it as a data: URI at staging so the printed PDF wraps exactly
    like the preview (shape-outside reads pixels, which `file://` origins
    block — measured and worked around, not guessed). Measured on the
    native engine: shaped pages print as small vector PDFs with extractable
    text — the Paged.js-era "rasterizes entire pages" warning no longer
    applies (guarded by `paged-css-image-shape.test.ts`).
  - **Pin mode**: `.gp-pin` pins an image within its `@page`/`@spread`
    container (centered by default; `.gp-top`/`.gp-bottom`/`.gp-left`/
    `.gp-right` select edges). A new `pin_outside_page` authoring warning
    fires when `.gp-pin` is used outside any `@page`/`@spread` — there the
    image would resolve against the whole document and can print on the
    wrong sheet (the build's `engine.abspos.leak` diagnostic now also covers
    author `gp-*` elements instead of skipping them as engine-internal).
  - Desktop: the image dialog's Position options use the `gp-*` names, with
    a new Size dropdown and a "Wrap text to the image's shape" toggle; the
    preview context menu gained "Set size…" and "Wrap text to image shape",
    and its "Set width…"/"Set position…" now preserve every attribute they
    don't manage (the old rewrite dropped unrecognized classes/ids). The
    class list lives in one shared table (`$lib/editor/image-classes`).

- **`.gp-flush` — pinned art can sit on the paper's edge**, set from the
  image's own properties (a checkbox in the desktop app's image dialog, or the
  class in markdown: `{.gp-pin .gp-bottom .gp-flush}`). Any edge or corner
  works; a centred pin touches no edge, so the class is inert there.

  A page's margins are not printable area, so nothing can *reach* the paper
  from inside the page — measured in Chromium 148, a pinned box pulled into
  the margin with negative insets fragments onto the NEXT sheet, one moved
  there with a transform is clipped away entirely, and a margin box in a
  near-zero margin does not render under any compensation. The engines
  therefore implement flush as per-page geometry: the compiler aliases that
  page's own context under a generated name (verbatim rule copies — the
  author's named page keeps its margins, background, and furniture) with the
  flushed margins freed, and the viewer applies the same policy in JS. The
  flushed edge's folio and running head are re-drawn inside the page at their
  original coordinates with engine-resolved values, so nothing the author
  declared stops printing. Preview and print are held together by shared
  policy (`engine/shared/flush.ts`) and measured by twin tests on both
  renderers.

- **Inline editing in the preview** (ADR 0009): the paginated preview is now an
  editing surface, not just a viewer.
  - **Right-click context menu** over the preview, with actions matched to what
    was clicked — image (alt text, width, position, replace), link (edit, copy
    target), selected text (bold, italic, strikethrough, inline code, make
    link), block (insert page break, go to source) and `@marker`. Right-click
    anywhere on the paper — including the empty margin band outside the text —
    and the menu opens on the `@page`/`@spread` that owns that sheet, so a
    page's own marker is reachable without hunting for a block to aim at; when
    you right-click inside a `@section`, the enclosing page marker is offered
    alongside it as **Edit page marker…**. Only sheets with no author
    `@page`/`@spread` wrapper keep the browser's native menu. Note that
    margin-box furniture (running headers, page numbers) is painted into a
    hit-transparent layer, so a right-click over it resolves to the sheet
    beneath rather than to the furniture, and furniture text is not
    mouse-selectable in the viewer.
    Reachable by keyboard via `Shift+F10` / the menu key. Toggled by the new
    `preview.contextMenu` setting.
  - **Click-to-edit block overlay** — "Edit this block" opens the block's
    markdown source in place over the preview.
  - **Click-to-source** — clicking a block in the preview reveals it in the
    editor, opening the editor pane if it is closed.
  - Every edit flows through the existing editor buffer, so saves, crash
    recovery, external-edit conflict handling, and undo behave exactly as they
    do in the editor pane. Only the edited block's bytes change, keeping
    snapshot diffs minimal. When a chapter has unsaved changes or the source
    can't be located unambiguously, actions degrade to "open in editor" rather
    than guessing.
  - Rendered blocks now carry `data-source-range` (markdown-it `token.map`
    verbatim), and the preview bridge is at protocol v7.

- **Publish targets** (ADR 0008): where a book is *published* is now separate
  from how it is *designed*. `targets:` in the manifest (or
  `validate`/`preflight --target <id[,id]>`) names the destinations to
  validate against — `dtrpg` (DriveThruRPG print-on-demand) and `itch`
  (itch.io digital) — and one run checks every destination, labeling each
  finding with its target. Your own manifest settings always override a
  target's policy. `--profile` is replaced by `--target`; the preflight
  report's `profile` field became `targets` with per-target required checks
  (schema v2).
- A **`custom` preset**: for books that aren't a DriveThruRPG title or a 6×9in
  trade book, `preset: custom` takes your own trim via `page.width`/
  `page.height` (points), and tells you exactly what to add when they're
  missing.

### Changed

- **The preview↔print parity gate stages a book the way a build does.** It
  hand-rolled its own asset copy, so a single stale image reference killed the
  run with a raw `ENOENT` — the one tool that enforces preview↔print agreement
  could not be pointed at a real book — and it skipped the build's `.gp-shape`
  inlining, so it measured a document no build produces. Staging is now shared
  with the renderer: the gate substitutes the same magenta placeholder the
  build does, reports every placeholder and unresolved reference, and measures
  anyway.

- **Marker warnings now name the escape.** A marker is any line whose first
  character is `@` followed by a marker word — including a line your paragraph
  merely *wrapped* onto, which is how a sentence about `@page` splits your page
  in two. There is no new syntax for this (markdown's own `\@page` already
  renders as text, as does `` `@page` ``); what was missing was anywhere that
  said so. The "not something a marker understands" and "several plain words"
  warnings now end with the escape for that marker's own kind, and the user
  guide has a short section on writing about markers without triggering them.

- The desktop start screen shows the logo on its own; the "Gutterpress"
  wordmark beside it is gone. The first-run welcome heading is unchanged.

- **The editor holds the whole book, not one chapter at a time.** Every
  markdown file the book builds from is open at once, in `source.files` order,
  as one continuous manuscript: scrolling runs from the first line to the last
  instead of stopping dead at the end of each file, and a chapter divider names
  each file where it begins. Line numbers restart at 1 in every chapter, so the
  gutter matches what the preview and `gutterpress validate` report.
  - **The editor and the preview now stay in step everywhere.** Scrolling the
    preview across a chapter boundary follows in the editor immediately — no
    file to open, nothing to wait for — and it keeps following while you have
    unsaved changes, which it used to stop doing. Clicking a block, jumping to
    a heading, and opening a problem all land in the same place.
  - Each chapter still saves as its own file, with its own autosave, crash
    recovery, and external-change handling; the status bar now reports the
    whole book's save state rather than just the chapter you're typing in, so
    unsaved work a few chapters back can't look saved.
  - Stylesheets, and markdown files the book doesn't build from, still open on
    their own. Switching between them and the manuscript no longer discards
    anything — your place, undo history, and any pending save all survive.

- Creating a book now asks what you're designing it for — and where it will
  be published. `gutterpress new` requires `--preset <dtrpg|book|custom>`
  (custom also takes `--page-width`/`--page-height`) and records the publish
  targets explicitly (`--targets <ids|none>`, default: the preset's); the
  desktop's new-book dialog has a required preset choice that reveals a
  page-size form when Custom is picked, plus pre-checked publish-target
  checkboxes you can turn off. Both choices are written into the new
  manifest as explicit `preset:` and `targets:` lines; projects scaffolded
  from a saved custom template keep the template's own values.
- Publish targets can be changed later: **Project settings → Details** now
  has the same checkboxes, with the same explanation when a destination needs
  a tool this computer doesn't have.
- The new-book dialog asks for the template FIRST, and the template now sets
  what follows: picking one selects the design preset and publish targets it
  declares, which you can then change. A saved template's own choices show
  pre-filled instead of being hidden, so what the dialog shows is what gets
  written.
- Custom page sizes are picked from common trim sizes (US Letter, trade,
  digest, A4, A5) or typed in **inches** rather than points.
- "Who's writing it?" starts from the name in your settings.
- The settings button opens the start screen's Settings tab — one settings
  surface instead of two, and closing it returns you where you were.
- The bottom bar is regrouped: the book switcher and Problems on the left,
  everything about saving and syncing on the right beside the settings and
  help buttons.
- The left panel is at least 300px wide when open, so project names and
  chapter titles stop truncating (narrower on windows too small to spare it).
- If a chosen destination needs qpdf or Ghostscript and they aren't
  installed, creation says so up front — a print-compliant (PDF/X) file
  can't be built or verified until they are — instead of surfacing it later
  as validation errors. Unchecking the destination (or `--targets none`)
  records the opt-out in the manifest, where it's easy to revisit.

- Your name and email now lead the settings panel's **Accounts** tab (renamed
  from Connections), with your GitHub account directly beneath them — the two
  things that decide who your saved versions are credited to, together and
  first. If either is blank, a notice across the top of the window offers to
  fill them in, and disappears once they are set.
- The welcome screen is now tabbed: **Projects** (continue where you left off,
  plus your books), **Accounts**, and **Help**. It opens on Accounts the first
  time you have no name or email saved, so your history is attributed to you
  from your first save.
- Help moved out of its pop-up dialog onto that Help tab. The help button at
  the bottom right opens it, and closing it returns you exactly where you were.
- A project's own connection details — its online repository, branch, and the
  Test Remote Access check — moved to **Project settings → Connections**.
  Accounts you sign in to stay in the app settings, where they apply to every
  project.
- The two developer settings (file-watcher interval, log level) are a section
  on the Editor tab instead of a tab of their own.

### Removed

- **Breaking: `@section` no longer warns when it isn't inside a `@page`.** A
  bare `@section` is valid authoring, and the warning that said otherwise was
  wrong every time it fired: audited across both real books, all 17 occurrences
  were `@section .gp-columns-2` column runs wrapping flowing prose — exactly
  what the marker is for — and none rendered wrong. A diagnostic that is always
  wrong trains authors to ignore diagnostics. The one real hazard an unwrapped
  section could carry, a `.gp-pin` with no containing block, already has its own
  precise warning. The undocumented `implicitPage` option is gone with it; it
  was reachable from no manifest key, no CLI flag, and no product code path, and
  turning it on would have inserted a page break before every wrapped section.
- **Breaking: CSS sibling combinators work again.** The
  `printsafe/no-pagedjs-crash-selectors` rule is gone along with Paged.js. It
  was an *error*-severity rule, so books that needed `+`/`~` combined with
  `:is()`/`:where()`/`:not()`/`:nth-of-type` had to work around it. Write them
  normally now. If you suppressed that rule ID in your manifest or theme, the
  suppression is dead configuration and can be deleted.

- **The five pre-`gp-*` image utility classes** — `.center`, `.float-left`,
  `.float-right`, `.full-width`, `.full-bleed` — are gone from core
  `GUTTERPRESS_CSS`, replaced by the `gp-*` vocabulary above with no aliases:
  one vocabulary, one way to spell each layout. Migration is a find-and-replace
  in your markdown (`.float-left` → `.gp-left`, etc.); the desktop editor's
  "Set position…" recognizes the old names and rewrites them in place. See
  `docs/migrations/2026-08-gp-image-classes.md`.
- The TTRPG starter template and the TTRPG Supplement theme, along with the
  user guide's TTRPG chapter. Stat blocks, dice notation, and read-aloud boxes
  never needed a plugin or a dedicated template — tables, layout markers, and
  CSS classes cover them, as the rest of the guide shows.
- **Breaking: the classes the layout markers emit are renamed to `gp-*`.**
  If your CSS styles them, rename the selectors — a stale selector silently
  stops matching, it does not error:
  - `.md-page-break` → `.gp-page-break` (`@page-break`)
  - `.md-column-break` → `.gp-column-break` (`@column-break`)
  - `.pmd-continued` → `.gp-continued` (`@continue`). **`.pmd-continued` is
    the name shipped in v0.8.3**, so this is the one most upgrading books
    actually have; `md-continued` and `gutterpress-continued` only existed
    between releases.

  Markers, DOM shape, `data-*` attributes and behaviour are unchanged. See
  `docs/migrations/2026-08-gp-marker-classes.md`.
- **Breaking: the native engine's `folio`-prefixed public surface is renamed
  to `gp`/`Gutterpress`, and the deprecated `window.Folio`/`window.folio`
  aliases are gone.** Native is now the only engine — Paged.js itself has
  been deleted; `engine: paged` is still accepted in the manifest but ignored
  (deprecation warning, builds natively regardless). If you hand-authored CSS
  or JS against the native engine's generated hooks, update:
  - `window.Folio` / `window.folio` → `window.Gutterpress` (the aliases have
    been removed, not just deprecated).
  - Every `.folio-*` engine-generated CSS class (`.folio-sheet`,
    `.folio-strip`, `.folio-run`, `.folio-marginbox`, …) → `.gp-*`.
  - Every `--folio-*` engine-generated custom property (`--folio-page-w`,
    `--folio-content-w`, `--folio-margin-*`, …) → `--gp-*`.
  - The `folio--blank` generated `@page` name (for authors styling
    `@page folio--blank {}`) → `gp--blank`.
  - The `folio:layout` window event → `gp:layout`.
  - The `folio:page` window event → `gp:page`, and the matching
    iframe-embed message the viewer posts to its parent changes payload key:
    `{ folio: { page, pagecount } }` → `{ gp: { page, pagecount } }`. If you
    embed a published book in an `<iframe>` and listen for page changes, read
    `event.data.gp`.
  - `folio.js`/`folio-agent.js` were already renamed to
    `gutterpress-viewer.js`/`gutterpress-agent.js` in an earlier prerelease;
    that rename is now final (no alias file).

### Fixed

- **Mirrored binding margins now paginate the same on screen as in print.**
  The bound-book idiom — an outer and a binding margin swapped by `@page :left`
  / `@page :right` — was honoured by Chromium when printing but ignored by the
  viewer, which sized its columns from the unqualified page context. Measured
  on a 288-page book with a 0.625in outer and 0.75in binding margin: print
  wrapped text at 7.25in, the preview at 7.375in. An eighth of an inch of extra
  measure per line shortens every paragraph, so the error accumulated — the
  preview drifted one page behind by page 8 and eight pages behind by the end.
  The viewer now resolves both pseudo-page sides and uses the recto box when
  they agree on size, warning instead of guessing when they genuinely differ.
  The compiler half of this bug was fixed earlier in this cycle; the viewer
  half was not, which is why books still diverged.

- **The viewer no longer overrides an author's `break-inside`.** A leftover
  `.gp-strip > * { break-inside: auto }` rule shipped in the viewer's own
  stylesheet, injected after the author's CSS, so it outranked every
  single-class author rule at equal specificity. A block declared atomic split
  across pages on screen while the PDF moved it whole. Removed; a fixture now
  pins the behaviour.

- **`pageOf()` is correct at any zoom.** The viewer measures element positions
  with `getBoundingClientRect()`, which CSS `zoom` scales, and compared them
  against page strides derived from `--gp-content-w`/`--gp-content-h`, which it
  does not — so every lookup was wrong by the zoom factor. Measured at zoom
  0.75: 282 of 316 headings in a real book resolved to the wrong page; at zoom
  1, none did. Because a hot reload re-measures while zoom is applied, any
  author not at exactly 100% saw a corrupted Contents page column after their
  first edit. This fix covers the outline lookup; the same coordinate mixing
  still affects three pagination sites (issue #164).

- **A Contents row with no measurable page now says so.** The page lookup's
  "not found" answer collapsed to `0`, which rendered as an empty cell —
  indistinguishable from a row that simply had no page column. Unresolvable
  rows now show `—`, so a number always means a measured page.

- **The welcome screen opens on Projects again.** A launch-time nudge switched
  the screen to Settings → Accounts whenever the git identity was blank — which
  is precisely the first-run condition, so every new author landed on account
  settings instead of their books. The nudge had been superseded by the
  workspace identity banner and should have been removed with it; the banner
  still carries the prompt.

- **`.gp-pin` reaches the page edges again.** A pinned image (`{.gp-pin
  .gp-bottom}`, a corner colophon, a full-page watermark) was landing against
  the end of the page's *prose* instead of the page itself — a bottom-pinned
  image on a short page sat directly under the last paragraph. The pin
  resolves against its `@page`/`@spread` container, and nothing had sized that
  container to the page since Paged.js was removed: the polyfill used to
  stretch each page root to the page area for free, and the native engine
  replaced it with nothing, so the container shrink-wrapped its text. Both
  renderers now publish the page's content height for the page context an
  element is in (per named page, from the author's own `@page` rules — the
  compiler on `:root` plus every `page:` selector, the viewer on each strip),
  and core CSS sizes page roots to it. Preview and print agree on this by
  construction: the parity gate's divergences on the CSS-authoring fixture
  dropped from 14 to 2, and the forced-break fix below closed the last two —
  the gate now passes every committed fixture with nothing excused, viewer and
  print page counts identical throughout.

- **Right-click reaches an image layered behind the page.** A `.gp-behind`
  image — a full-page plate, a watermark, a background texture — always lost
  the right-click to the text sitting on top of it, so its context menu (alt
  text, size, position, replace) was unreachable at every point on the page.
  The preview now looks through the whole stack under the pointer and picks the
  image behind it, without ever stealing a click aimed at a visible image, a
  link, or margin-box furniture. Keyboard-invoked menus are unaffected.

- **Two-column and spread view no longer go dead on covered pages.** Where one
  run of pages is pulled up over the tail of the previous run, the upper run's
  invisible box blanketed the page underneath: right-click, click-to-source,
  link clicks, and even plain text selection did nothing there — 60 of 60 probe
  points dead in two-column view, all of them healthy in single-page view. The
  viewer's own run and strip boxes are now transparent to the pointer, and your
  content takes the clicks again.

- **A chapter that starts a new page now starts it in the preview too.** When a
  forced break sat on the first thing inside a wrapper — the ordinary shape of a
  chapter opener — the PDF moved the whole wrapper to the new page while the
  preview left its first fragment at the foot of the previous one. The opener
  painted on the wrong preview page, and every cross-reference to that chapter
  showed a page number one too low. The viewer now carries a first-child forced
  break up to the box that actually begins the page, which is what Chromium
  prints. The preview↔print parity gate passes every committed fixture with
  nothing excused.

- **The `engine.layer.trapped` diagnostic stopped crying wolf about clipping.**
  It treated *any* ancestor with `overflow` other than `visible` as defeating a
  `.gp-behind` element, so a sound pinned plate under a page that merely sets
  `overflow-x: clip` was reported as broken — on a real book whose printed page
  was measured pixel-identical to an unclipped one. Clipping cuts; it never
  reorders layers. The audit now warns only when the element's box actually
  crosses a clipping edge, and says how far over it goes. The stacking-context
  half of the check is unchanged.

- The version shown on the start screen, on the Help tab, and in copied problem
  reports was Electron's version rather than Gutterpress's when running an
  unpackaged development build. Installed builds always reported correctly.

- **Breaking: sync never asks — it always converges.** Field experience showed
  the interactive conflict machinery was the wrong shape for a small writing
  team: an author hit "This project changed in two places," picked a version,
  and dead-ended on "Couldn't update the online copy" no matter what they
  chose. That machinery is gone. When both sides change the same passage, sync
  completes and keeps BOTH versions in the one file, wrapped in standard
  `<<<<<<< your version` / `>>>>>>> online version` markers — visible in the
  editor and loud in the preview until you blend them (a toast names the
  files). A file deleted on one side but edited on the other keeps the edit.
  A binary file changed on both sides keeps the newer one; for images a small
  non-blocking picker shows both versions side by side afterwards so you can
  swap in the other with one click. Nothing is ever lost — the other version
  of anything remains in Previous versions. Removed with the machinery: the
  per-file conflict dialog, the `(online copy)` side files, the conflict
  status pill state, and the "resolve before exporting" PDF block.
- **Breaking: repair is one automatic pipeline.** The 16-handler recovery
  subsystem (risk policies, backup zips, confirmation dialogs, guidance
  dialogs) is replaced by a single `repairRepo()` that runs silently behind
  the "Tidying up sync…" status: sweep stale locks → clear interrupted
  operations left by other git tools → rebuild a corrupt index → reattach a
  detached HEAD (rescuing stranded work into a branch) → and, only as a last
  resort, rebuild `.git` from the online copy — keeping the old history
  folder on disk (`.git-damaged-<timestamp>`), salvaging every readable
  commit (unpushed versions included) back into the repaired history, and
  never touching your project files. `gutterpress repair` drives the same
  pipeline from the terminal with one y/N prompt.
- **Breaking: `var()` inside `@page` now resolves, or fails loudly — never
  silently wrong.** Two reproduced bugs: a custom property in `@page { size }`
  silently fell back to US Letter, and one in `@page { margin }` silently zeroed
  your margins *and* disabled the shrink-to-fit guard. Custom properties are now
  resolved for the `@page` declarations Gutterpress parses itself (`size`,
  `margin`/`margin-*`, `bleed`), from `:root` in any stylesheet in the set, plus
  `var(--x, fallback)` fallbacks. Anything still unresolvable — or resolving to
  a value that isn't valid geometry — **hard-errors and names the rule and
  declaration** instead of guessing. This is breaking in the sense that a book
  which was silently building at the wrong trim will now stop and tell you.
  Fixed en route: comments between declarations were mishandled, which had been
  silently dropping `var()`-based mirrored binding margins — every page context
  resolved to the same margins, so `:left`/`:right` never mirrored.
- **A stray directory named `.git` no longer captures every project beneath
  it.** The ancestor walk that decides whether a folder lives inside a
  repository accepted anything merely *named* `.git`, so one junk directory high
  in the tree reclassified everything under it — observed with a `/tmp/.git`
  holding a single unrelated file, which made every project under the OS temp
  directory report as versioned and refuse to initialize version history. The
  walk now checks for a real `HEAD`. Classification of the folder you actually
  opened stays lenient on purpose: a `.git` with an unreadable `HEAD` is a
  *corrupt* repository and must route to recovery as damaged, not present itself
  as a fresh folder to set up.

- **"Add to application menu" could leave you launching an old version.** The
  action copies the app you're running, so upgrading and not re-running it
  left the menu opening the previous build — while Settings still said
  "installed", with nothing anywhere explaining why the app never seemed to
  change. Settings now detects it (by recorded version, and by comparing the
  two copies for a same-version rebuild) and offers **Update menu entry**,
  naming both versions.
- Creating a project from any starter template failed in the packaged desktop
  app with a "could not create the project files" error naming a missing file
  inside `app.asar`. The app's own build was inlining a copy of the Gutterpress
  library without the template, theme, and schema files it reads at runtime.
- The welcome screen's Accounts and Help tabs could not be scrolled: anything
  past the height of the window was unreachable, and the footer overlapped the
  panel's text.

- The live preview no longer starts every source file on a new page. It was
  injecting a `.pmd-chapter{break-before:page}` rule that `gutterpress build` has
  no equivalent for, so any project that splits one chapter across several
  source files previewed with different page boundaries than the PDF it
  produced. Preview and build now break only where project CSS or a
  Gutterpress layout marker says to. Measured on a 292-page book whose chapter 2
  spans nine source files: 227 of 293 preview pages previously carried
  different content than the build; now every page carries the same content the
  build puts there.
  Source attribution now annotates existing blocks instead of inserting a
  file-level wrapper, so authored structural selectors see the same element tree
  in preview and build. Eligible edits to one Markdown source rerender and splice
  only that chapter into the live preview; CSS changes, source-list changes, and
  edits that cannot be isolated safely still trigger complete-document
  pagination. Both paths preserve the build's cross-file page flow.

## [0.8.3] - 2026-07-22

### Changed

- The viewer's main toolbar was rebuilt on a modern responsive layout (an
  in-flow three-column grid with container-query collapse stages, extracted
  into its own `AppToolbar` component) so controls can no longer overflow or
  overlap at any window size, from full-screen desktop down to phones. The
  primary actions are now ordered Publish, Export, Save — with Save as the
  right-most button.
- The toolbar's page indicator is now a page picker: clicking "3 / 24" opens
  a dropdown with an entry for every page and the current page selected,
  replacing the type-a-number box.
- Project settings (details, look & style, plugins) moved out of the cramped
  left-sidebar Config tab into a full-screen view patterned after the app
  settings, opened from the toolbar's More menu. The left panel now has four
  tabs: Projects, TOC, Files, and Media.
- On small screens the pane switcher is just Markdown and Preview — the
  defunct style/CSS tab is gone.
- Text-character icons (arrows, check marks, disclosure triangles, stars,
  emoji) across the viewer were replaced with proper SVG icons.
- The toolbar's overflow (⋮) menu is gone: Export now opens an export dialog
  (choose PDF with an optional print-safety validation pass, standalone HTML,
  or save the project as a reusable template), Project settings is a dedicated
  toolbar button beside the editor toggle, Focus mode moved onto the editor
  toolbar (next to snippets, still Ctrl+Shift+F / Esc), and Advanced setup is
  merged into Settings → Connections (all its old entry points land there).
- The page picker's dropdown options are explicitly themed so the list can
  never render unreadable (same-color text on background), and the desktop
  window title now mirrors the open book's title.
- Project settings polish: the manifest's source files are managed with a
  drag-and-drop list (reorder chapters, include/exclude files) instead of a
  textarea, and the collapsible "Advanced" disclosures were flattened into
  always-visible sections.

## [0.8.2] - 2026-07-21

### Changed

- Desktop update checks now follow an explicit **update channel** — Stable
  (default), Beta, or Alpha — chosen under Settings → App → Updates, replacing
  the "Get prerelease updates" toggle. Channels are inclusive downward: Beta
  also receives stable releases, Alpha receives everything. An existing
  prerelease opt-in migrates to the Beta channel automatically.
- The release workflow only accepts `-alpha.N` / `-beta.N` prerelease
  versions (matching the app's update channels; suffixes like `rc` are
  "custom channels" to electron-updater and would strand their users), always
  builds the viewer installers (the `skip_viewer` "RUNTIME release" mode is
  removed — a release without the updater feed files broke update checks),
  and verifies the electron-updater feed (`latest.yml` / `latest-linux.yml`
  present, version-matched, all referenced installers attached) before
  publishing. The Docker publish workflow now runs only via its explicit
  dispatch from the release workflow.

- The library now requires Node 22+ (the oldest currently supported LTS; the
  previous `>=18` floor spanned releases without `AbortSignal.any`, where a
  network deadline could be silently dropped). The release pipeline and
  Docker image now build and run on Node 22 as well. Users of the standalone
  CLI binary and the viewer app are unaffected — both ship their own runtime.

### Fixed

- Connecting or syncing to a plain `http://` remote with a stored credential
  now fails loudly with a dedicated "insecure connection" message instead of an
  endless "reconnect" loop — and "Test connection" obeys the same rule, so it
  can no longer send a token in cleartext (or report Connected while sync
  fails). Recovery no longer deletes the host's credential in that situation,
  and IPv6-loopback (`http://[::1]`) daemons receive credentials as documented.
- A sync interrupted mid-download (network stall + timeout) can no longer
  strand the remote-tracking branch pointing at data that never arrived — which
  previously forced a full re-download and a spurious repair pass on the next
  sync. The interruption guard itself is also tolerant of a damaged ref
  store, so a broken repository can never be blocked from its own repair
  fetch.
- A transient settings-file read error (e.g. a backup tool briefly holding the
  file) no longer causes a settings change to silently reset every other
  setting to defaults.
- Closing the viewer while a version-history snapshot is being committed no
  longer risks killing the commit mid-write (which left the project needing
  repair on next launch).
- Publish tools that hand output to a helper process no longer risk truncated
  output, and every publish command now gets the stalled-network timeout by
  default instead of only where a provider remembered to pass it. The itch.io
  and Shopify API calls (and theme imports from a URL) now time out on a
  stalled connection too, with the same friendly messages.
- When background auto-sync fails, the sync status now shows the actual
  explanation (for example the insecure-address guidance) instead of only a
  generic error state.

### Changed

- Internal consolidation from a follow-up code review: one shared
  spawn/timeout core, one fetch-with-timeout helper, one renderer-send guard,
  one shared HostServices test fixture, fewer redundant sync preflight scans,
  and the PDF inspection cache is now released at the end of each validation
  run. No author-facing behavior changes beyond the fixes above.

## [0.8.1] - 2026-07-17

[Full Changelog](https://github.com/dimm-city/print-md/compare/v0.8.0...v0.8.1) ·
[Release notes](https://github.com/dimm-city/print-md/releases/tag/v0.8.1)

### Fixed

- Sync, clone, push, pull, and publish now time out on a stalled network
  connection instead of hanging forever (and no longer wedge later operations
  on the same project).
- Changing two settings in quick succession no longer risks silently reverting
  one of them, and a malformed settings write can no longer corrupt a section.
- Opening an external link now only accepts `http(s)` URLs.

### Changed

- Internal robustness, dead-code removal, and CI hardening from a code-quality
  audit — see `docs/reviews/code-quality-audit-2026-07-16.md`. No changes to
  author-facing behavior beyond the fixes above.

## [0.8.0] - 2026-07-15

[Full Changelog](https://github.com/dimm-city/print-md/compare/v0.7.1...v0.8.0) ·
[Release notes](https://github.com/dimm-city/print-md/releases/tag/v0.8.0)

### Added

- **Writer-focused editing.** Create, rename, copy, and delete files and
  folders from the project tree; author `@marker` syntax with editor
  completions; resize the editor/preview split; and use focus mode for
  distraction-free writing.
- **Guided publishing.** Publish from the toolbar through a wizard with saved
  credential selection and a preflight step that identifies blocking errors
  and warnings before publishing.
- **Theme package import.** Import themes from ZIP packages, folders, or CSS
  files; preview them before applying; and revert to the previously applied
  theme.
- **More visible project controls.** Added a toolbar Save action, a collapsible
  table of contents, version-history workspace restore, and centralized
  Connections settings.
- **Prerelease update opt-in.** Desktop users can enable release-candidate and
  other prerelease update notifications under Settings → App → Updates.
- Build and preview now surface author-facing layout warnings in their logs.

### Changed

- **Sync status overhaul.** One source of truth now drives sync state and
  guidance, removing misleading status and dead-end recovery paths.
- Replaced the settings dialog with a full-window, tabbed settings view.
- Removed the separate startup splash window; startup now stays within the
  main workspace.
- Decomposed and hardened the desktop host and CLI build, preview, and release
  paths.

### Fixed

- Protected the preload bridge from remotely loaded content, preventing
  untrusted pages from reaching desktop capabilities.
- Prevented editor data loss and corrected errors in saving, configuration,
  sync-conflict, export, publishing, theme import, and table-of-contents flows.
- Enforced theme ZIP size limits before decompression.
- `print-md validate --phase` now rejects unknown phase names instead of
  reporting a successful validation.

## [0.8.0-beta.2] - 2026-07-14

### Added

- **Editor layout controls.** The editor/preview split is now a resizable
  gutter with snap points and keyboard resize (#103), plus a distraction-free
  focus mode (#104).
- **Guided publish preflight.** The publish wizard gained a preflight step that
  surfaces blocking errors and warnings before you publish, with an author
  override (#105).
- **Theme package import.** Import a theme from a packaged ZIP, a folder, or a
  single CSS file, preview it live on hover over a canned sample spread, and
  revert to the previously applied theme at any time (#106).

### Testing / infra

- Added an **advisory** preview re-render latency gate
  (`tests/perf/rerender-latency-gate.mjs`) with the `bench/novel-50p` fixture
  (#107). Its `perf-baseline.json` median is a placeholder until captured with
  `npm run rerender-baseline`.

## [0.8.0-beta.1] - 2026-07-13

[Full Changelog](https://github.com/dimm-city/print-md/compare/v0.7.1...v0.8.0-beta.1) ·
[Release notes](https://github.com/dimm-city/print-md/releases/tag/v0.8.0-beta.1)

### Added

- **Writer-focused editing.** Create, rename, copy, and delete files and
  folders from the project tree; author `@marker` syntax with editor
  completions; and manage a project's look and styles through a clearer
  settings flow.
- **Publishing workflow.** Start publishing from the toolbar, complete a
  guided wizard, and select, switch, or add saved credentials for each
  provider. The CLI can now target a specific saved credential when connecting
  or disconnecting a provider with `print-md publish --account` (keep several
  accounts per provider); publish-time credential selection is driven by the
  manifest `publish.<id>.credential` or the stored default.
- **More visible project controls.** Added a toolbar Save action, a
  collapsible table of contents, version-history workspace restore, and
  centralized Connections settings.
- Build and preview now surface author-facing layout warnings in their logs.

### Changed

- **Sync status overhaul.** One source of truth now drives sync state and
  guidance, removing misleading status and dead-end recovery paths.
- The desktop host and CLI build/preview paths were decomposed and hardened,
  with stronger build, preview, and release verification.
- Removed the separate startup splash window; startup now stays within the
  main workspace.

### Fixed

- Protected the preload bridge from remotely loaded content, preventing
  untrusted pages from reaching desktop capabilities.
- Prevented editor data loss and corrected errors in saving, configuration,
  sync-conflict, export, publishing, and table-of-contents flows.
- `print-md validate --phase` now rejects unknown phase names instead of
  reporting a successful validation.

## [0.7.1] - 2026-07-07

[Full Changelog](https://github.com/dimm-city/print-md/compare/v0.7.0...v0.7.1) ·
[Release notes](https://github.com/dimm-city/print-md/releases/tag/v0.7.1)

### Added

- **Publish providers (#35).** Push a finished book to distribution platforms
  from the new `print-md publish` command (headless/CI-safe: `--dry-run`,
  `--json`, env-var credentials) and the desktop app's Project settings →
  Publish section. Five providers: **itch.io** (direct upload via butler,
  auto-downloaded on first publish), **Azure Static Web Apps** (deploys the
  HTML export via the SWA CLI), **Shopify** (creates/updates the product via
  the Admin GraphQL API), and guided flows for **DriveThruRPG** and **Amazon
  KDP** (no upload APIs exist — print-md validates, stages an upload package
  with a listing sheet, and opens the platform's upload page with a
  checklist). Non-secret settings live in the manifest's new `publish:`
  section; API keys are stored in the OS keychain (desktop) or the `0600`
  user-config credential store (CLI) — never in the project folder.

### Changed

- Code-quality remediation across five refactor phases: dedup, structured
  checks, and breaking up several "god files" into composition roots.
- Preview rendering and ZIP backup now use `fflate`.
- Layout scope management refactored to stack-based frame tracking.
- **Repo-root sessions.** A project is its whole repo: added a book switcher,
  removed dead restore-UI code, and hardened recovery.
- Added a welcome landing screen for the startup and empty states.

### Fixed

- `markdown-it-paged`: chapter labels now propagate to every page, col-split
  depth resets per render (was leaking across chapters), and ambiguous marker
  tokens now warn instead of silently misbehaving.
- `release`: version input is normalized before semver validation.

## [0.7.0] - 2026-07-02

[Full Changelog](https://github.com/dimm-city/print-md/compare/v0.6.2...v0.7.0) ·
[Release notes](https://github.com/dimm-city/print-md/releases/tag/v0.7.0)

### Changed

- **Git recovery overhaul.** Interrupted-operation repair, one shared
  classifier, uniform locking, a library preflight check, and a repair CLI
  command.
- Replaced the custom hot-swap web-UI updater with `electron-updater`.
- Release pipeline and auto-update hardening from a deep review pass.
- The release workflow now dispatches `docker.yml` explicitly — a
  `GITHUB_TOKEN`-authored release never triggers it on its own.

## [0.6.2] - 2026-07-01

[Full Changelog](https://github.com/dimm-city/print-md/compare/v0.6.1...v0.6.2) ·
[Release notes](https://github.com/dimm-city/print-md/releases/tag/v0.6.2)

### Fixed

- Recover from an interrupted rebase/cherry-pick, with a clearer
  guidance call-to-action on the fix screen.

## [0.6.1] - 2026-07-01

### Added

- **Windows installer.** Full releases now attach a Windows `.exe` installer in
  addition to the portable zip, so non-technical users can download one file and
  install print-md without manually extracting folders.

### Fixed

- **Safer sync with open editor files.** The editor now checks the live file on
  disk before saving, refuses to overwrite pulled/externally changed content, and
  surfaces the existing Reload / Keep mine choice instead. Background sync now
  tells the UI when pulled files changed locally, so open buffers and problem
  checks refresh even when the shallow folder watcher misses nested file updates.

## [0.6.0] - 2026-06-30

[Full Changelog](https://github.com/dimm-city/print-md/compare/v0.5.4...v0.6.0) ·
[Release notes](https://github.com/dimm-city/print-md/releases/tag/v0.6.0)

### Added

- **PWA scaffolding (#33).** A File System Access `WebAdapter`, a service
  worker, and offline support laid the groundwork for running the editor in a
  browser — desktop-only for now; full PWA support is tracked separately.
- **Mobile-friendly editor (#34).** A single-column, tab-switched layout
  (Markdown / CSS / Preview) usable down to phone widths.
- **Snippets, project templates, a Plugin Manager, and a Theme Manager**
  (#29, #30, #32).
- **CSS-file picker (#66).** Choose which stylesheet to edit, on any screen
  size.
- View the project's git/sync activity log from the status pill.

### Changed

- **Single standard package.** The library and CLI are now one
  `@dimm-city/print-md` package with no custom build step.
- `FolderRef`/`FileRef` replace raw path strings in the viewer's platform
  contract — groundwork the PWA work builds on (#49, #61).
- Migrated 44 IPC handlers to SvelteKit server routes.

### Fixed

- Sync/build-runner deduplication and a racy-index data-safety fix (#49, #50,
  #52).
- Issue #68 follow-ups: type consolidation, accessibility, UX polish, and
  removal of dead surface area.

## [0.5.4] - 2026-06-22

### Added

- **Definition lists.** print-md now parses the standard PHP-Markdown-Extra /
  Pandoc definition-list syntax — a `Term` line, then a `: definition` line —
  emitting plain `<dl><dt><dd>`. Implemented via the canonical `markdown-it-deflist`
  plugin in the core markdown pipeline (definition lists are not part of
  CommonMark/markdown-it core). Purely additive: content without the `: `
  definition-line syntax renders unchanged.

### Fixed

- **Recovery overlay crash.** The recovery overlay took a prop named `state`,
  which shadowed Svelte's `$state` rune and miscompiled state reads into store
  auto-subscriptions — crashing the overlay with `state.subscribe is not a
  function` in production builds. The prop is now `recoveryState`.

## [0.5.3] - 2026-06-19

[Full Changelog](https://github.com/dimm-city/print-md/compare/v0.5.2...v0.5.3) ·
[Release notes](https://github.com/dimm-city/print-md/releases/tag/v0.5.3)

Maintenance release. No pull requests were listed against this tag; see the
full diff above for the exact changes.

## [0.5.2] - 2026-06-16

### Added

- **Automatic recovery from sync problems.** If print-md ever finds your project
  in a confusing version-control state, it now quietly puts things right — saving
  a backup of your work **first** — and shows only a small "Tidying up your sync"
  message while it does. You're asked to decide **only** when a repair could be
  risky (with a plain-language confirmation that notes the backup), and if it
  can't safely continue it stops and shows simple next steps plus where the backup
  was saved. Your files are never deleted and the online copy is never forced.
- **Compare versions in a conflict.** When the same text file changed in two
  places, the "Changes happened in two places" screen now has a **Compare
  versions** view showing *your version* next to *the online version*, so you can
  choose with confidence. "Keep both" stays the recommended, lossless default.
- **A bottom status bar.** Sync status and a saving indicator ("Saving…" /
  "All changes saved") are now always visible at the bottom of the window, with a
  one-click refresh to **sync now** and a **Save now** action — so you can always
  see, and force, where your work stands.

### Changed

- The Edit toggle now sits to the left of the page-navigation buttons, which stay
  centered in the toolbar.
- Sync and save status moved out of the toolbar into the calm, always-readable
  bottom status bar; the sync indicator reads as plain status text rather than a
  button.

### Fixed

- A healthy, in-sync project opened from a **subfolder** could wrongly be treated
  as damaged and trigger a "repair" — which, in some setups, could exhaust memory
  and crash the app. Recovery now correctly recognises the project's repository
  and only runs for genuinely broken projects.
- Recovery backups are now **streamed to disk**, so backing up a large project no
  longer risks running out of memory.
- The **History** tab and the **Problems** list now refresh after saves, syncs,
  snapshots, and restores instead of going stale.
- The Help window now shows the web UI version without expanding the system
  details.

## [0.5.1] - 2026-06-15

### Added

- **Transparent background sync.** When a project is connected to an online
  repository, print-md now keeps it in sync automatically — pulling teammates'
  changes shortly after you open it and periodically while you work, and sending
  yours up — with no buttons to press. The only thing you see is a small status
  ("Saving changes…" / "Everything is in sync"). You're prompted **only** when
  the same file changed in two places, with plain-language choices: **Keep my
  version**, **Use the online version**, or **Keep both** (the safe, lossless
  default). Auto-sync defaults on for connected projects; a Settings toggle can
  pause it.

### Changed

- **A project is its git repo.** Opening a folder — the repo root or any
  subfolder — now syncs the whole repository (plain Git), removing the previous
  per-book scoping that made the two behave differently.
- The separate manual Sync dialog and the History-tab Pull/Push controls were
  removed in favour of the transparent flow above.
- Substantial internal simplification: the sync engine now decides direction
  with a single merge-base check, and ~2,700 lines of dead/over-engineered sync
  and preview code were removed (behaviour unchanged).

### Fixed

- Auto-sync now pulls promptly when you open a project (previously it could wait
  several minutes).
- The deep-history "phantom New changes online" badge is gone.
- The primary accent colour now meets WCAG AA contrast against white text.
- Windows cross-chapter follow-highlight in the preview.

## [0.5.0] - 2026-06-11

### Added

- **Remote Git, for non-technical writers.** Connect a project to GitHub with a
  one-time device-flow sign-in (OAuth App — every repo you can access is
  visible, no per-repo install). Clone a project, and a book that lives inside a
  larger repo uses that repo's history and sync (multi-book picker included).
- **Workspace UI.** A tabbed left-panel sidebar (Table of Contents, Files,
  Media, Projects, History), an editor toolbar with markdown actions + image
  insert, a Media panel to browse/import/inspect project images, and a Problems
  panel that surfaces lint results in the app.

### Changed

- Sync was rebuilt fetch-first with distinct Pull and Push; "check for updates"
  is now refs-only (no history walk), so it stays fast on large repositories.

### Fixed

- Numerous viewer UX and sync-robustness fixes (responsive toolbar, themed
  scrollbars, render-overlay scoping, full-speed initial render, and more).

> **0.3.x–0.4.x:** no release notes are available for this range, on GitHub or
> here. The [0.5.1 release notes](https://github.com/dimm-city/print-md/releases/tag/v0.5.1)
> record that the project's git and release history was reset at that release
> to remove private material that was never intended for public distribution
> — the corresponding tags and GitHub Releases no longer exist. `CLAUDE.md`'s
> discussion of "milestones 0.4.0 and 0.5.0" and the `0.4.0-beta.4`
> renderer-purity crash (see `docs/adr/0004-platform-abstraction.md`) are the
> only surviving record of what shipped in that range.

## [0.2.1] - 2026-06-04

### Added

- **Viewer: web-UI auto-update.** The desktop viewer now updates its SvelteKit
  UI bundle automatically from GitHub Releases (a separate `web-v*` release
  line, independent of the installer `v*` line). Updates are verified with an
  Ed25519-signed manifest and SHA-256 bundle integrity, downloaded and staged
  in the background, applied via an in-app **"Update ready / Apply now"** banner
  (or on next launch), and protected by a health-gate watchdog that rolls back
  a bundle that fails to boot. A manual **"Check for updates"** control is in
  the toolbar. The Electron shell and the library continue to update via a
  normal installer download.
- **Viewer: System info** now reports the Web UI bundle version alongside the
  Electron shell ("Viewer") version — they can differ after a web-UI update.

### Fixed

- **Viewer: System info** now resolves the library version (previously shown as
  `unknown`).
- **Viewer:** the "You're up to date" notification no longer appears twice on a
  manual check, and no longer fires at all on the silent background launch check
  (it only surfaces a banner when an update is actually staged).

## [0.2.0] - 2026-06-04

- Viewer workflow improvements: static-SPA (`adapter-static`) + `app://`
  architecture with IPC instead of HTTP routes, and PDF export via Electron's
  bundled Chromium. See the v0.2.0 release notes for details.

[0.10.6]: https://github.com/dimm-city/gutterpress/compare/v0.10.5...v0.10.6
[0.2.1]: https://github.com/dimm-city/print-md/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/dimm-city/print-md/compare/v0.1.13...v0.2.0
