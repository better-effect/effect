export const PROBE = String.raw`
import { idempotent, isTransient, NamedError, op, run } from '@better-effect/core';
import { createWorld, drizzleFake, kyselyFake } from './fakes.mjs';
import { transaction as drizzle } from './airlocks/drizzle.ts';
import { transaction as kysely } from './airlocks/kysely.ts';

class Refused extends NamedError('Refused') {}

const reason = new Error('stop');
const refused = new Refused({ message: 'refused' });
const thrownByBody = new Error('boom');
const lost = Object.assign(new Error('connection lost'), { code: '08006' });

const scenarios = {
  value: {},
  typedFailure: { act: async (_setup, fail) => fail(refused) },
  throws: { act: async () => { throw thrownByBody; } },
  abortWhileWaiting: {
    act: async (setup, _fail, signal) => {
      setTimeout(() => setup.controller.abort(reason), 0);
      await new Promise((_resolve, reject) => {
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
  commitConflictThenValue: {
    faults: (_controller, conflicts) => {
      let commits = 0;
      return {
        onCommit: () => {
          if (commits++ > 0) return;
          const conflict = Object.assign(new Error('could not serialize'), { code: '40001' });
          conflicts.push(conflict);
          throw conflict;
        },
      };
    },
  },
  rollbackFails: {
    faults: () => ({ rollback: lost }),
    act: async (_setup, fail) => fail(refused),
  },
};

function report(setup, result) {
  const failure = result.kind === 'failure' ? result.error : undefined;
  const cause = failure?.cause;
  return {
    log: setup.world.log,
    seen: setup.seen,
    waits: setup.waits,
    kind: result.kind,
    value: result.kind === 'ok' ? result.value : undefined,
    name: failure?.name,
    sameFailure: failure === refused,
    sameDefect: result.kind === 'defect' && result.defect === thrownByBody,
    defect: result.kind === 'defect' ? result.defect?.message : undefined,
    sameCause: cause !== undefined && (cause === lost || cause === setup.conflicts.at(-1)),
    transient: failure === undefined ? undefined : isTransient(failure),
  };
}

async function play(database, transaction, scenario) {
  const controller = new AbortController();
  const conflicts = [];
  const world = createWorld({ faults: scenario.faults?.(controller, conflicts) });
  const setup = { world, controller, conflicts, seen: [], waits: [] };
  const body = op('body')(async (ctx) => {
    world.log.push('body');
    setup.seen.push(ctx.deps.db.label, ctx.deps.tag);
    if (scenario.act === undefined) return 'value';
    return await scenario.act(setup, (error) => ctx.fail(error), ctx.signal);
  });
  const pool = database(world);
  const deps = { db: pool, tag: 'kept' };
  if (scenario.abortedFirst === true) controller.abort(reason);
  const clock = {
    now: () => 0,
    sleep: async (ms, options) => {
      setup.waits.push(ms);
      options?.signal?.throwIfAborted();
    },
  };
  const result = await run(transaction(idempotent(body)), deps, {
    signal: controller.signal,
    clock,
    random: () => 1,
  });
  return { ...report(setup, result), callerDepsKept: deps.db === pool && deps.tag === 'kept' };
}

const results = {};
for (const [id, scenario] of Object.entries(scenarios)) {
  results['kysely:' + id] = await play(kyselyFake, kysely, scenario);
  results['drizzle:' + id] = await play(drizzleFake, drizzle, scenario);
}
process.stdout.write(JSON.stringify(results));
process.exit(0);
`;
