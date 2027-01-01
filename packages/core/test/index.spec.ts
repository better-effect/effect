import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import {
  DEFAULT_RELEASE_DEADLINE_MS,
  NamedError,
  TimeoutLimitError,
  airlock,
  all,
  op,
  recover,
  run,
  timeout,
} from '../src/index.ts';
import {
  parseJSONObject,
  pathExists,
  readJSON,
  readText,
  typescriptFilesUnder,
} from '../../kernel/test/support/files.ts';
import { runNode } from '../../kernel/test/support/node-child.ts';
import { COMPILE_TIMEOUT_MS, compileScratch } from '../../kernel/test/support/scratch-compile.ts';
import type { ScratchProject } from '../../kernel/test/support/scratch-compile.ts';
import { entryNamespace } from './support/entry-fixtures.ts';

const CORE_DIR = fileURLToPath(new URL('..', import.meta.url));
const ENTRY_PATH = join(CORE_DIR, 'src', 'index.ts');
const DIST_PATH = join(CORE_DIR, 'dist', 'index.js');
const SMOKE_PATH = join(CORE_DIR, 'test', 'smoke.ts');
const PACKAGE_PATH = join(CORE_DIR, 'package.json');
const REPOSITORY_DIR = join(CORE_DIR, '..', '..');
const SCRATCH_PROJECT: ScratchProject = {
  scratchRoot: join(CORE_DIR, 'node_modules'),
  typetestConfigPath: join(CORE_DIR, 'test', 'tsconfig.typetest.json'),
  baseConfigPath: join(REPOSITORY_DIR, 'tsconfig.base.json'),
  tscPath: join(REPOSITORY_DIR, 'node_modules', 'typescript', 'lib', 'tsc.js'),
};
const ENTRY_NAME_COUNT = 51;

const CONSTANT_TYPES: ReadonlyMap<string, string> = new Map([
  ['AIRLOCK_RETRY_BASE', 'number'],
  ['AIRLOCK_RETRY_FACTOR', 'number'],
  ['AIRLOCK_RETRY_MAX_DELAY', 'number'],
  ['AIRLOCK_RETRY_TIMES', 'number'],
  ['DEFAULT_ABANDON_ON_ABORT', 'boolean'],
  ['DEFAULT_ABANDON_AFTER', 'number'],
  ['DEFAULT_ATTEMPT', 'number'],
  ['DEFAULT_CLOCK', 'object'],
  ['DEFAULT_CONCURRENCY', 'string'],
  ['DEFAULT_DETACH_GRACE', 'number'],
  ['DEFAULT_EXIT_TIMEOUT', 'number'],
  ['DEFAULT_ON_EXIT', 'string'],
  ['DEFAULT_RELEASE_DEADLINE_MS', 'number'],
  ['DEFAULT_SIGNAL', 'object'],
  ['DEFAULT_SIGNALS', 'object'],
  ['cryptoIds', 'object'],
]);

const SOURCE_BINDINGS: [string, 'airlock' | 'scope'][] = [
  ['AIRLOCK_RETRY_BASE', 'airlock'],
  ['AIRLOCK_RETRY_FACTOR', 'airlock'],
  ['AIRLOCK_RETRY_MAX_DELAY', 'airlock'],
  ['AIRLOCK_RETRY_TIMES', 'airlock'],
  ['DEFAULT_ABANDON_ON_ABORT', 'airlock'],
  ['AbandonedWork', 'scope'],
  ['DEFAULT_ABANDON_AFTER', 'scope'],
  ['DEFAULT_ON_EXIT', 'scope'],
  ['scope', 'scope'],
];

const HOST_OBJECTS: readonly string[] = Object.freeze([
  'DEFAULT_CLOCK',
  'DEFAULT_SIGNAL',
  'cryptoIds',
]);

const REMOVED_NAMES: readonly string[] = [
  'runOrThrow',
  'OpFailure',
  'fromPromise',
  'TYPED_FAILURE_MESSAGE',
  'START_SETTLE_TURNS',
];

const INTERNAL_NAMES: readonly string[] = [
  'FailSignal',
  'invoke',
  'NEVER_ABORTED_SIGNAL',
  'MAX_SYNC_DEPTH',
  'LOSER_ABORT_MESSAGE',
  'linkAbort',
  'combine',
  'settleTurns',
  'REAL_CLOCK',
  'INVALID_ON_EXIT_MESSAGE',
  'INVALID_ABANDON_AFTER_MESSAGE',
];

const TYPE_CONSUMER = [
  "import type { FailureClass, ScopeOptions } from '../../src/index.ts';",
  "import type { FailureClass as AirlockFailureClass } from '../../../kernel/src/airlock.ts';",
  "import type { ScopeOptions as ScopeModuleOptions } from '../../../kernel/src/scope.ts';",
  "import { expectEqual } from '../../../kernel/test/support/expect-type.ts';",
  '',
  'expectEqual<FailureClass, AirlockFailureClass>();',
  'expectEqual<ScopeOptions, ScopeModuleOptions>();',
  '',
].join('\n');

const WAVE_A_NAMES = [
  'AIRLOCK_RETRY_BASE',
  'AIRLOCK_RETRY_FACTOR',
  'AIRLOCK_RETRY_MAX_DELAY',
  'AIRLOCK_RETRY_TIMES',
  'AbandonedWork',
  'DEFAULT_ABANDON_ON_ABORT',
  'DEFAULT_ABANDON_AFTER',
  'DEFAULT_ATTEMPT',
  'DEFAULT_CLOCK',
  'DEFAULT_CONCURRENCY',
  'DEFAULT_DETACH_GRACE',
  'DEFAULT_EXIT_TIMEOUT',
  'DEFAULT_ON_EXIT',
  'DEFAULT_RANDOM',
  'DEFAULT_RELEASE_DEADLINE_MS',
  'DEFAULT_SIGNAL',
  'DEFAULT_SIGNALS',
  'NamedError',
  'TimeoutLimitError',
  'airlock',
  'airlockSync',
  'all',
  'allSettled',
  'any',
  'asResult',
  'causeOf',
  'cryptoIds',
  'err',
  'idempotent',
  'isTransient',
  'map',
  'mapError',
  'ok',
  'op',
  'orElse',
  'panic',
  'provide',
  'race',
  'recover',
  'resource',
  'run',
  'runMain',
  'scope',
  'settle',
  'settleSync',
  'shield',
  'tap',
  'timeout',
  'unreachable',
  'unwrap',
  'yieldNow',
];

function moduleURL(path: string): string {
  return JSON.stringify(pathToFileURL(path).href);
}

describe('core/index', () => {
  it('[regression] the entry exports exactly the 51 runtime names', async () => {
    const keys = Object.keys(await entryNamespace()).toSorted();
    expect(keys).toStrictEqual([...WAVE_A_NAMES].toSorted());
    expect(keys).toHaveLength(ENTRY_NAME_COUNT);
  });

  it('[new] isTransient is the binding of the airlock module', async () => {
    const own: unknown = Reflect.get(await import('../../kernel/src/airlock.ts'), 'isTransient');
    expect(typeof own).toBe('function');
    expect(Reflect.get(await entryNamespace(), 'isTransient')).toBe(own);
  });

  for (const [name, module] of SOURCE_BINDINGS) {
    it(`[PS-01] ${name} is the binding of the ${module} module`, async () => {
      const source: Record<string, unknown> = {
        ...(module === 'airlock'
          ? await import('../../kernel/src/airlock.ts')
          : await import('../../kernel/src/scope.ts')),
      };
      expect(source[name]).toBeDefined();
      expect((await entryNamespace())[name]).toBe(source[name]);
    });
  }

  for (const removed of REMOVED_NAMES) {
    it(`[new] removed names are not exported: ${removed}`, async () => {
      const ns = await entryNamespace();
      expect(Object.keys(ns)).not.toContain(removed);
      expect(Object.keys(ns)).toContain('run');
    });
  }

  it('[new] there is no default export and no namespace object', async () => {
    const ns = await entryNamespace();
    expect(Object.keys(ns)).not.toContain('default');
    expect(Object.keys(ns).length).toBeGreaterThan(2);
    for (const [name, value] of Object.entries(ns)) {
      expect(typeof value, name).toBe(CONSTANT_TYPES.get(name) ?? 'function');
    }
  });

  for (const internal of INTERNAL_NAMES) {
    const label =
      internal === 'INVALID_ON_EXIT_MESSAGE' || internal === 'INVALID_ABANDON_AFTER_MESSAGE'
        ? '[regression]'
        : '[new]';
    it(`${label} internal helpers and defaults are not exported: ${internal}`, async () => {
      const ns = await entryNamespace();
      expect(Object.keys(ns)).not.toContain(internal);
      expect(Object.keys(ns)).toContain('run');
    });
  }

  it('[new] the public release bound is the number 30000', () => {
    expect(DEFAULT_RELEASE_DEADLINE_MS).toBe(30000);
    expect(typeof DEFAULT_RELEASE_DEADLINE_MS).toBe('number');
  });

  it('[new] every exported default constant is a named constant with its documented value', async () => {
    const ns = await entryNamespace();
    const constants = Object.entries(ns)
      .filter(([name, value]) => typeof value !== 'function' && !HOST_OBJECTS.includes(name))
      .toSorted(([left], [right]) => {
        if (left < right) {
          return -1;
        }
        return left > right ? 1 : 0;
      });
    expect(constants).toStrictEqual([
      ['AIRLOCK_RETRY_BASE', 100],
      ['AIRLOCK_RETRY_FACTOR', 2],
      ['AIRLOCK_RETRY_MAX_DELAY', 2000],
      ['AIRLOCK_RETRY_TIMES', 3],
      ['DEFAULT_ABANDON_AFTER', Infinity],
      ['DEFAULT_ABANDON_ON_ABORT', false],
      ['DEFAULT_ATTEMPT', 1],
      ['DEFAULT_CONCURRENCY', 'unbounded'],
      ['DEFAULT_DETACH_GRACE', 30000],
      ['DEFAULT_EXIT_TIMEOUT', 10000],
      ['DEFAULT_ON_EXIT', 'abort'],
      ['DEFAULT_RELEASE_DEADLINE_MS', 30000],
      ['DEFAULT_SIGNALS', ['SIGINT', 'SIGTERM']],
    ]);
  });

  it('[new] classes are real classes', () => {
    const timeoutError = new TimeoutLimitError({ ms: 5 });
    expect(timeoutError).toBeInstanceOf(Error);
    expect(timeoutError).toBeInstanceOf(TimeoutLimitError);
    class X extends NamedError('X') {}
    const instance = new X();
    expect(instance).toBeInstanceOf(Error);
    expect(instance.name).toBe('X');
  });

  it('[new] type-only names are not runtime keys', async () => {
    const keys = Object.keys(await entryNamespace());
    expect(keys).toContain('run');
    for (const name of [
      'Op',
      'Result',
      'Scope',
      'Task',
      'Clock',
      'RunContext',
      'OpContext',
      'Resource',
      'Airlock',
      'SleepOptions',
      'ScopeOptions',
      'FailureClass',
    ]) {
      expect(keys).not.toContain(name);
    }
  });

  it(
    '[PS-02] the scope options and failure class types are importable from the entry',
    () => {
      expect(compileScratch(SCRATCH_PROJECT, TYPE_CONSUMER)).toStrictEqual({
        status: 0,
        codes: [],
      });
    },
    COMPILE_TIMEOUT_MS,
  );

  it('[new] the entry file has no wildcard re-export and no namespace import', () => {
    const text = readText(ENTRY_PATH);
    expect(text).not.toMatch(/export\s+(type\s+)?\*/);
    expect(text).not.toMatch(/import\s+\*\s+as/);
    const exportLines = text.split('\n').filter((line) => line.startsWith('export'));
    expect(exportLines.length).toBeGreaterThan(0);
    for (const line of exportLines) {
      expect(line).toMatch(/^export (type )?\{/);
    }
    for (const name of WAVE_A_NAMES) expect(text).toContain(name);
  });

  it('[new] importing the entry has no side effects', () => {
    const child = runNode(['--input-type=module', '-e', `await import(${moduleURL(ENTRY_PATH)});`]);
    expect(child.stdout).toBe('');
    expect(child.stderr).toBe('');
    expect(child.status).toBe(0);
    const listed = runNode([
      '--input-type=module',
      '-e',
      `const ns = await import(${moduleURL(ENTRY_PATH)}); process.stdout.write(Object.keys(ns).length.toString());`,
    ]);
    expect(listed.stdout).toBe(String(ENTRY_NAME_COUNT));
  });

  it('[new] the built entry has no side effects either', () => {
    expect(readJSON(PACKAGE_PATH)['sideEffects']).toBe(false);
    if (!pathExists(DIST_PATH)) return;
    const child = runNode([
      '--input-type=module',
      '-e',
      `const ns = await import(${moduleURL(DIST_PATH)}); process.stdout.write(JSON.stringify({ count: Object.keys(ns).length, active: process.getActiveResourcesInfo() }));`,
    ]);
    expect(child.stderr).toBe('');
    expect(child.status).toBe(0);
    const report = parseJSONObject(child.stdout);
    expect(report['active']).not.toContain('Timeout');
    expect(report['active']).not.toContain('Immediate');
  });

  it('[new] PR 55 style import works with the phase 3 names', async () => {
    for (const fn of [op, run, airlock, recover, timeout, all, NamedError]) {
      expect(typeof fn).toBe('function');
    }
    const ns = await import('../src/index.ts');
    // @ts-expect-error -- fromPromise is not exported any more
    expect(ns.fromPromise).toBeUndefined();
    // @ts-expect-error -- runOrThrow is not exported any more
    expect(ns.runOrThrow).toBeUndefined();
    const outcome = await run(
      op('index-618')(async () => {
        await Promise.resolve();
        return 1;
      }),
    );
    expect(outcome).toStrictEqual({ kind: 'ok', value: 1 });
  });

  it('[new] the package has only the root entry', () => {
    const exportsMap = readJSON(PACKAGE_PATH)['exports'];
    expect(typeof exportsMap).toBe('object');
    const keys = (
      typeof exportsMap === 'object' && exportsMap !== null ? Object.keys(exportsMap) : []
    ).filter((key) => key !== './package.json');
    expect(keys).toStrictEqual(['.']);
    expect(keys.some((key) => key.startsWith('./'))).toBe(false);
  });

  it('[new] the package runs under native type stripping with no loader and no build', () => {
    const child = runNode([SMOKE_PATH]);
    expect(child.status).toBe(0);
    expect(child.stdout).toContain('core smoke ok');
    expect(child.stderr).toBe('');
  });

  it('[new] any mismatch in the smoke file makes the child exit non-zero', () => {
    const child = runNode([SMOKE_PATH], { env: { CORE_SMOKE_BREAK: '1' } });
    expect(child.status).toBe(1);
    expect(child.stdout).not.toContain('core smoke ok');
  });

  it('[new] running under an older Node without disposal support is not supported', () => {
    expect(readJSON(PACKAGE_PATH)['engines']).toStrictEqual({ node: '>=24' });
    for (const file of typescriptFilesUnder(join(CORE_DIR, 'src'))) {
      const text = readText(file);
      expect(text).not.toMatch(/Symbol\.asyncDispose\s*=[^=]/);
      expect(text).not.toMatch(/Symbol\.dispose\s*=[^=]/);
      expect(text).not.toMatch(/defineProperty\(\s*Symbol\s*,\s*['"](async)?[dD]ispose/);
    }
  });
});
