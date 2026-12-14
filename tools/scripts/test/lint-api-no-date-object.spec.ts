import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  API_RULES,
  DATE_OBJECT_MESSAGE,
  NO_DATE_OBJECT_RULE,
  UNRESOLVED_TYPE_MESSAGE,
  formatFinding,
  noDateObject,
  publicTypePositions,
} from '@better-effect/tools-lint-api';
import type { ApiFinding } from '@better-effect/tools-lint-api';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';
import { SOURCES } from './support/lint-api-sources.ts';
import { apiOk, reportOk } from './support/lint-api-entries.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const CHECK_TIMEOUT_MS = 60_000;
const INDEX_FILE = 'packages/demo/src/index.ts';
const POSITION_FLOOR = 500;
const LABEL_END = ': ';

interface Reported {
  readonly name: string;
  readonly label: string;
}

const lines = (...rows: readonly string[]): string => `${rows.join('\n')}\n`;

const demoRoot = (...rows: readonly string[]): string =>
  createFixtureRoot({ demo: lines(...rows) });

const check = (root: string): readonly ApiFinding[] =>
  reportOk(root, [noDateObject], SOURCES).findings;

const labelOf = (finding: ApiFinding): string =>
  finding.message.slice(0, finding.message.indexOf(LABEL_END));

const compareReported = (left: Reported, right: Reported): number =>
  `${left.name} ${left.label}`.localeCompare(`${right.name} ${right.label}`);

const reported = (findings: readonly ApiFinding[]): readonly Reported[] =>
  findings
    .map((finding) => ({ name: finding.name, label: labelOf(finding) }))
    .toSorted(compareReported);

const expected = (...pairs: readonly Reported[]): readonly Reported[] =>
  pairs.toSorted(compareReported);

const hit = (name: string, label: string): Reported => ({ name, label });

describe('lint:api/no-date-object', () => {
  afterEach(removeFixtureRoots);

  it(
    '[ND-01] a Date held by a member of an exported interface is one finding (invalid)',
    () => {
      const findings = check(
        demoRoot('export interface Entry { readonly storedAt: Date; readonly id: string }'),
      );
      expect(findings).toHaveLength(1);
      const [finding] = findings;
      expect(finding).toBeDefined();
      expect(finding?.rule).toBe(NO_DATE_OBJECT_RULE);
      expect(finding?.file).toBe(INDEX_FILE);
      expect(finding?.line).toBe(1);
      expect(finding?.name).toBe('Entry.storedAt');
      expect(finding?.message).toBe(`holds Date: ${DATE_OBJECT_MESSAGE}`);
      expect(findings.map(formatFinding)).toStrictEqual([
        `${INDEX_FILE}:1: lint:api/no-date-object Entry.storedAt: holds Date: ${DATE_OBJECT_MESSAGE}`,
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[ND-02] a Date parameter and a Date return of one function are two findings (invalid)',
    () => {
      const findings = check(
        demoRoot('export function expiresAt(entry: string, at: Date): Date { return at; }'),
      );
      expect(reported(findings)).toStrictEqual(
        expected(
          hit('expiresAt', 'parameter "at" is typed Date'),
          hit('expiresAt', 'return type holds Date'),
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[ND-03] a Date inside a union, array, tuple, promise, map or generic is found (invalid)',
    () => {
      const findings = check(
        demoRoot(
          'export interface Box<T> { readonly value: T }',
          'export declare function optional(): Date | undefined;',
          'export declare function list(): readonly Date[];',
          'export declare function generic(): Array<Date>;',
          'export declare function pair(): [Date, number];',
          'export declare function later(): Promise<Date>;',
          'export declare function maybe(): PromiseLike<Date | null>;',
          'export declare function frozen(): Readonly<Date>;',
          'export declare function record(): Record<string, Date>;',
          'export declare function table(): Map<string, Date>;',
          'export declare function boxed(): Box<Date>;',
        ),
      );
      const label = 'return type holds Date';
      expect(reported(findings)).toStrictEqual(
        expected(
          ...[
            'optional',
            'list',
            'generic',
            'pair',
            'later',
            'maybe',
            'frozen',
            'record',
            'table',
            'boxed',
          ].map((name) => hit(name, label)),
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[ND-04] a Date inside an options object is found at every field path (invalid)',
    () => {
      const findings = check(
        demoRoot(
          'export function schedule(options: { readonly at?: Date; readonly retry: { readonly at: Date } }): void {}',
          'export function later(options: Readonly<{ at: Date }>): void {}',
          'type Stamp = { readonly at: Date };',
          'export function span(range: { readonly start: Stamp; readonly end: Stamp }): void {}',
        ),
      );
      expect(reported(findings)).toStrictEqual(
        expected(
          hit('schedule', 'parameter "options" field "at" holds Date'),
          hit('schedule', 'parameter "options" field "retry.at" holds Date'),
          hit('later', 'parameter "options" field "at" holds Date'),
          hit('span', 'parameter "range" field "start.at" holds Date'),
          hit('span', 'parameter "range" field "end.at" holds Date'),
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[ND-05] class members, an exported object and a type-only export are checked (invalid)',
    () => {
      const findings = check(
        demoRoot(
          'export declare class Pool { constructor(openedAt: Date); readonly createdAt: Date; static epoch: Date; touch(at: Date): void }',
          'export const clock = { started: new Date(0) };',
          'interface Item { readonly seenAt: Date }',
          'export type { Item };',
        ),
      );
      expect(reported(findings)).toStrictEqual(
        expected(
          hit('Pool.constructor', 'parameter "openedAt" is typed Date'),
          hit('Pool.createdAt', 'holds Date'),
          hit('Pool.epoch', 'holds Date'),
          hit('Pool.touch', 'parameter "at" is typed Date'),
          hit('clock.started', 'holds Date'),
          hit('Item.seenAt', 'holds Date'),
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[ND-06] a Date inside a shape that is not exported is found through the export that returns it (invalid)',
    () => {
      const findings = check(
        demoRoot(
          'interface InternalStamp { readonly at: Date }',
          'export declare function stamp(): InternalStamp;',
          'interface Ticker { now(): Date; every(from: Date): void }',
          'export declare function ticker(): Ticker;',
          'interface Table { readonly [key: string]: Date }',
          'export declare function table(): Table;',
        ),
      );
      expect(reported(findings)).toStrictEqual(
        expected(
          hit('stamp', 'return type field "at" holds Date'),
          hit('ticker', 'return type field "now()" holds Date'),
          hit('ticker', 'return type field "every(from)" holds Date'),
          hit('table', 'return type field "[key]" holds Date'),
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[ND-07] an epoch-millisecond number gives no finding (valid)',
    () => {
      const findings = check(
        demoRoot(
          'export interface Entry { readonly storedAt: number }',
          'export function expiresAt(entry: Entry): number { return entry.storedAt; }',
          'export function now(): number { return Date.now(); }',
        ),
      );
      expect(findings.map(formatFinding)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[ND-08] a Date in a helper that is not exported or in a hidden member gives no finding (valid)',
    () => {
      const findings = check(
        demoRoot(
          'function toIso(at: Date): string { return at.toISOString(); }',
          'export function format(at: number): string { return toIso(new Date(at)); }',
          'export declare class Box { private hidden: Date; protected kept: Date; #secret: Date }',
          'declare class Hidden { private at: Date; readonly id: string }',
          'export declare function hidden(): Hidden;',
        ),
      );
      expect(findings.map(formatFinding)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[ND-09] a Date of our own that is not the platform one gives no finding (valid)',
    () => {
      const findings = check(
        demoRoot(
          'interface Date { readonly ms: number }',
          'export interface Stamp { readonly at: Date }',
        ),
      );
      expect(findings.map(formatFinding)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[ND-10] a type from a dependency is not opened, so its Date is theirs (valid)',
    () => {
      const findings = check(
        demoRoot(
          "import type { Stats } from 'node:fs';",
          'export interface FileInfo extends Stats { readonly path: string }',
          'export function stat(path: string): Stats { throw new Error(path); }',
        ),
      );
      expect(findings.map(formatFinding)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[ND-11] a type that does not resolve is one finding, and a written any is none (exceptional)',
    () => {
      const findings = check(
        demoRoot(
          "import type { Missing } from './nope.ts';",
          'export function lost(): Missing { throw new Error(); }',
          'export function loose(): any { return 1; }',
        ),
      );
      expect(findings).toHaveLength(1);
      const [finding] = findings;
      expect(finding).toBeDefined();
      expect(finding?.name).toBe('lost');
      expect(finding?.message.startsWith('return type does not resolve: ')).toBe(true);
      expect(finding?.message).toBe(
        'return type does not resolve: `Missing`, the check cannot read it; fix the import or the name so lint:api sees the type',
      );
      expect(finding?.message).toContain(UNRESOLVED_TYPE_MESSAGE);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[ND-12] a shape that points back to itself ends the walk, and an exported shape is reported once (exceptional)',
    () => {
      const findings = check(
        demoRoot(
          'export interface Chain { readonly next?: { readonly chain: Chain; readonly at: Date } }',
          'interface Link { readonly next?: Link; readonly seenAt: Date }',
          'export declare function head(): Link;',
          'export function save(entry: Chain): void {}',
        ),
      );
      expect(reported(findings)).toStrictEqual(
        expected(
          hit('Chain.next', 'field "at" holds Date'),
          hit('head', 'return type field "seenAt" holds Date'),
        ),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[ND-13] the packages of this repository expose no Date, and the check reads their positions (valid)',
    () => {
      expect(check(REPO_ROOT).map(formatFinding)).toStrictEqual([]);
      const positions = publicTypePositions(apiOk(REPO_ROOT, SOURCES));
      expect(positions.length).toBeGreaterThanOrEqual(POSITION_FLOOR);
    },
    CHECK_TIMEOUT_MS,
  );

  it('[ND-14] the rule is registered with the runner (valid)', () => {
    expect(noDateObject.id).toBe(NO_DATE_OBJECT_RULE);
    expect(API_RULES).toContain(noDateObject);
  });
});
