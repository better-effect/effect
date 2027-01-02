import { afterEach, describe, expect, it } from '@rstest/core';
import { publicMembers } from '../lint-api-members.ts';
import { publicEntryExports } from '../lint-api-symbols.ts';
import { apiOk } from './support/lint-api-entries.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from './support/lint-api-sources.ts';

const CHECK_TIMEOUT_MS = 60_000;

const membersOf = (rows: readonly string[], exportName: string): readonly string[] => {
  const api = apiOk(createFixtureRoot({ demo: `${rows.join('\n')}\n` }), SOURCES);
  const named = publicEntryExports(api.program, api.entries).filter(
    ({ exported }) => exported.name === exportName,
  );
  expect(named).toHaveLength(1);
  return named
    .flatMap(({ exported }) => publicMembers(api, exported))
    .map(({ member }) => member)
    .toSorted();
};

const NAMESPACES: readonly string[] = [
  'export declare function fn(): void;',
  'export declare namespace fn { function nsSync(): number }',
  'export declare namespace Ns {',
  '  function inNsSync(): number;',
  '  const inner: { deepSync(): number };',
  '}',
];

describe('lint-api-members', () => {
  afterEach(removeFixtureRoots);

  it(
    '[LM-01] a class that is exported as a type only lists no static member (invalid)',
    () => {
      const rows = [
        'declare class Hidden { static hiddenSync(): number }',
        'export type { Hidden };',
      ];
      expect(membersOf(rows, 'Hidden')).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LM-02] a const that can be undefined lists the members of its other type (invalid)',
    () => {
      const rows = ['export declare const maybe: { readonly runSync: () => number } | undefined;'];
      expect(membersOf(rows, 'maybe')).toStrictEqual(['runSync']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LM-03] [regression] a function with a namespace and a plain namespace list what they hold (valid)',
    () => {
      expect(membersOf(NAMESPACES, 'fn')).toStrictEqual(['nsSync']);
      expect(membersOf(NAMESPACES, 'Ns')).toStrictEqual(['inNsSync', 'inner']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LM-05] [regression] private, protected and # members and members of the default library are not listed (valid)',
    () => {
      const rows = [
        'export declare class Vault {',
        '  private hiddenSync(): number;',
        '  protected guardedSync(): number;',
        '  #secret: number;',
        '  openSync(): number;',
        '}',
        'export interface Broken extends Error { readonly code: string }',
      ];
      expect(membersOf(rows, 'Vault')).toStrictEqual(['openSync']);
      expect(membersOf(rows, 'Broken')).toStrictEqual(['code']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LM-06] a class with a namespace lists the members of both (invalid)',
    () => {
      const rows = [
        'export declare class Box { static make(): Box; openAll(): void }',
        'export declare namespace Box { function nsSync(): number }',
      ];
      expect(membersOf(rows, 'Box')).toStrictEqual(['make', 'nsSync', 'openAll']);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[LM-07] [regression] a class with a namespace that is exported as a type only lists no namespace member (edge)',
    () => {
      const rows = [
        'declare class Box { openAll(): void }',
        'declare namespace Box { function nsSync(): number }',
        'export type { Box };',
      ];
      expect(membersOf(rows, 'Box')).toStrictEqual(['openAll']);
    },
    CHECK_TIMEOUT_MS,
  );
});
