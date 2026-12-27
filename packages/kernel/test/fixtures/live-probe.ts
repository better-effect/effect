import { op, panic, run, scope } from '../../src/index.ts';
import type { RunHook } from '../../src/types.ts';
import { abortController } from '../support/abort-controller.ts';
import { deferred } from '../support/deferred.ts';

const REGISTRY_SPECIFIER = '#live-registry';

interface Snapshot {
  readonly label: string;
  readonly records: readonly unknown[];
  readonly frozenArray: boolean;
  readonly frozenRecords: boolean;
  readonly json: string;
}

interface Registry {
  readonly liveRecords: () => readonly unknown[];
}

function isSignalMethod(value: unknown): value is (...args: unknown[]) => unknown {
  return typeof value === 'function';
}

function isRegistry(value: unknown): value is Registry {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'liveRecords') === 'function'
  );
}

async function records(): Promise<readonly unknown[]> {
  const loaded: unknown = await import(REGISTRY_SPECIFIER);
  if (!isRegistry(loaded)) return panic(new TypeError('registry has no liveRecords function'));
  return loaded.liveRecords();
}

async function snapshot(label: string): Promise<Snapshot> {
  const current = await records();
  return {
    label,
    records: current,
    frozenArray: Object.isFrozen(current),
    frozenRecords: current.every(Object.isFrozen),
    json: JSON.stringify(current),
  };
}

async function nested(): Promise<unknown> {
  const held = deferred<undefined>();
  const started = deferred<undefined>();
  const inner = op('inner')(async () => {
    started.resolve(undefined);
    await held.promise;
    return 'inner';
  });
  const innerEnded = deferred<undefined>();
  const outerHeld = deferred<undefined>();
  const outer = op('outer')(async (ctx) => {
    const value = await ctx.use(inner);
    innerEnded.resolve(undefined);
    await outerHeld.promise;
    return value;
  });
  const running = run(outer);
  await started.promise;
  const first = await snapshot('held');
  const second = await snapshot('held-again');
  held.resolve(undefined);
  await innerEnded.promise;
  const third = await snapshot('inner-ended');
  outerHeld.resolve(undefined);
  const result = await running;
  const done = await snapshot('done');
  return { snapshots: [first, second, third, done], results: [result] };
}

async function endings(): Promise<unknown> {
  const snapshots: Snapshot[] = [];
  const results: unknown[] = [];
  const good = op('good')(async () => {
    await Promise.resolve();
    return 'ok';
  });
  results.push(await run(good));
  snapshots.push(await snapshot('ok'));
  const failed = op<{ errors: { readonly kind: 'missing' } }>('failed')(async (ctx) => {
    await Promise.resolve();
    return ctx.fail({ kind: 'missing' });
  });
  results.push(await run(failed));
  snapshots.push(await snapshot('failed'));
  const defect = op('defect')(async () => {
    await Promise.resolve();
    return panic(new Error('defect'));
  });
  results.push(await run(defect));
  snapshots.push(await snapshot('defect'));
  const controller = abortController();
  const entered = deferred<undefined>();
  const blocked = deferred<undefined>();
  const waiting = op('waiting')(async (ctx) => {
    entered.resolve(undefined);
    await blocked.promise;
    ctx.signal.throwIfAborted();
    return 'done';
  });
  const pending = run(waiting, {}, { signal: controller.signal });
  await entered.promise;
  controller.abort('stop');
  blocked.resolve(undefined);
  results.push(await pending);
  snapshots.push(await snapshot('aborted'));
  const synchronous = op('synchronous')(() => panic(new Error('synchronous')));
  results.push(await run(synchronous));
  snapshots.push(await snapshot('synchronous'));
  return { snapshots, results };
}

async function concurrent(): Promise<unknown> {
  const held = deferred<undefined>();
  const started = deferred<undefined>();
  let starts = 0;
  const slow = op('slow')(async () => {
    starts += 1;
    if (starts === 2) started.resolve(undefined);
    await held.promise;
    return 'done';
  });
  const first = run(slow);
  const second = run(slow);
  await started.promise;
  const active = await snapshot('held');
  held.resolve(undefined);
  const results = await Promise.all([first, second]);
  const done = await snapshot('done');
  return { snapshots: [active, done], results };
}

async function abortedAfterStart(): Promise<unknown> {
  const held = deferred<undefined>();
  const started = deferred<undefined>();
  const controller = abortController();
  const waiting = op('waiting')(async () => {
    started.resolve(undefined);
    await held.promise;
    return 'done';
  });
  const running = run(waiting, {}, { signal: controller.signal });
  await started.promise;
  controller.abort('stop');
  const active = await snapshot('aborted');
  held.resolve(undefined);
  const result = await running;
  const done = await snapshot('done');
  return { snapshots: [active, done], results: [result] };
}

async function spawned(): Promise<unknown> {
  const heldA = deferred<undefined>();
  const heldB = deferred<undefined>();
  const ready = deferred<undefined>();
  const childA = op('a')(async () => {
    await heldA.promise;
    return 'a';
  });
  const childB = op('b')(async () => {
    await heldB.promise;
    return 'b';
  });
  const outer = op('outer')(async (ctx) => {
    await ctx.use(
      scope(async (s) => {
        s.spawn(childA);
        s.spawn(childB);
        ready.resolve(undefined);
        await Promise.resolve();
        return 'scope';
      }),
    );
    return 'outer';
  });
  const running = run(outer);
  await ready.promise;
  const active = await snapshot('spawned');
  heldA.resolve(undefined);
  heldB.resolve(undefined);
  const result = await running;
  const done = await snapshot('done');
  return { snapshots: [active, done], results: [result] };
}

function valueAt(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

function recordsIn(value: unknown): readonly unknown[] {
  const found = valueAt(value, 'records');
  return Array.isArray(found) ? found : [];
}

async function frozenSnapshots(): Promise<unknown> {
  const result = await nested();
  if (typeof result !== 'object' || result === null) return result;
  const snapshotsValue: unknown = Reflect.get(result, 'snapshots');
  if (!Array.isArray(snapshotsValue)) return result;
  const first: unknown = snapshotsValue[0];
  const second: unknown = snapshotsValue[1];
  const firstRecords = recordsIn(first);
  const secondRecords = recordsIn(second);
  return {
    ...result,
    extra: {
      sameArray: firstRecords === secondRecords,
      frozenArray: Object.isFrozen(firstRecords),
      frozenRecord: Array.isArray(firstRecords) && firstRecords.every(Object.isFrozen),
      jsonStable: valueAt(first, 'json') === JSON.stringify(firstRecords),
      later: secondRecords,
    },
  };
}

async function hookedNested(): Promise<unknown> {
  const held = deferred<undefined>();
  const started = deferred<undefined>();
  const inner = op('inner')(async () => {
    started.resolve(undefined);
    await held.promise;
    return 'inner';
  });
  const nestedOp = op('nested')(async (ctx) => ctx.use(inner));
  const hook: RunHook = async (_name, deps, _ctx, next) => next(deps);
  const running = run(nestedOp, {}, { runHook: hook });
  await started.promise;
  const active = await snapshot('held');
  held.resolve(undefined);
  const result = await running;
  const done = await snapshot('done');
  return { snapshots: [active, done], results: [result] };
}

async function preAborted(): Promise<unknown> {
  const controller = abortController();
  controller.abort('stop');
  const target = op('already-aborted')(async () => {
    await Promise.resolve();
    return 'done';
  });
  const result = await run(target, {}, { signal: controller.signal });
  return { snapshots: [await snapshot('done')], results: [result] };
}

async function hostile(mode: 'throws' | 'changes'): Promise<unknown> {
  const held = deferred<undefined>();
  const started = deferred<undefined>();
  const controller = abortController();
  let armed = false;
  let phase: 'aborted-throws' | 'reason-throws' | 'changes' =
    mode === 'throws' ? 'aborted-throws' : 'changes';
  let abortedReads = 0;
  let reasonReads = 0;
  let reasonNumber = 0;
  const signal = new Proxy(controller.signal, {
    get(target, key) {
      if (armed && key === 'aborted') {
        abortedReads += 1;
        if (phase === 'aborted-throws') return panic(new Error('aborted getter'));
        return true;
      }
      if (armed && key === 'reason') {
        reasonReads += 1;
        if (phase === 'reason-throws') return panic(new Error('reason getter'));
        reasonNumber += 1;
        return `reason-${String(reasonNumber)}`;
      }
      const value: unknown = Reflect.get(target, key, target);
      if (isSignalMethod(value)) {
        return (...args: unknown[]) => value.call(target, ...args);
      }
      return value;
    },
  });
  const target = op('hostile')(async () => {
    started.resolve(undefined);
    await held.promise;
    return 'done';
  });
  const measured = async (label: string) => {
    abortedReads = 0;
    reasonReads = 0;
    const captured = await snapshot(label);
    return { captured, reads: { aborted: abortedReads, reason: reasonReads } };
  };
  const running = run(target, {}, { signal });
  await started.promise;
  armed = true;
  const taken = [await measured('first'), await measured('second')];
  if (mode === 'throws') {
    phase = 'reason-throws';
    taken.push(await measured('third'), await measured('fourth'));
  }
  const jsonStable = taken.every(
    ({ captured }) => captured.json === JSON.stringify(captured.records),
  );
  armed = false;
  held.resolve(undefined);
  const result = await running;
  const done = await snapshot('done');
  return {
    snapshots: [...taken.map(({ captured }) => captured), done],
    results: [result],
    extra: { reads: taken.map(({ reads }) => reads), jsonStable },
  };
}

async function detached(): Promise<unknown> {
  const held = deferred<undefined>();
  const started = deferred<undefined>();
  const received: Promise<unknown>[] = [];
  const child = op('child')(async () => {
    started.resolve(undefined);
    await held.promise;
    return 'child';
  });
  let outerKey: unknown;
  const outer = op('outer')(async (ctx) => {
    const parent = (await records()).find((record) => valueAt(record, 'name') === 'outer');
    outerKey = valueAt(parent, 'id');
    ctx.waitUntil(child);
    await Promise.resolve();
    return 'outer';
  });
  const result = await run(
    outer,
    {},
    { waitUntil: (work) => received.push(Promise.resolve(work)) },
  );
  if (result.kind !== 'ok') return { snapshots: [], results: [result] };
  await started.promise;
  const active = await snapshot('detached');
  held.resolve(undefined);
  await Promise.all(received);
  const done = await snapshot('done');
  return { snapshots: [active, done], results: [result], extra: { outerKey } };
}

const scenario = process.argv[2];
let result: unknown;
switch (scenario) {
  case undefined:
    result = panic(new TypeError('missing scenario'));
    break;
  case '01':
  case '06':
    result = await nested();
    break;
  case '09':
    result = await hookedNested();
    break;
  case '02':
    result = await endings();
    break;
  case '03':
    result = await concurrent();
    break;
  case '04':
    result = await abortedAfterStart();
    break;
  case '05':
    result = await spawned();
    break;
  case '08':
    result = await frozenSnapshots();
    break;
  case '10':
    result = await preAborted();
    break;
  case '11':
    result = await hostile('throws');
    break;
  case '12':
    result = await hostile('changes');
    break;
  case '13':
    result = await detached();
    break;
  default:
    result = panic(new TypeError(`unknown scenario: ${scenario}`));
}
process.stdout.write(
  `${JSON.stringify({ resolved: import.meta.resolve(REGISTRY_SPECIFIER), ...(typeof result === 'object' && result !== null ? result : {}) })}\n`,
);
