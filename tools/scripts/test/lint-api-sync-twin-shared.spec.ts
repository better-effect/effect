import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import { publicCallables, syncTwinNaming } from '@better-effect/tools-lint-api';
import type { PublicApi } from '@better-effect/tools-lint-api';
import { apiOk } from './support/lint-api-entries.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from './support/lint-api-sources.ts';

const CHECK_TIMEOUT_MS = 60_000;
const RULE_FILE = path.resolve(
  import.meta.dirname,
  '../../../packages/tools/lint-api/src/lint-api/sync-twin-naming.ts',
);
const PRIVATE_WALK: readonly string[] = ['exportsOf', 'isPublicMember', 'memberTypes'];

const ruleStatements = (): readonly ts.Statement[] =>
  ts.createSourceFile(RULE_FILE, readFileSync(RULE_FILE, 'utf8'), ts.ScriptTarget.Latest, true)
    .statements;

const functionNames = (): readonly string[] =>
  ruleStatements()
    .filter((statement) => ts.isFunctionDeclaration(statement))
    .map((declared) => declared.name?.text ?? '');

const importedNames = (from: string): readonly string[] =>
  ruleStatements()
    .filter((statement) => ts.isImportDeclaration(statement))
    .filter(
      ({ moduleSpecifier }) => ts.isStringLiteral(moduleSpecifier) && moduleSpecifier.text === from,
    )
    .flatMap(({ importClause }) => {
      const bindings = importClause?.namedBindings;
      return bindings !== undefined && ts.isNamedImports(bindings) ? [...bindings.elements] : [];
    })
    .map((element) => (element.propertyName ?? element.name).text);

const apiOf = (...rows: readonly string[]): PublicApi =>
  apiOk(createFixtureRoot({ demo: `${rows.join('\n')}\n` }), SOURCES);

const callableNames = (...rows: readonly string[]): readonly string[] =>
  publicCallables(apiOf(...rows))
    .map(({ name }) => name)
    .toSorted();

const findingNames = (...rows: readonly string[]): readonly string[] =>
  syncTwinNaming
    .check(apiOf(...rows))
    .map(({ name }) => name)
    .toSorted();

describe('lint:api/sync-twin-naming over the shared member walk', () => {
  afterEach(removeFixtureRoots);

  it('[SW-01] the rule has no member walk of its own and imports the shared one (invalid)', () => {
    const declared = functionNames();
    expect(PRIVATE_WALK.filter((name) => declared.includes(name))).toStrictEqual([]);
    expect(importedNames('../lint-api-members.ts')).toEqual(
      expect.arrayContaining(['publicMembers', 'isOwnDeclaration', 'isPublicDeclaration']),
    );
    expect(importedNames('../lint-api-symbols.ts')).toContain('publicEntryExports');
  });

  it(
    '[SW-02] [regression] a callable of a const that can be undefined is listed (valid)',
    () => {
      expect(
        callableNames(
          'export declare const maybe: { readonly runSync: () => number } | undefined;',
        ),
      ).toStrictEqual(['maybe.runSync']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SW-03] the callables of a namespace and of a function with a namespace are listed (invalid)',
    () => {
      expect(
        callableNames(
          'export declare function fn(): void;',
          'export declare namespace fn { function nsSync(): number }',
          'export declare namespace Ns {',
          '  function inNsSync(): number;',
          '  const inner: { deepSync(): number };',
          '}',
        ),
      ).toStrictEqual(['Ns.inNsSync', 'Ns.inner.deepSync', 'fn', 'fn.nsSync']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SW-04] [regression] a class that is exported as a type only gives no static callable (valid)',
    () => {
      expect(
        callableNames(
          'declare class Hidden { static hiddenSync(): number }',
          'export type { Hidden };',
        ),
      ).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SW-05] [regression] an enum gives no callable for its members (valid)',
    () => {
      expect(callableNames('export enum Color { Red }')).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SW-06] [regression] an enum member with the Sync ending gives no callable and no finding (valid)',
    () => {
      const row = 'export declare enum Color { Red, BlueSync }';
      expect(callableNames(row)).toStrictEqual([]);
      expect(findingNames(row)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[SW-07] the callables of a class with a namespace are listed and checked (invalid)',
    () => {
      const rows = [
        'export declare class Box { openAll(): void }',
        'export declare namespace Box { function nsSync(): number }',
      ];
      expect(callableNames(...rows)).toStrictEqual(['Box.nsSync', 'Box.openAll']);
      expect(findingNames(...rows)).toStrictEqual(['Box.nsSync']);
    },
    CHECK_TIMEOUT_MS,
  );
});
