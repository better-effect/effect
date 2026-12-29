import { createHash } from 'node:crypto';
import { notImplemented, op } from '@better-effect/kernel';
import type { JobPassPorts } from '@better-effect/zf-job-contract';
import type { Op } from '@better-effect/kernel';
import { isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { BoardIssue, StateError } from '@better-effect/zf-model';
import type { Log, RunFolderPort } from '@better-effect/zf-ports';

export const JOB_MEMORY_FOLDER = 'job-memory';
export const TRIAGE_MEMORY_FILE = 'triage.json';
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
export interface MemoryPorts {
  readonly runs: Pick<RunFolderPort, 'read' | 'write'>;
  readonly log: Log;
}

export const EMPTY_MEMORY: TriageMemory = Object.freeze({
  version: 1,
  read: Object.freeze({}),
  sent: null,
});

export function digestOf(issue: Pick<BoardIssue, 'title' | 'body' | 'labels'>): string {
  const parts = JSON.stringify([issue.title, issue.body, issue.labels.toSorted()]);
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

function decoded(text: string): TriageMemory | undefined {
  const parsed = parseJson(text);
  if (parsed.kind !== 'ok' || !isRecord(parsed.value)) return undefined;
  const { version, read, sent } = parsed.value;
  if (version !== 1) return undefined;
  const runID = isRecord(sent) ? sent['runId'] : undefined;
  return {
    version,
    read: digestsOf(read),
    sent:
      isRecord(sent) && isString(runID) ? { runId: runID, items: digestsOf(sent['items']) } : null,
  };
}

export function readMemory(ports: MemoryPorts, dir: string): Op<TriageMemory, StateError> {
  return op<{ errors: StateError }>('triage-memory-read')(async (ctx) => {
    const text = await ctx.use(ports.runs.read(dir, TRIAGE_MEMORY_FILE));
    if (text === undefined) return EMPTY_MEMORY;
    const found = decoded(text);
    if (found === undefined)
      ports.log.event({ event: UNREADABLE_EVENT, detail: { job: 'triage' } });
    return found ?? EMPTY_MEMORY;
  });
}

export const storedMemory: (
  ports: Pick<JobPassPorts, 'store' | 'log'>,
) => Op<TriageMemory, StateError> = notImplemented;

export function settledReads(
  memory: TriageMemory,
  input: { readonly pool: readonly BoardIssue[]; readonly completed: boolean },
): Digests {
  const all = { ...memory.read, ...(input.completed ? memory.sent?.items : {}) };
  const waiting = new Set(input.pool.map((issue) => String(issue.number)));
  return Object.fromEntries(Object.entries(all).filter(([number]) => waiting.has(number)));
}

export function writeMemory(
  ports: MemoryPorts,
  dir: string,
  memory: TriageMemory,
): Op<void, StateError> {
  return op<{ errors: StateError }>('triage-memory-write')(async (ctx) => {
    const text = JSON.stringify(memory);
    if ((await ctx.use(ports.runs.read(dir, TRIAGE_MEMORY_FILE))) === text) return;
    await ctx.use(ports.runs.write(dir, TRIAGE_MEMORY_FILE, text));
  });
}
