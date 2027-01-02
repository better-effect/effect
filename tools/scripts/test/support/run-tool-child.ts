import { writeSync } from 'node:fs';
import { NamedError, op } from '@better-effect/core';
import { DEFAULT_CLOCK, DEFAULT_SIGNALS } from '@better-effect/kernel';
import { runTool } from '../../../../packages/tools/entry/src/index.ts';
import type { ToolFailure, ToolInput } from '../../../../packages/tools/entry/src/index.ts';

const SCENARIO_VARIABLE = 'RUN_TOOL_SCENARIO';
const CODE_VARIABLE = 'RUN_TOOL_CODE';
const MAIN_RAN_MARKER = 'main-ran';
const UNKNOWN_SCENARIO_EXIT = 99;
const INTERRUPTED_WAIT_MS = 20_000;

class FailureA extends NamedError('FailureA')<{ readonly message: string }> {}
class FailureB extends NamedError('FailureB')<{ readonly message: string }> {}
class FailureC extends NamedError('FailureC')<{ readonly message: string }> {}

function write(stream: number, text: string): void {
  writeSync(stream, `${text}\n`);
}

function failing(error: FailureA | FailureB) {
  return op<{ errors: FailureA | FailureB }>('failing')(async (context) => {
    await Promise.resolve();
    write(1, MAIN_RAN_MARKER);
    return context.fail(error);
  });
}

const FAILURE_CODES = { FailureA: 2, FailureB: 3 };

function listenerCounts(): Readonly<Record<string, number>> {
  return {
    SIGINT: process.listenerCount('SIGINT'),
    SIGTERM: process.listenerCount('SIGTERM'),
    SIGHUP: process.listenerCount('SIGHUP'),
  };
}

function startFailing(error: FailureA | FailureB): void {
  runTool(failing(error), FAILURE_CODES);
}

function startUnmapped(): void {
  const codes: Readonly<Record<string, number>> = { FailureA: 2 };
  runTool(
    op<{ errors: ToolFailure }>('unmapped')((context) =>
      context.fail(new FailureC({ message: 'unmapped-marker' })),
    ),
    codes,
  );
}

function startRejectedCode(): void {
  runTool(failing(new FailureA({ message: 'a-marker' })), {
    FailureA: Number(process.env[CODE_VARIABLE]),
    FailureB: 3,
  });
}

function startEcho(): void {
  runTool(
    op<{ deps: ToolInput }>('echo')(async ({ deps }) => {
      await Promise.resolve();
      write(1, JSON.stringify({ args: deps.args, cwd: deps.cwd }));
    }),
    {},
  );
}

function startListeners(): void {
  runTool(
    op('listeners')(async () => {
      await Promise.resolve();
      write(1, JSON.stringify(listenerCounts()));
    }),
    {},
  );
}

function startDefaultSignals(): void {
  runTool(
    op('defaultSignals')(async () => {
      await Promise.resolve();
      write(1, JSON.stringify(listenerCounts()));
    }),
    {},
    { signals: DEFAULT_SIGNALS },
  );
}

function interruptSelf(): void {
  process.kill(process.pid, 'SIGINT');
}

function startInterrupted(): void {
  runTool(
    op('interrupted')(async (context) => {
      interruptSelf();
      await DEFAULT_CLOCK.sleep(INTERRUPTED_WAIT_MS, { signal: context.signal });
    }),
    {},
    { signals: DEFAULT_SIGNALS },
  );
}

function startOwnText(): void {
  runTool(
    op<{ errors: FailureA }>('ownText')(async (context) => {
      await Promise.resolve();
      write(1, 'own-output');
      write(2, 'own-failure');
      return context.fail(new FailureA({ message: 'a-marker' }));
    }),
    { FailureA: 2 },
    { report: false },
  );
}

function startOwnTextDefect(): void {
  runTool(
    op('ownTextDefect')(async () => Promise.reject(new TypeError('defect-marker'))),
    {},
    { report: false },
  );
}

const SCENARIOS: Readonly<Record<string, () => void>> = Object.freeze({
  ok: () => {
    runTool(
      op('ok')(async () => {
        await Promise.resolve();
      }),
      {},
    );
  },
  echo: startEcho,
  'fail-a': () => {
    startFailing(new FailureA({ message: 'a-marker' }));
  },
  'fail-b': () => {
    startFailing(new FailureB({ message: 'b-marker' }));
  },
  unmapped: startUnmapped,
  defect: () => {
    runTool(
      op('defect')(async () => Promise.reject(new TypeError('defect-marker'))),
      {},
    );
  },
  'bad-code': startRejectedCode,
  listeners: startListeners,
  'default-signals': startDefaultSignals,
  interrupted: startInterrupted,
  'own-text': startOwnText,
  'own-text-defect': startOwnTextDefect,
});

const start = SCENARIOS[process.env[SCENARIO_VARIABLE] ?? ''];
if (start === undefined) {
  write(2, 'unknown scenario');
  process.exitCode = UNKNOWN_SCENARIO_EXIT;
} else {
  start();
}
