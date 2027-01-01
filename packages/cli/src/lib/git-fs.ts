/**
 * `node:fs`, with crash-atomic writes for git's MUTABLE metadata.
 *
 * WHY THIS EXISTS. isomorphic-git writes `.git/index`, `HEAD`, `packed-refs`
 * and loose refs with a plain `fs.writeFile` — an open-truncate-write. If the
 * process dies between the truncate and the write (the writer force-quits the
 * app, the OS kills it, the machine sleeps badly) the file is left EMPTY or
 * half-written, and the repository can no longer be read. That is the one
 * class of history damage Gutterpress itself causes; every other class needs
 * an outside actor. Since isomorphic-git takes `fs` as a parameter, replacing
 * the write with temp-file + `rename` removes the truncation window entirely
 * — a reader sees either the old file or the new one, never a torn one.
 *
 * SCOPE. Git's mutable metadata AND its object store (loose objects and
 * packs) are redirected. Objects were once left on the plain write on the
 * theory that a torn object is a new file that merely fails to inflate — but
 * isomorphic-git never rewrites an object file that already exists
 * (`writeObjectLoose` skips it), and it reads a loose object BEFORE the packs,
 * so one empty object file from a quit mid-write permanently shadows the good
 * copy and fails every later merge with a masked "buffer error" (0.11.6
 * field report). The working tree is the author's own files, which `rename`
 * semantics would not improve, so it keeps the plain write.
 *
 * SELF-HEAL. Repositories damaged before this fix still hold such empty loose
 * objects. A zero-byte loose object carries no data, so `readFile` deletes it
 * and reports it missing: isomorphic-git then falls through to the packs, and
 * the next write of that object can recreate it.
 *
 * NO WHOLE PACKS. An object that isn't in a file of its own is looked for in the
 * packs here (packed-object.ts), which reads that object only. isomorphic-git
 * would read the entire pack.
 *
 * NO FILE READ FOR ITS TIMES. git's index records file times exactly and Node
 * rounds them; isomorphic-git wants them equal, so it took every file of a book
 * git had written for a changed one, and read it. The index is handed to it with
 * the times as Node reports them (`asNodeReports`).
 *
 * NOT A DURABILITY BARRIER. There is deliberately no `fsync`: this closes the
 * PROCESS-DEATH window, where the page cache survives and `rename` is atomic
 * to every reader. Surviving sudden power loss would mean fsync-ing the temp
 * file and its directory on every ref write, which is a real cost on the
 * snapshot hot path and guards a failure the app does not cause.
 *
 * Everything not named below passes through to `node:fs` unchanged, so
 * `import { gitFs as fs }` is a drop-in for `import * as fs from "node:fs"`.
 */
import { createHash } from "node:crypto";
import * as nodeFs from "node:fs";
import path from "node:path";
import { packedObject } from "./packed-object.ts";

/**
 * Git's mutable metadata, matched INSIDE a `.git` directory so a working-tree
 * file that happens to be named `index` or `HEAD` can never match: git does
 * not track files inside `.git`, so this cannot collide with author content.
 */
const ATOMIC_GIT_FILES =
  /(?:^|[\\/])\.git[\\/](?:index|HEAD|packed-refs|refs[\\/].+|objects[\\/].+)$/;

/** A loose object: `.git/objects/<2 hex>/<38 hex>`. */
const LOOSE_OBJECT = /(?:^|[\\/])\.git[\\/]objects[\\/][0-9a-f]{2}[\\/][0-9a-f]{38}$/;

/** True when `file` is a git file that must be replaced, never truncated. */
export function needsAtomicWrite(file: unknown): file is string {
  return typeof file === "string" && ATOMIC_GIT_FILES.test(file);
}

let tempCounter = 0;

/**
 * A sibling temp path — same directory, so `rename` stays within one device.
 * Inside the object store it uses git's own `tmp_obj_` prefix: isomorphic-git
 * lists `objects/<xx>/` to expand short ids, and a non-hex name can never
 * match one, even if a crash leaves the temp behind.
 */
function tempPathFor(file: string): string {
  const unique = `${process.pid.toString(36)}-${(tempCounter++).toString(36)}`;
  if (/[\\/]\.git[\\/]objects[\\/]/.test(file)) {
    return file.replace(/[^\\/]+$/, `tmp_obj_gp${unique}`);
  }
  return `${file}.gp${unique}.tmp`;
}

/** The error `readFile` reports for a missing file. */
function notFound(file: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`ENOENT: no such file or directory, open '${file}'`), {
    code: "ENOENT",
    errno: -2,
    syscall: "open",
    path: file,
  });
}

/**
 * True when `file` is a loose object and `data` is empty: a torn write's
 * remains. Such a file is removed (best-effort) so the object reads as
 * missing and can be written again — see SELF-HEAL above.
 */
function isTornLooseObject(file: unknown, data: { length: number }): file is string {
  return typeof file === "string" && data.length === 0 && LOOSE_OBJECT.test(file);
}

const INDEX = /(?:^|[\\/])\.git[\\/]index$/;
/**
 * git's index (versions 2 and 3, the ones isomorphic-git reads) with every time rounded as Node
 * does; as it is when it is damaged. `bySizeAndTime`: see {@link looking}.
 */
function asNodeReports(index: Buffer, bySizeAndTime: boolean): Buffer {
  const body = index.subarray(0, -20);
  const checksum = () => createHash("sha1").update(body).digest();
  if (index.length < 32 || index.readUInt32BE(4) > 3 || !checksum().equals(index.subarray(-20))) return index;
  let at = 12;
  for (let left = index.readUInt32BE(8); left > 0; left--) {
    const [changed, modified] = [at, at + 8];
    if (bySizeAndTime) {
      index.copy(index, changed, modified, modified + 8);
      index.fill(0, at + 20, at + 24); // where it is on the disk
      index.fill(0, at + 28, at + 36); // whose it is
    }
    for (const time of [changed, modified]) {
      const ms = index.readUInt32BE(time) * 1000;
      index.writeUInt32BE(Math.floor((ms + index.readUInt32BE(time + 4) / 1e6 - ms) * 1e6), time + 4);
    }
    const name = at + (index.readUInt16BE(at + 60) & 0x4000 ? 64 : 62);
    at += (index.indexOf(0, name) - at + 8) & ~7;
  }
  checksum().copy(index, index.length - 20);
  return index;
}

/**
 * Promise-style `readFile` — a loose object that is missing, or torn, is
 * answered from the packs, and reported missing when it isn't there. This is
 * the reader isomorphic-git actually binds: `gitFs.promises` is an enumerable
 * own property, and isomorphic-git prefers an enumerable `promises`.
 */
async function readFilePromise(bySizeAndTime: boolean, file: never, options?: never): Promise<string | Buffer> {
  // An object never changes, so one known to be in a pack isn't looked for anywhere else.
  if (typeof file === "string") file = path.normalize(file) as never;
  const known = LOOSE_OBJECT.test(file) && packedObject(file, false);
  if (known) return known;
  try {
    const data = (await nodeFs.promises.readFile(file, options)) as string | Buffer;
    if (INDEX.test(file) && Buffer.isBuffer(data)) return asNodeReports(data, bySizeAndTime);
    if (!isTornLooseObject(file, data)) return data;
    await nodeFs.promises.unlink(file).catch(() => {});
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT" || !LOOSE_OBJECT.test(file)) throw e;
  }
  const packed = packedObject(file, true);
  if (packed) return packed;
  throw notFound(file);
}

/**
 * Callback-style `writeFile` — the form isomorphic-git binds when it is handed
 * the `node:fs` namespace (its `bindFs` probes `readFile()` and treats a
 * callback API as callback-style). Atomic for git metadata, plain otherwise.
 */
function writeFile(
  file: nodeFs.PathOrFileDescriptor,
  data: string | NodeJS.ArrayBufferView,
  options: unknown,
  callback?: (err: NodeJS.ErrnoException | null) => void,
): void {
  const cb = (typeof options === "function" ? options : callback) as (
    err: NodeJS.ErrnoException | null,
  ) => void;
  const opts = (typeof options === "function" ? undefined : options) as never;

  if (!needsAtomicWrite(file)) {
    nodeFs.writeFile(file, data, opts, cb);
    return;
  }

  const temp = tempPathFor(file);
  // Fail-safe cleanup: a temp left behind by a crash is inert (it is never
  // read), but removing it on OUR error paths keeps `.git` tidy.
  const failed = (err: NodeJS.ErrnoException) => nodeFs.unlink(temp, () => cb(err));
  nodeFs.writeFile(temp, data, opts, (writeErr) => {
    // Propagate the error rather than cleaning up first: isomorphic-git
    // reacts to a failed write by creating the parent dir and retrying, and
    // the retry needs to see the same failure it would have seen.
    if (writeErr) return failed(writeErr);
    nodeFs.rename(temp, file, (renameErr) => {
      if (renameErr) return failed(renameErr);
      cb(null);
    });
  });
}

/** Promise-style `writeFile`, for a caller that binds `fs.promises` instead. */
async function writeFilePromise(
  file: nodeFs.PathLike | nodeFs.promises.FileHandle,
  data: never,
  options?: never,
): Promise<void> {
  if (!needsAtomicWrite(file)) {
    return nodeFs.promises.writeFile(file, data, options);
  }
  const temp = tempPathFor(file);
  try {
    await nodeFs.promises.writeFile(temp, data, options);
    await nodeFs.promises.rename(temp, file);
  } catch (err) {
    await nodeFs.promises.unlink(temp).catch(() => {});
    throw err;
  }
}

/**
 * `node:fs` with the two writers above swapped in — the object callers import
 * as `fs` and hand to isomorphic-git. Everything else passes through
 * untouched.
 *
 * WHY an object and not `export * from "node:fs"`: bun build with
 * `--packages=external` compiles a star re-export of a BUILTIN into a
 * `__reExport(exports, node_fs)` call whose `node_fs` binding is never
 * emitted, so the built lib throws `ReferenceError: node_fs is not defined`
 * on import. A plain spread has no such hazard.
 */
const fsFor = (bySizeAndTime: boolean): typeof nodeFs => ({
  ...nodeFs,
  writeFile: writeFile as typeof nodeFs.writeFile,
  promises: {
    ...nodeFs.promises,
    readFile: readFilePromise.bind(null, bySizeAndTime) as typeof nodeFs.promises.readFile,
    writeFile: writeFilePromise as typeof nodeFs.promises.writeFile,
    ...(bySizeAndTime && {
      lstat: (async (file: nodeFs.PathLike) => {
        const stats = await nodeFs.promises.lstat(file);
        return Object.assign(stats, { ctimeMs: stats.mtimeMs, ino: 0, uid: 0, gid: 0 });
      }) as typeof nodeFs.promises.lstat,
    }),
  },
});

/** On Windows git's change time is when a file was made and Node's is when it last changed, so there it goes by size and time too. */
export const gitFs = fsFor(process.platform === "win32");

const lookFs = fsFor(true);
/**
 * What isomorphic-git is given to list what the author changed, never to save it. A file counts
 * as the one git recorded when its size and the time it was written are the same, so a book that
 * was copied, moved or restored from a backup is listed without reading every file in it.
 *
 * The `.` lets a look past a save: isomorphic-git takes turns at an index by its path, and the
 * scan before a save keeps its turn for as long as it reads files. A look needs none: git's
 * files are replaced, never rewritten (`needsAtomicWrite`).
 */
export const looking = (dir: string) => ({ fs: lookFs, dir, gitdir: `${dir}/.git/.`, cache: {} });
