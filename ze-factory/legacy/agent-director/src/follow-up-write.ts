import type { Op } from '@better-effect/kernel';
import { map } from '@better-effect/core';
import type { OrderInput, WorkOrder } from './documents.ts';
import type { StateError } from './errors.ts';
import type { RunRecord } from './model.ts';
import type { RunFiles } from './run-files.ts';
import { writeFollowUp } from './work-order.ts';

export type FollowUp =
  | {
      readonly kind: 'inputs' | 'gate';
      readonly runId: string;
      readonly round: number;
      readonly file: string;
    }
  | {
      readonly kind: 'nudge';
      readonly runId: string;
      readonly nudge: number;
      readonly resultFile: string;
    };

export interface RoundFollowUp {
  readonly kind: 'gate' | 'refused';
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
