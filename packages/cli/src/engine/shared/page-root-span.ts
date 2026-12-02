/**
 * A pin belongs to the sheet it is written on (#519). A page root (`.page` /
 * `.spread`) is the containing block for `.gp-pin`, and a root can run across
 * several sheets, so the engine finds which of its sheets each pin is written
 * on and cuts the pin's box down to that sheet. A pin is written where the
 * text before it ends (`textBefore`), which is also where Chromium lays it out
 * from: that line's page is the pin's page (the root's first page when nothing
 * comes before it), and the root's last line gives its last sheet. The compiler agent reads those
 * pages from the printed PDF (`pinSites` / `placePins`, agent.ts), the viewer
 * from the fragment each lands in (`placeSpanningPins`, fragment.ts), with the
 * arithmetic here, so the PDF and the live preview agree. The DOM is typed
 * structurally, as in pin-edges.ts: the library build has no DOM lib.
 */

export interface FlowElement {
  readonly parentElement: FlowElement | null;
  readonly previousElementSibling: FlowElement | null;
  readonly firstElementChild: FlowElement | null;
}

/**
 * The last in-flow element before `pin` inside `root`, in document order: the
 * text the pin is written after. null when nothing comes before it there.
 */
export function textBefore<E extends FlowElement>(pin: E, root: E, inFlow: (el: E) => boolean): E | null {
  for (let el: E | null = pin; el && el !== root; el = el.parentElement as E | null) {
    for (let prev = el.previousElementSibling as E | null; prev; prev = prev.previousElementSibling as E | null) {
      if (inFlow(prev)) return prev;
    }
  }
  return null;
}

/** In the flow: not engine furniture, not hidden, not positioned out of it. */
export function inFlow(tagName: string, style: { display: string; position: string }): boolean {
  return (
    !/^(GP-ANCHOR|SCRIPT|STYLE|TEMPLATE)$/.test(tagName) &&
    style.display !== "none" &&
    style.position !== "absolute" &&
    style.position !== "fixed"
  );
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
