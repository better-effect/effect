import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateCombinatorsRule } from '../../src/rules/migrate-combinators.ts';
import { migrateConcurrencyRule } from '../../src/rules/migrate-concurrency.ts';
import { migrateErrorHandlingRule } from '../../src/rules/migrate-error-handling.ts';
import { EFFECT, FILENAME, lines } from '../support/emitted-name-aliases.ts';

const combinatorsInvalid: InvalidCase[] = [
  {
    name: '[T-1339] map: Effect.as',
    code: lines(EFFECT, 'const map = 1;', 'export const a = Effect.as(load, 1);'),
    errors: [report('autoCombinator')],
    output: lines(EFFECT, 'const map = 1;', 'export const a = mapOp(load, () => 1);'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] map: Effect.map renamed',
    code: lines(EFFECT, 'const map = 1;', 'export const a = Effect.map(load, f);'),
    errors: [report('autoCombinator')],
    output: lines(EFFECT, 'const map = 1;', 'export const a = mapOp(load, f);'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] provide: provideService',
    code: lines(
      EFFECT,
      'const provide = 1;',
      'export const a = Effect.provideService(load, Db, impl);',
    ),
    errors: [report('autoCombinator')],
    output: lines(EFFECT, 'const provide = 1;', 'export const a = provideOp(load, { db: impl });'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] orElse: ignore',
    code: lines(EFFECT, 'const orElse = 1;', 'export const a = Effect.ignore(load);'),
    errors: [report('autoCombinator')],
    output: lines(
      EFFECT,
      'const orElse = 1;',
      "export const a = orElseOp(load, () => op('a')(async () => undefined));",
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] op: succeed',
    code: lines(EFFECT, 'const op = 1;', 'export const a = Effect.succeed(1);'),
    errors: [report('autoOp')],
    output: lines(EFFECT, 'const op = 1;', "export const a = opOp('a')(async () => 1);"),
    filename: FILENAME,
  },
  {
    name: '[T-1339] no clash keeps map',
    code: lines(EFFECT, 'export const a = Effect.as(load, 1);'),
    errors: [report('autoCombinator')],
    output: lines(EFFECT, 'export const a = map(load, () => 1);'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] import reuse',
    code: lines(
      "import { map as mapOp } from '@better-effect/core';",
      EFFECT,
      'const map = 1;',
      'export const a = Effect.as(load, 1);',
    ),
    errors: [report('autoCombinator')],
    output: lines(
      "import { map as mapOp } from '@better-effect/core';",
      EFFECT,
      'const map = 1;',
      'export const a = mapOp(load, () => 1);',
    ),
    filename: FILENAME,
  },
];

const concurrencyInvalid: InvalidCase[] = [
  {
    name: '[T-1339] all',
    code: lines(EFFECT, 'const all = 1;', 'Effect.forEach(xs, f);'),
    errors: [report('autoAll')],
    output: lines(EFFECT, 'const all = 1;', 'allOp(xs.map(f), { concurrency: 1 });'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] all+map discard',
    code: lines(
      EFFECT,
      'const all = 1;',
      'const map = 2;',
      'Effect.forEach(xs, f, { discard: true });',
    ),
    errors: [report('autoAll')],
    output: lines(
      EFFECT,
      'const all = 1;',
      'const map = 2;',
      'mapOp(allOp(xs.map(f), { concurrency: 1 }), () => undefined);',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] any',
    code: lines(EFFECT, 'const any = 1;', 'Effect.race(a, b);'),
    errors: [report('autoAny')],
    output: lines(EFFECT, 'const any = 1;', 'anyOp([a, b]);'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] timeout',
    code: lines(
      "import { Duration, Effect } from 'effect';",
      'const timeout = 1;',
      'Effect.timeout(send, Duration.seconds(2));',
    ),
    errors: [report('autoTimeout')],
    output: lines(
      "import { Duration, Effect } from 'effect';",
      'const timeout = 1;',
      'timeoutOp(send, 2_000);',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] alias taken',
    code: lines(EFFECT, 'const all = 1;', 'const allOp = 2;', 'Effect.forEach(xs, f);'),
    errors: [report('autoAll')],
    output: lines(
      EFFECT,
      'const all = 1;',
      'const allOp = 2;',
      'allOp2(xs.map(f), { concurrency: 1 });',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] nested param',
    code: lines(
      EFFECT,
      'export const call = (all: () => void) => all();',
      'Effect.forEach(xs, f);',
    ),
    errors: [report('autoAll')],
    output: lines(
      EFFECT,
      'export const call = (all: () => void) => all();',
      'allOp(xs.map(f), { concurrency: 1 });',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] import reuse timeout',
    code: lines(
      "import { timeout as timeoutOp } from '@better-effect/core';",
      "import { Duration, Effect } from 'effect';",
      'const timeout = 1;',
      'Effect.timeout(send, Duration.seconds(2));',
    ),
    errors: [report('autoTimeout')],
    output: lines(
      "import { timeout as timeoutOp } from '@better-effect/core';",
      "import { Duration, Effect } from 'effect';",
      'const timeout = 1;',
      'timeoutOp(send, 2_000);',
    ),
    filename: FILENAME,
  },
];

const errorHandlingInvalid: InvalidCase[] = [
  {
    name: '[T-1339] orElse',
    code: lines(EFFECT, 'const orElse = 1;', 'Effect.catchAll(load, handle);'),
    errors: [report('autoOrElse')],
    output: lines(EFFECT, 'const orElse = 1;', 'orElseOp(load, handle);'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] [regression] recover for a value handler',
    code: lines(
      EFFECT,
      'const recover = 1;',
      'Effect.catchTags(load, { Missing: () => Effect.succeed(400) });',
    ),
    errors: [report('autoRecover')],
    output: lines(EFFECT, 'const recover = 1;', 'recoverOp(load, { Missing: () => 400 });'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] recover',
    code: lines(
      EFFECT,
      'const orElse = 1;',
      'const op = 2;',
      'Effect.catchTags(load, { Missing: () => reply(400) });',
    ),
    errors: [report('autoRecoverFail')],
    output: lines(
      EFFECT,
      'const orElse = 1;',
      'const op = 2;',
      "orElseOp(load, (e) => e.name === 'Missing' ? (() => reply(400))() : opOp<{ errors: typeof e }>('rethrow')(async ({ fail }) => fail(e)));",
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] mapError',
    code: lines(EFFECT, 'const mapError = 1;', 'Effect.mapError(load, wrap);'),
    errors: [report('autoMapError')],
    output: lines(EFFECT, 'const mapError = 1;', 'mapErrorOp(load, wrap);'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] asResult',
    code: lines(EFFECT, 'const asResult = 1;', 'Effect.result(load);'),
    errors: [report('autoAsResult')],
    output: lines(EFFECT, 'const asResult = 1;', 'asResultOp(load);'),
    filename: FILENAME,
  },
  {
    name: '[T-1339] settle+op catchCause',
    code: lines(
      "import { Cause, Effect } from 'effect';",
      'const settle = 1;',
      'const op = 2;',
      'export const guarded = Effect.catchCause(load, (cause) => Effect.gen(function* () { yield* cleanup(Cause.squash(cause)); return yield* Effect.fail(new Failed()); }));',
    ),
    errors: [report('autoSettleBody')],
    output: lines(
      "import { Cause, Effect } from 'effect';",
      'const settle = 1;',
      'const op = 2;',
      "export const guarded = opOp('guarded')(async ({ use }) => {",
      '  const o = await use(settleOp(load));',
      "  if (o.kind === 'ok') return o.value;",
      '  return await use(Effect.gen(function* () { yield* cleanup(causeOf(o)); return yield* Effect.fail(new Failed()); }));',
      '});',
    ),
    filename: FILENAME,
  },
  {
    name: '[ACL-15] a name causeOf already in scope gets the causeOfOp alias',
    code: lines(
      "import { Cause, Effect } from 'effect';",
      'const causeOf = 1;',
      'export const guarded = Effect.catchCause(load, (cause) => Effect.gen(function* () { yield* cleanup(Cause.squash(cause)); return yield* Effect.fail(new Failed()); }));',
    ),
    errors: [report('autoSettleBody')],
    output: lines(
      "import { Cause, Effect } from 'effect';",
      'const causeOf = 1;',
      "export const guarded = op('guarded')(async ({ use }) => {",
      '  const o = await use(settle(load));',
      "  if (o.kind === 'ok') return o.value;",
      '  return await use(Effect.gen(function* () { yield* cleanup(causeOfOp(o)); return yield* Effect.fail(new Failed()); }));',
      '});',
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] orElse+op catchIf',
    code: lines(
      EFFECT,
      'const orElse = 1;',
      'const op = 2;',
      'Effect.catchIf(load, isMissing, recoverMissing);',
    ),
    errors: [report('autoCatchIf')],
    output: lines(
      EFFECT,
      'const orElse = 1;',
      'const op = 2;',
      "orElseOp(load, (e) => opOp<{ errors: ErrorOf<typeof load> | ErrorOf<ReturnType<typeof recoverMissing>> }>('sample_L4')(async ({ use, fail }) => (isMissing(e) ? await use(recoverMissing(e)) : fail(e))));",
    ),
    filename: FILENAME,
  },
  {
    name: '[T-1339] several names one file',
    code: lines(
      EFFECT,
      'const orElse = 1;',
      'const op = 2;',
      'const mapError = 3;',
      'Effect.catchAll(load, handle);',
      'Effect.catchTags(load, { Missing: () => reply(400) });',
      'Effect.mapError(load, wrap);',
    ),
    errors: [report('autoOrElse'), report('autoRecoverFail'), report('autoMapError')],
    output: lines(
      EFFECT,
      'const orElse = 1;',
      'const op = 2;',
      'const mapError = 3;',
      'orElseOp(load, handle);',
      "orElseOp(load, (e) => e.name === 'Missing' ? (() => reply(400))() : opOp<{ errors: typeof e }>('rethrow')(async ({ fail }) => fail(e)));",
      'mapErrorOp(load, wrap);',
    ),
    filename: FILENAME,
  },
];

const BOTH = { hosts: ['eslint', 'oxlint'] } as const;

runRuleCases(
  'migrate-combinators',
  migrateCombinatorsRule,
  { valid: [], invalid: combinatorsInvalid },
  BOTH,
);

runRuleCases(
  'migrate-concurrency',
  migrateConcurrencyRule,
  { valid: [], invalid: concurrencyInvalid },
  BOTH,
);

runRuleCases(
  'migrate-error-handling',
  migrateErrorHandlingRule,
  { valid: [], invalid: errorHandlingInvalid },
  BOTH,
);
