# Architecture Documentation

This document describes the architecture, design decisions, and implementation details of Gutterpress.

## Table of Contents

- [Overview](#overview)
- [Design Principles](#design-principles)
- [Core Architecture](#core-architecture)
- [Build Pipeline](#build-pipeline)
- [Preview Server](#preview-server)
- [Configuration System](#configuration-system)
- [Extension System](#extension-system)
- [Key Design Decisions](#key-design-decisions)

## Overview

**Gutterpress** is a markdown-to-PDF converter for professional print layout. It uses its native Chromium print engine for PDF generation and the same engine's viewer for live preview. It is designed as a single-user local application optimized for creating print-ready documents like books, game manuals, and professional reports.

### Monorepo structure

The repo is a Bun workspace with three packages:

- **`packages/cli/`** (`gutterpress`) — the single published package: all runtime logic (markdown rendering, preview HTTP server, PDF generation, validation) under `src/`, exposed both as a library (`exports` → `dist/index.js`) and a CLI (`bin` → `dist/cli.js`). The standard build compiles `src/index.ts` + `src/api/index.ts`, the node-free `src/render.ts` and `src/markers.ts` subpaths, and `src/cli.ts` in separate invocations; their purity is enforced by `scripts/check-render-pure.mjs`, then `tsc` emits declarations. It is also distributed as a standalone compiled binary via `bun build --compile`.
- **`packages/desktop/`** (`@dimm-city/gutterpress-desktop`) — Electron + SvelteKit desktop app. Depends on `gutterpress` (workspace) and loads its library entry in the Electron main process.
- **`packages/open-design-plugin/`** (`@dimm-city/gutterpress-open-design-plugin`) — a static Open Design plugin (no JavaScript, no MCP server): the `SKILL.md` workflow contract and `open-design.json` metadata that let an agent edit an existing Gutterpress project's Markdown/CSS/manifest files in place, with the running preview as the pagination authority.

### Key Features

- **Multi-format output**: PDF, HTML, and preview bundles
- **Live preview server**: Node-compatible `node:http` + WebSocket, with
  automatic full-document swaps after source changes
- **Extensible markdown**: Plugin system for custom syntax
- **CSS Paged Media**: Full control over print layout
- **Bun-native**: Fast runtime with native TypeScript support
- **Desktop app**: Electron desktop app with toolbar UI, page navigation, and PDF export

## Design Principles

### 1. **Simplicity Over Complexity**

As a personal/single-user tool, we prioritize:
- Clear, readable code over clever abstractions
- Explicit configuration over magic
- Helpful error messages over silent failures

### 2. **Type Safety**

- Strict TypeScript configuration
- No `any` types in production code
- Comprehensive type definitions in `types.ts`
- Runtime validation for external inputs

### 3. **Performance**

- Bun runtime for fast startup and execution
- Minimal dependencies
- Efficient file operations
- Lazy loading where appropriate

### 4. **Extensibility**

- Plugin system for markdown extensions
- Manifest-driven configuration with preset defaults
- Modular architecture for easy maintenance

## Core Architecture

### Module Structure

```
packages/cli/src/
├── cli.ts                  # CLI entry point (citty framework)
├── types.ts                # Central type definitions
├── constants.ts            # Application constants
├── commands/               # CLI command implementations (thin citty wrappers)
│   ├── new.ts              # Scaffold a project from a built-in template
│   ├── build.ts            # Unified pipeline: html | pdf | pdfx
│   ├── preview.ts          # Headless preview server launcher
│   ├── publish.ts          # Push built output to distribution platforms
│   ├── validate.ts         # Print validation
│   ├── preflight.ts        # Structured CI preflight payload
│   ├── doctor.ts           # Check system tools used by Gutterpress
│   └── ext.ts              # List/add/remove/enable/disable the project's extensions
├── checks/                 # Validation check system
│   ├── types.ts            # Check interfaces
│   ├── registry.ts         # Self-registration + getChecks()
│   ├── runner.ts           # Check execution + filtering
│   ├── formatter.ts        # Text/JSON output
│   ├── tool-check.ts       # Tool availability detection
│   ├── source/             # Pre-build checks
│   ├── pdf/                # Post-build PDF checks
│   ├── asset/              # Pre-build asset checks
│   └── heuristic/          # Post-build quality checks
├── lib/                    # Core libraries
│   ├── exec.ts             # Process execution
│   ├── manifest.ts         # Manifest loading + config resolution
│   ├── extension-manager.ts # The `extensions:` list: list/add/remove/toggle/reorder
│   ├── extension-import.ts # .zip / .css / URL look import → extensions/<id>/
│   ├── presets.ts          # Presets (dtrpg, book, custom)
│   ├── pdf-parse.ts        # PDF parsing utilities
│   ├── ghostscript.ts      # PDF/X CMYK conversion
│   ├── chromium.ts         # Chromium executable resolution
│   ├── asset-inline.ts     # Inlines CSS/fonts, plans image copies from references
│   ├── output-paths.ts     # dist/<title-slug>/ + <slug>-<format> artifact naming
│   └── markdown/           # Markdown processing
│       ├── renderer.ts     # Pure markdown-it factory (createMarkdownRenderer, applyPlugins)
│       ├── index.ts        # File-reading wrapper (resolveActiveMarkdownFiles, renderChapters)
│       ├── assemble.ts     # Pure book-HTML assembly (assembleBookHtml)
│       ├── plugins.ts      # Plugin loader
│       ├── images.ts       # Records every image reference the render emits
│       └── markers.js      # Built-in @marker parser and structural CSS
├── schema/
│   └── manifest.types.ts   # GutterpressManifest + ResolvedConfig
├── preview/                # Preview server modules
│   ├── http-server.ts      # node:http + ws WebSocket dev server (static
│   │                       #   files, the inlined /api/status route, HMR)
│   ├── server-context.ts   # Server state shape
│   ├── file-watcher.ts     # File/dependency watching + full-document rebuild
│   └── lifecycle.ts        # Server startup/shutdown, orphan temp-dir cleanup
├── utils/                  # Shared utilities
│   ├── file-utils.ts       # File operations
│   └── logger.ts           # Leveled logger + command-facing log facade
└── assets/                 # Static assets
    ├── manifest.schema.json # JSON schema
    └── preview/            # Embedded native viewer and preview-interface assets
```

### Data Flow

```
User Input (CLI)
    ↓
Configuration Manager (loads manifest.yaml + resolveConfig)
    ↓
Pipeline Orchestrator (build-runner.ts — 5 steps)
    │
    ├── 1. Pre-build Validation (source + asset checks, including CSS
    │      print-safety via the `source.stylelint` check — there is no
    │      separate lint gate)
    ├── 2. Markdown → HTML Conversion (records every image reference as it renders)
    ├── 3. Asset Inlining + Copying (lib/asset-inline.ts: stylesheets read and
    │      inlined, fonts embedded as data: URIs, referenced images copied —
    │      nothing is copied that the book doesn't actually reference)
    ├── 4. HTML → PDF Build (native Chromium print engine)
    └── 5. Post-build Validation (PDF + heuristic checks)
    ↓
Output (PDF + validation report)
```

### Validation Architecture

The check system uses a **self-registering pattern**: each check module calls `registerCheck()` at import time. Barrel index files in each category directory trigger registration on import.

```
Check Registry ← registerCheck() at import time
    ↓
Tool Check (tool-check.ts)
    ├── Collect requiredTools from active checks
    ├── Filter out checks the manifest turns off
    ├── Probe system for each tool via `which`
    ├── Warn about missing tools → list affected check IDs
    └── Pass skipped check IDs to runner
    ↓
Runner (runner.ts)
    ├── Get checks from registry (filtered by category/phase/IDs)
    ├── Drop checks the manifest's `checks` map sets to off
    ├── Apply CLI --only/--skip filters
    ├── Skip checks with missing tools (from tool-check)
    ├── Execute each check → CheckResult[]
    ├── Apply severity overrides from manifest
    └── Build RunnerReport (errors/warnings/infos/passed)
    ↓
Formatter (formatter.ts)
    ├── Text format (human-readable, default)
    └── JSON format (structured, for CI)
```

**35 checks across 4 categories:**
- **Source (11)**: markdownlint + htmlhint wrappers, print-safety CSS checks
  (PostCSS), an optional CSS ownership contract check (PostCSS —
  [docs/css-ownership-contract.md](./css-ownership-contract.md)), local
  link/ref checks, layout-marker diagnostics, alt-text and heading-order
  accessibility checks, leftover sync-merge-marker detection, and unusual
  characters pasted into the markdown
- **PDF (17)**: Structure, page size, text safe margins, color spaces, fonts, ink coverage, transparency, bleed, bookmarks, etc.
- **Asset (3)**: Size and alpha of the images the book ships, and the font license check
- **Heuristic (4)**: Text density, section density, layer count, placement variance

## Build Pipeline

### 1. Configuration Resolution

**Location**: `packages/cli/src/lib/manifest.ts`

Configuration is resolved through standalone functions (not a class). Three exported functions handle manifest loading and config merging:

1. **`loadManifest(pathOrDir?)`** - Load manifest.yaml from a path or CWD
2. **`loadManifestWithPath(pathOrDir?)`** - Load manifest and return its directory
3. **`resolveConfig(cliOverrides, manifest)`** - Merge CLI > manifest > preset defaults

Precedence order (highest to lowest):

1. **CLI arguments** (highest priority)
2. **manifest.yaml** (project configuration)
3. **Preset defaults** (fallback, e.g. dtrpg)

```typescript
// resolveConfig merges CLI overrides > manifest > preset defaults
function resolveConfig(
  cliOverrides: Partial<GutterpressManifest>,
  manifest: GutterpressManifest
): ResolvedConfig {
  const presetName = cliOverrides.preset ?? manifest.preset ?? "dtrpg";
  const preset = PRESETS[presetName] ?? DTRPG_PRESET;
  return {
    title: c.title ?? m.title ?? "Document",
    styles: c.styles ?? m.styles ?? preset.styles,
    // ... each field follows the same CLI > manifest > preset pattern
  };
}
```

**Design Rationale**:
- Simple functions instead of class reduces complexity
- Clear precedence order prevents confusion
- Each field explicitly follows the same override chain

### 2. Markdown Processing

**Location**: `packages/cli/src/lib/markdown/renderer.ts`

#### Plugin Architecture

The `createMarkdownRenderer()` factory function creates a fully configured
MarkdownIt instance with Gutterpress's built-in marker plugin and attribute
support. Custom plugins from the manifest are applied at creation time via
`applyPlugins()`, also from `packages/cli/src/lib/markdown/renderer.ts`:

```typescript
// Creates a new MarkdownIt instance with all built-in plugins
function createMarkdownRenderer(customPlugins?: LoadedPlugin[]): MarkdownIt {
  const md = new MarkdownIt({ html: true, linkify: true, typographer: true });
  md.use(gpTypography); // ---, -- and ... only (typography.ts); replaces markdown-it's `replacements`

  md.use(markdownItAttrs);
  md.use(markdownItFootnote);
  md.use(markdownItDeflist);
  md.use(markdownItSourceMap);
  md.use(gutterpressMarkers); // Local markers.js plugin: @chapter, @spread, @page, @section, @continue, @end-section, @page-break, @column-break

  // markdown-it-container removed 2026-05-17; @-marker family is canonical.

  // Apply custom plugins from manifest
  if (customPlugins && customPlugins.length > 0) {
    applyPlugins(md, customPlugins);
  }

  return md;
}
```

**Design Rationale**:
- Factory function creates fresh instance per render call
- Gutterpress's built-in `markers.js` registered early as the primary layout plugin (`@chapter`, `@spread`, `@page`, `@section`, `@continue`, `@end-section`, `@page-break`, `@column-break`)
- Plugin loading (`plugins.ts`) is separate from renderer creation (`renderer.ts`)

#### CSS Cascade

All CSS ships as ONE inlined `<style data-project-css>` block in `book.html` —
never a `<link>` — in a fixed cascade order (`markdown/assemble.ts`):

1. **Marker primitives** — `MARKER_CSS`, exported by `markers.js`
   (page/section/spread mechanics). Always present.
2. **Core utilities** — `GUTTERPRESS_CSS`, exported by
   `gutterpress-css.ts` (`gp-*` image, positioning, and column vocabulary).
3. **Extension CSS** - each `extensions:` entry's stylesheets, in list order:
   a look's or component library's declared `styles` (from its
   `package.json`'s `gutterpress` block), or a plugin module's `styles` files
   (paths relative to the module) followed by its `css` string export. All
   are resolved at load time and inlined through the same
   `lib/asset-inline.ts` pass as project CSS, and each entry's CSS is
   wrapped in its own cascade layer (`@layer ext.<name>`, declared in list
   order after core's), so a later entry's CSS wins ties whatever the
   extension's own CSS does, and every extension beats core.
4. **Project CSS** - the manifest's `styles:` list, resolved and inlined
   (so project rules win at equal specificity, over every extension) by
   `lib/asset-inline.ts`: each
   file is *read*, not linked — local `@import`s are followed and inlined in
   place, and every CSS `url()` resolves relative to the stylesheet that
   references it. Fonts become `data:` URIs; small images inline; images too
   large to inline **and** outside the project are content-addressed under
   `assets/`. Because a stylesheet's own location no longer affects the
   output, a `styles:` entry can point anywhere — a project stylesheet, or a
   shared design system in a sibling directory
   (`../design-guide/styles/guide.css`) — with no copying and no destination
   indirection. An `extensions:` path entry (`./extensions/<id>`,
   `../../shared/house-style`) is read the same way.
5. **Page geometry** — `@page { size }` from the manifest's `page` block,
   with `@page`, `@page :left` and `@page :right` margins when it sets
   `page.margin`; unlayered and LAST, so the manifest wins by the cascade: a
   `size` in an extension's or the project's CSS is overridden (the
   print-safety check reports it), and so is an `@page` margin once the
   manifest has margins (`pageGeometryCss`). Left out of the manifest,
   margins stay the stylesheets', else the engine's 1in.

**Design Rationale**:
- Self-contained HTML output (no external dependencies, no `<link>` that can 404)
- Predictable cascade order: layout, then extensions in list order, then the author's own styles
- A missing stylesheet or font is a build error naming the file, instead of a
  silent 404 during pagination that would ship an unstyled artifact

### 3. HTML-to-PDF Build

**Location**: `packages/cli/src/lib/engine.ts` (`buildNativePdf`) and
`packages/cli/src/engine/compiler/build.ts` (`build`).

`runBuild` (`build-runner.ts`) owns the browser: it starts `launchChromium()`
(`engine/shared/cdp.ts`) un-awaited while the quality gates run, awaits it
before rendering, hands it to `buildNativePdf`, and closes it in a `finally`.
The desktop injects `createElectronEngineBrowser` in the launcher's place — an
engine browser backed by Electron's own Chromium — and the same lifecycle
applies. The compiler reads the author's CSS, pins the viewport and print
media to the resolved sheet, synthesizes the CSS Paged Media features Chromium
does not provide directly, prints to a fixpoint when generated page references
require it, runs computed-DOM print-quality audits, and postprocesses the final
bytes.

```typescript
const browser = await (opts.engineBrowser ?? launchChromium)();
try {
  const result = await build({ input: htmlFile, browser, title, author });
  await writeFile(outPdf, result.bytes);
  return result.diagnostics;
} finally {
  await browser.close();
}
```

**Optional PDF/X conversion**: When `--format pdfx` is specified, the build command runs Ghostscript (`packages/cli/src/lib/ghostscript.ts`) to convert the Chromium PDF to CMYK PDF/X-1a or PDF/X-3, with optional annotation stripping for compliance.

**Design Rationale**:
- An injectable engine `Browser` lets the CLI and packaged Electron desktop
  share one compiler while using an external Chromium or Electron's own
  Chromium respectively
- One Chrome launcher: `engine/shared/cdp.ts`'s `launchChromium()` spawns the
  system Chromium (resolved by `lib/chromium.ts`, overridable with
  `CHROMIUM_PATH`), enforces the engine's milestone floor, and drives it over
  raw CDP (`printToPDF`). The CLI build, the parity gate and the engine tests
  all launch through it, so they test the browser the product ships with; there
  is no browser-driver dependency (puppeteer-core was removed in 0.11.10)
- Ghostscript post-processing handles CMYK conversion separately from rendering

## Preview Server

### Node-compatible HTTP + WebSocket

**Location**: `packages/cli/src/preview/http-server.ts`

Preview mode runs a single `node:http` server (plus a `ws` `WebSocketServer`)
that handles static files, the one `/api/status` route, and a
`/__gutterpress-hmr` WebSocket. Every change — a one-word Markdown edit or a
stylesheet rewrite — is one `full-reload` notification; the preview shell
double-buffers the complete regenerated book and swaps it in, so pagination
never depends on per-source isolation wrappers. It does
**not** use `Bun.serve`: the lib runtime must stay Node-compatible so the
Electron desktop can run it in-process on Electron's bundled Node (see
`docs/architecture-rules.md`, Monorepo layout section, and §1). There is no toolbar, page
navigation, or folder picker — those live in the Electron desktop
(`packages/desktop`).

```
User Browser / Electron Desktop → http://127.0.0.1:{port}
    ↓
http.createServer (packages/cli/src/preview/http-server.ts) + ws WebSocketServer
    ├─→ /__gutterpress-hmr  WebSocket upgrade → broadcastReload()
    │    (subscribers receive {type:"full-reload"}, which replaces the
    │     complete generated book)
    ├─→ GET /api/status  inlined handler — reports hasInput + currentPath
    │    (the only API route; a separate route-table module was removed as
    │    unneeded scaffolding for one hard-coded endpoint)
    ├─→ /engine/*, /preview/scripts/*, /favicon.ico
    │                    the process-wide embedded-assets dir, with a
    │                    version ETag (the native viewer bundle is never
    │                    copied per project)
    ├─→ assets/<hash>.*  the inliner's CSS asset plan (state.cssAssets) —
    │                    an exact URL→source map for images too large to
    │                    embed that live OUTSIDE the book (art referenced
    │                    from a repo-root shared stylesheet). Served from
    │                    their real location; nothing is copied.
    └─→ /*               SERVE-IN-PLACE:
         · /book.html (and "/")  → state.tempDir, the ONE generated file
         · everything else       → state.currentInputPath, the REAL project
                                   directory
         HTML responses get a tiny inline HMR client injected before </body>.
         `..` traversal returns 404 (resolveStaticPath), and so does any
         dot-segment request — `/.env`, `/.git/config`, their percent-encoded
         spellings, and `%5C`-separated ones, which `path.resolve` honors on
         Windows (hasDotSegment, lib/static-serve.ts).
```

Serving the project in place — instead of copying the whole tree into `tempDir`
at startup — is what makes preview asset resolution identical to the build's BY
CONSTRUCTION: both read straight off the same real project tree, so a reference
that works in one works in the other. The temp dir holds only generated output.
The dotfile guard is load-bearing precisely because of that: the old whole-tree
copy leaked a project's `.env` into a throwaway directory nobody could name,
while this reads the real thing.

**Design Rationale**:
- The previous Vite-based dev server was the wrong shape: Gutterpress doesn't
  bundle anything at preview time, it serves a pre-rendered `book.html`. Vite's
  CSS-as-JS-module pipeline and module-graph HMR were actively bypassed by
  custom plugins.
- `node:http` + `ws` provides static serving, WebSockets, and request routing
  natively — exactly the surface Gutterpress needs, with no native bindings to
  extract under `bun build --compile`, **and** it runs unmodified under
  Electron's bundled Node (the reason it replaced an earlier `Bun.serve`
  implementation — `Bun.serve` is not available outside the Bun runtime).
- See the "No bundlers at runtime" rule in `docs/architecture-rules.md` §1 for the full rationale
  and links to the upstream Bun issues that motivated the change.

### File Watching

**Location**: `packages/cli/src/preview/file-watcher.ts`

Uses **Chokidar**, in TWO instances:

1. **The book root** (`state.currentInputPath`), recursively. Its `ignored`
   matcher is `isIgnoredWatchPath`, which applies the dotfile rule only to the
   path RELATIVE to the watch root. Chokidar tests matchers against the
   fully-qualified absolute path, so the older `ignored: /(^|[\/\\])\../` also
   matched every dot-prefixed ANCESTOR — a project under `~/.local/share/...`
   had every event rejected, silently disabling the watcher with no error.
2. **Declared external dependencies**, watched PER FILE (never per directory, so
   the set stays exact and cannot pull in a large sibling tree). This is what a
   multi-book repo needs: a book's `styles:` entry may point at
   `../../shared/styles/components.css`, and an `extensions:` entry at
   `../../shared/plugins/components.js`.

The external set is the stylesheets' full DEPENDENCY CLOSURE, not just the
declared entries: `collectStyleDependencies` follows every active stylesheet's
`@import` chain and each local `url()` it references, over ALL active
stylesheets (a book-local sheet can reference a shared font just as easily), and
only the results that land outside the book are added. A shared theme's
`url("../../fonts/Publisher.woff2")` is a file a design tool can replace without
touching one line of CSS; watching only `theme.css` would leave the preview stale
after that swap with nothing downstream to correct it. Targets that do not exist
yet are watched via their nearest existing ancestor, so declaring a file before
creating it recovers on creation instead of requiring a restart.

**Rebuild path**: every burst — including a CSS-only one — re-renders
`book.html`, because CSS is INLINED into it at render time, so skipping the
re-render would serve stale styles until some later markdown edit. The manifest
is reloaded first and the external subscriptions are re-synced BEFORE rendering,
so a newly declared shared file that does not exist yet is already being watched
when its creation fixes the render. Nothing is copied anywhere: the project is
served in place and stylesheets are inlined, so an external dependency needs
watching, not staging.

**Features**:
- Debounced rebuilds (configurable via `DEBOUNCE.FILE_WATCH` constant),
  coalescing a multi-file rewrite into one full-document rebuild
- Prevents overlapping builds via `isRebuilding`; changes that arrive DURING a
  rebuild stay pending and re-arm the timer rather than being orphaned
- Watches the book recursively plus each declared external dependency's closure

**Design Rationale**:
- Chokidar handles platform differences
- Debouncing prevents excessive rebuilds
- Stability threshold waits for file writes to complete
- Two watchers, not one: watching a missing external target's nearest existing
  ancestor must never unwatch or duplicate the book root

### Client Connection Tracking

**Location**: `packages/cli/src/preview/http-server.ts`, `packages/cli/src/preview/lifecycle.ts`

The WebSocket server keeps a `Set<WebSocket>` of connected HMR clients purely
to broadcast reload messages and `terminate()` them on shutdown — there is no
idle-timeout auto-shutdown. Instead, `lifecycle.ts` writes the process PID to
`<tempDir>/.gutterpress.pid` on startup and, on the *next* preview startup, walks
the shared temp-dir base and removes any leftover dir whose recorded PID is no
longer alive — cleanup for orphaned temp dirs left by a previous run that
didn't shut down cleanly (crash, SIGKILL, terminal hangup), not a live
connection-count timer.

**Design Rationale**:
- Orphan-dir cleanup runs at the next startup rather than a background timer —
  simpler, and it can't shut down a preview that's still in active use
- A PID liveness check avoids deleting a temp dir a still-running instance owns
- Graceful shutdown has its own per-step timeout so a wedged watcher/server
  close can't block process exit indefinitely

## Configuration System

### manifest.yaml Structure

```yaml
# Metadata
title: My Book Title
authors:
  - Author Name

# Styles (processed in order)
styles:
  - css/print.css
  - css/custom.css

# Chapters (optional)
chapters:                   # If specified, only these files are included, in order
  - intro.md
  - chapter-01.md
  - chapter-02.md

# No `output:` block — every build writes to `<manifestDir>/dist/<title-slug>/`,
# and artifacts are named `<title-slug>-<format>.<ext>` (lib/output-paths.ts).
# `--out <path>` overrides this per invocation. There is also no assets
# list: CSS is read and inlined (fonts embedded as data: URIs), and images are
# copied because the book's own markdown/CSS references them, not because a
# directory was declared (lib/asset-inline.ts).

# Page dimensions
page:
  width: 621
  height: 810

# PDF/X settings
pdfx:
  flavor: x1a
  icc: profiles/color-profile.icc
  stripAnnotations: true

# Check levels: off | on | info | warn | error. Thresholds come from the
# preset and the publish target (lib/presets.ts, lib/targets.ts); a book
# overrides one as an option of its check (lib/check-options.ts).
checks:
  pdf.structure.qpdf: off
  pdf.print.transparency: on
  pdf.print.ink-coverage: { maxTac: 300 }
```

See the [`with-validation` example](../examples/with-validation/README.md) for a
worked validation configuration.

### Validation

**Location**: `packages/cli/src/lib/manifest.ts`

Manifest loading uses `loadManifest()` and `loadManifestWithPath()` which parse YAML and return typed objects. Configuration merging in `resolveConfig()` applies the CLI > manifest > preset cascade for every field, with the preset providing safe defaults for any unspecified values:

```typescript
// loadManifest searches for manifest.yaml/manifest.yml
export async function loadManifest(pathOrDir?: string): Promise<GutterpressManifest> {
  // Checks path candidates: exact path, then manifest.yaml, then manifest.yml
  // Returns empty object if no manifest found
}

// resolveConfig fills configured/defaulted fields via the cascade; styles stays optional
export function resolveConfig(
  cliOverrides: Partial<GutterpressManifest>,
  manifest: GutterpressManifest
): ResolvedConfig {
  const preset = PRESETS[presetName] ?? DTRPG_PRESET;
  return {
    title: c.title ?? m.title ?? "Document",
    // ... each field follows CLI > manifest > preset
  };
}
```

**Design Rationale**:
- YAML syntax is checked while parsing; TypeScript describes the internal shape
  but does not validate user data at runtime. `resolveConfig()` applies presets,
  defaults, and explicit field checks. The bundled JSON schema supports editors
  and tooling rather than acting as blanket runtime enforcement.
- Preset defaults fill the required resolved fields even with empty manifests;
  `styles` deliberately remains optional so active-style discovery can choose it
- Preview static-file serving performs its own path containment check (`resolveStaticPath` in `packages/cli/src/lib/static-serve.ts`, used by `packages/cli/src/preview/http-server.ts`)

## Extension System

### The `extensions:` list

**Location**: `packages/cli/src/lib/extension-specifier.ts` (specifier
parsing), `packages/cli/src/lib/extension-manager.ts` (list / add / remove /
enable / reorder, built-in look copy), `packages/cli/src/lib/extension-import.ts`
(`.zip` / `.css` / URL import), `packages/cli/src/lib/markdown/plugins.ts`
(the loader).

Everything a book loads beyond core — markdown-it plugins, looks
(stylesheets), component libraries — is one entry in the manifest's
`extensions:` list (#265). An entry is a bare specifier whose FORM says what
it is; there is no `path:`/`name:` wrapper and no `priority`:

1. a **bundled** name (`BUNDLED_EXTENSIONS`: the markdown features
   `markdown-it-mark`, `-sub`, `-sup`, `-abbr`, `gutterpress-gfm-alerts`,
   `gutterpress-math`, and the looks `clean-book`, `zine`, `technical-doc`,
   `academic`) resolves to the copy compiled into Gutterpress — no install,
   no network; bundled names shadow npm and cannot be pinned;
2. `./x`, `../x`, `/x` or a Windows drive path is a **path** relative to the
   manifest — a folder with a `package.json` or a bare `.js` plugin file —
   referenced in place, never copied;
3. anything else is an **npm** specifier; `name@version` pins it, and
   `gutterpress ext add` writes the pin.

```yaml
# manifest.yaml
extensions:
  - clean-book                         # a built-in look, bundled
  - ./plugins/my-custom-plugin.js      # a bare plugin file, referenced in place
  - markdown-it-footnote@4.0.0         # npm, pinned by `ext add`
  - use: markdown-it-anchor@9.2.0      # object form: only when an entry needs more
    options:
      level: 2
    enabled: true
```

`resolveConfig` (`lib/manifest.ts`) normalizes each entry to a
`ResolvedExtensionConfig` (`use` as written, plus `path` or `name`/`version`,
`export`, `options`), drops `enabled: false` entries, and keeps the list in
manifest order — nothing re-sorts it. That order is both the markdown
registration order (`applyPlugins` calls `md.use` in sequence, so a later
entry's rules see earlier entries' tokens) and the cascade order (extension
CSS is inlined in the same order, before the project's `styles:`). A manifest
still carrying `plugins:` (or `priority`, `path:`/`name:`) fails with a
`UsageError` that prints its entries rewritten as `extensions:`; `engine:` /
`engineStyles:` (#266) fail naming their replacement.

```typescript
// Plugin loading from packages/cli/src/lib/markdown/plugins.ts
export async function loadPlugins(
  configs: ResolvedExtensionConfig[],
  baseDir: string,
  onError?: (pluginRef: string, error: Error) => void  // live preview only: degrade-and-report
): Promise<LoadedPlugin[]>

export function applyPlugins(md: MarkdownIt, plugins: LoadedPlugin[]): void {
  for (const { name, plugin, options } of plugins) {
    md.use(plugin, options);
  }
}
```

### Plugin Interface

A plugin is a function that receives a MarkdownIt instance and optional options. Plugins can also export `metadata` and `css`:

```typescript
// Example custom plugin (ESM default export)
export default function myPlugin(
  md: MarkdownIt,
  options?: Record<string, unknown>
): void {
  md.inline.ruler.push('my_rule', myRuleFunction);
}

// Optional metadata and CSS exports
export const metadata = { name: 'my-plugin', version: '1.0.0' };
export const css = '.my-plugin-class { color: red; }';
// Or, for anything beyond a one-liner, files relative to this module —
// asset-inlined and lintable like project CSS (a missing file fails the load):
export const styles = ['./styles/my-plugin.css'];
```

### Extension folders

A path entry that names a FOLDER is loaded through its `package.json`
(`lib/extension-manifest.ts`): npm's own `name`, `description`, `author`,
`keywords` and `main` (the markdown-it entry, loaded through the exact same
plain-markdown-it contract as a bare file), plus a `gutterpress` block —
`styles` (ordered sheets), `preview`, `snippets`, `components`,
and `markdown` for the one case `main` cannot express. A package maintainer
writes no second manifest, so a plain markdown-it plugin package is a valid
extension unchanged, and "look" and "plugin" are just what a package happens
to declare. The removed `gutterpress.json`/`theme.json` are not read: a folder
still carrying one fails to load with the package.json shape spelled out.
A built-in look is a bundled extension: its stylesheet is compiled into
Gutterpress and loads like a plugin's own CSS, so `clean-book` in
`extensions:` installs and copies nothing. The book styles over it from its
own `styles:` sheets, which load after every extension.
`.zip` / `.css` / URL imports land a copy in `extensions/<id>/`, listed as
`./extensions/<id>`; so does an editable copy of a built-in look, made only
when asked (`addBuiltInStyleSet`: `ext add <look> --look`, Book setup's "Make
an editable copy"), which then loads as the path extension it is.

### Plugin Resolution

The specifier's form picks the branch:

1. **Bundled** names → `BUILTIN_OPTIONAL_PLUGINS` (`markdown/renderer.ts`),
   before any other lookup
2. **Paths** → the file or folder, relative to the manifest
3. **npm** → the project-local vendored copy
   (`extensions/npm/<name>/<version>/`, selected by the pinned `name@version`; the
   copy is gitignored, and every build/export, check run and `preview` and the
   desktop's book open download a missing one first — `extension-restore.ts`, never the
   loader); an unpinned name
   falls back to the project's `node_modules`, then to Gutterpress's own
   dependencies (legacy manifests only — `ext list` flags it as "Not pinned")
4. **Fail fast** — anything else identifies the manifest entry and points to
   `gutterpress ext add`

The loader does **not** install or access the network. Installation is an
explicit shared-lib action — `addExtension` (`lib/extension-manager.ts`),
called by the desktop's routes and by `gutterpress ext add`. Registry metadata
is resolved to an exact root and dependency graph, each tarball's integrity is
verified against the registry's SRI hash, and a bounded nested `node_modules`
tree is safely vendored (no package scripts, no bundled `node_modules`, no
links or path traversal) before the pinned specifier `name@<exact version>` is
written to the manifest (the vendor tree is rolled back if the load-test
fails). The vendored tree is an ordinary npm layout and nothing more: the
loader resolves the package entry from its own `package.json` and `import()`s
it, and Node's own module resolution serves the package's imports and requires
from the nested `node_modules`. Nothing is recorded about the tree and nothing
re-verifies it on load; a vendored folder that is present but incomplete is an
error pointing at reinstall, never a silent fall-through. (The earlier
receipt/snapshot/import-rewriting scheme was removed in 0.11.10 as
disproportionate for a local authoring tool.)

Plugin modules normally expose a default function. An entry's `export`
selects a named function when a package exposes several plugin variants
instead.

**Design Rationale**:
- One manifest list keeps configuration explicit; the specifier's form encodes its source, so no wrapper keys
- Exact versions and complete project-local dependency trees make installs reproducible
- List order is load order and cascade order — reordering is the only ordering control
- Fail-fast on missing extensions surfaces misconfiguration immediately rather than silently skipping
- Extension stylesheets (`styles` in metadata; `styles`/`css` module exports) let a plugin or look inject styles into rendered output, always below the author's own `styles:`

See [User Guide: Chapter 5 — Plugins](../examples/gutterpress-user-guide/05-plugins.md) for the full authoring guide.

## Key Design Decisions

### 1. Why Bun?

**Chosen over**: Node.js, Deno

**Reasons**:
- Native TypeScript support (no build step needed)
- Faster startup and execution
- Built-in test runner
- Modern APIs (fetch, WebSocket)
- Better DX for single-user tools

### 2. Why raw CDP + the system Chromium for PDF?

**Chosen over**: Prince XML, Playwright, puppeteer-core

**Reasons**:
- Open-source and cross-platform (macOS, Linux, Windows)
- Chromium supplies native paged layout and PDF printing; the Gutterpress
  engine synthesizes the CSS Paged Media features Chromium does not implement
- No browser driver to download or bundle: the engine resolves a system (or
  Electron-bundled) Chromium itself and talks to it over `ws` — the whole
  browser surface is one ~500-line file
- Direct page rendering eliminates subprocess overhead
- Direct raw-CDP `printToPDF` generation
- Better TypeScript support
- One native engine shared by CLI export, desktop export, and browser preview

### 3. Why node:http + ws for Preview (not Vite, not Bun.serve)?

**Chosen over**: Vite, webpack-dev-server, `Bun.serve`.

**Reasons**:
- Gutterpress does not bundle code at preview time — it serves rendered HTML
  and swaps the complete regenerated document after an update notification.
  A bundler-based dev server is the wrong tool.
- `node:http` + the `ws` package provides everything needed (static files,
  WebSocket pub/sub, request routing) without the transitive native bindings
  (rollup, lightningcss, fsevents) that break under `bun build --compile`.
- Unlike `Bun.serve` (an earlier implementation), `node:http` + `ws` also runs
  unmodified under Electron's bundled Node, so the same preview server module
  works both in the compiled CLI binary (under Bun) and in-process inside the
  packaged desktop (under Node) — see `packages/cli/src/preview/http-server.ts`.
- The previous Vite setup required two custom plugins solely to *bypass*
  Vite's CSS pipeline and module graph, plus a compile-time regex plugin to
  rewrite `package.json` reads in `node_modules/vite`. Removing Vite
  removed both layers of workarounds.
- See the "No bundlers at runtime" rule in `docs/architecture-rules.md` §1.

### 4. Why Electron + SvelteKit for the Desktop App?

**Chosen over**: extending the CLI preview server with a toolbar

**Reasons**:
- Non-technical users need a native-feeling app with folder picker, page
  navigation, and PDF export — not a browser tab.
- SvelteKit is built with the desktop package's `adapter-electron.js`, which
  writes the SvelteKit server unbundled to `build/server/`. Electron main
  constructs that server and answers the window's `app://` requests with
  `Server.respond()` in-process — no HTTP server or proxy. Host capabilities are
  exposed as `src/routes/api/**/+server.ts` routes the renderer calls with
  `fetch("/api/…")`; a narrow `ipcMain`/preload bridge is reserved for push
  streams and calls that must drive a live `BrowserWindow` (see `docs/architecture-rules.md`
  §8).
- The lib (`gutterpress`) is Node.js-compatible at runtime
  (`node:http` + `ws` instead of `Bun.serve`, `node:fs` instead of
  `Bun.file`). Electron's bundled Node runs it directly via a dynamic
  `import()` from main.js — no subprocess required.
- Vite/Rollup in the desktop app is intentional (web app build) and does not
  conflict with the no-bundlers-at-runtime rule, which applies only to
  `packages/cli/src/`.

### 5. Why Direct Build Pipeline (Not Strategy Pattern)?

**Chosen over**: Strategy pattern with separate format classes

**Reasons**:
- PDF is the primary (and effectively only) build output
- HTML output is just `gutterpress build --format html` (the standalone `convert` command was removed), not a separate strategy
- Preview is handled by a separate server, not the build command
- Simple linear flow is easier to understand and debug

### 6. Why Factory Function for Markdown Renderer?

**Chosen over**: Global singleton with enable/disable

**Reasons**:
- Fresh instance per render avoids state leakage
- Custom plugins applied at creation time via manifest config
- Built-in markers and attributes always registered in predictable order
- Factory pattern allows different plugin sets per render

### 7. Why Custom Error Classes?

**Chosen over**: Generic Error

**Reasons**:
- Type-safe error handling
- Semantic error types
- Better error messages
- Easier debugging

## Security Considerations

### Path Validation

Static-file serving paths are confined to their root directory by shared
guards in `packages/cli/src/lib/static-serve.ts`, which return `null` (turned
into a 403/404 by the caller) rather than throwing:

```typescript
export function resolveWithinRoot(relPath: string, root: string): string | null {
  const resolvedRoot = path.resolve(root);
  const candidate = path.resolve(
    resolvedRoot,
    "." + (relPath.startsWith("/") ? relPath : "/" + relPath)
  );
  if (candidate !== resolvedRoot && !candidate.startsWith(resolvedRoot + path.sep)) {
    return null;
  }
  return candidate;
}
```

`resolveStaticPath` decodes a URL pathname and delegates to
`resolveWithinRoot`; the preview server (`preview/http-server.ts`) uses both to
confine author asset requests to the selected project.

### Input Sanitization

- File paths normalized and validated
- Manifest fields type-checked
- CLI arguments validated
- No eval() or dynamic code execution

## Performance Considerations

### Build Performance

- **Asset Bundling**: CSS inlined at build time (no runtime resolution)
- **File Operations**: Bun's native APIs are faster than Node.js
- **Lazy Loading**: Modules loaded only when needed

### Preview Performance

- **Debouncing**: File changes debounced (100ms) to prevent excessive rebuilds
- **Full-document swap over WebSocket**: every update — a single Markdown edit
  or a wider CSS/manifest/multi-file/structural change — republishes the
  complete regenerated book; incremental per-chapter splicing was tried and
  removed (2026-08-08 review) because a full swap measured faster end-to-end
- **Orphan cleanup**: leftover preview temp dirs from a run that didn't shut
  down cleanly are removed on the next startup via a PID-liveness check, not
  an idle-connection timer

## Testing Strategy

### Unit Tests

- Located alongside source files
- Test individual functions/classes
- Fast, isolated, deterministic

### Integration Tests

- Located in `packages/cli/tests/integration/`
- Test complete workflows
- Use real files and temp directories

### Test Coverage Goals

- **Critical paths**: 100% (build, config, validation)
- **Overall**: 80%+
- **Edge cases**: Explicit tests for error conditions

---

**Last Updated**: 2026-08-26
**Version**: 0.10.10 (packages/cli + packages/desktop)
