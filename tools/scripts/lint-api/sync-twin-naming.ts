// `lint:api/sync-twin-naming` (PC-031, PC-027).
import type ts from 'typescript';
import type { ApiRule, PublicApi } from '../lint-api.ts';

/** One name under which a consumer can call something. */
export interface PublicCallable {
  /** The public name: an export, or `<export>.<member>`. */
  readonly name: string;
  /** The declared name of the member, or of the export itself; it may hold a dot. */
  readonly member: string;
  readonly file: string;
  readonly line: number;
  readonly signatures: readonly ts.Signature[];
}

/** Every public name of a callable: exports, instance members and static members, once each. */
export const publicCallables: (api: PublicApi) => readonly PublicCallable[] = () => {
  throw new Error('not implemented');
};

/** The rule. */
export const syncTwinNaming: ApiRule = {
  id: '',
  check: () => {
    throw new Error('not implemented');
  },
};
