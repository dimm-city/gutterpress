# What Chromium actually does with CSS Paged Media

Every row here was **measured**, not read from a spec or a compatibility table,
and each names the spike that produced it. If you are building anything on
Chromium's print path, this is the ground truth to build against.

**Gutterpress is pinned to Chrome 152** (`REQUIRED_MILESTONE` in
`packages/cli/src/engine/shared/cdp.ts`; launching an older engine throws). Everything below is a
property of *that engine*, not of "Chromium" in general — §2 is a worked example
of a milestone bump silently disabling a shim with no error anywhere, which is
why the version is pinned.

Measured once, on Chrome **151.0.7922.75**. The `spike/folio/spikes/` harness
that took these measurements (`bun run spikes`, 15 spikes, 217 checks) was
deleted along with the rest of the pre-native-engine scaffolding; no command
in this repo re-runs them today. Every figure below is a one-time measurement
against that specific build, not a continuously re-verified one — a future
milestone bump would need the harness rebuilt before any of this could be
re-checked.

---

## 1. What works natively — the whole premise

These need no shim. A document using only these compiles in one print pass
(`s0`, 29 checks).

| Feature | Measured |
| --- | --- |
| `@page { size }` via `preferCSSPageSize` | 6×9in → MediaBox exactly 432×648pt |
| `@page { margin }` | changes fragmentation (0.5in → 4pp, 2in → 15pp on the same content); ink starts inside the declared box |
| Named pages (`page: name`) | carry their own geometry and force a break between names (8in cover → 6in body in one document) |
| All 16 margin boxes | every one renders; ink sits in the margin band (y=29pt inside a 72pt margin) |
| `counter(page)` / `counter(pages)` | correct on every page |
| `:first` / `:left` / `:right` | all match, and combine with names (`@page chapter:left`) |
| `break-before/after: page`, `break-inside: avoid` | honored (0/25 marked blocks split) |
| `widows` / `orphans` | honored, and identically in multicol |
| Tagged PDF, document outline, embedded font subsets | all emitted by `Page.printToPDF` |
| `@counter-style { system: fixed; symbols: … }` in a margin box | works, including `&`, em-dashes and non-ASCII (`s3`) |

**Multicol and print share the same LayoutNG fragmentation engine.** This is the
load-bearing fact behind on-screen pagination: fragmenting content into columns
of the page's content-box size puts the same content on the same pages as
printing does — 331/331 blocks across five documents (`s1`).

---

## 2. What is missing, and what it costs

| Feature | Status | Consequence |
| --- | --- | --- |
| `string-set` / `string()` | not implemented | running heads need synthesis |
| `leader()` | not implemented | dot leaders need a measured fill |
| `bleed` / `marks` descriptors | dropped by the parser | page geometry must be transformed |
| `break-before: right\|left\|recto\|verso` | **treated as a plain page break** | chapters do not start on a recto; no blank page is inserted (`s10`) |
| `@page :blank` | **never matches** | synthesized blanks need a generated page name to be styled |
| `@page :nth(n)` | not parsed | — |
| `float: footnote` | not implemented | footnotes are a v1 non-goal |
| `position: running()` / `content: element()` | not implemented | `string-set` covers the common cases |

### `target-counter()` / `target-text()` — and why `CSS.supports` cannot be trusted

On the pinned engine, all three of these are true at once:

| | Chrome 151 |
| --- | --- |
| `CSS.supports('content','target-counter(…)')` | **`true`** |
| Declaration retained in CSSOM | **yes** |
| Actually renders | **no** — computes to `none` |

The browser *claims* support, *keeps* the declaration, and *renders nothing*.
Two consequences, both load-bearing:

1. **`CSS.supports` is not a usable feature detector for these.** A shim gated on
   it would switch itself off and silently drop every cross-reference. The only
   honest detector is a render probe: set the property on a probe element and
   read back `getComputedStyle(el, '::after').content`. `s0` did exactly this,
   and asserted both halves — that it does not render, *and* that it falsely
   claims support.
2. **A surviving declaration wins the cascade.** The author's
   `a.xref::after` (specificity 0,1,1) outranks a generated
   `[data-gp-after]::after` (0,1,0), so the author's *empty* value wins and
   the shim's text never appears. A generated override must out-specify the
   author's own rule — see [`DESIGN-RULES.md`](./DESIGN-RULES.md) §4.

**Why the engine is pinned.** Chrome 141 did *not* parse `target-counter()`; it
dropped the declaration, so any override of Gutterpress's won by default. The 151
change flipped that with no error, no console warning, and no failing feature
check — output silently went from `"See target (p. 2)"` to `"See target"`. That
is the whole argument for `REQUIRED_MILESTONE`: an engine upgrade can disable a
shim in either direction, by implementing a feature *or* by half-implementing
it, and a shim cannot defend itself by asking whether the feature exists. Treat
a milestone bump as a code change: raise the pin deliberately, and re-measure
every fact in this document by hand before shipping — the spike harness that
produced them no longer exists (see the note at the top of this file).

**Changing the pin.** Edit `REQUIRED_MILESTONE` and the line at the top of this
file; nothing else states the number. Tests hold the rest to it:
`required-milestone-docs.test.ts` (this file says the same number, and no other
document states one), the desktop's `electron-chromium-floor.test.ts` (Electron's
bundled Chromium is at or above it) and `docker-ci.yml` (so is the Docker image's).

**A workaround for a Chromium bug carries its own expiry test.** When the build
works around something a later Chromium fixes, record the fixing milestone as a
constant and add a canary test with two halves. One fails once
`REQUIRED_MILESTONE` reaches that milestone, and says what to delete. The other
re-measures the bug on whichever Chromium runs it, so the recorded milestone
cannot drift from reality. The `@page` background preload (#152) shows why the
second half matters: when the pin reached 152 its canary named the code to
delete, it was removed in 0.11.31, and it had to come back because the fix in
152 covers the default `@page` rule but not a named page's.

---

## 3. The cascade rules that are not what you expect

### `@page` selector specificity is not applied across stylesheets

Within one stylesheet Chromium ranks page selectors correctly: `@page :left`
beats `@page`, a named page beats both, regardless of source order (measured
four ways). Split the same rules into **two `<style>` elements** and that stops
being true — a plain `@page { @top-center { … } }` in the later sheet overrides
`@page :left { @top-center { content: none } }` in the earlier one.

This matters for any tool that injects generated `@page` CSS, which is exactly
what a shim does. It caused two separate production-shaped bugs here: duplicated
running heads, and mirrored gutters collapsing to a single margin on every page.
The fix is to never depend on the cross-sheet cascade — resolve every page
context and emit it flat (`DESIGN-RULES.md` §3).

### Shorthand and longhand must be resolved in cascade order

`@page cover { margin: 0 }` must beat `@page :right { margin-left: .75in }`
because a named page outranks a pseudo-page. Merging all declarations and *then*
applying `margin` followed by `margin-*` inverts that — the weaker rule's
longhand wins, and a full-bleed cover gets inset by three-quarters of an inch.
Accumulate margins rule by rule, in cascade order, shorthand and longhands
interleaved exactly as written.

---

## 4. Fragmentation details that differ between print and multicol

These are the places where "same engine" stops being enough, and a screen
preview has to compensate.

| Behaviour | Print | Multicol | Compensation |
| --- | --- | --- | --- |
| `<thead>` / `<tfoot>` | repeated at the top / foot of every page the table spans; a header is never left alone at a page foot | on screen, rendered once — unless the group is `break-inside: avoid`, when it repeats and breaks exactly as in print (print media treats every header and footer group that way) | `viewer.css` sets `break-inside: avoid` on them (#454; the script clones and pushes it replaced got the breaks wrong) |
| Overheight images | **split across pages** | fragment across columns (verified equivalent) | none needed; the compiler warns |
| Knife-edge boundaries | — | — | **not compensable**, see below |

### Knife-edge boundaries are inherent

At boundaries decided by a fraction of a pixel, page fragmentation and multicol
can round differently. Measured at the diverging boundary: print keeps a line
with **1.17 pt (1.56 px)** of slack. It is not a container-geometry bug — the
strip height is exactly the print content height, and snapping to the 1/64 px
LayoutUnit grid changes nothing. It is not fixable by an epsilon: `+0.5 px`
removed 77 % of drift events on a 6×9in book and exactly matched its page count,
but did nothing for an A4/mm book (78 → 73 events). The bias is not constant.

Two practical consequences:

- **Fractional page metrics make it worse** — the same content produced 35 drift
  events at 6×9in and 78 at 210×297mm. Presets should prefer pt/px-clean sizes.
- **Which boundaries flip is a property of the engine version** — a second
  reason the version is pinned. The generated corpus sits at 330/331 blocks on
  151, the one divergence being an adjacent-page move. Assert the property that
  is actually true (page counts exact, disagreement only ever adjacent, ≤1 %),
  not an exact match that will rot on the next bump.

The posture that follows: **the PDF is ground truth.** Printed page numbers must
come from compiler measurement, never from the screen preview's page map.

#### #268: re-tested the epsilon, at a more surgical layer, and it still fails

Issue #268 re-opened the epsilon question for the specific EXACT-FIT BOUNDARY
`docs/fixtures/exact-fit-boundary` pins (native-parity-gate.md): print keeps a
`pre` line whose box ends **875.98px** of a 876px column (slack +0.02px), the
viewer's multicol fragmenter lays the same line at **876.36px** (slack
-0.36px) and pushes it, and with `orphans: 3` the whole heading chain above it
moves to the next page in the viewer only.

The candidate tried here is more targeted than the one above: give
`.gp-strip`'s actual fragmentainer `height` (Multicol L1 — the base,
non-wrap-mode rule) a `calc(var(--gp-content-h) + Xpx)` bump, leaving the
`--gp-content-h` **custom property** itself untouched. Every other consumer of
that property — `stripMetrics()`'s `rowStride`, the compiler's published page
height, the page-root `min-height`, the gate's own boundary measurement — reads
the property, not the rendered box, so none of them move. Only Chromium's own
column-break decision sees the extra height. This is a narrower blast radius
than the whole-book epsilon above, and it was worth re-testing on that basis
alone.

| `X` (px) | fixture outcome | full gate (12 fixtures) |
| --- | --- | --- |
| 0 (baseline) | EXACT-FIT (viewer -0.36px) | 11 clean, 1 exact-fit, 0 divergence |
| 0.05 – 0.355 | still EXACT-FIT, unchanged numbers | not run (fixture alone decides) |
| **0.36** (the exact measured shortfall) | **CLEAN** | 12 clean, 0 exact-fit, 0 divergence — every fixture's page count identical to baseline |
| 0.4, 0.5, 1 | CLEAN | 0.5px: 12 clean, 0 exact-fit, 0 divergence, all page counts identical |

Every value at or above 0.36px flips the fixture, and re-running the full
registered gate at 0.36px and at 0.5px changed nothing else — same page counts
on every fixture, including the two full example books (design-guide 54pp,
gutterpress-user-guide 71pp). Taken alone, that looks like a pass by this
issue's own "definition of done."

It is not shipped, for two reasons, both confirmed rather than assumed:

1. **`zoom.test.ts` already asserts the invariant this candidate breaks.**
   `stripRectHeight` is checked against `stripClientHeight` to within 0.05px —
   the test's way of confirming the strip's rendered box has no border/padding
   surprises at any zoom. Any `X > 0` fails it (measured: `X = 0.36` reports
   `360 !== 360.359375` at zoom 1). Loosening that assertion to admit the
   epsilon is exactly the "weaken a test to get green" this project's process
   forbids — the invariant is real, not incidental.
2. **The registered gate has no A4/mm fixture, which is precisely the case
   the ORIGINAL epsilon experiment (above) already falsified.** Every one of
   the 12 registered fixtures is a US Letter book. A 12/12 clean result here
   is evidence the fix works *on US Letter*, which is exactly the geometry the
   original `+0.5px` experiment also matched cleanly — its failure only showed
   up on the 210×297mm book. Nothing in this repo's fixture set can currently
   confirm or rule out the same failure recurring here, and the mechanism is
   identical (a fixed additive bias against Chromium's own sub-pixel
   fragmentainer arithmetic, whose direction and magnitude the section above
   already measured as font/geometry-dependent, not constant). Shipping a
   constant that has one falsifying counter-example on record, into a viewer
   every book renders through, is exactly the "shim that would have to be
   kept forever, tuned per font stack" this project's constitution rules out
   — not a thin, removable fix for a named spec gap, but a permanent guess.

No CSS-level lever was found that reproduces print's actual mechanism (line
boxes land on whole CSS px in the page fragmenter; multicol keeps 1/64px
`LayoutUnit` precision throughout) without also being a blind constant. Doing
that properly would mean snapping every rendered line box to the page grid
inside the multicol fragmenter itself — not exposed to CSS, and far past
"thin shim" territory even if it were. The conclusion stands as recorded
above: **not fixable by an epsilon**, now confirmed at the fragmentainer-only
layer as well as the whole-book layer. The gate's EXACT-FIT BOUNDARY outcome
is the accepted classification for this shape of divergence, not a defect to
close. Chromium bug draft:
[`chromium-bug-drafts/exact-fit-multicol-vs-print.md`](./chromium-bug-drafts/exact-fit-multicol-vs-print.md).

---

## 5. Painting: content is clipped to the content box

**Nothing paints outside the page's content box.** Measured with a 6×9in page
and 1in margins — the content box is 72…360pt:

| Technique | Red ink reached |
| --- | --- |
| `position: fixed; inset: 0` | x ∈ [72, 359] |
| `position: absolute` with negative inset | x ∈ [72, 359] |
| element with negative margins | x ∈ [72, 359] |
| `body { background }` | x ∈ [72, 359] |
| `html { background }` | x ∈ [72, 359] |
| `@page { @top-center { background } }` | y ∈ [0, 71] — margin boxes *can* paint in their own band |

`html { background }` clipping is a **spec deviation**: per CSS Paged Media the
root element's background propagates to the canvas and should cover the whole
page box, margins included.

### But a full-bleed page IS achievable with margins — paint the margin boxes

The clipping rule above says content cannot reach the page edge. It does **not**
say the *page* cannot be covered, because margin boxes paint in their own bands
and there are sixteen of them. Painting all 16 plus the content area covers the
whole page, and the margin boxes remain available for running heads at the same
time. Measured on a 6×9in page with 0.5in margins: ink box `0,0 → 215,323` on a
216×324 raster — **edge to edge** — while `@top-center` still carried a correct
per-page string (`CH-ONE`/`CH-TWO`/`CH-THREE` via a counter-style map).

A **tiled texture** stays continuous across the seventeen painting areas if each
box's `background-position` is offset by its own page coordinates
(`background-position: -Xpt -Ypt`). Verified with a 16px checker at 72dpi: no
visible discontinuity at any box boundary. Those offsets are pure page geometry,
so a compiler can emit them — this is the same class of synthesis Tier 2 already
does for bleed.

This matters because it removes what looked like a hard either/or: a design
wanting a full-bleed page background *and* CSS running heads on every page can
have both. What you cannot do is get there with `@page { margin: 0 }`, because
that deletes the margin boxes the heads live in — and a positioned element is no
substitute: fixed-position elements DO repeat on every page, but `counter(page)`
resolves to `0` outside a margin box, so they cannot know which page they are on.

### Bleed art in the CONTENT flow still only works on zero-margin pages

With `@page { margin: 0 }` the content box *is* the page, and art reaches every
edge — measured `0,0 → 449,665` on a 450×666pt media box.

This dictates how a bleed transform must work. Inflating margins by
`bleed + slug` keeps text correctly positioned relative to trim, but it also
guarantees the content box never reaches the bleed area. Inflating an **authored
zero** is actively wrong: it puts a white border exactly where the author asked
for full-bleed art. The rule that falls out:

```
emitted_margin = authored === 0 ? slug : authored + bleed + slug
```

A zero-margin page then has a content box exactly equal to the bleed box: art
fills it, crop marks stay clear. Everything else keeps trim-relative positioning.
Covers and full-page plates belong on their own `@page name { margin: 0 }`, with
live matter inset by padding.

---

## 6. The measurement channel

How to learn which page an element landed on, without a layout engine of your
own (`s4`, `s7`):

- Chromium emits a **`/Dests` name tree keyed by the element's `id`** — 14/14
  ids resolved to the page the target actually printed on.
- Only ids that something **links to** appear. Measurement must therefore
  instrument what it measures.
- Instrumentation is free: links inside a `display: none` container still
  produce the destinations, and the page count is unchanged (four forms tested,
  all layout-neutral).
- Those hidden links produce **no `/Link` annotations at all** — verified
  `/Annots` count of zero. This matters because Ghostscript rejects `/Link`
  annotations under `-dPDFX`.
- An `id` is **not inert**, though: `h1[id] { counter-increment: chapter }` is
  real theme CSS, and assigning ids renumbered every chapter. Measure through
  ids the author already wrote, or inject a zero-size custom element to carry
  the id (`DESIGN-RULES.md` §2).

The document outline is a second channel (heading → page, 14/14 correct), but
`/Dests` is keyed and needs no title matching.

---

## 7. Other page-level semantics worth knowing

- **`:first` means the first page of the DOCUMENT**, not the first page of a
  named-page run. With a cover ahead of it, `@page chapter:first` never matches.
  A per-chapter opener template is therefore not expressible in standard Paged
  Media at all — this is an engine/spec limit, not a preview limitation. Use the
  content-padding pattern instead (`s6`).
- **`page:` on a descendant is a chapter-*opener* idiom, not a chapter
  template.** `h1 { page: chapter }` gives the heading's own page that template
  and breaks straight back to the default page. If the whole chapter should
  carry the template, put `page:` on the container.
- **`@media print` rules do not apply on screen** — `break-before` computes to
  `auto` until print emulation is on, which a plain document cannot switch on. A
  preview that must render the print stylesheet has to re-inject those bodies as
  screen rules.
- **Nested multicol is fine.** An author's `columns: 2` block inside a
  screen-preview multicol strip fragments identically to print (30/30 tokens).

---

## 8. Margin boxes can carry real component styling

Beyond text, a margin box renders: `background` (color and image, with
`background-blend-mode`), solid **and** dashed `border`, `width: fit-content`,
font/letter-spacing/text-transform, and `counter(page)` — probed together as a
styled "chip" in `@bottom-left`/`@bottom-right`. This is enough to reproduce a
poster-style folio chip without any DOM element.

**Measured NOT supported in margin boxes:** `transform: rotate()` and
`box-shadow`. Probed with deliberately unmissable values (`rotate(-12deg)`,
`box-shadow: 6px 6px 0 #c00`): the chip renders axis-aligned with no shadow.
A design that relies on rotated or shadowed margin-box furniture cannot get it
from a margin box — it needs an in-flow element, which then cannot know its
page number (see the page-counter subsection below).

### Page-counter restart does NOT work from the content flow

`counter-reset: page 1` on a normal element does **not** restart `counter(page)`
in native print — measured: the element sits on page 3 and the margin box still
reads `3`, not `1`. Front-matter → body folio renumbering (roman then arabic
from 1) is therefore **not** expressible in the author's content, and a
compiler must synthesize it. The engine's counter-style map does exactly this:
the symbol list is per-page and arbitrary, so `i, ii, iii, 1, 2, 3…` is just a
different symbol list.

**Built** (`packages/cli/src/engine/shared/synthesis.ts`'s `pageCounterValues`).
`gcpm-extract.ts` records every `counter-reset: page N` declaration
(`GcpmModel.counterResets`); the compiler measures which page each one's
element lands on (`agent.ts`'s `counterResetSites`, same `/Dests` measurement
channel as every other Tier 3 site) and `pageCounterValues` replays the
restart as a plain per-page number list — analytic, one pass, the same trick
`planRectoBlanks` uses for blanks. `counterStyleCss` (`build.ts`) then rewrites
every `counter(page[, style])` found in ANY page context into
`counter(page, gp-page--<style>)`, one generated `@counter-style` per
distinct style keyword actually used (`lower-roman`, plain decimal, …) — so
front matter and body can display the SAME restarted number sequence in
different symbols without the compiler ever having to know which named
context is "active" on which page (Chromium's own cascade still does that
part). The viewer applies the identical `pageCounterValues` output by
overriding the `page` field it feeds `evaluate()` — no CSS synthesis needed
screen-side, since the number substitution can happen directly in JS.

**The interaction that actually broke first**: a recto/verso blank page
inserted before the restart. The blank spacer is a DOM sibling of the element
it precedes, so on screen it falls inside THAT element's named-page run (front
matter or body) — but the compiler gives every blank its own isolated context
(`page: gp--blank`, resolved with no name and only the `blank` pseudo). The
viewer used to have no equivalent: a blank landing right before a restart
picked up the WRONG run's format (`counter(page)` decimal instead of the
unnamed context's `counter(page, lower-roman)`), which is invisible unless the
two contexts actually format differently — exactly this feature. Fixed by
`fragment.ts`'s `blankPageIndices()`, which locates each inserted blank by its
OWN fragment position (not `strip.page`) so `decorate.ts`'s `pageContext` can
resolve it the same isolated way the compiler does.

**A second, compiler-only instance of the same class of bug (found by review,
now fixed)**: `build.ts` built the `gp--blank` named page's CSS separately
from `counterStyleCss`, copying the author's `@page :blank` declarations
VERBATIM instead of through the `counter(page)`->`@counter-style` rewrite. A
blank inserted for a recto/verso break AFTER the restart is already in effect
(not just the "before the restart" case above) printed the raw PHYSICAL page
number — the viewer, which always went through the shared `pageCounterValues`
path, showed the correct restarted folio, so print and viewer disagreed on the
one page in the book that is hardest to spot (it carries no other content).
`counterStyleCss` now owns the `gp--blank` block too (a `hasBlank`
parameter), through the exact same `rewrite` closure every other page context
uses — one function, verified with an independent reader (`pdftotext`): a
fixture with 3pp roman front matter, a restart, and a SECOND forced-recto
break inside the already-restarted body prints the inserted blank as the next
number in the restarted sequence (`…1, 2[blank], 3…`), not the physical page.

**`target-counter()` also has to cross the restart.** A cross-reference
pointing at a page whose folio was restarted used to resolve `target-counter()`
to the MEASURED (physical) page number, while the target page's own margin box
printed the restarted folio — `(p. 7)` pointing at a page that itself prints
folio `4`. Fixed the same way: `synthesis.ts` exports `restartedPageValues`
(resolves `resetSites` against a measured id->page map into the same array
`pageCounterValues` produces) and `toFolioPage` (looks up one physical page in
that array, identity when there is no restart). Both `build.ts`'s
`applySynthesis` (the `targetPage` callback fed to `evaluate()`) and
`decorate.ts`'s `buildMaps` (the `api.targets` map, now built AFTER the
restart's `pageNumbers` so it can convert through them) call the same two
functions — the page a `target-counter()` reference reports can no longer
disagree with the page it points at.

## 9. `zoom` and shrink-to-fit under print

Two measured facts about how Chromium scales a print render:

- **`zoom` dilutes by exactly the glyph-box factor.** `body{zoom:1.364}`
  produced a 1.24× glyph scale, `body{zoom:1.5}` produced 1.364× — both
  consistent with `effective = zoom / 1.1`. Do not compute a zoom factor from
  target glyph sizes without accounting for this.
- **Content wider than the printable width silently shrinks the WHOLE page,
  uniformly** — Chromium does not clip the offending element and does not
  reflow it onto another sheet. Measured: a 1020px box on an 8.5×11in page
  scaled the entire sheet to 0.6666× (a `96px` serif probe printed 53.15pt
  against a 79.73pt control), and the page count stayed at 1. This is the
  trigger behind the compiler's shrink-to-fit hard error and `--allow-shrink`:
  the failure is silent and document-wide, so it has to be caught before
  printing rather than detected after.
- **Any overflow counts, however small, and justified text makes its own
  (#470).** The factor is the page content box's width over the widest
  overflow, exactly: a box 0.5px past a 624px column printed at 624 / 624.5.
  But the print is laid out at that overflow width rounded UP to a whole
  pixel — 625px for both 624.5 and 624.016 — so the scaled lines come out up
  to a pixel longer than the column and the page area's clip cuts the last
  glyph of each full line. Chromium lays each text item of a justified line
  out in 1/64 px units, and a line split into several items — by an
  emphasis, a link, inline code, a formula — can end up to 1/64 px per item
  past the column (measured 1/64 and 2/64 px on real books, 7/64 px with
  every word its own item, never with plain text). `examples/academic-paper`,
  the user guide and the design guide all printed at 0.99995, their lines a
  pixel longer than the preview's, which never shrinks: enough for a line that
  just fits in print to wrap in the preview and move a page break.
  `body { overflow-x: clip }` changes nothing (the body's overflow is the
  viewport's while the root's is `visible`); with the root's set too the
  print is unscaled. `text-align: left` also prints unscaled; clipping every
  formula SVG does not.

  So the compiler, printing only, clips the body's horizontal overflow at the
  page content box (`gp-root-clip` in `build.ts`). Overflow stops at each
  page's own edge; print already clips the page area there (§5), so nothing
  it showed is cut, and `clip` makes no scroll container and no formatting
  context, so no line or page moves. It does so only when the width check
  found nothing past the column, the body spans the page content box, and no
  page is wider than the first: Chromium paints the body's clip on every page
  at its first page's width (a plate on a full-bleed page after a margined
  one was cut from 816px to 624px; a full-bleed cover first is fine). The
  width check keeps its 1px tolerance — the viewport it lays out in is a
  whole number of px — because anything smaller is now held. What can still
  shrink the print (a box positioned against the whole document, a book the
  clip cannot be applied to) is read off the PDF after printing, not
  predicted: the page area is drawn under `s 0 0 s x y cm` right after its
  clip, and s is 3.125 times the factor (`printScale` in
  `shared/pdf-inspect.ts`). Any factor below 1 is a warning, naming whatever
  reaches past the column at all, and why the body was not held.

## 10. `filter:` rasterizes the subtree at 300 DPI — the dominant print cost

This is the single most expensive thing measured in this project, and it is a
property of Chromium's PDF output, not of any tool wrapping it.

**What it does.** A minimal A/B — two identical documents, one with
`filter: drop-shadow(...)` on a card:

| | no filter | with `drop-shadow` |
| --- | --- | --- |
| sentinel strings extractable | 2 | **0** |
| fonts in the PDF | 1 CID TrueType | **none at all** |
| embedded images | 0 | **4** (300 DPI, with soft masks) |
| file size | 8,988 B | **37,435 B** (4.2×) |

There is no vector filter primitive in PDF, so Chromium **rasterizes the entire
filtered subtree into a bitmap** and embeds it — at 300 DPI, so print quality is
preserved. The text inside a filtered element is no longer text; it is a picture
of text.

**Why it dominates the clock.** Instead of emitting a few hundred bytes of
vector glyph references, the engine renders each filtered subtree to a 300 DPI
raster, per element, per page, then compresses it. Measured on the field guide
(60 pages): **57.0 s with filters, 6.2 s without — 9.2×.** For comparison, over
the same 60 pages `box-shadow` costs nothing (57.0 s) and `background-image`
costs nothing (56.9 s); hiding every `<img>` changes the PDF from 41.5 MB to
12.6 MB and the time not at all. **`filter:` is ~90 % of print time and nothing
else is close.**

**Three consequences beyond speed**, all confirmed on the real book (page 100
carries a 2199×1517 @300 DPI image plus a `Type 3` font where a text card is
authored):

1. **Text in filtered elements is not selectable, searchable, or accessible.**
   This is why `pdftotext` recovers almost nothing from the card chapters of
   the PDF — the earlier "168 near-blank pages" reading was this, not a layout
   fault.
2. **File size inflates** — vector text replaced by 300 DPI bitmaps.
3. **It is Chromium's cost, not the engine's.** Any tool printing through
   Chromium pays it identically; no pipeline change avoids it.

**The mitigation is authorial, not architectural:** `box-shadow` is free and
stays vector. `filter: drop-shadow()` is only required when the shadow must
follow a `clip-path` silhouette rather than the border box. Restricting
`filter` to the elements that genuinely need the silhouette — and using
`box-shadow` elsewhere — is the largest single build-time win available, and it
restores text extraction for the affected content.

Do **not** try to reclaim this by disabling `filter` for a measurement pass:
`filter` creates a containing block, so removing it moves layout (measured: 26 %
of words shift). `filter: opacity(1)` preserves the containing block but still
rasterizes (measured: text stopped extracting), so it is not a shortcut either.

## 11. PDF/X hand-off

Ghostscript 10.06 converting a Chromium-printed PDF to PDF/X-1a with a real
FOGRA39L profile (`s12`, 25 checks):

- Page geometry survives the round-trip **exactly** — MediaBox/TrimBox/BleedBox
  ±0 pt on every page — and `pdftotext` output is byte-identical.
- 47 RGB fill operators → 0 `/DeviceRGB`, 34 CMYK operators. Fonts stay
  embedded; no transparency.
- A missing or malformed ICC makes gs throw, and no output file is written.
  Not every failure is that loud: a profile pdfwrite ignores for vector colour
  (every Ghostscript before 10.03.0, Artifex bug 707350; measured on 10.02.1)
  or an OutputIntent naming the wrong printing condition still writes a file.
  So the build logs the profile it separates through and warns on a
  Ghostscript older than 10.03.0, derives `/OutputConditionIdentifier`
  from the profile's description, `pdf.print.pdfx-markers` checks the pair in
  the finished file, and `ghostscript.integration.test.ts` pins CRPC1's
  separation of `#000`.
- **`/Link` annotations are rejected under `-dPDFX`**, so `qpdf`'s
  annotation-stripping stage is a hard requirement for any document with
  cross-references.

Raster fidelity through a pdf-lib re-save (`s14`): images embed at their exact
source resolution (300→300, 600→600, 72→72 DPI, ±2), every image row is
byte-identical before and after, PNG alpha survives as a soft mask, and JPEG
stays JPEG rather than being re-decoded. Saving **with** object streams is 41 %
smaller and 2.5× faster than without, and reads identically in pdf-lib and
poppler.
