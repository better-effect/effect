import path from 'node:path';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
import type { HeavyQueue } from './queue.ts';
import type { HeavyKind } from './queue-state.ts';

export const HEAVY_PROGRAM = 'pnpm';
export const RSTEST_MARK = '/@rstest/';
export const LABEL_WORDS = 4;
export const DROPPED_TEXT = 'heavy-queue: dropped (stop)';

export interface QueuedOwner {
  readonly kind: HeavyKind;
  readonly slot: string;
  readonly issue: number;
  readonly cancelled: () => boolean;
  readonly claimedAt?: string | undefined;
  readonly background?: () => boolean;
  readonly beside?: boolean;
  readonly stepsApart?: boolean;
  readonly endsWithRunner?: boolean;
  readonly noteWait?: (waitMs: number, runMs: number) => Op<void, StateError>;
}

function claimedAtOf(owner: QueuedOwner): { readonly claimedAt?: number } {
  const at = Date.parse(owner.claimedAt ?? '');
  return Number.isNaN(at) ? {} : { claimedAt: at };
}

export function heavyOf(input: ExecInput): boolean {
  if (input.heavy !== undefined) return input.heavy;
  return (
    path.basename(input.command) === HEAVY_PROGRAM || input.args[0]?.includes(RSTEST_MARK) === true
  );
}

export function labelOf(input: ExecInput): string {
  if (input.logFile !== undefined && input.logFile !== '') return path.basename(input.logFile);
  return [input.command, ...input.args].slice(0, LABEL_WORDS).join(' ');
}

function kindOf(owner: QueuedOwner, input: ExecInput): HeavyKind {
  return owner.stepsApart === true && input.prepares === true ? 'prepare' : owner.kind;
}

export function queuedExec(queue: HeavyQueue, owner: QueuedOwner, exec: Exec): Exec {
  const sequence = {};
  return (input) => {
    if (!heavyOf(input)) return exec(input);
    const request = {
      kind: kindOf(owner, input),
      slot: owner.slot,
      issue: owner.issue,
      label: labelOf(input),
      sequence,
      ...claimedAtOf(owner),
      ...(input.gate === undefined ? {} : { gate: input.gate }),
      ...(input.follows === true ? { follows: true } : {}),
      ...(owner.background?.() === true ? { background: true } : {}),
      ...(owner.beside === true ? { beside: true } : {}),
      ...(owner.endsWithRunner === true ? { endsWithRunner: true } : {}),
    };
    const cancelled = (): boolean => owner.cancelled() || input.abort?.aborted === true;
    return op<{ errors: ExecError }>('queued-exec')(async (ctx) => {
      const queued = await ctx.use(queue.run(request, cancelled, exec(input)));
      if (queued.kind === 'ran') {
        if (owner.noteWait !== undefined) {
          await ctx.use(settle(owner.noteWait(queued.waitMs, queued.runMs)));
        }
        return queued.value;
      }
      return ctx.fail(
        new ExecError({
          message: DROPPED_TEXT,
          command: [input.command, ...input.args],
          reason: 'failed',
        }),
      );
    });
  };
}
