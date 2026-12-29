import type { InvalidCase } from '../harness.ts';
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
  WIRED,
  WIRED_FACTORY,
  bothCalls,
  bothRuns,
  lines,
  rewritten,
} from '../support/managed-runtime-cases.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

const HOLDER = 'const rt = build();';
const CALLS = bothCalls('p');

const memberAt = (member: string, line: number, column: number): ExpectedReport =>
  reportAt('fallbackRuntimeMember', line, column, { api: `ManagedRuntime.${member}` });

const layerIn = (row: string, messageId = 'fallbackLayer'): ExpectedReport =>
  reportAt(messageId, 2, row.indexOf('ManagedRuntime') + 1);

const kept = (
  name: string,
  source: readonly string[],
  errors: readonly ExpectedReport[],
): InvalidCase => ({
  name,
  filename: FILENAME,
  code: lines(IMPORTS, ...source),
  errors,
  output: null,
});

const captured = (name: string, operand: string): InvalidCase =>
  rewritten(
    name,
    [MAKE, ...bothCalls(operand)],
    [WIRED, ...bothRuns({ operand, line: 3, capture: 'effect' })],
  );

const globalUse = (name: string, operand: string): InvalidCase =>
  kept(name, [MAKE, `const out = rt.runPromise(${operand});`], [memberAt('runPromise', 3, 13)]);

const operands: readonly InvalidCase[] = [
  captured(
    '[RTC-177] an operand that awaits is evaluated at the call site of both runs @DL-294',
    'await later()',
  ),
  captured(
    '[RTC-178] an operand with a type assertion is captured without a spec @DL-294',
    'p as Program',
  ),
  globalUse('[RTC-188] a run of the global use is reported and the runtime stays @DL-294', 'use'),
  globalUse('[RTC-189] a run of a member of the global use is reported @DL-294', 'use.task'),
  globalUse('[RTC-190] a run of a call of the global use is reported @DL-294', 'use()'),
  globalUse(
    '[RTC-191] a read of the global use inside a nested function is reported @DL-294',
    'make(() => use)',
  ),
  captured(
    '[RTC-192] a property and a parameter named use are not the global use @DL-294',
    'make({ use: 1 }, (use) => use)',
  ),
];

const HIDDEN = "const Symbol = { asyncDispose: 'different' };";
const GLOBAL_DISPOSE = 'await rt[globalThis.Symbol.asyncDispose]();';

const disposals: readonly InvalidCase[] = [
  rewritten(
    '[RTC-180] a file that declares Symbol closes the runtime with the global symbol @DL-294',
    [MAKE, HIDDEN, 'await rt.dispose();'],
    [WIRED, HIDDEN, GLOBAL_DISPOSE],
  ),
  rewritten(
    '[RTC-181] a parameter named Symbol closes the runtime with the global symbol @DL-294',
    [MAKE, 'export const stop = async (Symbol: string) => {', '  await rt.dispose();', '};'],
    [WIRED, 'export const stop = async (Symbol: string) => {', `  ${GLOBAL_DISPOSE}`, '};'],
  ),
  rewritten(
    '[RTC-182] a handle of a local factory closes with the global symbol where Symbol is hidden @DL-294',
    [FACTORY, HOLDER, HIDDEN, 'await rt.dispose();'],
    [WIRED_FACTORY, HOLDER, HIDDEN, GLOBAL_DISPOSE],
    21,
  ),
  kept(
    '[RTC-183] a disposal where Symbol and globalThis are hidden is reported @DL-294',
    [
      MAKE,
      'export const stop = async (Symbol: string, globalThis: unknown) => {',
      '  await rt.dispose();',
      '};',
    ],
    [memberAt('dispose', 4, 9)],
  ),
  rewritten(
    '[RTC-184][regression] a Symbol of another function keeps the short disposal key @DL-294',
    [MAKE, 'export const other = (Symbol: string) => Symbol;', 'await rt.dispose();'],
    [WIRED, 'export const other = (Symbol: string) => Symbol;', 'await rt[Symbol.asyncDispose]();'],
  ),
];

const IN_IF = `function build() { if (flag) return ${CREATED}; }`;
const IN_TRY = `function build() { try { return ${CREATED}; } finally { stop(); } }`;
const LAST = `function build() { start(); return ${CREATED}; }`;
const OPTIONAL_MAKE = 'const build = () => ManagedRuntime?.make(layer);';
const THROUGH = `function build() { const inner = ${CREATED}; return inner; }`;
const SHADOWED =
  'export const other = (build: () => Client) => { const rt = build(); rt.runFork(p); };';

const factories: readonly InvalidCase[] = [
  kept(
    '[RTC-185] a factory that returns inside if stays with its handle @DL-294',
    [IN_IF, HOLDER, ...CALLS],
    [layerIn(IN_IF)],
  ),
  kept(
    '[RTC-186] a factory that returns inside try stays with its handle @DL-294',
    [IN_TRY, HOLDER, ...CALLS],
    [layerIn(IN_TRY)],
  ),
  {
    name: '[RTC-187] a factory whose return is its last statement is rewritten @DL-294',
    filename: FILENAME,
    code: lines(IMPORTS, LAST, HOLDER, ...CALLS),
    errors: [layerIn(LAST, 'autoManagedRuntime')],
    output: lines(
      IMPORTS,
      LAST.replace(CREATED, WIRE),
      HOLDER,
      ...bothRuns({ operand: 'p', line: 4 }),
    ),
  },
  kept(
    '[RTC-199] an optional call of the factory keeps it and reports the runFork @DL-294',
    [FACTORY, 'const rt = build?.();', 'rt.runFork(p);'],
    [layerIn(FACTORY), memberAt('runFork', 4, 1)],
  ),
  kept(
    '[RTC-200] a factory with an optional make stays with its runs @DL-294',
    [OPTIONAL_MAKE, HOLDER, ...CALLS, 'rt.runFork(p);'],
    [layerIn(OPTIONAL_MAKE), memberAt('runFork', 6, 1)],
  ),
  kept(
    '[RTC-201] a runtime returned through a variable reports the runFork of its handle @DL-294',
    [THROUGH, HOLDER, 'rt.runFork(p);'],
    [layerIn(THROUGH), memberAt('runFork', 4, 1)],
  ),
  kept(
    '[RTC-202] a runtime returned through a variable reports a runFork on a call @DL-294',
    [THROUGH, 'build().runFork(p);'],
    [layerIn(THROUGH), memberAt('runFork', 3, 1)],
  ),
  kept(
    '[RTC-203] a function over the runtime of the file reports the runFork of its handle @DL-294',
    [MAKE, 'function current() { return rt; }', 'const held = current();', 'held.runFork(p);'],
    [layerIn(MAKE), memberAt('runFork', 5, 1)],
  ),
  kept(
    '[RTC-204][regression] a parameter that hides the factory gives no member report @DL-294',
    [THROUGH, SHADOWED],
    [layerIn(THROUGH)],
  ),
];

const direct = (name: string, callee: string): InvalidCase =>
  kept(name, [FACTORY, `${callee}().runFork(p);`], [layerIn(FACTORY), memberAt('runFork', 3, 1)]);

const held = (name: string, callee: string): InvalidCase =>
  kept(
    name,
    [FACTORY, `const rt = ${callee}();`, 'rt.runFork(p);'],
    [layerIn(FACTORY), memberAt('runFork', 4, 1)],
  );

const callees: readonly InvalidCase[] = [
  direct('[RTC-193] a direct call behind a non-null assertion is reported @DL-294', 'build!'),
  held('[RTC-194] a handle behind a non-null assertion is reported @DL-294', 'build!'),
  direct('[RTC-195] a direct call behind a cast is reported @DL-294', '(build as typeof build)'),
  held('[RTC-196] a handle behind a cast is reported @DL-294', '(build as typeof build)'),
  direct(
    '[RTC-197] a direct call behind satisfies is reported @DL-294',
    '(build satisfies unknown)',
  ),
  held('[RTC-198] a handle behind satisfies is reported @DL-294', '(build satisfies unknown)'),
];

const forkedCache = (name: string, construction: string): InvalidCase => ({
  name,
  filename: FILENAME,
  code: lines(
    "import { Cache, ManagedRuntime } from 'effect';",
    MAKE,
    `rt.runFork(${construction});`,
  ),
  errors: [memberAt('runFork', 3, 1)],
  output: null,
});

const caches: readonly InvalidCase[] = [
  forkedCache(
    '[RTC-205] a runFork over Cache.make is reported at the call @DL-294',
    'Cache.make({ lookup: fetchItem, capacity: 10 })',
  ),
  forkedCache(
    '[RTC-206] a runFork over Cache.makeWith is reported at the call @DL-294',
    'Cache.makeWith(fetchItem, { capacity: 10 })',
  ),
];

const RUN = 'await rt.runPromise(p);';
const EXIT = 'await rt.runPromiseExit(p);';
const CLOSE = 'await rt.dispose();';
const SATISFIES = '(build satisfies unknown)()';

const supported = (name: string, call: string, callee: string, factory = FACTORY): InvalidCase =>
  kept(name, [factory, `const rt = ${callee};`, call], [layerIn(factory)]);

const supportedCalls: readonly InvalidCase[] = [
  supported('[RTC-231][regression] a run on build! stays @DL-294', RUN, 'build!()'),
  supported('[RTC-232][regression] an exit run on build! stays @DL-294', EXIT, 'build!()'),
  supported('[RTC-233][regression] a disposal on build! stays @DL-294', CLOSE, 'build!()'),
  supported('[RTC-234][regression] a run behind satisfies stays @DL-294', RUN, SATISFIES),
  supported('[RTC-235][regression] an exit run behind satisfies stays @DL-294', EXIT, SATISFIES),
  supported('[RTC-236][regression] a disposal behind satisfies stays @DL-294', CLOSE, SATISFIES),
  supported('[RTC-237][regression] a run on build?.() stays @DL-294', RUN, 'build?.()'),
  supported('[RTC-238][regression] an exit run on build?.() stays @DL-294', EXIT, 'build?.()'),
  supported('[RTC-239][regression] a disposal on build?.() stays @DL-294', CLOSE, 'build?.()'),
  supported('[RTC-240] a run of an optional make stays @DL-294', RUN, 'build()', OPTIONAL_MAKE),
  supported(
    '[RTC-241] an exit run of an optional make stays @DL-294',
    EXIT,
    'build()',
    OPTIONAL_MAKE,
  ),
  supported(
    '[RTC-242] a disposal of an optional make stays @DL-294',
    CLOSE,
    'build()',
    OPTIONAL_MAKE,
  ),
  supported(
    '[RTC-243][regression] a run behind a cast stays @DL-294',
    RUN,
    '(build as typeof build)()',
  ),
];

runRuleCases(
  'migrate-services proves an operand, a disposal and a factory before a rewrite',
  migrateServicesRule,
  {
    valid: [],
    invalid: [...operands, ...disposals, ...factories, ...callees, ...caches, ...supportedCalls],
  },
  { hosts: ['eslint', 'oxlint'] },
);
