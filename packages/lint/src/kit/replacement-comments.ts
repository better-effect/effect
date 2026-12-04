export interface ReadComments {
  readonly comments: readonly string[];
  readonly complete: boolean;
}

export const commentsIn: (text: string) => ReadComments = () => {
  throw new Error('not implemented');
};
