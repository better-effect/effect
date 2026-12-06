export type SyncResult<A, E> =
  | { readonly kind: 'ok'; readonly value: A }
  | { readonly kind: 'failure'; readonly error: E; readonly errors?: readonly unknown[] }
  | { readonly kind: 'defect'; readonly defect: unknown; readonly errors?: readonly unknown[] };

export interface BorderConfigFields {
  readonly message: string;
  readonly file: string;
}

// eslint-disable-next-line @better-effect/no-name-class-mismatch -- RED stub: GREEN extends NamedError from @better-effect/core (#1985 option A)
export class BorderConfigError extends Error {
  declare readonly file: string;

  constructor(fields: BorderConfigFields) {
    super(fields.message);
    throw new TypeError('not implemented');
  }
}

export function readProjectFile(file: string): SyncResult<string | undefined, BorderConfigError> {
  throw new TypeError(`not implemented: ${file}`);
}

export function parseJsonText(text: string): SyncResult<unknown, BorderConfigError> {
  throw new TypeError(`not implemented: ${text}`);
}
