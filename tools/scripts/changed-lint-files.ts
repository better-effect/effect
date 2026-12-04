export const DEFAULT_BASE = 'origin/main';
export const EXIT_FINDINGS = 1;
export const EXIT_SETUP = 2;
export const IN_SCOPE: Readonly<RegExp> = Object.freeze(
  /^(?:packages\/[^/]+\/(?:src|test)|tools\/scripts)\/.+\.ts$/,
);
export const DATA_FOLDER: Readonly<RegExp> = Object.freeze(/(?:^|\/)fixtures\//);

export type ChangedFiles =
  | { readonly ok: true; readonly files: readonly string[] }
  | { readonly ok: false; readonly reason: string };

export const inScope: (file: string) => boolean = () => {
  throw new Error('not implemented');
};

export const changedFiles: (
  root: string,
  base: string,
  environment: Readonly<Record<string, string | undefined>>,
) => ChangedFiles = () => {
  throw new Error('not implemented');
};
