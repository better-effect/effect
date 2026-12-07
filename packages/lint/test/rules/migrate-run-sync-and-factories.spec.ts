import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

const HEADER = "import { Cause, Effect, Exit } from 'effect';\n";

const withHeader = (code: string): string => `${HEADER}${code}`;

const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-run][T-1334] an already hoisted factory run is left alone',
    code: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});",
      ),
    ),
    filename: 'src/sample.ts',
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-run] runSync of an imported operand inside an assertion arrow reports and changes nothing',
    code: withHeader('expect(() => Effect.runSync(requireKey(k))).toThrow(/x/);'),
    filename: 'src/sample.test.ts',
    errors: [report('fallbackRunSync')],
    output: null,
  },
  {
    name: '[migrate-run] runPromiseExit with recognised exit usage',
    code: withHeader(
      lines(
        'async function cli() {',
        '  const exit = await Effect.runPromiseExit(main);',
        '  if (Exit.isFailure(exit)) {',
        '    const error = Cause.squash(exit.cause);',
        '    report(error);',
        '  }',
        '}',
      ),
    ),
    errors: [report('autoRunExit')],
    output: withHeader(
      lines(
        'async function cli() {',
        '  const exit = await run(main, {});',
        "  if (exit.kind !== 'ok') {",
        "    const error = exit.kind === 'aborted' ? exit.reason : exit.kind === 'defect' ? exit.defect : exit.error;",
        '    report(error);',
        '  }',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] Cause.squash inside a conditional keeps its three-kind read in parentheses (exceptional)',
    code: withHeader(
      lines(
        'async function cli() {',
        '  const exit = await Effect.runPromiseExit(main);',
        '  const error = flag ? Cause.squash(exit.cause) : undefined;',
        '  report(error);',
        '}',
      ),
    ),
    errors: [report('autoRunExit')],
    output: withHeader(
      lines(
        'async function cli() {',
        '  const exit = await run(main, {});',
        "  const error = flag ? (exit.kind === 'aborted' ? exit.reason : exit.kind === 'defect' ? exit.defect : exit.error) : undefined;",
        '  report(error);',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] Exit.isSuccess guarding the value member',
    code: withHeader(
      lines(
        'async function go() {',
        '  const exit = await Effect.runPromiseExit(job);',
        '  if (Exit.isSuccess(exit)) use(exit.value);',
        '}',
      ),
    ),
    errors: [report('autoRunExit')],
    output: withHeader(
      lines(
        'async function go() {',
        '  const exit = await run(job, {});',
        "  if (exit.kind === 'ok') use(exit.value);",
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] runPromiseExit with other exit usage keeps valid code and reports a fallback',
    code: withHeader(
      lines(
        'async function go() {',
        '  const exit = await Effect.runPromiseExit(main);',
        '  Exit.match(exit, { onSuccess: ok, onFailure: bad });',
        '}',
      ),
    ),
    errors: [reportAt('fallbackExitUsage', 4, 3)],
    output: withHeader(
      lines(
        'async function go() {',
        '  const exit = await run(main, {});',
        '  Exit.match(exit, { onSuccess: ok, onFailure: bad });',
        '}',
      ),
    ),
    followUp: true,
  },
  {
    name: '[migrate-run] runSync of a same-file plain function inside an assertion',
    code: withHeader(
      lines(
        'const requireTestModeKey = (k: string): string => {',
        "  if (!k.startsWith('sk_test_')) throw new KeyRejected();",
        '  return k;',
        '};',
        'expect(() => Effect.runSync(requireTestModeKey(k))).toThrow(/x/);',
      ),
    ),
    errors: [report('autoRunSyncUnwrap')],
    output: withHeader(
      lines(
        'const requireTestModeKey = (k: string): string => {',
        "  if (!k.startsWith('sk_test_')) throw new KeyRejected();",
        '  return k;',
        '};',
        'expect(() => requireTestModeKey(k)).toThrow(/x/);',
      ),
    ),
  },
  {
    name: '[migrate-run] runSync of a same-file plain function used as a value',
    code: withHeader(
      lines(
        'const parseKey = (k: string): string => k.trim();',
        "expect(Effect.runSync(parseKey(k))).toBe('a');",
      ),
    ),
    errors: [report('autoRunSyncUnwrap')],
    output: withHeader(
      lines('const parseKey = (k: string): string => k.trim();', "expect(parseKey(k)).toBe('a');"),
    ),
  },
  {
    name: '[migrate-run] runSync of an op inside an already async function',
    code: withHeader(
      lines('async function go() {', '  const key = Effect.runSync(makeKey);', '  use(key);', '}'),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function go() {',
        '  const key = unwrap(await run(makeKey, {}));',
        '  use(key);',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] a catch chain on the promise keeps the rejection through then(unwrap)',
    code: withHeader('Effect.runPromise(p).catch(handle);'),
    errors: [report('autoRun')],
    output: withHeader('run(p, {}).then(unwrap).catch(handle);'),
  },
  {
    name: '[migrate-run] a framework handler or query function that returns the promise',
    code: withHeader(
      lines(
        'const queryFn = () => Effect.runPromise(p);',
        'function handler() {',
        '  return Effect.runPromise(p);',
        '}',
      ),
    ),
    errors: [report('autoRun'), report('autoRun')],
    output: withHeader(
      lines(
        'const queryFn = () => run(p, {}).then(unwrap);',
        'function handler() {',
        '  return run(p, {}).then(unwrap);',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] runSync in an async function nested in a conditional keeps its position',
    code: withHeader(
      lines(
        'async function pick(flag: boolean) {',
        "  return flag ? Effect.runSync(makeKey) : 'none';",
        '}',
      ),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function pick(flag: boolean) {',
        "  return flag ? unwrap(await run(makeKey, {})) : 'none';",
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] runSync whose operand is still a generator waits for migrate-gen',
    code: withHeader('const v = Effect.runSync(Effect.gen(function* () { return 1; }));'),
    errors: [report('pendingInner')],
    output: null,
  },
  {
    name: '[migrate-run] runSync of an unresolvable effect in an exported sync function',
    code: withHeader(
      lines(
        'export function load(x: string) {',
        '  const a = Effect.runSync(build(x));',
        '  const b = Effect.runSyncExit(build(x));',
        '  return [a, b];',
        '}',
      ),
    ),
    errors: [report('fallbackRunSync'), report('fallbackRunSync')],
    output: null,
  },
  {
    name: '[migrate-run] a factory map handed to run as deps is built first',
    code: withHeader(
      lines('const flaky = { store: () => impl };', 'const r = await run(p, flaky);'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 17)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run] a factory map returned by a function of the file with a factory map return type is built before the run',
    code: withHeader(
      lines(
        'function makeStoreLayer(): { store: () => Store } { return { store: () => impl }; }',
        'const flaky = makeStoreLayer();',
        'const r = await run(p, flaky);',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 4, 17)],
    output: withHeader(
      lines(
        'function makeStoreLayer(): { store: () => Store } { return { store: () => impl }; }',
        'const flaky = makeStoreLayer();',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L4')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run] SP-15 a const that receives the run result does not name the wrapper',
    code: withHeader(
      lines('const flaky = { store: () => impl };', 'const pending = run(p, flaky);'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 17)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "const pending = run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run] SP-15 a site name the operand already mentions gets the Op suffix',
    code: withHeader(
      lines('const flaky = { store: () => impl };', 'const r = await run(sample_L3, flaky);'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 17)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "const r = await run(op<{ errors: ErrorOf<typeof sample_L3> | WireErrors<typeof flaky> }>('sample_L3Op')(async ({ use }) => use(provide(sample_L3, await use(flakyWiring.deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run] SP-15 an operand that uses this keeps the arrow and is named',
    code: withHeader(
      lines('const flaky = { store: () => impl };', 'const r = await run(this.build(), flaky);'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 17)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "const r = await run(op('sample_L3')(async ({ use }) => use(provide(this.build(), await use(flakyWiring.deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run] a fake clock provided to a runner stays a clock and is not turned into deps',
    code: withHeader(
      lines(
        "const clock = fakeClock({ sleep: 'virtual' });",
        'expect(await Effect.runPromise(Effect.provide(p, clock))).toBe(1);',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const clock = fakeClock({ sleep: 'virtual' });",
        'expect(await run(Effect.provide(p, clock), {}).then(expectOk)).toBe(1);',
      ),
    ),
  },
  {
    name: '[migrate-run] a test clock layer provided to a runner stays a clock and is not turned into deps',
    code: withHeader(
      lines(
        "import { TestClock } from 'effect/testing';",
        'const clock = TestClock.layer();',
        'expect(await Effect.runPromise(Effect.provide(p, clock))).toBe(1);',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "import { TestClock } from 'effect/testing';",
        'const clock = TestClock.layer();',
        'expect(await run(Effect.provide(p, clock), {}).then(expectOk)).toBe(1);',
      ),
    ),
  },
  {
    name: '[migrate-run] a standalone provide of deps outside any runner becomes the core provide',
    code: withHeader(
      "const logged = Effect.provide(loggedLoad('b'), { ...okStore, ...{ log: collectLogs(lines) } });",
    ),
    errors: [reportAt('autoRunProvide', 2, 16)],
    output: withHeader(
      "const logged = provide(loggedLoad('b'), { ...okStore, ...{ log: collectLogs(lines) } });",
    ),
  },
];

runRuleCases('migrate-run', migrateRunRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
