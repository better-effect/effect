import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { forwardSignalRule } from '../../src/rules/forward-signal.ts';
import { noRawLibraryCallRule } from '../../src/rules/no-raw-library-call.ts';
import { lines, missing } from '../support/forward-signal.ts';

const CORE = "import { airlock, op } from '@better-effect/core';";
const CLIENT = "import { client } from '@aws-sdk/client-dynamodb';";
const COMMAND = 'declare const cmd: object;';
const CALL = 'client.send(cmd)';
const ABORT_CALL = 'client.send(cmd, { abortSignal: signal })';
const AIRLOCK_CONSTANT = 'const io = airlock({ classify: (e: unknown) => e });';

const placeOf = (code: string, text: string): { line: number; column: number } => {
  const before = code.slice(0, code.indexOf(text)).split('\n');
  return { line: before.length, column: (before.at(-1) ?? '').length + 1 };
};

const rawCallAt = (code: string): ExpectedReport => {
  const { line, column } = placeOf(code, CALL);
  return reportAt('rawLibraryCall', line, column);
};

const missingAt = (code: string): ExpectedReport => {
  const { line, column } = placeOf(code, CALL);
  return missing(line, column, code.replace(CALL, ABORT_CALL), 'send');
};

const inOp = (...body: string[]): string =>
  lines(CORE, CLIENT, COMMAND, 'export const probe = op()(async ({ signal }) => {', ...body, '});');

interface RawCallSource {
  readonly place: string;
  readonly code: string;
}

const RAW_CALL_SOURCES: readonly RawCallSource[] = [
  {
    place: 'an awaited call in an op body',
    code: lines(
      CORE,
      CLIENT,
      COMMAND,
      'export const probe = op()(async () => {',
      `  await ${CALL};`,
      '});',
    ),
  },
  {
    place: 'a returned call in an op body',
    code: lines(
      CORE,
      CLIENT,
      COMMAND,
      'export const probe = op()(async () => {',
      `  return ${CALL};`,
      '});',
    ),
  },
  {
    place: 'a call that is the arrow body of the op',
    code: lines(CORE, CLIENT, COMMAND, `export const probe = op()(async () => ${CALL});`),
  },
  {
    place: 'an awaited call in a function nested in the op body',
    code: lines(
      CORE,
      CLIENT,
      COMMAND,
      'declare const ids: string[];',
      'export const probe = op()(async () => {',
      `  await Promise.all(ids.map(async () => await ${CALL}));`,
      '});',
    ),
  },
];

const FORWARD_SIGNAL_FIRST_ID = 1;
const RAW_LIBRARY_CALL_FIRST_ID = 5;

const caseTag = (first: number, index: number): string =>
  `[FSR-${String(first + index).padStart(2, '0')}]`;

const forwardSignalSkips: ValidCase[] = RAW_CALL_SOURCES.map((source, index) => ({
  name: `${caseTag(FORWARD_SIGNAL_FIRST_ID, index)} forward-signal gives no report for ${source.place}, which no-raw-library-call reports`,
  code: source.code,
}));

const rawLibraryCallStays: InvalidCase[] = RAW_CALL_SOURCES.map((source, index) => ({
  name: `${caseTag(RAW_LIBRARY_CALL_FIRST_ID, index)}[regression] no-raw-library-call reports ${source.place} once`,
  code: source.code,
  errors: [rawCallAt(source.code)],
  output: null,
}));

const IN_LOCAL_AIRLOCK = lines(
  CORE,
  CLIENT,
  COMMAND,
  AIRLOCK_CONSTANT,
  `export const probe = () => io((signal) => ${CALL});`,
);

const STORED_AND_AWAITED = inOp(`  const pending = ${CALL};`, '  await pending;');

const FROM_OWN_FILE = lines(
  CORE,
  "import { client } from './client.ts';",
  COMMAND,
  'export const probe = op()(async ({ signal }) => {',
  `  await ${CALL};`,
  '});',
);

const inImportedAirlock = (folder: string): string =>
  lines(
    CORE,
    `import { dynamo } from '../${folder}/aws.ts';`,
    CLIENT,
    COMMAND,
    'export const probe = op()(async ({ use, signal }) =>',
    `  use(dynamo(() => ${CALL})));`,
  );

const IN_AIRLOCKS_FOLDER = inImportedAirlock('airlocks');
const IN_GATEWAYS_FOLDER = inImportedAirlock('gateways');
const AWAITED_IN_OP = inOp(`  await ${CALL};`);

const CONTROLLER_LINK = lines(
  CORE,
  CLIENT,
  COMMAND,
  "export const probe = op('probe')(async ({ signal }) => {",
  '  const controller = new AbortController();',
  '  return await client.send(cmd, { abortSignal: controller.signal });',
  '});',
);

const controllerReport = (): ExpectedReport => {
  const { line, column } = placeOf(CONTROLLER_LINK, 'controller.signal');
  return reportAt('unlinkedControllerSignal', line, column, {
    controller: 'controller',
    run: 'signal',
  });
};

const forwardSignalReports: InvalidCase[] = [
  {
    name: '[FSR-09][regression] forward-signal still reports a call in the callback of a local airlock constant',
    code: IN_LOCAL_AIRLOCK,
    errors: [missingAt(IN_LOCAL_AIRLOCK)],
    output: null,
  },
  {
    name: '[FSR-10][regression] forward-signal still reports a call stored in a constant and awaited later',
    code: STORED_AND_AWAITED,
    errors: [missingAt(STORED_AND_AWAITED)],
    output: null,
  },
  {
    name: '[FSR-11][regression] forward-signal still reports a call on a client imported from own code',
    code: FROM_OWN_FILE,
    errors: [missingAt(FROM_OWN_FILE)],
    output: null,
  },
  {
    name: '[FSR-12][regression] forward-signal still reports a call in the callback of an airlock imported from the airlocks folder',
    code: IN_AIRLOCKS_FOLDER,
    errors: [missingAt(IN_AIRLOCKS_FOLDER)],
    output: null,
  },
  {
    name: '[FSR-13] forward-signal reports the call when allow gives the package to noRawLibraryCall',
    code: AWAITED_IN_OP,
    options: [{ noRawLibraryCall: { allow: ['@aws-sdk/client-dynamodb'] } }],
    errors: [missingAt(AWAITED_IN_OP)],
    output: null,
  },
  {
    name: '[FSR-14] forward-signal reports the call when airlockDirs gives the folder to noRawLibraryCall',
    code: IN_GATEWAYS_FOLDER,
    options: [{ noRawLibraryCall: { airlockDirs: ['gateways'] } }],
    errors: [missingAt(IN_GATEWAYS_FOLDER)],
    output: null,
  },
  {
    name: '[FSR-15][regression] forward-signal still reports a controller signal passed to a raw library call',
    code: CONTROLLER_LINK,
    errors: [controllerReport()],
    output: CONTROLLER_LINK.replace(
      'controller.signal',
      'AbortSignal.any([signal, controller.signal])',
    ),
  },
];

const TYPED_SYNC_CALL = lines(
  CORE,
  "import { count } from 'sync-helpers';",
  'export const probe = op()(async () => {',
  '  await count();',
  '});',
);

const typedSyncCallReport = (): ExpectedReport => {
  const { line, column } = placeOf(TYPED_SYNC_CALL, 'count()');
  return reportAt('missingSignal', line, column, { name: 'count' });
};

const typedInvalid: InvalidCase[] = [
  {
    name: '[FSR-16][regression] with type information forward-signal still reports a call whose result rules out then',
    code: TYPED_SYNC_CALL,
    options: [{ functions: [{ name: 'count', argIndex: 0 }] }],
    errors: [typedSyncCallReport()],
    output: null,
  },
];

runRuleCases(
  'forward-signal (a call that no-raw-library-call reports)',
  forwardSignalRule,
  { valid: forwardSignalSkips, invalid: [] },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'no-raw-library-call (the call that forward-signal skips)',
  noRawLibraryCallRule,
  { valid: [], invalid: rawLibraryCallStays },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'forward-signal (a call that no-raw-library-call leaves alone)',
  forwardSignalRule,
  { valid: [], invalid: forwardSignalReports },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'forward-signal (typed, a result that rules out then)',
  forwardSignalRule,
  { valid: [], invalid: typedInvalid },
  { hosts: ['eslint'], typed: true },
);

const OPTION_VALUES: readonly unknown[] = [
  {},
  { allow: ['zod'] },
  { airlockDirs: ['gateways'] },
  { allow: 'zod' },
  { airlockDirs: 'gateways' },
  { unknown: true },
];

const takenByForwardSignal = (value: unknown): boolean =>
  acceptsOptions('forward-signal', forwardSignalRule, [{ noRawLibraryCall: value }]);

const takenByRawLibraryCall = (value: unknown): boolean =>
  acceptsOptions('no-raw-library-call', noRawLibraryCallRule, [value]);

describe('forward-signal (the values of noRawLibraryCall)', () => {
  it('[FSR-3762-1][regression] an unknown key is rejected by the schema', () => {
    expect(takenByForwardSignal({ unknown: true })).toBe(false);
  });

  it('[FSR-3762-2][regression] allow as a string is rejected by the schema', () => {
    expect(takenByForwardSignal({ allow: '@aws-sdk/client-dynamodb' })).toBe(false);
  });

  it('[FSR-3762-3][regression] lists of packages and folders are accepted', () => {
    expect(takenByForwardSignal({ allow: ['zod'], airlockDirs: ['gateways'] })).toBe(true);
  });

  it('[FSR-3762-4][regression] noRawLibraryCall takes the same values as the options of no-raw-library-call', () => {
    expect(OPTION_VALUES.map(takenByForwardSignal)).toStrictEqual(
      OPTION_VALUES.map(takenByRawLibraryCall),
    );
  });
});
