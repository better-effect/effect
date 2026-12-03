/*
Feature: Inline airlock call text
  As a migration rule author
  I want one formatter for the inline airlock call
  So that promise lifters become the same text in every rule

  Scenario: one-line classify and call never retries
    Given a classify function text and a call function text
    Then the result is airlock({ classify: <classify>, retryOnError: false })(<call>)

  Scenario: airlockTransient preserve, or no option, writes retryOnError false
    Given the option airlockTransient is preserve
    Then the result is the one without the option

  Scenario: [regression] airlockTransient enable leaves the retry key out
    Given the option airlockTransient is enable
    Then the options hold classify and no retry key at all

  Scenario: no option combination writes an old key or an undefined value
    Given any option combination
    Then the text never contains retry: false, transient or retryOnError: undefined

  Scenario: multi-line classify bodies are indented
    Given a classify text with several lines and a caller indentation
    Then every continuation line is prefixed with that indentation

  Scenario: multi-line call text is indented too
    Given a call text with several lines and a caller indentation
    Then every continuation line is prefixed with that indentation

  Scenario: no indentation given
    Given multi-line texts and no indent option
    Then continuation lines are kept as written

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { airlockCall } from '../../src/kit/airlock-text.ts';

describe('airlockCall', () => {
  const classify = '(e) => new Failure(e)';
  const call = '(signal) => fetch(url, { signal })';

  it('[kit-phase3] formats a one-line call', () => {
    expect(airlockCall(classify, call)).toBe(
      'airlock({ classify: (e) => new Failure(e), retryOnError: false })((signal) => fetch(url, { signal }))',
    );
  });

  it('[T-1179] airlockTransient preserve writes retryOnError: false', () => {
    expect(airlockCall(classify, call, { airlockTransient: 'preserve' })).toBe(
      airlockCall(classify, call),
    );
    expect(airlockCall(classify, call, { airlockTransient: 'preserve' })).toContain(
      ', retryOnError: false }',
    );
  });

  it('[T-1179] [regression] airlockTransient enable leaves the retry key out', () => {
    expect(airlockCall(classify, call, { airlockTransient: 'enable' })).toBe(
      'airlock({ classify: (e) => new Failure(e) })((signal) => fetch(url, { signal }))',
    );
  });

  it('[T-1179] no option combination writes an old key or an undefined value (exceptional)', () => {
    for (const options of [
      undefined,
      {},
      { airlockTransient: 'enable' as const },
      { airlockTransient: 'preserve' as const, indent: '  ' },
    ]) {
      const written = airlockCall(classify, call, options);
      expect(written).not.toContain('retry: false');
      expect(written).not.toContain('transient');
      expect(written).not.toContain('retryOnError: undefined');
    }
  });

  it('[kit-phase3] indents the continuation lines of a multi-line classify', () => {
    const multi = '(e) => {\n  return new Failure(e);\n}';
    expect(airlockCall(multi, call, { indent: '    ' })).toBe(
      'airlock({ classify: (e) => {\n      return new Failure(e);\n    }, retryOnError: false })((signal) => fetch(url, { signal }))',
    );
  });

  it('[kit-phase3] indents the continuation lines of a multi-line call', () => {
    const multi = '(signal) => {\n  return run(signal);\n}';
    expect(airlockCall(classify, multi, { indent: '  ' })).toBe(
      'airlock({ classify: (e) => new Failure(e), retryOnError: false })((signal) => {\n    return run(signal);\n  })',
    );
  });

  it('[kit-phase3] keeps continuation lines as written without an indent', () => {
    const multi = '(e) => {\n  return new Failure(e);\n}';
    expect(airlockCall(multi, call)).toBe(
      'airlock({ classify: (e) => {\n  return new Failure(e);\n}, retryOnError: false })((signal) => fetch(url, { signal }))',
    );
  });
});
