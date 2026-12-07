# Known limitations

Things Gutterpress cannot do because the **browser** cannot do them.

Gutterpress prints through Chromium. Where Chromium's implementation of CSS
Paged Media has a gap, that gap is ours too — and per this project's
constitution we do **not** paper over it with a corrective shim:

> **Chrome wins once it ships.** When Chrome implements a Paged Media feature,
> we drop our shim and match Chrome's behavior even where it is imperfect —
> print output IS Chrome's output, and preview↔PDF divergence is the worst
> failure this project can produce. File upstream Chromium bugs; do not
> maintain corrective shims.

Each entry below therefore records the same four things: what breaks, **how it
fails**, what to write instead, and the **removal trigger** — the condition
under which the workaround should be deleted.

What makes the first two dangerous is that both fail **silently** in
Chromium. There is no error and the PDF looks valid. Gutterpress therefore
reports each of them itself, from the CSS as you type it
(`printsafe/no-risky-print-effects`), so "the CSS is correct but nothing
painted" reaches you as a warning rather than as a blank page in print. §3 is
resolved and kept as a record.

§4 is a different shape: the PDF is correct, and the on-screen preview is what
disagrees with it, at a boundary too small to be a CSS bug.

---

## 1. A gradient in `@page { background }` paints nothing

**Tracking:** [#149](https://github.com/dimm-city/gutterpress/issues/149) ·
verified on Chrome 151.0.7922.75, 2026-08-24

A gradient in `@page { background }` is discarded. A solid colour in the same
place paints the whole sheet. This covers `linear-gradient`, `radial-gradient`
and `repeating-linear-gradient` alike.

Differential rendering against a page with **no** `@page` background — a mean
absolute pixel difference of `0.000` means the declaration changed nothing:

| `@page { background: … }` | diff | Result |
|---|---|---|
| `#2d6cdf` (solid) | 152.866 | paints the full sheet |
| `linear-gradient(…)` | **0.000** | paints nothing |
| `radial-gradient(…)` | **0.000** | paints nothing |
| `repeating-linear-gradient(…)` | **0.000** | paints nothing |

Gradients are not broken in print generally — only as the `@page` box's own
background. The same gradient on `html` renders (82.880), and a gradient as a
**margin box** background renders (6.15).

**Write instead:** a solid colour on `@page`, or put the gradient on `html`
when it only needs to cover the content area rather than the sheet.

**Removal trigger:** a gradient in `@page { background }` produces a non-zero
diff against the same page with the declaration removed.

---

## 2. Margin boxes drop stacking-context and outside-the-box properties

**Tracking:** [#150](https://github.com/dimm-city/gutterpress/issues/150) ·
verified on Chrome 151.0.7922.75, 2026-08-24

A page margin box (`@top-center`, `@bottom-right`, …) silently discards every
property that would establish a stacking context or paint outside its border
box. Everything else on the same box is honoured — this is not "margin boxes
ignore styling".

| Dropped (diff `0.0000`) | Honoured |
|---|---|
| `box-shadow` | `text-shadow` (0.1164) |
| `transform` — `rotate`, `scale`, `translate` | `border-radius` (0.3152) |
| `rotate`, `scale`, `translate` (the individual properties) | `background: linear/radial-gradient` (6.15 / 6.21) |
| `opacity` | `writing-mode` (0.3648), `padding`, `border`, `font-size`, `color`, `letter-spacing`, `text-transform`, `visibility` |
| `outline`, and `outline-style`/`-width`/`-color`/`-offset` | |
| `filter`, `backdrop-filter`, `mix-blend-mode` | |
| `clip-path`, `perspective` | |

`text-shadow` beside `box-shadow` is the clearest pair: both are shadows, and
the one that paints outside the box is the one discarded.

A caution for anyone re-running this: a margin box is centred in its slot, so
**symmetric** `padding` moves nothing and measures `0.000` even though padding
is honoured. `padding-left: 60px` on the same box measures 0.2927. Vary the
axis you are testing, or the harness will report a false drop.

**Write instead:** keep margin-box decoration inside the box — borders,
border-radius, background gradients and `text-shadow` all work. A rotated or
drop-shadowed "sticker" in a margin box cannot be done; put it in the page
content flow instead.

**Removal trigger:** adding `box-shadow` or `transform` to a margin box
produces a non-zero diff against the same page without it.

---

## 3. An `@page` image was dropped unless referenced elsewhere (resolved)

**Tracking:** [#152](https://github.com/dimm-city/gutterpress/issues/152) ·
**fixed upstream in Chrome 152** (measured 2026-09-03: 151.0.7922.75 dropped a
`url()` image referenced only from an `@page` rule; 152.0.7977.54 paints it).

Since 0.11.31 the engine's minimum Chromium (`REQUIRED_MILESTONE`) is past this fix, so an
`@page` background or margin-box image prints with nothing extra to write. The
build no longer preloads stylesheet images or reports
`engine.page-background.unreferenced`. Re-measured on Chrome 158.0.8127.36
(mean absolute pixel difference from the same page without the image): page
background alone 230.72, with an `<img>` naming the same file 230.72, a
`@top-center` background alone 17.05.

`packages/cli/src/lib/build-runner.page-background.test.ts` still builds a book
with an `@page` background and checks the pixels in the PDF, so a regression
in Chromium would show there.

---

## 4. A line box within a fraction of a pixel of the page bottom can paginate differently on screen than in the PDF

**Tracking:** [#268](https://github.com/dimm-city/gutterpress/issues/268) ·
measured on Chrome 153, the CI font stack, `docs/fixtures/exact-fit-boundary`
· gate mechanism shipped in #261/#269 (0.10.9); this entry is #268's engine
finding.

Chromium positions a line box on whole CSS pixels when it paginates for print,
but keeps 1/64px `LayoutUnit` precision when it lays out a CSS Multicol
fragmentainer — which is what the preview uses to paginate on screen
(`packages/cli/src/engine/viewer/fragment.ts`). At an ordinary boundary the gap
between the two is invisible. At a boundary where a line's box happens to end
within about half a pixel of the column/page bottom, one fragmenter can keep
the line and the other overflow it — measured on the fixture: print keeps a
`pre` line with **+0.02px** of slack, the viewer overflows the same line by
**-0.36px** and pushes it. `orphans`/`widows` and any `break-*: avoid` chain
above the line then make each side choose a different, equally correct break,
so a heading several elements earlier can land one page later in the preview
than in the PDF.

**This is not a Chromium bug** in the sense of §1–§3 above — nothing here
contradicts the CSS Paged Media or Multicol specs, which have never promised
that two different fragmentation contexts round identically. It is a genuine
platform limitation: there is no CSS property that gives a multicol
fragmentainer print's whole-pixel line-box rounding, so the preview cannot be
made to match print at this exact class of boundary without either an
unprincipled constant (tried and rejected — see `docs/engine/ENGINE.md` §4)
or reimplementing print's own line-box snapping inside the multicol
fragmenter, which is not exposed to CSS at all.

**Write instead:** nothing — this cannot be authored around reliably, and
trying to (nudging a paragraph, tweaking `orphans`/`widows`) only moves the
knife edge to different content. `packages/cli/scripts/native-parity-gate.ts`
classifies this shape as an **EXACT-FIT BOUNDARY** rather than a divergence
(`docs/native-parity-gate.md`) specifically so it does not need an allowlist
entry and does not block a release. The failure mode for an author: a heading
appears to move by one page in the live preview only, never in the built PDF —
the PDF is always correct.

**Removal trigger:** Chromium ships a way for a Multicol fragmentainer to
round line-box placement the same way its page fragmenter does (draft upstream
report:
[`chromium-bug-drafts/exact-fit-multicol-vs-print.md`](./engine/chromium-bug-drafts/exact-fit-multicol-vs-print.md)),
or Chromium unifies the two fragmentation code paths outright. Until then this
is permanent, not a shim awaiting deletion.

---

## Reporting a new one

If you find print output that contradicts the CSS Paged Media spec:

1. Reduce it to a minimal `@page` fixture and confirm it against a
   known-good control (the working variant of the same property).
2. Open an issue here with the fixture, the Chromium version, and the measured
   pixel evidence — label it `upstream`.
3. A maintainer with a Google account files it against Chromium — steps in
   [`filing-upstream-chromium-bugs.md`](./filing-upstream-chromium-bugs.md).
   The issue here stays open as the citable reference and the removal trigger.

Do not fix it in a shim. See
[architecture rules](architecture-rules.md) — "What Gutterpress is — and what the engine is not".
