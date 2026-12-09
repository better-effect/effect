import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createRequire } from 'node:module';
import { panic } from '@better-effect/core';
import { afterAll, afterEach, describe, expect, it } from '@rstest/core';
import { generateModules, TEMPLATES } from '../src/generate.ts';
import type { Template } from '../src/generate.ts';
import {
  cleanupProjects,
  FIXTURE_TSCONFIG,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

const MAIN_ID = 'airlocks/main.ts';
const PACKAGES_STYLE = { importStyle: 'packages', extension: '.ts' } as const;
const tscPath = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const IMPORT = "import { runMain } from '../airlocks/main.ts';\nexport const m = runMain;\n";
const CASE_TIMEOUT = 60_000;
const HUNG_DEADLINE = 15_000;
const HUNG_LIMIT = 10_000;

function mainTemplate(): Template {
  return TEMPLATES[MAIN_ID];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const PROBE = String.raw`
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

const HUNG = String.raw`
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

const MISSING = `import { NamedError } from '@better-effect/core';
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

const TSC_ERROR = /^([^\s(]+)\((\d+),\d+\): error (TS\d+): (.*)$/gm;

interface Run {
  readonly code: number;
  readonly exitCode: number;
  readonly printed: number;
  readonly printedThrown: number;
}

interface Counts {
  readonly sigint: number;
  readonly sigterm: number;
  readonly sighup: number;
}

interface Stop {
  readonly code: number;
  readonly during: Counts;
  readonly after: Counts;
  readonly printed: number;
}

interface Rejection {
  readonly name: string;
  readonly message: string;
  readonly during: Counts;
  readonly after: Counts;
}

interface Probe {
  readonly ok: Run;
  readonly config: Run;
  readonly busy: Run;
  readonly unmapped: Run;
  readonly nameless: Run;
  readonly broken: Run;
  readonly silentFailure: Run;
  readonly silentDefect: Run;
  readonly custom: Run;
  readonly reportedFailure: readonly string[];
  readonly reportedFinal: readonly string[];
  readonly term: Stop;
  readonly interrupt: Stop;
  readonly hangup: Stop;
  readonly order: readonly string[];
  readonly orderCode: number;
  readonly hookThrows: number;
  readonly disposedAfterHook: boolean;
  readonly disposeThrows: number;
  readonly badTimeouts: readonly Rejection[];
  readonly badCodes: readonly Rejection[];
  readonly sentinelRan: boolean;
  readonly lowest: number;
  readonly highest: number;
  readonly okReportThrows: Run;
  readonly failureReportThrows: Run;
  readonly longBound: number;
  readonly timersBefore: number;
  readonly timersAfter: number;
  readonly warnings: readonly string[];
  readonly constants: Readonly<Record<string, unknown>>;
}

const PROBE_KEYS: readonly string[] = [
  'ok',
  'config',
  'busy',
  'unmapped',
  'nameless',
  'broken',
  'silentFailure',
  'silentDefect',
  'custom',
  'reportedFailure',
  'reportedFinal',
  'term',
  'interrupt',
  'hangup',
  'order',
  'orderCode',
  'hookThrows',
  'disposedAfterHook',
  'disposeThrows',
  'badTimeouts',
  'badCodes',
  'sentinelRan',
  'lowest',
  'highest',
  'okReportThrows',
  'failureReportThrows',
  'longBound',
  'timersBefore',
  'timersAfter',
  'warnings',
  'constants',
];

function isProbe(value: unknown): value is Probe {
  return isRecord(value) && PROBE_KEYS.every((key) => key in value);
}

const NO_LISTENERS: Counts = { sigint: 0, sigterm: 0, sighup: 0 };

let projectPromise: Promise<string> | undefined;

async function project(): Promise<string> {
  projectPromise ??= (async (): Promise<string> => {
    const dir = await makeProject({
      'probe.ts': PROBE,
      'hung.ts': HUNG,
      'package.json': '{"type":"module"}',
      [MAIN_ID]: mainTemplate().text(PACKAGES_STYLE),
    });
    await linkWorkspace(dir, ['core']);
    return dir;
  })();
  return await projectPromise;
}

async function typecheck(dir: string): Promise<{ code: number; output: string }> {
  const checked = await realPorts.exec.run(
    process.execPath,
    [tscPath, '--noEmit', '--pretty', 'false', '-p', 'tsconfig.json'],
    dir,
  );
  return { code: checked.code, output: checked.stdout + checked.stderr };
}

let probePromise: Promise<Probe> | undefined;

async function probe(): Promise<Probe> {
  probePromise ??= (async (): Promise<Probe> => {
    const ran = await realPorts.exec.run(
      process.execPath,
      ['--conditions=@better-effect/source', 'probe.ts'],
      await project(),
    );
    if (ran.code !== 0)
      return panic(new Error(`probe failed (${String(ran.code)}): ${ran.stderr}`));
    const parsed: unknown = JSON.parse(ran.stdout);
    return isProbe(parsed) ? parsed : panic(new Error('probe output has the wrong shape'));
  })();
  return await probePromise;
}

interface Ended {
  readonly code: number | null;
  readonly signal: string | null;
  readonly stdout: string;
  readonly elapsed: number;
  readonly overran: boolean;
}

const children = new Set<ChildProcess>();

async function runHung(dir: string, args: readonly string[]): Promise<Ended> {
  return await new Promise((resolve, reject) => {
    const started = performance.now();
    const child = spawn(
      process.execPath,
      ['--conditions=@better-effect/source', 'hung.ts', ...args],
      {
        cwd: dir,
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: HUNG_DEADLINE,
        killSignal: 'SIGKILL',
      },
    );
    children.add(child);
    let stdout = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      children.delete(child);
      resolve({
        code,
        signal,
        stdout,
        overran: signal === 'SIGKILL',
        elapsed: performance.now() - started,
      });
    });
  });
}

afterEach(() => {
  for (const child of children) child.kill('SIGKILL');
  children.clear();
});

afterAll(cleanupProjects);

describe('templates-main', () => {
  it(
    '[PM-01] [regression] an import of airlocks/main.ts with no file writes it; an existing file is left alone',
    async () => {
      const dir = await makeProject({ 'src/a.ts': IMPORT });
      const result = await generateModules(await projectInfo(dir), ['src/a.ts'], realPorts);
      expect(result).toEqual([{ module: MAIN_ID, path: MAIN_ID, status: 'written' }]);
      expect(await readFileText(dir, MAIN_ID)).toBe(mainTemplate().text(PACKAGES_STYLE));
      const mine = await makeProject({ 'src/a.ts': IMPORT, [MAIN_ID]: '// mine\n' });
      const again = await generateModules(await projectInfo(mine), ['src/a.ts'], realPorts);
      expect(again).toEqual([{ module: MAIN_ID, path: MAIN_ID, status: 'present' }]);
      expect(await readFileText(mine, MAIN_ID)).toBe('// mine\n');
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-02] the template and the programs that call it type-check under strict',
    async () => {
      const checked = await typecheck(await project());
      expect(checked.output).toBe('');
      expect(checked.code).toBe(0);
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-03] a missing or unknown exit-code name and missing deps are compile errors',
    async () => {
      const parsedBase: unknown = JSON.parse(FIXTURE_TSCONFIG);
      const base = isRecord(parsedBase) ? parsedBase : {};
      const dir = await makeProject({
        'tsconfig.json': JSON.stringify({ ...base, include: ['airlocks', 'missing.ts'] }),
        'missing.ts': MISSING,
        'package.json': '{"type":"module"}',
        [MAIN_ID]: mainTemplate().text(PACKAGES_STYLE),
      });
      await linkWorkspace(dir, ['core']);
      const { output } = await typecheck(dir);
      const errors = [...output.matchAll(TSC_ERROR)];
      expect(errors.map(([, file, line, code]) => [file, Number(line), code])).toEqual([
        ['missing.ts', 9, 'TS2741'],
        ['missing.ts', 10, 'TS2353'],
        ['missing.ts', 11, 'TS1360'],
        ['missing.ts', 12, 'TS2554'],
      ]);
      expect(errors[0]?.[4]).toContain('Busy');
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-04] an ok run resolves 0 and sets process.exitCode to 0',
    async () => {
      const { ok } = await probe();
      expect([ok.code, ok.exitCode]).toEqual([0, 0]);
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-05] a mapped failure gets its code; an unmapped or unnamed failure and a defect get 1',
    async () => {
      const result = await probe();
      expect([result.config.code, result.config.exitCode]).toEqual([78, 78]);
      expect(result.busy.code).toBe(75);
      expect([result.unmapped.code, result.nameless.code, result.broken.code]).toEqual([1, 1, 1]);
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-06] the default report prints a failure or a defect once; false prints nothing; a function gets the final result once',
    async () => {
      const result = await probe();
      expect(
        [result.config, result.unmapped, result.nameless, result.broken].map((run) => run.printed),
      ).toEqual([1, 1, 1, 1]);
      expect([result.ok.printed, result.term.printed]).toEqual([0, 0]);
      expect([result.silentFailure.printed, result.silentDefect.printed]).toEqual([0, 0]);
      expect([result.custom.code, result.custom.printed]).toEqual([75, 0]);
      expect(result.reportedFailure).toEqual(['failure']);
      expect(result.reportedFinal).toEqual(['defect']);
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-07] by default SIGINT and SIGTERM are listened to only during the run and give 130 and 143',
    async () => {
      const { term, interrupt } = await probe();
      for (const stop of [term, interrupt]) {
        expect(stop.during).toEqual({ sigint: 1, sigterm: 1, sighup: 0 });
        expect(stop.after).toEqual(NO_LISTENERS);
      }
      expect([term.code, interrupt.code]).toEqual([143, 130]);
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-08] a signals option replaces the default set, and SIGHUP gives 129',
    async () => {
      const { hangup } = await probe();
      expect(hangup.during).toEqual({ sigint: 0, sigterm: 0, sighup: 1 });
      expect(hangup.after).toEqual(NO_LISTENERS);
      expect(hangup.code).toBe(129);
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-09] a signal aborts the run, the run ends, onShutdown runs, the deps are disposed, then runMain resolves',
    async () => {
      const result = await probe();
      expect(result.order).toEqual(['aborted', 'run-ended', 'shutdown', 'disposed', 'resolved']);
      expect(result.orderCode).toBe(143);
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-10] a throwing onShutdown or disposal gives 1, and the deps are still disposed after a throwing hook',
    async () => {
      const result = await probe();
      expect([result.hookThrows, result.disposeThrows]).toEqual([1, 1]);
      expect(result.disposedAfterHook).toBe(true);
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-11] exitTimeout ends a hung disposal with exit code 1, also when the report throws',
    async () => {
      const dir = await project();
      for (const args of [[], ['throw']]) {
        const ended = await runHung(dir, args);
        expect(ended.overran, 'the forced exit did not happen: the child was killed').toBe(false);
        expect([ended.code, ended.signal]).toEqual([1, null]);
        expect(ended.stdout).toBe('reported\n');
        expect(ended.elapsed).toBeLessThan(HUNG_LIMIT);
      }
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-12] an exitTimeout outside the timer range rejects with a RangeError before any listener',
    async () => {
      const { badTimeouts } = await probe();
      expect(badTimeouts).toHaveLength(4);
      for (const rejected of badTimeouts) {
        expect(rejected.name).toBe('RangeError');
        expect(rejected.message).toContain('exitTimeout');
        expect(rejected.message).toContain('0 to 2147483647');
        expect([rejected.during, rejected.after]).toEqual([NO_LISTENERS, NO_LISTENERS]);
      }
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-13] the defaults and limits are exported constants',
    async () => {
      expect((await probe()).constants).toEqual({
        signals: ['SIGINT', 'SIGTERM'],
        exitTimeout: 10_000,
        maxExitTimeout: 2_147_483_647,
        maxExitCode: 255,
      });
    },
    CASE_TIMEOUT,
  );

  it('[PM-14] [regression] the template names onShutdown and never onExit', () => {
    for (const importStyle of ['packages', 'kit'] as const) {
      const text = mainTemplate().text({ importStyle, extension: '.ts' });
      expect(text).toContain('onShutdown');
      expect(text).not.toContain('onExit');
    }
  });

  it(
    '[PM-15] the longest exitTimeout is cleared when the shutdown ends and raises no timer warning',
    async () => {
      const result = await probe();
      expect(result.longBound).toBe(0);
      expect(result.timersAfter).toBe(result.timersBefore);
      expect(result.warnings).not.toContain('TimeoutOverflowWarning');
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-16] a throwing report gives 1 and the thrown value is printed once',
    async () => {
      const result = await probe();
      for (const run of [result.okReportThrows, result.failureReportThrows]) {
        expect([run.code, run.exitCode]).toEqual([1, 1]);
        expect([run.printed, run.printedThrown]).toEqual([1, 1]);
      }
    },
    CASE_TIMEOUT,
  );

  it(
    '[PM-17] an exit code that is not an integer from 0 to 255 rejects before the op starts; 0 and 255 are accepted',
    async () => {
      const result = await probe();
      expect(result.badCodes).toHaveLength(2);
      for (const [index, value] of ['1.5', '256'].entries()) {
        const rejected = result.badCodes[index];
        expect(rejected?.name).toBe('RangeError');
        expect(rejected?.message).toContain('exitCode.ConfigError');
        expect(rejected?.message).toContain(value);
        expect(rejected?.message).toContain('0 to 255');
        expect([rejected?.during, rejected?.after]).toEqual([NO_LISTENERS, NO_LISTENERS]);
      }
      expect(result.sentinelRan).toBe(false);
      expect([result.lowest, result.highest]).toEqual([0, 255]);
    },
    CASE_TIMEOUT,
  );
});
