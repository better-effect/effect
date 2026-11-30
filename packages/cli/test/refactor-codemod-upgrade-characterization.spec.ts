/*
Feature: the upgrade argument reader and the idempotent-call scanners keep their behaviour (T-1245)
  As a maintainer splitting the big upgrade and codemod functions into small ones
  I want the edge cases of flag reading and of call scanning pinned down first
  So that the split changes no result

  Scenario: a flag that is followed by another flag has no value
    Given the arguments --only --gate
    When parseUpgradeArgs reads them
    Then the result is a usage error naming --only

  Scenario: a later flag of the same kind wins
    Given --report-dir twice and --semantics for both timeout and airlockTransient
    When parseUpgradeArgs reads them
    Then the last report dir and the given semantics are kept

  Scenario: a bad value is reported with its flag
    Given --import-style barrel, --semantics bogus and --semantics at the end
    When parseUpgradeArgs reads each
    Then each is a usage error naming the flag and the value

  Scenario: idempotent calls are listed in source order with their enclosing name
    Given a text with idempotent calls inside an op, inside a binding and at top level
    When idempotentCalls scans it
    Then each call has its line and the op name, else the binding name, else a dash

  Scenario: an unparsable text has no idempotent calls and no retry calls
    Given a text that does not parse
    When idempotentCalls and retryCalls scan it
    Then both lists are empty

  Scenario: retry calls need two arguments and tell marked from plain ones
    Given retry, x.retry and computed x['retry'] calls with one or two arguments
    When retryCalls scans the text
    Then only the two-argument retry and x.retry calls are listed, marked when the first argument is idempotent(...)

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { idempotentCalls, retryCalls } from '../src/idempotent-marks.ts';
import { parseUpgradeArgs } from '../src/upgrade.ts';

function messageOf(args: readonly string[]): string | undefined {
  const parsed = parseUpgradeArgs(args);
  return parsed.ok ? undefined : parsed.message;
}

describe('[T-1245 parseUpgradeArgs]', () => {
  it('a flag followed by another flag has no value', () => {
    expect(messageOf(['--only', '--gate'])).toBe('Option --only needs a value.');
    expect(messageOf(['--semantics'])).toBe('Option --semantics needs a value.');
  });

  it('a later flag of the same kind wins', () => {
    const parsed = parseUpgradeArgs([
      '--report-dir',
      'a',
      '--report-dir',
      'b',
      '--semantics',
      'timeout=deadline',
      '--semantics',
      'airlockTransient=enable',
    ]);
    expect(parsed.ok && parsed.options.reportDir).toBe('b');
    expect(parsed.ok && parsed.options.timeout).toBe('deadline');
    expect(parsed.ok && parsed.options.airlockTransient).toBe('enable');
  });

  it('a bad value is reported with its flag', () => {
    expect(messageOf(['--import-style', 'barrel'])).toBe(
      'Bad value for --import-style: barrel. Use packages or kit.',
    );
    expect(messageOf(['--semantics', 'bogus'])).toContain('Bad value for --semantics: bogus.');
    expect(messageOf(['--nope'])).toContain('Unknown option: --nope.');
  });

  it('the first error wins and nothing after it is read', () => {
    expect(messageOf(['--nope', '--only'])).toContain('Unknown option: --nope.');
  });
});

describe('[T-1245 idempotent scanners]', () => {
  it('idempotent calls carry the op name, else the binding name, else a dash', () => {
    const text = [
      "const a = op('fetch')(() => idempotent(x));",
      'function named() {',
      '  return idempotent(y);',
      '}',
      'idempotent(z);',
    ].join('\n');
    expect(idempotentCalls(text)).toEqual([
      { line: 1, op: 'fetch' },
      { line: 3, op: 'named' },
      { line: 5, op: '-' },
    ]);
  });

  it('an unparsable text has no calls', () => {
    expect(idempotentCalls('const = = (')).toEqual([]);
    expect(retryCalls('const = = (')).toEqual([]);
  });

  it('retry calls need two arguments and tell marked from plain ones', () => {
    const text = [
      'retry(idempotent(a), 3);',
      'x.retry(b, 2);',
      'retry(c);',
      "x['retry'](d, 1);",
      'y.other(e, 1);',
    ].join('\n');
    expect(retryCalls(text)).toEqual([
      { text: 'retry(idempotent(a), 3)', marked: true },
      { text: 'x.retry(b, 2)', marked: false },
    ]);
  });
});
