import type { NodeRecord } from '../../kit/ast.ts';
import type { MemoNames } from '../migrate-cache/memo-names.ts';
import type { PipeUse } from '../migrate-pipe.ts';
import type { FailureScope } from './failure.ts';
import type { SiteLookup } from './site.ts';
import type { SpecState } from './spec.ts';

export type Analysis =
  | { readonly kind: 'manual'; readonly nodes: readonly NodeRecord[] }
  | { readonly kind: 'pending' }
  | { readonly kind: 'pendingSpec'; readonly callees: readonly string[] }
  | { readonly kind: 'ok'; readonly state: SpecState; readonly body: string };

export interface BodyEnv extends FailureScope {
  readonly memos: ReadonlySet<string>;
  readonly memoNames: MemoNames;
  readonly opImports: ReadonlySet<string> | undefined;
  lookup: (call: NodeRecord) => SiteLookup;
  analyze: (call: NodeRecord) => Analysis;
  pipeUse: (call: NodeRecord) => PipeUse;
  raisesOneErrorClass: (operand: NodeRecord) => boolean;
}
