import { notImplemented } from '@better-effect/kernel';
import type { SourceCode } from '@oxlint/plugins';
import type { NodeRecord } from '../../kit/ast.ts';
import type { Edit } from '../../kit/edits.ts';
import type { EffectBinding } from '../../kit/effect-bindings.ts';

export interface CounterEnv {
  readonly sourceCode: SourceCode;
  readonly filename: string;
  readonly bindings: ReadonlyMap<string, EffectBinding>;
}

export type CounterMethod = 'createCounter' | 'createUpDownCounter';

export type CounterPlan =
  | { readonly messageId: 'pendingInner' }
  | { readonly messageId: 'manualMetricUpdate'; readonly name: string }
  | {
      readonly messageId: 'manualCounter';
      readonly name: string;
      readonly reason: string;
      readonly method: CounterMethod;
    }
  | { readonly messageId: 'manualCounterKind'; readonly name: string; readonly reason: string }
  | {
      readonly messageId: 'autoCounter';
      readonly method: CounterMethod;
      readonly edits: readonly Edit[];
    };

export const planCounter: (env: CounterEnv, call: NodeRecord) => CounterPlan | undefined =
  notImplemented;

export const isOwnedMetricCall: (env: CounterEnv, call: NodeRecord) => boolean = notImplemented;
