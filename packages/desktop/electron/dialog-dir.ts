import path from "node:path";

/**
 * Where the next file dialog opens. Since Electron 43 a dialog with no
 * `defaultPath` opens in Downloads, not where the last one was used, so the
 * app remembers that folder itself: the next dialog opens beside the last
 * thing picked, and a bare file name ("book.pdf") is offered there.
 */
export function createDialogDir() {
  let last: string | null = null;
  return {
    start<T extends { defaultPath?: string }>(options: T): T {
      if (!last || (options.defaultPath && path.isAbsolute(options.defaultPath))) return options;
      return { ...options, defaultPath: options.defaultPath ? path.join(last, options.defaultPath) : last };
    },
    remember(picked: string | undefined): void {
      if (picked) last = path.dirname(picked);
    },
  };
}
