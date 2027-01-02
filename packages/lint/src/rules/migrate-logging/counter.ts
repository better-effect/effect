import { notImplemented } from '@better-effect/kernel';
import type { NodeRecord } from '../../kit/ast.ts';
import type { GateEnv } from '../migrate-concurrency/gate-bindings.ts';
import type { GateEdit } from '../migrate-concurrency/gate.ts';

export interface CounterEnv extends GateEnv {
  readonly filename: string;
}

export type CounterMethod = 'createCounter' | 'createUpDownCounter';

export type CounterPlan =
  | { readonly kind: 'auto'; readonly method: CounterMethod; readonly edits: readonly GateEdit[] }
  | { readonly kind: 'pending' }
  | {
      readonly kind: 'manual';
      readonly name: string;
      readonly reason: string;
      readonly method: CounterMethod | undefined;
    }
  | { readonly kind: 'stray'; readonly name: string };

export const planCounter: (env: CounterEnv, call: NodeRecord) => CounterPlan | undefined =
  notImplemented;

export const isOwnedMetricCall: (env: CounterEnv, call: NodeRecord) => boolean = notImplemented;
