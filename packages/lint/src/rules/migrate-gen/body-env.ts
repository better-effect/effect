import type { NodeRecord } from '../../kit/ast.ts';
import type { PipeUse } from '../migrate-pipe.ts';
import type { FailureScope } from './failure.ts';
import type { SiteLookup } from './site.ts';
import type { SpecState } from './spec.ts';

/** Result of analysing one generator site. */
export type Analysis =
  | { readonly kind: 'manual'; readonly nodes: readonly NodeRecord[] }
  | { readonly kind: 'pending' }
  /** The spec would read a callee that is not an op yet (T-1580): the site keeps its text. */
  | { readonly kind: 'pendingSpec' }
  | { readonly kind: 'ok'; readonly state: SpecState; readonly body: string };

/** What the analysis needs from the rule. */
export interface BodyEnv extends FailureScope {
  /** Names whose `yield*` reads a memoised function: listed by `memoExports` or a same-file cache construction. */
  readonly memos: ReadonlySet<string>;
  /** Imported names that already are ops, as the CLI importer scan reads them; undefined when there is no such scan. */
  readonly opImports: ReadonlySet<string> | undefined;
  lookup(call: NodeRecord): SiteLookup;
  analyze(call: NodeRecord): Analysis;
  /** What the pipe rule makes of a call: a yield operand that is a pipeline has to be unfolded before it is read (T-1403). */
  pipeUse(call: NodeRecord): PipeUse;
}
