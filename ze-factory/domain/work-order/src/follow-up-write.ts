import type { Op } from '@better-effect/kernel';
import { map } from '@better-effect/core';
import type {
  FollowUp,
  OrderInput,
  RoundGate,
  WorkOrder,
  StateError,
  RunRecord,
} from '@better-effect/zf-model';
import type { RunFiles } from '@better-effect/zf-state';
import { writeFollowUp } from './order-write.ts';

export interface RoundFollowUp {
  readonly kind: 'gate' | 'refused';
  readonly lines: readonly string[];
  readonly files: readonly OrderInput[];
  readonly effectsDone: number;
  readonly gate?: RoundGate;
}

export function writeRoundFollowUp(
  files: RunFiles,
  order: WorkOrder,
  run: RunRecord,
  input: RoundFollowUp,
): Op<FollowUp, StateError> {
  const cause =
    input.kind === 'refused'
      ? ({ kind: 'refused', lines: input.lines, effectsDone: input.effectsDone } as const)
      : ({
          kind: 'gate',
          gate: input.lines[0] ?? 'gate',
          log: input.files[0]?.path ?? '',
          round: run.gateRounds,
        } as const);
  return map(writeFollowUp(files, order, cause), (made): FollowUp => ({
    kind: 'gate',
    runId: run.runId,
    round: made.k,
    file: made.path,
  }));
}
