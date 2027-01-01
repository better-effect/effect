import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { InitialOrder, ComparisonPort, WordingChange } from '@better-effect/zf-job-contract';
import { attempt, RUN_FILES, startedAtOf } from '@better-effect/zf-model';
import type { StateError } from '@better-effect/zf-model';
import { parseWorkOrder } from '@better-effect/zf-work-order';
import type { JobPorts } from './job-kit.ts';
import { offlineEngine, offlineFault } from './offline-engine.ts';
import { changeQuestions, readArchive } from './archived-input.ts';
import { summary } from './initial-orders.ts';

interface PassDir {
  readonly runDir: string;
  readonly runId: string;
}
type Engine = NonNullable<ReturnType<typeof offlineEngine>>;
function dirOf(input: PassDir, run: string): string | undefined {
  if (!input.runDir.endsWith(input.runId) || !/^[-\w.]+\/[-\w.]+\/[-\w.]+@\d{8}T\d{6}Z$/u.test(run))
    return undefined;
  if (run.split('/').some((s) => s === '.' || s === '..')) return undefined;
  return input.runDir.slice(0, -input.runId.length) + run;
}
function verifiedOrder(text: string, dir: string, order: InitialOrder, repository: string) {
  const found = parseWorkOrder(text);
  if (
    found?.runDir !== dir ||
    found.runId !== order.runId ||
    found.round !== 1 ||
    found.repository !== repository
  )
    return undefined;
  if (!['plan', 'red', 'green'].includes(found.state) || startedAtOf(found.runId) !== order.started)
    return undefined;
  if (found.inputs.some((f) => f.path.endsWith('/inputs/resumed-worktree.md'))) return undefined;
  return found;
}
function archiveInput(
  ports: JobPorts,
  input: PassDir,
  order: InitialOrder,
  edit: WordingChange | undefined,
): Op<string | undefined, StateError> {
  return op<{ errors: StateError }>('replay-input')(async (ctx) => {
    const dir = dirOf(input, order.runId);
    if (
      dir === undefined ||
      order.fingerprint === undefined ||
      !/^[a-f0-9]{40}$/u.test(order.revision)
    )
      return undefined;
    const { runs } = ports.files;
    const data = await ctx.use(runs.readSafe(dir, RUN_FILES.order, Number.MAX_SAFE_INTEGER));
    if (data.kind !== 'text') return undefined;
    const found = verifiedOrder(data.text, dir, order, ports.facts.repository);
    if (!found) return undefined;
    const original = await ctx.use(readArchive(runs, dir, found));
    if (!original || !isDeepStrictEqual(summary(found, order.started, original.fingerprint), order))
      return undefined;
    const files = edit ? changeQuestions(original.files, edit) : original.files;
    if (!files) return undefined;
    return JSON.stringify({ original: original.original, files });
  });
}
function execute(
  ports: JobPorts,
  input: PassDir,
  engine: Engine,
  order: InitialOrder,
  body: string,
): Op<string | undefined, StateError> {
  return op<{ errors: StateError }>('historical-snapshot')(async (ctx) => {
    const snapshot = join(input.runDir, `snapshot-${randomUUID()}.tar`);
    if (snapshot.includes(',')) return undefined;
    let released = false;
    let answer: string | undefined;
    try {
      if (!ports.archiveSnapshot)
        return ctx.fail(offlineFault('Snapshot adapter missing', snapshot));
      const archived = await ctx.use(attempt(ports.archiveSnapshot(order.revision, snapshot)));
      if (archived.kind === 'ok') answer = await ctx.use(engine.author(ports.exec, snapshot, body));
      else if (!archived.error.stderr.includes('not a valid object'))
        return ctx.fail(offlineFault('Snapshot failed', snapshot));
    } finally {
      const removed = await settle(ports.files.runs.remove(snapshot))({});
      released = removed.kind === 'ok' && removed.value.kind === 'ok';
      if (!released) ports.log.event({ event: 'snapshot-cleanup-failed', detail: { snapshot } });
    }
    if (!released) return ctx.fail(offlineFault('Snapshot cleanup failed', snapshot));
    return answer;
  });
}
function perform(ports: JobPorts, input: PassDir, engine: Engine): ComparisonPort['perform'] {
  return ({ order, edit }) =>
    op<{ errors: StateError }>('offline-attempt')(async (ctx) => {
      const body = await ctx.use(archiveInput(ports, input, order, edit));
      if (body === undefined)
        return {
          kind: 'excluded' as const,
          reason: 'Original order, inputs or wording unavailable',
        };
      const output = await ctx.use(execute(ports, input, engine, order, body));
      if (output === undefined)
        return {
          kind: 'excluded' as const,
          reason: 'Offline author or historical snapshot unavailable',
        };
      return {
        kind: 'done' as const,
        environment: `${engine.revision}:${order.revision}:${String(order.fingerprint)}`,
        output,
      };
    });
}
export function comparisonIn(ports: JobPorts, input: PassDir): ComparisonPort | undefined {
  const engine = ports.offline ? offlineEngine(ports.offline) : undefined;
  if (!engine || !ports.offlineExec || !ports.archiveSnapshot) return undefined;
  const isolated = { ...ports, exec: ports.offlineExec };
  return {
    revision: engine.revision,
    flip: engine.flip,
    perform: perform(isolated, input, engine),
    evaluate: (request) => engine.judge(isolated.exec, request),
  };
}
