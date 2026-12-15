# Publishing (#35)

Gutterpress can push a finished book to distribution platforms — from the CLI
(`gutterpress publish`, CI-safe) or by pressing **Publish** in the desktop
app's toolbar.

Both run the same publish ([ADR 0012](adr/0012-one-publishing-system.md)):
it gets the latest changes, checks the book's source, lays the book out once,
makes each file a target needs once (the PDF and the PDF/X come from the
same layout; the website in a folder of its own, `dist/<slug>-website/`, so
nothing else goes with it), checks each file against the rules of each
target it goes to (a plain PDF is never held to the checks only a PDF/X can
pass), and sends it. A target whose file breaks its rules is held back alone until
you send it anyway. Checks are on by default; one switch turns them off.

## Targets

A target is a place the book goes. Each one says which file it gets: a fixed
one, or a choice saved as `publish.<id>.format`.

The **smaller PDF for screens** (`pdf-screen`) is the book's PDF with each
picture kept at 200 ppi of the largest size it is printed at, and colour
pictures stored as JPEG. It is made from the same render as the PDF, so its
pages, text, links, bookmarks and tags are the same. Use it for a download:
a book with full-page art can shrink from hundreds of MB to tens. Nothing
trims or presses it, so it is held to no print-only check (safe margins,
bleed, ink, transparency, print resolution) whatever the book's preset, and
it is not offered where the file is printed (KDP, DriveThruRPG print).

| Target | id | File | How it works |
|---|---|---|---|
| A folder on this computer | `local` | PDF, PDF for screens, PDF/X or website | Copies the file to a folder (default: `dist` in the book). |
| itch.io | `itch` | PDF or PDF for screens | Real upload via [butler](https://itch.io/docs/butler/), itch.io's official CLI. Auto-downloaded on first publish. Held to the digital rules. |
| DriveThruRPG (print) | `drivethrurpg-print` | PDF/X | **Guided**: DTRPG has no publisher upload API. Gutterpress stages a checked package and opens the publisher hub with a checklist. Held to DTRPG's print rules; needs qpdf and Ghostscript. |
| DriveThruRPG (digital) | `drivethrurpg-digital` | PDF or PDF for screens | **Guided**, as above. Held to the digital rules. |
| Amazon KDP | `kdp` | PDF or PDF/X | **Guided**: Amazon has no KDP API (automation violates its ToS). Gutterpress stages a KDP-ready package and opens kdp.amazon.com with a checklist. |
| Azure Static Web Apps | `azure-swa` | website | Deploys the static-site export via the [SWA CLI](https://learn.microsoft.com/azure/static-web-apps/static-web-apps-cli-deploy) (`swa deploy`). Requires the SWA CLI installed (`npm i -g @azure/static-web-apps-cli`). |
| Shopify | `shopify` | PDF, PDF for screens or PDF/X | Creates/updates the product via the Admin GraphQL API. File attachment is a follow-up step in the Shopify admin (digital delivery has no public API). |
| Google Drive | `gdrive` | PDF, PDF for screens, PDF/X or website (zipped) | Uploads to a Drive folder the app created (`drive.file` scope) via a plain-`fetch` resumable upload. Connects with browser OAuth, not a pasted key (#221, [ADR 0011](adr/0011-google-oauth-client-credentials.md)). Re-publishing updates the same file in place, so a shared link stays valid. |

The older names `dtrpg` and `drivethrurpg` both mean `drivethrurpg-print`.
A new target is one entry in the lib's registry (`packages/cli/src/lib/targets.ts`
and its provider); the manifest, the app and the terminal then offer it with
no other change.

"Guided" providers still do real work: they validate the artifact, stage an
upload package (`<output dir>/publish/<provider>/` with the PDF and a
`LISTING.md` metadata sheet; a later build keeps it), and give the author
the exact upload URL and steps. If a platform later ships an API the provider upgrades in place.

### Publishing plugins (experimental, #381)

A book can add targets of its own. A publishing plugin is an extension
package flagged `"gutterpress": { "publish": true }` whose entry exports a
named `publish(outputDir, context)` function; it installs, pins and restores
like any extension. Its id is its package name, built-in ids always win, and
it is listed after the built-ins (`--list`, the desktop's cards) as
`kind: "plugin"`, marked `experimental` (a badge: the kind is what UIs
branch on). It may declare nothing a build loads — no markdown entry, styles,
components or snippets. The author's side is the user guide's
[publishing plugins](../examples/gutterpress-user-guide/08-publishing.md)
section; the contract is in
[Chapter 5](../examples/gutterpress-user-guide/05-plugins.md). Experimental:
it may change or be removed. Its file is chosen like `local`'s (PDF, PDF/X
or website), and the same run makes, checks and sends it with the others.

## CLI

```bash
# What can I publish to, and what's connected?
gutterpress publish --list

# Publish to every target under publish:, or name some
gutterpress publish
gutterpress publish itch gdrive

# Make and check the files without sending anything (CI)
gutterpress publish --dry-run --json

# Send a target whose file broke its rules; or run no checks at all
gutterpress publish drivethrurpg-print --send-anyway
gutterpress publish --skip-checks

# Store an API key. The PASTED key is verified with the platform before it's
# saved (env vars can't shadow it, and a rejected paste leaves any previously
# working key untouched).
gutterpress publish --connect itch --token <key>
echo "$KEY" | gutterpress publish --connect shopify   # or via stdin

# Google Drive has no key to paste — --connect opens the system browser for a
# Google OAuth consent instead, and stores the refresh token it gets back.
gutterpress publish --connect gdrive

# Google Drive: another folder for this run only, when the book's is out of
# your reach (the manifest is not changed)
gutterpress publish gdrive --folder-id <id>   # or --folder "My Books"

# Forget a stored key
gutterpress publish --disconnect itch
```

`--provider <id>` still works as another way to name one target. There is no
`--file`: publish always makes its own files, so publishing from CI needs the
same tools as `gutterpress build`.

Exit codes: `0` success, `1` publish/auth failure, `2` usage error — with
`--json` emitting the structured result for CI.

### Headless / CI credentials

Environment variables override the stored credential, so CI never needs the
credential file:

| Provider | Variable |
|---|---|
| itch.io | `BUTLER_API_KEY` |
| Azure SWA | `SWA_CLI_DEPLOYMENT_TOKEN` |
| Shopify | `SHOPIFY_ADMIN_TOKEN` |
| Google Drive | `GDRIVE_REFRESH_TOKEN` (a refresh token minted by an interactive `--connect` on a workstation) |

## Configuration

`publish:` in the manifest is the book's list of targets: a target is on
because it is there, and one with nothing to set is just its name. Its
non-secret settings sit under it (see `manifest.schema.json`); the desktop
app's Publish view edits the same fields. No `publish:` key means the preset's
targets (`dtrpg` means `drivethrurpg-print`); `publish: {}` means none. An
older book's `targets:` list and `enabled:` ticks are still read with their
old meaning.

```yaml
publish:
  local:
    dir: dist                     # a folder inside the book, relative to it (default: dist)
  itch:
    target: your-user/your-book   # butler push target
    channel: pdf                  # default: pdf
  drivethrurpg-print:
    productUrl: https://www.drivethrurpg.com/product/…   # optional, for updates
  drivethrurpg-digital:           # nothing to set: just its name
  azure-swa:
    env: production               # default: production
  shopify:
    shop: my-store.myshopify.com  # must be the myshopify.com domain — the token is only ever sent there
    productId: gid://shopify/Product/…   # optional, update instead of create
    apiVersion: "2026-04"                # optional
  gdrive:
    folder: My Books              # display name; created at My Drive root if missing (default: "Gutterpress")
    folderId: 1AbC…               # stable id, takes precedence over `folder` — the team's folder (see below), picker-set or hand-recorded from the CLI's post-publish tip
    format: pdf                   # pdf (default) | pdf-screen | pdfx | html — the zipped website export
```

### What is shared and what is private

The team decides where a book is published, so that lives in the manifest and
travels with the book. Each member only brings their own accounts; nobody
edits publishing settings to start publishing.

| Setting | Where | Why |
|---|---|---|
| Which targets (the entries under `publish:`) | manifest | where the book goes is a team decision; a teammate opens the book and finds the same ones |
| A target's file, where it has a choice (`format`) | manifest | |
| itch.io `target`, `channel` | manifest | |
| Shopify `shop`, `productId`, `apiVersion` | manifest | |
| Azure `env`; DriveThruRPG `productUrl` | manifest | |
| Google Drive `folder`, `folderId` | manifest | the team's folder; each member reaches it through their own Google connection, or uses their own folder when they can't (below) |
| Local output folder `dir`, when it is inside the book | manifest, **relative to the book** (`dist`, `exports`) | means the same on every computer |
| Which of your saved accounts the book publishes with (`credential`) | **private** | accounts are yours; a label in the manifest would name an account teammates don't have |
| Local output folder, when it is outside the book | **private** | a personal override; an absolute path is never written to the manifest |
| Your own Google Drive folder, when the book's is out of your reach (`myFolderId`, `myFolder`) | **private** | a personal override; see [Google Drive: the book's folder and your own](#google-drive-the-books-folder-and-your-own) |
| Not sending a target this time (`send: off`) | **private** | your choice for this run, not the team's |

"Inside the book" means inside the book's own folder. (A folder elsewhere in
the same Git repository counts as outside: it is a personal choice, not the
team's.)

The private values are one JSON file per person, keyed by the book's path:
`publish-selections.json` (`0600`) in the Gutterpress user config folder (see
below), read by `gutterpress publish` and the desktop app alike. It holds
labels and paths only, never a key. When the
desktop app next saves one of these values it moves an older book's
`credential` out of the manifest into that file and rewrites an absolute
in-book `dir` as a relative path; opening the wizard rewrites nothing.

**Precedence** when publishing, for each value: your private setting for the
book, then the manifest, then the default. So a book whose manifest still
carries a `credential` or an absolute `dir` keeps publishing, and your own
choice wins over it. `gutterpress publish` and the app read the same private
file, so they make the same choices.

### Google Drive: the book's folder and your own

Gutterpress connects to Google with the `drive.file` scope, which sees only the
folders a person's own connection created or opened. So the folder Ada picked
for the book can be out of Ben's reach even when she shared it with him in
Drive: Drive answers "not found", the same as for a folder that is trashed or
belongs to another account. The rule (#452):

- **The manifest is the team's.** `publish.gdrive.folderId` (or a `folder` name)
  is written only when the book has no folder yet (the first pick), or when
  someone changes it on purpose; the desktop says "This changes the folder for
  everyone who publishes this book." before saving that change.
- **Out of reach: you choose your own.** When the book's folder is not reachable
  with the account this book publishes with, the desktop's Google Drive step
  says so and you pick a folder you can reach (or make one). It is saved in your
  private settings for the book (`myFolderId`, `myFolder`), recorded with the
  book's folder it stands in for and the account you chose it with. The
  manifest is not written, and publishing never creates a folder in its place.
- **It lapses on its own.** Your folder is used while the book's folder and your
  account are the ones it was chosen for. When the team changes the folder (a
  pull, or a merge that kept another member's pick) or you switch accounts, it
  no longer applies: the book's folder is used if you can reach it (and your
  old choice is dropped), otherwise you are asked again. If your own folder is
  gone, you are asked again too.
- **Never a silent switch.** If the book's folder becomes reachable while you
  have your own, you keep publishing to yours; the step offers **Use the
  book's folder**. **Use a different folder just for me** makes a private
  choice while the book's folder is reachable.
- **A folder named only by name** (`folder`, no `folderId`) is each person's own
  folder of that name, found or created in their Drive; the id is never written
  to the manifest. If several of your folders have the name, the desktop asks
  once and saves your choice privately; the CLI uses the most recently changed
  one and says which.
- **Both formats, and re-publishing,** use the same folder: the PDF and the
  zipped website go to whichever folder you publish to, and publishing again
  updates the file there, never the one in the team's folder.

The CLI never writes the manifest when it publishes. When the book's folder is
out of reach the error names it and how to publish elsewhere:
`--folder-id <id>` or `--folder <name>` for that run, or the desktop's
per-book choice.

Sections are keyed by the target id — the same spelling as on the command
line. Each target declares its editable fields
(`PublishProviderInfo.configFields`), which is what the desktop app's
settings form renders — adding a target needs no UI changes.

A publishing plugin's section is keyed by its package name (a scoped name is
quoted: `"@scope/pkg":`) and handed to the plugin as `context.settings`
without the keys core reads from it: `format` (`pdf` | `pdfx` | `html`),
`credential` and `enabled`. Plugins declare no `configFields`, so the desktop shows no
settings form for them.

**Secrets never live in the project.** API keys (and Google Drive's refresh
token — the same store, `kind: "google-oauth"`) are stored in
`credentials.json` (`0600`) in the Gutterpress user config folder
(`$GUTTERPRESS_CONFIG_DIR` → `%APPDATA%/gutterpress` → `$XDG_CONFIG_HOME/gutterpress` →
`~/.config/gutterpress`): one `FileTokenStore` per person, shared by the CLI and the desktop
app and by the Git remote features, so an account connected in either works in the other. It
is readable only by your user account and is not encrypted at rest (the `gh` model; ADR 0012).
Earlier desktop versions kept their accounts encrypted by the OS keychain in the app's own
folder; the app moves them here once, on first use, and keeps the old file beside as
`credentials.json.moved` (likewise `publish-selections.json.moved`). An account the keychain
can no longer read is left behind and needs signing in again.

Token values are never logged, never echoed in errors or host responses, and
never passed on a child-process command line (butler and the SWA CLI receive
them via environment variables; Google Drive's client makes its own `fetch`
calls, no child process at all).

## PDF/X colour {#pdfx-colour}

`--format pdfx` converts the book's RGB to CMYK with Ghostscript, through the
output ICC profile in `pdfx.icc` (every preset defaults to
`profiles/CGATS21_CRPC1.icc`; `--icc` overrides it for one build).

- **The profile sets the gamut and the ink limit.** Nothing else caps the ink:
  CGATS21_CRPC1 holds total ink to about 240% (`#000` separates to about
  C47 M42 Y40 K100 = 228%). `pdf.print.ink-coverage`'s `maxTac` is only the
  threshold the check measures each page's heaviest spot against. A build with
  a profile Gutterpress does not know warns that `maxTac` is not enforced.
- **CRPC1 is a small gamut.** CGATS 21-2 CRPC1 is the coldset-newsprint
  reference condition, the smallest of ISO/PAS 15339-2's seven. It is right for
  `dtrpg` because DriveThruRPG names it; the `book` preset uses it too. A
  coated-stock vendor needs its own profile in `pdfx.icc` (GRACoL2013 CRPC6 and
  ECI ISO Coated v2 are redistributable). Saturated sRGB colours shift visibly
  (a neon magenta or indigo by dE 10-16).
- **Soft-proof before you print.** Open the PDF/X file in Acrobat, Output
  Preview, with the simulation profile set to `profiles/CGATS21_CRPC1.icc`
  (or your `pdfx.icc`).
- **Images are converted as sRGB.** `-dOverrideICC` makes Ghostscript ignore a
  profile embedded in an image, so an AdobeRGB or ProPhoto picture shifts.
  Export images as sRGB.
- **Rendering intent and black-point compensation are Ghostscript's defaults.**
  The build does not set them. Changing them would change every book's colour,
  so it is an open decision, not a fix.
- **Ghostscript 10.03 or newer, and the build checks.** Before 10.03.0,
  pdfwrite ignored the output profile for vector colour and separated through
  Ghostscript's own default CMYK profile (Artifex bug 707350, fixed 2023-11-30):
  `#000` came out C72 M68 Y67 K88 = 295%, over DriveThruRPG's 240%, and a neon
  magenta C40 M85 instead of CRPC1's C34 M74, while the file still embedded
  CRPC1 as its OutputIntent. `-sDefaultCMYKProfile` and `-dRenderIntent` make
  no difference there. Ubuntu 24.04's package (10.02.1) has the bug
  (measured) and Debian 12's (10.0.0) predates the fix; Debian 13's (10.05),
  Ubuntu 25.10's and newer, Homebrew's and winget's carry it (`#000` → C47 M42
  Y40 K100 = 228%, measured on 10.05.0 and 10.06.0). The build warns when its
  Ghostscript is older than
  10.03, and `pdf.print.ink-coverage` reports the ink the pages carry either
  way. On a release whose package is too old, use the Docker image, which
  runs Debian 13's Ghostscript. Artifex's snap is not an option:
  snapd gives it a private `/tmp`, so it cannot read the files Gutterpress
  stages there (every conversion fails with `Unrecoverable error`).
- **The OutputIntent names the printing condition.** With the shipped profile
  `/OutputConditionIdentifier` is `CGATS21-2-CRPC1`, its ICC registry name;
  another profile is named by its own description. `pdf.print.pdfx-markers`
  reports a missing identifier and, for a profile Gutterpress knows, one that
  does not name the embedded profile's condition. The shipped profile is ICC
  v4 (4.2). PDF/X-1a:2001 and PDF/X-3:2002 predate ICC v4, so a strict
  preflight can report the profile's version; DriveThruRPG names this profile
  itself.
- **Black text.** `pdfx.blackText: k-only` (the `dtrpg` default) prints
  near-black text at 24pt or below on the black plate alone, as DriveThruRPG's
  spec requires. `k-only-neutral` also moves other grey text (channels within
  0.04 of each other) there, at about its tone; a coloured ink such as a dark
  brown stays four-colour.
- **Trim and bleed.** The `dtrpg` sheet contains its bleed on the top, bottom
  and outside edge (`page.bleed`). Each page's TrimBox is the sheet pulled in
  on those three edges, mirrored by page parity, and its BleedBox is the sheet.
  A CSS `@page { bleed }` grows the sheet on every side; when both are set the
  TrimBox is pulled in by both, and the crop marks follow it. `pdf.print.bleed`
  asks for the bleed on the top, bottom and outside edge, between the TrimBox
  and the BleedBox, allowing the page-size tolerance (0.5pt); a page with no
  TrimBox counts as short.
- **Validate the PDF/X file.** `pdf.print.color-spaces` and
  `pdf.print.transparency` scan raw bytes, and the plain `--format pdf` file
  packs its dictionaries into compressed object streams they cannot see; the
  ink-coverage check reports a file with no OutputIntent as not measured,
  since an RGB file would be separated through Ghostscript's default profiles.
  They are meaningful only on the `-pdfx.pdf` artifact. The ink-coverage
  check rasterises each page to CMYK at 72 DPI (one pixel per point) and reads
  its heaviest pixel, so a feature narrower than a point is averaged with its
  surroundings; a page Ghostscript does not render makes the whole file "not
  measured", never a shorter book.

## PDF/X and transparency {#pdfx-transparency}

`--format pdfx` (PDF/X-1a, PDF/X-3) is built on PDF 1.3, which cannot represent
transparency. Soft or `rgba()` box-shadows, alpha-channel PNGs, `opacity`, and
blend modes all need it. Ghostscript's own answer is to flatten the whole page
into one bitmap, text included, so the page loses its fonts and `pdftotext`
finds nothing. The build warns when a book does this.

`pdfx.transparency` in `manifest.yaml` chooses what happens (the same default in
every preset):

```yaml
pdfx:
  transparency: flatten-page   # default
  # transparency: preserve-text
  # flattenPages: [4, 13]      # preserve-text: pages to flatten whole anyway
  # rasterDpi: 300             # resolution of pictures made from transparent pages
```

- **`flatten-page`** (default): the page is left to Ghostscript, which flattens
  the whole page. What you see is what the page looked like, but its text is
  gone. Occlusion is preserved: an element painted over text still hides it.
- **`preserve-text`** (opt-in): Gutterpress flattens the artwork itself and keeps
  the text live, on the pages where that is faithful.
  1. Pages that use transparency are found. Every other page is left as it is,
     vector text and shapes. A transparent page that shows no text has nothing
     to keep, so Ghostscript flattens it whole, as in `flatten-page`.
  2. On each such page the **artwork** (everything except the glyphs) is
     composited into one opaque image (300 DPI, or `pdfx.rasterDpi`), and the
     **text** is kept as live
     vector text drawn on top of it. Page boxes (Trim, Bleed, Crop), links and
     the document's metadata stay as they were.
  3. The usual PDF/X steps run on the result, so `pdfx.blackText: k-only` still
     reaches the text on these pages.

  The build reports three groups: pages that kept their text live, pages that
  show no text, and text pages that fell back (below), and it says so when no
  page kept its text. Alpha-channel images are still flagged by
  the `dtrpg` preset (`asset.image.alpha-channel`); a book that opts in
  and uses them sets `checks: { asset.image.alpha-channel: off }` itself.

Under `preserve-text`, to check the result:

```bash
pdftotext -f 3 -l 3 dist/my-book/my-book-pdfx.pdf -   # the page's words
pdffonts dist/my-book/my-book-pdfx.pdf                 # every font embedded
```

`examples/with-print-effects/` is a small book with one effect per page.

**Fallback.** Four kinds of page cannot be split:

- A page whose text is itself drawn with transparency: `opacity` or
  `mix-blend-mode` on a text block, translucent glyph colour, a soft mask over
  the text, or a translucent or knockout group around it. Drawing that text
  opaque on top of a picture changes how it looks (faint text prints solid,
  multiplied text changes colour).
- A page whose text uses a Type 3 font. Chromium emits one for glyphs it can
  only draw as paths: the synthetic bold of `font-weight: 700` on a webfont
  that has only a regular face, and any text with `-webkit-text-stroke`, even
  in a real bold face (`pdffonts` lists it as `Type 3`). The text layer keeps
  no vector paths, so that text would print nothing. For a synthetic bold, use
  a face with that weight or set the font's own weight; for a stroke, remove it
  or accept the fallback.
- A page whose text is painted with a pattern or used as a clip: SVG
  `<text fill="url(#…)">`, a gradient text fill, `background-clip: text`. The
  picture loses the glyphs and the text layer loses their paint, so that text
  would vanish.
- A page with a `repeating-linear-gradient()`, `repeating-radial-gradient()`,
  `repeating-conic-gradient()` or `conic-gradient()`. Chromium prints these as
  a PostScript-function shading, which the artwork picture renders with
  irregular stripes (#386). The check is conservative: it also sends a page to
  the fallback when Ghostscript would have painted that gradient correctly
  (a `conic-gradient()` did on Ghostscript 10.06), so the page loses its live
  text either way.

Such pages are not split and go to Ghostscript exactly as in `flatten-page`;
the build names them, each with the first cause it found. A page can have more
than one, so fixing the named cause can reveal another.

**Flattening chosen pages whole.** `pdfx.flattenPages` lists pages that
`preserve-text` leaves to Ghostscript's whole-page flattening even though they
could be split, using the page numbers the build reports (the PDF's own page
order, not printed folios). Use it for a page whose look depends on something
painted over its text, such as a cover or a tint (see the limits below), so the
rest of the book can still keep its text. Page numbers move when the book
reflows: check the build's report after editing. A listed page with no
transparency is never flattened; the build warns about it.

**Picture resolution.** `pdfx.rasterDpi` sets the resolution of every picture
made from a transparent page: the whole pages Ghostscript flattens and the
`preserve-text` artwork. Unset, Ghostscript flattens whole pages at its default
of 720 DPI and the `preserve-text` artwork is 300 DPI. It changes nothing else:
vector text and shapes, and the book's own images, are not resampled. Lower is
smaller and softer; fine rules and textures show it first. 300 DPI, the
`preserve-text` default, is the common print minimum
(`pdf.print.image-resolution`'s default); DriveThruRPG's quick specification
does not state one.

**A smaller file.** Every picture in a PDF/X build is saved losslessly by
default: the flattened pages, the `preserve-text` artwork, and the book's own
images, which converting to CMYK re-encodes. `pdfx.images: jpeg` saves them as
high quality JPEGs instead, at full resolution:

```yaml
pdfx:
  images: jpeg   # default: lossless
```

`--pdfx-images jpeg` does the same for one build, and the app's Publish view has
**Make the PDF/X smaller**. The 244-page Dimm City Field Guide went from 1,392 MB
to 492 MB, which adds about 2 minutes to a 28-minute build.

A JPEG rounds its colours, which can push dark art over a printer's ink limit, so
each picture is measured and gets the strongest compression that keeps it within
the limit the file is checked against: `maxTac` of `pdf.print.ink-coverage`, or a
publish target's if that is lower. A picture stays lossless when no JPEG of it is
within the limit (art already at or over it) or smaller (flat colour, or a
picture of text). Text, vector art, page boxes and the output profile are not
changed.

Known limits of the pages that are split:

- Rules, backgrounds and shapes are part of the picture, not vectors, so fine
  rules lose their vector sharpness.
- File size depends on the book's content and on `pdfx.rasterDpi`: each split
  page carries a full-page picture, and a whole-page fallback carries
  Ghostscript's own page image. The 228-page Dimm City Field Guide, with
  translucent shadows and tints on 179 pages, is 326 MB with `preserve-text`
  at the default 300 DPI and 759 MB at 600 DPI. Resolution, not the mode,
  drives the size; `pdfx.rasterDpi` sets it in either mode, and
  `pdfx.images: jpeg` shrinks either. Keeping the text
  live is `preserve-text`'s benefit, not the size. Compare PDF/X against PDF/X: an RGB `--format pdf` build is not
  a baseline for a CMYK PDF/X file. One blend mode
  anywhere in a book can make Chromium wrap most of its pages in transparency
  groups, so many more pages are split than the effect's own pages.
- Text is always the top layer. If another element is painted over text, the
  text still shows through, and a translucent tint over text no longer tints
  it. List such pages in `pdfx.flattenPages`; do not use `preserve-text` for
  a book whose look depends on shapes or tints painted over text throughout.
- Keep CSS `filter` off text-bearing elements: Chromium rasterizes those into
  the PDF itself, before this step.

The build lists each fallback page with its cause and the change that fixes it.
Check a `preserve-text` build visually as well as with `pdftotext`: text that
extracts can still be painted wrong.

**For plugin authors.** A plugin cannot choose this; the book's author opts in
with `pdfx.transparency`. If your styles rely on it, say so in your docs, keep
glyph colours opaque and `opacity`/`mix-blend-mode` off text blocks, and don't
paint over text.

## Architecture

Everything lives in the lib (`packages/cli/src/lib/publish/`) and is consumed
by two thin front-ends, mirroring the remote-auth subsystem (docs/architecture-rules.md §7):

```
lib/publish/
  types.ts           PublishProvider contract + PublishDeps (injected seams)
  registry.ts        listPublishProviders() / publishProviderFor(id)
  publish-book.ts    publishBook(): the one run both views start (plan → latest →
                     source checks → one layout → each file once → checks per
                     target → send), and publishPlan()
  explain.ts         a failure's code, plain sentence and original text
  run-publish.ts     runPublish(): preflight → authenticate → upload, for one target
  connect.ts         connectPublishProvider(): verify the pasted key, THEN store
                     (`projectDir` is optional: with no book, as from the desktop's
                     Accounts page, the check reads no manifest settings; a target
                     whose check needs one setting names it as `credential.checkSetting`
                     (Shopify's store domain), passed as `checkValue` and never stored)
  manifest-publish.ts readPublishSettings/setPublishProviderConfig (yaml round-trip);
                     savePublishSettings files each value as shared (manifest) or private
  selections.ts      PublishSelectionsStore: one person's private values per book (account, outside folder, own Drive folder)
  command-runner.ts  injectable child-process seam (secrets via env only)
  butler.ts          butler acquisition (BUTLER_PATH → PATH → cache → download)
  google-auth.ts     GoogleAuthProvider: loopback-redirect + PKCE OAuth connect, client id/secret resolution
  google-drive.ts    plain-fetch Drive REST client: refresh, about.get, list/create folder, resumable upload
  connect-google.ts  connectGoogleDrive(): runs the OAuth flow, then stores the refresh token like any credential
  providers/         itch, drivethrurpg, kdp, azure-swa, shopify, gdrive
  plugin-provider.ts publishing plugins (experimental, #381): discovery from
                     package.json, lookup + restore, the PublishProvider adapter
```

`PublishProvider` (issue #35's interface, adapted; `listDestinations`/
`createDestination` added for #221 so a provider-neutral folder/place picker
works for any provider that has one — currently just Google Drive):

```ts
interface PublishProvider {
  info: PublishProviderInfo;                    // id, kind, format, credential host
  authenticate(req): Promise<PublishAuthStatus>;
  preflight(req): Promise<PreflightIssue[]>;
  upload(req): Promise<PublishOutcome>;         // "published" | "guided"
  listProducts?(req): Promise<PublishProduct[]>;      // API providers
  updateListing?(req, id, metadata): Promise<PublishProduct>;
  listDestinations?(req): Promise<PublishProduct[]>;  // gdrive: app-visible Drive folders
  createDestination?(req, name): Promise<PublishProduct>;  // gdrive: create a folder
  destinationStatus?(req): Promise<PublishDestinationStatus>;  // gdrive: the book's folder or your own (#452)
}
```

Every side effect enters through `PublishDeps` — `tokenStore` (the shared
credential store), `selections` (the person's own choices), `fetch`, `runCommand`, `env`, `configDir`, `onProgress` —
which is what makes providers unit-testable (`publish.test.ts` runs the whole
pipeline with fakes) and keeps the lib free of host concerns.

The desktop app reaches the same code through `/api/publish/*` SvelteKit server
routes (`list`, `connect`, `disconnect`, `set-config`, `run`) that share the
remote-hooks host bridge; the renderer stays PWA-clean (§8) and only ever sees
redacted credential status; they pass the lib the shared credential store and
the shared private store (`PublishDeps.selections`),
and `set-config` is where each value is filed as shared or private. `list` and
`set-config` use the book's providers
(`listBookPublishProviders`: the built-ins, then its publishing plugins);
`run` resolves a plugin through `runPublish`, so plugin code runs in the
Electron main process, never the renderer.
