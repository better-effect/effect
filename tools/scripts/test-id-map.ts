/** One place where a spec file names a rule id, and whether a test that runs stands behind it. */
export interface TestIdMention {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly kind: 'title' | 'harness';
  readonly proves: boolean;
}

/** The rule-id mentions of one spec file; `file` is its repository-relative POSIX path. */
export function scanTestIds(source: string, file: string): readonly TestIdMention[];
export function scanTestIds(): never {
  throw new Error('not implemented');
}
