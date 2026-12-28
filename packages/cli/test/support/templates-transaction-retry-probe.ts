import { KYSELY_SHAPE } from './templates-transaction-fakes.ts';

export const RETRY_TYPES = String.raw`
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

kysely(idempotent(kyselyBody));
drizzle(idempotent(drizzleBody));

// @ts-expect-error an unmarked body is refused
kysely(kyselyBody);
// @ts-expect-error an unmarked body is refused
drizzle(drizzleBody);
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

const scenarios = {
  deadlockOnce: { second: '40P01' },
  unmarked: { second: '40P01', mode: 'unmarked' },
  abortInWait: { second: '40P01', mode: 'abort', draw: 0.125 },
  nested: { second: '40P01', mode: 'nested' },
  foreignHandle: { second: '40P01', mode: 'foreign' },
  trappedHandle: { mode: 'trap' },
  statementTimeout: { second: '57014' },
};

const trap = () => {
  throw new Error('trap');
};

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
  const outer = op('outer')(async (ctx) => {
    world.log.push('outer');
    return await ctx.use(transaction(idempotent(plain)));
  });
  const marked = () => idempotent(scenario.mode === 'nested' ? outer : plain);
  const tested = transaction(scenario.mode === 'unmarked' ? plain : marked());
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
