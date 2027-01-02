import { notImplemented } from '@better-effect/kernel';
import type { NodeRecord } from '../../kit/ast.ts';
import type { GateEnv } from './gate-bindings.ts';
import type { GatePlan } from './gate.ts';

export const planSemaphore: (env: GateEnv, call: NodeRecord) => GatePlan | undefined =
  notImplemented;
