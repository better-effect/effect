export interface CommitAllowEntry {
  readonly issue: number;
  readonly path: string;
  readonly addsOnly?: readonly string[];
}

const ALLOWABLE_PATH: Readonly<RegExp> = Object.freeze(
  /^\.github\/workflows\/[A-Za-z0-9_-][A-Za-z0-9._-]*\.ya?ml$/u,
);

export function isAllowablePath(path: string): boolean {
  return ALLOWABLE_PATH.test(path);
}

export function commitAllowOf(
  entries: readonly CommitAllowEntry[] | undefined,
  issue: number,
): readonly CommitAllowEntry[] {
  return (entries ?? []).filter((entry) => entry.issue === issue && isAllowablePath(entry.path));
}
