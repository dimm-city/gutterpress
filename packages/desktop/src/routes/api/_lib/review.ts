import { error } from '@sveltejs/kit';
import type { FileChoice } from '#lib/platform/shared-types.ts';

/** A repo-relative path inside the book: the lib refuses anything else too. */
export function requireBookFile(path: unknown, label: string): string {
  if (typeof path !== 'string' || path.trim() === '' || path.startsWith('/') || /^[a-zA-Z]:/.test(path) || path.split(/[\\/]/).includes('..')) {
    error(400, `${label} requires a file path inside the book`);
  }
  return path;
}

/** What the open draft is set beside: its online copy, or another draft (`online`: as the online copy has it). */
export function otherSide(raw: { draft?: unknown; online?: unknown }): { draft?: string; online?: boolean } {
  return typeof raw.draft === 'string' && raw.draft ? { draft: raw.draft, ...(raw.online === true ? { online: true } : {}) } : {};
}

const KEEP: unknown[] = ['mine', 'online', 'both'];
/** One answer: a side, both, or a passage the author wrote. */
const keep = (u: unknown): boolean => KEEP.includes(u) || (!!u && typeof u === 'object' && typeof (u as { text?: unknown }).text === 'string');
const id = (v: unknown): boolean => v === null || (typeof v === 'string' && /^[0-9a-f]{40}$/.test(v));

/** What the author chose to keep, file by file. */
export function fileChoices(raw: unknown, label: string): FileChoice[] {
  if (raw === undefined) return [];
  const choices = raw as FileChoice[];
  if (!Array.isArray(raw) || !choices.every((c) => c && id(c.mine) && id(c.online) && [c.use].flat().every(keep))) {
    error(400, `${label} requires a valid list of choices`);
  }
  return choices.map(({ path, mine, online, use }) => ({ path: requireBookFile(path, label), mine, online, use }));
}
