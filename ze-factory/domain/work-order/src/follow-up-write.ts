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
import type { FollowUpCause } from './follow-up-text.ts';
import { writeFollowUp } from './order-write.ts';

export interface RoundFollowUp {
  readonly kind: 'gate' | 'refused' | 'verified';
  readonly lines: readonly string[];
  readonly files: readonly OrderInput[];
  readonly effectsDone: number;
  readonly gate?: RoundGate;
}

function causeOf(run: RunRecord, input: RoundFollowUp): FollowUpCause {
  if (input.kind === 'verified') return { kind: 'verified', lines: input.lines };
  if (input.kind === 'refused') {
    return { kind: 'refused', lines: input.lines, effectsDone: input.effectsDone };
  }
  const findings = input.gate?.findings ?? [
    { what: input.lines.join(' '), logs: input.files.map((file) => file.path), exit: undefined },
  ];
  return {
    kind: 'gate',
    gate: input.gate?.name ?? 'gate',
    round: run.gateRounds,
    findings,
    effectsDone: input.effectsDone,
    head: run.proposal?.head,
  };
}

export function writeRoundFollowUp(
  files: RunFiles,
  order: WorkOrder,
  run: RunRecord,
  input: RoundFollowUp,
): Op<FollowUp, StateError> {
  const cause = causeOf(run, input);
  return map(writeFollowUp(files, order, cause), (made): FollowUp => ({
    kind: input.kind === 'verified' ? 'inputs' : input.kind,
    runId: run.runId,
    round: made.k,
    file: made.path,
  }));
}
