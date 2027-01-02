import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { sayOnce } from '@better-effect/zf-job-contract';
import type { TrackerError } from '@better-effect/zf-model';
import { HEADER, membersOf } from './batch-record.ts';
import type { Entry } from './batch-record.ts';
import type { BatchContext } from './batch-member.ts';

export const DONE = 'Batch members released v1';
export function ledger(
  context: BatchContext,
  n: number,
): Op<readonly Entry[] | undefined, TrackerError> {
  return op<{ errors: TrackerError }>('batch-ledger')(async (ctx) => {
    const comments = (await ctx.use(context.ports.tracker.comments(n))).filter((c) => c.trusted);
    if (comments.some((c) => c.body === DONE)) return [];
    const records = comments.filter((c) => c.body.startsWith(`${HEADER}\n`));
    if (records.length === 0) return undefined;
    return records.length === 1 ? membersOf(records[0]?.body ?? '') : [];
  });
}
export function preserve(
  context: BatchContext,
  n: number,
  body: string,
): Op<boolean, TrackerError> {
  return op<{ errors: TrackerError }>('batch-preserve')(async (ctx) => {
    const entries = membersOf(body);
    if (entries.length === 0 || !context.pass.mayGoOn()) return false;
    if ((await ctx.use(ledger(context, n))) === undefined) {
      await ctx.use(
        sayOnce(context.ports, {
          item: n,
          firstLine: HEADER,
          lines: body.split(/\r?\n/u).slice(1, entries.length + 2),
        }),
      );
    }
    return JSON.stringify(entries) === JSON.stringify(await ctx.use(ledger(context, n)));
  });
}
