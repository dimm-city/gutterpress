/**
 * Pure (node-free) markdown rendering core.
 *
 * §1/§8: this module imports ONLY pure JS — markdown-it and its
 * plugins, Gutterpress's inlined marker parser (`markers.js`), and the node-free
 * leveled logger (console-only). It contains NO `node:*`,
 * NO `fs`/`path`/`url`, and NO filesystem access, so it can be imported by the
 * browser AND bundled into the
 * `bun build --compile` CLI binary alike.
 *
 * The plugin *author* types and the markdown-it factory live here (not in
 * `plugins.ts`) precisely because `plugins.ts` is the node-coupled plugin
 * *loader* (`node:fs`/`node:path`/`node:url`/`node:module`). Splitting the pure
 * factory out keeps the browser import graph free of node code. `plugins.ts`
 * re-exports these for backward compatibility, so existing callers are
 * unaffected.
 */
import MarkdownIt from "markdown-it";
import { debug } from "../../utils/logger";
import markdownItAttrs from "markdown-it-attrs";
import markdownItFootnote from "markdown-it-footnote";
import gutterpressMarkers, { buildDeclaredMarkerRegistry } from "./markers.js";
import gpPinScope from "./gp-pin-scope.js";
import { gpBlockNames } from "./block-names";
import { gpTable } from "./table";
import { gpTableAlign } from "./table-align";
import { gpTypography, quotesFor } from "./typography";
import gpTwoVersions from "./two-versions.ts";
import markdownItSourceMap from "markdown-it-source-map";
import markdownItDeflist from "markdown-it-deflist";
// Optional, opt-in markdown features. Bundled so they're available WITHOUT any
// install step — enabling one (via the manifest / the desktop's plugin manager)
// resolves it from this registry instead of the project's node_modules. This is
// what makes "add a plugin → it just works, offline" true for non-technical
// authors, and works in the `bun build --compile` binary too (static imports).
import markdownItMark from "markdown-it-mark";
import markdownItSub from "markdown-it-sub";
import markdownItSup from "markdown-it-sup";
import markdownItAbbr from "markdown-it-abbr";
// Gutterpress's own bundled feature (#237), not a wrapped third-party
// package — see gfm-alerts.ts's header for the full design rationale.
import gfmAlerts from "./gfm-alerts";
import gpMath from "./math";
import { registerImageRule } from "./images";
import { sourceRangeRule } from "./source-range";
import { registerInlineSourceMetadata } from "./inline-source";
import { gpRawHtml } from "./raw-html";

/**
 * Plugin author API.
 *
 * A gutterpress plugin is a standard markdown-it plugin — any plugin from npm
 * with the signature `(md, options) => void` will work, including the entire
 * markdown-it plugin ecosystem.
 *
 * Authors of *new* plugins can `import type { GutterpressPlugin } from
 * 'gutterpress'` for type-only support; no runtime dependency on
 * gutterpress is required (or recommended).
 */
export type GutterpressPlugin = (
  md: MarkdownIt,
  options?: Record<string, unknown>
) => void;

/**
 * Optional metadata a plugin may export alongside its default plugin function.
 * Surfaced in load-time log lines so users can see which plugins are active.
 */
export interface GutterpressPluginMetadata {
  name?: string;
  version?: string;
  description?: string;
  author?: string;
  keywords?: string[];
}

/**
 * A declared marker's structural-element label (#240) — a real child element
 * injected as the container's first child, the same "structural element
 * carrying the data as both text content and an attribute" shape
 * `markers.js`'s own `.chapter-opener` uses for `@chapter`.
 */
export interface GutterpressMarkerLabel {
  /** Class on the injected label element. */
  class: string;
  /**
   * Where the label text comes from. Only `"attr:<name>"` is supported today
   * (the marker's own attribute of that name) — see `markers.js`'s
   * `resolveContainerShape` for why the format leaves room to grow later
   * instead of silently doing nothing for an unsupported value now.
   */
  from: string;
  /** HTML tag for the injected label element. Defaults to `"div"`. */
  tag?: string;
}

/**
 * One entry in a plugin's declared `markers` table (#240 — "declarative
 * container components in core"). Exactly one of three shapes:
 *
 *   - a CONTAINER: `section`/`tag`/`class`/`variants`/`label`/`autoCloseAt`/`selfClosing`, any/all
 *     optional (a bare `{}` is a valid, if pointless, `<div>` wrapper);
 *   - an ALIAS: `alias` (another declared name) + optional `preset`;
 *   - a DEPRECATION: `deprecated` (a human-readable retirement message) —
 *     wins over every other field on the same entry, per
 *     `markers.js`'s `resolveMarkerDeclaration`.
 *
 * A container may instead set `section: true` (below) to be a core `@section`.
 *
 * TOKEN CONTRACT (public and stable). A declared container renders as a
 * `layout_component_open` / `layout_component_close` token pair, so a plugin
 * can "declare, then transform": declare the marker so core parses it
 * (autocomplete, closing, warnings, source lines), then rewrite the tokens
 * between the pair with an ordinary markdown-it core rule. The open token's
 * `meta` is
 *
 *     { line, component, kind, variant, attrs, labelled }
 *
 *   - `line`      the marker's 1-based line
 *   - `component` the marker name as typed (an alias's own name)
 *   - `kind`      the resolved base marker name (an alias's target)
 *   - `variant`   the bare word after the marker (or an alias's preset), or null
 *   - `attrs`     the marker's attributes, as authored
 *   - `labelled`  true when core injected a label `html_block` right after the open token
 *
 * The close token has no meta. A `section: true` marker produces the core
 * `layout_section_open` / `layout_section_close` pair instead; its open token
 * carries `{ line, component, kind, variant, attrs }` and a plain `@section`'s
 * carries only `{ line }`; a `@continue` reopening of either adds
 * `continued: true`.
 *
 * See `markers.js`'s header comment for a worked example and
 * `buildDeclaredMarkerRegistry` for the full validation/resolution contract
 * (collision rules, alias indirection, the auto-derived `@end-<name>`
 * closer). This type exists so a plugin AUTHOR importing it type-only
 * (CLAUDE.md §5) has a real shape to write against; core's own consumption
 * of the data is plain, duck-typed JS, matching every other markdown-it
 * plugin input.
 */
export interface GutterpressMarkerDeclaration {
  /**
   * This marker IS a core `@section`: `@npc-stat wirephreak .extra` renders
   * exactly like `@section .<class> .<variants.wirephreak> .extra` (same
   * classes, same order), closes like one (at the next `@section` / `@page` /
   * `@chapter` / `@spread`, or `@end-<name>`, which acts as `@end-section`),
   * and `@continue` reopens it with the same classes. The variant word is a
   * variant, not a section name: it emits `data-<name>="<variant>"` (the
   * alias target's name for an alias), never `data-section`. Cannot be combined
   * with `tag`, `label` or `autoCloseAt`. Aliases of a section marker inherit it.
   */
  section?: boolean;
  /** Wrapper element tag. Defaults to `"div"`. */
  tag?: string;
  /** Base class(es) on the wrapper, e.g. `"dc-alert"`. */
  class?: string;
  /**
   * Extra class(es) keyed by the marker's own bare name/argument (its
   * "variant" — `@callout warning` selects `variants.warning`), appended
   * after `class`.
   */
  variants?: Record<string, string>;
  label?: GutterpressMarkerLabel;
  /**
   * Boundaries at which an unclosed instance of this marker auto-closes
   * WITHOUT a warning. `"eof"` is the only value implemented today — an
   * unclosed container always auto-closes at end-of-document regardless
   * (required for well-formed HTML across concatenated chapter files); this
   * only controls whether that forced close is silent (declare it here) or
   * warns (the default — most likely a forgotten `@end-<name>`).
   */
  autoCloseAt?: Array<"eof">;
  /**
   * The marker is one element with no body and no `@end-<name>`: `@tape
   * label="..."` emits the element (and its label) and closes it at once, so
   * nothing that follows is nested inside and `@end-<name>` warns. Cannot be
   * combined with `section` or `autoCloseAt`. A `validate` on a self-closing
   * marker always sees empty `blocks` and `text`. Aliases inherit it.
   */
  selfClosing?: boolean;
  /** This marker is sugar for another declared marker (must name a non-alias, non-deprecated entry). */
  alias?: string;
  /** With `alias`: defaults applied when the invocation line supplies none. */
  preset?: { variant?: string };
  /** This marker is retired: using it (or its `@end-` form) warns with this message and is otherwise a no-op. */
  deprecated?: string;
  /**
   * The example content the desktop editor inserts for this component, as a
   * path relative to the extension's own folder (where its package.json
   * lives). Defaults to `<snippets folder>/<marker name>.md`. Read by the
   * host's component listing only — it never affects rendering.
   */
  snippet?: string;
  /**
   * Opt-in structure check, run every time the component is rendered
   * (validate, Problems panel, build, preview). Receives a plain description
   * of the component's content — see {@link GutterpressComponent} — and
   * returns its problems. Must be synchronous; ignored on an alias (which
   * uses its target's) and on a deprecated entry. Works on `section: true`
   * markers too (a `@continue` continuation is not validated on its own).
   */
  validate?: (component: GutterpressComponent) => GutterpressComponentProblems;
}

/** One top-level block inside a component, as its `validate` sees it. `line` is 1-based in the file. */
export type GutterpressComponentBlock =
  | { type: "heading"; level: number; text: string; line: number }
  | { type: "paragraph"; text: string; line: number }
  | { type: "image"; alt: string; src: string; line: number }
  | { type: "list"; ordered: boolean; items: string[]; line: number }
  | { type: "quote"; text: string; line: number }
  | { type: "code"; lang: string; text: string; line: number }
  | { type: "table" | "rule"; line: number }
  | { type: "html"; text: string; line: number }
  | { type: "component"; name: string; line: number }
  /** Any other block (e.g. one another plugin adds), named after its markdown-it block type. */
  | { type: string; line: number };

/**
 * What a declared marker's `validate` receives: a fresh, plain copy of one
 * use of the component (changing it has no effect). `text` fields are raw
 * markdown — inline formatting is not parsed.
 */
export interface GutterpressComponent {
  /** The marker as the author typed it, e.g. `"term-box"`. */
  name: string;
  /** The bare word after the marker (`@term-box note` → `"note"`), or null. */
  variant: string | null;
  /** The marker's attributes, e.g. `{ label: "Read this first" }`. */
  attrs: Record<string, string>;
  /** The marker's own 1-based line. */
  line: number;
  /** The raw markdown inside the component, from the line after the marker through its last line of content. */
  text: string;
  /** The component's top-level content, in order. */
  blocks: GutterpressComponentBlock[];
}

/**
 * One problem from `validate`: a message, or a message with a 1-based `line`
 * (default: the marker's line) and `severity` (default `"warning"`).
 */
export type GutterpressComponentProblem =
  | string
  | { message: string; line?: number; severity?: "error" | "warning" | "info" };

/** `validate`'s return value: nothing, one message, or a list of problems. */
export type GutterpressComponentProblems = GutterpressComponentProblem[] | string | void | null | undefined;

/**
 * A plugin's full declared marker table — see {@link GutterpressMarkerDeclaration}.
 *
 * The reserved kinds `page`, `chapter` and `section` may also appear, in a
 * variants-only form: `{ variants: { 'chapter-start': 'dc-page-chapter-start' },
 * label?, snippet? }`. `@page chapter-start` then adds that class to the
 * `.page` (likewise `@chapter`, `@section`), so book CSS styles by location:
 * `.page.dc-page-chapter-start .section { … }`. Any other key on those names
 * is a load error.
 */
export type GutterpressMarkerTable = Record<string, GutterpressMarkerDeclaration>;

/**
 * Full shape a plugin module may export. Only `default` is required.
 *
 * ```ts
 * const plugin: GutterpressPlugin = (md) => { ... };
 * export default plugin;
 * export const metadata: GutterpressPluginMetadata = { name: 'my-plugin', version: '1.0.0' };
 * export const css = `.my-class { color: red; }`;
 * export const styles = ["./styles/components.css", "./styles/callouts.css"];
 * export const markers: GutterpressMarkerTable = { callout: { tag: 'div', class: 'dc-alert' } };
 * ```
 */
export interface GutterpressPluginExport {
  default: GutterpressPlugin;
  metadata?: GutterpressPluginMetadata;
  /** CSS injected into <head> after user stylesheets. Use sparingly — has equal cascade specificity. */
  css?: string;
  /**
   * File-based plugin CSS (#238), as paths RELATIVE TO THIS MODULE — resolved
   * by the node-coupled loader (`plugins.ts`), never by this pure module. Each
   * file enters the SAME pipeline a manifest `styles:` entry does: asset-
   * inlined (fonts/images embedded, local `@import` followed) and print-safety
   * lintable — unlike `css`, which is an opaque string no other subsystem can
   * see. Kept alongside `css` (not a replacement) for one-liners that don't
   * warrant a separate file. Cascade position matches `css`'s: after core,
   * before the project's own stylesheets.
   */
  styles?: string[];
  /**
   * Declarative container components (#240) — data interpreted by CORE's
   * marker parser (`markers.js`), the same relationship `css`/`styles`
   * already have to the loader. See {@link GutterpressMarkerDeclaration}.
   */
  markers?: GutterpressMarkerTable;
}

/** Internal representation of a loaded plugin, ready for `md.use()`. */
export interface LoadedPlugin {
  name: string;
  plugin: GutterpressPlugin;
  metadata?: GutterpressPluginMetadata;
  css?: string;
  /**
   * #238 — UNLIKE `GutterpressPluginExport.styles` (author-declared, relative
   * to the plugin module), this is already resolved to ABSOLUTE filesystem
   * paths by the loader (`plugins.ts`'s `loadPlugin`), in the plugin's own
   * declared order. `undefined`/`[]` for a plugin that declares none.
   */
  styles?: string[];
  /** #240 — the plugin's raw, as-authored `markers` export, unresolved (see
   * {@link GutterpressPluginExport.markers}). `createMarkdownRenderer` merges
   * every loaded plugin's table via `buildDeclaredMarkerRegistry` before
   * `gutterpressMarkers` ever runs — this field is untouched by the loader,
   * mirroring how `css` is carried through as an opaque string. */
  markers?: GutterpressMarkerTable;
  options: Record<string, unknown>;
}

function hasDefaultExport<T>(plugin: T): plugin is T & { default: T } {
  return !!plugin && typeof plugin === "object" && "default" in plugin;
}

/** Unwrap `{ default: fn }` CJS/ESM interop to the plugin function. */
function unwrapPlugin<T>(plugin: T): T {
  return hasDefaultExport(plugin) ? plugin.default : plugin;
}

/**
 * Bundled, opt-in markdown plugins keyed by their npm name. Enabling one of
 * these (manifest `plugins: - <name>` or the desktop's plugin manager) resolves
 * it from HERE — no project install, no network, works offline and in the
 * compiled binary. The plugin loader (`plugins.ts`) consults this map before
 * trying to resolve a package from the project's node_modules, so a
 * non-technical author gets the feature instantly instead of a "not installed"
 * error. (attrs/footnote/deflist are NOT here — they are always-on defaults
 * applied unconditionally below.)
 *
 * `gutterpress-gfm-alerts` (#237) and `gutterpress-math` are keyed
 * differently from the four markdown-it-* entries: they are not real npm
 * packages, they are Gutterpress's OWN code (gfm-alerts.ts, math.ts)
 * registered under names that read like one, matching the shape "keyed by
 * npm name" is written for. There is nothing to install either way — the
 * lookup below always wins before any npm resolution is attempted
 * (`plugins.ts`'s `loadPlugin`) — so a real npm package never existing
 * under either name costs nothing.
 */
export const BUILTIN_OPTIONAL_PLUGINS: Record<string, GutterpressPlugin> = {
  "markdown-it-mark": unwrapPlugin(markdownItMark) as GutterpressPlugin,
  "markdown-it-sub": unwrapPlugin(markdownItSub) as GutterpressPlugin,
  "markdown-it-sup": unwrapPlugin(markdownItSup) as GutterpressPlugin,
  "markdown-it-abbr": unwrapPlugin(markdownItAbbr) as GutterpressPlugin,
  "gutterpress-gfm-alerts": gfmAlerts,
  // Gutterpress's own code too (math.ts): LaTeX math typeset by MathJax.
  "gutterpress-math": gpMath,
};

/**
 * Create a fully-configured MarkdownIt instance.
 *
 * Built-in pipeline (runs before any user plugins):
 *   markdown-it-attrs → markdown-it-footnote → markdown-it-deflist →
 *   markdown-it-source-map → Gutterpress markers
 *
 * The `source_range` core rule (source-range.ts, `data-source-range`) is
 * registered LAST — after any custom (manifest) plugins — so it always sees
 * the final token stream. It is additive alongside `markdown-it-source-map`'s
 * `data-source-line`, whose coverage (level-0 blocks only) is unchanged.
 *
 * markdown-it-deflist adds the standard (PHP Markdown Extra / Pandoc)
 * definition-list syntax — `Term` / `: definition` — emitting plain
 * `<dl><dt><dd>`. It is not in CommonMark/markdown-it core; this is the
 * canonical markdown-it plugin for it.
 *
 * There is no block container syntax (`:::name ... :::`): the @marker family
 * is the wrapped-block surface. See
 * docs/migrations/2026-05-removing-container-syntax.md for the mapping.
 *
 * GFM-style `> [!NOTE]` alerts are an OPT-IN bundled feature (#237) —
 * `gfm-alerts.ts`, registered below as `gutterpress-gfm-alerts` — emitting
 * only the standard GitHub five (NOTE/TIP/IMPORTANT/WARNING/CAUTION) as
 * neutral `gp-alert`/`gp-alert-<type>` structure (see that file's header).
 * Core emits no branded identifiers: branded extra types (e.g. DC's
 * `[!DM]`/`[!VIBE]`/`[!ORIGIN]`) and their class names belong in project
 * plugins, layered on top of (or independent from) this primitive. A project
 * using neither renders `> [!NOTE]` as a literal blockquote.
 *
 * #240 — before `gutterpressMarkers` is applied, every loaded plugin's
 * declared `markers` table (if any) is merged into ONE registry via
 * `buildDeclaredMarkerRegistry` (markers.js) — validating collisions against
 * core's own reserved names and against each other, resolving alias/preset
 * indirection — and handed to the marker plugin as
 * `{ declaredMarkers }`. This is WHY the merge happens here rather than in
 * the loader (`plugins.ts`): `createMarkdownRenderer` is the one place that
 * already sees every loaded plugin together, and merging before
 * `md.use(gutterpressMarkers, ...)` is what lets `@callout`/`@end-callout`
 * be recognized by the SAME block-level grammar as `@section` from the very
 * first parse, rather than needing a second pass. A plugin's own hand-
 * written block rule (for authors who need more than the declarative table)
 * is still registered later, in the customPlugins loop below, exactly as
 * before #240 — declaring `markers` and writing a plain markdown-it plugin
 * function are not mutually exclusive.
 *
 * @param customPlugins - Optional array of custom plugins to load
 */
export function createMarkdownRenderer(
  customPlugins?: LoadedPlugin[],
  options?: { language?: string },
): MarkdownIt {
  const md = new MarkdownIt({
    html: true,
    linkify: true,
    // Curly quotes (markdown-it's `smartquotes`), in the book's language's
    // style. The option also switches on its `replacements` rule, which
    // gpTypography replaces with the three conversions Gutterpress actually
    // promises — see typography.ts.
    typographer: true,
    quotes: quotesFor(options?.language),
  });
  md.use(gpTypography);

  // Some of these third-party plugins ship as `exports.default = fn`
  // (webpack-style CJS with `__esModule: true`). Bun's runtime auto-unwraps
  // `{ default: fn }` to the function in dev mode; the standalone-binary
  // loader does not, so the import surfaces as `{ default: fn }` and
  // `md.use` blows up with "plugin.apply is not a function". Unwrap
  // defensively via the shared helper. `markers.js` is Gutterpress's own ESM
  // file (§6) with a real `export default`, so it needs no unwrap.
  md.use(unwrapPlugin(markdownItAttrs));
  md.use(unwrapPlugin(markdownItFootnote));
  md.use(unwrapPlugin(markdownItDeflist));
  md.use(unwrapPlugin(markdownItSourceMap));
  const declaredMarkerSources = (customPlugins ?? [])
    .filter((p) => !!p.markers)
    .map((p) => ({ pluginName: p.name, markers: p.markers! }));
  const declaredMarkers = buildDeclaredMarkerRegistry(declaredMarkerSources);
  md.use(gutterpressMarkers, { declaredMarkers });
  // This diagnostic must follow the Gutterpress marker parser (it walks the
  // layout_* tokens that parser emits) and markdown-it-attrs (it reads the
  // {.gp-pin} classes attrs attaches).
  md.use(gpPinScope);
  // `data-name` on blocks, headings and (in the image rule below) images. After
  // markdown-it-attrs so `{name=…}` is in place, before any plugin's own rules.
  md.use(gpBlockNames);
  // GFM tables whose cells keep a `|` inside a code span (table.ts).
  md.use(gpTable);
  // Column alignment as `data-align` (styled by MARKER_CSS), not an inline style.
  md.use(gpTableAlign);
  // A passage a sync left with two versions renders as two labelled boxes
  // (two-versions.ts), not as the setext heading its marker lines spell.
  md.use(gpTwoVersions);

  // Image src normalization (token-level renderer rule).
  registerImageRule(md);

  // Apply custom plugins from manifest
  if (customPlugins && customPlugins.length > 0) {
    applyPlugins(md, customPlugins);
  }

  // The parser that recognized an inline image/link records its exact source
  // token for desktop menu edits. This must wrap the final rules after custom
  // plugins; consumers never need a second Markdown parser.
  registerInlineSourceMetadata(md);

  // Raw HTML the author wrote becomes a `raw_html` layout warning (raw-html.ts).
  // After custom plugins, for the same reason: it wraps the final html rules,
  // and its core rule lands directly after `inline`, before any plugin's.
  md.use(gpRawHtml);

  // Source-range annotation (data-source-range) — registered UNCONDITIONALLY
  // after the custom-plugin block above, not inside it: projects with zero
  // custom plugins must still get the rule. `md.core.ruler.push` appends in
  // registration order, so registering last here guarantees this rule sees
  // the final token stream even when a user plugin pushed its own core rule.
  // See ADR 0009.
  md.core.ruler.push("source_range", sourceRangeRule);

  return md;
}

/**
 * Apply loaded plugins to a markdown-it instance.
 *
 * Throws if a plugin's `(md, options) => void` call itself throws — usually
 * a sign that the plugin is incompatible with this markdown-it version or
 * has a bug in its `apply` phase.
 */
export function applyPlugins(md: MarkdownIt, plugins: LoadedPlugin[]): void {
  for (const { name, plugin, options, metadata } of plugins) {
    try {
      md.use(plugin, options);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to apply plugin "${name}": ${errorMsg}`);
    }
    // Level-gated ON PURPOSE (was an unconditional console.log): this line
    // fires on EVERY render — each preview rebuild, and the browser render
    // path too — so default output stays quiet. `--verbose` (DEBUG level)
    // restores the confirmation line.
    if (metadata?.name) {
      debug(`Loaded plugin: ${metadata.name} v${metadata.version ?? "?"}`);
    } else {
      debug(`Loaded plugin: ${name}`);
    }
  }
}

/**
 * Collect CSS from all loaded plugins, concatenated in load order.
 */
export function collectPluginCss(plugins: LoadedPlugin[]): string {
  return plugins
    .map((p) => p.css)
    .filter((css): css is string => typeof css === "string" && css.length > 0)
    .join("\n\n");
}

/**
 * Collect every plugin-declared stylesheet PATH (#238), flattened in plugin
 * load order (a plugin's own files keep their declared order). These are
 * already-resolved ABSOLUTE filesystem paths — `plugins.ts`'s loader resolves
 * them before a `LoadedPlugin` exists, so this stays a pure list operation
 * with no `node:*` needed, matching {@link collectPluginCss}. The caller feeds
 * the result through the SAME asset-inline pipeline a manifest `styles:` list
 * gets (see `lib/markdown/index.ts`'s `renderChapters`), which is where the
 * files are actually read.
 */
export function collectPluginStylePaths(plugins: LoadedPlugin[]): string[] {
  return plugins.flatMap((p) => p.styles ?? []);
}

/** One extension's CSS, ready for its own cascade layer in the built document. */
export interface PluginStyleGroup {
  /** The extension's name, for the comment above its block. */
  name: string;
  /** Its cascade layer, `ext.<slug>`, unique within the book. */
  layer: string;
  /** Absolute paths of its stylesheet files, in declared order. */
  paths: string[];
  /** Its `css` string export, placed after the files. */
  css?: string;
}

/**
 * Group every plugin's CSS by plugin, in load order, and name each group's
 * cascade layer after the plugin. The renderer wraps each group in that
 * layer, so `extensions:` list order IS the cascade order whatever an
 * extension's own CSS does. Plugins with no CSS are left out.
 */
export function collectPluginStyleGroups(plugins: LoadedPlugin[]): PluginStyleGroup[] {
  const taken = new Set<string>();
  const groups: PluginStyleGroup[] = [];
  for (const p of plugins) {
    const paths = p.styles ?? [];
    const css = typeof p.css === "string" && p.css.length > 0 ? p.css : undefined;
    if (paths.length === 0 && !css) continue;
    const base = `ext.${layerSlug(p.name)}`;
    let layer = base;
    for (let n = 2; taken.has(layer); n++) layer = `${base}-${n}`;
    taken.add(layer);
    groups.push({ name: p.name, layer, paths, ...(css ? { css } : {}) });
  }
  return groups;
}

/** A cascade-layer name from a plugin name: lowercase `[a-z0-9-]`, starting with a letter. */
function layerSlug(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  return /^[a-z]/.test(slug) ? slug : `x${slug}`;
}
