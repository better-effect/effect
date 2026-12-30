import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { mayOf } from '@better-effect/zf-ports';
import { tried } from '@better-effect/zf-model';
import { startComment } from '@better-effect/zf-process-rules';
import type { SlotLine, StartLineFields } from '@better-effect/zf-process-rules';
import { isoStamp } from './sweep-log.ts';
import type { SweepDeps } from './sweep-log.ts';

export const START_BEAT_EVENT = 'start-beat';
export const START_BEAT_FAILED = 'start-beat-failed';

export type StartBeatResult =
  | { readonly kind: 'edited'; readonly id: number }
  | {
      readonly kind: 'skipped';
      readonly why: 'no-start-comment' | 'ended' | 'no-start-fields' | 'comment-gone';
    }
  | {
      readonly kind: 'failed';
      readonly id: number;
      readonly why: string;
      readonly gone: boolean;
    };

export interface StartBeatInput {
  readonly fields: StartLineFields | undefined;
  readonly lines: readonly SlotLine[];
  readonly now: number;
  readonly gone: boolean;
}

export function beatStartLine(deps: SweepDeps, input: StartBeatInput): Op<StartBeatResult> {
  return op('start-beat-line')(async (ctx): Promise<StartBeatResult> => {
    const { sweepLog } = deps.book.get();
    const id = sweepLog.startCommentId;
    if (id === null) return { kind: 'skipped', why: 'no-start-comment' };
    if (sweepLog.endCommentId !== null) return { kind: 'skipped', why: 'ended' };
    if (input.fields === undefined) return { kind: 'skipped', why: 'no-start-fields' };
    if (input.gone) return { kind: 'skipped', why: 'comment-gone' };
    const body = startComment({ ...input.fields, beat: isoStamp(input.now) }, input.lines);
    const edited = await ctx.use(tried(mayOf(deps.tracker).editComment(id, body)));
    if (edited.ok) {
      deps.log.event({
        event: START_BEAT_EVENT,
        detail: { comment: id, slots: input.lines.length },
      });
      return { kind: 'edited', id };
    }
    const { class: failure, message, status } = edited.error;
    deps.log.event({
      event: START_BEAT_FAILED,
      detail: { comment: id, class: failure, status: status ?? null, why: message },
    });
    return { kind: 'failed', id, why: message, gone: status === 404 };
  });
}
