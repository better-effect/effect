// `lint:api/mirrors-tag` (PC-107).
import type { ApiFinding, ApiRule, PublicApi } from '../lint-api.ts';

/** One public type whose `@mirrors` tag names what it mirrors, under one export of one entry. */
export interface MirroredDeclaration {
  readonly packageName: string;
  /** The entry the export is reached through, as its key in the export map. */
  readonly subpath: string;
  /** The export name. */
  readonly name: string;
  readonly target: string;
  readonly file: string;
  readonly line: number;
}

/** The mirrored exports of every entry. */
export const mirroredDeclarations: (api: PublicApi) => readonly MirroredDeclaration[] = () => {
  throw new Error('not implemented');
};

/** True when the finding is about one of the mirrored exports. */
export const isExempt: (
  finding: ApiFinding,
  mirrored: readonly MirroredDeclaration[],
) => boolean = () => {
  throw new Error('not implemented');
};

/** The rule. */
export const mirrorsTag: ApiRule = {
  id: '',
  check: () => {
    throw new Error('not implemented');
  },
};
