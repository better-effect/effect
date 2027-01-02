import { ok } from 'node:assert/strict';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { API_RULES } from '../lint-api-model.ts';
import { formatFinding } from '../lint-api.ts';
import type { ApiFinding, PublicSignature } from '../lint-api-types.ts';
import {
  bareUnknownParameterMessage,
  bareUnknownReturnMessage,
  noBareUnknown,
  UNKNOWN_ROLE_NAMES,
} from '../lint-api-no-bare-unknown.ts';
import { apiOk, reportOk } from './support/lint-api-entries.ts';
import {
  createFixtureRoot,
  removeFixtureRoots,
} from '@better-effect/tools-test-support/lint-api-root';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const CHECK_TIMEOUT_MS = 60_000;
const DEMO_FILE = 'packages/demo/src/index.ts';

const demoRoot = (...rows: readonly string[]): string =>
  createFixtureRoot({ demo: `${rows.join('\n')}\n` });

const findingsOf = (root: string): readonly ApiFinding[] =>
  reportOk(root, [noBareUnknown]).findings;

const signaturesOf = (root: string): readonly PublicSignature[] => apiOk(root).signatures;

const brief = (findings: readonly ApiFinding[]) =>
  findings.map(({ rule, file, line, name }) => ({ rule, file, line, name }));

const expected = (line: number, name: string) => ({
  rule: 'no-bare-unknown',
  file: DEMO_FILE,
  line,
  name,
});

function only<T>(list: readonly T[]): T {
  const [first] = list;
  expect(list).toHaveLength(1);
  ok(first !== undefined);
  return first;
}

function signatureNamed(root: string, name: string): PublicSignature {
  return only(signaturesOf(root).filter((signature) => signature.name === name));
}

describe('lint-api/no-bare-unknown', () => {
  afterEach(removeFixtureRoots);

  it(
    '[NB-01] a parameter typed unknown with a name outside the roles is reported (invalid)',
    () => {
      const findings = findingsOf(demoRoot('export function f(x: unknown): void {}'));
      expect(brief(findings)).toEqual([expected(1, 'f')]);
      expect(only(findings).message).toBe(bareUnknownParameterMessage('x'));
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NB-02] the checked parameter of a type guard passes whatever its name (valid)',
    () => {
      const root = demoRoot(
        'export interface X { readonly x: number }',
        'export interface Node { readonly node: number }',
        'export function isX(value: unknown): value is X { return true; }',
        'export function isNode(candidate: unknown): candidate is Node { return true; }',
      );
      expect(brief(findingsOf(root))).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NB-03] the checked parameter of an assertion function passes (valid)',
    () => {
      const root = demoRoot(
        'export interface X { readonly x: number }',
        'export function assertX(value: unknown): asserts value is X {}',
        'export function assertNamed(candidate: unknown): asserts candidate is X {}',
      );
      expect(brief(findingsOf(root))).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it.each(['thrown', 'reason', 'defect', 'failure', 'value'])(
    '[NB-04] each role name passes: %s (valid)',
    (role) => {
      expect(UNKNOWN_ROLE_NAMES).toContain(role);
      const root = demoRoot(`export function keep(${role}: unknown): void {}`);
      expect(brief(findingsOf(root))).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NB-05] an optional or defaulted parameter follows the same rule (invalid and valid)',
    () => {
      const root = demoRoot(
        'export function a(x?: unknown): void {}',
        'export function b(reason?: unknown): void {}',
        'export function c(x: unknown = 1): void {}',
        'export function d(thrown: unknown = 1): void {}',
      );
      expect(brief(findingsOf(root))).toEqual([expected(1, 'a'), expected(3, 'c')]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NB-06] a return typed exactly unknown is reported (invalid)',
    () => {
      const findings = findingsOf(demoRoot('export function read(): unknown { return 1; }'));
      expect(brief(findings)).toEqual([expected(1, 'read')]);
      expect(only(findings).message).toBe(bareUnknownReturnMessage);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NB-07] Promise<unknown>, readonly unknown[], Record<string, unknown> and unknown inside a union are not bare (valid)',
    () => {
      const root = demoRoot(
        'export function a(x: Promise<unknown>): Promise<unknown> { return x; }',
        'export function b(x: readonly unknown[]): readonly unknown[] { return x; }',
        'export function c(x: Record<string, unknown>): Record<string, unknown> { return x; }',
        'export function d(x: string | unknown[], y: number | unknown): string | unknown[] { return x; }',
      );
      expect(brief(findingsOf(root))).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NB-08] only the unguarded one of two unknown parameters is reported (invalid)',
    () => {
      const root = demoRoot(
        'export function pair(first: unknown, second: unknown): first is string { return true; }',
        'export function both(first: unknown, second: unknown): void {}',
      );
      const findings = findingsOf(root);
      expect(brief(findings)).toEqual([
        expected(1, 'pair'),
        expected(2, 'both'),
        expected(2, 'both'),
      ]);
      const [pair, firstOfBoth, secondOfBoth] = findings;
      expect(pair?.message).toBe(bareUnknownParameterMessage('second'));
      expect(firstOfBoth?.message).toBe(bareUnknownParameterMessage('first'));
      expect(secondOfBoth?.message).toBe(bareUnknownParameterMessage('second'));
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NB-09] methods, interface members, constructors and function-typed constants are read (invalid)',
    () => {
      const root = demoRoot(
        'export class Box {',
        '  constructor(input: unknown) {}',
        '  read(input: unknown): void {}',
        '}',
        'export interface Port { write(input: unknown): void }',
        'export const handler = (input: unknown): void => {};',
      );
      expect(brief(findingsOf(root))).toEqual([
        expected(2, 'Box.constructor'),
        expected(3, 'Box.read'),
        expected(5, 'Port.write'),
        expected(6, 'handler'),
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NB-10] a private or protected member is not public (valid)',
    () => {
      const root = demoRoot(
        'export class Box {',
        '  private hidden(input: unknown): void {}',
        '  protected shared(input: unknown): void {}',
        '  visible(thrown: unknown): void {}',
        '}',
      );
      expect(brief(findingsOf(root))).toEqual([]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NB-11] a finding names the parameter, the roles and the guard fix, and carries the line of the declaration (valid)',
    () => {
      const root = demoRoot(
        'export const UNRELATED = 1;',
        'export function wrap(input: unknown): void {}',
      );
      const finding = only(findingsOf(root));
      expect(finding.line).toBe(2);
      expect(finding.file).toBe(DEMO_FILE);
      expect(finding.packageName).toBe('@better-effect/demo');
      expect(finding.exportName).toBe('wrap');
      for (const fragment of ['"input"', 'thrown', 'reason', 'defect', 'failure', 'value is T']) {
        expect(finding.message).toContain(fragment);
      }
      expect(formatFinding(finding)).toBe(
        `${DEMO_FILE}:2: lint:api/no-bare-unknown wrap: ${finding.message}`,
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NB-12] the reader gives the return type text and the guarded parameter of each signature (valid)',
    () => {
      const root = demoRoot(
        'export interface X { readonly x: number }',
        'export function isX(candidate: unknown): candidate is X { return true; }',
        'export function assertX(value: unknown): asserts value is X {}',
        'export function plain(x: number): void {}',
        'export function read(): unknown { return 1; }',
      );
      expect(signatureNamed(root, 'isX').guardedParameter).toBe('candidate');
      expect(signatureNamed(root, 'assertX').guardedParameter).toBe('value');
      expect(signatureNamed(root, 'plain').guardedParameter).toBeUndefined();
      expect(signatureNamed(root, 'plain').returnTypeText).toBe('void');
      expect(signatureNamed(root, 'read').returnTypeText).toBe('unknown');
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NB-13] the repository has no finding (valid)',
    () => {
      const report = reportOk(REPO_ROOT, [noBareUnknown]);
      expect(report.findings.map(formatFinding)).toEqual([]);
      expect(report.signatures.length).toBeGreaterThan(0);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NB-14] [regression] the rule runs in the default rules (invalid)',
    () => {
      expect(API_RULES).toContain(noBareUnknown);
      const root = demoRoot('export function f(x: unknown): void {}');
      const own = reportOk(root).findings.filter((finding) => finding.rule === 'no-bare-unknown');
      expect(brief(own)).toEqual([expected(1, 'f')]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NB-15] an unknown return is reported even when a role-named unknown parameter exists (invalid)',
    () => {
      const findings = findingsOf(
        demoRoot(
          'export function readValue(value: unknown): unknown { return value; }',
          'export function readThrown(thrown: unknown): unknown { return thrown; }',
        ),
      );
      expect(brief(findings)).toEqual([expected(1, 'readValue'), expected(2, 'readThrown')]);
      expect(findings.map((finding) => finding.message)).toEqual([
        bareUnknownReturnMessage,
        bareUnknownReturnMessage,
      ]);
    },
    CHECK_TIMEOUT_MS,
  );

  it(
    '[NB-16] an unknown return with a parameter outside the roles reports the parameter and the return (invalid)',
    () => {
      const findings = findingsOf(
        demoRoot('export function read(input: unknown): unknown { return input; }'),
      );
      expect(brief(findings)).toEqual([expected(1, 'read'), expected(1, 'read')]);
      expect(findings.map((finding) => finding.message).toSorted()).toEqual(
        [bareUnknownParameterMessage('input'), bareUnknownReturnMessage].toSorted(),
      );
    },
    CHECK_TIMEOUT_MS,
  );

  it('[NB-17] the return message names the type guard fix and the allowed cause shape (valid)', () => {
    expect(bareUnknownReturnMessage).toContain('type guard');
    expect(bareUnknownReturnMessage).toContain('non-ok Result');
    expect(bareUnknownReturnMessage).toContain('error');
    expect(bareUnknownReturnMessage).toContain('defect');
    expect(bareUnknownReturnMessage).toContain('abort reason');
  });

  it('[NB-18] the reader recognizes the causeOf return shape (valid)', () => {
    const root = demoRoot(
      "import type { Ok, Result } from '@better-effect/kernel';",
      'export function causeOf(result: Exclude<Result<unknown, unknown>, Ok<unknown>>): unknown {',
      '  switch (result.kind) {',
      "    case 'failure': return result.error;",
      "    case 'defect': return result.defect;",
      "    case 'aborted': return result.reason;",
      '    default: return result satisfies never;',
      '  }',
      '}',
    );
    expect(signatureNamed(root, 'causeOf').returnsNonOkResultCause).toBe(true);
    expect(findingsOf(root)).toEqual([]);
  });
});
