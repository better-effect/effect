import { DEFAULT_CLOCK } from '../../src/clock.ts';
import { NamedError } from '../../src/named-error.ts';
import { op } from '../../src/op.ts';
import { panic } from '../../src/panic.ts';
import type { Result } from '../../src/result.ts';
import { runMain } from '../../src/run-main.ts';
import type { MainContext } from '../../src/run-main.ts';
import { settleSync } from '../../src/settle-sync.ts';
import type { Clock, RunHook } from '../../src/types.ts';

class Boom extends NamedError('Boom')<{ readonly message: string }> {}

interface ScenarioTools {
  readonly emit: (event: Readonly<Record<string, unknown>>) => void;
  readonly listeners: () => Readonly<Record<string, number>>;
  readonly nameOf: (value: unknown) => string;
  readonly report: (result: Result<unknown, unknown>) => void;
}

const SLOW_MS = 60000;
const DETACHED_MS = 1;

const slowOnlyClock: Clock = {
  now: () => DEFAULT_CLOCK.now(),
  sleep: async (ms, options) =>
    ms === SLOW_MS ? DEFAULT_CLOCK.sleep(ms, options) : Promise.resolve(),
};

const innerOp = op('inner')(async () => {
  await Promise.resolve();
  return 'in';
});

const outerOp = op('outer')(async (context) => context.use(innerOp));

const instantOp = op('instant')(async () => Promise.resolve('done'));

function recordingHook({ emit }: ScenarioTools): RunHook {
  return async (name, deps, ctx, next) => {
    emit({ event: 'hook', name, live: ctx.signal?.aborted === false });
    return next(deps);
  };
}

function startContextFields({ emit }: ScenarioTools): void {
  const fieldsOp = op('fields')(async (context) => {
    await Promise.resolve();
    emit({ event: 'fields', now: context.now(), random: context.random() });
  });
  runMain(fieldsOp, {
    context: {
      clock: { now: () => 42, sleep: async () => Promise.resolve() },
      random: () => 0.25,
    },
  });
}

function startContextCallerKeys({ emit, report }: ScenarioTools): void {
  const detachedOp = op('detached')(async (context) => {
    await DEFAULT_CLOCK.sleep(DETACHED_MS);
    emit({ event: 'detached', aborted: context.signal.aborted });
    process.kill(process.pid, 'SIGTERM');
  });
  const signalledOp = op('signalled')(async (context) => {
    emit({ event: 'op-started', aborted: context.signal.aborted });
    context.waitUntil(detachedOp);
    await context.sleep(SLOW_MS);
  });
  const context: MainContext = Object.assign(
    { clock: slowOnlyClock },
    {
      signal: AbortSignal.abort(),
      shutdown: AbortSignal.abort(),
      waitUntil: (): void => panic(new Boom({ message: 'waituntil-marker' })),
      detachGraceMs: -1,
    },
  );
  runMain(signalledOp, { context, report });
}

function startContextThrows({ emit, listeners, nameOf }: ScenarioTools): void {
  const context: MainContext = Object.defineProperty({}, 'runHook', {
    enumerable: true,
    get: () => panic(new Boom({ message: 'context-marker' })),
  });
  const outcome = settleSync(() => {
    runMain(instantOp, { context });
  });
  emit(
    outcome.kind === 'ok'
      ? { event: 'started' }
      : { event: 'threw', name: nameOf(outcome.defect), listeners: listeners() },
  );
}

function startContextMutated(tools: ScenarioTools): void {
  const context = { runHook: recordingHook(tools) };
  runMain(outerOp, { context, report: tools.report });
  Reflect.deleteProperty(context, 'runHook');
}

export function contextScenarios(tools: ScenarioTools): Readonly<Record<string, () => void>> {
  return {
    'context-hook': () => {
      runMain(outerOp, { context: { runHook: recordingHook(tools) }, report: tools.report });
    },
    'context-fields': () => {
      startContextFields(tools);
    },
    'context-caller-keys': () => {
      startContextCallerKeys(tools);
    },
    'context-throws': () => {
      startContextThrows(tools);
    },
    'context-mutated': () => {
      startContextMutated(tools);
    },
  };
}
