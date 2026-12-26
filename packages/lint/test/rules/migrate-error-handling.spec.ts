import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { report, reportAt } from '../support/cases.ts';
import { migrateErrorHandlingRule } from '../../src/rules/migrate-error-handling.ts';

const HEADER = "import { Cause, Effect, Exit } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const valid: ValidCase[] = [
  {
    name: '[migrate-error-handling] already migrated',
    code: withHeader('recover(x, { A: () => 1 });'),
  },
];

const invalid: InvalidCase[] = [
  {
    name: '[migrate-error-handling] catchTags with handlers that return effects',
    code: withHeader(
      'Effect.catchTags(fanOut(e), { Missing: () => reply(400), Rejected: ({ reason }) => reply(401, reason) });',
    ),
    errors: [reportAt('autoRecoverFail', 2, 1)],
    output: withHeader(
      "orElse(fanOut(e), (e) => e.name === 'Missing' ? (() => reply(400))() : e.name === 'Rejected' ? (({ reason }) => reply(401, reason))(e) : op<{ errors: typeof e }>('rethrow')(async ({ fail }) => fail(e)));",
    ),
  },
  {
    name: '[migrate-error-handling] catchTag with a succeed handler becomes recover with a plain value',
    code: withHeader("Effect.catchTag(attempt, 'Retryable', (e) => Effect.succeed(e.outcome));"),
    errors: [report('autoRecover')],
    output: withHeader('recover(attempt, { Retryable: (e) => e.outcome });'),
  },
  {
    name: '[migrate-error-handling] succeed in handlers of catchTags is unwrapped per handler',
    code: withHeader('Effect.catchTags(x, { A: () => Effect.succeed(1), B: (e) => handle(e) });'),
    errors: [report('autoRecoverFail')],
    output: withHeader(
      "orElse(x, (e) => e.name === 'A' ? (() => Effect.succeed(1))() : e.name === 'B' ? ((e) => handle(e))(e) : op<{ errors: typeof e }>('rethrow')(async ({ fail }) => fail(e)));",
    ),
  },
  {
    name: '[migrate-error-handling] mapError',
    code: withHeader('Effect.mapError(get, (e) => new Unavailable({ errorName: e.errorName }));'),
    errors: [report('autoMapError')],
    output: withHeader('mapError(get, (e) => new Unavailable({ errorName: e.errorName }));'),
  },
  {
    name: '[migrate-error-handling] orElseSucceed',
    code: withHeader('const safe = Effect.orElseSucceed(x, () => 0);'),
    errors: [report('autoOrElse')],
    output: withHeader("const safe = orElse(x, () => op('safe')(async () => 0));"),
  },
  {
    name: '[migrate-error-handling] orElseSucceed with an object, a named thunk and a function expression',
    code: withHeader(
      lines(
        'const a = Effect.orElseSucceed(x, () => ({ ok: true }));',
        'const b = Effect.orElseSucceed(x, /* kept */ makeDefault);',
        'const c = Effect.orElseSucceed(x, function () { return 0; });',
      ),
    ),
    errors: [report('autoOrElse'), report('autoOrElse'), report('autoOrElse')],
    output: withHeader(
      lines(
        "const a = orElse(x, () => op('a')(async () => ({ ok: true })));",
        "const b = orElse(x, /* kept */ () => op('b')(async () => makeDefault()));",
        "const c = orElse(x, () => op('c')(async () => (function () { return 0; })()));",
      ),
    ),
  },
  {
    name: '[migrate-error-handling] catch and catchAll are both recognised as the catch-all',
    code: withHeader(
      lines('Effect.catch(a, (e) => fallback(e));', 'Effect.catchAll(b, (e) => fallback(e));'),
    ),
    errors: [report('autoOrElse'), report('autoOrElse')],
    output: withHeader(lines('orElse(a, (e) => fallback(e));', 'orElse(b, (e) => fallback(e));')),
  },
  {
    name: '[migrate-error-handling] result and either become asResult',
    code: withHeader(lines('Effect.result(x);', 'Effect.either(y);')),
    errors: [report('autoAsResult'), report('autoAsResult')],
    output: withHeader(lines('asResult(x);', 'asResult(y);')),
  },
  {
    name: '[migrate-error-handling] handlers given as a variable',
    code: withHeader('Effect.catchTags(x, handlers);'),
    errors: [report('autoRecover')],
    output: withHeader('recover(x, handlers);'),
  },
  {
    name: '[migrate-error-handling] a quoted handler key is compared as written',
    code: withHeader("Effect.catchTags(x, { 'A-B': h });"),
    errors: [report('autoRecoverFail')],
    output: withHeader(
      "orElse(x, (e) => e.name === 'A-B' ? h(e) : op<{ errors: typeof e }>('rethrow')(async ({ fail }) => fail(e)));",
    ),
  },
  {
    name: '[migrate-error-handling] a computed tag expression becomes a computed key',
    code: withHeader('Effect.catchTag(x, TAG, h);'),
    errors: [report('autoRecoverFail')],
    output: withHeader(
      "orElse(x, (e) => e.name === TAG ? h(e) : op<{ errors: typeof e }>('rethrow')(async ({ fail }) => fail(e)));",
    ),
  },
  {
    name: '[migrate-error-handling] an aliased and a namespace-imported Effect are recognised',
    code: lines("import * as Fx from 'effect/Effect';", 'Fx.mapError(x, f);'),
    errors: [report('autoMapError')],
    output: lines("import * as Fx from 'effect/Effect';", 'mapError(x, f);'),
  },
  {
    name: '[migrate-error-handling] variadic catchTag tags share the handler',
    code: withHeader("Effect.catchTag(x, 'A', 'B', h);"),
    errors: [report('autoRecoverFail')],
    output: withHeader(
      "orElse(x, (e) => e.name === 'A' || e.name === 'B' ? h(e) : op<{ errors: typeof e }>('rethrow')(async ({ fail }) => fail(e)));",
    ),
  },
  {
    name: '[migrate-error-handling] a handler that returns Effect.fail becomes a failing op',
    code: withHeader("Effect.catchTag(x, 'A', () => Effect.fail(new B()));"),
    errors: [report('autoRecoverFail')],
    output: withHeader(
      "orElse(x, (e) => e.name === 'A' ? (() => Effect.fail(new B()))() : op<{ errors: typeof e }>('rethrow')(async ({ fail }) => fail(e)));",
    ),
  },
  {
    name: '[migrate-error-handling] catchCause compensation with interrupt passthrough and squash, as the returned operand of an op body',
    code: withHeader(
      lines(
        'const rollback = op<{ errors: SeedFailed; deps: Deps<typeof write> }>()(async ({ use, fail }) => {',
        '  return await use(Effect.catchCause(write, (cause) => {',
        '    if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause);',
        '    const error = Cause.squash(cause);',
        '    return Effect.fail(new SeedFailed({ cause: error }));',
        '  }));',
        '});',
      ),
    ),
    errors: [report('autoSettleBody')],
    output: withHeader(
      lines(
        'const rollback = op<{ errors: SeedFailed; deps: Deps<typeof write> }>()(async ({ use, fail }) => {',
        '  const o = await use(settle(write));',
        "  if (o.kind === 'ok') return o.value;",
        "  if (o.kind === 'aborted') throw o.reason;",
        '  const error = causeOf(o);',
        '  return fail(new SeedFailed({ cause: error }));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-error-handling] a guarded squash that is not a whole statement keeps all four kinds and is parenthesised',
    code: withHeader(
      lines(
        'const tagged = Effect.catchCause(write, (cause) => {',
        '  if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause);',
        "  return Effect.succeed(Cause.squash(cause) + '!');",
        '});',
      ),
    ),
    errors: [report('autoSettleBody')],
    output: withHeader(
      lines(
        "const tagged = op('tagged')(async ({ use }) => {",
        '  const o = await use(settle(write));',
        "  if (o.kind === 'ok') return o.value;",
        "  if (o.kind === 'aborted') throw o.reason;",
        "  return causeOf(o) + '!';",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-error-handling] catchCause outside an op body is wrapped as an op',
    code: withHeader(
      lines(
        'const rollback = Effect.catchCause(write, (cause) => {',
        '  if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause);',
        '  const error = Cause.squash(cause);',
        '  return Effect.fail(new SeedFailed({ cause: error }));',
        '});',
      ),
    ),
    errors: [report('autoSettleBody')],
    output: withHeader(
      lines(
        "const rollback = op<{ errors: SeedFailed; deps: Deps<typeof write> }>('rollback')(async ({ use, fail }) => {",
        '  const o = await use(settle(write));',
        "  if (o.kind === 'ok') return o.value;",
        "  if (o.kind === 'aborted') throw o.reason;",
        '  const error = causeOf(o);',
        '  return fail(new SeedFailed({ cause: error }));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-error-handling] catchAllCause with a plain squash handler and no interrupt check',
    code: withHeader(
      'const described = Effect.catchAllCause(x, (cause) => Effect.succeed(describe(Cause.squash(cause))));',
    ),
    errors: [report('autoSettleBody')],
    output: withHeader(
      lines(
        "const described = op('described')(async ({ use }) => {",
        '  const o = await use(settle(x));',
        "  if (o.kind === 'ok') return o.value;",
        '  return describe(causeOf(o));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-error-handling] exit followed by recognised kind checks',
    code: withHeader(
      lines(
        'const probe = op()(async ({ use }) => {',
        '  const exit = await use(Effect.exit(x));',
        '  if (Exit.isFailure(exit)) report(Cause.squash(exit.cause));',
        '});',
      ),
    ),
    errors: [report('autoSettleExit')],
    output: withHeader(
      lines(
        'const probe = op()(async ({ use }) => {',
        '  const exit = await use(settle(x));',
        "  if (exit.kind !== 'ok') report(causeOf(exit));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-error-handling] exit without further recognised use keeps valid code and reports a fallback',
    code: withHeader(lines('const exit = Effect.exit(x);', 'handOff(exit);')),
    errors: [report('fallbackExitUsage')],
    output: withHeader(lines('const exit = settle(x);', 'handOff(exit);')),
    followUp: true,
  },
  {
    name: '[migrate-error-handling] catchIf becomes an orElse handler that fails again',
    filename: 'src/sample.ts',
    code: withHeader('Effect.catchIf(x, isTimeout, h);'),
    errors: [report('autoCatchIf')],
    output: withHeader(
      "orElse(x, (e) => op<{ errors: ErrorOf<typeof x> | ErrorOf<ReturnType<typeof h>> }>('sample_L2')(async ({ use, fail }) => (isTimeout(e) ? await use(h(e)) : fail(e))));",
    ),
  },
  {
    name: '[migrate-error-handling] a failing handler of catchTags becomes an orElse branch',
    code: withHeader('Effect.catchTags(x, { Missing: () => Effect.fail(new Gone()) });'),
    errors: [report('autoRecoverFail')],
    output: withHeader(
      "orElse(x, (e) => e.name === 'Missing' ? (() => Effect.fail(new Gone()))() : op<{ errors: typeof e }>('rethrow')(async ({ fail }) => fail(e)));",
    ),
  },
  {
    name: '[migrate-error-handling] a key that the body also mentions is compared as a string',
    code: withHeader('Effect.catchTags(x, { Gone: () => Effect.fail(new Gone()) });'),
    errors: [report('autoRecoverFail')],
    output: withHeader(
      "orElse(x, (e) => e.name === 'Gone' ? (() => Effect.fail(new Gone()))() : op<{ errors: typeof e }>('rethrow')(async ({ fail }) => fail(e)));",
    ),
  },
  {
    name: '[migrate-error-handling] a key that is not an identifier is compared as written',
    filename: 'src/sample.ts',
    code: withHeader("Effect.catchTags(x, { 'A-B': () => Effect.fail(new Gone()) });"),
    errors: [report('autoRecoverFail')],
    output: withHeader(
      "orElse(x, (e) => e.name === 'A-B' ? (() => Effect.fail(new Gone()))() : op<{ errors: typeof e }>('rethrow')(async ({ fail }) => fail(e)));",
    ),
  },
  {
    name: '[migrate-error-handling] a catchIf handler op is named by the binding it initialises',
    code: withHeader('const guarded = Effect.catchIf(x, isTimeout, h);'),
    errors: [report('autoCatchIf')],
    output: withHeader(
      "const guarded = orElse(x, (e) => op<{ errors: ErrorOf<typeof x> | ErrorOf<ReturnType<typeof h>> }>('guarded')(async ({ use, fail }) => (isTimeout(e) ? await use(h(e)) : fail(e))));",
    ),
  },
  {
    name: '[migrate-error-handling] a catchCause body that uses this stays an arrow and is named',
    code: withHeader(
      lines(
        'const rollback = Effect.catchCause(write, (cause) => {',
        '  this.report(Cause.squash(cause));',
        '  return Effect.succeed(0);',
        '});',
      ),
    ),
    errors: [report('autoSettleBody')],
    output: withHeader(
      lines(
        "const rollback = op('rollback')(async ({ use }) => {",
        '  const o = await use(settle(write));',
        "  if (o.kind === 'ok') return o.value;",
        '  this.report(causeOf(o));',
        '  return 0;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-error-handling] a handler that inspects the cause structure, and sandbox',
    code: withHeader(
      lines(
        'Effect.catchAllCause(z, (cause) => log(Cause.failures(cause)));',
        'Effect.sandbox(y);',
      ),
    ),
    errors: [report('fallbackCause'), report('fallbackCause')],
    output: null,
  },
  {
    name: '[migrate-error-handling] inside a generator, only whole calls in a yield operand are rewritten',
    code: withHeader('Effect.gen(function* () { return yield* Effect.catchTags(x, { A: h }); });'),
    errors: [report('autoRecoverFail')],
    output: withHeader(
      "Effect.gen(function* () { return yield* orElse(x, (e) => e.name === 'A' ? h(e) : op<{ errors: typeof e }>('rethrow')(async ({ fail }) => fail(e))); });",
    ),
  },
  {
    name: '[migrate-error-handling] [regression] a catchTags of value handlers only stays recover',
    code: withHeader(
      'Effect.catchTags(x, { A: () => Effect.succeed(1), B: (e) => Effect.succeed(e.n) });',
    ),
    errors: [report('autoRecover')],
    output: withHeader('recover(x, { A: () => 1, B: (e) => e.n });'),
  },
  {
    name: '[migrate-error-handling] a catchTags of one value and one effect handler becomes one orElse',
    code: withHeader('Effect.catchTags(x, { A: () => Effect.succeed(1), B: onB });'),
    errors: [report('autoRecoverFail')],
    output: withHeader(
      "orElse(x, (e) => e.name === 'A' ? (() => Effect.succeed(1))() : e.name === 'B' ? onB(e) : op<{ errors: typeof e }>('rethrow')(async ({ fail }) => fail(e)));",
    ),
  },
  {
    name: '[migrate-error-handling] the error parameter takes the next free name when e is in scope',
    code: withHeader(lines('const e = 1;', "Effect.catchTag(x, 'A', onA);")),
    errors: [reportAt('autoRecoverFail', 3, 1)],
    output: withHeader(
      lines(
        'const e = 1;',
        "orElse(x, (e2) => e2.name === 'A' ? onA(e2) : op<{ errors: typeof e2 }>('rethrow')(async ({ fail }) => fail(e2)));",
      ),
    ),
  },
  {
    name: '[migrate-error-handling] the error parameter skips every name in scope',
    code: withHeader(lines('const e = 1;', 'const e2 = 2;', "Effect.catchTag(x, 'A', onA);")),
    errors: [reportAt('autoRecoverFail', 4, 1)],
    output: withHeader(
      lines(
        'const e = 1;',
        'const e2 = 2;',
        "orElse(x, (e3) => e3.name === 'A' ? onA(e3) : op<{ errors: typeof e3 }>('rethrow')(async ({ fail }) => fail(e3)));",
      ),
    ),
  },
  {
    name: '[migrate-error-handling] a member-path handler is called with the error',
    code: withHeader("Effect.catchTag(x, 'A', handlers.onA);"),
    errors: [report('autoRecoverFail')],
    output: withHeader(
      "orElse(x, (e) => e.name === 'A' ? handlers.onA(e) : op<{ errors: typeof e }>('rethrow')(async ({ fail }) => fail(e)));",
    ),
  },
  {
    name: '[migrate-error-handling] [regression] a computed handler key keeps the handlers object and swaps the callee',
    code: withHeader('Effect.catchTags(x, { [k]: h });'),
    errors: [report('autoRecover')],
    output: withHeader('recover(x, { [k]: h });'),
  },
  {
    name: '[migrate-error-handling] [regression] a method shorthand handler keeps the handlers object and swaps the callee',
    code: withHeader('Effect.catchTags(x, { A(e) { return h(e); } });'),
    errors: [report('autoRecover')],
    output: withHeader('recover(x, { A(e) { return h(e); } });'),
  },
];

runRuleCases(
  'migrate-error-handling',
  migrateErrorHandlingRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);
