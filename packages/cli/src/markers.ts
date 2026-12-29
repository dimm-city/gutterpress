/**
 * gutterpress/markers — the marker parser (`@page`, `@section`, `@callout` …
 * `@end-callout`) alone, for a program that renders a book's Markdown with its
 * own markdown-it and its own options (`html: false` included).
 *
 * It re-exports `lib/markdown/markers.js` unchanged. That module imports
 * nothing, so this entry loads no renderer, MathJax or Node built-in; the
 * build gate (scripts/check-render-pure.mjs) keeps dist/markers.js that way.
 */
export {
  default,
  buildDeclaredMarkerRegistry,
  MARKER_CSS,
} from "./lib/markdown/markers.js";
