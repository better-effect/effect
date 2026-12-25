export type TidyOutcome =
  | 'removed'
  | 'kept-dirty'
  | 'kept-unpushed'
  | 'kept-not-owned'
  | 'kept-in-use'
  | 'kept-recent'
  | 'kept-changes'
  | 'not-judged'
  | 'kept-unread';

export interface TidyNote {
  readonly path: string;
  readonly name: string;
  readonly outcome: TidyOutcome;
  readonly why: string;
  readonly merged?: boolean;
}
export type TidyNoter = (note: TidyNote) => void;

export function nameOfPath(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export function noteTidy(
  scope: { readonly note?: TidyNoter },
  input: {
    readonly path: string;
    readonly outcome: TidyOutcome;
    readonly why: string;
    readonly merged?: boolean;
  },
): void {
  scope.note?.({ ...input, name: nameOfPath(input.path) });
}
