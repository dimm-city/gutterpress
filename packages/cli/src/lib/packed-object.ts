/**
 * packed-object.ts — one object out of a book's history, reading only that
 * object's bytes. isomorphic-git reads the whole pack file to get at any object
 * in it, and a book's pack holds every picture it ever had. It looks for a file
 * of the object's own first, through the `fs` it is given, so git-fs.ts answers
 * that read from here. isomorphic-git still checks each object against its id,
 * and looks for itself when this finds nothing.
 */
import { closeSync, openSync, readdirSync, readFileSync, readSync, realpathSync } from "node:fs";
import path from "node:path";
import { deflateSync, inflateSync } from "node:zlib";

type GitObject = { type: string; data: Buffer };
/** Where each object of a repository is, and the small ones (versions, folders, text) read lately, by place. */
type Packs = { places: Map<string, { pack: string; offset: number }>; recent: Map<string, GitObject>; bytes: number };

const TYPES: Record<number, string> = { 1: "commit", 2: "tree", 3: "blob", 4: "tag" };
const RECENT_BYTES = 32 * 1024 * 1024;

/** The packs of the repository read last. */
let last: { folder: string; names: string; packs: Packs } | undefined;
/** Where each objects folder really is: one linked to a book's (version-changes.ts `bookAtVersion`) holds that book's packs. */
const real = new Map<string, string>();

/** The packs in `folder` now: read again when one came or went. */
function packsIn(folder: string): Packs {
  const files = readdirSync(folder).filter((n) => n.endsWith(".idx"));
  const names = files.join();
  if (last?.folder !== folder || last.names !== names) last = { folder, names, packs: readIndexes(files.map((n) => path.join(folder, n))) };
  return last.packs;
}

/** Index format 2: a count, the ids in order, a checksum each, then an offset each. */
function readIndexes(files: string[]): Packs {
  const places: Packs["places"] = new Map();
  for (const file of files) {
    const index = readFileSync(file);
    if (index.readUInt32BE(0) !== 0xff744f63) continue;
    const [count, ids] = [index.readUInt32BE(1028), 1032];
    const offsets = ids + count * 24;
    for (let i = 0; i < count; i++) {
      const offset = index.readUInt32BE(offsets + i * 4);
      places.set(index.toString("hex", ids + i * 20, ids + i * 20 + 20), {
        pack: file.replace(/idx$/, "pack"),
        // Past 2 GB it is in a table of its own.
        offset: offset < 2 ** 31 ? offset : Number(index.readBigUInt64BE(offsets + count * 4 + (offset - 2 ** 31) * 8)),
      });
    }
  }
  return { places, recent: new Map(), bytes: 0 };
}

/** Reads bytes in turn, and the numbers git writes seven bits at a time. */
function reader(bytes: Buffer) {
  let at = 0;
  const byte = () => bytes[at++]!;
  const number = (value = 0, scale = 1): number => {
    const b = byte();
    return b & 128 ? number(value + (b & 127) * scale, scale * 128) : value + b * scale;
  };
  return { byte, number, take: (length: number) => bytes.subarray(at, (at += length)), rest: () => bytes.subarray(at), done: () => at >= bytes.length };
}

function find(packs: Packs, id: string): GitObject {
  const { pack, offset } = packs.places.get(id)!;
  const known = packs.recent.get(`${pack}:${offset}`);
  if (known) return known;
  const file = openSync(pack, "r");
  try {
    return readAt(packs, pack, file, offset);
  } finally {
    closeSync(file);
  }
}

/** The object at `offset`. It may be stored as its differences from another, and that one from a third. */
function readAt(packs: Packs, pack: string, file: number, offset: number): GitObject {
  const place = `${pack}:${offset}`;
  const known = packs.recent.get(place);
  if (known) return known;
  const bytes = (from: number, length: number) => {
    const buffer = Buffer.allocUnsafe(length);
    return buffer.subarray(0, readSync(file, buffer, 0, length, from));
  };
  const start = bytes(offset, 4096);
  const head = reader(start);
  const first = head.byte();
  const kind = (first >> 4) & 7;
  const size = first & 128 ? head.number(first & 15, 16) : first & 15;
  let base: GitObject | undefined;
  if (kind === 6) {
    let back = -1;
    for (let b = 128; b & 128; ) back = (back + 1) * 128 + ((b = head.byte()) & 127);
    base = readAt(packs, pack, file, offset - back);
  } else if (kind === 7) base = find(packs, head.take(20).toString("hex"));
  // Compressed, it is never much longer than `size`.
  const most = size + (size >> 8) + 64;
  const rest = head.rest();
  const data = inflateSync(rest.length >= most ? rest : bytes(offset + start.length - rest.length, most));
  const object = base ? { type: base.type, data: applyDifferences(base.data, data) } : { type: TYPES[kind]!, data };
  if (object.data.length < RECENT_BYTES / 32) {
    if ((packs.bytes += object.data.length) > RECENT_BYTES) {
      packs.recent.clear();
      packs.bytes = object.data.length;
    }
    packs.recent.set(place, object);
  }
  return object;
}

/** Git's stored differences: pieces copied from `base`, and new bytes between them. */
function applyDifferences(base: Buffer, differences: Buffer): Buffer {
  const steps = reader(differences);
  steps.number(); // the length of `base`
  const result = Buffer.alloc(steps.number());
  let filled = 0;
  while (!steps.done()) {
    const step = steps.byte();
    if (step & 128) {
      const [from, length] = [[0, 1, 2, 3], [4, 5, 6]].map((bits) => bits.reduce((n, bit, i) => n + (step & (1 << bit) ? steps.byte() * 256 ** i : 0), 0)) as [number, number];
      filled += base.copy(result, filled, from, from + (length || 0x10000));
    } else filled += steps.take(step).copy(result, filled);
  }
  return result;
}

/**
 * What the file of an object (`…/objects/<2 hex>/<38 hex>`) would hold, when it is in a pack
 * instead; null when it isn't. `look`: list the packs again, for one that came or went.
 */
export function packedObject(file: string, look: boolean): Buffer | null {
  const objects = path.dirname(path.dirname(file));
  const id = path.relative(objects, file).replace(/[\\/]/, "");
  try {
    if (!real.has(objects)) real.set(objects, realpathSync(objects));
    const folder = path.join(real.get(objects)!, "pack");
    const packs = look ? packsIn(folder) : last?.folder === folder ? last.packs : undefined;
    if (!packs?.places.has(id)) return null;
    const { type, data } = find(packs, id);
    return deflateSync(Buffer.concat([Buffer.from(`${type} ${data.length}\0`), data]), { level: 0 });
  } catch {
    return null;
  }
}
