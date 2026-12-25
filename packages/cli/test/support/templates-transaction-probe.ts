export const FAKE_DATABASES = String.raw`
interface Faults {
  readonly begin?: Error;
  readonly commit?: Error;
  readonly rollback?: Error;
  readonly onCommit?: () => void;
  readonly onHandle?: (handle: unknown) => void;
}

async function inTransaction<H, T>(
  log: string[],
  faults: Faults,
  handle: H,
  work: (handle: H) => Promise<T>,
): Promise<T> {
  log.push('begin');
  if (faults.begin !== undefined) throw faults.begin;
  faults.onHandle?.(handle);
  let value: T;
  try {
    value = await work(handle);
  } catch (thrown) {
    log.push('rollback');
    throw faults.rollback ?? thrown;
  }
  log.push('commit');
  faults.onCommit?.();
  if (faults.commit !== undefined) throw faults.commit;
  return value;
}

interface KyselyDb {
  readonly label: string;
  readonly isTransaction: boolean;
  transaction(): { execute<T>(work: (handle: KyselyDb) => Promise<T>): Promise<T> };
}
interface DrizzleDb {
  readonly label: string;
  readonly rollback?: () => never;
  transaction<T>(work: (handle: DrizzleDb) => Promise<T>): Promise<T>;
}

const kyselyDb = (log: string[], faults: Faults, label: string): KyselyDb => ({
  label,
  isTransaction: label === 'tx',
  transaction: () => ({
    execute: <T>(work: (handle: KyselyDb) => Promise<T>): Promise<T> =>
      inTransaction(log, faults, kyselyDb(log, faults, 'tx'), work),
  }),
});
const rollbackOfHandle = (): never => {
  throw new Error('rollback');
};
const drizzleDb = (log: string[], faults: Faults, label: string): DrizzleDb => ({
  label,
  ...(label === 'tx' ? { rollback: rollbackOfHandle } : {}),
  transaction: <T>(work: (handle: DrizzleDb) => Promise<T>): Promise<T> =>
    inTransaction(log, faults, drizzleDb(log, faults, 'tx'), work),
});
`;

export const PROBE = String.raw`
import { idempotent, isTransient, NamedError, op, run } from '@better-effect/core';
import type { Idempotent, Op, Result } from '@better-effect/core';
import { transaction as drizzle } from './airlocks/drizzle.ts';
import { transaction as kysely } from './airlocks/kysely.ts';
import type { DatabaseFailure } from './airlocks/sql-failures.ts';

declare const process: { stdout: { write(text: string): void }; exit(code: number): never };

class Refused extends NamedError('Refused')<{ readonly message: string }> {}
${FAKE_DATABASES}
interface Deps<Db> {
  readonly db: Db;
  readonly tag: string;
}

interface Setup {
  readonly log: string[];
  readonly controller: AbortController;
  readonly seen: string[];
  readonly waits: number[];
  readonly conflicts: Error[];
}

type Act = (setup: Setup, fail: (error: Refused) => never, signal: AbortSignal) => Promise<string>;

interface Scenario {
  readonly faults?: (controller: AbortController, conflicts: Error[]) => Faults;
  readonly act?: Act;
  readonly abortedFirst?: boolean;
}

const reason = new Error('stop');
const refused = new Refused({ message: 'refused' });
const thrownByBody = new Error('boom');
const lost = Object.assign(new Error('connection lost'), { code: '08006' });

const scenarios: Readonly<Record<string, Scenario>> = {
  value: {},
  typedFailure: { act: async (_setup, fail) => fail(refused) },
  throws: { act: async () => { throw thrownByBody; } },
  abortWhileWaiting: {
    act: async (setup, _fail, signal) => {
      setTimeout(() => setup.controller.abort(reason), 0);
      await new Promise<never>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
      return 'late';
    },
  },
  abortedFirst: { abortedFirst: true },
  beginFails: { faults: () => ({ begin: lost }) },
  abortThenValue: {
    act: async (setup) => {
      setup.controller.abort(reason);
      return 'value';
    },
  },
  abortDuringCommit: { faults: (controller) => ({ onCommit: () => controller.abort(reason) }) },
  commitLost: { faults: () => ({ commit: lost }) },
  commitLostAborted: {
    faults: (controller) => ({ commit: lost, onCommit: () => controller.abort(reason) }),
  },
  commitConflict: {
    faults: (_controller, conflicts) => ({
      onCommit: () => {
        const conflict = Object.assign(new Error('could not serialize'), { code: '40001' });
        conflicts.push(conflict);
        throw conflict;
      },
    }),
  },
  rollbackFails: {
    faults: () => ({ rollback: lost }),
    act: async (_setup, fail) => fail(refused),
  },
};

function report(setup: Setup, result: Result<string, Refused | DatabaseFailure>) {
  const failure = result.kind === 'failure' ? result.error : undefined;
  const cause: unknown = failure === undefined ? undefined : Reflect.get(failure, 'cause');
  return {
    log: setup.log,
    seen: setup.seen,
    waits: setup.waits,
    kind: result.kind,
    value: result.kind === 'ok' ? result.value : undefined,
    name: failure?.name,
    sameFailure: failure === refused,
    sameDefect: result.kind === 'defect' && result.defect === thrownByBody,
    sameCause: cause !== undefined && (cause === lost || cause === setup.conflicts.at(-1)),
    transient: failure === undefined ? undefined : isTransient(failure),
  };
}

async function play<Db extends { readonly label: string }>(
  database: (log: string[], faults: Faults, label: string) => Db,
  wrap: (
    body: Op<string, Refused, Deps<Db>> & Idempotent,
  ) => Op<string, Refused | DatabaseFailure, Deps<Db>>,
  scenario: Scenario,
) {
  const controller = new AbortController();
  const setup: Setup = { log: [], controller, seen: [], waits: [], conflicts: [] };
  const faults = scenario.faults?.(controller, setup.conflicts) ?? {};
  const body = op<{ deps: Deps<Db>; errors: Refused }>('body')(async (ctx) => {
    setup.log.push('body');
    setup.seen.push(ctx.deps.db.label, ctx.deps.tag);
    if (scenario.act === undefined) return 'value';
    return await scenario.act(setup, (error) => ctx.fail(error), ctx.signal);
  });
  const pool = database(setup.log, faults, 'pool');
  const deps: Deps<Db> = { db: pool, tag: 'kept' };
  if (scenario.abortedFirst === true) setup.controller.abort(reason);
  const clock = {
    now: () => 0,
    sleep: async (ms: number, options?: { readonly signal?: AbortSignal | null | undefined }): Promise<void> => {
      setup.waits.push(ms);
      options?.signal?.throwIfAborted();
    },
  };
  const result = await run(wrap(idempotent(body)), deps, {
    signal: setup.controller.signal,
    clock,
    random: () => 1,
  });
  return { ...report(setup, result), callerDepsKept: deps.db === pool && deps.tag === 'kept' };
}

const results: Record<string, unknown> = {};
for (const [id, scenario] of Object.entries(scenarios)) {
  results['kysely:' + id] = await play(kyselyDb, (body) => kysely(body), scenario);
  results['drizzle:' + id] = await play(drizzleDb, (body) => drizzle(body), scenario);
}
process.stdout.write(JSON.stringify(results));
process.exit(0);
`;
