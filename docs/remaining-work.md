# Remaining work — native rendering engine tracker

**Living document.** Update it when a decision is made or an item lands; do not
let it drift into a historical record. The 0.10.0 native-engine migration
(Paged.js removal) is complete and its planning docs are gone from the repo
(`chore: eradicate Paged.js from the repo`, 2026-08-25); this document now
tracks ratified engine/tooling decisions, open verification/cleanup/
engineering work, and known upstream Chromium gaps. Spans three repos:
`gutterpress` (this one), `gp-dimm-city` (the DC design system and its design
guide) and `dc-op-manual` (the field guide).

Last updated 2026-12-30.

---

## Decisions made (do not relitigate)

| Decision | Ruling | Why |
|---|---|---|
| Panel chrome on `.section` | **Opt-in.** `.dc-panel` on one element, or `.dc-panel-sections` on a chapter (book policy), `.dc-bare` to opt out | Theme appearance must never key on a class core emits for structure. 191 elements affected; four reset rules existed to undo the default |
| Column vocabulary | **Core owns it.** `.gp-columns-2/3`; the book's `.two-column`/`.three-column` deleted, gutter kept as `--gp-column-gap` | Two names for one thing is what produced the Augmerc defect |
| Core `.section` CSS | ~~Keep `:where(.section, figure) > :where(:first-child) { break-before: avoid }`~~ **Removed.** Heading `break-after: avoid` and the lead-in rule stay | A first child's `break-before` propagates to its parent, making the break before every section illegal; Chromium split `break-inside: avoid` boxes instead of moving them (marker-css-section-break.test.ts) |
| `@section` with no `@page` | **Valid authoring.** Warning and `implicitPage` both removed | Audited: 17/17 occurrences were `.gp-columns-2` layout wrappers, none rendered wrong. Auto-wrapping was implemented, measured, and **rejected** — a `.page` matches every bare `.page` selector, so wrapping silently exposes content to page-scoped rules |
| Skill-card splitting | **Split by default stays**; quality comes from break rules, not from a boolean | `48c381c` flip retained; tab/body glue + row atomicity landed instead |
| Outcome ladders | **Exactly five mechanical d20 rows.** Fixed ranges/tiers/colors; `@outcome` may customize display labels | Count/range mismatches fail loudly; non-d20 five-row lookups use ordinary tables |
| Streetwarden `<br>` | **Leave them.** A `<br>` in a table cell is legitimate markdown | The earlier flag was over-eager |
| Missing art placeholders | **Leave them.** Loud magenta placeholders act as the to-do list | Build no longer fails; the gap stays visible |
| Visual regression gate | **Gallery baseline + invariants**, owner-approved 2026-08-13 | The reviewed 44-page gallery is now the portable release gate; future changes still require an explained diff before re-approval |
| Sync/conflict model | ~~Convergent, never interactive~~ **The author chooses where both sides changed the same sentence or picture** (owner request 2026-12-30, ADR 0010 as amended) | Everything else still combines by itself, and an edit still wins over a deletion. The choice is made in the status bar's Choose sheet before anything is combined or sent. The 2026-08 conflict dialog, "(online copy)" files, conflict latch, and 16-handler recovery subsystem are DELETED — do not re-expand them "for symmetry" |

---

## Accepted — nonblocking for 0.10.0

- [x] **Missing art**: `images/chapter-02/cybersurgeon.png`,
      `images/chapter-03/etherlock.png` (3 markdown refs, 2 files) intentionally
      render as visible placeholders until the real art lands. Mechanism
      confirmed at `packages/cli/src/lib/missing-asset-placeholder.ts` (its
      header names this exact dc-op-manual scenario); the specific file paths
      live in dc-op-manual and are unverified (external to this repo).

---

## Open — actionable now

### Verification (highest value — this is the debt that caused the 0.10.0 defects)
- [ ] **Owner sign-off on the gallery baseline**: the focused 44-page gallery
      manifest and portable 3.7MB baseline were approved on 2026-08-13 after
      review of the final PDF (`sha256 4c16dedcfd6d9b65bfb31c7c4fb820962a210c932caf44acd550aeb56872b73b`).
      The promoted baseline passes the text, raster, and semantic/paint gates.
      **Unverified (external to this repo)**: no gallery manifest, baseline
      PDF, or matching sha256 exists anywhere in this repo's tree (re-checked
      2026-08-26).
- [ ] **Invariant gates**: page-edge plate paint, populated multicol fragments,
      skill tab/body glue, final-fragment border/notch geometry, marker leaks
      with an explicit code-specimen exemption, and the one intentional
      image-only page are checked alongside text/raster. A static policy test
      also keeps the Field Guide's default split selector aligned with the
      decoration selector; the gallery alone only exercises `.allow-split`.
      **Unverified (external to this repo)**: the gallery, `.allow-split`,
      and the Field Guide test suite this describes do not exist in this repo.
- [ ] **`book-diff.sh` contract**: the committed gallery is the fast default;
      full books are explicit local modes under `.book-baseline/`, so the stale
      local 292-page field-guide baseline cannot masquerade as the release gate.
      **Unverified (external to this repo)**: no `book-diff.sh` or
      `.book-baseline/` exists in this repo's tree.

### Cleanup (mechanical)
- [ ] Dead `data-break-inside="avoid"` removed from skill-card wrappers; CSS is
      the authoritative card break policy. **Unverified (external to this
      repo)**: skill-card markup lives in dc-op-manual; the attribute's
      absence from this repo is not proof of that removal.

### Engineering
- [ ] **Split card corner notch**: fragmentable cards use final-slice decoration;
      explicit `.allow-split` cards and the Field Guide's default-splitting
      specialty cards share that rule, while `.no-split` remains atomic. Gallery
      pages 29–30 and real Field Guide pages 49–50 were inspected; final slices
      have their bottom rule/notch and non-final slices remain open.
      **Unverified (external to this repo)**: `.allow-split`/`.no-split` and
      the Field Guide pages described do not exist anywhere in this repo.
- [ ] **Outcome ladder contract**: exactly five canonical ranges are required;
      malformed counts/ranges throw instead of recycling `hit`. Emphasized GFM
      range cells are normalized without weakening the mechanical comparison.
      **Unverified (external to this repo)**: no `@outcome` marker or
      outcome-ladder logic exists anywhere in this repo's source.
- [ ] **Outcome labels reconciled**: GFM uses canonical labels; `@outcome`
      retains author-supplied display labels over the same fixed five tiers.
      **Unverified (external to this repo)**: same as above — `@outcome` is
      not implemented in this repo.
- [ ] **Audit categories B/C/E reconciled** against current source and the
      rendered gallery. Earlier panel/column/dead-rule findings have landed;
      fresh built-DOM counts are recorded in the audit. The two live
      `.two-column-list` instances are component-internal, both obsolete
      generic column classes and both deleted component classes have zero
      matches, and the credits/intro/chapter-opener pseudo suppression only
      matches sections inside explicit panel-policy scopes. The one inert
      `filter:none` reset on `.dc-card-grid` was removed.
      **Unverified (external to this repo)**: the audit's own targets
      (`dc-components.css`, `page.css`, `fg-overrides.css`, `dg-overrides.css`)
      all now live in dc-op-manual, not here.

### Sync and drafts, after phase 1
Phase 1 of the [chosen design](./product/sync-and-drafts/decision.md) (the status-bar indicator
and its sheets) is built on today's engine. What it leaves out needs engine work first; do not
fake any of it in the UI.

Phase 2 (engine):
- [ ] **A clash no longer stops all sending.** Today `needs-choice` holds the whole pass
      ([ADR 0010](./adr/0010-convergent-sync-single-repair.md) as amended): nothing is combined or
      sent until every place has an answer. Send everything else, and keep only the undecided
      places waiting. This changes ADR 0010, so amend it first.
- [ ] **Bring in passage by passage.** Bring in ticks whole chapters; frame S5 ticks each passage,
      and unticked passages stay in the other draft.
- [ ] **Search earlier versions, with Put it back.** A word search over past versions (needs an
      index of them), "Put it back" for a removed paragraph, and going back by date, so going back
      is not hidden behind the quiet cloud.

Phase 3 (new work):
- [ ] **Editor passes** ("Sam's edits", frame S6): every edit in place with Keep or Drop, undecided
      edits kept for later.
- [ ] **Print record** (frame S9): a PDF made from Main draft while writing in another, named
      ("Proof 3"), can be made again exactly, and says when someone's words aren't settled yet.

---

## Upstream Chromium gaps — documented, not fixable here

Labelled `upstream` and written up for authors in
[`docs/known-limitations.md`](./known-limitations.md). All three fail
**silently**; each entry carries a workaround and a removal trigger. No shims —
"Chrome wins once it ships." Re-verified empirically 2026-08-24 by
differential testing against Chrome 151.0.7922.75; #149 and #150 remain open.
#152 is fixed upstream for the default `@page` rule (measured 2026-09-03
against Chrome 152) but not for a named page's rule, so the build still
preloads stylesheet images.

- [ ] **#149** a gradient in `@page { background }` paints nothing — linear,
      radial and repeating alike; a solid colour in the same place paints the
      full sheet (`url()` is a separate bug, #152)
- [ ] **#150** margin boxes drop every stacking-context / outside-the-box
      property — `box-shadow`, `transform`, `opacity`, `outline`, `filter`,
      `mix-blend-mode`; `text-shadow` and `border-radius` on the same box paint
- [ ] A maintainer with a Google account should file the two that still
      reproduce (#149, #150) against Chromium — #152 is fixed upstream in
      Chrome 152 for the default `@page` rule only; our issues stay open as the citable reference and re-test
      trigger. Still open as of 2026-08-26: `tools/file-upstream-chromium-bugs.mjs`
      (added 2026-08-24) fills the tracker wizard, but the human sign-in/
      reCAPTCHA/submit step hasn't run yet — no crbug links exist in
      `known-limitations.md`.

---

## Known-unresolved, low priority

- **Screen-preview text metrics can differ slightly from native PDF metrics.**
  On the Field Guide's embedded Titillium face, Chromium screen layout measures
  some word advances about 2% wider than raw-CDP `printToPDF`. The preview and
  PDF both total 269 pages after the 0.10 pagination fixes, and the reported
  page-7/pinned-art regressions are resolved, but a few specialty headings can
  move one or two physical pages before the flows reconverge. Chromium's
  `text-rendering`, kerning, and optical-sizing controls do not close the gap;
  a global letter-spacing correction over-compresses later content. Treat this
  as print-metric calibration work, not a reason to add element-specific break
  rules or book typography overrides.
- **`/tmp/.git` writer unidentified.** The damage path is fixed (ancestor walk
  now validates `HEAD`); the cause is not known. If it recurs, the file mtime
  plus the running command pins it immediately.
- **`implicitPage` latent bug** — removed, recorded here in case
  page-assignment is ever genuinely wanted: build it against a measured
  symptom, and remember that `.page { break-before: page }` applies to any
  synthetic wrapper.

---

## Verified-and-closed this cycle

Drop-shadow `filter` removal (71.4s → 5.6s per chapter, text layer restored) ·
`{.class}` marker spelling accepted · fail-loud marker diagnostics + problems
panel · missing images no longer fail the build · junk `.git` no longer
captures descendants · panel chrome inverted to opt-in · column vocabulary
unified · card break quality (tab/body glue, outcome-row atomicity) · dead
`.section.col-split` / `.dc-rules-definition` / `.dc-distance-tags` removed.
