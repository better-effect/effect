import { ok } from 'node:assert/strict';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { API_RULES } from '../lint-api-model.ts';
import { formatFinding } from '../lint-api.ts';
import type { ApiFinding } from '../lint-api-types.ts';
import { factoryNaming } from '../lint-api/factory-naming.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from './support/lint-api-sources.ts';
import { reportOk } from './support/lint-api-entries.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const CHECK_TIMEOUT_MS = 60_000;
const DEMO_FILE = 'packages/demo/src/index.ts';
const PREFIX_TEXT =
  'starts with "create": a function that makes a handle is named for the handle, with no prefix:';
const CITATION = '(DL-58 C1, PC-118)';
const DROP_PREFIX = `${PREFIX_TEXT} drop "create" and name the thing it makes ${CITATION}`;

const demoRoot = (...rows: readonly string[]): string =>
  createFixtureRoot({ demo: `${rows.join('\n')}\n` });

const findingsOf = (root: string): readonly ApiFinding[] =>
  reportOk(root, [factoryNaming], SOURCES).findings;

const brief = (findings: readonly ApiFinding[]) =>
  findings.map(({ rule, file, line, name }) => ({ rule, file, line, name }));

const expected = (line: number, name: string) => ({
  rule: 'factory-naming',
  file: DEMO_FILE,
  line,
  name,
});

const fixed = (name: string): string => `${PREFIX_TEXT} write "${name}" ${CITATION}`;

const fn = (name: string): string => `export function ${name}(): number { return 1; }`;

function only<T>(list: readonly T[]): T {
  const [first] = list;
  expect(list).toHaveLength(1);
  ok(first !== undefined);
  return first;
}

describe('lint-api/factory-naming', () => {
  afterEach(removeFixtureRoots);

  it(
    '[FN-01] a create prefix is reported with the bare noun as the fix (invalid)',
    () => {
      const findings = findingsOf(demoRoot(fn('createChannel')));
      expect(brief(findings)).toStrictEqual([expected(1, 'createChannel')]);
      expect(only(findings).message).toBe(fixed('channel'));
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[FN-02] bare nouns are accepted (valid)',
    () => {
      const root = demoRoot(fn('channel'), fn('semaphore'), fn('airlock'), fn('memo'));
      expect(brief(findingsOf(root))).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[FN-03] a bare create, a digit and an initialism are reported with no fix (invalid)',
    () => {
      const findings = findingsOf(demoRoot(fn('create'), fn('create2'), fn('createURL')));
      expect(brief(findings)).toStrictEqual([
        expected(1, 'create'),
        expected(2, 'create2'),
        expected(3, 'createURL'),
      ]);
      expect(findings.map(({ message }) => message)).toStrictEqual([
        DROP_PREFIX,
        DROP_PREFIX,
        DROP_PREFIX,
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[FN-04] from, adjectives and words that only start with the letters create are accepted (valid)',
    () => {
      const root = demoRoot(
        ...['fromIterable', 'from', 'createdAt', 'creator', 'created', 'lazy', 'keyed'].map(fn),
      );
      expect(brief(findingsOf(root))).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[FN-05] a constant function and an overloaded function are each reported once (exceptional)',
    () => {
      const root = demoRoot(
        'export const createPool = (): number => 1;',
        'export function createQueue(size: number): number;',
        'export function createQueue(size: string): string;',
        'export function createQueue(size: number | string): number | string { return size; }',
      );
      expect(brief(findingsOf(root))).toStrictEqual([
        expected(1, 'createPool'),
        expected(2, 'createQueue'),
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[FN-06] methods, interface members and type aliases are not read (valid)',
    () => {
      const root = demoRoot(
        'export class Pool { static create(): Pool { return new Pool(); } createChild(): Pool { return this; } }',
        'export interface Source { createItem(): number }',
        'export type createOptions = { readonly size: number };',
      );
      expect(brief(findingsOf(root))).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[FN-07] the mirrors tag does not exempt a function (exceptional)',
    () => {
      const root = demoRoot('/** @mirrors keyv */', fn('createClient'), fn('createSession'));
      expect(brief(findingsOf(root))).toStrictEqual([
        expected(2, 'createClient'),
        expected(3, 'createSession'),
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[FN-08] a function that is not exported and a package with no function give nothing (exceptional)',
    () => {
      expect(
        brief(
          findingsOf(
            demoRoot('function createHidden(): number { return 1; }', 'export const answer = 1;'),
          ),
        ),
      ).toStrictEqual([]);
      expect(brief(findingsOf(demoRoot('export type Answer = number;')))).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[FN-09] the rule is registered and prints its id (valid)',
    () => {
      expect(API_RULES).toContain(factoryNaming);
      expect(factoryNaming.id).toBe('factory-naming');
      const finding = only(findingsOf(demoRoot(fn('createChannel'))));
      expect(formatFinding(finding)).toBe(
        `${DEMO_FILE}:1: lint:api/factory-naming createChannel: ${fixed('channel')}`,
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[FN-10] every public function of the repository passes (valid)',
    () => {
      expect(findingsOf(REPO_ROOT).map(formatFinding)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );
});
