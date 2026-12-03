import type { PublicApi } from './lint-api.ts';

/** One public name: an export of an entry, or a member of an exported type or value. */
export interface PublicName {
  readonly name: string;
  /** Path of the declaring file, relative to the root, with `/` separators. */
  readonly file: string;
  /** 1-based line of the declared name. */
  readonly line: number;
}

/** The public names of every entry, each once per written declaration. */
export const publicNames: (api: PublicApi) => readonly PublicName[] = () => {
  throw new Error('not implemented');
};
