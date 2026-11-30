/*
Feature: Inline airlock call text
  As a migration rule author
  I want one formatter for the inline airlock call
  So that promise lifters become the same text in every rule

  Scenario: one-line classify and call
    Given a classify function text and a call function text
    Then the result is airlock({ classify: <classify> })(<call>)

  Scenario: transient list only for core wave B
    Given the withTransient flag
    Then transient: [] follows classify inside the options
    And without the flag there is no transient key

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
      'airlock({ classify: (e) => new Failure(e) })((signal) => fetch(url, { signal }))',
    );
  });

  it('[kit-phase3] adds transient: [] only with the flag', () => {
    expect(airlockCall(classify, call, { withTransient: true })).toBe(
      'airlock({ classify: (e) => new Failure(e), transient: [] })((signal) => fetch(url, { signal }))',
    );
    expect(airlockCall(classify, call, { withTransient: false })).not.toContain('transient');
  });

  it('[kit-phase3] indents the continuation lines of a multi-line classify', () => {
    const multi = '(e) => {\n  return new Failure(e);\n}';
    expect(airlockCall(multi, call, { indent: '    ' })).toBe(
      'airlock({ classify: (e) => {\n      return new Failure(e);\n    } })((signal) => fetch(url, { signal }))',
    );
  });

  it('[kit-phase3] indents the continuation lines of a multi-line call', () => {
    const multi = '(signal) => {\n  return run(signal);\n}';
    expect(airlockCall(classify, multi, { indent: '  ' })).toBe(
      'airlock({ classify: (e) => new Failure(e) })((signal) => {\n    return run(signal);\n  })',
    );
  });

  it('[kit-phase3] keeps continuation lines as written without an indent', () => {
    const multi = '(e) => {\n  return new Failure(e);\n}';
    expect(airlockCall(multi, call)).toBe(
      'airlock({ classify: (e) => {\n  return new Failure(e);\n} })((signal) => fetch(url, { signal }))',
    );
  });
});
