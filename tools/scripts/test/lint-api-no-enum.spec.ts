import path from 'node:path';
import { ok } from 'node:assert/strict';
import { afterEach, describe, expect, it } from '@rstest/core';
import { API_RULES } from '../lint-api-model.ts';
import { formatFinding } from '../lint-api.ts';
import type { ApiFinding } from '../lint-api-types.ts';
import { noEnum } from '../lint-api-no-enum.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';
import { SOURCES } from './support/lint-api-sources.ts';
import { reportOk } from './support/lint-api-entries.ts';
import {
  CHECK_TIMEOUT_MS,
  INDEX_FILE,
  PACKAGE,
  check,
  demoRoot,
  lines,
} from './support/lint-api-mirrors-tag.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const MODE_FILE = 'packages/demo/src/mode.ts';

const brief = (findings: readonly ApiFinding[]) =>
  findings.map(({ rule, file, line, name }) => ({ rule, file, line, name }));

const expected = (line: number, name: string, file: string = INDEX_FILE) => ({
  rule: 'no-enum',
  file,
  line,
  name,
});

const bindingOf = ({ rule, name, line, packageName, subpath, exportName }: ApiFinding) => ({
  rule,
  name,
  line,
  packageName,
  subpath,
  exportName,
});

describe('lint:api/no-enum', () => {
  afterEach(removeFixtureRoots);

  it(
    '[NE-01] a declared enum and a declared const enum are one finding each at their lines (invalid)',
    () => {
      const findings = check(
        demoRoot(
          "export declare enum Mode { Fast = 'fast' }",
          'export declare const enum Level { Low = 0 }',
        ),
        noEnum,
      );
      expect(brief(findings)).toStrictEqual([expected(1, 'Mode'), expected(2, 'Level')]);
      expect(findings.map((finding) => finding.message)).toStrictEqual([
        'is the TypeScript enum "Mode": replace it with a string literal union such as "fast" | "slow", and a const object for the names if you need them (PC-030)',
        'is the TypeScript enum "Level": replace it with a string literal union such as "fast" | "slow", and a const object for the names if you need them (PC-030)',
      ]);
      const [first] = findings;
      ok(first !== undefined);
      expect(formatFinding(first).startsWith(`${INDEX_FILE}:1: lint:api/no-enum Mode:`)).toBe(true);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NE-02] an unexported enum used by an exported interface is a finding bound to the interface (invalid)',
    () => {
      const findings = check(
        demoRoot(
          "declare enum Mode { Fast = 'fast' }",
          'export interface Options { readonly mode?: Mode }',
        ),
        noEnum,
      );
      expect(findings.map(bindingOf)).toStrictEqual([
        {
          rule: 'no-enum',
          name: 'Mode',
          line: 1,
          packageName: PACKAGE,
          subpath: '.',
          exportName: 'Options',
        },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NE-03] an enum of a host package is not ours (valid)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'node_modules/fake-host/package.json': '{"name":"fake-host","types":"./index.d.ts"}',
            'node_modules/fake-host/index.d.ts': "export declare enum HostMode { A = 'a' }\n",
            'src/index.ts': lines(
              "export type { HostMode } from 'fake-host';",
              'export interface Wrap { readonly mode: HostMode }',
            ),
          },
        },
      });
      expect(check(root, noEnum)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NE-04] a string literal union and a const object are accepted (valid)',
    () => {
      const findings = check(
        demoRoot(
          "export type Speed = 'fast' | 'slow';",
          "export const Speeds = { Fast: 'fast' } as const;",
        ),
        noEnum,
      );
      expect(findings).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NE-05] an enum reached through a parameter, a return type, an array, an alias, a nested member, a member type or an inferred constant is one finding each, once (invalid)',
    () => {
      const findings = check(
        demoRoot(
          "export declare enum PMode { P = 'p' }",
          "export declare enum RMode { R = 'r' }",
          "export declare enum AMode { A = 'a' }",
          "export declare enum TMode { T = 't' }",
          "export declare enum NMode { N = 'n' }",
          "export declare enum MMode { Fast = 'fast' }",
          "export declare enum IMode { Choice = 'c' }",
          "export declare enum SMode { S = 's' }",
          'export function take(mode: PMode): void {}',
          'export declare function give(): RMode;',
          'export interface Bag { items: readonly AMode[] }',
          'export type Alias = TMode;',
          'export interface Outer { inner: { mode: NMode } }',
          'export interface UsesMember { kind: MMode.Fast }',
          'export const chosen = IMode.Choice;',
          'export interface First { mode: SMode }',
          'export interface Second { mode: SMode }',
        ),
        noEnum,
      );
      expect(brief(findings)).toStrictEqual([
        expected(1, 'PMode'),
        expected(2, 'RMode'),
        expected(3, 'AMode'),
        expected(4, 'TMode'),
        expected(5, 'NMode'),
        expected(6, 'MMode'),
        expected(7, 'IMode'),
        expected(8, 'SMode'),
      ]);
      const [shared] = findings.filter(({ name }) => name === 'SMode');
      ok(shared !== undefined);
      expect(shared.exportName).toBe('First');
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NE-06] an enum that no public export reaches is not a finding (valid)',
    () => {
      const findings = check(
        demoRoot(
          "declare enum Unused { U = 'u' }",
          "declare enum Secret { S = 's' }",
          'export declare class Keeper { private mode: Secret }',
        ),
        noEnum,
      );
      expect(findings).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NE-07] types that refer to each other in a cycle end the walk and give one finding (exceptional)',
    () => {
      const findings = check(
        demoRoot(
          "export declare enum Kind { K = 'k' }",
          'export interface A { b: B; kind: Kind }',
          'export interface B { a: A }',
        ),
        noEnum,
      );
      expect(brief(findings)).toStrictEqual([expected(1, 'Kind')]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NE-08] a @mirrors tag on the exporting declaration exempts the finding (valid and invalid)',
    () => {
      const findings = check(
        demoRoot(
          "declare enum EMode { E = 'e' }",
          '/** @mirrors keyv */',
          'export interface Tagged { mode: EMode }',
          'export interface Untagged { mode: EMode }',
        ),
        noEnum,
      );
      expect(findings.map(bindingOf)).toStrictEqual([
        {
          rule: 'no-enum',
          name: 'EMode',
          line: 1,
          packageName: PACKAGE,
          subpath: '.',
          exportName: 'Untagged',
        },
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NE-09] an enum of an own module that is re-exported is a finding in the file of its declaration (invalid)',
    () => {
      const root = createFixtureRoot({
        demo: {
          files: {
            'src/mode.ts': "export declare enum Mode { Fast = 'fast' }\n",
            'src/index.ts': "export { Mode } from './mode.ts';\n",
          },
        },
      });
      expect(brief(check(root, noEnum))).toStrictEqual([expected(1, 'Mode', MODE_FILE)]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NE-10] the repository has no public enum (valid)',
    () => {
      const findings = reportOk(REPO_ROOT, [noEnum], SOURCES).findings;
      expect(findings.map(formatFinding)).toStrictEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it('[NE-11] the rule is registered (valid)', () => {
    expect(API_RULES).toContain(noEnum);
    expect(noEnum.id).toBe('no-enum');
    const ids = API_RULES.map(({ id }) => id);
    for (const id of [
      'casing',
      'mirrors-tag',
      'signal-in-options',
      'callback-signal-last',
      'sync-twin-naming',
    ]) {
      expect(ids).toContain(id);
    }
  });
});
