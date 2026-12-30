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
      <li><strong>Open the page</strong> — click the save status at the bottom left of the window, then <em>Online…</em>. It says whether your book is safe online and lists what changed. <em>Undo</em> takes back a change of yours; <em>Leave out</em> skips one from online.</li>
      <li><strong>Open from GitHub</strong> — on the start screen, click <em>Open from GitHub</em> to sign in and download a book from its online copy.</li>
      <li><strong>Send</strong> — your book is sent online while you work, and the save status says <em>Sent</em> when it has. <em>Send now</em> sends straight away, and <em>Get latest</em> brings in new changes without sending yours. Offline, your work stays saved on this computer and is sent when you are back.</li>
      <li><strong>Save status</strong> — click it for the button that fits: <em>New changes online</em> offers <em>Get latest</em>, <em>Not online yet</em> offers <em>Send now</em>, and <em>Changes here and online</em> offers <em>Get latest and send</em>. Clicking the save status never sends or gets anything by itself.</li>
      <li><strong>When you both changed the same passage</strong> — nothing is combined or sent until you choose. <em>Online</em> shows yours beside theirs, one passage at a time: <em>Keep this one</em> or <em>Keep both</em>.</li>
      <li><strong>Drafts</strong> — click the draft's name in the status bar, such as <em>Main draft</em>, to switch to another draft or start a <em>New draft</em>. Your current edits are kept first. <em>Bring in…</em>, in <em>Setup</em> &gt; <em>Drafts</em>, brings one draft's work into the one you are in.</li>
      <li><strong>Other services</strong> — for a book kept on GitLab, Gitea or Forgejo, sign in from <em>Setup</em> &gt; <em>Online</em>.</li>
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
