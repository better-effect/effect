import { KYSELY_SHAPE } from './templates-transaction-fakes.ts';

const TYPES_HEAD = String.raw`
import { idempotent, op } from '@better-effect/core';
import { transaction as drizzle } from './airlocks/drizzle.ts';
import { transaction as kysely } from './airlocks/kysely.ts';
${KYSELY_SHAPE}
interface KyselyHandle extends KyselyShape<KyselyHandle> {}
interface DrizzleHandle {
  transaction<T>(work: (handle: DrizzleHandle) => Promise<T>): Promise<T>;
}

const kyselyBody = op<{ deps: { readonly db: KyselyHandle } }>('kyselyBody')(async () => 1);
const drizzleBody = op<{ deps: { readonly db: DrizzleHandle } }>('drizzleBody')(async () => 1);
`;

export const RETRY_TYPES = String.raw`${TYPES_HEAD}
kysely(idempotent(kyselyBody));
drizzle(idempotent(drizzleBody));

// @ts-expect-error an unmarked body is refused
kysely(kyselyBody);
// @ts-expect-error an unmarked body is refused
drizzle(drizzleBody);
`;

export const ONCE_TYPES = String.raw`${TYPES_HEAD}
import type { ErrorOf, Op } from '@better-effect/core';
import type { TransactionWithoutRetry as DrizzleOnce } from './airlocks/drizzle.ts';
import type { TransactionWithoutRetry as KyselyOnce } from './airlocks/kysely.ts';
import type { DatabaseFailure } from './airlocks/sql-failures.ts';

const drizzleOnce: DrizzleOnce = { retryOnError: false };
const kyselyOnce: KyselyOnce = { retryOnError: false };

type FromKysely = Op<number, DatabaseFailure, { readonly db: KyselyHandle }>;
type FromDrizzle = Op<number, DatabaseFailure, { readonly db: DrizzleHandle }>;

export const bareKysely: FromKysely = kysely(kyselyBody, { retryOnError: false });
export const bareDrizzle: FromDrizzle = drizzle(drizzleBody, { retryOnError: false });
export const markedKysely: FromKysely = kysely(idempotent(kyselyBody), kyselyOnce);
export const markedDrizzle: FromDrizzle = drizzle(idempotent(drizzleBody), drizzleOnce);

// An op that cannot fail fits the types above, so the failure of the new form is read too.
const inferredKysely = kysely(kyselyBody, { retryOnError: false });
const inferredDrizzle = drizzle(drizzleBody, { retryOnError: false });
export const kyselyFailure = (failure: DatabaseFailure): ErrorOf<typeof inferredKysely> => failure;
export const drizzleFailure = (failure: DatabaseFailure): ErrorOf<typeof inferredDrizzle> => failure;

declare const flag: boolean;

// @ts-expect-error only the value false turns the retry off
kysely(kyselyBody, { retryOnError: true });
// @ts-expect-error only the value false turns the retry off
drizzle(drizzleBody, { retryOnError: true });
// @ts-expect-error only the value false turns the retry off
kysely(idempotent(kyselyBody), { retryOnError: true });
// @ts-expect-error only the value false turns the retry off
drizzle(idempotent(drizzleBody), { retryOnError: true });
// @ts-expect-error a boolean that may be true is refused
kysely(kyselyBody, { retryOnError: flag });
// @ts-expect-error a boolean that may be true is refused
drizzle(drizzleBody, { retryOnError: flag });
// @ts-expect-error an option object with no retryOnError is refused
kysely(kyselyBody, {});
// @ts-expect-error an option object with no retryOnError is refused
drizzle(drizzleBody, {});
`;

export const ONCE_SYNCHRONOUS_TYPES = String.raw`
import { idempotent, op } from '@better-effect/core';
import { transaction } from '../airlocks/drizzle.ts';

interface SynchronousDb {
  transaction<T>(work: (handle: SynchronousDb) => T): T;
}

const body = op<{ deps: { readonly db: SynchronousDb } }>('body')(async () => 1);
export const bare = transaction(body, { retryOnError: false });
export const marked = transaction(idempotent(body), { retryOnError: false });
`;

export const RETRY_PROBE = String.raw`
import { idempotent, op, run } from '@better-effect/core';
import { createWorld, drizzleFake, kyselyFake } from './fakes.mjs';
import { transaction as drizzle } from './airlocks/drizzle.ts';
import { transaction as kysely } from './airlocks/kysely.ts';
import { pg } from './airlocks/pg.ts';

const LIBRARIES = {
  kysely: { transaction: kysely, database: kyselyFake, openedByApp: { foreign: true } },
  drizzle: { transaction: drizzle, database: drizzleFake, openedByApp: { depth: 1 } },
};

const trap = () => {
  throw new Error('trap');
};

const ONCE = Object.freeze({ retryOnError: false });

const scenarios = {
  deadlockOnce: { second: '40P01' },
  unmarked: { second: '40P01', bare: true },
  abortInWait: { second: '40P01', mode: 'abort', draw: 0.125 },
  nested: { second: '40P01', mode: 'nested' },
  foreignHandle: { second: '40P01', mode: 'foreign' },
  trappedHandle: { mode: 'trap' },
  statementTimeout: { second: '57014' },
  once: { second: '40P01', bare: true, options: [ONCE] },
  onceMarked: { second: '40P01', options: [ONCE] },
  onceNested: { second: '40P01', mode: 'nested', bare: true, options: [ONCE], inner: [ONCE] },
  onceUnderRetry: { second: '40P01', mode: 'nested', inner: [ONCE] },
  countedOption: { second: '40P01', mode: 'nested', counted: true },
  trappedOption: {
    bare: true,
    options: [Object.defineProperty({}, 'retryOnError', { get: trap })],
  },
  proxyOption: { bare: true, options: [new Proxy({ retryOnError: false }, { get: trap })] },
};

const FORCED = {
  nullOption: null,
  undefinedOption: undefined,
  trueOption: { retryOnError: true },
  zeroOption: { retryOnError: 0 },
};
for (const [id, forced] of Object.entries(FORCED)) {
  scenarios[id + ':marked'] = { second: '40P01', options: [forced] };
  scenarios[id + ':bare'] = { second: '40P01', bare: true, options: [forced] };
}

async function play({ transaction, database, openedByApp }, scenario) {
  const world = createWorld(scenario.mode === 'foreign' ? openedByApp : {});
  const waits = [];
  const attempts = [];
  const handles = [];
  const controller = new AbortController();
  const code = scenario.second;
  const faults = code === undefined ? [] : [Object.assign(new Error(code), { code })];
  const statement = (name, queue) =>
    pg(async () => {
      world.log.push(name);
      const fault = queue.shift();
      if (fault !== undefined) throw fault;
    });
  const plain = op('body')(async (ctx) => {
    attempts.push(ctx.attempt);
    handles.push(ctx.deps.db.serial === world.newestSerial);
    await ctx.use(statement('s1', []));
    await ctx.use(statement('s2', faults));
    return 'value';
  });
  const reads = { outer: 0, inner: 0 };
  const counted = (place) => [
    {
      get retryOnError() {
        reads[place] += 1;
        return reads[place] > 1;
      },
    },
  ];
  const options = scenario.counted ? counted('outer') : (scenario.options ?? []);
  const inner = scenario.counted ? counted('inner') : scenario.inner;
  const outer = op('outer')(async (ctx) => {
    world.log.push('outer');
    const nested =
      inner === undefined ? transaction(idempotent(plain)) : transaction(plain, ...inner);
    return await ctx.use(nested);
  });
  const picked = scenario.mode === 'nested' ? outer : plain;
  const tested = transaction(scenario.bare ? picked : idempotent(picked), ...options);
  const made = database(world);
  const db = scenario.mode === 'trap' ? new Proxy(made, { get: trap }) : made;
  const clock = {
    now: () => 0,
    sleep: async (ms, options) => {
      waits.push(ms);
      if (scenario.mode === 'abort') controller.abort(new Error('stop'));
      options?.signal?.throwIfAborted();
    },
  };
  const random = () => scenario.draw ?? 1;
  const result = await run(tested, { db }, { signal: controller.signal, clock, random });
  return {
    log: world.log.join(' '),
    waits,
    attempts,
    handles,
    kind: result.kind,
    value: result.kind === 'ok' ? result.value : undefined,
    name: result.kind === 'failure' ? result.error.name : undefined,
    defect: result.kind === 'defect' ? result.defect.message : undefined,
    reads: scenario.counted ? reads : undefined,
  };
}

const results = {};
for (const [id, scenario] of Object.entries(scenarios)) {
  for (const [name, library] of Object.entries(LIBRARIES)) {
    results[name + ':' + id] = await play(library, scenario);
  }
}
process.stdout.write(JSON.stringify(results));
process.exit(0);
`;
