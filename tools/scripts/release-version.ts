/** One literal that repeats the group version in a source file. */
export interface VersionConstant {
  readonly file: string;
  readonly name: string;
  readonly version: string;
}

/** Bumps the versions of the workspace under `root`. */
export type VersionRunner = (root: string) => void;

/** The version every public package under `packages/` holds; throws when they differ. */
export const readGroupVersion: (root: string) => string = () => {
  throw new Error('not implemented');
};

/** Every version literal of the literal sites under `root`. */
export const readVersionConstants: (root: string) => readonly VersionConstant[] = () => {
  throw new Error('not implemented');
};

/** Rewrites every version literal to `version`; returns the changed files. */
export const syncVersionConstants: (root: string, version: string) => readonly string[] = () => {
  throw new Error('not implemented');
};

/** The pending changeset files that declare a major bump. */
export const majorChangesets: (root: string) => readonly string[] = () => {
  throw new Error('not implemented');
};

/** Runs `changeset version` in `root`. */
export const runChangesetVersion: VersionRunner = () => {
  throw new Error('not implemented');
};

/** One release run: preconditions, version runner, literal sync; returns the new group version. */
export const releaseVersion: (root: string, run?: VersionRunner) => string = () => {
  throw new Error('not implemented');
};

/** The one-time move from 0.1.0 to the first alpha version; returns the changed files. */
export const bootstrapAlpha: (root: string) => readonly string[] = () => {
  throw new Error('not implemented');
};
