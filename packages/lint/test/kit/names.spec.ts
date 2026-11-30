/*
Feature: Generated names
  As a migration rule author
  I want deterministic dependency keys and safe new names
  So that generated code is stable and never shadows or collides with existing names

  Scenario: dependency keys are lower camel case
    Given the class names RouterConfig, SQSClient, A and URLBuilder
    Then the keys are routerConfig, sqsClient, a and urlBuilder

  Scenario: edge class names
    Given an empty name, an all-caps name and a name with digits
    Then the keys are still deterministic and never throw

  Scenario: name collisions
    Given a name declared in the same scope, an enclosing scope, or imported
    Then canIntroduceName is false
    And it is true for a name that is free in every enclosing scope

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import { canIntroduceName, depKey } from '../../src/kit/names.ts';
import { nodeOf, parse } from '../support/parse.ts';

describe('depKey', () => {
  const table: ReadonlyArray<readonly [string, string]> = [
    ['RouterConfig', 'routerConfig'],
    ['SQSClient', 'sqsClient'],
    ['A', 'a'],
    ['URLBuilder', 'urlBuilder'],
    ['SecretStore', 'secretStore'],
    ['HTTP', 'http'],
    ['S3Client', 's3Client'],
  ];
  for (const [input, expected] of table) {
    it(`maps ${input} to ${expected}`, () => {
      expect(depKey(input)).toBe(expected);
    });
  }

  it('returns an empty string for an empty name', () => {
    expect(depKey('')).toBe('');
  });
});

describe('canIntroduceName', () => {
  const source = [
    "import { Imported } from 'elsewhere';",
    'const outer = 1;',
    'function f() { const inner = 2; return inner; }',
  ].join('\n');

  it('is false for a name declared in the scope', () => {
    const parsed = parse(source);
    const scope = parsed.scopeOf(nodeOf(parsed, 'FunctionDeclaration'));
    expect(canIntroduceName(scope, 'inner')).toBe(false);
  });

  it('is false for a name declared in an enclosing scope', () => {
    const parsed = parse(source);
    const scope = parsed.scopeOf(nodeOf(parsed, 'FunctionDeclaration'));
    expect(canIntroduceName(scope, 'outer')).toBe(false);
  });

  it('is false for a name imported from elsewhere', () => {
    const parsed = parse(source);
    const scope = parsed.scopeOf(nodeOf(parsed, 'FunctionDeclaration'));
    expect(canIntroduceName(scope, 'Imported')).toBe(false);
  });

  it('is true for a free name', () => {
    const parsed = parse(source);
    const scope = parsed.scopeOf(nodeOf(parsed, 'FunctionDeclaration'));
    expect(canIntroduceName(scope, 'fresh')).toBe(true);
  });
});
