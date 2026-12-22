import type { Op } from '@better-effect/kernel';
import { map } from '@better-effect/core';
import type {
  FollowUp,
  OrderInput,
  WorkOrder,
  StateError,
  RunRecord,
} from '@better-effect/zf-model';
import type { RunFiles } from '@better-effect/zf-state';
import { writeFollowUp } from './work-order.ts';

export interface RoundFollowUp {
  readonly kind: 'gate' | 'refused' | 'verified';
  readonly lines: readonly string[];
  readonly files: readonly OrderInput[];
  readonly effectsDone: number;
}

export function writeRoundFollowUp(
  files: RunFiles,
  order: WorkOrder,
  run: RunRecord,
  input: RoundFollowUp,
): Op<FollowUp, StateError> {
  const cause = (() => {
    if (input.kind === 'verified') return { kind: 'verified' as const, lines: input.lines };
    return input.kind === 'refused'
      ? ({ kind: 'refused', lines: input.lines, effectsDone: input.effectsDone } as const)
      : ({
          kind: 'gate',
          gate: input.lines[0] ?? 'gate',
          log: input.files[0]?.path ?? '',
          round: run.gateRounds,
        } as const);
  })();
  return map(writeFollowUp(files, order, cause), (made): FollowUp => ({
    kind: input.kind === 'verified' ? 'inputs' : 'gate',
    runId: run.runId,
    round: made.k,
    file: made.path,
  }));
}
