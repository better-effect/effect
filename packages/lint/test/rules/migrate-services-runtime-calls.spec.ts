import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { migrateServicesRule } from '../../src/rules/migrate-services.ts';

const lines = (...rows: readonly string[]): string => rows.join('\n');

const FILENAME = 'src/sample.ts';
const IMPORTS = "import { Cause, Effect, Exit, ManagedRuntime } from 'effect';";
const MAKE = 'const rt = ManagedRuntime.make(layer);';
const WIRED = "const rt = wire(layer, { onBuildFailure: 'keep' });";
const FACTORY = "import { makeRuntime } from './runtime.ts';";
const AT_MAKE: ExpectedReport = reportAt('autoManagedRuntime', 2, 12);

const errorsOf = (query: string): string => `<{ errors: ErrorOf<${query}> | ErrorOf<typeof rt> }>`;

const wrapped = (operand: string, line: number, spec = '', runOptions = ''): string =>
  `run(op${spec}('sample_L${String(line)}')(async ({ use }) => use(provide(${operand}, await use(rt)))), {}${runOptions})`;

const captured = (operand: string, line: number, runOptions: string): string =>
  `run(((effect) => op('sample_L${String(line)}')(async ({ use }) => use(provide(effect, await use(rt)))))(${operand}), {}${runOptions})`;

const memberAt = (member: string, line: number, column: number): ExpectedReport =>
  reportAt('fallbackRuntimeMember', line, column, { api: `ManagedRuntime.${member}` });

const exitUseAt = (line: number, column: number): ExpectedReport =>
  reportAt('fallbackExitUsage', line, column);

const rewritten = (
  name: string,
  source: readonly string[],
  output: readonly string[],
): InvalidCase => ({
  name,
  filename: FILENAME,
  code: lines(IMPORTS, MAKE, ...source),
  errors: [AT_MAKE],
  output: lines(IMPORTS, WIRED, ...output),
});

const kept = (
  name: string,
  source: readonly string[],
  errors: readonly ExpectedReport[],
): InvalidCase => ({
  name,
  filename: FILENAME,
  code: lines(IMPORTS, MAKE, ...source),
  errors,
  output: null,
});

const rewrites: readonly InvalidCase[] = [
  rewritten(
    '[RTC-01] runPromiseExit becomes a bare run and the reads of its exit become reads of the result @DL-294',
    [
      'export const main = async () => {',
      '  const exit = await rt.runPromiseExit(p);',
      '  if (Exit.isFailure(exit)) throw Cause.squash(exit.cause);',
      '  return Exit.isSuccess(exit) ? exit.value : 0;',
      '};',
    ],
    [
      'export const main = async () => {',
      `  const exit = await ${wrapped('p', 4)};`,
      "  if (exit.kind !== 'ok') throw causeOf(exit);",
      "  return exit.kind === 'ok' ? exit.value : 0;",
      '};',
    ],
  ),
  rewritten(
    '[RTC-02] a runPromiseExit whose exit nobody reads becomes a bare run',
    ['export const main = async () => {', '  await rt.runPromiseExit(p);', '};'],
    ['export const main = async () => {', `  await ${wrapped('p', 4)};`, '};'],
  ),
  rewritten(
    '[RTC-03] the options of runPromise and of runPromiseExit become the third argument of run',
    [
      'export const main = async (signal: AbortSignal, options: Options) => {',
      '  const value = await rt.runPromise(p, { signal });',
      '  const exit = await rt.runPromiseExit(p, options);',
      '  return Exit.isSuccess(exit) ? exit.value : value;',
      '};',
    ],
    [
      'export const main = async (signal: AbortSignal, options: Options) => {',
      `  const value = unwrap(await ${captured('p', 4, ', { signal }')});`,
      `  const exit = await ${captured('p', 5, ', options')};`,
      "  return exit.kind === 'ok' ? exit.value : value;",
      '};',
    ],
  ),
  {
    name: '[RTC-04] the options of a call are merged with the run options that a clock factory takes',
    filename: FILENAME,
    options: [{ clockRuntimeExports: ['makeHandler'] }],
    code: lines(
      IMPORTS,
      'export const makeHandler = (layer) => {',
      `  ${MAKE}`,
      '  return async (options) => await rt.runPromise(p, options);',
      '};',
    ),
    errors: [reportAt('autoManagedRuntime', 3, 14)],
    output: lines(
      IMPORTS,
      'export const makeHandler = (layer, runOptions: Parameters<typeof run>[2] = {}) => {',
      `  ${WIRED}`,
      `  return async (options) => unwrap(await ${captured('p', 4, ', { ...options, ...runOptions }')});`,
      '};',
    ),
  },
  {
    name: '[RTC-05] a handle of an imported factory is rewritten when its only run is runPromiseExit',
    filename: FILENAME,
    code: lines(
      IMPORTS,
      FACTORY,
      'export const main = async () => {',
      '  const rt = makeRuntime();',
      '  const exit = await rt.runPromiseExit(p);',
      '  await rt.dispose();',
      '  return Exit.isSuccess(exit) ? exit.value : 0;',
      '};',
    ),
    errors: [reportAt('autoManagedRuntime', 5, 22)],
    output: lines(
      IMPORTS,
      FACTORY,
      'export const main = async () => {',
      '  const rt = makeRuntime();',
      `  const exit = await ${wrapped('p', 5)};`,
      '  await rt[Symbol.asyncDispose]();',
      "  return exit.kind === 'ok' ? exit.value : 0;",
      '};',
    ),
  },
  rewritten(
    '[RTC-17] a parameter with the name of the runtime is another value and stays',
    ['export const out = rt.runPromise(p);', 'export const other = (rt: Other) => rt.runFork(p);'],
    [
      `export const out = ${wrapped('p', 3)}.then(unwrap);`,
      'export const other = (rt: Other) => rt.runFork(p);',
    ],
  ),
];

const wrapperErrors: readonly InvalidCase[] = [
  rewritten(
    '[RTC-12] an operand that is a declared name gives the wrapper its errors and those of the runtime',
    ['const q = make();', 'export const out = rt.runPromise(q);'],
    [
      'const q = make();',
      `export const out = ${wrapped('q', 4, errorsOf('typeof q'))}.then(unwrap);`,
    ],
  ),
  rewritten(
    '[RTC-37] a call of a declared function gives the wrapper the errors of what it returns',
    ['const q = (id: string) => make(id);', "export const out = rt.runPromise(q('a'));"],
    [
      'const q = (id: string) => make(id);',
      `export const out = ${wrapped("q('a')", 4, errorsOf('ReturnType<typeof q>'))}.then(unwrap);`,
    ],
  ),
  rewritten(
    '[RTC-38] a call of a function from a relative import gives the wrapper the errors of what it returns',
    ["import { q } from './q.ts';", "export const out = rt.runPromise(q('a'));"],
    [
      "import { q } from './q.ts';",
      `export const out = ${wrapped("q('a')", 4, errorsOf('ReturnType<typeof q>'))}.then(unwrap);`,
    ],
  ),
  rewritten(
    '[RTC-39][regression] a call of a function from a package keeps a wrapper without a spec',
    ["import { q } from 'q';", "export const out = rt.runPromise(q('a'));"],
    ["import { q } from 'q';", `export const out = ${wrapped("q('a')", 4)}.then(unwrap);`],
  ),
  rewritten(
    '[RTC-40][regression] a call of a member of a declared object keeps a wrapper without a spec',
    ['const q = { load: make };', "export const out = rt.runPromise(q.load('a'));"],
    ['const q = { load: make };', `export const out = ${wrapped("q.load('a')", 4)}.then(unwrap);`],
  ),
  rewritten(
    '[RTC-41][regression] a file that declares its own ErrorOf keeps a wrapper without a spec',
    ['const q = make();', 'type ErrorOf = string;', 'export const out = rt.runPromise(q);'],
    [
      'const q = make();',
      'type ErrorOf = string;',
      `export const out = ${wrapped('q', 5)}.then(unwrap);`,
    ],
  ),
];

const noCounterpart = (id: string, member: string): InvalidCase =>
  kept(
    `${id} a call of ${member} is reported at the call and the runtime stays`,
    [`const out = rt.${member}(p);`],
    [memberAt(member, 3, 13)],
  );

const members: readonly InvalidCase[] = [
  noCounterpart('[RTC-06]', 'runSync'),
  noCounterpart('[RTC-31]', 'runSyncExit'),
  noCounterpart('[RTC-32]', 'runFork'),
  noCounterpart('[RTC-33]', 'runCallback'),
  kept(
    '[RTC-07] a read of disposeEffect that is no call is reported at the member',
    ['const close = rt.disposeEffect;'],
    [memberAt('disposeEffect', 3, 15)],
  ),
  kept(
    '[RTC-08] each call with no counterpart has its own report and the runPromise next to them stays',
    ['rt.runPromise(p);', 'rt.runFork(first);', 'const out = rt.runFork(second);'],
    [memberAt('runFork', 4, 1), memberAt('runFork', 5, 13)],
  ),
  {
    name: '[RTC-09] a runFork on the handle of a local factory stops the rewrite of the factory',
    filename: FILENAME,
    code: lines(
      IMPORTS,
      'const make = () => ManagedRuntime.make(layer);',
      'const rt = make();',
      'const out = rt.runFork(p);',
    ),
    errors: [reportAt('fallbackLayer', 2, 20), memberAt('runFork', 4, 13)],
    output: null,
  },
  {
    name: '[RTC-16] a runFork on the handle of an imported factory stops the rewrite of the handle',
    filename: FILENAME,
    code: lines(
      IMPORTS,
      FACTORY,
      'const rt = makeRuntime();',
      'export const main = async () => {',
      '  await rt.runPromise(p);',
      '  rt.runFork(p);',
      '  await rt.dispose();',
      '};',
    ),
    errors: [memberAt('runFork', 6, 3)],
    output: null,
  },
  {
    name: '[RTC-18] a layer with no rewrite and a call with no counterpart are both reported',
    filename: FILENAME,
    code: lines(
      IMPORTS,
      'const rt = ManagedRuntime.make(...layers);',
      'const out = rt.runFork(p);',
    ),
    errors: [reportAt('fallbackLayer', 2, 12), memberAt('runFork', 3, 13)],
    output: null,
  },
];

const exits: readonly InvalidCase[] = [
  kept(
    '[RTC-10] an exit that goes to another function is reported at that use',
    [
      'export const main = async () => {',
      '  const exit = await rt.runPromiseExit(p);',
      '  log(exit);',
      '};',
    ],
    [exitUseAt(5, 3)],
  ),
  kept(
    '[RTC-34] an exit that is taken apart in its declaration is reported at the call',
    [
      'export const main = async () => {',
      '  const { _tag } = await rt.runPromiseExit(p);',
      '  return _tag;',
      '};',
    ],
    [exitUseAt(4, 26)],
  ),
  kept(
    '[RTC-35] an exit with a type annotation is reported at the call',
    [
      'export const main = async () => {',
      '  const exit: Exit.Exit<number> = await rt.runPromiseExit(p);',
      '  return Exit.isSuccess(exit);',
      '};',
    ],
    [exitUseAt(4, 41)],
  ),
  kept(
    '[RTC-36] an exit that the module exports is reported at the call',
    ['export const exit = await rt.runPromiseExit(p);'],
    [exitUseAt(3, 27)],
  ),
  kept(
    '[RTC-11] an exit that a function returns is reported at the call',
    ['export const out = () => rt.runPromiseExit(p);'],
    [exitUseAt(3, 26)],
  ),
  kept(
    '[RTC-19][regression] an exit read inside the operand of another run leaves the runtime as it is',
    [
      'export const main = async () => {',
      '  const exit = await rt.runPromiseExit(p);',
      '  await rt.runPromise(save(Cause.squash(exit.cause)));',
      '};',
    ],
    [reportAt('fallbackLayer', 2, 12)],
  ),
];

const operands: readonly InvalidCase[] = [
  kept(
    '[RTC-13] a sequence as the operand is reported at the call',
    ['const out = rt.runPromise((log(), p));'],
    [memberAt('runPromise', 3, 13)],
  ),
  kept(
    '[RTC-42] a spread as the operand is reported at the call',
    ['const out = rt.runPromise(...ps);'],
    [memberAt('runPromise', 3, 13)],
  ),
  kept(
    '[RTC-43] a run with no operand is reported at the call',
    ['const out = rt.runPromise();'],
    [memberAt('runPromise', 3, 13)],
  ),
  kept(
    '[RTC-44] a yield in the operand is reported at the call',
    ['function* go() { rt.runPromise(q(yield 1)); }'],
    [memberAt('runPromise', 3, 18)],
  ),
  kept(
    '[RTC-45] an operand that reads an outer variable named use is reported at the call',
    ['export const out = (use: Reader) => rt.runPromise(use.all);'],
    [memberAt('runPromise', 3, 37)],
  ),
  rewritten(
    '[RTC-14][regression] a yield of a function inside the operand moves with that function',
    ['export const out = rt.runPromise(make(function* () { yield* p; }));'],
    [`export const out = ${wrapped('make(function* () { yield* p; })', 3)}.then(unwrap);`],
  ),
  rewritten(
    '[RTC-15][regression] a use that the operand declares itself moves with the operand',
    ['export const out = rt.runPromise(make(({ use }: Reader) => use(p)));'],
    [`export const out = ${wrapped('make(({ use }: Reader) => use(p))', 3)}.then(unwrap);`],
  ),
];

runRuleCases(
  'migrate-services rewrites or names each call of a managed runtime',
  migrateServicesRule,
  { valid: [], invalid: [...rewrites, ...wrapperErrors, ...members, ...exits, ...operands] },
  { hosts: ['eslint', 'oxlint'] },
);
