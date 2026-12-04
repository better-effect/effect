import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

// The scenarios omit imports; the Background lists what is imported from effect. This header is prepended to
// code and output of the cases that need it (reports then sit one line lower). Imports are not edited by the
// rule (D-YE-06), so the header is identical in the output.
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
  {
    name: '[migrate-run][SP-14] an already migrated factory run with retryFailedBuild false is left alone',
    code: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        "const r = await run(op('sample_L3')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});",
      ),
    ),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run] SP-15 a run whose deps are a plain object is left alone',
    code: withHeader(lines('const deps = { store: impl };', 'const r = await run(p, deps);')),
    filename: 'src/sample.ts',
  },
  {
    name: '[migrate-run] already migrated',
    code: withHeader(
      lines(
        'async function go() {',
        '  const r = await run(p, {});',
        "  if (r.kind !== 'ok') throw r.kind === 'failure' ? r.error : r.kind === 'defect' ? r.defect : r.reason;",
        '  return r.value;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] the unwrap form is already migrated',
    code: withHeader(
      lines(
        'async function go() {',
        '  const a = unwrap(await run(p, {}));',
        '  return run(p, {}).then(unwrap);',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] a runPromise method of another object',
    code: withHeader('client.runPromise(x);'),
  },
  {
    name: '[migrate-run] a local variable named Effect',
    code: lines(
      'const Effect = { runPromise: (x: number) => Promise.resolve(x) };',
      'Effect.runPromise(1);',
    ),
  },
  {
    name: '[migrate-run] plain values handed to run as deps stay',
    code: withHeader(lines('const deps = { store: impl };', 'const r = await run(p, deps);')),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-run][T-1334] an exported module-level run gets its wiring in front of the export',
    code: withHeader(
      lines('const flaky = { store: () => impl };', 'export const r = await run(p, flaky);'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 24)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "export const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1334] a run inside a function keeps the wiring inside the wrapper',
    code: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'async function go() {',
        '  return await run(p, flaky);',
        '}',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 4, 16)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'async function go() {',
        "  return await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L4')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});",
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run][T-1334] a taken wiring name keeps the wiring inside the wrapper',
    code: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = 1;',
        'const r = await run(p, flaky);',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 4, 17)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = 1;',
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L4')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1334] two module-level runs of one map keep their wirings inside the wrappers',
    code: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const a = await run(p, flaky);',
        'const b = await run(q, flaky);',
      ),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 17), reportAt('autoRunFactoryDeps', 4, 17)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        "const a = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});",
        "const b = await run(op<{ errors: ErrorOf<typeof q> | WireErrors<typeof flaky> }>('sample_L4')(async ({ use }) => use(provide(q, await use(wire(flaky, { retryFailedBuild: false }).deps)))), {});",
      ),
    ),
  },
  {
    name: '[migrate-run][T-1334] a map declared after the run keeps the wiring inside the wrapper',
    code: withHeader(
      lines('const r = await run(p, later);', 'const later = { store: () => impl };'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 2, 17)],
    output: withHeader(
      lines(
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof later> }>('sample_L2')(async ({ use }) => use(provide(p, await use(wire(later, { retryFailedBuild: false }).deps)))), {});",
        'const later = { store: () => impl };',
      ),
    ),
  },
  {
    name: '[migrate-run][SP-14] run options move after the empty deps and the wire call keeps retryFailedBuild false',
    code: withHeader(
      lines('const flaky = { store: () => impl };', 'const r = await run(p, flaky, { signal });'),
    ),
    filename: 'src/sample.ts',
    errors: [reportAt('autoRunFactoryDeps', 3, 17)],
    output: withHeader(
      lines(
        'const flaky = { store: () => impl };',
        'const flakyWiring = wire(flaky, { retryFailedBuild: false });',
        "const r = await run(op<{ errors: ErrorOf<typeof p> | WireErrors<typeof flaky> }>('sample_L3')(async ({ use }) => use(provide(p, await use(flakyWiring.deps)))), {}, { signal });",
      ),
    ),
  },
  {
    name: '[migrate-run] a provided op handed to run in a test moves the provided deps to the run argument',
    code: withHeader('const r = await run(Effect.provide(p, deps), {});'),
    filename: 'src/sample.test.ts',
    errors: [report('autoRunProvide')],
    output: withHeader('const r = await run(p, deps);'),
  },
  {
    name: '[migrate-run] runPromise of a provided op in a test file',
    code: withHeader('expect(await Effect.runPromise(Effect.provide(p, deps))).toBe(1);'),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader('expect(await run(p, deps).then(expectOk)).toBe(1);'),
  },
  {
    name: '[migrate-run] runPromise in app code becomes unwrap of an awaited run',
    code: withHeader(
      lines('async function main() {', '  const v = await Effect.runPromise(p);', '  use(v);', '}'),
    ),
    errors: [reportAt('autoRun', 3, 13)],
    output: withHeader(
      lines('async function main() {', '  const v = unwrap(await run(p, {}));', '  use(v);', '}'),
    ),
  },
  {
    name: '[migrate-run] return await of the runner',
    code: withHeader(lines('async function load() {', '  return await Effect.runPromise(p);', '}')),
    errors: [report('autoRun')],
    output: withHeader(lines('async function load() {', '  return unwrap(await run(p, {}));', '}')),
  },
  {
    name: '[migrate-run] a call used as an expression statement stays inside try',
    code: withHeader(
      lines(
        'async function go() {',
        '  try {',
        '    await Effect.runPromise(x);',
        '  } catch (error) {',
        "    if (error._tag === 'Gone') retire();",
        '  }',
        '}',
      ),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function go() {',
        '  try {',
        '    unwrap(await run(x, {}));',
        '  } catch (error) {',
        "    if (error._tag === 'Gone') retire();",
        '  }',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] options with a signal move to the third argument',
    code: withHeader(
      lines(
        'async function go(signal: AbortSignal) {',
        '  await Effect.runPromise(p, { signal });',
        '}',
      ),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function go(signal: AbortSignal) {',
        '  unwrap(await run(p, {}, { signal }));',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] a non-literal options identifier is copied',
    code: withHeader(
      lines(
        'async function go(opts: { signal: AbortSignal }) {',
        '  await Effect.runPromise(p, opts);',
        '}',
      ),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function go(opts: { signal: AbortSignal }) {',
        '  unwrap(await run(p, {}, opts));',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] a variable named r in the same block is left alone',
    code: withHeader(
      lines(
        'async function go() {',
        '  const r = 1;',
        '  const v = await Effect.runPromise(p);',
        '  return r + v;',
        '}',
      ),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function go() {',
        '  const r = 1;',
        '  const v = unwrap(await run(p, {}));',
        '  return r + v;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] the call is an operand of a conditional',
    code: withHeader(
      lines(
        'async function pick(flag: boolean) {',
        '  return flag ? await Effect.runPromise(p) : 0;',
        '}',
      ),
    ),
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        'async function pick(flag: boolean) {',
        '  return flag ? unwrap(await run(p, {})) : 0;',
        '}',
      ),
    ),
  },
  {
    name: '[migrate-run] rejects matcher in a test file',
    code: withHeader('await expect(Effect.runPromise(p)).rejects.toThrow(/x/);'),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader('await expect(run(p, {}).then(expectOk)).rejects.toThrow(/x/);'),
  },
  {
    name: '[migrate-run] a value assertion in a test file',
    code: withHeader('expect(await Effect.runPromise(p)).toBe(1);'),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader('expect(await run(p, {}).then(expectOk)).toBe(1);'),
  },
  {
    name: '[migrate-run] flip inside a runner in a test becomes expectFailure',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        'expect(error).toBeInstanceOf(SecretWriteFailed);',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = expectFailure(await run(write, {}), 'SecretWriteFailed');",
        'expect(error).toBeInstanceOf(SecretWriteFailed);',
      ),
    ),
  },
  {
    name: '[migrate-run] flip inside a runner whose failure tag cannot be found becomes a plain failure read',
    code: withHeader(
      lines('const error = await Effect.runPromise(Effect.flip(write));', 'log(error);'),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        'log(error);',
      ),
    ),
  },
  {
    name: '[migrate-run] a tagless flip keeps its options and a provided deps object',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write), { signal });',
        'log(error);',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}, { signal }).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        'log(error);',
      ),
    ),
  },
  {
    name: '[migrate-run] a flip whose promise is not awaited at the call still reports',
    code: withHeader('Effect.runPromise(Effect.flip(write)).then(log);'),
    filename: 'src/sample.test.ts',
    errors: [report('fallbackFlipTag')],
    output: null,
  },
  {
    name: '[migrate-run] a `_tag` assertion on the flipped failure reads `name` after the rewrite',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        "expect(error._tag).toBe('SecretWriteFailed');",
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = expectFailure(await run(write, {}), 'SecretWriteFailed');",
        "expect(error.name).toBe('SecretWriteFailed');",
      ),
    ),
  },
  {
    name: '[migrate-run] every `_tag` read of a tagless flipped failure reads `name`, in any spelling and nesting',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        "if (error._tag === 'Gone') retire();",
        "log(error?._tag, () => error['_tag']);",
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        "if (error.name === 'Gone') retire();",
        'log(error?.name, () => error.name);',
      ),
    ),
  },
  {
    name: '[migrate-run] a `_tag` read of another value is left alone',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        'log(error._tag, other._tag);',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        'log(error.name, other._tag);',
      ),
    ),
  },
  {
    name: '[migrate-run] a `_tag` key in an expectation on the flipped failure becomes `name`',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        'expect(error).toMatchObject({',
        "  _tag: 'OperatorCallFailed',",
        '  message: expect.stringMatching(/^x/),',
        '});',
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        'expect(error).toMatchObject({',
        "  name: 'OperatorCallFailed',",
        '  message: expect.stringMatching(/^x/),',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-run] other expectation spellings on the flipped failure read `name`',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        "expect(error).toEqual({ '_tag': 'A' });",
        "expect(error).toMatchObject(expect.objectContaining({ _tag: 'B' }));",
        "expect(error).toHaveProperty('_tag', 'C');",
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        "expect(error).toEqual({ name: 'A' });",
        "expect(error).toMatchObject(expect.objectContaining({ name: 'B' }));",
        "expect(error).toHaveProperty('name', 'C');",
      ),
    ),
  },
  {
    name: '[migrate-run] a `_tag` key of data stays',
    code: withHeader(
      lines(
        'const error = await Effect.runPromise(Effect.flip(write));',
        "expect(other).toMatchObject({ _tag: 'D' });",
        "expect(error).toMatchObject({ cause: { _tag: 'E' } });",
      ),
    ),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader(
      lines(
        "const error = await run(write, {}).then((r) => (r.kind === 'failure' ? r.error : unwrap(r)));",
        "expect(other).toMatchObject({ _tag: 'D' });",
        "expect(error).toMatchObject({ cause: { _tag: 'E' } });",
      ),
    ),
  },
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
    name: '[migrate-run] runFork',
    code: withHeader('Effect.runFork(background);'),
    errors: [report('fallbackRunFork')],
    output: null,
  },
  {
    name: '[migrate-run] same output in oxlint, ESLint and rslint',
    code: withHeader('await expect(Effect.runPromise(program)).rejects.toThrow(/x/);'),
    filename: 'src/sample.test.ts',
    errors: [report('autoRun')],
    output: withHeader('await expect(run(program, {}).then(expectOk)).rejects.toThrow(/x/);'),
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
