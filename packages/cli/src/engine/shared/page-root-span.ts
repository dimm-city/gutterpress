/**
 * A pin belongs to the sheet it is written on (#519). A page root (`.page` /
 * `.spread`) is the containing block for `.gp-pin`, and a root can run across
 * several sheets, so the engine finds which of the root's sheets each pin is
 * written on and cuts the pin's box down to it. Where a pin is written is a
 * probe: a zero-height block just before it, whose page the engine reads from
 * the layout that paginates (the PDF's named destinations in print, the
 * fragment it lands in in the preview). A second probe at the root's end gives
 * the root's last sheet.
 *
 * Shared by the compiler agent (`pinSites` / `placePins`, agent.ts) and the
 * viewer (`placeSpanningPins`, fragment.ts) so the PDF and the live preview
 * agree. The DOM is typed structurally, as in pin-edges.ts: the library build
 * has no DOM lib.
 */

export const PIN_PROBE_TAG = "gp-pin-probe";
/** Takes no space and collapses margins through it, so it moves nothing. */
const PIN_PROBE_STYLE = "display:block;height:0;margin:0;padding:0;border:0";

export interface ProbeElement {
  readonly tagName: string;
  readonly parentElement: ProbeElement | null;
  readonly previousElementSibling: ProbeElement | null;
  readonly childElementCount: number;
  querySelector(selector: string): ProbeElement | null;
  setAttribute(name: string, value: string): void;
  before(node: ProbeElement): void;
  append(node: ProbeElement): void;
}

function newProbe<E extends ProbeElement>(create: (tag: string) => E): E {
  const probe = create(PIN_PROBE_TAG);
  probe.setAttribute("style", PIN_PROBE_STYLE);
  return probe;
}

/**
 * The probe for where `pin` is written: right before it, or before its
 * paragraph when it is that paragraph's only element (core's
 * `p:has(> img.gp-pin:only-child)` rule must keep matching). Inserted once.
 */
export function pinProbe<E extends ProbeElement>(pin: E, create: (tag: string) => E): E {
  const parent = pin.parentElement;
  const site = parent?.tagName === "P" && parent.childElementCount === 1 ? parent : pin;
  const prev = site.previousElementSibling;
  if (prev?.tagName === PIN_PROBE_TAG.toUpperCase()) return prev as E;
  const probe = newProbe(create);
  site.before(probe);
  return probe;
}

/** The probe at the root's end: its page is the root's last sheet. Inserted once. */
export function rootEndProbe<E extends ProbeElement>(root: E, create: (tag: string) => E): E {
  const found = root.querySelector(`:scope > ${PIN_PROBE_TAG}[data-gp-end]`);
  if (found) return found as E;
  const probe = newProbe(create);
  probe.setAttribute("data-gp-end", "");
  root.append(probe);
  return probe;
}

/**
 * The root stretched to whole sheets, so a pin on its last sheet has the whole
 * sheet (less core's 1px cushion, see markers.js); null for a one-sheet root.
 *
 * @param sheets   how many sheets the root runs across
 * @param content  the content height of the page context the root is in
 * @param offset   how far into its first sheet the root starts (0 if at the top)
 */
export function spanningMinHeight(sheets: number, content: number, offset = 0): number | null {
  return sheets > 1 && content > 0 ? sheets * content - offset - 1 : null;
}

/**
 * The two offsets that cut a stretched root down to one of its sheets: from
 * the root's top to the sheet's top, and from the sheet's foot to the root's
 * bottom. The engine sets them on the pin as `--gp-pin-sheet-top` / `-bottom`,
 * which core's `.gp-pin` adds to its insets. null for a one-sheet root.
 *
 * @param sheet  which of the root's sheets the pin is written on (0 = its first)
 */
export function pinSheetOffsets(
  sheet: number,
  sheets: number,
  content: number,
  offset = 0,
): { top: number; bottom: number } | null {
  if (sheets <= 1 || !(content > 0)) return null;
  const at = Math.min(Math.max(0, sheet), sheets - 1);
  return { top: Math.max(0, at * content - offset), bottom: (sheets - 1 - at) * content };
}
