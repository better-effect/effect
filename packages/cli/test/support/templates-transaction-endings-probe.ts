export const ENDINGS_PROBE = String.raw`
import { idempotent, op, run } from '@better-effect/core';
import { toDatabaseFailure } from './airlocks/sql-failures.ts';
import { createWorld } from './fakes.mjs';
import {
  boom,
  cleanup,
  commitError,
  label,
  LIBRARIES,
  play,
  reason,
  refused,
  releaseError,
  report,
  ticks,
  told,
} from './kit.mjs';

const ACTS = {
  value: undefined,
  failure: async ({ ctx }) => ctx.fail(refused),
  throws: async () => {
    throw boom;
  },
  aborted: async ({ ctx, controller }) => {
    controller.abort(reason);
    ctx.signal.throwIfAborted();
    return 'late';
  },
  deadlock: async ({ ctx }) =>
    ctx.fail(
      toDatabaseFailure(Object.assign(new Error('deadlock detected'), { code: '40P01' })),
    ),
};
const serialization = Object.assign(new Error('could not serialize'), { code: '40001' });

async function waiting(library) {
  const { transaction, database } = LIBRARIES[library];
  const world = createWorld();
  const controller = new AbortController();
  world.hold();
  const body = idempotent(
    op('body')(async () => {
      world.log.push('body');
      return 'value';
    }),
  );
  let settled = false;
  const db = database(world);
  const running = run(transaction(body), { db }, { signal: controller.signal }).then((result) => {
    settled = true;
    return result;
  });
  await ticks();
  controller.abort(reason);
  await ticks();
  const settledBeforeRelease = settled;
  world.release();
  const result = await running;
  await ticks();
  return {
    ...told(result),
    settledBeforeRelease,
    log: world.log,
    signalReason: label(world.signals[0]?.reason),
  };
}

const table = {};
for (const library of Object.keys(LIBRARIES)) {
  for (const id of ['failure', 'throws', 'aborted']) {
    table[library + ':rollbackFails:' + id] = () =>
      play(library, { world: { faults: { rollback: cleanup } }, act: ACTS[id] });
  }
  table[library + ':deadlockThenRollbackFails'] = () =>
    play(library, { world: { faults: { rollback: cleanup } }, act: ACTS.deadlock });
  table[library + ':waiting'] = () => waiting(library);
}
table['kysely:deadlockThenReleaseFails'] = () =>
  play('kysely', { world: { faults: { releaseConnection: releaseError } }, act: ACTS.deadlock });
table['kysely:conflictAtCommitThenRollbackFails'] = () =>
  play('kysely', { world: { faults: { commit: serialization, rollback: cleanup } } });
table['kysely:commitAndRollbackFail'] = () =>
  play('kysely', { world: { faults: { commit: commitError, rollback: cleanup } } });
for (const id of ['value', 'failure', 'throws']) {
  table['kysely:releaseFails:' + id] = () =>
    play('kysely', { world: { faults: { releaseConnection: releaseError } }, act: ACTS[id] });
}
for (const driver of ['d1', 'neon', 'pg', 'other']) {
  table['drizzle:driver:' + driver] = () => play('drizzle', { driver });
}
await report(table);
`;
