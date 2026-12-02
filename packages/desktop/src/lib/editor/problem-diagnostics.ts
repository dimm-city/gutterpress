/**
 * problem-diagnostics — the Problems panel's entries for the open file, as
 * CodeMirror lint diagnostics (#383), so every reported line is marked in the
 * editor: a gutter marker and a severity-tinted line. Clicking the marker
 * shows the message and the check's label (problem-popup.ts).
 *
 * Findings carry a line and sometimes a start column, never an end, so each
 * diagnostic spans its whole line. Entries for other files, file-level entries
 * (no line) and lines past the end of the buffer are dropped. The lint state
 * maps the ranges through later edits, so a mark follows its line until the
 * next Problems refresh replaces the set.
 *
 * A markdown finding on a line that starts a block also gets an action that
 * skips it there: a `<!-- gp-check-disable-next-line <id> -->` comment above
 * the line, naming the finding's code (else its check). Gutterpress reads that
 * comment for every check. It is not offered where the comment would change
 * the page or not apply: inside a paragraph (the comment would split it), a
 * list, a blockquote or a table (it would end them), or a code block (there it
 * is an example, not a directive).
 *
 * PWA-clean and Svelte-free (CLAUDE.md §8).
 */
import type { Action, Diagnostic } from "@codemirror/lint";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import type { EditorState, Line } from "@codemirror/state";
import type { ProblemEntry } from "#lib/platform/dtos.ts";
import { friendlySource } from "#lib/problems.ts";

/**
 * Checks the CSS editor's live linter already runs (the same `checkCss`): a CSS
 * file takes those from the buffer, not from the last save, and shows each once.
 */
export const LIVE_CSS_SOURCES: readonly string[] = ["source.stylelint"];

/** Blocks a comment above cannot skip: in a code block it is only an example. */
const CODE_BLOCKS = new Set(["FencedCode", "CodeBlock"]);

/**
 * True when `line` starts a top-level block of a markdown document that is not
 * code, so a comment line inserted above it stands on its own and changes
 * nothing on the page.
 */
export function startsBlock(state: EditorState, line: Line): boolean {
  const tree = ensureSyntaxTree(state, line.to, 200) ?? syntaxTree(state);
  let node = tree.resolveInner(line.from, 1);
  while (node.parent && node.parent.name !== "Document") node = node.parent;
  if (!node.parent) return false;
  return node.from === line.from && !CODE_BLOCKS.has(node.name);
}

/** The action that puts a skip comment above the finding's line. */
function skipAction(id: string): Action {
  return {
    name: "Skip this check on this line",
    apply(view, from) {
      const line = view.state.doc.lineAt(from);
      view.dispatch({
        changes: { from: line.from, insert: `<!-- gp-check-disable-next-line ${id} -->\n` },
        userEvent: "input",
      });
    },
  };
}

export function problemDiagnostics(
  state: EditorState,
  problems: readonly ProblemEntry[],
  filePath: string | null,
  skipSources: readonly string[] = [],
): Diagnostic[] {
  if (!filePath) return [];
  const markdown = /\.(md|markdown)$/i.test(filePath);
  const doc = state.doc;
  const diagnostics: Diagnostic[] = [];
  for (const p of problems) {
    if (p.filePath !== filePath || !p.line || p.line > doc.lines) continue;
    if (skipSources.includes(p.source)) continue;
    const line = doc.line(p.line);
    const skippable = markdown && startsBlock(state, line);
    diagnostics.push({
      from: line.from,
      to: line.to,
      severity: p.severity,
      message: p.message,
      source: friendlySource(p.source),
      ...(skippable ? { actions: [skipAction(p.code ?? p.source)] } : {}),
    });
  }
  return diagnostics;
}
