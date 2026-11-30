/*
Feature: Inline airlock call text
  As a migration rule author
  I want one formatter for the inline airlock call
  So that promise lifters become the same text in every rule

  Scenario: one-line classify and call never retries
    Given a classify function text and a call function text
    Then the result is airlock({ classify: <classify>, retry: false })(<call>)
    And there is no transient key (T-1179, D-H7-01)

  Scenario: a generated transient list carries retry false beside it
    Given the withTransient flag
    Then transient: [] follows classify and retry: false follows the list inside the options
    And without the flag there is no transient key

  Scenario: airlockTransient enable leaves the retry line out
    Given the option airlockTransient is enable
    Then the options hold classify (and the transient list when asked) and no retry key
    And the option preserve, or no option, writes retry: false

  Scenario: the retry key is never written as undefined
    Given any option combination
    Then the text never contains retry: undefined (exactOptionalPropertyTypes rejects it)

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
      'airlock({ classify: (e) => new Failure(e), retry: false })((signal) => fetch(url, { signal }))',
    );
  });

  it('[kit-phase3] adds transient: [] only with the flag', () => {
    expect(airlockCall(classify, call, { withTransient: true })).toBe(
      'airlock({ classify: (e) => new Failure(e), transient: [], retry: false })((signal) => fetch(url, { signal }))',
    );
    expect(airlockCall(classify, call, { withTransient: false })).not.toContain('transient');
  });

  it('[T-1179] airlockTransient enable leaves the retry line out', () => {
    expect(airlockCall(classify, call, { airlockTransient: 'enable' })).toBe(
      'airlock({ classify: (e) => new Failure(e) })((signal) => fetch(url, { signal }))',
    );
    expect(airlockCall(classify, call, { airlockTransient: 'enable', withTransient: true })).toBe(
      'airlock({ classify: (e) => new Failure(e), transient: [] })((signal) => fetch(url, { signal }))',
    );
  });

  it('[T-1179] airlockTransient preserve writes retry: false', () => {
    expect(airlockCall(classify, call, { airlockTransient: 'preserve' })).toBe(
      airlockCall(classify, call),
    );
    expect(airlockCall(classify, call, { airlockTransient: 'preserve' })).toContain(
      ', retry: false }',
    );
  });

  it('[T-1179] never writes retry: undefined (exceptional)', () => {
    for (const options of [
      undefined,
      {},
      { withTransient: true },
      { airlockTransient: 'enable' as const },
      { airlockTransient: 'preserve' as const, indent: '  ' },
    ]) {
      expect(airlockCall(classify, call, options)).not.toContain('retry: undefined');
    }
  });

  it('[kit-phase3] indents the continuation lines of a multi-line classify', () => {
    const multi = '(e) => {\n  return new Failure(e);\n}';
    expect(airlockCall(multi, call, { indent: '    ' })).toBe(
      'airlock({ classify: (e) => {\n      return new Failure(e);\n    }, retry: false })((signal) => fetch(url, { signal }))',
    );
  });

  it('[kit-phase3] indents the continuation lines of a multi-line call', () => {
    const multi = '(signal) => {\n  return run(signal);\n}';
    expect(airlockCall(classify, multi, { indent: '  ' })).toBe(
      'airlock({ classify: (e) => new Failure(e), retry: false })((signal) => {\n    return run(signal);\n  })',
    );
  });

  it('[kit-phase3] keeps continuation lines as written without an indent', () => {
    const multi = '(e) => {\n  return new Failure(e);\n}';
    expect(airlockCall(multi, call)).toBe(
      'airlock({ classify: (e) => {\n  return new Failure(e);\n}, retry: false })((signal) => fetch(url, { signal }))',
    );
  });
});
