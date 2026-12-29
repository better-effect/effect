import type { InvalidCase, ValidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import {
  CREATED,
  FACTORY,
  FILENAME,
  IMPORTS,
  MAKE,
  WIRE,
  WIRED_FACTORY,
  bothCalls,
  bothRuns,
  lines,
  rewritten,
} from '../support/managed-runtime-cases.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

const IMPORTED = "import { build } from './client.ts';";
const HOLDER = 'const rt = build();';
const CALLS = bothCalls('p');
const AT_FACTORY: ExpectedReport = reportAt('fallbackLayer', 2, 21);

const memberAt = (member: string, line: number, column: number): ExpectedReport =>
  reportAt('fallbackRuntimeMember', line, column, { api: `ManagedRuntime.${member}` });

const makesIn = (row: string, messageId = 'fallbackLayer'): readonly ExpectedReport[] =>
  [...row.matchAll(/ManagedRuntime\.make/gu)].map((found) =>
    reportAt(messageId, 2, found.index + 1),
  );

const kept = (
  name: string,
  source: readonly string[],
  errors: readonly ExpectedReport[] = [AT_FACTORY],
): InvalidCase => ({
  name,
  filename: FILENAME,
  code: lines(IMPORTS, ...source),
  errors,
  output: null,
});

const untouched = (name: string, ...source: readonly string[]): ValidCase => ({
  name,
  filename: FILENAME,
  code: lines(IMPORTED, ...source),
});

const consumers: readonly InvalidCase[] = [
  kept(
    '[RTC-172] two unmapped calls keep the factory and both member findings @DL-294',
    [FACTORY, HOLDER, 'rt.runSync(p);', 'rt.runFork(p);'],
    [AT_FACTORY, memberAt('runSync', 4, 1), memberAt('runFork', 5, 1)],
  ),
  kept(
    '[RTC-173] an unsupported exit use keeps the factory and the exit finding @DL-294',
    [FACTORY, HOLDER, 'const exit = await rt.runPromiseExit(p);', 'log(exit);'],
    [AT_FACTORY, reportAt('fallbackExitUsage', 5, 1)],
  ),
  kept('[RTC-74] a second name of the handle keeps the factory and both runs @DL-294', [
    FACTORY,
    HOLDER,
    'const next = rt;',
    ...CALLS,
  ]),
  kept('[RTC-75] a computed disposal keeps the factory and both runs @DL-294', [
    FACTORY,
    HOLDER,
    ...CALLS,
    'await rt[Symbol.asyncDispose]();',
  ]),
  kept('[RTC-76] a type query of the handle keeps the factory and both runs @DL-294', [
    FACTORY,
    HOLDER,
    ...CALLS,
    'type Client = typeof rt;',
  ]),
  kept('[RTC-77] a handle that is an argument keeps the factory and both runs @DL-294', [
    FACTORY,
    HOLDER,
    ...CALLS,
    'keep(rt);',
  ]),
  kept('[RTC-78] a blocked second holder keeps the factory and the runs of the first @DL-294', [
    FACTORY,
    `async function one() { const rt = build(); ${CALLS.join(' ')} }`,
    'function two() { const rt = build(); keep(rt); }',
  ]),
  kept('[RTC-79] a run on a call of the factory that no name holds keeps the factory @DL-294', [
    FACTORY,
    ...bothCalls('p', 'build()'),
  ]),
  kept('[RTC-80] a second name of the factory keeps the factory and both runs @DL-294', [
    FACTORY,
    HOLDER,
    'const other = build;',
    ...CALLS,
  ]),
  kept(
    '[RTC-81] a blocked handle keeps the finding of its runFork @DL-294',
    [FACTORY, HOLDER, 'const next = rt;', ...CALLS, 'rt.runFork(p);'],
    [AT_FACTORY, memberAt('runFork', 7, 1)],
  ),
  kept(
    '[RTC-82] [regression] a run on a runtime that no name holds stays @DL-294',
    bothCalls('p', CREATED),
    [reportAt('fallbackLayer', 2, 7), reportAt('fallbackLayer', 3, 7)],
  ),
  rewritten(
    '[RTC-83] a factory that the module exports by a list is rewritten with its runs @DL-294',
    [FACTORY, HOLDER, ...CALLS, 'export { build };'],
    [WIRED_FACTORY, HOLDER, ...bothRuns({ operand: 'p', line: 4 }), 'export { build };'],
    21,
  ),
  rewritten(
    '[RTC-91] a parameter that hides a local factory gives no runtime @DL-294',
    [FACTORY, `async function one(build) { ${HOLDER} ${CALLS.join(' ')} }`],
    [WIRED_FACTORY, `async function one(build) { ${HOLDER} ${CALLS.join(' ')} }`],
    21,
  ),
  kept(
    '[RTC-93] each call with no counterpart is reported on a runtime that shares its declaration @DL-294',
    [
      'const n = 1, rt = ManagedRuntime.make(layer);',
      'rt.runSync(p);',
      'rt.runSyncExit(p);',
      'rt.runFork(p);',
      'rt.runCallback(p);',
    ],
    [
      reportAt('fallbackLayer', 2, 19),
      memberAt('runSync', 3, 1),
      memberAt('runSyncExit', 4, 1),
      memberAt('runFork', 5, 1),
      memberAt('runCallback', 6, 1),
    ],
  ),
];

const blockedForm = (name: string, factory: string): InvalidCase =>
  kept(
    name,
    [factory, HOLDER, 'const next = rt;', ...CALLS, 'rt.runFork(p);'],
    [...makesIn(factory), memberAt('runFork', 7, 1)],
  );

const EITHER = `flag ? ${CREATED} : ${CREATED}`;
const TWO_RETURNS = `function build() { if (flag) return ${CREATED}; return ${CREATED}; }`;

const forms: readonly InvalidCase[] = [
  blockedForm(
    '[RTC-121] a factory with a non-null assertion stays with its blocked handle @DL-294',
    `const build = () => ${CREATED}!;`,
  ),
  blockedForm(
    '[RTC-122] a factory with satisfies stays with its blocked handle @DL-294',
    `const build = () => ${CREATED} satisfies unknown;`,
  ),
  blockedForm(
    '[RTC-123] a factory with a cast stays with its blocked handle @DL-294',
    `const build = () => ${CREATED} as any;`,
  ),
  blockedForm(
    '[RTC-124] [regression] a factory with two returns stays with its blocked handle, and the runFork is reported once @DL-294',
    TWO_RETURNS,
  ),
  blockedForm(
    '[RTC-125] a factory with a conditional stays with its blocked handle, and the runFork is reported once @DL-294',
    `const build = () => ${EITHER};`,
  ),
  blockedForm(
    '[RTC-126] a factory with a fallback value stays with its blocked handle @DL-294',
    `const build = () => cached ?? ${CREATED};`,
  ),
  rewritten(
    '[RTC-127] a factory with a non-null assertion is rewritten with its runs @DL-294',
    [`const build = () => ${CREATED}!;`, HOLDER, ...CALLS],
    [`const build = () => ${WIRE}!;`, HOLDER, ...bothRuns({ operand: 'p', line: 4 })],
    21,
  ),
  rewritten(
    '[RTC-128] a runtime with a non-null assertion is rewritten with its runs @DL-294',
    [`const rt = ${CREATED}!;`, ...CALLS],
    [`const rt = ${WIRE}!;`, ...bothRuns({ operand: 'p', line: 3 })],
  ),
  rewritten(
    '[RTC-129] a handle with a non-null assertion is rewritten with its factory @DL-294',
    [FACTORY, 'const rt = build()!;', ...CALLS],
    [WIRED_FACTORY, 'const rt = build()!;', ...bothRuns({ operand: 'p', line: 4 })],
    21,
  ),
  kept(
    '[RTC-130] two returns with a handle that has only runs stay @DL-294',
    [TWO_RETURNS, HOLDER, ...CALLS],
    makesIn(TWO_RETURNS),
  ),
  kept(
    '[RTC-131] a runtime that one of two branches gives stays with its runs, and the runFork is reported once @DL-294',
    [`const rt = ${EITHER};`, ...CALLS, 'rt.runFork(p);'],
    [...makesIn(`const rt = ${EITHER};`), memberAt('runFork', 5, 1)],
  ),
  kept(
    '[RTC-132] a runtime that is assigned after its declaration stays with its runs @DL-294',
    [`let rt; rt = ${CREATED};`, ...CALLS, 'rt.runFork(p);'],
    [...makesIn(`let rt; rt = ${CREATED};`), memberAt('runFork', 5, 1)],
  ),
  {
    name: '[RTC-133][regression] a factory with two branches that nothing in the file calls is rewritten @DL-294',
    filename: FILENAME,
    code: lines(IMPORTS, `export const build = () => ${EITHER};`),
    errors: makesIn(`export const build = () => ${EITHER};`, 'autoManagedRuntime'),
    output: lines(IMPORTS, `export const build = () => flag ? ${WIRE} : ${WIRE};`),
  },
];

const onCreated = (name: string, member: string): InvalidCase =>
  kept(
    name,
    [`${CREATED}.${member}(p);`],
    [memberAt(member, 2, 1), reportAt('fallbackLayer', 2, 1)],
  );

const onFactoryCall = (name: string, member: string): InvalidCase =>
  kept(name, [FACTORY, `build().${member}(p);`], [AT_FACTORY, memberAt(member, 3, 1)]);

const directCalls: readonly InvalidCase[] = [
  onCreated('[RTC-134] a runSync on a runtime that no name holds is reported @DL-294', 'runSync'),
  onCreated(
    '[RTC-135] a runSyncExit on a runtime that no name holds is reported @DL-294',
    'runSyncExit',
  ),
  onCreated('[RTC-136] a runFork on a runtime that no name holds is reported @DL-294', 'runFork'),
  onCreated(
    '[RTC-137] a runCallback on a runtime that no name holds is reported @DL-294',
    'runCallback',
  ),
  onCreated(
    '[RTC-138] an unknown member of a runtime that no name holds is reported @DL-294',
    'other',
  ),
  onFactoryCall('[RTC-139] a runSync on a call of the factory is reported @DL-294', 'runSync'),
  onFactoryCall(
    '[RTC-140] a runSyncExit on a call of the factory is reported @DL-294',
    'runSyncExit',
  ),
  onFactoryCall('[RTC-141] a runFork on a call of the factory is reported @DL-294', 'runFork'),
  onFactoryCall(
    '[RTC-142] a runCallback on a call of the factory is reported @DL-294',
    'runCallback',
  ),
  onFactoryCall(
    '[RTC-143] an unknown member of a call of the factory is reported @DL-294',
    'other',
  ),
  kept(
    '[RTC-144] a runFork behind a non-null assertion is reported @DL-294',
    [MAKE, 'rt!.runFork(p);'],
    [reportAt('fallbackLayer', 2, 12), memberAt('runFork', 3, 1)],
  ),
];

const otherClients: readonly ValidCase[] = [
  untouched(
    '[RTC-84] [regression] a parameter that is disposed does not make a client a runtime @DL-294',
    HOLDER,
    ...CALLS,
    'function other(rt) { rt.dispose(); }',
  ),
  untouched(
    '[RTC-85] [regression] a parameter with both runs does not make a disposed client a runtime @DL-294',
    HOLDER,
    'await rt.dispose();',
    `async function other(rt) { ${CALLS.join(' ')} }`,
  ),
  untouched(
    '[RTC-86][regression] a read of dispose does not make a client a runtime @DL-294',
    HOLDER,
    ...CALLS,
    'const close = rt.dispose;',
  ),
  untouched(
    '[RTC-87][regression] a dispose that is an argument does not make a client a runtime @DL-294',
    HOLDER,
    ...CALLS,
    'keep(rt.dispose);',
  ),
  untouched(
    '[RTC-88][regression] a computed dispose does not make a client a runtime @DL-294',
    HOLDER,
    ...CALLS,
    'await rt[dispose]();',
  ),
  untouched(
    '[RTC-89] two clients with one name do not count together @DL-294',
    `async function one() { ${HOLDER} ${CALLS.join(' ')} }`,
    `async function two() { ${HOLDER} await rt.dispose(); }`,
  ),
  untouched(
    '[RTC-92] a parameter that hides an imported factory gives no runtime @DL-294',
    `async function one(build) { ${HOLDER} ${CALLS.join(' ')} await rt.dispose(); }`,
  ),
];

runRuleCases(
  'migrate-services keeps a managed runtime and its consumers together',
  migrateServicesRule,
  { valid: otherClients, invalid: [...consumers, ...forms, ...directCalls] },
  { hosts: ['eslint', 'oxlint'] },
);
