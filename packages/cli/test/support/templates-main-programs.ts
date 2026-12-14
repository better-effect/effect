export const PROBE = String.raw`
import { NamedError, op } from '@better-effect/core';
import {
  DEFAULT_EXIT_TIMEOUT,
  DEFAULT_SIGNALS,
  MAX_EXIT_CODE,
  MAX_EXIT_TIMEOUT,
  runMain,
} from './airlocks/main.ts';
import type { MainSignal } from './airlocks/main.ts';

declare const process: {
  exitCode?: number | string | undefined;
  emit(signal: string): boolean;
  listenerCount(signal: string): number;
  getActiveResourcesInfo(): readonly string[];
  on(event: 'warning', listener: (warning: { readonly name: string }) => void): unknown;
  stdout: { write(text: string): void };
  exit(code: number): never;
};
declare function setImmediate(callback: () => void): unknown;

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const printed: unknown[][] = [];
console.error = (...values: unknown[]): void => { printed.push(values); };

class ConfigError extends NamedError('ConfigError')<{}> {}
class Busy extends NamedError('Busy')<{}> {}
const codes = { ConfigError: 78, Busy: 75 };

const okOp = op('okOp')(async () => 1);
const failWith = (error: ConfigError | Busy) =>
  op<{ errors: ConfigError | Busy }>('failWith')(async ({ fail }) => fail(error));
const unnamed = op<{ errors: string }>('unnamed')(async ({ fail }) => fail('boom'));
const defective = op('defective')(async (): Promise<number> => { throw new Error('kaput'); });

async function observed(start: () => Promise<number>, thrown?: unknown) {
  const before = printed.length;
  process.exitCode = undefined;
  const code = await start();
  const calls = printed.slice(before);
  return {
    code,
    exitCode: process.exitCode,
    printed: calls.length,
    printedThrown: calls.filter((values) => values.includes(thrown)).length,
  };
}

const ok = await observed(() => runMain(okOp));
const config = await observed(() => runMain(failWith(new ConfigError()), { exitCode: codes }));
const busy = await observed(() => runMain(failWith(new Busy()), { exitCode: codes }));
const unmapped = await observed(() => runMain(failWith(new ConfigError())));
const nameless = await observed(() => runMain(unnamed));
const broken = await observed(() => runMain(defective));
const silentFailure = await observed(() => runMain(failWith(new Busy()), { report: false }));
const silentDefect = await observed(() => runMain(defective, { report: false }));

const reportedFailure: string[] = [];
const custom = await observed(() =>
  runMain(failWith(new Busy()), {
    exitCode: codes,
    report: (result) => { reportedFailure.push(result.kind); },
  }),
);
const reportedFinal: string[] = [];
await runMain(okOp, {
  report: (result) => { reportedFinal.push(result.kind); },
  onShutdown: () => { throw new Error('hook failed'); },
});

const counts = () => ({
  sigint: process.listenerCount('SIGINT'),
  sigterm: process.listenerCount('SIGTERM'),
  sighup: process.listenerCount('SIGHUP'),
});

function waiting(order: string[]) {
  return op('waiting')(async ({ signal }) => {
    await new Promise<void>((resolve) => {
      signal.addEventListener('abort', () => { order.push('aborted'); resolve(); }, { once: true });
    });
    await sleep(20);
    order.push('run-ended');
    signal.throwIfAborted();
    return 0;
  });
}

async function stoppedBy(signal: MainSignal, signals?: readonly MainSignal[]) {
  const before = printed.length;
  const pending = runMain(waiting([]), signals === undefined ? {} : { signals });
  await sleep(20);
  const during = counts();
  process.emit(signal);
  const code = await pending;
  return { code, during, after: counts(), printed: printed.length - before };
}

const term = await stoppedBy('SIGTERM');
const interrupt = await stoppedBy('SIGINT');
const hangup = await stoppedBy('SIGHUP', ['SIGHUP']);

const order: string[] = [];
const ordered = op<{ deps: { readonly label: string } }>('ordered')(async ({ signal }) => {
  await new Promise<void>((resolve) => {
    signal.addEventListener('abort', () => { order.push('aborted'); resolve(); }, { once: true });
  });
  await sleep(20);
  order.push('run-ended');
  signal.throwIfAborted();
  return 0;
});
const orderedDeps = {
  label: 'ordered',
  [Symbol.asyncDispose]: async (): Promise<void> => { await sleep(5); order.push('disposed'); },
};
const pendingOrder = runMain(ordered, {
  deps: orderedDeps,
  onShutdown: async () => { await sleep(5); order.push('shutdown'); },
});
await sleep(20);
process.emit('SIGTERM');
const orderCode = await pendingOrder;
order.push('resolved');

const reads = op<{ deps: { readonly label: string } }>('reads')(async ({ deps }) => deps.label);
let disposedAfterHook = false;
const survivingDeps = {
  label: 'surviving',
  [Symbol.asyncDispose]: async (): Promise<void> => { disposedAfterHook = true; },
};
const hookThrows = await runMain(reads, {
  deps: survivingDeps,
  report: false,
  onShutdown: () => { throw new Error('hook failed'); },
});
const throwingDeps = {
  label: 'throwing',
  [Symbol.dispose]: (): void => { throw new Error('dispose failed'); },
};
const disposeThrows = await runMain(reads, { deps: throwingDeps, report: false });

async function rejection(start: () => Promise<number>) {
  const pending = start();
  const during = counts();
  const outcome = await pending.then(
    (code) => ({ name: 'resolved', message: String(code) }),
    (thrown: unknown) =>
      thrown instanceof Error
        ? { name: thrown.name, message: thrown.message }
        : { name: 'not an error', message: String(thrown) },
  );
  return { ...outcome, during, after: counts() };
}

const badTimeouts = [];
for (const exitTimeout of [-1, Number.NaN, Number.POSITIVE_INFINITY, MAX_EXIT_TIMEOUT + 1]) {
  badTimeouts.push(await rejection(() => runMain(okOp, { exitTimeout })));
}

let sentinelRan = false;
const sentinel = op<{ errors: ConfigError | Busy }>('sentinel')(async () => {
  sentinelRan = true;
  return 1;
});
const badCodes = [];
for (const value of [1.5, 256]) {
  badCodes.push(
    await rejection(() => runMain(sentinel, { exitCode: { ConfigError: value, Busy: 75 } })),
  );
}
const edges = { ConfigError: 0, Busy: 255 };
const lowest = await runMain(failWith(new ConfigError()), { exitCode: edges, report: false });
const highest = await runMain(failWith(new Busy()), { exitCode: edges, report: false });

const reporterFault = new Error('reporter broke');
const failingReport = (): never => { throw reporterFault; };
const okReportThrows = await observed(
  () => runMain(okOp, { report: failingReport }),
  reporterFault,
);
const failureReportThrows = await observed(
  () => runMain(failWith(new ConfigError()), { exitCode: codes, report: failingReport }),
  reporterFault,
);

const warnings: string[] = [];
process.on('warning', (warning) => { warnings.push(warning.name); });
const timers = (): number =>
  process.getActiveResourcesInfo().filter((kind) => kind === 'Timeout').length;
const timersBefore = timers();
const longBound = await runMain(okOp, { exitTimeout: MAX_EXIT_TIMEOUT });
const timersAfter = timers();
await new Promise<void>((resolve) => { setImmediate(resolve); });

process.stdout.write(JSON.stringify({
  ok, config, busy, unmapped, nameless, broken, silentFailure, silentDefect,
  custom, reportedFailure, reportedFinal,
  term, interrupt, hangup, order, orderCode,
  hookThrows, disposedAfterHook, disposeThrows,
  badTimeouts, badCodes, sentinelRan, lowest, highest,
  okReportThrows, failureReportThrows,
  longBound, timersBefore, timersAfter, warnings,
  constants: {
    signals: DEFAULT_SIGNALS,
    exitTimeout: DEFAULT_EXIT_TIMEOUT,
    maxExitTimeout: MAX_EXIT_TIMEOUT,
    maxExitCode: MAX_EXIT_CODE,
  },
}));
process.exit(0);
`;

export const HUNG = String.raw`
import { op } from '@better-effect/core';
import { runMain } from './airlocks/main.ts';

declare const process: {
  readonly argv: readonly string[];
  stdout: { write(text: string): void };
};

const reportThrows = process.argv.includes('throw');
const deps = {
  label: 'hung',
  [Symbol.asyncDispose]: (): Promise<void> => new Promise<void>(() => {}),
};
setInterval(() => {}, 1_000);
const main = op<{ deps: { readonly label: string } }>('main')(async () => 1);
await runMain(main, {
  deps,
  exitTimeout: 100,
  report: () => {
    process.stdout.write('reported\n');
    if (reportThrows) throw new Error('reporter broke');
  },
});
process.stdout.write('not-reached\n');
`;

export const MISSING = `import { NamedError } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { runMain } from './airlocks/main.ts';
import type { ExitCodes } from './airlocks/main.ts';
class ConfigError extends NamedError('ConfigError')<{}> {}
class Busy extends NamedError('Busy')<{}> {}
declare const failing: Op<number, ConfigError | Busy, {}>;
declare const needsDeps: Op<number, never, { readonly db: string }>;
void runMain(failing, { exitCode: { ConfigError: 78 } });
void runMain(failing, { exitCode: { ConfigError: 78, Busy: 75, Other: 1 } });
export const codes = { ConfigError: 78 } satisfies ExitCodes<ConfigError | Busy>;
void runMain(needsDeps);
`;

export const TSC_ERROR = /^([^\s(]+)\((\d+),\d+\): error (TS\d+): (.*)$/gm;
