export const RULES_PROBE = String.raw`
import { idempotent, isTransient, op, run, settle } from '@better-effect/core';
import { pg } from './airlocks/pg.ts';
import { toDatabaseFailure, UniqueViolation } from './airlocks/sql-failures.ts';
import * as copy from './airlocks/sql-failures.ts?copy';
import { createWorld } from './fakes.mjs';
import { commitError, LIBRARIES, refused, report } from './kit.mjs';

const clock = { now: () => 0, sleep: async () => undefined };
const nested = (name, work) => idempotent(op(name)(work));
const keysOf = (ending) => (ending.kind === 'ok' ? ending.value : []);

const read = op('read')(async (ctx) => {
  await ctx.use(pg(() => ctx.deps.db.query('on ' + ctx.deps.db.label)));
  return [];
});

const ACTS = {
  value: async () => [],
  failure: async ({ ctx }) => ctx.fail(refused),
  joined: async ({ ctx }) => await ctx.use(read),
  keys: async ({ ctx, transaction }) => {
    const kept = await ctx.use(settle(transaction(nested('kept', async () => ['orders']))));
    const undone = await ctx.use(settle(transaction(nested('undone', async (own) => own.fail(refused)))));
    return ['users', ...keysOf(kept), ...keysOf(undone)];
  },
};

async function follow(library, act, faults = {}) {
  const { transaction, database } = LIBRARIES[library];
  const world = createWorld({ faults });
  const body = idempotent(op('body')(async (ctx) => await ACTS[act]({ ctx, transaction })));
  const caller = op('caller')(async (ctx) => {
    const keys = await ctx.use(transaction(body));
    world.log.push('after', ...keys.map((key) => 'publish ' + key));
    return world.released;
  });
  const db = database(world);
  const result = await run(caller, { db }, { clock, random: () => 1 });
  const own = world.log.length;
  const outside = act === 'joined' ? await run(read, { db }) : undefined;
  return {
    kind: result.kind,
    releasedBefore: result.value,
    log: world.log.slice(0, own),
    outside: outside === undefined ? [] : world.log.slice(own),
    taken: world.signals.length + world.configs.length,
    released: world.released,
    configs: world.configs,
  };
}

function conflictOnce() {
  const faults = [Object.assign(new Error('could not serialize'), { code: '40001' })];
  return {
    onCommit: () => {
      const fault = faults.shift();
      if (fault !== undefined) throw fault;
    },
  };
}

const unique = { code: '23505', message: 'duplicate', constraint: 'users_email_key' };
const described = (failure) => ({
  name: failure.name,
  constraint: failure.constraint,
  sameCopy: failure instanceof UniqueViolation,
  transient: isTransient(failure),
});

const table = {
  'copies:own': async () => described(toDatabaseFailure(unique)),
  'copies:other': async () => described(copy.toDatabaseFailure(unique)),
};
for (const library of Object.keys(LIBRARIES)) {
  for (const act of Object.keys(ACTS)) table[library + ':' + act] = () => follow(library, act);
  table[library + ':commitLost'] = () => follow(library, 'keys', { commit: commitError });
  table[library + ':conflictOnce'] = () => follow(library, 'value', conflictOnce());
}
await report(table);
`;
