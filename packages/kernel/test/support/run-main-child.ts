import { writeSync } from 'node:fs';
import { DEFAULT_CLOCK } from '../../src/clock.ts';
import { NamedError, TimeoutLimitError } from '../../src/named-error.ts';
import { op } from '../../src/op.ts';
import { panic } from '../../src/panic.ts';
import { signalScenarios } from './run-main-signal-scenarios.ts';
import { contextScenarios } from './run-main-context-scenarios.ts';
import type { Result } from '../../src/result.ts';
import { runMain } from '../../src/run-main.ts';
import { settleSync } from '../../src/settle-sync.ts';

class Boom extends NamedError('Boom')<{ readonly message: string }> {}
class ConfigInvalid extends NamedError('ConfigInvalid')<{ readonly message: string }> {}

interface Cell {
  readonly name: string;
}

const HUNG_EXIT_TIMEOUT_MS = 100;
const SLOW_MS = 60000;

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
    case 'ok':
      return { kind: 'ok' };
    case 'aborted':
      return { kind: 'aborted' };
    default:
      return result satisfies never;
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
  await Promise.resolve();
  emit({ event: 'op-end' });
  return 'done';
});

const failOp = op<{ errors: Boom }>('fail')((context) =>
  context.fail(new Boom({ message: 'boom-marker' })),
);

const configOp = op<{ errors: ConfigInvalid }>('config')((context) =>
  context.fail(new ConfigInvalid({ message: 'config-marker' })),
);

const defectOp = op('defect')(async () => {
  await Promise.resolve();
  return panic(new TypeError('defect-marker'));
});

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
    await Promise.resolve();
    emit({ event: 'dispose' });
  },
};

const throwingCell: Cell & Disposable = {
  name: 'cell',
  [Symbol.dispose]: (): void => panic(new Boom({ message: 'dispose-marker' })),
};

const hungCell: Cell & AsyncDisposable = {
  name: 'cell',
  [Symbol.asyncDispose]: async (): Promise<void> => DEFAULT_CLOCK.sleep(SLOW_MS),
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
  const outcome = settleSync(() => {
    runMain(instantOp);
  });
  Reflect.set(globalThis, 'process', host);
  emit(
    outcome.kind === 'ok' ? { event: 'started' } : { event: 'threw', name: nameOf(outcome.defect) },
  );
}

function startInvalidTimeout(argument: string): void {
  const outcome = settleSync(() => {
    runMain(instantOp, { exitTimeout: numberOf(argument) });
  });
  emit(
    outcome.kind === 'ok'
      ? { event: 'started' }
      : { event: 'threw', name: nameOf(outcome.defect), listeners: listeners() },
  );
}

function startHungDisposal(reportThrows: boolean): void {
  runMain(slowOp, {
    deps: hungCell,
    exitTimeout: HUNG_EXIT_TIMEOUT_MS,
    report: (result) => {
      report(result);
      if (reportThrows) panic(new Boom({ message: 'report-marker' }));
    },
  });
}

type Scenario = (argument: string) => void;

const COUNTED_FIELDS: readonly string[] = Object.freeze([
  'deps',
  'exitCode',
  'exitTimeout',
  'onShutdown',
  'report',
  'signals',
]);

function labelled(which: string): Cell & Disposable {
  return {
    name: which,
    [Symbol.dispose]: (): void => {
      emit({ event: 'dispose', which });
    },
  };
}

function startUntypedWith(main: unknown, options: object): void {
  Reflect.apply(runMain, undefined, [main, options]);
}

function startOptionsChanged(): void {
  const options: Record<string, unknown> = {
    deps: labelled('original'),
    exitCode: (): number => {
      emit({ event: 'exit-code-called', which: 'original' });
      return 7;
    },
    report: (result: Result<unknown, unknown>): void => {
      emit({ event: 'report', which: 'original', ...describeResult(result) });
    },
    onShutdown: (): void => {
      emit({ event: 'shutdown', which: 'original' });
    },
  };
  const changeOp = op<{ deps: Cell; errors: Boom }>('change')(async (context) => {
    emit({ event: 'op-started' });
    Reflect.set(options, 'deps', labelled('changed'));
    Reflect.set(options, 'exitCode', (): number => 99);
    Reflect.set(options, 'report', (): void => {
      emit({ event: 'report', which: 'changed' });
    });
    Reflect.set(options, 'onShutdown', (): void => {
      emit({ event: 'shutdown', which: 'changed' });
    });
    await Promise.resolve();
    return context.fail(new Boom({ message: 'boom-marker' }));
  });
  startUntypedWith(changeOp, options);
}

function startSignalsChanged(): void {
  const options: Record<string, unknown> = { signals: ['SIGTERM'] };
  const watchOp = op('watch')(async (context) => {
    emit({ event: 'op-started', listeners: listeners() });
    Reflect.set(options, 'signals', ['SIGHUP']);
    emit({ event: 'signals-changed', listeners: listeners() });
    process.kill(process.pid, 'SIGTERM');
    await context.sleep(SLOW_MS);
  });
  startUntypedWith(watchOp, options);
}

function startOptionsCounted(): void {
  const reads: Record<string, number> = Object.fromEntries(
    COUNTED_FIELDS.map((field): [string, number] => [field, 0]),
  );
  const base: Record<string, unknown> = {
    deps: labelled('original'),
    exitCode: (): number => 3,
    exitTimeout: 5000,
    onShutdown: (): void => undefined,
    report: (): void => undefined,
    signals: ['SIGTERM'],
  };
  const counted = new Proxy(base, {
    get: (target, key): unknown => {
      if (typeof key === 'string' && key in reads) reads[key] = (reads[key] ?? 0) + 1;
      const value: unknown = Reflect.get(target, key);
      return value;
    },
  });
  const countOp = op<{ deps: Cell; errors: Boom }>('count')(async (context) => {
    emit({ event: 'op-started', reads: { ...reads } });
    await Promise.resolve();
    return context.fail(new Boom({ message: 'boom-marker' }));
  });
  process.on('exit', () => {
    emit({ event: 'reads-at-exit', reads: { ...reads } });
  });
  startUntypedWith(countOp, counted);
}

function startGetterThrows(): void {
  const options: object = {
    get onShutdown(): () => void {
      return panic(new Boom({ message: 'getter-marker' }));
    },
  };
  const startedOp = op('started')(async () => {
    emit({ event: 'op-started' });
    await Promise.resolve();
    emit({ event: 'op-end' });
    return 'done';
  });
  startUntypedWith(startedOp, options);
}

function startFailMapped(): void {
  runMain(configOp, {
    exitCode: ({ name }) => {
      emit({ event: 'exit-code-called', name });
      switch (name) {
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- a switch over the one failure name is the form that the doc page shows
        case 'ConfigInvalid':
          return 78;
      }
      return name satisfies never;
    },
  });
}

function startShutdown(deps: Cell, throwing: boolean): void {
  runMain(slowOp, {
    deps,
    onShutdown: () => {
      emit({ event: 'shutdown' });
      if (throwing) panic(new Boom({ message: 'shutdown-marker' }));
    },
    report,
  });
}

const SCENARIOS: Readonly<Record<string, Scenario>> = Object.freeze({
  ok: () => {
    runMain(okOp);
    emit({ event: 'returned' });
  },
  'fail-default': () => {
    runMain(failOp);
  },
  'fail-mapped': startFailMapped,
  defect: () => {
    runMain(defectOp, {
      exitCode: () => {
        emit({ event: 'exit-code-called' });
        return 5;
      },
    });
  },
  'bad-code': (argument) => {
    runMain(failOp, { exitCode: () => numberOf(argument), report });
  },
  'code-throws': () => {
    runMain(failOp, {
      exitCode: () => panic(new Boom({ message: 'exitcode-marker' })),
      report,
    });
  },
  'report-false': () => {
    runMain(failOp, { report: false });
  },
  'report-fn': () => {
    runMain(failOp, { report });
  },
  'report-throws': () => {
    runMain(okOp, {
      report: () => panic(new Boom({ message: 'report-marker' })),
    });
  },
  'timeout-ok': (argument) => {
    runMain(instantOp, { exitTimeout: numberOf(argument) });
  },
  'timeout-invalid': startInvalidTimeout,
  'no-process': startWithoutProcess,
  'bad-options': startUntyped,
  'signal-default': (argument) => {
    runMain(killOp(argument === 'SIGINT' ? 'SIGINT' : 'SIGTERM'));
  },
  'signal-hup': () => {
    runMain(killOp('SIGHUP'), { signals: ['SIGHUP'] });
  },
  'signal-none': () => {
    runMain(killOp('SIGTERM'), { signals: [] });
  },
  'shutdown-order': () => {
    startShutdown(asyncCell, false);
  },
  'shutdown-throws': () => {
    startShutdown(cell, true);
  },
  'options-changed': startOptionsChanged,
  'signals-changed': startSignalsChanged,
  'options-counted': startOptionsCounted,
  'options-getter-throws': startGetterThrows,
  'dispose-throws': () => {
    runMain(slowOp, { deps: throwingCell, report });
  },
  hung: (argument) => {
    startHungDisposal(argument === 'report-throws');
  },
  ...signalScenarios(emit, listeners),
  ...contextScenarios({ emit, listeners, nameOf, report }),
});

watchProcess([]);
const scenario = process.argv[2] ?? '';
const start = SCENARIOS[scenario];
if (start === undefined) emit({ event: 'unknown-scenario', scenario });
else start(process.argv[3] ?? '');
