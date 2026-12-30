<script lang="ts">
  /**
   * TroubleshootingView — the start screen's Troubleshooting tab: the
   * sub-tabbed home for everything a writer needs when something is wrong or
   * support asks "which version?". Diagnostics (versions with the update
   * check and update channel beside the app version, system + tool status,
   * copyable report, Linux desktop integration), Logs (the app's diagnostic
   * logs) and Report a problem (the diagnostic bundle + prefilled GitHub issue). The Help tab
   * carries guidance only; a stuck backing up is fixed from the status bar's
   * indicator (the Problem sheet), an expired sign-in in Accounts.
   *
   * Owns its api.doctor load for Diagnostics.
   */
  import { api } from "#lib/api.ts";
  import { unwrapRouteError } from "#lib/errors.ts";
  import type { DoctorDiagnostics } from "#lib/api.ts";
  import LogsPanel from "#lib/components/LogsPanel.svelte";
  import ReportProblemPanel from "#lib/components/ReportProblemPanel.svelte";
  import Tabs from "#lib/components/Tabs.svelte";
  import AppImageIntegrationSection from "#lib/components/AppImageIntegrationSection.svelte";
  import type { UpdaterAvailableAction } from "#lib/platform/index.ts";
  import { useSettings } from "#lib/settings.svelte.ts";
  import { sanitizeTroubleshootingTab, type TroubleshootingTab } from "#lib/troubleshooting-tabs.ts";

  let {
    initialTab = "logs",
    idPrefix = "troubleshooting",
    projectDir = null,
    onCheckForUpdates,
    checkingUpdates = false,
    updateReadyVersion = null,
    updateAvailableVersion = null,
    updateAvailableAction = null,
  }: {
    /** The sub-tab to land on (deep link, e.g. "logs"). */
    initialTab?: TroubleshootingTab;
    /** Element-id namespace for the tab/panel aria wiring. */
    idPrefix?: string;
    /** The open book, if any — Diagnostics' Open terminal and the problem report use it. */
    projectDir?: string | null;
    /** Diagnostics → Desktop version: the manual update check and the host's update state. */
    onCheckForUpdates?: () => void;
    checkingUpdates?: boolean;
    updateReadyVersion?: string | null;
    updateAvailableVersion?: string | null;
    updateAvailableAction?: UpdaterAvailableAction | null;
  } = $props();

  const settings = useSettings();

  // ── Tabs ────────────────────────────────────────────────────────────────────
  const TABS: Array<{ id: TroubleshootingTab; label: string }> = [
    { id: "logs", label: "Logs" },
    { id: "diagnostics", label: "Diagnostics" },
    { id: "report", label: "Report a problem" },
  ];
  // Mounted fresh per visit; the initial value is the requested landing tab.
  // svelte-ignore state_referenced_locally
  let activeTab = $state<TroubleshootingTab>(sanitizeTroubleshootingTab(initialTab));

  let data = $state<DoctorDiagnostics | null>(null);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let copied = $state(false);
  // Per-tool one-click install: id of the tool being installed + last failure.
  let installing = $state<string | null>(null);
  let installError = $state<Record<string, string>>({});

  async function installTool(toolId: string) {
    installing = toolId;
    installError = { ...installError, [toolId]: "" };
    try {
      const r = await api.doctorInstall(toolId);
      if (r.ok) await load();
      else installError = { ...installError, [toolId]: `Install failed (exit ${r.exitCode ?? "none"}). ${r.output.split("\n").slice(-5).join("\n")}` };
    } catch (e) {
      installError = { ...installError, [toolId]: e instanceof Error ? e.message : String(e) };
    } finally {
      installing = null;
    }
  }

  async function load() {
    loading = true;
    error = null;
    try {
      data = await api.doctor();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      loading = false;
    }
  }

  function loadOnMount(_el: HTMLElement) {
    if (!data && !loading) load();
  }

  function osLabel(os: string) {
    if (os === "darwin") return "macOS";
    if (os === "win32") return "Windows";
    if (os === "linux") return "Linux";
    return os;
  }

  function copyReport() {
    if (!data) return;
    const lines = [
      `Gutterpress desktop ${data.desktopVersion}`,
      `electron ${data.electronVersion}  ·  chromium ${data.chromeVersion}  ·  node ${data.platform.node}`,
      `platform: ${osLabel(data.platform.os)} ${data.platform.arch} (${data.platform.release})`,
      `CLI config directory: ${data.configDir}`,
      ``,
      `Tools:`,
      ...data.tools.map((t) => {
        const status = t.found ? `found ${t.version ?? "(no version)"} @ ${t.path ?? "?"}` : `NOT FOUND`;
        return `  ${t.name} (${t.bin})  —  ${status}`;
      }),
    ];
    navigator.clipboard.writeText(lines.join("\n"));
    copied = true;
    setTimeout(() => { copied = false; }, 1500);
  }

  let terminalError = $state<string | null>(null);
  async function openTerminal(dir: string) {
    terminalError = null;
    try {
      await api.shell.openTerminal(dir);
    } catch (e) {
      terminalError = unwrapRouteError(e instanceof Error ? e.message : String(e));
    }
  }

  function getInstallHint(hint: string, os: string): string {
    if (!hint) return hint;
    let label = '';
    if (os === 'darwin') label = 'macOS:';
    else if (os === 'win32') label = 'Windows:';
    else if (os === 'linux') label = 'Ubuntu:';

    if (!label) return hint;

    const idx = hint.indexOf(label);
    if (idx === -1) {
      // Try alternate Linux label
      if (os === 'linux') {
        const altIdx = hint.indexOf('Linux:');
        if (altIdx === -1) return hint;
        const after = hint.slice(altIdx + 'Linux:'.length);
        const nextLabel = after.search(/\n[A-Z][a-zA-Z]+:/);
        return nextLabel === -1 ? after.trim() : after.slice(0, nextLabel).trim();
      }
      return hint;
    }

    const after = hint.slice(idx + label.length);
    const nextLabel = after.search(/\n[A-Z][a-zA-Z]+:/);
    return nextLabel === -1 ? after.trim() : after.slice(0, nextLabel).trim();
  }
</script>

<div class="troubleshooting" use:loadOnMount>
  <Tabs tabs={TABS} active={activeTab} label="Troubleshooting sections" {idPrefix} onselect={(id) => (activeTab = id)} />

  <div
    id="{idPrefix}-panel"
    class="panel"
    role="tabpanel"
    aria-labelledby="{idPrefix}-tab-{activeTab}"
  >
    {#if activeTab === "logs"}
      <!-- Mounted only while this tab is active, so each visit re-lists (a
           sync may have written since). -->
      <LogsPanel />
    {:else if activeTab === "report"}
      <ReportProblemPanel {projectDir} />
    {:else if loading}
      <p class="status">Checking system…</p>
    {:else if error}
      <p class="status error">{error}</p>
      <button class="retry app-btn-primary" onclick={load}>Retry</button>
    {:else if data}
      <section class="versions">
        <div class="desktop-line">
          <span><strong>Gutterpress</strong> {data.desktopVersion}</span>
          {#if onCheckForUpdates}
            <button class="app-btn app-btn-ghost" onclick={onCheckForUpdates} disabled={checkingUpdates}>
              {checkingUpdates ? "Checking…" : "Check for updates"}
            </button>
          {/if}
          <select
            aria-label="Update channel"
            value={settings.current.updates.channel}
            onchange={(e) => settings.set({ updates: { channel: (e.currentTarget as HTMLSelectElement).value as "stable" | "beta" | "alpha" } })}
          >
            <option value="stable">Stable — recommended</option>
            <option value="beta">Beta — early releases</option>
            <option value="alpha">Alpha — experimental builds</option>
          </select>
        </div>
        <p class="update-note">
          {#if updateReadyVersion}
            Update v{updateReadyVersion} is ready to apply. Use the update button at the top of this screen.
          {:else if updateAvailableVersion}
            Update v{updateAvailableVersion} is available. Use the update button at the top of this screen to download it{updateAvailableAction === "open-release" ? " from GitHub" : ""}.
          {:else}
            Gutterpress checks for updates automatically.
          {/if}
        </p>
        <div>
          <strong>Built on</strong>
          Electron {data.electronVersion}, Chromium {data.chromeVersion}, Node {data.platform.node}
        </div>
        <div>
          <strong>System</strong>
          {osLabel(data.platform.os)} {data.platform.arch} ({data.platform.release})
        </div>
        <div><strong>Config folder</strong> <code>{data.configDir}</code></div>
      </section>

      <AppImageIntegrationSection />

      <section class="tools">
        <h3>Print-shop PDF tools</h3>
        <p class="hint">Needed for PDF/X files for a print shop, and for the ink coverage check.</p>
        <ul>
          <!-- The built-in browser is always there; "Built on" gives its version. -->
          {#each data.tools.filter((t) => t.id !== "electron-chromium") as t (t.bin)}
            <li>
              <div class="tool-row">
                <span class="tool-name">{t.name}</span>
                <!-- qpdf answers "qpdf version 11.9.0": the number is enough beside its name. -->
                <span class="tool-status">{t.found ? `Installed${t.version ? `, ${t.version.split(" ").at(-1)}` : ""}` : "Not installed"}</span>
              </div>
              {#if t.path}<code class="tool-path">{t.path}</code>{/if}
              {#if !t.found}
                {@const install = t.install}
                {#if install?.kind === "run"}
                  <button class="app-btn app-btn-ghost install-btn" onclick={() => void installTool(t.id)} disabled={installing !== null} title={install.label}>
                    {installing === t.id ? "Installing…" : `Install ${t.name}`}
                  </button>
                {:else if install?.kind === "download"}
                  <button class="app-btn app-btn-ghost install-btn" onclick={() => void api.shell.openExternal(install.url)}>
                    Download {t.name}
                  </button>
                {/if}
                {#if installError[t.id]}
                  <p class="install-error" role="alert">{installError[t.id]}</p>
                {/if}
                <details class="install-hint">
                  <summary>Install manually</summary>
                  {#if data.platform.os === 'win32'}
                    <p class="install-note">Run in Command Prompt or PowerShell as Administrator, or download the installer from the tool's website.</p>
                  {:else if data.platform.os === 'darwin'}
                    <p class="install-note">Run in Terminal. Homebrew must be installed first for brew commands.</p>
                  {/if}
                  <pre>{getInstallHint(t.installHint, data.platform.os)}</pre>
                </details>
              {/if}
            </li>
          {/each}
        </ul>
      </section>

      <footer class="actions">
        {#if projectDir}
          <button class="ghost" onclick={() => void openTerminal(projectDir)} title="Open a terminal window in this book's folder">
            Open terminal in book folder
          </button>
        {/if}
        <button class="ghost" onclick={copyReport} title="Copy system info to clipboard — useful when asking for support">
          {copied ? "Copied!" : "Copy diagnostic info"}
        </button>
      </footer>
      {#if terminalError}
        <p class="terminal-error" role="alert">{terminalError}</p>
      {/if}
    {/if}
  </div>
</div>

<style>
  .troubleshooting { font-size: 13px; color: var(--app-text-secondary); }
  .panel { padding-top: 16px; }
  .status { margin: 8px 0; }
  .status.error { color: var(--app-error-text); font-family: var(--app-font-mono); font-size: 12px; }
  .retry {
    padding: 6px 14px; font-size: 13px; border-radius: 4px;
    border-width: 1px; border-style: solid; cursor: pointer;
  }

  .versions { font-size: 13px; line-height: 1.7; margin-bottom: 18px; }
  .versions > div:not(.desktop-line) { display: flex; gap: 4px; }
  .versions strong { flex: 0 0 96px; min-width: 96px; display: inline-block; font-weight: 400; color: var(--app-text-muted); }
  .versions code { overflow-wrap: anywhere; }
  .desktop-line { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; }
  .desktop-line :is(button, select) { height: 26px; padding: 0 10px; font-size: 12px; }
  .update-note { margin: 0 0 4px; font-size: 12px; line-height: 1.4; color: var(--app-text-muted); }
  .tools h3 { margin: 0 0 2px; font-size: 14px; font-weight: 600; color: var(--app-text); }
  .tools .hint { font-size: 12px; color: var(--app-text-muted); margin: 0 0 8px; }
  .tools ul { list-style: none; margin: 0; padding: 0; }
  .tools li { padding: 10px 0; border-top: 1px solid var(--app-border-subtle); }
  .tool-row { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 2px 10px; }
  .tool-name { color: var(--app-text); font-weight: 500; }
  .tool-status { color: var(--app-text-muted); overflow-wrap: anywhere; }
  .tool-path { font-size: 11px; color: var(--app-text-muted); word-break: break-all; }
  .install-btn { margin-top: 8px; padding: 5px 12px; font-size: 12px; }
  .install-error { margin: 6px 0 0; font-size: 11px; color: var(--app-error-text); white-space: pre-wrap; font-family: var(--app-font-mono); }
  .install-hint { margin: 6px 0 0; font-size: 12px; }
  .install-hint summary { cursor: pointer; color: var(--app-info-text); }
  .install-hint pre {
    background: var(--app-surface-sunken);
    padding: 8px;
    border-radius: 4px;
    margin: 6px 0 0;
    color: var(--app-text-secondary);
    font-family: var(--app-font-mono);
    font-size: 11px;
    white-space: pre-wrap;
  }
  .install-note { font-size: 12px; color: var(--app-text-muted); margin: 0 0 6px; }

  .actions {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
    padding: 16px 0 0;
    margin-top: 8px;
    border-top: 1px solid var(--app-border-subtle);
  }
  .actions .ghost {
    background: transparent;
    border: 1px solid var(--app-border);
    color: var(--app-text-muted);
    font-size: 12px;
    padding: 5px 10px;
    border-radius: 6px;
    cursor: pointer;
  }
  .actions .ghost:hover { background: var(--app-surface-hover); color: var(--app-text); }
  .terminal-error { margin: 8px 0 0; font-size: 12px; color: var(--app-error-text); text-align: right; }
</style>
