import { eslintCompatPlugin } from '@oxlint/plugins';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from '@rstest/core';
import { ruleOf, runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateRunRule } from '../../src/rules/migrate-run.ts';

const lines = (...rows: string[]): string => rows.join('\n');
const withHeader = (...rows: string[]): string =>
  lines("import { Effect } from 'effect';", ...rows);
const FILE = 'src/worker.ts';

const REFS = '{ onSuccess: render, onFailure: renderError }';
const matchRun = (handlers: string): string =>
  `Effect.runPromise(Effect.match(load(id), ${handlers}))`;
const RUN = matchRun(REFS);

const handle = (body: string, params = 'id: string'): string =>
  withHeader(`export async function handle(${params}) {`, body, '}');

interface Switched {
  readonly call?: string;
  readonly result?: string;
  readonly ok?: readonly string[];
  readonly failure?: readonly string[];
}

const switched = (indent: string, parts: Switched = {}): string => {
  const result = parts.result ?? 'result';
  const clauses = [
    ...(parts.ok ?? ["case 'ok':", `  return render(${result}.value);`]),
    ...(parts.failure ?? ["case 'failure':", `  return renderError(${result}.error);`]),
    "case 'defect':",
    "case 'aborted':",
    `  return panic(causeOf(${result}));`,
    'default:',
    `  return ${result} satisfies never;`,
  ];
  return lines(
    `${indent}const ${result} = await ${parts.call ?? 'run(load(id), {})'};`,
    `${indent}switch (${result}.kind) {`,
    ...clauses.map((clause) => `${indent}  ${clause}`),
    `${indent}}`,
  );
};

const stays = (name: string, code: string, count = 1): InvalidCase => ({
  name,
  code,
  filename: FILE,
  errors: Array.from({ length: count }, () => report('autoRun')),
  output: null,
});

const fixed = (name: string, code: string, output: string): InvalidCase => ({
  name,
  code,
  filename: FILE,
  errors: [report('autoRun')],
  output,
});

const invalid: InvalidCase[] = [
  stays(
    '[MED-01][regression] a return without await in try, catch and finally stays',
    handle(
      lines(
        '  try {',
        `    return ${RUN};`,
        '  } catch {',
        `    return ${RUN};`,
        '  } finally {',
        `    return ${RUN};`,
        '  }',
      ),
    ),
    3,
  ),
  fixed(
    '[MED-02][regression] a return await in a try with a finally is fixed',
    handle(lines('  try {', `    return await ${RUN};`, '  } finally {', '    done();', '  }')),
    handle(lines('  try {', switched('    '), '  } finally {', '    done();', '  }')),
  ),
  fixed(
    '[MED-03][regression] a return in an if block with a later return is fixed',
    handle(lines('  if (id) {', `    return ${RUN};`, '  }', '  return 0;')),
    handle(lines('  if (id) {', switched('    '), '  }', '  return 0;')),
  ),
  stays(
    '[MED-04][regression] a return in an async generator stays',
    withHeader('export async function* handle(id: string) {', `  return ${RUN};`, '}'),
  ),
  fixed(
    '[MED-05][regression] an async arrow inside a sync function is fixed',
    withHeader(
      'export function handler() {',
      '  return async (id: string) => {',
      `    return ${RUN};`,
      '  };',
      '}',
    ),
    withHeader(
      'export function handler() {',
      '  return async (id: string) => {',
      switched('    '),
      '  };',
      '}',
    ),
  ),
  fixed(
    '[MED-06][regression] the run options are kept',
    handle(
      `  return Effect.runPromise(Effect.match(load(id), ${REFS}), { signal });`,
      'id: string, signal: AbortSignal',
    ),
    handle(
      switched('  ', { call: 'run(load(id), {}, { signal })' }),
      'id: string, signal: AbortSignal',
    ),
  ),
  {
    name: '[MED-07][regression] a provided operand gives its deps to run',
    code: handle(
      `  return Effect.runPromise(Effect.match(Effect.provide(load(id), deps), ${REFS}));`,
      'id: string, deps: Deps',
    ),
    filename: FILE,
    errors: [report('autoRun'), report('autoRunProvide')],
    output: handle(switched('  ', { call: 'run(load(id), deps)' }), 'id: string, deps: Deps'),
  },
  fixed(
    '[MED-08][regression] shorthand handlers are fixed',
    handle(`  return ${matchRun('{ onSuccess, onFailure }')};`),
    handle(
      switched('  ', {
        ok: ["case 'ok':", '  return onSuccess(result.value);'],
        failure: ["case 'failure':", '  return onFailure(result.error);'],
      }),
    ),
  ),
  fixed(
    '[MED-09][regression] handlers under string literal keys are fixed',
    handle(`  return ${matchRun("{ 'onSuccess': render, 'onFailure': renderError }")};`),
    handle(switched('  ')),
  ),
  stays(
    '[MED-10][regression] a method, a computed key, a spread and a third property stay',
    withHeader(
      'export async function method(id: string) {',
      `  return ${matchRun('{ onSuccess(user) { return user; }, onFailure: renderError }')};`,
      '}',
      'export async function computed(id: string) {',
      `  return ${matchRun("{ ['onSuccess']: render, onFailure: renderError }")};`,
      '}',
      'export async function spread(id: string) {',
      `  return ${matchRun('{ ...handlers, onFailure: renderError }')};`,
      '}',
      'export async function third(id: string) {',
      `  return ${matchRun('{ onSuccess: render, onFailure: renderError, onDefect: renderError }')};`,
      '}',
    ),
    4,
  ),
  fixed(
    '[MED-11][regression] a typed handler parameter keeps its annotation',
    handle(
      `  return ${matchRun('{ onSuccess: (user: User) => user.name, onFailure: renderError }')};`,
    ),
    handle(
      switched('  ', {
        ok: ["case 'ok': {", '  const user: User = result.value;', '  return user.name;', '}'],
      }),
    ),
  ),
  fixed(
    '[MED-12][regression] a handler parameter named result moves the run result to result2',
    handle(`  return ${matchRun('{ onSuccess: (result) => result.id, onFailure: renderError }')};`),
    handle(
      switched('  ', {
        result: 'result2',
        ok: ["case 'ok': {", '  const result = result2.value;', '  return result.id;', '}'],
      }),
    ),
  ),
  fixed(
    '[MED-13][regression] an object literal body is returned without parentheses',
    handle(
      `  return ${matchRun('{ onSuccess: (user) => ({ ok: true, user }), onFailure: renderError }')};`,
    ),
    handle(
      switched('  ', {
        ok: ["case 'ok': {", '  const user = result.value;', '  return { ok: true, user };', '}'],
      }),
    ),
  ),
  stays(
    '[MED-14][regression] a comment inside the call stays',
    handle(`  return ${matchRun('{ onSuccess: render, /* kept */ onFailure: renderError }')};`),
  ),
  stays(
    '[MED-15][regression] a return after another statement on one line stays',
    handle(`  log(id); return ${RUN};`),
  ),
  stays(
    '[MED-17] a return of a data-last match run stays',
    handle(`  return Effect.runPromise(load(id).pipe(Effect.match(${REFS})));`),
  ),
  stays(
    '[MED-18] an awaited data-last match run with run options stays',
    handle(
      `  return await Effect.runPromise(load(id).pipe(Effect.match(${REFS})), { signal });`,
      'id: string, signal: AbortSignal',
    ),
  ),
  stays(
    '[MED-19] a pipe with more steps that ends in a match stays',
    handle(`  return Effect.runPromise(load(id).pipe(annotate, Effect.match(${REFS})));`),
  ),
  stays(
    '[MED-20][regression] a pipe with a step that another rule rewrites stays',
    handle(
      `  return Effect.runPromise(load(id).pipe(Effect.map(toLabel), Effect.match(${REFS})));`,
    ),
  ),
  fixed(
    '[MED-21][regression] a pipe without a match is fixed',
    handle('  return Effect.runPromise(load(id).pipe(annotate));'),
    handle('  return run(load(id).pipe(annotate), {}).then(unwrap);'),
  ),
];

runRuleCases(
  'migrate-run',
  migrateRunRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('migrate-run on a data-last match', () => {
  it('[MED-16][regression] a piped Effect.match inside runPromise is reported once', () => {
    const compat = eslintCompatPlugin({
      meta: { name: 'better-effect-lint-match-edge-shapes' },
      rules: { 'migrate-run': migrateRunRule },
    });
    const messages = new Linter().verify(
      handle(`  return Effect.runPromise(load(id).pipe(Effect.match(${REFS})));`),
      [
        {
          files: ['**/*.ts'],
          languageOptions: { parser: tseslint.parser },
          plugins: { h: { rules: { 'migrate-run': ruleOf(compat, 'migrate-run') } } },
          rules: { 'h/migrate-run': 'error' },
        },
      ],
      { filename: FILE },
    );

    expect(messages.map((message) => message.messageId)).toStrictEqual(['autoRun']);
    expect(messages[0]?.message).toBe(
      "Effect's runner rejects on failure, while `run` never rejects. Fix: Write `unwrap(await run(op, deps))` where the caller relied on the rejection; see `#running`",
    );
  });
});
