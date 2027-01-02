/**
 * What a typed revision name becomes: trimmed, with spaces turned into hyphens.
 * The lib's `revisionNameFrom` does the same when the revision is made; the SPA
 * never value-imports the lib (CLAUDE.md §8), so the new-revision field mirrors it
 * to preview the name.
 */
export function revisionNameFrom(input: string): string {
  return input.trim().replace(/\s+/g, "-");
}

/**
 * A draft's name as people read it: the stored name is made usable as a git
 * name (spaces become hyphens), so it is shown with spaces again, and the
 * book's first draft ("main", the default every new book starts with) is the
 * "Main draft". Anything else, "master" included, is shown as it is.
 */
export function draftName(name: string): string {
  if (name === "main") return "Main draft";
  return name.replace(/-+/g, " ").trim() || name;
}

/** The name one draft is shown by, among the book's drafts (`names`); one not among them, by its own name. */
export const draftLabel = (names: string[], name: string): string => draftLabels(names).get(name) ?? draftName(name);

/**
 * The name each draft is shown by. Two stored names can read the same
 * ("Second-edition" and "Second edition"); those get their stored name added
 * so they can be told apart.
 */
export function draftLabels(names: string[]): Map<string, string> {
  const shown = names.map((n) => [n, draftName(n)] as const);
  const count = new Map<string, number>();
  for (const [, d] of shown) count.set(d.toLowerCase(), (count.get(d.toLowerCase()) ?? 0) + 1);
  return new Map(shown.map(([n, d]) => [n, (count.get(d.toLowerCase()) ?? 0) > 1 ? `${d} (${n})` : d]));
}
