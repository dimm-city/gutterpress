/**
 * Electron-native `Browser`/`Session` for native PDF export.
 *
 * The native engine (`packages/cli/src/engine/`) is driven over the `Browser`/
 * `Session` interfaces in `engine/shared/cdp.ts` — a raw-CDP client written
 * against an EXTERNAL Chromium (spawned or attached via `Target.createTarget`
 * / `Page.printToPDF` over a WebSocket). That surface cannot be satisfied by
 * attaching Electron's own devtools protocol to a live page session: measured
 * 2026-08-08, `Target.createTarget` returns "Not supported" (-32000) and
 * `Page.printToPDF` "wasn't found" (-32601) on an attached Electron CDP
 * session — Electron's CDP target hierarchy doesn't expose the tab-creation /
 * page-print surface the engine's client assumes. So this module does NOT
 * connect over CDP at all; it implements the SAME `Browser`/`Session`
 * contract directly against Electron's own APIs:
 *
 *   - `newPage()` / navigate      -> a hidden `BrowserWindow` + `loadURL`
 *   - `evaluate()`                -> `webContents.executeJavaScript`
 *     (Electron awaits a returned Promise itself, same as CDP's
 *     `awaitPromise: true`)
 *   - `send()` (Emulation domain) -> `webContents.debugger.sendCommand` —
 *     Electron's debugger IS usable for arbitrary CDP *domain* commands
 *     against ITS OWN attached page (`Emulation.setDeviceMetricsOverride`,
 *     `Emulation.setEmulatedMedia`); it's specifically the Target/Page.print
 *     surface on a foreign-attached session that fails, not CDP in general.
 *   - `printToPDF()`              -> `webContents.printToPDF` (returns a
 *     `Buffer`; the CDP client's `transferMode` streaming option is dropped —
 *     it exists only to work around one message carrying the whole PDF as
 *     base64 over a WebSocket, which does not apply here: printToPDF returns
 *     an in-process Buffer directly, no serialization round-trip at all)
 *   - `close()`                   -> `win.destroy()`
 *
 * Proven against a scratch app (2026-08-08): `webContents.printToPDF({
 * preferCSSPageSize, printBackground, generateTaggedPDF,
 * generateDocumentOutline })` produced a correct 4-page tagged PDF whose named
 * destinations survived (`{ch1:1, ch2:2, ch3:3}`) — the exact page-map
 * mechanism Tier 3 cross-references and the native-parity gate depend on.
 *
 * ONE Browser per build: `build-runner.ts`'s `runBuild` calls
 * `createElectronEngineBrowser()` in place of its own Chromium launcher
 * (`engine/shared/cdp.ts`'s `launchChromium`), uses the result for exactly
 * that build, and closes it in a `finally`, so this module's windows never
 * leak. Like the launcher, this factory enforces the engine's milestone floor
 * at construction (`assertMilestone`) — every `Browser` producer does, so the
 * consumer never has to. Main process only; the SPA must stay PWA-clean
 * (CLAUDE.md §8) — nothing here is reachable from `packages/desktop/src/`.
 *
 * RESIDUAL RISK — font rendering — MEASURED, not left open: the CDP path
 * (`engine/shared/cdp.ts`'s `launchChromium`) launches its external Chromium
 * with `--font-render-hinting=none` and `--disable-gpu`; a `BrowserWindow`
 * gets neither by default. Measured 2026-08-09 with a scratch Electron app
 * (Electron 42.1.0 / Chromium 148, what the app shipped then): printing identical
 * serif-heavy HTML to PDF with those two switches set via
 * `app.commandLine.appendSwitch` before `app.whenReady()`, vs. not set at
 * all, produced PDFs whose ONLY byte difference was the `/CreationDate` /
 * `/ModDate` timestamp — rendering both to PNG at 150dpi (`pdftoppm`) gave
 * byte-identical raster output. So in this environment the switches make no
 * observable difference, and they are deliberately NOT set here: `disable-gpu`
 * is an app-wide Chromium flag (it cannot be scoped to one hidden export
 * window) and would also affect the visible UI's compositing for every other
 * window, which is a real cost with no measured export-quality benefit to
 * justify it. If a future report shows font-rendering divergence in exported
 * PDFs on a real GPU-backed desktop (this measurement ran on a headless/
 * software-rendered container), re-run this comparison there before adding
 * the switches — don't assume the container result generalizes to every host.
 */
import { BrowserWindow } from "electron";
import { DEFAULT_PRINT_OPTS, RENDERER_CRASHED, readyProbeExpr, assertMilestone } from "gutterpress";
import type { EngineBrowser, EngineSession } from "gutterpress";

function milestoneFromChromeVersion(v: string): number {
  return Number(/^(\d+)/.exec(v)?.[1] ?? 0);
}

class ElectronEngineSession implements EngineSession {
  private closed = false;

  /**
   * `gone` rejects when this window's renderer process dies. A pending
   * `executeJavaScript` is never answered when that happens, so every call
   * below races against it: a crash fails the export with a sentence instead
   * of leaving "Preparing PDF…" up forever. `printToPDF` and `loadURL` do
   * reject on their own, but with a bare "Printing failed" or ERR_FAILED, and
   * (for a load) possibly before or without `render-process-gone`: a call
   * that fails is given a moment for the crash to show, and a renderer found
   * dead then is reported as the crash.
   *
   * Only a dead renderer fails the call. `unresponsive` is deliberately NOT
   * treated as failure: a renderer paginating a big book on a slow machine is
   * busy, not broken, and Chromium flags it unresponsive after a few seconds
   * of work. A renderer that really hangs is ended by Cancel, which aborts
   * the build and closes this window.
   */
  constructor(private win: BrowserWindow, private gone: Promise<never>) {}

  private async guard<T>(work: Promise<T>): Promise<T> {
    try {
      return await Promise.race([work, this.gone]);
    } catch (e) {
      await Promise.race([this.gone, new Promise((r) => setTimeout(r, 100))]);
      // Cancel may already have destroyed the window.
      if (!this.win.isDestroyed() && this.wc.isCrashed()) throw new Error(RENDERER_CRASHED);
      throw e;
    }
  }

  private get wc() {
    return this.win.webContents;
  }

  send<T = any>(method: string, params: object = {}): Promise<T> {
    return this.guard(this.wc.debugger.sendCommand(method, params) as Promise<T>);
  }

  on(event: string, fn: (params: any) => void): () => void {
    const handler = (_e: unknown, method: string, params: any) => {
      if (method === event) fn(params);
    };
    this.wc.debugger.on("message", handler);
    return () => this.wc.debugger.removeListener("message", handler);
  }

  async evaluate<T = any>(expression: string): Promise<T> {
    return (await this.guard(this.wc.executeJavaScript(expression))) as T;
  }

  /** Reuses the already-attached debugger — same CDP call cdp.ts's own
   * setContent makes, so behaviour matches the external-Chromium path
   * exactly. Not on the native engine's real build path (which only ever
   * calls `navigate`), kept for interface parity. */
  async setContent(html: string, _baseUrl = "http://gutterpress.spike/"): Promise<void> {
    const { frameTree } = await this.send<any>("Page.getFrameTree");
    await this.send("Page.setDocumentContent", { frameId: frameTree.frame.id, html });
  }

  async navigate(url: string): Promise<void> {
    await this.guard(this.win.loadURL(url));
  }

  async waitForReady(timeoutMs = 15_000): Promise<boolean> {
    return this.evaluate<boolean>(readyProbeExpr(timeoutMs));
  }

  async printToPDF(opts: Record<string, unknown> = {}): Promise<Uint8Array> {
    // `transferMode` is cdp.ts's CDP-streaming knob (see this file's header
    // doc) — meaningless against `webContents.printToPDF`, which returns an
    // in-process Buffer with no serialization step to stream around.
    const { transferMode: _drop, ...rest } = opts;
    const buf = await this.guard(this.wc.printToPDF({ ...DEFAULT_PRINT_OPTS, ...rest }));
    return new Uint8Array(buf);
  }

  /**
   * Mirrors `cdp.ts`'s `Target.closeTarget` — really closes THIS page, not
   * just the debugger connection to it, since (per this module's `newPage()`
   * doc comment) every session owns its own window, not a shared one.
   */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    try {
      this.wc.debugger.detach();
    } catch {
      /* already detached, or the window is already gone */
    }
    if (!this.win.isDestroyed()) this.win.destroy();
  }
}

/**
 * Build a fresh Electron-native engine `Browser`, scoped to one build.
 *
 * `newPage()` creates a NEW hidden `BrowserWindow` on every call, mirroring
 * `cdp.ts`'s own `Browser.newPage()` (which creates a new CDP target every
 * time) — NOT a single memoized window. Measured why this matters
 * (2026-08-09): the compiler's §10 predict-then-verify pass
 * (`compiler/build.ts`'s `predictPageMap`) calls `browser.newPage()` a
 * SECOND time while the FIRST page (the one about to print) is still open,
 * specifically so the prediction runs "on a separate page/tab... so it
 * cannot perturb the document the compiler ships" (that function's own doc
 * comment). A single memoized session would let the predict pass navigate
 * and run `Emulation.*`/`Page.*` commands against the SAME window the main
 * pass is using, and its `finally { page.close() }` would detach that shared
 * debugger out from under the still-running main pass, which then hangs
 * forever waiting on a CDP response (reproduced with a real 34pp book: no
 * error, no completion). Each `newPage()` getting its OWN window/debugger
 * avoids this: the two pages genuinely don't
 * share any state, same as two CDP targets under `cdp.ts` don't.
 *
 * `close()` destroys every window this Browser ever opened.
 */
export async function createElectronEngineBrowser(): Promise<EngineBrowser> {
  const version = `Chrome/${process.versions.chrome}`;
  // The one floor check for this host, at construction — the same rule, with
  // the same message, that `launchChromium` applies to the CLI's Chromium.
  assertMilestone(version, "(Electron's bundled Chromium)");
  const windows: BrowserWindow[] = [];

  function newWindow(): { win: BrowserWindow; gone: Promise<never> } {
    const win = new BrowserWindow({
      show: false,
      // A hidden window is throttled by Chromium unless told otherwise,
      // which would slow native pagination while the app is covered or
      // minimized.
      paintWhenInitiallyHidden: true,
      width: 1280,
      height: 1024,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        javascript: true,
        backgroundThrottling: false,
      },
    });
    windows.push(win);
    let crashed!: (reason: Error) => void;
    const gone = new Promise<never>((_resolve, reject) => (crashed = reject));
    gone.catch(() => {}); // the calls racing it handle it; a window nobody is waiting on must not raise an unhandled rejection
    win.webContents.on("render-process-gone", () => crashed(new Error(RENDERER_CRASHED)));
    return { win, gone };
  }

  return {
    wsUrl: "electron://engine-browser",
    version,
    milestone: milestoneFromChromeVersion(process.versions.chrome),
    async newPage() {
      const { win, gone } = newWindow();
      const session = new ElectronEngineSession(win, gone);
      // A freshly constructed BrowserWindow has no committed navigation entry
      // yet, and its webContents target isn't ready to answer CDP commands in
      // that state — measured: attaching the debugger and sending
      // `Page.enable` before ANY navigation rejects with "target closed while
      // handling command" every time, even though the window itself is very
      // much alive. `cdp.ts`'s equivalent (`checkMilestoneAndWrap.newPage()`)
      // gets away with the same enable-before-navigate order because
      // `Target.createTarget` hands back a target that already committed
      // `about:blank`; a bare `new BrowserWindow()` has not. So do that
      // navigation explicitly, before attaching, to reach the same state.
      await session.navigate("about:blank");
      win.webContents.debugger.attach();
      await Promise.all([session.send("Page.enable"), session.send("Runtime.enable")]);
      return session;
    },
    async close() {
      for (const win of windows) {
        if (!win.isDestroyed()) win.destroy();
      }
    },
  };
}
