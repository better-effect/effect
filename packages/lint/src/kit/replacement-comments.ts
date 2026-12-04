export interface ReadComments {
  readonly comments: readonly string[];
  readonly complete: boolean;
}

export function commentsIn(_text: string): ReadComments {
  throw new Error('not implemented');
}
