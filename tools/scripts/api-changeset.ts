// A pull request that changes an API report adds a changeset (Q93.1, DL-173).
// Usage: node tools/scripts/api-changeset.ts
import { argv, env } from 'node:process';

/** A committed API report of a package. */
export const REPORT_FILE = /^packages\/[^/]+\/etc\/[^/]+\.api\.md$/;

/** A changeset file: a Markdown file directly in `.changeset`, other than its README. */
export const CHANGESET_FILE = /^\.changeset\/(?!README\.md$)[^/]+\.md$/;

export const DEFAULT_CHANGESET_BASE = 'origin/main';

/** Environment variable that names another base. */
export const BASE_VARIABLE = 'API_CHANGESET_BASE';

export interface ChangesetInput {
  /** Report paths the merge base holds. */
  readonly reportsOnBase: readonly string[];
  /** Every path the pull request touches. */
  readonly changed: readonly string[];
  /** The paths that are new files. */
  readonly added: readonly string[];
}

export interface ChangesetVerdict {
  readonly ok: boolean;
  readonly message: string;
  readonly notice?: string;
}

/** RED stub, replaced by GREEN of #377. */
export const changesetVerdict: (input: ChangesetInput) => ChangesetVerdict = () => {
  throw new Error('not implemented');
};

/** RED stub, replaced by GREEN of #377. */
export const gitChangeset: (root: string, base: string) => ChangesetInput = () => {
  throw new Error('not implemented');
};

/** RED stub, replaced by GREEN of #377. */
export const main: (environment: Readonly<Record<string, string | undefined>>) => number = () => {
  throw new Error('not implemented');
};

if (argv[1] === import.meta.filename) {
  process.exitCode = main(env);
}
