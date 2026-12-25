import { FAKE_DATABASES } from './templates-transaction-probe.ts';

export const RETRY_TYPES = String.raw`
import { idempotent, op } from '@better-effect/core';
import { transaction as drizzle } from './airlocks/drizzle.ts';
import { transaction as kysely } from './airlocks/kysely.ts';

interface KyselyHandle {
  transaction(): { execute<T>(work: (handle: KyselyHandle) => Promise<T>): Promise<T> };
}
interface DrizzleHandle {
  transaction<T>(work: (handle: DrizzleHandle) => Promise<T>): Promise<T>;
}

const kyselyBody = op<{ deps: { readonly db: KyselyHandle } }>('kyselyBody')(async () => 1);
const drizzleBody = op<{ deps: { readonly db: DrizzleHandle } }>('drizzleBody')(async () => 1);

kysely(idempotent(kyselyBody));
drizzle(idempotent(drizzleBody));

// @ts-expect-error an unmarked body is refused
kysely(kyselyBody);
// @ts-expect-error an unmarked body is refused
drizzle(drizzleBody);
`;

export const RETRY_PROBE = String.raw`
import { idempotent, op, run } from '@better-effect/core';
import type { Idempotent, Op } from '@better-effect/core';
import { transaction as drizzle } from './airlocks/drizzle.ts';
import { transaction as kysely } from './airlocks/kysely.ts';
import { pg } from './airlocks/pg.ts';
import type { DatabaseFailure } from './airlocks/sql-failures.ts';

declare const process: { stdout: { write(text: string): void }; exit(code: number): never };
${FAKE_DATABASES}
interface Deps<Db> {
  readonly db: Db;
}
type Body<Db> = Op<string, DatabaseFailure, Deps<Db>>;

interface Scenario {
  readonly second?: string;
  readonly mode?: 'unmarked' | 'abort' | 'nested' | 'foreign' | 'trap';
  readonly draw?: number;
}

const scenarios: Readonly<Record<string, Scenario>> = {
  deadlockOnce: { second: '40P01' },
  unmarked: { second: '40P01', mode: 'unmarked' },
  abortInWait: { second: '40P01', mode: 'abort', draw: 0.125 },
  nested: { second: '40P01', mode: 'nested' },
  foreignHandle: { second: '40P01', mode: 'foreign' },
  trappedHandle: { mode: 'trap' },
  statementTimeout: { second: '57014' },
};

const trap = (): never => {
  throw new Error('trap');
};

async function play<Db extends object>(
  database: (log: string[], faults: Faults, label: string) => Db,
  wrap: (body: Body<Db> & Idempotent) => Body<Db>,
  scenario: Scenario,
) {
  const log: string[] = [];
  const waits: number[] = [];
  const attempts: number[] = [];
  const opened: unknown[] = [];
  const handles: boolean[] = [];
  const controller = new AbortController();
  const code = scenario.second;
  const faults = code === undefined ? [] : [Object.assign(new Error(code), { code })];
  const statement = (name: string, queue: Error[]) =>
    pg(async () => {
      log.push(name);
      const fault = queue.shift();
      if (fault !== undefined) throw fault;
    });
  const plain = op<{ deps: Deps<Db>; errors: DatabaseFailure }>('body')(async (ctx) => {
    attempts.push(ctx.attempt);
    handles.push(ctx.deps.db === opened.at(-1));
    await ctx.use(statement('s1', []));
    await ctx.use(statement('s2', faults));
    return 'value';
  });
  const outer = op<{ deps: Deps<Db>; errors: DatabaseFailure }>('outer')(async (ctx) => {
    log.push('outer');
    return await ctx.use(wrap(idempotent(plain)));
  });
  // @ts-expect-error an unmarked body is refused
  const forced = (): Body<Db> => wrap(plain);
  const tested =
    scenario.mode === 'unmarked'
      ? forced()
      : wrap(idempotent(scenario.mode === 'nested' ? outer : plain));
  const faultsOfDatabase: Faults = { onHandle: (handle) => opened.push(handle) };
  const made = database(log, faultsOfDatabase, scenario.mode === 'foreign' ? 'tx' : 'pool');
  const db = scenario.mode === 'trap' ? new Proxy(made, { get: trap }) : made;
  const clock = {
    now: () => 0,
    sleep: async (ms: number, options?: { readonly signal?: AbortSignal | null | undefined }): Promise<void> => {
      waits.push(ms);
      if (scenario.mode === 'abort') controller.abort(new Error('stop'));
      options?.signal?.throwIfAborted();
    },
  };
  const random = (): number => scenario.draw ?? 1;
  const result = await run(tested, { db }, { signal: controller.signal, clock, random });
  return {
    log: log.join(' '),
    waits,
    attempts,
    handles,
    kind: result.kind,
    value: result.kind === 'ok' ? result.value : undefined,
    name: result.kind === 'failure' ? result.error.name : undefined,
  };
}

const results: Record<string, unknown> = {};
for (const [id, scenario] of Object.entries(scenarios)) {
  results['kysely:' + id] = await play(kyselyDb, (body) => kysely(body), scenario);
  results['drizzle:' + id] = await play(drizzleDb, (body) => drizzle(body), scenario);
}
process.stdout.write(JSON.stringify(results));
process.exit(0);
`;
