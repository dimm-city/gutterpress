/**
 * version-preview.ts — View pages on Earlier versions (#408): a read-only preview of
 * one past version, made only when the author asks for its pages.
 *
 * The book as that version holds it is checked out to a scratch folder (the
 * lib's `bookAtVersion`; what a book inside a larger repository uses from
 * beside its folder is linked as it is now) and the ordinary preview
 * pipeline renders that folder through a second `startPreviewServer` with
 * watching off — the same pipeline as the live preview, on a copy that
 * nothing writes to. The live book's downloaded extensions are linked in so
 * the copy renders without a download. Nothing in the project changes.
 *
 * One version preview at a time: opening another closes the first, and the
 * project's own open/close closes it too (PreviewOpenController). Calls are
 * serialized like the project preview's, so an open and a close that
 * overlap cannot orphan a server or a folder; an open still waiting its turn
 * when a later open or close arrives is skipped (it resolves null), so quick
 * clicking never queues a copy and a server per click. Node/lib-side only —
 * reached by the vcs routes through `getHostServices().vcs`.
 */

type LibModule = typeof import("gutterpress");
type Handle = Awaited<ReturnType<LibModule["startPreviewServer"]>>;

export interface VersionPreviewDeps {
  loadLib: () => Promise<LibModule>;
  /** A fresh, empty folder for one version's files. */
  makeExportDir: (id: string) => Promise<string>;
  /** Remove an export folder once its preview is closed (best effort). */
  removeDir: (dir: string) => Promise<void>;
  /** Make the live book's downloaded extensions visible to the copy. */
  linkExtensions: (projectDir: string, inputDir: string) => Promise<void>;
}

export class VersionPreviewHost {
  private current: { id: string; handle: Handle; dir: string } | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  /** Counts opens and closes: an open whose turn comes after a later call is stale. */
  private calls = 0;

  constructor(private readonly deps: VersionPreviewDeps) {}

  /** The scratch folder and server for version `id`; its URL for an iframe, or null when skipped. */
  open(projectDir: string, id: string): Promise<{ url: string } | null> {
    const call = ++this.calls;
    return this.enqueue(async () => (call === this.calls ? this.runOpen(projectDir, id) : null));
  }

  close(): Promise<void> {
    this.calls++;
    return this.enqueue(() => this.runClose());
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.chain.then(work);
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async runOpen(projectDir: string, id: string): Promise<{ url: string }> {
    if (this.current?.id === id) return { url: this.current.handle.url };
    await this.runClose();
    const lib = await this.deps.loadLib();
    const dir = await this.deps.makeExportDir(id);
    try {
      const { inputDir } = await lib.bookAtVersion(projectDir, id, dir);
      await this.deps.linkExtensions(projectDir, inputDir);
      const handle = await lib.startPreviewServer({
        input: inputDir,
        port: 0,
        host: "127.0.0.1",
        noWatch: true,
        openBrowser: false,
        verbose: false,
        debug: false,
        installSignalHandlers: false,
      });
      this.current = { id, handle, dir };
      return { url: handle.url };
    } catch (e) {
      await this.deps.removeDir(dir).catch(() => {});
      throw e;
    }
  }

  private async runClose(): Promise<void> {
    const open = this.current;
    if (!open) return;
    this.current = null;
    await open.handle.stop().catch(() => {});
    await this.deps.removeDir(open.dir).catch(() => {});
  }
}
