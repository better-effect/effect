import { createHash } from 'node:crypto';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord, isString } from '@better-effect/kernel/guards';
import type { JobPassPorts } from '@better-effect/zf-job-contract';
import type { BoardIssue, StateError } from '@better-effect/zf-model';

export const UNREADABLE_EVENT = 'job-store-unreadable';
const DIGEST_LENGTH = 16;
const DIGEST = Object.freeze(/^[0-9a-f]{16}$/u);
const NUMBER = Object.freeze(/^[1-9]\d*$/u);

export type Digests = Readonly<Record<string, string>>;
export interface TriageMemory {
  readonly version: 1;
  readonly read: Digests;
  readonly sent: { readonly runId: string; readonly items: Digests } | null;
}
export type MemoryPorts = Pick<JobPassPorts, 'store' | 'log'>;

export const EMPTY_MEMORY: TriageMemory = Object.freeze({
  version: 1,
  read: Object.freeze({}),
  sent: null,
});

export function digestOf(
  issue: Pick<BoardIssue, 'title' | 'body' | 'labels' | 'comments' | 'updatedAt'>,
  evidence?: string,
): string {
  const values = [issue.title, issue.body, issue.labels.toSorted()];
  if (evidence !== undefined)
    values.push(JSON.stringify([issue.comments, issue.updatedAt, evidence]));
  const parts = JSON.stringify(values);
  return createHash('sha256').update(parts).digest('hex').slice(0, DIGEST_LENGTH);
}

function digestsOf(found: unknown): Digests {
  if (!isRecord(found)) return {};
  return Object.fromEntries(
    Object.entries(found).flatMap(([key, item]) =>
      NUMBER.test(key) && isString(item) && DIGEST.test(item) ? [[key, item]] : [],
    ),
  );
}

function decoded(value: unknown): TriageMemory | undefined {
  if (!isRecord(value)) return undefined;
  const { version, read, sent } = value;
  if (version !== 1) return undefined;
  const runID = isRecord(sent) ? sent['runId'] : undefined;
  return {
    version,
    read: digestsOf(read),
    sent:
      isRecord(sent) && isString(runID) ? { runId: runID, items: digestsOf(sent['items']) } : null,
  };
}

export function storedMemory(ports: MemoryPorts): Op<TriageMemory, StateError> {
  return op<{ errors: StateError }>('triage-memory-read')(async (ctx) => {
    const value = await ctx.use(ports.store.read());
    if (value === undefined) return EMPTY_MEMORY;
    const found = decoded(value);
    if (found === undefined)
      ports.log.event({ event: UNREADABLE_EVENT, detail: { job: 'triage' } });
    return found ?? EMPTY_MEMORY;
  });
}

export function settledReads(
  memory: TriageMemory,
  input: { readonly pool: readonly BoardIssue[]; readonly completed: boolean },
): Digests {
  const all = { ...memory.read, ...(input.completed ? memory.sent?.items : {}) };
  const waiting = new Set(input.pool.map((issue) => String(issue.number)));
  return Object.fromEntries(Object.entries(all).filter(([number]) => waiting.has(number)));
}
