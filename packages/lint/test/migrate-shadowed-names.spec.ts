import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import plugin from '../src/lint.plugin.ts';
import { rules } from '../src/rules/index.ts';
import { rulesOf, runRuleCases } from './harness.ts';
import { BINDING_ROWS, CLASS_ROWS, TYPE_ROWS, rewrittenRow } from './support/builder-rows.ts';

interface Site {
  readonly rule: string;
  readonly name: string;
  readonly call: string;
}

interface Callback {
  readonly rule: string;
  readonly name: string;
  readonly body: (param: string) => string;
}

interface Migrated {
  readonly output: string;
  readonly reported: boolean;
}

const FILENAME = 'src/sample.ts';

const lines = (...rows: string[]): string => rows.join('\n');

const SITES: readonly Site[] = [
  { rule: 'migrate-run', name: 'run', call: 'Effect.runPromiseExit(program)' },
  { rule: 'migrate-combinators', name: 'map', call: 'Effect.asVoid(program)' },
  { rule: 'migrate-concurrency', name: 'any', call: 'Effect.race(first, second)' },
  { rule: 'migrate-concurrency', name: 'timeout', call: 'Effect.timeout(program, 100)' },
  {
    rule: 'migrate-error-handling',
    name: 'recover',
    call: "Effect.catchTag(program, 'Missing', () => Effect.succeed(1))",
  },
  { rule: 'migrate-schedule', name: 'retry', call: 'Effect.retry(program, { times: 3 })' },
  { rule: 'migrate-time', name: 'op', call: 'Effect.sleep(100)' },
  {
    rule: 'migrate-gen',
    name: 'op',
    call: 'Effect.gen(function* () { return yield* program; })',
  },
  { rule: 'migrate-promise-interop', name: 'airlock', call: 'Effect.promise(() => send())' },
  { rule: 'migrate-logging', name: 'op', call: "Effect.log('hello')" },
];

const CALLBACKS: readonly Callback[] = [
  {
    rule: 'migrate-error-handling',
    name: 'op',
    body: (param) =>
      `export const sample = Effect.catchTags(program, { ['Missing']: (${param}) => Effect.fail(new Gone(${param})) });`,
  },
  {
    rule: 'migrate-run',
    name: 'causeOf',
    body: (param) =>
      lines(
        'export async function sample() {',
        '  const exit = await Effect.runPromiseExit(program);',
        `  return items.map((${param}) => Cause.squash(exit.cause));`,
        '}',
      ),
  },
  {
    rule: 'migrate-resources',
    name: 'resource',
    body: (param) =>
      `export const sample = Effect.acquireUseRelease(open(), (${param}) => read(${param}), () => Effect.sync(() => close()));`,
  },
  {
    rule: 'migrate-error-handling',
    name: 'causeOf',
    body: (param) =>
      `export const sample = Effect.catchCause(program, (cause) => { items.forEach((${param}) => report(Cause.squash(cause))); return Effect.succeed(1); });`,
  },
];

interface HiddenCall {
  readonly title: string;
  readonly rule: string;
  readonly name: string;
  readonly body: string;
}

const REPLACED_USES: readonly HiddenCall[] = [
  {
    title: 'an argument becomes an object key',
    rule: 'migrate-combinators',
    name: 'provide',
    body: 'export const sample = (start: Tag) => Effect.provideService(program, start, impl);',
  },
  {
    title: 'a callback parameter is removed',
    rule: 'migrate-error-handling',
    name: 'causeOf',
    body: 'export const sample = (start: number) => Effect.catchCause(program, (start) => { report(Cause.squash(start)); return Effect.succeed(1); });',
  },
];

const COMMENTED_USES: readonly HiddenCall[] = [
  {
    title: 'a block comment',
    rule: 'migrate-run',
    name: 'run',
    body: 'export const sample = (start: number) => Effect.runPromiseExit(/* start the program */ program);',
  },
  {
    title: 'a line comment',
    rule: 'migrate-combinators',
    name: 'map',
    body: lines(
      'export const sample = (start: number) =>',
      '  Effect.asVoid(',
      '    // start here',
      '    program,',
      '  );',
    ),
  },
];

const spreadBody = (param: string): string =>
  `export const sample = (${param}: number) => Effect.catchCause(program, (cause) => { report({ ...Cause.squash(cause) }); return Effect.succeed(1); });`;

const twinBody = (param: string): string =>
  lines(
    'export const sample = (cause: unknown) => Effect.catchCause(',
    '  build((start) => report(Cause.squash(cause))),',
    `  (cause) => { items.forEach((${param}) => report(Cause.squash(cause))); return Effect.succeed(1); },`,
    ');',
  );

const QUOTED_BODY = lines(
  'export const sample = Effect.catchCause(program, (cause) => {',
  '  log("(start) => report(Cause.squash(cause))");',
  '  items.forEach((start) => report(Cause.squash(cause)));',
  '  return Effect.succeed(1);',
  '});',
);

const accented = (code: string): string => code.replaceAll('start', 'démarrer');

const LONGER_NAMES: readonly string[] = ['restart', '$start', 'éstart'];

const ESCAPED_NAMES: readonly (readonly [string, string])[] = [
  ['start', '\\u{61}start'],
  ['\\u0073tart', 're\\u0073tart'],
];

const RETURN_TYPES: readonly string[] = ['typeof start', 'Names.start'];

const COMMENT_ENDS: readonly string[] = ['The row is gone.', 'See typeof'];

const TYPEOF_OPERANDS: readonly string[] = [
  'function (start) { report(Cause.squash(cause)); }',
  'async function (start) { report(Cause.squash(cause)); }',
  'class start { value = report(Cause.squash(cause)); }',
];

const handlersBody = (first: string, second: string): string =>
  lines(
    'export const sample = Effect.catchTags(program, {',
    `  ['Missing']: ${first} => Effect.fail(new Gone()),`,
    `  ['Other']: ${second} => Effect.succeed(Effect.fail(new Gone())),`,
    '});',
  );

const commented = (comment: string, param: string): string => `\n    // ${comment}\n    ${param}`;

const methodBody = (param: string): string =>
  `export const sample = Effect.catchCause(program, (cause) => { watch({ read(${param}) { report(Cause.squash(cause)); } }); return Effect.succeed(1); });`;

const typeofBody = (operand: string): string =>
  `export const sample = Effect.catchCause(program, (cause) => { watch(typeof ${operand}); return Effect.succeed(1); });`;

const INNER_ENDS: readonly string[] = ['start', 's'];

const overlapBody = (param: string, end: string): string =>
  lines(
    'export const sample = Effect.catchCause(program, (cause) => {',
    `  watch(restart => ready ? report(Cause.squash(cause)) : ${param} => ready ? report(Cause.squash(cause)) : ${end});`,
    '  return Effect.succeed(1);',
    '});',
  );

const fileOf = (name: string, body: string): string =>
  lines(
    "import { Cause, Effect } from 'effect';",
    `import { ${name} as start } from '@better-effect/core';`,
    body,
    '',
  );

const runtimeFileOf = (param: string): string =>
  lines(
    "import { ManagedRuntime } from 'effect';",
    "import { run as start } from '@better-effect/core';",
    'const runtime = ManagedRuntime.make(layer);',
    `export function sample(${param}: number) {`,
    '  return runtime.runPromise(program);',
    '}',
    '',
  );

function migrated(rule: string, code: string, filename = FILENAME): Migrated {
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { be: { rules: rulesOf(plugin) } },
      rules: { [`be/${rule}`]: 'error' },
    },
  ];
  const { output, messages } = new Linter().verifyAndFix(code, config, filename);
  return { output, reported: messages.length > 0 };
}

describe('migrate rules and shadowed names', () => {
  for (const { rule, name, call } of SITES) {
    it(`[SHN-01] ${rule} reports without a fix when ${name} is shadowed`, () => {
      const code = fileOf(name, `export const sample = (start: number) => ${call};`);

      expect(migrated(rule, code)).toStrictEqual({ output: code, reported: true });
    });

    it(`[SHN-02] [regression] ${rule} writes the imported ${name} when it is visible`, () => {
      const code = fileOf(name, `export const sample = (other: number) => ${call};`);

      expect(migrated(rule, code).output).toMatch(/=> .*\bstart\b/);
    });
  }

  for (const { rule, name, body } of CALLBACKS) {
    it(`[SHN-03] ${rule} reports without a fix when a callback parameter shadows ${name}`, () => {
      const code = fileOf(name, body('start'));

      expect(migrated(rule, code)).toStrictEqual({ output: code, reported: true });
    });

    it(`[SHN-04] [regression] ${rule} writes the imported ${name} next to another parameter`, () => {
      const code = fileOf(name, body('other'));

      expect(migrated(rule, code).output).toMatch(/\bstart[(<]/);
    });
  }

  it('[SHN-05] [regression] a shadow in an operand that is copied unchanged keeps the fix', () => {
    const code = fileOf('map', 'export const sample = Effect.asVoid(build((start) => start));');
    const { output } = migrated('migrate-combinators', code);

    expect(output).toContain('start(build((start) => start)');
  });

  it('[SHN-06] a rewritten body that declares the name withholds the fix', () => {
    const code = fileOf(
      'op',
      'export const sample = Effect.gen(function* () { const start = yield* program; return start; });',
    );

    expect(migrated('migrate-gen', code)).toStrictEqual({ output: code, reported: true });
  });

  it('[SHN-07] a fix that ends inside a function whose parameter shadows the name is withheld', () => {
    const code = runtimeFileOf('start');

    expect(migrated('migrate-services', code)).toStrictEqual({ output: code, reported: true });
  });

  it('[SHN-08] [regression] a fix that ends inside a function with another parameter is written', () => {
    const { output } = migrated('migrate-services', runtimeFileOf('other'));

    expect(output).toContain('return start(');
  });

  for (const { title, rule, name, body } of REPLACED_USES) {
    it(`[SHN-09] ${rule} reports without a fix when ${title} and the name is shadowed`, () => {
      const code = fileOf(name, body);

      expect(migrated(rule, code)).toStrictEqual({ output: code, reported: true });
    });
  }

  it('[SHN-10] [regression] an argument with another name becomes an object key', () => {
    const code = fileOf(
      'provide',
      'export const sample = (other: Tag) => Effect.provideService(program, other, impl);',
    );

    expect(migrated('migrate-combinators', code).output).toContain(
      'start(program, { other: impl })',
    );
  });

  for (const { title, rule, name, body } of COMMENTED_USES) {
    it(`[SHN-11] ${rule} reports without a fix when ${title} also holds the shadowed name`, () => {
      const code = fileOf(name, body);

      expect(migrated(rule, code)).toStrictEqual({ output: code, reported: true });
    });
  }

  it('[SHN-12] a shadowed name with a letter outside ASCII withholds the fix', () => {
    const code = accented(
      fileOf('run', 'export const sample = (start: number) => Effect.runPromiseExit(program);'),
    );

    expect(migrated('migrate-run', code)).toStrictEqual({ output: code, reported: true });
  });

  it('[SHN-13] [regression] a visible name with a letter outside ASCII is written', () => {
    const code = accented(
      fileOf('run', 'export const sample = (other: number) => Effect.runPromiseExit(program);'),
    );

    expect(migrated('migrate-run', code).output).toContain('=> démarrer(program');
  });

  it('[SHN-14] a shadowed call after a spread withholds the fix', () => {
    const code = fileOf('causeOf', spreadBody('start'));

    expect(migrated('migrate-error-handling', code)).toStrictEqual({
      output: code,
      reported: true,
    });
  });

  it('[SHN-15] [regression] a visible call after a spread is written', () => {
    const code = fileOf('causeOf', spreadBody('other'));

    expect(migrated('migrate-error-handling', code).output).toContain('{ ...start(');
  });

  it('[SHN-16] identical callbacks in the operand and handler cannot share one copy', () => {
    const code = fileOf('causeOf', twinBody('start'));

    expect(migrated('migrate-error-handling', code)).toStrictEqual({
      output: code,
      reported: true,
    });
  });

  it('[SHN-17] quoted source cannot stand for an unchanged callback', () => {
    const code = fileOf('causeOf', QUOTED_BODY);

    expect(migrated('migrate-error-handling', code)).toStrictEqual({
      output: code,
      reported: true,
    });
  });

  it('[SHN-18] [regression] a rewritten handler callback with another parameter keeps the fix', () => {
    const code = fileOf('causeOf', twinBody('other'));

    expect(migrated('migrate-error-handling', code).output).toContain('(other) => report(start(');
  });

  it('[SHN-19] [regression] two identical callbacks that are both copied keep the fix', () => {
    const code = fileOf(
      'map',
      'export const sample = Effect.asVoid(build((start) => start, (start) => start));',
    );

    expect(migrated('migrate-combinators', code).output).toContain(
      'start(build((start) => start, (start) => start)',
    );
  });

  it('[SHN-20] [regression] a copied callback inside another copied callback keeps the fix', () => {
    const code = fileOf(
      'map',
      'export const sample = Effect.asVoid(build((start) => start, (start) => items.map((start) => start)));',
    );

    expect(migrated('migrate-combinators', code).output).toContain(
      'start(build((start) => start, (start) => items.map((start) => start))',
    );
  });

  for (const name of LONGER_NAMES) {
    it(`[SHN-21] a handler with the parameter ${name} is no copy of a handler with the shadowed name`, () => {
      const code = fileOf('op', handlersBody('start', name));

      expect(migrated('migrate-error-handling', code)).toStrictEqual({
        output: code,
        reported: true,
      });
    });
  }

  it('[SHN-22] [regression] a rewritten handler with another parameter keeps the fix beside a longer name', () => {
    const code = fileOf('op', handlersBody('other', 'restart'));

    expect(migrated('migrate-error-handling', code).output).toContain('other => start<');
  });

  it('[SHN-23] [regression] two identical callbacks without parentheses that are both copied keep the fix', () => {
    const code = fileOf(
      'map',
      'export const sample = Effect.asVoid(build(start => start, start => start));',
    );

    expect(migrated('migrate-combinators', code).output).toContain(
      'start(build(start => start, start => start)',
    );
  });

  it('[SHN-24] [regression] a copied method whose parameter shadows the name keeps the fix', () => {
    const code = fileOf(
      'map',
      'export const sample = Effect.asVoid(build({ read(start) { return start; } }));',
    );

    expect(migrated('migrate-combinators', code).output).toContain(
      'start(build({ read(start) { return start; } })',
    );
  });

  it('[SHN-25] [regression] a rewritten method whose parameter shadows the name withholds the fix', () => {
    const code = fileOf('causeOf', methodBody('start'));

    expect(migrated('migrate-error-handling', code)).toStrictEqual({
      output: code,
      reported: true,
    });
  });

  it('[SHN-26] [regression] a rewritten method with another parameter keeps the fix', () => {
    const code = fileOf('causeOf', methodBody('other'));

    expect(migrated('migrate-error-handling', code).output).toContain(
      'read(other) { report(start(',
    );
  });

  for (const end of INNER_ENDS) {
    it(`[SHN-27] [regression] a longer name whose end overlaps a shadowing function that ends in ${end} withholds the fix`, () => {
      const code = fileOf('causeOf', overlapBody('start', end));

      expect(migrated('migrate-error-handling', code)).toStrictEqual({
        output: code,
        reported: true,
      });
    });
  }

  it('[SHN-28] [regression] a rewritten function with another parameter keeps the fix after a longer name', () => {
    const code = fileOf('causeOf', overlapBody('other', 's'));

    expect(migrated('migrate-error-handling', code).output).toContain(
      'other => ready ? report(start(',
    );
  });

  for (const [first, second] of ESCAPED_NAMES) {
    it(`[SHN-29] a handler with the escaped parameter ${second} is no copy of a handler with ${first}`, () => {
      const code = fileOf('op', handlersBody(first, second));

      expect(migrated('migrate-error-handling', code)).toStrictEqual({
        output: code,
        reported: true,
      });
    });

    it(`[SHN-30] [regression] a rewritten handler with another parameter keeps the fix beside ${second}`, () => {
      const code = fileOf('op', handlersBody('other', second));

      expect(migrated('migrate-error-handling', code).output).toContain('other => start<');
    });
  }

  for (const returned of RETURN_TYPES) {
    it(`[SHN-31] a handler with the return type ${returned} is no copy of a handler with the shadowed name`, () => {
      const code = fileOf('op', handlersBody('start', `(other): ${returned}`));

      expect(migrated('migrate-error-handling', code)).toStrictEqual({
        output: code,
        reported: true,
      });
    });

    it(`[SHN-32] [regression] a rewritten handler with another parameter keeps the fix beside the return type ${returned}`, () => {
      const code = fileOf('op', handlersBody('other', `(other): ${returned}`));

      expect(migrated('migrate-error-handling', code).output).toContain('other => start<');
    });
  }
});

describe('migrate rules and shadowed names after a comment or typeof', () => {
  for (const comment of COMMENT_ENDS) {
    it(`[SHN-33] [regression] a shadowing handler below the line comment "${comment}" withholds the fix`, () => {
      const code = fileOf('op', handlersBody(commented(comment, 'start'), 'other'));

      expect(migrated('migrate-error-handling', code)).toStrictEqual({
        output: code,
        reported: true,
      });
    });
  }

  it('[SHN-34] [regression] a handler with another parameter below a line comment keeps the fix', () => {
    const code = fileOf('op', handlersBody(commented('The row is gone.', 'other'), 'restart'));

    expect(migrated('migrate-error-handling', code).output).toContain('other => start<');
  });

  for (const operand of TYPEOF_OPERANDS) {
    it(`[SHN-35] [regression] a rewritten operand of typeof withholds the fix: ${operand}`, () => {
      const code = fileOf('causeOf', typeofBody(operand));

      expect(migrated('migrate-error-handling', code)).toStrictEqual({
        output: code,
        reported: true,
      });
    });
  }

  it('[SHN-36] [regression] a rewritten operand of typeof with another parameter keeps the fix', () => {
    const code = fileOf('causeOf', typeofBody('function (other) { report(Cause.squash(cause)); }'));

    expect(migrated('migrate-error-handling', code).output).toContain('(other) { report(start(');
  });
});

const BUILDER_ROWS = [...TYPE_ROWS, ...BINDING_ROWS, ...CLASS_ROWS];

const defaultBody = (param: string, local: string): string =>
  `export function sample(${param}exit = Effect.runPromiseExit(program)) { ${local}return exit; }`;

const typeNameFile = (local: string): string =>
  lines(
    "import { Effect } from 'effect';",
    "import type { ErrorOf } from '@better-effect/core';",
    `export function sample() { ${local}return Effect.gen(function* () { return yield* program; }); }`,
    '',
  );

describe('migrate rules and names that do not hide the import', () => {
  for (const { title, code, output } of BUILDER_ROWS) {
    it(`[SHN-37] migrate-gen writes the imported builder beside ${title}`, () => {
      expect(migrated('migrate-gen', code)).toStrictEqual({ output, reported: false });
    });
  }

  it('[SHN-39] a const of the function body does not hide the name from a parameter default', () => {
    const code = fileOf('run', defaultBody('', 'const start = 1; '));

    expect(migrated('migrate-run', code).output).toContain('(exit = start(program');
  });

  it('[SHN-40] [regression] a parameter hides the name from a later default', () => {
    const code = fileOf('run', defaultBody('start: number, ', ''));

    expect(migrated('migrate-run', code)).toStrictEqual({ output: code, reported: true });
  });

  it('[SHN-41] [regression] a local type withholds a fix that writes the imported type', () => {
    const code = typeNameFile('type ErrorOf = string; ');

    expect(migrated('migrate-gen', code)).toStrictEqual({ output: code, reported: true });
  });

  it('[SHN-42] [regression] a fix writes the imported type when no local type hides it', () => {
    expect(migrated('migrate-gen', typeNameFile('')).output).toContain('ErrorOf<typeof program>');
  });

  it('[SHN-43] [regression] a generator that reads its own name keeps its text', () => {
    const code = fileOf(
      'op',
      "export const sample = Effect.fn('sample')(function* start() { log(start); return yield* program; });",
    );

    expect(migrated('migrate-gen', code)).toStrictEqual({ output: code, reported: true });
  });
});

const registered = rules['migrate-gen'];
assert(registered !== undefined, 'the registry has no migrate-gen rule');

runRuleCases(
  'migrate-gen',
  registered,
  {
    valid: [],
    invalid: BUILDER_ROWS.map((row) => rewrittenRow('[migrate-gen][SHN-38]', row)),
  },
  { hosts: ['eslint', 'oxlint'] },
);

interface OwnBinding {
  readonly rule: string;
  readonly name: string;
  readonly hidden: string;
  readonly body: string;
  readonly written: string;
  readonly filename?: string;
}

const OWN_BINDINGS: readonly OwnBinding[] = [
  {
    rule: 'migrate-services',
    name: 'provide',
    hidden: 'use',
    body: lines(
      'const runtime = ManagedRuntime.make(layer);',
      'export const sample = () => runtime.runPromise(program);',
    ),
    written: 'supply(program, await use(runtime))',
  },
  {
    rule: 'migrate-run',
    name: 'provide',
    hidden: 'use',
    body: 'export const sample = () => run(program, { store: () => impl });',
    written: 'supply(program, await use(',
  },
  {
    rule: 'migrate-error-handling',
    name: 'causeOf',
    hidden: 'use',
    body: 'export const sample = Effect.catchCause(program, (cause) => { report(Cause.squash(cause)); return Effect.succeed(1); });',
    written: 'report(supply(',
  },
  {
    rule: 'migrate-combinators',
    name: 'op',
    hidden: 'e',
    body: 'export const sample = Effect.orDie(program);',
    written: '(e) => supply(',
  },
  {
    rule: 'migrate-run',
    name: 'run',
    hidden: 'result',
    body: lines(
      'export async function sample(id: string) {',
      '  return Effect.runPromise(Effect.match(load(id), { onSuccess: render, onFailure: renderError }));',
      '}',
    ),
    written: 'const result = await supply(load(id)',
  },
  {
    rule: 'migrate-resources',
    name: 'resource',
    hidden: 'finalizer',
    body: lines(
      'export const sample = op()(async ({ use }) => {',
      '  await use(Effect.addFinalizer(() => Effect.sync(() => audit())));',
      '  return await use(query());',
      '});',
    ),
    written: 'await using finalizer = await use(supply(',
  },
  {
    rule: 'migrate-run',
    name: 'unwrap',
    hidden: 'r',
    body: 'export const sample = await Effect.runPromise(Effect.flip(program));',
    written: ': supply(r)',
    filename: 'src/sample.test.ts',
  },
];

interface CopiedBinding {
  readonly title: string;
  readonly rule: string;
  readonly imported: string;
  readonly body: string;
  readonly written: string;
}

const COPIED_BINDINGS: readonly CopiedBinding[] = [
  {
    title: 'a copied callback that binds the name itself',
    rule: 'migrate-combinators',
    imported: 'map as use',
    body: 'export const sample = Effect.asVoid(build(({ use }) => use(1)));',
    written: 'use(build(({ use }) => use(1))',
  },
  {
    title: 'a copied callback that declares the name with const',
    rule: 'migrate-combinators',
    imported: 'map as start',
    body: 'export const sample = Effect.asVoid(build(() => { const start = 1; return start; }));',
    written: 'start(build(() => { const start = 1; return start; })',
  },
  {
    title: 'a copied callback that declares the name with using',
    rule: 'migrate-combinators',
    imported: 'map as start',
    body: 'export const sample = Effect.asVoid(build(() => { using start = open(); return start; }));',
    written: 'start(build(() => { using start = open(); return start; })',
  },
  {
    title: 'a copied callback with an imported parameter type',
    rule: 'migrate-combinators',
    imported: 'map, type Op',
    body: 'export const sample = Effect.asVoid(build((query: Op<number>) => query));',
    written: 'map(build((query: Op<number>) => query)',
  },
  {
    title: 'a copied callback with an imported default value',
    rule: 'migrate-combinators',
    imported: 'map',
    body: 'export const sample = Effect.asVoid(build((each = map) => each));',
    written: 'map(build((each = map) => each)',
  },
  {
    title: 'a generator with an imported parameter type',
    rule: 'migrate-gen',
    imported: 'op, type Op',
    body: 'export const sample = Effect.fn(function* (query: Op<number>) { return yield* query; });',
    written: '(query: Op<number>) => op',
  },
  {
    title: 'a generator with a trailing comma after an imported parameter type',
    rule: 'migrate-gen',
    imported: 'op, type Op',
    body: 'export const sample = Effect.fn(function* (query: Op<number>,) { return yield* query; });',
    written: '(query: Op<number>) => op',
  },
];

const importingFileOf = (imported: string, body: string): string =>
  lines(
    "import { Cause, Effect, ManagedRuntime } from 'effect';",
    `import { ${imported} } from '@better-effect/core';`,
    body,
    '',
  );

describe('migrate rules and names that the fix binds itself', () => {
  for (const { rule, name, hidden, body, written, filename } of OWN_BINDINGS) {
    it(`[SHN-3776-1] ${rule} reports without a fix when its own ${hidden} hides ${name}`, () => {
      const code = importingFileOf(`${name} as ${hidden}`, body);

      expect(migrated(rule, code, filename)).toStrictEqual({ output: code, reported: true });
    });

    it(`[SHN-3776-2] [regression] ${rule} writes ${name} under an alias that it does not bind`, () => {
      const code = importingFileOf(`${name} as supply`, body);

      expect(migrated(rule, code, filename).output).toContain(written);
    });
  }

  for (const { title, rule, imported, body, written } of COPIED_BINDINGS) {
    it(`[SHN-3776-3] [regression] ${title} keeps the fix`, () => {
      const code = importingFileOf(imported, body);

      expect(migrated(rule, code).output).toContain(written);
    });
  }
});
