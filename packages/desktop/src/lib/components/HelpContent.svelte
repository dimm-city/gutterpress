<script lang="ts">
  /**
   * HelpContent — the Help tab: guidance only (getting started, online-copy
   * guide, keyboard shortcuts). Versions, updates, the update channel, desktop
   * integration, diagnostics and logs live in the Troubleshooting tab
   * (TroubleshootingView → Diagnostics).
   *
   * Help lives on the start screen's Help tab (WelcomeLanding), opened by the global help
   * button. Static copy — no host calls; the host passes the setup-guide opener.
   */
  let { onOpenGuide }: { onOpenGuide?: () => void } = $props();

  const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent);
  const modKey = isMac ? "Cmd" : "Ctrl";
</script>

<div class="help-content">
  <section>
    <h3>Getting started</h3>
    <ol class="steps">
      <li><strong>Open your book</strong> — on the start screen, click <em>Open a folder</em> or pick a book from the list. To come back to the list later, click the folder button at the left of the status bar.</li>
      <li><strong>Read it</strong> — turn pages with the arrow keys or Page Up/Down. Click <em>Read</em> in the toolbar to see two pages side by side, and use the magnifier menu to zoom.</li>
      <li><strong>Edit it</strong> — click <em>Edit</em> (or press {modKey}+E) to write beside the preview. Changes save automatically; {modKey}+S saves at once. To save only when you choose, turn off <em>Save changes automatically</em> in Settings.</li>
      <li><strong>Set it up</strong> — click <em>Setup</em> in the toolbar: <em>Book</em> for the title, authors, page size, margins and chapters; <em>Look</em> for the overall design, fonts and colors; <em>Extensions</em> for extras such as callouts or math.</li>
      <li><strong>Publish it</strong> — click <em>Publish</em> to make a PDF or website and send it on, or press {modKey}+Shift+E to save a PDF directly.</li>
    </ol>
    <p class="gs-note">Don't have a book yet? Follow the <button class="inline-link" onclick={onOpenGuide}>getting-started guide</button>.</p>
  </section>

  <section>
    <h3>Versions and your online copy</h3>
    <ul class="steps">
      <li><strong>Your online copy</strong> — the button at the bottom left of the window. When everything is sent it is only a cloud; point at it to see who changed what last. Click it for your drafts, <em>Version history…</em> and the <em>Send changes automatically</em> switch.</li>
      <li><strong>When something needs you</strong> — the button shows words instead of the cloud, such as <em>3 to choose</em>, <em>Sign in again</em>, <em>Only on this computer</em> or <em>3 not sent</em>. Click it: the panel that opens has the one thing to do.</li>
      <li><strong>Open from GitHub</strong> — on the start screen, click <em>Open from GitHub</em> to sign in and download a book from its online copy.</li>
      <li><strong>Send</strong> — your book is sent online while you work. Offline, your work stays saved on this computer and is sent when you are back. With <em>Send changes automatically</em> off, the button says what waits: <em>Send and get</em> sends yours and brings in theirs, and <em>Get only</em> brings theirs in without sending yours. <em>Undo</em>, in a chapter you open there, takes back your changes to it.</li>
      <li><strong>When you both changed the same sentence</strong> — nothing is combined or sent until you choose. The panel shows the sentence as you wrote it and as they did: pick one, or pick one and click the pencil to write it your way, then <em>Apply</em>.</li>
      <li><strong>Drafts</strong> — click the button, then a draft to switch to it, or <em>New draft</em>. Your current edits are kept first. In another draft, the button shows its name. A draft's menu brings its work into the one you are in.</li>
      <li><strong>Other services</strong> — for a book kept on GitLab, Gitea or Forgejo, click the button when it says <em>Sign in again</em> and sign in there.</li>
    </ul>
  </section>

  <section class="shortcuts">
    <h3>Keyboard shortcuts</h3>
    <table>
      <thead>
        <tr><th>Action</th><th>Keys</th></tr>
      </thead>
      <tbody>
        <tr><td>Navigate pages</td><td>Left / Right arrow keys, Page Up/Down</td></tr>
        <tr><td>First / Last page</td><td>Home / End</td></tr>
        <tr><td>Zoom in / out</td><td>+ / -</td></tr>
        <tr><td>Fit to width</td><td>F</td></tr>
        <tr><td>Toggle editor (Edit mode)</td><td>{modKey}+E</td></tr>
        <tr><td>Leave Focus (Focus is in the toolbar)</td><td>Esc</td></tr>
        <tr><td>Save source edits</td><td>{modKey}+S</td></tr>
        <tr><td>Save PDF</td><td>{modKey}+Shift+E</td></tr>
        <tr><td>Settings</td><td>{modKey}+,</td></tr>
      </tbody>
    </table>
  </section>
</div>

<style>
  .help-content { font-size: 13px; color: var(--app-text-secondary); }
  section { margin-bottom: 22px; }
  h3 { margin: 0 0 8px; font-size: 15px; font-weight: 600; color: var(--app-text); }
  .steps { margin: 0 0 10px; padding-left: 20px; font-size: 13px; line-height: 1.6; color: var(--app-text-secondary); }
  .steps li { margin-bottom: 6px; }
  .gs-note { margin: 0; font-size: 12px; color: var(--app-text-muted); }
  .inline-link { background: none; border: none; color: var(--app-link); cursor: pointer; font-size: 12px; padding: 0; text-decoration: underline; text-underline-offset: 2px; }
  .inline-link:hover { color: var(--app-link-hover); }

  .shortcuts table { width: 100%; border-collapse: collapse; }
  .shortcuts td { padding: 5px 8px 5px 0; border-top: 1px solid var(--app-border-subtle); }
  .shortcuts th { text-align: left; padding: 5px 8px 5px 0; font-weight: 600; color: var(--app-text-muted); }
</style>
