/*
Feature: Kind-check text
  As a migration rule author
  I want the exact one-line check that turns a non-ok outcome back into a throw
  So that every rule and host emits identical text

  Scenario: the documented one-liner
    Given the result name r
    Then the text is: if (r.kind !== 'ok') throw r.kind === 'failure' ? r.error : r.kind === 'defect' ? r.defect : r.reason;

  Scenario: the result name is inserted verbatim
    Given other names such as outcome, res2 and $r
    Then each occurrence of the name in the text is that name

  Scenario: the check has no trailing newline
    Given any name
    Then the text is a single line

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { kindCheckThrow } from '../../src/kit/outcome-text.ts';

describe('kindCheckThrow', () => {
  it('[kit-phase3] produces the documented one-liner for r', () => {
    expect(kindCheckThrow('r')).toBe(
      "if (r.kind !== 'ok') throw r.kind === 'failure' ? r.error : r.kind === 'defect' ? r.defect : r.reason;",
    );
  });

  const names: readonly string[] = ['outcome', 'res2', '$r'];
  for (const name of names) {
    it(`[kit-phase3] inserts ${name} verbatim`, () => {
      expect(kindCheckThrow(name)).toBe(
        `if (${name}.kind !== 'ok') throw ${name}.kind === 'failure' ? ${name}.error : ${name}.kind === 'defect' ? ${name}.defect : ${name}.reason;`,
      );
    });
  }

  it('[kit-phase3] stays on one line', () => {
    expect(kindCheckThrow('r')).not.toContain('\n');
  });
});
