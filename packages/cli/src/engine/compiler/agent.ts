/**
 * Browser-side agent for the compiler. Bundled to `dist/gutterpress-agent.js` and
 * evaluated in the page the compiler is about to print.
 *
 * It only reads the DOM and applies what the compiler computed — all policy
 * (CSS extraction, tier routing, synthesis) stays in Node/shared modules so
 * there is exactly one implementation of each.
 */
import { leaderFillCount, LEADER_RE, RECTO_VERSO_VALUES } from "../shared/synthesis.ts";
import { evaluate } from "../shared/content-value.ts";
import { paddingOf, pinEdgesIn, pinKey, type PinEdge } from "../shared/pin-edges.ts";
import { inFlow, pinSheetOffsets, spanningMinHeight, textBefore } from "../shared/page-root-span.ts";
import { printAreaFromMeta, type PrintArea } from "../shared/print-area.ts";

export interface StringSource {
  /** string name */
  name: string;
  /** element id (assigned by the agent if missing) */
  id: string;
  text: string;
  attrs: Record<string, string>;
  /** document order */
  order: number;
}

function flowRoot(): HTMLElement {
  return (document.querySelector("main") as HTMLElement) ?? document.body;
}

/** Rough CSS specificity: ids*100 + classes/attrs/pseudo-classes*10 + types. */
function specificity(selector: string): number {
  const ids = (selector.match(/#[\w-]+/g) ?? []).length;
  const classes = (selector.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) ?? []).length;
  const types = (selector.match(/(^|[\s>+~])[a-zA-Z][\w-]*/g) ?? []).length;
  return ids * 100 + classes * 10 + types;
}

let uid = 0;
/**
 * Measurement id for an element, WITHOUT mutating the element itself.
 *
 * Assigning an id to an author element is not inert — `h1[id]
 * { counter-increment: chapter }` is real theme CSS, and stripping the ids
 * again before printing would mean hoping the clean document paginates
 * identically to the measured one. Instead: an element that already has an id
 * is measured through it (no mutation at all); one that doesn't gets a
 * zero-size `<gp-anchor id=…>` injected as its first child. Custom tag + an
 * EMPTY inline box keep it invisible to layout, `::first-letter`, and (verified
 * against hostile `[id]`/`::before`/counter CSS) to author selectors — so the
 * instrumented document IS the shipped document and no final reprint exists.
 *
 * The `display` value is load-bearing in BOTH directions; `display:inline` is
 * the only value measured to satisfy both constraints:
 *
 *  - NOT `position: absolute`: measured on
 *    docs/fixtures/css-authoring-spike/book, an absolutely positioned anchor
 *    that was the very first box after a forced `break-before: page` printed
 *    its PDF named destination one page LATE (page 2's heading measured as
 *    page 3), because its static-position fragmentation lands differently
 *    from ordinary in-flow content right at a page-break boundary.
 *  - NOT `display: inline-block`: a non-inline child before the text
 *    DISQUALIFIES `::first-letter` in Chromium, silently deleting an author's
 *    drop cap on any anchored element (measured: an `h1::first-letter` drop
 *    cap renders with `display:inline` and vanishes with `inline-block`).
 *    Pinned by `agent.first-letter.test.ts`.
 *
 * An empty in-flow inline box has neither problem: it fragments through the
 * same layout path as ordinary content — already proven correct, since
 * author-supplied ids (no anchor at all) never hit the page-late bug — and is
 * transparent to `::first-letter`. `width`/`height` are not set because they
 * do not apply to a non-replaced inline box; it is zero-size by being empty.
 *
 * Residual risk, accepted and documented: a `parent > :first-child` rule could
 * observe the injected child. Elements with author ids — the common case, since
 * markdown renderers id their headings — never get an anchor at all.
 */
function ensureAnchor(el: Element): string {
  if (el.id) return el.id;
  const existing = el.firstElementChild;
  if (existing?.tagName === "GP-ANCHOR" && existing.id) return existing.id;
  const anchor = document.createElement("gp-anchor");
  anchor.id = `gp-m-${++uid}`;
  anchor.setAttribute("style", "display:inline");
  el.insertBefore(anchor, el.firstChild);
  return anchor.id;
}

/** The element a measurement id stands for (the anchor's host, or itself). */
function anchorHost(id: string): Element | null {
  const el = document.getElementById(id);
  if (!el) return null;
  return el.tagName === "GP-ANCHOR" ? el.parentElement : el;
}

export async function collectCss(): Promise<string> {
  let out = "";
  for (const sheet of Array.from(document.styleSheets) as CSSStyleSheet[]) {
    const owner = sheet.ownerNode as HTMLElement | null;
    if (owner?.tagName === "STYLE") {
      out += owner.textContent + "\n";
    } else if (owner?.tagName === "LINK") {
      try {
        out += (await (await fetch((owner as HTMLLinkElement).href)).text()) + "\n";
      } catch {
        /* cross-origin: CSSOM geometry only, GCPM would be invisible anyway */
      }
    }
  }
  return out;
}

/** Every element that sets a string, in document order, with an id to measure. */
export function stringSources(
  stringSets: Array<{ selector: string; name: string; value?: string }>,
): StringSource[] {
  const out: StringSource[] = [];
  let order = 0;
  for (const decl of stringSets) {
    let els: Element[] = [];
    try {
      els = Array.from(document.querySelectorAll(decl.selector));
    } catch {
      continue;
    }
    for (const el of els) {
      const attrs: Record<string, string> = {};
      for (const a of Array.from(el.attributes)) attrs[a.name] = a.value;
      // The string VALUE is the declared expression (content(), attr(x),
      // literals), evaluated exactly as the viewer evaluates it
      // (ARCHITECTURE.md §1 — same function, decorate.ts does the same).
      // Falling back to raw textContent shipped a chapter's ENTIRE text
      // into a folio chip when the book declared `attr(data-ch)`.
      const text = decl.value
        ? evaluate(decl.value, {
            text: (el.textContent ?? "").trim().replace(/\s+/g, " "),
            attr: (n) => el.getAttribute(n) ?? undefined,
          })
        : (el.textContent ?? "").trim().replace(/\s+/g, " ");
      out.push({
        name: decl.name,
        id: ensureAnchor(el),
        text,
        attrs,
        order: order++,
      });
    }
  }
  // document order across all names
  out.sort((a, b) => {
    const ea = document.getElementById(a.id)!;
    const eb = document.getElementById(b.id)!;
    const rel = ea.compareDocumentPosition(eb);
    return rel & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
  return out;
}

/**
 * Elements with a recto/verso forced break (`break-before: right|recto|…`),
 * which Chromium treats as a plain page break (S10). They need ids so the
 * compiler can learn which page they landed on.
 *
 * The declarations come from the extracted model, which holds losing ones
 * too, and print breaks on the cascade's winner: an element counts only while
 * its computed `break-before` still asks for a side, and `value` is that
 * computed value (a book that resets a look's `break-before: left` to `auto`
 * gets no blank page — #454). Each element once, in document order, which
 * `planRectoBlanks` needs; the viewer's `compensateRectoBreaks` reads the
 * same way. Every match still gets its id, in declaration order, because the
 * build's predict page calls this too and must hand out the same `gp-m-N` ids.
 */
export function forcedBreakSites(
  decls: Array<{ selector: string; prop: string; value: string }>,
): Array<{ id: string; prop: string; value: string; selector: string }> {
  const found: Array<{ el: Element; id: string; prop: string; value: string; selector: string }> = [];
  const seen = new Set<Element>();
  for (const d of decls) {
    let els: Element[] = [];
    try {
      els = Array.from(document.querySelectorAll(d.selector));
    } catch {
      continue;
    }
    for (const el of els) {
      const id = ensureAnchor(el);
      const value = getComputedStyle(el).breakBefore;
      if (seen.has(el) || !RECTO_VERSO_VALUES.test(value)) continue;
      seen.add(el);
      found.push({ el, id, prop: d.prop, value, selector: d.selector });
    }
  }
  found.sort((a, b) => (a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  return found.map(({ el: _el, ...site }) => site);
}

/**
 * Elements carrying `counter-reset: page N` in content flow. Chromium does not
 * apply this restart to `counter(page)` (ENGINE.md §8), so the compiler needs
 * the page each one lands on to synthesize the restart via a counter-style map
 * (`counterStyleCss`).
 */
export function counterResetSites(
  resets: Array<{ selector: string; start: number }>,
): Array<{ id: string; start: number; selector: string }> {
  const out: Array<{ id: string; start: number; selector: string }> = [];
  for (const r of resets) {
    let els: Element[] = [];
    try {
      els = Array.from(document.querySelectorAll(r.selector));
    } catch {
      continue;
    }
    for (const el of els) out.push({ id: ensureAnchor(el), start: r.start, selector: r.selector });
  }
  return out;
}

/**
 * Insert or remove the blank pages a recto/verso break implies.
 *
 * `entries` lists the elements that must move to the next page; a zero-height
 * spacer before each forces the extra break and carries the generated blank
 * page name so the author's `@page :blank` rules still style it (Chromium never
 * matches `:blank` itself).
 */
export function applyRectoSpacers(ids: string[], pageName: string): number {
  for (const spacer of Array.from(document.querySelectorAll(".gp-recto-spacer")))
    spacer.remove();
  let inserted = 0;
  for (const id of ids) {
    const el = anchorHost(id);
    if (!el) continue;
    const spacer = document.createElement("div");
    spacer.className = "gp-recto-spacer";
    spacer.setAttribute("aria-hidden", "true");
    spacer.style.cssText = `break-before: page; break-after: page; height: 0; margin: 0; padding: 0; border: 0; page: ${pageName};`;
    el.before(spacer);
    inserted++;
  }
  return inserted;
}

export interface ContentWarning {
  kind: "overheight" | "low-dpi";
  what: string;
  detail: string;
}

export interface PageContentHeights {
  /** Minimum default/unnamed content-box height across its pseudo-page variants. */
  default: number;
  /** Named page -> minimum content-box height across its pseudo-page variants. */
  named: Record<string, number>;
}

const flows = (el: Element) => inFlow(el.tagName, getComputedStyle(el));

/** Elements that cannot hold the end anchor: it goes after them instead. */
const REPLACED = /^(IMG|BR|HR|INPUT|TEXTAREA|SELECT|VIDEO|AUDIO|CANVAS|IFRAME|OBJECT|EMBED|PICTURE|svg|math)$/i;

/**
 * Measurement id for where `el`'s text ends: an anchor, as `ensureAnchor`'s,
 * at the end of its deepest last in-flow element. An image cannot hold it, so
 * it goes after the image, or after the paragraph that is only that image
 * (core's `:only-child` rules must keep matching).
 */
function ensureEndAnchor(el: Element): string {
  for (;;) {
    let last = el.lastElementChild;
    while (last && !flows(last)) last = last.previousElementSibling;
    if (!last) break;
    el = last;
  }
  const parent = el.parentElement;
  const after = REPLACED.test(el.tagName)
    ? parent?.tagName === "P" && parent.childElementCount === 1 ? parent : el
    : null;
  const existing = after ? after.nextElementSibling : el.lastElementChild;
  if (existing?.tagName === "GP-ANCHOR" && existing.hasAttribute("data-gp-end")) return existing.id;
  const anchor = document.createElement("gp-anchor");
  anchor.id = `gp-m-${++uid}`;
  anchor.setAttribute("style", "display:inline");
  anchor.setAttribute("data-gp-end", "");
  if (after) after.after(anchor);
  else el.append(anchor);
  return anchor.id;
}

/** The pins of each `pinSites` entry, in order, for `placePins`. */
let sitePins: HTMLElement[][] = [];

/**
 * Pins, part 1 — for every page root that holds a pin and may run past one
 * sheet, the measurement ids `placePins` needs from the page map: the root's
 * first line (`ensureAnchor`), its last line (`ensureEndAnchor`) and, for each
 * pin, the end of the text it is written after (`textBefore`; the root's first
 * line when nothing comes before it). Anchors only: nothing new enters the layout. The print
 * page picks the roots (`contentHeights`); the predict page is handed the
 * same ones (`only`, their `index`), so both hand out the same anchor ids.
 */
export function pinSites(
  contentHeights: PageContentHeights | null,
  only: number[] = [],
): Array<{ index: number; root: string; end: string; pins: string[] }> {
  const out: Array<{ index: number; root: string; end: string; pins: string[] }> = [];
  sitePins = [];
  const roots = Array.from(document.querySelectorAll<HTMLElement>(".page, .spread"));
  for (const [index, root] of roots.entries()) {
    const pins = Array.from(root.querySelectorAll<HTMLElement>(".gp-pin")).filter((pin) => pin.offsetParent === root);
    if (!pins.length) continue;
    if (contentHeights ? root.getBoundingClientRect().height <= pageContextOf(root, contentHeights).height + 1 : !only.includes(index)) continue;
    const start = ensureAnchor(root);
    const end = ensureEndAnchor(root);
    out.push({ index, root: start, end, pins: pins.map((pin) => {
      const before = textBefore<Element>(pin, root, flows);
      return before ? ensureEndAnchor(before) : start;
    }) });
    sitePins.push(pins);
  }
  return out;
}

/**
 * Pins, part 2 — each pin on the sheet it is written on, from a page map (the
 * predicted one or the one the last print measured). A root that runs across
 * N sheets is stretched to whole sheets, so its last sheet is whole, and each
 * pin's box is cut down to its own sheet (`pinSheetOffsets`). Only roots with a
 * pin are stretched: stretching any other would move whatever follows it. A
 * pin whose page is not in the map stays on the whole root. Idempotent. Twin of
 * `placeSpanningPins` in viewer/fragment.ts.
 */
export function placePins(
  sites: Array<{ root: string; end: string; pins: string[] }>,
  map: Record<string, number>,
  contentHeights: PageContentHeights,
): void {
  sites.forEach((site, i) => {
    const root = anchorHost(site.root) as HTMLElement | null;
    if (!root) return;
    if (root.dataset.gpSpanMin) {
      root.style.minHeight = root.dataset.gpSpanMin === "-" ? "" : root.dataset.gpSpanMin;
      delete root.dataset.gpSpanMin;
    }
    const first = map[site.root];
    const last = map[site.end];
    const sheets = first !== undefined && last !== undefined ? last - first + 1 : 1;
    const content = pageContextOf(root, contentHeights).height;
    const min = spanningMinHeight(sheets, content);
    if (min != null) {
      root.dataset.gpSpanMin = root.style.minHeight || "-";
      root.style.minHeight = `${min}px`;
    }
    site.pins.forEach((id, j) => {
      const pin = sitePins[i]?.[j];
      if (!pin) return;
      const at = map[id];
      const offsets = first !== undefined && at !== undefined ? pinSheetOffsets(at - first, sheets, content) : null;
      if (offsets) {
        pin.style.setProperty("--gp-pin-sheet-top", `${offsets.top}px`);
        pin.style.setProperty("--gp-pin-sheet-bottom", `${offsets.bottom}px`);
      } else {
        pin.style.removeProperty("--gp-pin-sheet-top");
        pin.style.removeProperty("--gp-pin-sheet-bottom");
      }
    });
  });
}

/** The page name and content height of the `@page` context an element lands in. */
function pageContextOf(
  el: Element,
  contentHeights: PageContentHeights,
): { name: string; height: number } {
    // `page` is read from computed style so cascade/specificity and downstream
    // book wrapper classes are already resolved. Walk ancestors as a backstop
    // for a leaf inside a wrapper that owns the named-page assignment.
    for (let node: Element | null = el; node; node = node.parentElement) {
      const pageName = getComputedStyle(node).getPropertyValue("page").trim();
      if (pageName && pageName !== "auto") {
        return {
          name: pageName,
          // Computed style exposes the assigned page NAME but not which
          // pseudo-page (:left/:right/:first/...) the element ultimately lands
          // on. Node therefore sends the minimum content height across every
          // applicable variant. This can warn conservatively when variants
          // differ, but can never miss an element too tall for one of them.
          height: contentHeights.named[pageName] ?? contentHeights.default,
        };
      }
    }
    return { name: "default", height: contentHeights.default };
  }

/**
 * Print-quality audit of the document, run once against the real layout.
 *
 * Two things a print pipeline must not accept silently:
 *  - a block taller than the page content box (Chromium splits images across
 *    pages in print but the viewer's multicol clips them, so these are exactly
 *    the elements where screen and print disagree), and
 *  - a raster whose natural resolution lands below the print bar once scaled
 *    to its printed size — invisible on screen, muddy on paper.
 */
export function auditContent(
  contentHeights: PageContentHeights,
  dpiFloor: number,
): ContentWarning[] {
  const out: ContentWarning[] = [];
  const name = (el: Element) =>
    el.tagName.toLowerCase() +
    (el.id ? `#${el.id}` : "") +
    (el.className && typeof el.className === "string" ? `.${el.className.split(/\s+/)[0]}` : "");

  const pageContext = (el: Element) => pageContextOf(el, contentHeights);

  for (const el of Array.from(document.querySelectorAll<HTMLElement>("figure,img,table,pre,svg,div"))) {
    const h = el.getBoundingClientRect().height;
    const context = pageContext(el);
    if (h > context.height + 1 && el.children.length === 0) {
      out.push({
        kind: "overheight",
        what: name(el),
        detail:
          `${Math.round(h)}px tall on a ${Math.round(context.height)}px ` +
          `${context.name === "default" ? "default-page" : `${context.name} page`} content box`,
      });
    }
  }

  for (const img of Array.from(document.querySelectorAll<HTMLImageElement>("img"))) {
    const rect = img.getBoundingClientRect();
    if (!rect.width || !img.naturalWidth) continue;
    const src = img.currentSrc || img.src;
    // A vector image has no print resolution: its naturalWidth is a CSS size.
    if (/^data:image\/svg|\.svg(?:[?#]|$)/i.test(src)) continue;
    // CSS px are 1/96in; effective DPI = source pixels per printed inch.
    // `object-fit` scales the picture inside its box: `cover` (a `.gp-bleed`
    // plate) by the larger ratio, cropping the other side; `contain` by the
    // smaller.
    const fit = getComputedStyle(img).objectFit;
    const sx = rect.width / img.naturalWidth;
    const sy = rect.height / img.naturalHeight;
    const scale = fit === "cover" ? Math.max(sx, sy) : fit === "contain" ? Math.min(sx, sy) : sx;
    const dpi = 96 / scale;
    if (dpi < dpiFloor) {
      // Name the file, which is what the author can fix.
      const file = src.startsWith("data:") ? "" : decodeURIComponent(src.split(/[?#]/)[0]!.split("/").pop()!);
      out.push({
        kind: "low-dpi",
        what: file ? `${name(img)} (${file})` : name(img),
        detail: `${img.naturalWidth}px wide printed at ${((img.naturalWidth * scale) / 96).toFixed(2)}in = ${Math.round(dpi)} DPI`,
      });
    }
  }
  return out;
}

/** Text of the elements cross-references point at, for `target-text()`. */
export function targetTexts(ids: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of ids) {
    const el = anchorHost(id);
    if (el) out[id] = (el.textContent ?? "").trim().replace(/\s+/g, " ");
  }
  return out;
}

/** Cross-reference sites: `<a href="#...">` matched by a target-* content rule. */
export function xrefSites(selectors: string[]): Array<{ id: string; href: string; selector: string }> {
  const out: Array<{ id: string; href: string; selector: string }> = [];
  for (const selector of selectors) {
    const base = selector.replace(/::?(after|before)$/, "");
    let els: Element[] = [];
    try {
      els = Array.from(document.querySelectorAll(base));
    } catch {
      continue;
    }
    for (const el of els) {
      const href = el.getAttribute("href") ?? "";
      out.push({ id: ensureAnchor(el), href, selector });
    }
  }
  return out;
}

/**
 * Instrumentation for the measurement channel (S4/S7): Chromium writes a
 * /Dests entry keyed by element id for every id something links to — even
 * from a `display:none` link, so this is provably layout-neutral.
 */
export function instrument(ids: string[]): number {
  let host = document.getElementById("gp-instrumentation");
  if (!host) {
    host = document.createElement("div");
    host.id = "gp-instrumentation";
    host.style.display = "none";
    document.body.appendChild(host);
  }
  host.textContent = "";
  for (const id of ids) {
    const a = document.createElement("a");
    a.href = `#${id}`;
    a.textContent = ".";
    host.appendChild(a);
  }
  return ids.length;
}

export function addCss(id: string, css: string): void {
  let style = document.getElementById(id) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement("style");
    style.id = id;
    document.head.appendChild(style);
  }
  style.textContent = css;
}

/**
 * Replace leader markers in generated content with a measured run of glue.
 *
 * Runs under print geometry: the body is constrained to the page content width
 * so lines wrap exactly where print wraps, each marked element is measured with
 * the marker collapsed (title + page number, no dots), and the marker becomes
 * `leaderFillCount(gap, glueWidth)` repetitions of the glue. Re-runnable —
 * `setGenerated` rewrites the attribute with a fresh marker every pass.
 */
export function fillLeaders(contentWidthPx: number): number {
  const marked: Array<{ el: Element; attr: string; raw: string }> = [];
  for (const attr of ["data-gp-after", "data-gp-before"]) {
    for (const el of Array.from(document.querySelectorAll(`[${attr}]`))) {
      const raw = el.getAttribute(attr) ?? "";
      if (LEADER_RE.test(raw)) marked.push({ el, attr, raw });
    }
  }
  if (!marked.length) return 0;

  const prevWidth = document.body.style.width;
  document.body.style.width = `${contentWidthPx}px`;
  const canvas = document.createElement("canvas");
  const cx = canvas.getContext("2d")!;
  try {
    // measure with the marker collapsed to nothing
    for (const m of marked) m.el.setAttribute(m.attr, m.raw.replace(LEADER_RE, ""));
    document.body.offsetHeight; // one forced layout for the whole batch
    for (const m of marked) {
      const match = LEADER_RE.exec(m.raw)!;
      const glue = match[1] || ".";
      const host = m.el as HTMLElement;
      const block = host.parentElement ?? document.body;
      const blockRect = block.getBoundingClientRect();
      const cs = getComputedStyle(block);
      const contentRight =
        blockRect.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth);
      const rects = host.getClientRects();
      const last = rects.length ? rects[rects.length - 1]! : host.getBoundingClientRect();
      cx.font = getComputedStyle(host).font;
      const glueW = cx.measureText(glue).width;
      const n = leaderFillCount(contentRight - last.right, glueW);
      m.el.setAttribute(m.attr, m.raw.replace(LEADER_RE, glue.repeat(n)));
    }
  } finally {
    document.body.style.width = prevWidth;
  }
  return marked.length;
}

/**
 * Apply synthesized generated content (cross-reference text) by element id.
 *
 * `css` comes from `generatedContentCss()` in Node — it must out-specify the
 * author's own `::after` rule, which survives the cascade even though
 * `target-counter()` computes to nothing (see the shared module).
 */
export function setGenerated(
  entries: Array<{ id: string; where: string; text: string }>,
  css: string,
): number {
  for (const e of entries) {
    const el = anchorHost(e.id);
    if (el) el.setAttribute(`data-gp-${e.where}`, e.text);
  }
  addCss("gp-generated-content", css);
  return entries.length;
}

declare global {
  interface Window {
    __gp: typeof api;
  }
}


/**
 * Pinned art, part 1 — find every page root whose pins name an edge (the root
 * being their containing block — shared/pin-edges.ts), stamp it so the
 * compiler's generated stylesheet can address it (`data-gp-pin`), and report
 * its AUTHOR page context and its own padding on the pinned edges (both read
 * BEFORE any pin CSS exists — the caller invokes this exactly once, before it
 * injects any). The key groups roots that take the same generated rule. The
 * anchor id doubles as the root's measurement id when its side or its
 * relocated furniture needs its physical page.
 */
export function pinRoots(): Array<{
  id: string;
  page: string;
  edges: PinEdge[];
  padding: Record<PinEdge, number>;
  key: string;
}> {
  const out: ReturnType<typeof pinRoots> = [];
  for (const root of Array.from(document.querySelectorAll<HTMLElement>(".page, .spread"))) {
    const edges = pinEdgesIn(root);
    if (!edges.length) continue;
    const cs = getComputedStyle(root);
    const padding = paddingOf(cs);
    const key = `${cs.page === "auto" ? "" : cs.page}|${pinKey(edges)}|${edges.map((e) => padding[e]).join(",")}`;
    root.dataset.gpPin = key;
    out.push({ id: ensureAnchor(root), page: cs.page, edges, padding, key });
  }
  return out;
}

/** The book's print area (`<meta name="gp-print-area">`): where the art-safe line is. */
export function printArea(): PrintArea | null {
  return printAreaFromMeta(document);
}

/**
 * Pinned art, part 2 — a pin root's own declarations for the side it landed
 * on (`pinRootStyle`, computed by the compiler): the freed margins back as
 * padding and the pin box's insets, inline on the root. The generated
 * stylesheet already carries the recto values; this corrects a root once its
 * page is measured. Idempotent: each call sets the same properties again.
 */
export function setPinGeometry(items: Array<{ id: string; style: Record<string, string> }>): number {
  let set = 0;
  for (const item of items) {
    const host = anchorHost(item.id) as HTMLElement | null;
    if (!host) continue;
    for (const [prop, value] of Object.entries(item.style)) host.style.setProperty(prop, value);
    set++;
  }
  return set;
}

/**
 * Pinned art, part 3 — paint a freed edge's margin boxes as page-area
 * content, at the slot rectangles the compiler computed from the page's
 * ORIGINAL geometry. Chromium cannot render a margin box whose margin is gone
 * (measured; see shared/pin-edges.ts), so on those pages the engine is the
 * furniture painter — exactly as the viewer already is on every page.
 *
 * Coordinates are px relative to the page ROOT's padding box, which fills the
 * (grown) page area — the box the pin itself is positioned in. Idempotent per
 * root: each call replaces the previous furniture, so fixpoint passes
 * converge instead of stacking copies. Styling mirrors the viewer's
 * `.gp-marginbox` slot/content split; z-index puts furniture above content,
 * as CSS Paged Media §3.1 paints native margin boxes.
 */
export function setPinFurniture(
  items: Array<{
    id: string;
    boxes: Array<{
      box: string;
      x: number;
      y: number;
      w: number;
      h: number;
      align: "start" | "center" | "end";
      text: string;
      decls: Record<string, string>;
    }>;
  }>,
): number {
  let painted = 0;
  for (const item of items) {
    const host = anchorHost(item.id) as HTMLElement | null;
    if (!host) continue;
    let layer = host.querySelector(":scope > .gp-pin-furniture") as HTMLElement | null;
    if (!layer) {
      layer = document.createElement("div");
      layer.className = "gp-pin-furniture";
      layer.setAttribute("aria-hidden", "true");
      layer.setAttribute(
        "style",
        "position:absolute;inset:0;pointer-events:none;z-index:10;",
      );
      host.appendChild(layer);
    }
    layer.textContent = "";
    for (const b of item.boxes) {
      const slot = document.createElement("div");
      slot.dataset.box = b.box;
      const justify = b.align === "center" ? "center" : b.align === "end" ? "flex-end" : "flex-start";
      slot.setAttribute(
        "style",
        `position:absolute;left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;` +
          `display:flex;align-items:center;justify-content:${justify};overflow:hidden;white-space:pre;`,
      );
      const content = document.createElement("span");
      content.textContent = b.text;
      for (const [prop, value] of Object.entries(b.decls)) content.style.setProperty(prop, value);
      slot.appendChild(content);
      layer.appendChild(slot);
      painted++;
    }
  }
  return painted;
}

const api = {
  auditContent,
  pinSites,
  placePins,
  collectCss,
  forcedBreakSites,
  counterResetSites,
  applyRectoSpacers,
  stringSources,
  xrefSites,
  targetTexts,
  fillLeaders,
  instrument,
  addCss,
  setGenerated,
  pinRoots,
  printArea,
  setPinGeometry,
  setPinFurniture,
};

if (typeof window !== "undefined") window.__gp = api;
