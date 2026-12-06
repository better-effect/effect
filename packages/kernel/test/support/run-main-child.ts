import { writeSync } from 'node:fs';
import { NamedError, TimeoutLimitError } from '../../src/named-error.ts';
import { op } from '../../src/op.ts';
import type { Result } from '../../src/result.ts';
import { runMain } from '../../src/run-main.ts';

class Boom extends NamedError('Boom')<{ readonly message: string }> {}
class ConfigInvalid extends NamedError('ConfigInvalid')<{ readonly message: string }> {}

interface Cell {
  readonly name: string;
}

const HUNG_EXIT_TIMEOUT_MS = 100;
const SLOW_MS = 60000;
const KEEP_ALIVE_MS = 1000;

function emit(event: Readonly<Record<string, unknown>>): void {
  writeSync(1, `${JSON.stringify(event)}\n`);
}

function nameOf(value: unknown): string {
  return value instanceof Error ? value.name : typeof value;
}

function describeResult(result: Result<unknown, unknown>): Readonly<Record<string, unknown>> {
  switch (result.kind) {
    case 'failure':
      return { kind: 'failure', name: nameOf(result.error) };
    case 'defect':
      return {
        kind: 'defect',
        name: nameOf(result.defect),
        ms: result.defect instanceof TimeoutLimitError ? result.defect.ms : undefined,
      };
    default:
      return { kind: result.kind };
  }
}

function listeners(): Readonly<Record<string, number>> {
  return {
    SIGINT: process.listenerCount('SIGINT'),
    SIGTERM: process.listenerCount('SIGTERM'),
    SIGHUP: process.listenerCount('SIGHUP'),
  };
}

function watchProcess(printed: string[]): void {
  Reflect.set(console, 'error', (...parts: readonly unknown[]): void => {
    printed.push(parts.map((part) => String(part)).join(' '));
  });
  process.on('exit', (code) => {
    emit({ event: 'exit', code, printed, listeners: listeners() });
  });
  process.on('warning', (warning) => {
    emit({ event: 'warning', name: warning.name });
  });
  process.on('unhandledRejection', (reason) => {
    emit({ event: 'unhandled', name: nameOf(reason) });
  });
}

function report(result: Result<unknown, unknown>): void {
  emit({ event: 'report', ...describeResult(result) });
}

const okOp = op('ok')(async (context) => {
  await context.sleep(30);
  emit({ event: 'op-end' });
  return 'done';
});

const instantOp = op('instant')(async () => {
  emit({ event: 'op-end' });
  return 'done';
});

const failOp = op<{ errors: Boom }>('fail')(async (context) =>
  context.fail(new Boom({ message: 'boom-marker' })),
);

const configOp = op<{ errors: ConfigInvalid }>('config')(async (context) =>
  context.fail(new ConfigInvalid({ message: 'config-marker' })),
);

const defectOp = op('defect')(async () => Promise.reject(new TypeError('defect-marker')));

const killOp = (signal: NodeJS.Signals) =>
  op('kill')(async (context) => {
    emit({ event: 'op-started', listeners: listeners() });
    process.kill(process.pid, signal);
    await context.sleep(SLOW_MS);
  });

const slowOp = op<{ deps: Cell }>('slow')(async (context) => {
  context.signal.addEventListener('abort', () => {
    emit({ event: 'abort' });
  });
  emit({ event: 'op-started' });
  process.kill(process.pid, 'SIGTERM');
  try {
    await context.sleep(SLOW_MS);
  } finally {
    emit({ event: 'run-end' });
  }
});

const cell: Cell & Disposable = {
  name: 'cell',
  [Symbol.dispose]: (): void => {
    emit({ event: 'dispose' });
  },
};

const asyncCell: Cell & AsyncDisposable = {
  name: 'cell',
  [Symbol.asyncDispose]: async (): Promise<void> => {
    emit({ event: 'dispose' });
  },
};

const throwingCell: Cell & Disposable = {
  name: 'cell',
  [Symbol.dispose]: (): void => {
    throw new Boom({ message: 'dispose-marker' });
  },
};

const hungCell: Cell & AsyncDisposable = {
  name: 'cell',
  [Symbol.asyncDispose]: async (): Promise<void> =>
    new Promise<void>(() => {
      setInterval(() => undefined, KEEP_ALIVE_MS);
    }),
};

function numberOf(argument: string): number {
  return Number(argument);
}

function startUntyped(): void {
  const options: unknown = JSON.parse('{"signals":5}');
  Reflect.apply(runMain, undefined, [okOp, options]);
}

function startWithoutProcess(): void {
  const host = process;
  Reflect.deleteProperty(globalThis, 'process');
  try {
    runMain(instantOp);
    writeSync(1, `${JSON.stringify({ event: 'started' })}\n`);
  } catch (thrown) {
    writeSync(1, `${JSON.stringify({ event: 'threw', name: nameOf(thrown) })}\n`);
  } finally {
    Reflect.set(globalThis, 'process', host);
  }
}

function startInvalidTimeout(argument: string): void {
  try {
    runMain(instantOp, { exitTimeout: numberOf(argument) });
    emit({ event: 'started' });
  } catch (thrown) {
    emit({ event: 'threw', name: nameOf(thrown), listeners: listeners() });
  }
}

function startHungDisposal(reportThrows: boolean): void {
  runMain(slowOp, {
    deps: hungCell,
    exitTimeout: HUNG_EXIT_TIMEOUT_MS,
    report: (result) => {
      report(result);
      if (reportThrows) throw new Boom({ message: 'report-marker' });
    },
  });
}

function start(scenario: string, argument: string): void {
  switch (scenario) {
    case 'ok':
      runMain(okOp);
      emit({ event: 'returned' });
      return;
    case 'fail-default':
      runMain(failOp);
      return;
    case 'fail-mapped':
      runMain(configOp, {
        exitCode: ({ name }) => {
          emit({ event: 'exit-code-called', name });
          switch (name) {
            case 'ConfigInvalid':
              return 78;
          }
          return name satisfies never;
        },
      });
      return;
    case 'defect':
      runMain(defectOp, {
        exitCode: () => {
          emit({ event: 'exit-code-called' });
          return 5;
        },
      });
      return;
    case 'bad-code':
      runMain(failOp, { exitCode: () => numberOf(argument), report });
      return;
    case 'code-throws':
      runMain(failOp, {
        exitCode: () => {
          throw new Boom({ message: 'exitcode-marker' });
        },
        report,
      });
      return;
    case 'report-false':
      runMain(failOp, { report: false });
      return;
    case 'report-fn':
      runMain(failOp, { report });
      return;
    case 'report-throws':
      runMain(okOp, {
        report: () => {
          throw new Boom({ message: 'report-marker' });
        },
      });
      return;
    case 'timeout-ok':
      runMain(instantOp, { exitTimeout: numberOf(argument) });
      return;
    case 'timeout-invalid':
      startInvalidTimeout(argument);
      return;
    case 'no-process':
      startWithoutProcess();
      return;
    case 'bad-options':
      startUntyped();
      return;
    case 'signal-default':
      runMain(killOp(argument === 'SIGINT' ? 'SIGINT' : 'SIGTERM'));
      return;
    case 'signal-hup':
      runMain(killOp('SIGHUP'), { signals: ['SIGHUP'] });
      return;
    case 'signal-none':
      runMain(killOp('SIGTERM'), { signals: [] });
      return;
    case 'shutdown-order':
      runMain(slowOp, {
        deps: asyncCell,
        onShutdown: () => {
          emit({ event: 'shutdown' });
        },
        report,
      });
      return;
    case 'shutdown-throws':
      runMain(slowOp, {
        deps: cell,
        onShutdown: () => {
          throw new Boom({ message: 'shutdown-marker' });
        },
        report,
      });
      return;
    case 'dispose-throws':
      runMain(slowOp, { deps: throwingCell, report });
      return;
    case 'hung':
      startHungDisposal(argument === 'report-throws');
      return;
    default:
      emit({ event: 'unknown-scenario', scenario });
  }
}

watchProcess([]);
start(process.argv[2] ?? '', process.argv[3] ?? '');
