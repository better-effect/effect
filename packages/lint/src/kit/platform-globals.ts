import type { Context } from '@oxlint/plugins';
import type { NodeRecord } from './ast.ts';

export interface GlobalRoot {
  readonly node: NodeRecord;
  readonly global: string;
}

export type GlobalScope = NonNullable<Context['sourceCode']['scopeManager']['globalScope']>;

export const globalRoots: (
  globalScope: GlobalScope,
  names: ReadonlySet<string>,
) => readonly GlobalRoot[] = () => {
  throw new Error('not implemented');
};

export const isWriteOnly: (node: NodeRecord) => boolean = () => {
  throw new Error('not implemented');
};
