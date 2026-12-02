/**
 * problem-popup — clicking a problem marker in the lint gutter opens a popup
 * with that line's problems: each message, its check's label, and its actions
 * (problem-diagnostics.ts: skip the check on this line).
 *
 * It replaces the marker's hover tooltip. The popup opens on a click, sits
 * above its line with a gap, so the line itself and the text after it stay in
 * view, and closes on Escape, a click elsewhere or an edit. Hovering a marked
 * line's text still shows CodeMirror's tooltip, held a line clear of the line
 * by the editor's theme (MarkdownEditor.svelte).
 *
 * PWA-clean and Svelte-free (CLAUDE.md §8).
 */
import { forEachDiagnostic, lintGutter, type Diagnostic } from "@codemirror/lint";
import { StateEffect, StateField, type Extension } from "@codemirror/state";
import { EditorView, ViewPlugin, showTooltip, type Tooltip } from "@codemirror/view";

const openPopup = StateEffect.define<number>();
const closePopup = StateEffect.define<null>();

/** The diagnostics on the line that starts at `lineFrom`. */
function lineDiagnostics(view: EditorView, lineFrom: number): Array<{ d: Diagnostic; from: number; to: number }> {
  const line = view.state.doc.lineAt(lineFrom);
  const found: Array<{ d: Diagnostic; from: number; to: number }> = [];
  forEachDiagnostic(view.state, (d, from, to) => {
    if (from <= line.to && to >= line.from) found.push({ d, from, to });
  });
  return found;
}

function popupDom(view: EditorView, lineFrom: number): HTMLElement {
  const dom = document.createElement("div");
  dom.className = "cm-gp-problem-popup";
  dom.setAttribute("role", "dialog");
  dom.setAttribute("aria-label", "Problems on this line");
  for (const { d, from, to } of lineDiagnostics(view, lineFrom)) {
    const item = document.createElement("div");
    item.className = `cm-gp-problem cm-gp-problem-${d.severity}`;
    const message = document.createElement("div");
    message.className = "cm-gp-problem-message";
    message.textContent = d.message;
    item.append(message);
    if (d.source) {
      const source = document.createElement("div");
      source.className = "cm-gp-problem-source";
      source.textContent = d.source;
      item.append(source);
    }
    for (const action of d.actions ?? []) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "cm-gp-problem-action";
      button.textContent = action.name;
      button.addEventListener("mousedown", (e) => e.preventDefault());
      button.addEventListener("click", () => {
        view.dispatch({ effects: closePopup.of(null) });
        action.apply(view, from, to);
        view.focus();
      });
      item.append(button);
    }
    dom.append(item);
  }
  return dom;
}

const popupField = StateField.define<Tooltip | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(closePopup)) return null;
      if (e.is(openPopup)) {
        const pos = e.value;
        return { pos, above: true, create: (view) => ({ dom: popupDom(view, pos) }) };
      }
    }
    // Any edit closes it: the problems it lists may no longer be there.
    return tr.docChanged ? null : value;
  },
  provide: (f) => showTooltip.from(f),
});

/** A click on a marker opens its line's popup; any other click or Escape closes it. */
const markerClicks = ViewPlugin.fromClass(
  class {
    constructor(readonly view: EditorView) {
      view.dom.addEventListener("mousedown", this.onMouseDown);
      view.dom.addEventListener("keydown", this.onKeyDown);
    }
    onMouseDown = (e: MouseEvent): void => {
      const view = this.view;
      const target = e.target as HTMLElement | null;
      if (target?.closest(".cm-gp-problem-popup")) return;
      const open = view.state.field(popupField) !== null;
      if (target?.closest(".cm-gutter-lint")) {
        const block = view.lineBlockAtHeight(e.clientY - view.documentTop);
        if (lineDiagnostics(view, block.from).length > 0) {
          e.preventDefault();
          view.dispatch({ effects: openPopup.of(block.from) });
          return;
        }
      }
      if (open) view.dispatch({ effects: closePopup.of(null) });
    };
    onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === "Escape" && this.view.state.field(popupField) !== null) {
        e.preventDefault();
        this.view.dispatch({ effects: closePopup.of(null) });
      }
    };
    destroy(): void {
      this.view.dom.removeEventListener("mousedown", this.onMouseDown);
      this.view.dom.removeEventListener("keydown", this.onKeyDown);
    }
  },
);

/** The lint gutter, its markers opening the popup on a click instead of a hover tooltip. */
export function problemMarkers(): Extension {
  return [lintGutter({ tooltipFilter: () => [] }), popupField, markerClicks];
}
