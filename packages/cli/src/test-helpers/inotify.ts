import { readdirSync, readFileSync } from "node:fs";

/** inotify watches held by this process (Linux: one line per watch in fdinfo). */
export function inotifyWatchCount(): number {
  let n = 0;
  for (const fd of readdirSync("/proc/self/fdinfo")) {
    try {
      n += (readFileSync(`/proc/self/fdinfo/${fd}`, "utf8").match(/^inotify wd:/gm) || []).length;
    } catch {}
  }
  return n;
}
