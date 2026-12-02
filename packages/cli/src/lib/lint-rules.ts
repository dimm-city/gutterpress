// Per-project lint rule levels (`checks:` in manifest.yaml, the same map that
// sets every check's level) and the inline `gp-check-disable-next-line`
// directives: printsafe's CSS rules read them in a stylesheet, and the check
// runner reads them in markdown for every check (skippedInMarkdown).
//
//   checks:
//     printsafe/no-risky-print-effects: off      # off | warn | error
//     raw_html: off                              # a finding code (checks/runner.ts)
//
//   /* gp-check-disable-next-line printsafe/page-containment -- reason */
//   <!-- gp-check-disable-next-line raw_html -- reviewed -->
//   <!-- gp-check-disable -->  ...  <!-- gp-check-enable -->
//
// A rule id is the id the finding already carries: `printsafe/*` for CSS
// rules, the check id (e.g. `source.accessibility.heading-order`) or the
// finding's code (e.g. `raw_html`) for the rest. A markdown directive with no
// id skips every check. An id that matches no rule is ignored — nothing is
// looked up, so a stale entry costs nothing and a typo simply has no effect.

import MarkdownIt from "markdown-it";

export type LintLevel = "off" | "warn" | "error";

/**
 * Read one rule's configured level; unrecognised values (and `on`) leave the
 * rule at its own severity. A lint rule reports at warning or error, so
 * `info` reads as warning.
 */
export function ruleLevel(
  rules: Readonly<Record<string, unknown>> | undefined,
  id: string,
): LintLevel | undefined {
  const v = rules?.[id];
  // YAML 1.1 readers turn a bare `off` into `false`; accept both spellings.
  if (v === "off" || v === false) return "off";
  if (v === "warn" || v === "warning" || v === "info") return "warn";
  if (v === "error") return "error";
  return undefined;
}

const DIRECTIVE = /^\s*gp-check-disable-next-line\s+(.*?)\s*$/;

/** The ids a directive names, before any `-- reason`. */
function directiveIds(text: string): string[] {
  return text.split(/(?:^|\s)--(?:\s|$)/)[0]!.split(/[\s,]+/).filter(Boolean);
}

/**
 * The rule ids named by a `gp-check-disable-next-line <id>[, <id>...]
 * [-- reason]` comment body (the text between the comment delimiters), or
 * null when the comment is not such a directive.
 */
export function parseDisableDirective(commentText: string): string[] | null {
  const m = DIRECTIVE.exec(commentText);
  if (!m) return null;
  const ids = directiveIds(m[1]!);
  return ids.length > 0 ? ids : null;
}

/** A markdown directive: the whole of one HTML comment. */
const MARKDOWN_DIRECTIVE = /^<!--\s*gp-check-(disable-next-line|disable|enable)(?:\s+([\s\S]*?))?\s*-->$/;

/** 1-based, inclusive lines a directive skips; no ids means every check. */
interface SkippedLines {
  from: number;
  to: number;
  ids: string[];
}

let commentParser: MarkdownIt | undefined;

/**
 * A test for whether a finding on a markdown file's line is skipped by the
 * file's directives. Each is an HTML comment block of its own:
 *
 *   <!-- gp-check-disable-next-line [id, ...] [-- reason] -->   the next line
 *   <!-- gp-check-disable [id, ...] [-- reason] -->             every line after it,
 *   <!-- gp-check-enable -->                                    up to this one
 *
 * With no id a directive skips every check; otherwise the findings whose
 * check id or code it names. `gp-check-enable` ends every open range. A
 * directive's own lines are skipped too, for every check (they are not
 * content).
 *
 * The directives are read from markdown-it's tokens, not by matching lines,
 * so a comment in a code block or inside other HTML is never one. A plain
 * CommonMark parser is enough: Gutterpress's markers are paragraphs to it,
 * which an HTML comment ends as it does in the book's own parse.
 */
export function skippedInMarkdown(content: string): (line: number, ids: readonly string[]) => boolean {
  const skipped: SkippedLines[] = [];
  let open: SkippedLines[] = [];
  for (const token of (commentParser ??= new MarkdownIt({ html: true })).parse(content, {})) {
    if (token.type !== "html_block" || !token.map) continue;
    const m = MARKDOWN_DIRECTIVE.exec(token.content.trim());
    if (!m) continue;
    const [first, last] = [token.map[0] + 1, token.map[1]];
    skipped.push({ from: first, to: last, ids: [] });
    const ids = directiveIds(m[2] ?? "");
    if (m[1] === "disable-next-line") {
      skipped.push({ from: last + 1, to: last + 1, ids });
    } else if (m[1] === "disable") {
      const range = { from: last + 1, to: Number.POSITIVE_INFINITY, ids };
      skipped.push(range);
      open.push(range);
    } else {
      for (const range of open) range.to = first - 1;
      open = [];
    }
  }
  return (line, ids) =>
    skipped.some(
      (r) => line >= r.from && line <= r.to && (r.ids.length === 0 || r.ids.some((id) => ids.includes(id))),
    );
}
