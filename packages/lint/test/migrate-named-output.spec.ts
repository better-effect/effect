import { describe, expect, it } from '@rstest/core';
import { Linter } from 'eslint';
import ts from 'typescript';
import tseslint from 'typescript-eslint';
import plugin from '../src/lint.plugin.ts';
import { rules } from '../src/rules/index.ts';
import { rulesOf } from './harness.ts';
import { isExportDeclaration } from './support/airlocks/source-file.ts';

interface Fixture {
  readonly rule: string;
  readonly mark: '' | ' [regression]';
  readonly code: string;
}

const FILENAME = 'src/sample.ts';
const GUARD = ' [regression]';

const lines = (...rows: string[]): string => rows.join('\n');

const EFFECT = "import * as Effect from 'effect/Effect';";
const FX = "import * as Fx from 'effect/Effect';";

const FIXTURES: readonly Fixture[] = [
  {
    rule: 'migrate-cache',
    mark: GUARD,
    code: lines("import * as Cache from 'effect/Cache';", "Cache.get(cache, 'active');"),
  },
  {
    rule: 'migrate-cli',
    mark: '',
    code: lines(
      "import * as Cli from 'effect/cli';",
      "const app = Cli.Command.make('app', { verbose: Cli.Flag.Boolean('verbose') }, ({ verbose }) => { start(verbose); });",
    ),
  },
  { rule: 'migrate-combinators', mark: GUARD, code: lines(EFFECT, 'run(Effect.succeed(1));') },
  {
    rule: 'migrate-concurrency',
    mark: GUARD,
    code: lines(EFFECT, 'const any = 1;', 'Effect.race(a, b);'),
  },
  { rule: 'migrate-error-handling', mark: GUARD, code: lines(FX, 'Fx.mapError(x, f);') },
  {
    rule: 'migrate-gen',
    mark: GUARD,
    code: lines(
      EFFECT,
      "import { op } from '@better-effect/core';",
      "export const a = op('a')(async ({ use }) => 1);",
    ),
  },
  { rule: 'migrate-imports', mark: '', code: lines(EFFECT, 'export const R = z.object({});') },
  {
    rule: 'migrate-logging',
    mark: GUARD,
    code: lines(EFFECT, "const note = Effect.log('hello');"),
  },
  {
    rule: 'migrate-option',
    mark: '',
    code: lines("import { Option } from 'effect';", 'declare const a: Option.Option<string>;'),
  },
  { rule: 'migrate-pipe', mark: GUARD, code: lines(EFFECT, 'x.pipe(Effect.map(f));') },
  {
    rule: 'migrate-promise-interop',
    mark: GUARD,
    code: lines(EFFECT, 'Effect.promise(() => send(r));'),
  },
  { rule: 'migrate-resources', mark: GUARD, code: lines(EFFECT, 'Effect.ensuring(x, cleanup);') },
  {
    rule: 'migrate-run',
    mark: GUARD,
    code: lines(EFFECT, 'export const r = Effect.runPromise(p);'),
  },
  {
    rule: 'migrate-schedule',
    mark: GUARD,
    code: lines(
      EFFECT,
      "import * as Schedule from 'effect/Schedule';",
      'Effect.retry(x, { times });',
    ),
  },
  {
    rule: 'migrate-schema',
    mark: GUARD,
    code: lines("import * as S from 'effect/Schema';", 'const Name = S.String;'),
  },
  {
    rule: 'migrate-services',
    mark: GUARD,
    code: lines(
      "import * as Layer from 'effect/Layer';",
      'export const start = <E>(layer: Layer.Layer<Services, E>) => build(layer);',
    ),
  },
  {
    rule: 'migrate-tagged-error',
    mark: GUARD,
    code: lines("import * as Data from 'effect/Data';", 'class Plain extends Data.Error {}'),
  },
  { rule: 'migrate-time', mark: GUARD, code: lines(EFFECT, "Effect.sleep('1 second');") },
];

const MIGRATE_RULES: readonly string[] = Object.keys(rules).filter((name) =>
  name.startsWith('migrate-'),
);

const pluginRules = rulesOf(plugin);

function fixed(names: readonly string[], code: string): string {
  const config: Linter.Config[] = [
    {
      files: ['**/*.ts'],
      languageOptions: { parser: tseslint.parser },
      plugins: { be: { rules: pluginRules } },
      rules: Object.fromEntries(names.map((name) => [`be/${name}`, 'error' as const])),
    },
  ];
  return new Linter().verifyAndFix(code, config, FILENAME).output;
}

function isWildcard(statement: ts.Statement): boolean {
  if (ts.isImportDeclaration(statement)) {
    const bindings = statement.importClause?.namedBindings;
    return bindings !== undefined && ts.isNamespaceImport(bindings);
  }
  return (
    isExportDeclaration(statement) &&
    (statement.exportClause === undefined || ts.isNamespaceExport(statement.exportClause))
  );
}

function wildcardDeclarations(text: string): readonly string[] {
  const source = ts.createSourceFile(FILENAME, text, ts.ScriptTarget.Latest, true);
  return source.statements.filter(isWildcard).map((statement) => statement.getText(source));
}

function addedWildcards(input: string, output: string): readonly string[] {
  const remaining = [...wildcardDeclarations(input)];
  return wildcardDeclarations(output).filter((declaration) => {
    const index = remaining.indexOf(declaration);
    if (index === -1) return true;
    remaining.splice(index, 1);
    return false;
  });
}

describe('migrate output writes named imports only', () => {
  it('[MN-01] [regression] every migrate rule has a fixture', () => {
    expect(FIXTURES.map((fixture) => fixture.rule).toSorted()).toStrictEqual(
      MIGRATE_RULES.toSorted(),
    );
  });

  it('[MN-02] [regression] every wildcard form counts and a named import does not', () => {
    const wildcards = [
      "import * as a from 'a';",
      "import type * as b from 'b';",
      "export * from 'c';",
      "export type * from 'd';",
      "export * as e from 'e';",
    ];

    expect(addedWildcards('', lines(...wildcards, "import { f } from 'f';"))).toStrictEqual(
      wildcards,
    );
    expect(addedWildcards(lines(...wildcards), lines(...wildcards))).toStrictEqual([]);
  });

  it('[MN-02] [regression] a wildcard declaration that spans lines counts, and each output declaration needs its own input declaration', () => {
    const spanning = lines('import *', "  as g from 'g';");
    const twice = lines("export * from 'c';", "export * from 'c';");

    expect(addedWildcards('', spanning)).toStrictEqual([spanning]);
    expect(addedWildcards(spanning, spanning)).toStrictEqual([]);
    expect(addedWildcards("import * as g from 'g';", spanning)).toStrictEqual([spanning]);
    expect(addedWildcards("export * from 'c';", twice)).toStrictEqual(["export * from 'c';"]);
    expect(addedWildcards(twice, twice)).toStrictEqual([]);
  });

  it('[MN-02] [regression] a wildcard declaration with another module specifier is a new one, spaces inside the specifier included', () => {
    const input = 'import * as ns from "one  two";';
    const output = 'import * as ns from "one two";';

    expect(addedWildcards(input, output)).toStrictEqual([output]);
    expect(addedWildcards(input, input)).toStrictEqual([]);
  });

  for (const { rule, mark, code } of FIXTURES) {
    it(`[MN-03]${mark} ${rule} output has no wildcard import or export that the input lacked`, () => {
      const output = fixed([rule], code);

      expect(output).not.toBe(code);
      expect(addedWildcards(code, output)).toStrictEqual([]);
    });
  }

  it('[MN-04] all migrate rules together add no wildcard line to the input', () => {
    const code = lines(
      "import * as Effect from 'effect';",
      FX,
      "import * as Schema from 'effect/Schema';",
      'export const a = (x) => Fx.mapError(x, f);',
      'export const b = (p) => Fx.runPromise(p);',
      'export const R = Schema.Struct({ id: Schema.String });',
      'export const S = z.object({});',
    );

    const output = fixed(MIGRATE_RULES, code);

    expect(output).toContain('export const R = z.object({ id: z.string() });');
    expect(addedWildcards(code, output)).toStrictEqual([]);
  });

  it("[MN-05] an unbound z ends as import { z } from 'zod/mini' after the other imports", () => {
    const use =
      "export const load = op<{ errors: ParseError }>('load')(async ({ use }) => await use(decode(z.string())(input)));";

    expect(fixed(['migrate-imports'], use)).toBe(
      lines(
        "import { op } from '@better-effect/core';",
        "import type { ParseError } from '@better-effect/schema';",
        "import { decode } from '@better-effect/schema';",
        "import { z } from 'zod/mini';",
        use,
      ),
    );
  });

  for (const binding of ["import { z } from 'zod/mini';", "import * as z from 'zod/mini';"]) {
    it(`[MN-06] [regression] a file with ${binding} gets no second import`, () => {
      const code = lines(binding, 'export const R = z.object({});');

      expect(fixed(['migrate-imports'], code)).toBe(code);
    });
  }

  it('[MN-07] [regression] a namespace import of effect/Effect becomes named imports with bare uses', () => {
    const code = lines(
      FX,
      'export const a = (x) => Fx.mapError(x, f);',
      'export const b = (p) => Fx.runPromise(p);',
    );

    expect(fixed(MIGRATE_RULES, code)).toBe(
      lines(
        "import { mapError, run, unwrap } from '@better-effect/core';",
        'export const a = (x) => mapError(x, f);',
        'export const b = (p) => run(p, {}).then(unwrap);',
      ),
    );
  });

  it('[MN-08] [regression] a name the file declares is imported under an alias, never as a namespace', () => {
    const code = lines(FX, 'const run = 1;', 'export const a = (p) => Fx.runPromise(p);');

    expect(fixed(MIGRATE_RULES, code)).toBe(
      lines(
        "import { run as runOp, unwrap } from '@better-effect/core';",
        'const run = 1;',
        'export const a = (p) => runOp(p, {}).then(unwrap);',
      ),
    );
  });

  it('[MN-09] [regression] a file that does not parse is left as it was', () => {
    const code = lines(FX, 'export const = z.object(');

    expect(fixed(MIGRATE_RULES, code)).toBe(code);
  });
});
