/**
 * Raw HTML warnings: every HTML tag an author writes into the markdown is a
 * `raw_html` layout warning on its line. Gutterpress cannot check HTML, and a
 * tag left open styles everything after it. A comment renders nothing and is
 * not reported.
 *
 * Only HTML read from the source counts. markdown-it's own `html_block` and
 * `html_inline` rules are the only places that read it, so they are wrapped
 * to mark the tokens they push; HTML that Gutterpress or a plugin adds later
 * is never marked. The warnings ride on `env.layoutWarnings`, which the
 * layout-marker check reports with code `raw_html`: `checks: { raw_html: off }`
 * turns them off for a book, and a `gp-check-disable` comment skips a line
 * or a table (lib/lint-rules.ts).
 */
import type MarkdownIt from "markdown-it";
import type StateBlock from "markdown-it/lib/rules_block/state_block.mjs";
import type StateInline from "markdown-it/lib/rules_inline/state_inline.mjs";
import type { LayoutWarning } from "./assemble";

type BlockRule = (state: StateBlock, startLine: number, endLine: number, silent: boolean) => boolean;
type InlineRule = (state: StateInline, silent: boolean) => boolean;

/** Set on a token markdown-it read from the source; for inline HTML, its offset in the inline text. */
const AUTHORED = "gpRawHtml";

function builtIn<T>(ruler: unknown, name: string): T | undefined {
  return (ruler as { __rules__: { name: string; fn: T }[] }).__rules__.find((r) => r.name === name)?.fn;
}

function tagOf(html: string): string {
  const tag = (/^<\/?[a-zA-Z][a-zA-Z0-9-]*/.exec(html) ?? [html.slice(0, 20)])[0];
  return `${tag}${html.startsWith("</") ? "" : "…"}>`;
}

export function gpRawHtml(md: MarkdownIt): void {
  const block = builtIn<BlockRule>(md.block.ruler, "html_block");
  if (block) {
    md.block.ruler.at("html_block", (state, startLine, endLine, silent) => {
      const matched = block(state, startLine, endLine, silent);
      if (matched && !silent) state.tokens[state.tokens.length - 1]!.meta = { [AUTHORED]: true };
      return matched;
    });
  }
  const inline = builtIn<InlineRule>(md.inline.ruler, "html_inline");
  if (inline) {
    md.inline.ruler.at("html_inline", (state, silent) => {
      const offset = state.pos;
      const matched = inline(state, silent);
      if (matched && !silent) state.tokens[state.tokens.length - 1]!.meta = { [AUTHORED]: offset };
      return matched;
    });
  }

  // Right after inline parsing: before any plugin's core rule moves or adds tokens.
  md.core.ruler.after("inline", "gp_raw_html", (state) => {
    const warn = (line: number, html: string) => {
      if (html.startsWith("<!--")) return;
      const warning: LayoutWarning = {
        line,
        type: "raw_html",
        message: `Raw HTML (${tagOf(html)}): write markdown or a marker instead. Gutterpress cannot check HTML, and a tag left open styles everything after it.`,
      };
      ((state.env.layoutWarnings ??= []) as LayoutWarning[]).push(warning);
    };
    // A table cell's inline has no map of its own; its row's is the nearest.
    let base = 0;
    for (const token of state.tokens) {
      if (token.map) base = token.map[0];
      if (token.type === "html_block" && token.meta?.[AUTHORED]) warn(base + 1, token.content.trim());
      if (token.type !== "inline") continue;
      for (const child of token.children ?? []) {
        const offset = child.meta?.[AUTHORED];
        if (child.type !== "html_inline" || typeof offset !== "number") continue;
        warn(base + token.content.slice(0, offset).split("\n").length, child.content.trim());
      }
    }
  });
}
