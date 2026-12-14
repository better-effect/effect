import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

const HEADER = "import { Cause, Effect, Exit } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-run][T-1251] run of a provided op with non-empty deps stays',
    code: withHeader(lines('const r = await run(Effect.provide(p, deps), { a: 1 });')),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run][T-1251] a call that is not run stays',
    code: withHeader(lines('const r = await other(p, { store: () => impl });')),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run][T-1251] provide with three arguments stays',
    code: withHeader(lines('const r = provide(p, { store: () => impl }, extra);')),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run][T-1251] a provide of a spread stays',
    code: withHeader(lines('const r = Effect.provide(...xs);')),
    filename: 'src/sample.ts',
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-run][T-1251] a runPromise with three arguments reports without a fix',
    code: withHeader(lines('const v = Effect.runPromise(p, o, extra);')),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRun', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] a runSync with three arguments reports the sync fallback',
    code: withHeader(lines('const v = Effect.runSync(p, o, extra);')),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackRunSync', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] a runPromise of a spread reports without a fix',
    code: withHeader(lines('const v = Effect.runPromise(...args);')),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRun', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] a runPromiseExit with three arguments reports without a fix',
    code: withHeader(lines('const v = Effect.runPromiseExit(p, o, extra);')),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunExit', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] a runPromiseExit of a generator waits for migrate-gen',
    code: withHeader(
      lines('const exit = await Effect.runPromiseExit(Effect.gen(function* () { return 1; }));'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunExit', 2, 20)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] a provided generator inside run waits for migrate-gen',
    code: withHeader(
      lines(
        'const r = await run(Effect.provide(Effect.gen(function* () { return 1; }), deps), {});',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunProvide', 2, 17)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] a generator run with a factory map waits for migrate-gen',
    code: withHeader(
      lines('const r = await run(Effect.gen(function* () { return 1; }), { store: () => impl });'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 2, 17)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] a generator provided with a factory map waits for migrate-gen',
    code: withHeader(
      lines('const r = provide(Effect.gen(function* () { return 1; }), { store: () => impl });'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] a standalone provide of a generator waits for migrate-gen',
    code: withHeader(
      lines('const r = Effect.provide(Effect.gen(function* () { return 1; }), deps);'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunProvide', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] an exit run that is not awaited reports the usage fallback with the run fix',
    code: withHeader(lines('const pending = Effect.runPromiseExit(p);')),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackExitUsage', 2, 17)],
    output: withHeader(lines('const pending = run(p, {});')),
  },
  {
    name: '[migrate-run][T-1251] a destructured exit reports the usage fallback with the run fix',
    code: withHeader(lines('const { value } = await Effect.runPromiseExit(p);')),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackExitUsage', 2, 25)],
    output: withHeader(lines('const { value } = await run(p, {});')),
  },
  {
    name: '[migrate-run][T-1251] a reassigned exit and unknown exit reads report the usage fallback once with the fix',
    code: withHeader(
      lines(
        'let exit = await Effect.runPromiseExit(p);',
        'exit = other;',
        'if (Exit.isInterrupted(exit)) log(exit.cause);',
        'log(exit.value);',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [
      reportAt('fallbackExitUsage', 3, 1),
      reportAt('fallbackExitUsage', 4, 5),
      reportAt('fallbackExitUsage', 4, 35),
    ],
    output: withHeader(
      lines(
        'let exit = await run(p, {});',
        'exit = other;',
        'if (Exit.isInterrupted(exit)) log(exit.cause);',
        'log(exit.value);',
      ),
    ),
  },
  {
    name: '[migrate-run][T-1251] exit reads inside larger expressions are parenthesised',
    code: withHeader(
      lines(
        'const exit = await Effect.runPromiseExit(p);',
        'const ok = !Exit.isSuccess(exit);',
        'const why = [Cause.squash(exit.cause)];',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunExit', 2, 20)],
    output: withHeader(
      lines(
        'const exit = await run(p, {});',
        "const ok = !(exit.kind === 'ok');",
        'const why = [causeOf(exit)];',
      ),
    ),
  },
  {
    name: '[ACL-14] Cause.squash(e.cause) of an exit becomes causeOf(e)',
    code: withHeader(
      lines('const exit = await Effect.runPromiseExit(p);', 'report(Cause.squash(exit.cause));'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunExit', 2, 20)],
    output: withHeader(lines('const exit = await run(p, {});', 'report(causeOf(exit));')),
  },
  {
    name: '[migrate-run][T-1251] run of a provided op keeps its options',
    code: withHeader(lines('const r = await run(Effect.provide(p, deps), {}, { signal });')),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunProvide', 2, 17)],
    output: withHeader(lines('const r = await run(p, deps, { signal });')),
  },
  {
    name: '[migrate-run][T-1251] a provide passed to a call whose callee is not a name is standalone',
    code: withHeader(lines('const r = (0, f)(Effect.provide(p, deps));')),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunProvide', 2, 18)],
    output: withHeader(lines('const r = (0, f)(provide(p, deps));')),
  },
  {
    name: '[migrate-run][T-1251] a provide inside runFork is owned by the runner',
    code: withHeader(lines('const r = Effect.runFork(Effect.provide(p, deps));')),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackRunFork', 2, 11)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] other callee shapes and members',
    code: withHeader(
      lines(
        'const r = (a || b)(p);',
        'const s = Effect.runSyncExit(p);',
        'const t = Effect.runFork(p);',
        'const u = Effect.succeed(p);',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackRunSync', 3, 11), reportAt('fallbackRunFork', 4, 11)],
    output: null,
  },
  {
    name: '[migrate-run][T-1251] runSync of a plain function call is unwrapped',
    code: withHeader(lines('const f = (k: string) => k;', "const v = Effect.runSync(f('a'));")),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunSyncUnwrap', 3, 11)],
    output: withHeader(lines('const f = (k: string) => k;', "const v = f('a');")),
  },
  {
    name: '[migrate-run][T-1251] runSync outside an async function falls back and inside one keeps its options',
    code: withHeader(
      lines(
        'function g() { return Effect.runSync(p); }',
        'async function h() { return Effect.runSync(p, o); }',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('fallbackRunSync', 2, 23), reportAt('autoRun', 3, 29)],
    output: withHeader(
      lines(
        'function g() { return Effect.runSync(p); }',
        'async function h() { return unwrap(await run(p, {}, o)); }',
      ),
    ),
    followUp: true,
  },
];

runRuleCases('migrate-run', migrateRunRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });
