import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { forwardSignalRule } from '../../src/rules/forward-signal.ts';
import { lines, missing } from '../support/forward-signal.ts';

const CORE_IMPORT = "import { airlock, op } from '@better-effect/core';";
const AIRLOCK_TYPE_IMPORT = "import type { Airlock } from '@better-effect/core';";
const PLATFORM_IMPORT = "import { execFileSync, execSync, spawnSync } from 'node:child_process';";
const DOWNLOAD =
  'declare function download(url: string, options?: { signal?: AbortSignal }): Promise<void>;';
const CLASSIFY = 'airlock({ classify: (e: unknown) => e })';

const reported = (code: string, call: string, name?: string): ExpectedReport => {
  const before = code.slice(0, code.indexOf(call)).split('\n');
  const line = before.length;
  const column = (before.at(-1) ?? '').length + 1;
  return missing(line, column, code.replace(call, `${call.slice(0, -1)}, { signal })`), name);
};

const invalidAt = (name: string, code: string, call: string, callee?: string): InvalidCase => ({
  name,
  code,
  errors: [reported(code, call, callee)],
  output: null,
});

const SYNC_CALLS_IN_AIRLOCK = lines(
  CORE_IMPORT,
  PLATFORM_IMPORT,
  `const io = ${CLASSIFY};`,
  'export const probe = () =>',
  '  io(() => {',
  "    spawnSync('git');",
  "    execFileSync('git');",
  "    execSync('git');",
  '    return Promise.resolve();',
  '  });',
);

const SYNC_CALLS_IN_OP = lines(
  CORE_IMPORT,
  PLATFORM_IMPORT,
  'export const probe = () =>',
  '  op()(async ({ signal }) => {',
  "    spawnSync('git');",
  "    execFileSync('git');",
  "    execSync('git');",
  '  });',
);

const SYNC_CALL_THROUGH_ALIAS = lines(
  CORE_IMPORT,
  PLATFORM_IMPORT,
  `const io = ${CLASSIFY};`,
  'const run = spawnSync;',
  'export const probe = () =>',
  '  io(() => {',
  "    run('git');",
  '    return Promise.resolve();',
  '  });',
);

const NOT_AIRLOCKS = lines(
  CORE_IMPORT,
  DOWNLOAD,
  'declare function local(call: (signal: AbortSignal) => Promise<void>): void;',
  'declare function make(): (call: (signal: AbortSignal) => Promise<void>) => void;',
  'const built = make();',
  'export const a = (url: string) => local((signal) => download(url));',
  'export const b = (url: string) => built((signal) => download(url));',
  'export const c = (other: (call: (signal: AbortSignal) => Promise<void>) => void, url: string) =>',
  '  other((signal) => download(url));',
);

const SYNC_AND_ASYNC = lines(
  CORE_IMPORT,
  PLATFORM_IMPORT,
  DOWNLOAD,
  `const io = ${CLASSIFY};`,
  'export const get = (url: string) =>',
  '  io((signal) => {',
  "    spawnSync('git');",
  '    return download(url);',
  '  });',
);

const ASYNC_SYNC_NAME = lines(
  CORE_IMPORT,
  'declare function downloadSync(url: string, options?: { signal?: AbortSignal }): Promise<void>;',
  `const io = ${CLASSIFY};`,
  'export const get = (url: string) => io((signal) => downloadSync(url));',
);

const USER_SPAWN_SYNC = lines(
  CORE_IMPORT,
  'declare function spawnSync(command: string, options?: { signal?: AbortSignal }): Promise<void>;',
  `const io = ${CLASSIFY};`,
  "export const get = () => io((signal) => spawnSync('git'));",
);

const LOCAL_AIRLOCK = lines(
  CORE_IMPORT,
  DOWNLOAD,
  'export const get = (url: string) => {',
  `  const local = ${CLASSIFY};`,
  '  return local((signal) => download(url));',
  '};',
);

const FACTORY_AIRLOCK = lines(
  CORE_IMPORT,
  AIRLOCK_TYPE_IMPORT,
  DOWNLOAD,
  'declare function make(): Airlock<unknown>;',
  'export const get = (url: string) => {',
  '  const probe = make();',
  '  return probe((signal) => download(url));',
  '};',
);

const PARAMETER_AIRLOCK = lines(
  CORE_IMPORT,
  AIRLOCK_TYPE_IMPORT,
  DOWNLOAD,
  'export const get = (probe: Airlock<unknown>, url: string) =>',
  '  probe((signal) => download(url));',
);

const TOP_LEVEL_AIRLOCK = lines(
  CORE_IMPORT,
  AIRLOCK_TYPE_IMPORT,
  DOWNLOAD,
  `const probe: Airlock<unknown> = ${CLASSIFY};`,
  'export const get = (url: string) => probe((signal) => download(url));',
);

const typedValid: ValidCase[] = [
  {
    name: '[FS-01] a synchronous child_process call in an airlock callback is not reported',
    code: SYNC_CALLS_IN_AIRLOCK,
  },
  {
    name: '[FS-02] a synchronous child_process call in an op body is not reported',
    code: SYNC_CALLS_IN_OP,
  },
  {
    name: '[FS-03] a synchronous child_process call written through an alias is not reported',
    code: SYNC_CALL_THROUGH_ALIAS,
  },
  { name: '[FS-08][regression] a callee that is not an airlock is not judged', code: NOT_AIRLOCKS },
];

const typedInvalid: InvalidCase[] = [
  invalidAt(
    '[FS-04] only the asynchronous call is reported when a callback holds both',
    SYNC_AND_ASYNC,
    'download(url)',
    'download',
  ),
  invalidAt(
    '[FS-05][regression] an asynchronous function named like a synchronous twin is still reported',
    ASYNC_SYNC_NAME,
    'downloadSync(url)',
    'downloadSync',
  ),
  invalidAt(
    '[FS-05][regression] a user function named spawnSync that is not from child_process is still reported',
    USER_SPAWN_SYNC,
    "spawnSync('git')",
    'spawnSync',
  ),
  invalidAt(
    '[FS-06] a call in the callback of an airlock held in a constant inside a function is reported',
    LOCAL_AIRLOCK,
    'download(url)',
    'download',
  ),
  invalidAt(
    '[FS-06] a call in the callback of an airlock returned by a factory is reported',
    FACTORY_AIRLOCK,
    'download(url)',
    'download',
  ),
  invalidAt(
    '[FS-06] a call in the callback of an airlock taken as a parameter is reported',
    PARAMETER_AIRLOCK,
    'download(url)',
    'download',
  ),
  invalidAt(
    '[FS-06][regression] a call in the callback of a typed top-level airlock is reported',
    TOP_LEVEL_AIRLOCK,
    'download(url)',
    'download',
  ),
];

const PLAIN_LOCAL_AIRLOCK = lines(
  CORE_IMPORT,
  'export const load = (url: string) => {',
  `  const io = ${CLASSIFY};`,
  '  return io((signal) => fetch(url));',
  '};',
);

const PLAIN_NOT_AIRLOCK = lines(
  CORE_IMPORT,
  'declare function local(call: (signal: AbortSignal) => Promise<Response>): void;',
  'export const load = (url: string) => {',
  '  local((signal) => fetch(url));',
  '};',
);

const plainValid: ValidCase[] = [
  {
    name: '[FS-08][regression] without type information a local function that is not an airlock is not judged',
    code: PLAIN_NOT_AIRLOCK,
  },
];

const plainInvalid: InvalidCase[] = [
  invalidAt(
    '[FS-07] without type information a call in the callback of a local airlock constant is reported',
    PLAIN_LOCAL_AIRLOCK,
    'fetch(url)',
    'fetch',
  ),
];

runRuleCases(
  'forward-signal (sync calls and airlock spellings, typed)',
  forwardSignalRule,
  { valid: typedValid, invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);

runRuleCases(
  'forward-signal (airlock spellings, untyped)',
  forwardSignalRule,
  { valid: plainValid, invalid: plainInvalid },
  { hosts: ['eslint', 'oxlint'] },
);
