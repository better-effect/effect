import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateConcurrencyRule } from '../../src/rules/migrate-concurrency.ts';
import { migrateErrorHandlingRule } from '../../src/rules/migrate-error-handling.ts';
import { migrateResourcesRule } from '../../src/rules/migrate-resources.ts';

// Imports are not edited by the rules (D-YE-06): the header is identical in code and output.
const HEADER = "import { Cause, Effect, Fiber } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;
const lines = (...rows: string[]): string => rows.join('\n');

const SEED_SPEC = 'op<{ errors: SeedFailed; deps: Deps<typeof write> }>';

const errorHandling: InvalidCase[] = [
  {
    name: '[migrate-error-handling][T-1402] catchCause returned from a body that aliases use and fail calls the aliases',
    code: withHeader(
      lines(
        `const rollback = ${SEED_SPEC}()(async ({ use: step, fail: stop }) => {`,
        '  return await step(Effect.catchCause(write, (cause) => {',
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
        `const rollback = ${SEED_SPEC}()(async ({ use: step, fail: stop }) => {`,
        '  const o = await step(settle(write));',
        "  if (o.kind === 'ok') return o.value;",
        "  if (o.kind === 'aborted') throw o.reason;",
        "  const error = o.kind === 'defect' ? o.defect : o.error;",
        '  return stop(new SeedFailed({ cause: error }));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-error-handling][T-1402] catchCause inside a nested op that renamed its context to use2 calls use2',
    code: withHeader(
      lines(
        'const outer = op()(async ({ use }) => {',
        '  return await use(op()(async ({ use: use2 }) => {',
        '    return await use2(Effect.catchCause(write, (cause) => {',
        '      if (Cause.hasInterruptsOnly(cause)) return Effect.failCause(cause);',
        '      return Effect.succeed(describe(Cause.squash(cause)));',
        '    }));',
        '  }));',
        '});',
      ),
    ),
    errors: [report('autoSettleBody')],
    output: withHeader(
      lines(
        'const outer = op()(async ({ use }) => {',
        '  return await use(op()(async ({ use: use2 }) => {',
        '    const o = await use2(settle(write));',
        "    if (o.kind === 'ok') return o.value;",
        "    if (o.kind === 'aborted') throw o.reason;",
        "    return describe(o.kind === 'defect' ? o.defect : o.error);",
        '  }));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-error-handling][T-1402] a body that aliases use but has no fail while the handler fails gets an op of its own',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const rollback = op()(async ({ use: step }) => {',
        '  return await step(Effect.catchCause(write, (cause) => Effect.fail(new SeedFailed({ cause: Cause.squash(cause) }))));',
        '});',
      ),
    ),
    errors: [report('autoSettleBody')],
    output: withHeader(
      lines(
        'const rollback = op()(async ({ use: step }) => {',
        `  return await step(${SEED_SPEC}('sample_L3')(async ({ use, fail }) => {`,
        '    const o = await use(settle(write));',
        "    if (o.kind === 'ok') return o.value;",
        "    return fail(new SeedFailed({ cause: (o.kind === 'aborted' ? o.reason : o.kind === 'defect' ? o.defect : o.error) }));",
        '  }));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-error-handling][T-1402] a body that keeps its context in one parameter is not inlined (exceptional)',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const rollback = op()(async (ctx) => {',
        '  return await ctx.use(Effect.catchCause(write, (cause) => Effect.succeed(describe(Cause.squash(cause)))));',
        '});',
      ),
    ),
    errors: [report('autoSettleBody')],
    output: withHeader(
      lines(
        'const rollback = op()(async (ctx) => {',
        "  return await ctx.use(op('sample_L3')(async ({ use }) => {",
        '    const o = await use(settle(write));',
        "    if (o.kind === 'ok') return o.value;",
        "    return describe(o.kind === 'aborted' ? o.reason : o.kind === 'defect' ? o.defect : o.error);",
        '  }));',
        '});',
      ),
    ),
  },
];

const resources: InvalidCase[] = [
  {
    name: '[migrate-resources][T-1402] acquireRelease bound in a body that aliases use writes the resource through the alias',
    code: withHeader(
      lines(
        'const job = op<{ errors: ErrorOf<typeof open>; deps: Deps<typeof open> }>()(async ({ use: step }) => {',
        '  const conn = await step(Effect.acquireRelease(open, (c) => Effect.sync(() => c.end())));',
        '  return conn.id;',
        '});',
      ),
    ),
    errors: [report('autoResource')],
    output: withHeader(
      lines(
        'const job = op<{ errors: ErrorOf<typeof open>; deps: Deps<typeof open> }>()(async ({ use: step }) => {',
        '  await using conn = await step(resource(open, (c) => { c.end(); }));',
        '  return conn.value.id;',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources][T-1402] addFinalizer in a nested op that renamed use to use2 writes the finalizer resource through use2',
    filename: 'src/sample.ts',
    code: withHeader(
      lines(
        'const outer = op()(async ({ use }) => {',
        '  return await use(op()(async ({ use: use2 }) => {',
        '    await use2(Effect.addFinalizer(() => Effect.sync(() => audit())));',
        '    return await use2(query());',
        '  }));',
        '});',
      ),
    ),
    errors: [report('autoFinalizer')],
    output: withHeader(
      lines(
        'const outer = op()(async ({ use }) => {',
        '  return await use(op()(async ({ use: use2 }) => {',
        "    await using finalizer = await use2(resource(op('sample_L4')(async () => undefined), () => { audit(); }));",
        '    return await use2(query());',
        '  }));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-resources][T-1402] the outer use called inside a nested op that renamed its own is not a site of the nested op (exceptional)',
    code: withHeader(
      lines(
        'const outer = op()(async ({ use }) => {',
        '  return await use(op()(async ({ use: use2 }) => {',
        '    const conn = await use(Effect.acquireRelease(open, (c) => Effect.sync(() => c.end())));',
        '    return await use2(query(conn));',
        '  }));',
        '});',
      ),
    ),
    errors: [report('fallbackResourceShape')],
    output: null,
  },
];

const concurrency: InvalidCase[] = [
  {
    name: '[migrate-concurrency][T-1402] a fork joined in a body that aliases use becomes a scope called through the alias',
    code: withHeader(
      lines(
        'const job = op()(async ({ use: step }) => {',
        '  const child = await step(Effect.forkChild(work));',
        '  const out = await step(Fiber.join(child));',
        '  return out;',
        '});',
      ),
    ),
    errors: [report('autoScope')],
    output: withHeader(
      lines(
        'const job = op()(async ({ use: step }) => {',
        '  return await step(scope(async (s) => {',
        '    const child = s.spawn(work);',
        '    const out = unwrap(await child.done);',
        '    return out;',
        "  }, { onExit: 'abort' }));",
        '});',
      ),
    ),
  },
  {
    name: '[migrate-concurrency][T-1402] a fork in a nested op that renamed use to use2 is wrapped through use2',
    code: withHeader(
      lines(
        'const outer = op()(async ({ use }) => {',
        '  return await use(op()(async ({ use: use2 }) => {',
        '    const f = await use2(Effect.fork(poll));',
        '    await use2(step());',
        '    await use2(Fiber.interrupt(f));',
        '  }));',
        '});',
      ),
    ),
    errors: [report('autoScope')],
    output: withHeader(
      lines(
        'const outer = op()(async ({ use }) => {',
        '  return await use(op()(async ({ use: use2 }) => {',
        '    await use2(scope(async (s) => {',
        '      const f = s.spawn(poll);',
        '      await use2(step());',
        '      f.abort();',
        '      await f.done;',
        "    }, { onExit: 'abort' }));",
        '  }));',
        '});',
      ),
    ),
  },
  {
    name: '[migrate-concurrency][T-1402] a body without a destructured use keeps the name use (exceptional)',
    code: withHeader(
      lines(
        'const job = op()(async (ctx) => {',
        '  const child = await use(Effect.forkChild(work));',
        '  return await use(Fiber.join(child));',
        '});',
      ),
    ),
    errors: [report('autoScope')],
    output: withHeader(
      lines(
        'const job = op()(async (ctx) => {',
        '  return await use(scope(async (s) => {',
        '    const child = s.spawn(work);',
        '    return unwrap(await child.done);',
        "  }, { onExit: 'abort' }));",
        '});',
      ),
    ),
  },
];

runRuleCases(
  'migrate-error-handling',
  migrateErrorHandlingRule,
  { valid: [], invalid: errorHandling },
  { hosts: ['eslint', 'oxlint'] },
);
runRuleCases(
  'migrate-resources',
  migrateResourcesRule,
  { valid: [], invalid: resources },
  { hosts: ['eslint', 'oxlint'] },
);
runRuleCases(
  'migrate-concurrency',
  migrateConcurrencyRule,
  { valid: [], invalid: concurrency },
  { hosts: ['eslint', 'oxlint'] },
);
