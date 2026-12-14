import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import ts from 'typescript';
import type { SourceFile, TypeChecker, VariableDeclaration } from 'typescript';
import { ALL_ROWS } from '../../src/catalogue/generated.ts';
import { buildPresets } from '../../src/presets.ts';
import { rules } from '../../src/rules/index.ts';
import { findConflictingDepNames } from '../../src/rules/no-conflicting-dep-names/conflicts.ts';
import type { DepDeclaration } from '../../src/rules/no-conflicting-dep-names/conflicts.ts';
import { coreProgram } from '../support/core-program.ts';

const RULE_ID = 'no-conflicting-dep-names';
const PLUGIN_ID = `@better-effect/${RULE_ID}`;

const SOURCE = [
  "import { op } from '@better-effect/core';",
  'interface Db { query(sql: string): number }',
  'type DbAlias = Db;',
  'declare const dbQuery: { query(sql: string): number };',
  'declare const dbAlias: DbAlias;',
  'declare const dbFind: { find(id: string): string };',
  'declare const cacheGet: { get(key: string): string };',
  'declare const dbQueryAgain: { query(sql: string): number };',
].join('\n');

interface Fixture {
  readonly checker: TypeChecker;
  readonly file: SourceFile;
}

const fixtureOf = (): Fixture => {
  const { program, file } = coreProgram(SOURCE);
  return { checker: program.getTypeChecker(), file };
};

const variableNode = (file: SourceFile, variable: string): VariableDeclaration => {
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (declaration.name.getText(file) === variable) return declaration;
    }
  }
  return panic(new Error(`no variable named ${variable}`));
};

const declaration = (
  fixture: Fixture,
  variable: string,
  name: string,
  packageDir: string,
  path: string,
): DepDeclaration => {
  const node = variableNode(fixture.file, variable);
  const type = fixture.checker.getTypeAtLocation(node.name);
  return {
    packageDir,
    name,
    type,
    text: fixture.checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation),
    file: path,
    line: fixture.file.getLineAndCharacterOfPosition(node.getStart(fixture.file)).line + 1,
  };
};

const row = ALL_ROWS.find((candidate) => candidate.id === RULE_ID);

const fill = (template: string, values: Readonly<Record<string, string>>): string =>
  template.replaceAll(/\{\{(\w+)\}\}/g, (whole, key: string) => values[key] ?? whole);

describe('[no-conflicting-dep-names][DL-426] the rule is an L3 catalogue row', () => {
  it('[NCD-01] the row is built, L3, error, with no preset and no host', () => {
    expect(row).toStrictEqual(
      expect.objectContaining({
        id: RULE_ID,
        engine: 'L3',
        status: 'built',
        severity: 'error',
        needs: 'types',
        fix: 'none',
        presets: [],
        host: [],
        internal: [],
        renamedFrom: 'consistent-dep-names',
      }),
    );
  });

  it('[NCD-02] the message id conflictingDepName names the dep and the places, with one fix action', () => {
    const message = row?.messages['conflictingDepName'];
    expect(message?.what).toContain('{{name}}');
    expect(message?.what).toContain('{{places}}');
    expect(message?.fix).toContain('`deps`');
    expect(message?.fix).not.toMatch(/\bor\b/);
  });

  it('[NCD-03][regression] no registered rule and no built preset holds the rule id', () => {
    expect(Object.keys(rules)).not.toContain(PLUGIN_ID);
    for (const preset of Object.values(buildPresets(ALL_ROWS))) {
      expect(Object.keys(preset)).not.toContain(PLUGIN_ID);
    }
  });
});

describe('[no-conflicting-dep-names][DL-427] findConflictingDepNames compares dep types in one package', () => {
  it('[NCD-04] two types in one package give one conflict with both places and the row text', () => {
    const fixture = fixtureOf();
    const found = findConflictingDepNames(fixture.checker, [
      declaration(fixture, 'dbQuery', 'db', 'packages/app', 'packages/app/src/a.ts'),
      declaration(fixture, 'dbFind', 'db', 'packages/app', 'packages/app/src/b.ts'),
    ]);
    expect(found).toHaveLength(1);
    const [conflict] = found;
    const message = row?.messages['conflictingDepName'];
    const places = [
      '`{ query(sql: string): number; }` at packages/app/src/a.ts:4',
      '`{ find(id: string): string; }` at packages/app/src/b.ts:6',
    ].join(', ');
    expect(conflict?.name).toBe('db');
    expect(conflict?.file).toBe('packages/app/src/a.ts');
    expect(conflict?.line).toBe(4);
    expect(conflict?.message).toBe(
      `${fill(message?.what ?? '', { name: 'db', places })}. Fix: ${message?.fix ?? ''}`,
    );
  });

  it('[NCD-05] one type in every op, also an alias of the same type, gives nothing', () => {
    const fixture = fixtureOf();
    const found = findConflictingDepNames(fixture.checker, [
      declaration(fixture, 'dbQuery', 'db', 'packages/app', 'packages/app/src/a.ts'),
      declaration(fixture, 'dbAlias', 'db', 'packages/app', 'packages/app/src/b.ts'),
      declaration(fixture, 'dbQueryAgain', 'db', 'packages/app', 'packages/app/src/c.ts'),
    ]);
    expect(found).toStrictEqual([]);
  });

  it('[NCD-06] different dep names give nothing, even with different types', () => {
    const fixture = fixtureOf();
    const found = findConflictingDepNames(fixture.checker, [
      declaration(fixture, 'dbQuery', 'db', 'packages/app', 'packages/app/src/a.ts'),
      declaration(fixture, 'cacheGet', 'cache', 'packages/app', 'packages/app/src/b.ts'),
    ]);
    expect(found).toStrictEqual([]);
  });

  it('[NCD-07] the same dep name with two types in two packages gives nothing, and one package names only its own places', () => {
    const fixture = fixtureOf();
    const crossPackage = findConflictingDepNames(fixture.checker, [
      declaration(fixture, 'dbQuery', 'db', 'packages/app', 'packages/app/src/a.ts'),
      declaration(fixture, 'dbFind', 'db', 'packages/other', 'packages/other/src/b.ts'),
    ]);
    expect(crossPackage).toStrictEqual([]);
    const insidePackage = findConflictingDepNames(fixture.checker, [
      declaration(fixture, 'dbQuery', 'db', 'packages/app', 'packages/app/src/a.ts'),
      declaration(fixture, 'dbFind', 'db', 'packages/app', 'packages/app/src/b.ts'),
      declaration(fixture, 'cacheGet', 'db', 'packages/other', 'packages/other/src/c.ts'),
    ]);
    const [conflict] = insidePackage;
    expect(insidePackage).toHaveLength(1);
    const message = row?.messages['conflictingDepName'];
    const places = [
      '`{ query(sql: string): number; }` at packages/app/src/a.ts:4',
      '`{ find(id: string): string; }` at packages/app/src/b.ts:6',
    ].join(', ');
    expect(conflict?.message).toBe(
      `${fill(message?.what ?? '', { name: 'db', places })}. Fix: ${message?.fix ?? ''}`,
    );
    expect(conflict?.message).not.toContain('packages/other/src/c.ts');
  });

  it('[NCD-08] three places with two types give one conflict, with places sorted by file and line', () => {
    const fixture = fixtureOf();
    const found = findConflictingDepNames(fixture.checker, [
      declaration(fixture, 'dbFind', 'db', 'packages/app', 'packages/app/src/c.ts'),
      declaration(fixture, 'dbQueryAgain', 'db', 'packages/app', 'packages/app/src/b.ts'),
      declaration(fixture, 'dbQuery', 'db', 'packages/app', 'packages/app/src/a.ts'),
    ]);
    expect(found).toHaveLength(1);
    const [conflict] = found;
    expect(conflict?.file).toBe('packages/app/src/a.ts');
    const message = conflict?.message ?? '';
    expect(message.indexOf('packages/app/src/a.ts')).toBeLessThan(
      message.indexOf('packages/app/src/b.ts'),
    );
    expect(message.indexOf('packages/app/src/b.ts')).toBeLessThan(
      message.indexOf('packages/app/src/c.ts'),
    );
  });

  it('[NCD-09] a dep name or a type text with $&, $1 or {{places}} appears once, as written', () => {
    const fixture = fixtureOf();
    const found = findConflictingDepNames(fixture.checker, [
      {
        ...declaration(fixture, 'dbQuery', 'x', 'packages/app', 'packages/app/src/a.ts'),
        name: 'a$&{{places}}b',
        text: '$1',
      },
      {
        ...declaration(fixture, 'dbFind', 'x', 'packages/app', 'packages/app/src/b.ts'),
        name: 'a$&{{places}}b',
        text: '{{name}}',
      },
    ]);
    const [conflict] = found;
    const message = conflict?.message ?? '';
    expect(message.split('a$&{{places}}b')).toHaveLength(2);
    expect(message.split('$1')).toHaveLength(2);
    expect(message.split('{{name}}')).toHaveLength(2);
  });

  it('[NCD-10] no declarations give an empty list', () => {
    const fixture = fixtureOf();
    expect(findConflictingDepNames(fixture.checker, [])).toStrictEqual([]);
  });
});
