import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { JobFault, JobPass, JobPassPorts } from '@better-effect/zf-job-contract';
import { DAY_MS, tried } from '@better-effect/zf-model';
import type { BoardIssue, TrackerComment } from '@better-effect/zf-model';
import { mayOf } from '@better-effect/zf-ports';
import { recordOf } from './record.ts';
import type { IssueRecord } from './record.ts';
import { stagesOf } from './signs.ts';

export interface Walked {
  readonly comments: ReadonlyMap<number, readonly TrackerComment[]>;
  readonly set: readonly BoardIssue[];
  readonly records: ReadonlyMap<number, IssueRecord>;
  readonly read: number;
  readonly unread: ReadonlySet<number>;
}

interface WalkInput {
  readonly issues: readonly BoardIssue[];
  readonly held: Readonly<Record<string, IssueRecord>>;
  readonly pass: JobPass;
}

const BATCH = 50;
const TOUCHED_MS = 7 * DAY_MS;

const timeOf = (issue: BoardIssue): number =>
  issue.updatedAt === undefined ? Number.MAX_SAFE_INTEGER : Date.parse(issue.updatedAt);

function batchOf(ports: JobPassPorts, numbers: readonly number[]) {
  return op<{ errors: JobFault }>('heal-batch')(async (ctx) => {
    const { heldItems } = ports.tracker;
    if (heldItems === undefined) return new Map<number, readonly TrackerComment[]>();
    const items = await ctx.use(tried(heldItems(numbers)));
    return new Map(
      items.ok
        ? [...items.value].flatMap(([number, { comments }]) =>
            comments === undefined ? [] : [[number, comments] as const],
          )
        : [],
    );
  });
}

export function walk(ports: JobPassPorts, input: WalkInput): Op<Walked, JobFault> {
  return op<{ errors: JobFault }>('heal-walk')(async (ctx): Promise<Walked> => {
    const now = ports.clock.now();
    const set = input.issues.filter(
      (issue) => stagesOf(issue.labels).length > 0 && !(now - timeOf(issue) > TOUCHED_MS),
    );
    const collected = new Map<number, readonly TrackerComment[]>();
    const records = new Map<number, IssueRecord>();
    for (const issue of set) {
      const held = input.held[String(issue.number)];
      if (held !== undefined) records.set(issue.number, held);
    }
    const stale = set
      .filter((issue) => {
        const updatedAt = records.get(issue.number)?.updatedAt;
        return issue.updatedAt === undefined || updatedAt !== issue.updatedAt;
      })
      .toSorted((a, b) => timeOf(b) - timeOf(a));
    const unread = new Set(stale.map((issue) => issue.number));
    for (let from = 0; from < stale.length && input.pass.mayGoOn(); from += BATCH) {
      const batch = stale.slice(from, from + BATCH);
      const known = await ctx.use(
        batchOf(
          ports,
          batch.map((issue) => issue.number),
        ),
      );
      for (const { number, updatedAt } of batch) {
        let comments = known.get(number);
        if (comments === undefined) {
          const alone = await ctx.use(tried(mayOf(ports.tracker).comments(number)));
          comments = alone.ok ? alone.value : undefined;
        }
        if (comments === undefined) continue;
        unread.delete(number);
        collected.set(number, comments);
        const before = records.get(number);
        records.set(number, recordOf({ number, updatedAt, comments, before, now }));
      }
    }
    return { set, records, comments: collected, read: stale.length - unread.size, unread };
  });
}
