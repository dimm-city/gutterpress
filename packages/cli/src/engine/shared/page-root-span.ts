/**
 * A pin belongs to the sheet it is written on (#519). A page root (`.page` /
 * `.spread`) is the containing block for `.gp-pin`, and a root can run across
 * several sheets, so the viewer finds the sheet each pin's static position
 * falls on and cuts the pin's box down to it (`placeSpanningPins`,
 * fragment.ts); print copies that placement (`pinSheets` / `setPinSheets`,
 * agent.ts). The arithmetic is here.
 */

/** A page root's stretch and its pins' sheet offsets, as the viewer placed them: what print copies. */
export interface PinSheets {
  /** the root's place among the document's `.page, .spread` */
  index: number;
  minHeight: string;
  /** per pin whose containing block is the root, in document order; null when it keeps the whole root */
  pins: Array<{ top: string; bottom: string } | null>;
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
