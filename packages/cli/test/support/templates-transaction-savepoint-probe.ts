export const SAVEPOINT_PROBE = String.raw`
import { idempotent, op, run, settle } from '@better-effect/core';
import { attempt, boom, cleanup, LIBRARIES, play, reason, refused, report, ticks, told } from './kit.mjs';

const stale = (handle, library) =>
  ['query', 'label', library === 'kysely' ? 'connection' : 'transaction'].map((member) =>
    attempt(() => handle[member]),
  );

const inner = (world, act) =>
  idempotent(
    op('sub')(async (ctx) => {
      world.log.push('sub');
      return act === undefined ? 'inner' : await act(ctx);
    }),
  );

async function nest(library, { ctx, world, transaction, notes }, act) {
  let child;
  const sub = inner(world, async (own) => {
    child = own.deps.db;
    return act === undefined ? 'inner' : await act(own);
  });
  const outcome = await ctx.use(settle(transaction(sub)));
  notes.nested = told(outcome);
  const before = world.log.length;
  notes.childAfter = child === undefined ? [] : stale(child, library);
  notes.childSent = world.log.length - before;
  return 'value';
}

const nested = (library, act, world) =>
  play(library, { world, act: (outer) => nest(library, outer, act) });

const fails = async (ctx) => ctx.fail(refused);
const throwsBoom = async () => {
  throw boom;
};

async function abortedNested(library) {
  return play(library, {
    act: async ({ ctx, world, transaction, notes }) => {
      const child = new AbortController();
      let handle;
      const sub = inner(world, async (own) => {
        handle = own.deps.db;
        child.abort(reason);
        own.signal.throwIfAborted();
        return 'late';
      });
      notes.nested = told(await run(transaction(sub), { db: ctx.deps.db }, { signal: child.signal }));
      notes.childAfter = handle === undefined ? [] : stale(handle, library);
      return 'value';
    },
  });
}

const refusedSavepoint = (library) =>
  play(library, {
    world: { faults: { savepoint: new Error('savepoint refused') } },
    act: async (outer) => {
      await nest(library, outer);
      const first = { ...outer.notes.nested };
      const bodies = outer.world.log.filter((entry) => entry === 'sub').length;
      delete outer.world.faults.savepoint;
      await nest(library, outer);
      outer.notes.first = first;
      outer.notes.bodiesAfterRefusal = bodies;
      return 'value';
    },
  });

const twice = (library) =>
  play(library, {
    act: async (outer) => {
      await nest(library, outer);
      return await nest(library, outer);
    },
  });

async function leaked(library, ending) {
  let handle;
  const during = [];
  const faults =
    ending === 'duringCommit' ? { onCommit: () => during.push(...stale(handle, library)) } : {};
  const played = await play(library, {
    world: { faults },
    act: async ({ ctx }) => {
      handle = ctx.deps.db;
      return ending === 'rollback' ? ctx.fail(refused) : 'value';
    },
  });
  const sent = played.log.length;
  const after = handle === undefined ? [] : stale(handle, library);
  return { ...played, during, after, sentAfter: played.log.length - sent };
}

async function nestedOnStale(library) {
  let handle;
  const { transaction } = LIBRARIES[library];
  const played = await play(library, {
    act: async ({ ctx }) => {
      handle = ctx.deps.db;
      return 'value';
    },
  });
  const sent = played.log.length;
  const sub = idempotent(op('sub')(async () => 'inner'));
  const late = told(await run(transaction(sub), { db: handle }));
  return { ...late, sentAfter: played.log.length - sent };
}

const siblingHandle = (library) =>
  play(library, {
    act: async (outer) => {
      await nest(library, outer);
      outer.notes.outerAfter = attempt(() => outer.ctx.deps.db.query('outer'));
      return 'value';
    },
  });

const valueOrMessage = (read) => {
  try {
    return read();
  } catch (error) {
    return error.message;
  }
};

const functionMember = () =>
  play('kysely', {
    act: async (outer) => {
      const { db } = outer.ctx.deps;
      outer.notes.called = valueOrMessage(() => db.fn('now'));
      outer.notes.counted = valueOrMessage(() => db.fn.count('id'));
      return await nest('kysely', outer, async (own) => own.deps.db.fn.count('id'));
    },
  });

async function stillRunning(library, faults) {
  let open;
  const gate = new Promise((resolve) => {
    open = resolve;
  });
  let late;
  const played = await play(library, {
    world: { faults },
    act: async ({ ctx, world, transaction }) => {
      const sub = inner(world, async () => {
        await gate;
        return 'inner';
      });
      late = run(transaction(sub), { db: ctx.deps.db });
      await ticks();
      return 'value';
    },
  });
  const sent = played.log.length;
  open();
  const ending = late === undefined ? undefined : told(await late);
  return { ...played, late: ending, sentLater: played.log.slice(sent) };
}

const rollbackBroken = { faults: { rollbackToSavepoint: cleanup } };
const releaseBroken = { faults: { releaseSavepoint: cleanup } };
const cases = {
  value: (library) => nested(library),
  failure: (library) => nested(library, fails),
  throws: (library) => nested(library, throwsBoom),
  aborted: abortedNested,
  refusedSavepoint,
  twice,
  afterCommit: (library) => leaked(library, 'commit'),
  afterRollback: (library) => leaked(library, 'rollback'),
  duringCommit: (library) => leaked(library, 'duringCommit'),
  nestedOnStale,
  siblingHandle,
  rollbackToFails: (library) => nested(library, fails, rollbackBroken),
  rollbackToFailsAfterThrow: (library) => nested(library, throwsBoom, rollbackBroken),
  releaseFails: (library) => nested(library, undefined, releaseBroken),
  stillRunning: (library) => stillRunning(library, {}),
};

const table = {};
for (const library of Object.keys(LIBRARIES)) {
  for (const [id, scenario] of Object.entries(cases)) {
    table[library + ':' + id] = () => scenario(library);
  }
}
table['drizzle:stillRunningBroken'] = () =>
  stillRunning('drizzle', { releaseSavepoint: cleanup, rollbackToSavepoint: cleanup });
table['kysely:noSavepoint'] = () => nested('kysely', undefined, { missing: ['savepoint'] });
table['kysely:noRelease'] = () => nested('kysely', undefined, { missing: ['releaseSavepoint'] });
table['kysely:noReleaseFailure'] = () =>
  nested('kysely', fails, { missing: ['releaseSavepoint'] });
table['kysely:noRollbackTo'] = () =>
  nested('kysely', fails, { missing: ['rollbackToSavepoint'] });
table['kysely:functionMember'] = functionMember;
table['kysely:foreign'] = () => play('kysely', { world: { foreign: true } });
await report(table);
`;
